import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { PageHeader } from "../components/Layout";
import {
  ActionError,
  isArriving,
  isBlocked,
  isDueOut,
  isExpected,
  needsCleaning,
  occupantOf,
} from "../components/RoomBoard";
import { LoadError, StaleNotice } from "../components/States";
import { Button } from "../components/ui/button";
import { Input, Select } from "../components/ui/input";
import { CenteredSpinner, Spinner } from "../components/ui/spinner";
import { useAuth } from "../lib/auth";
import { useDashboard } from "../lib/dashboard";
import { formatDateShort, toApiDate } from "../lib/format";
import { can } from "../lib/permissions";
import { useUpdateHousekeeping, type HousekeepingStatus } from "../lib/setup";
import { useSetupButtonClearance } from "../lib/onboarding";
import { cn } from "../lib/utils";
import type { DashboardRoomBoardItem as BoardRoom } from "../types";

// ── Status ───────────────────────────────────────────────────────────
const META: Record<HousekeepingStatus, { label: string; pill: string }> = {
  dirty: { label: "Dirty", pill: "bg-amber-50 text-amber-900" },
  in_progress: { label: "Being cleaned", pill: "bg-sky-50 text-sky-900" },
  clean: { label: "Clean", pill: "bg-emerald-50 text-emerald-900" },
  inspected: { label: "Inspected", pill: "bg-violet-50 text-violet-900" },
};

interface Step {
  to: HousekeepingStatus;
  label: string;
}

// The next step first, then the other one people need. Skipping "being
// cleaned" is fine: not everyone marks when they start.
const STEPS: Record<string, Step[]> = {
  dirty: [
    { to: "in_progress", label: "Start cleaning" },
    { to: "clean", label: "Mark clean" },
  ],
  in_progress: [
    { to: "clean", label: "Mark clean" },
    { to: "dirty", label: "Mark dirty" },
  ],
  clean: [
    { to: "inspected", label: "Mark inspected" },
    { to: "dirty", label: "Mark dirty" },
  ],
  inspected: [{ to: "dirty", label: "Mark dirty" }],
};

// ── Views ────────────────────────────────────────────────────────────
type View = "todo" | "clean" | "inspected" | "all";

const VIEWS: {
  key: View;
  label: string;
  empty: string;
  match: (r: BoardRoom) => boolean;
}[] = [
  { key: "todo", label: "To clean", empty: "Every room is clean", match: needsCleaning },
  {
    key: "clean",
    label: "Clean",
    empty: "No rooms waiting to be inspected",
    match: (r) => r.housekeeping_status === "clean",
  },
  {
    key: "inspected",
    label: "Inspected",
    empty: "No inspected rooms",
    match: (r) => r.housekeeping_status === "inspected",
  },
  { key: "all", label: "All", empty: "No rooms yet", match: () => true },
];

interface Group {
  label: string;
  hint?: string;
  rooms: BoardRoom[];
}

const byNumber = (a: BoardRoom, b: BoardRoom) =>
  a.room_number.localeCompare(b.room_number, undefined, { numeric: true });

// The order to work in: rooms a guest is waiting for, then what is under way,
// then the empty ones, and last those nobody can clean until the guest is out.
function workOrder(rooms: BoardRoom[], day: string): Group[] {
  const first: BoardRoom[] = [];
  const started: BoardRoom[] = [];
  const empty: BoardRoom[] = [];
  const occupied: BoardRoom[] = [];
  const leaving: BoardRoom[] = [];
  for (const r of rooms) {
    if (r.housekeeping_status === "in_progress") started.push(r);
    else if (isDueOut(r, day)) leaving.push(r);
    else if (r.housekeeping_status !== "dirty") continue;
    else if (occupantOf(r) !== null) occupied.push(r);
    else if (isExpected(r, day)) first.push(r);
    else empty.push(r);
  }
  return [
    { label: "Clean first", hint: "a guest is on the way", rooms: first },
    { label: "Being cleaned", rooms: started },
    { label: "Empty rooms", rooms: empty },
    { label: "Guest staying", hint: "knock first", rooms: occupied },
    { label: "After check-out", hint: "the guest hasn't left yet", rooms: leaving },
  ].filter((g) => g.rooms.length > 0);
}

function byFloor(rooms: BoardRoom[]): Group[] {
  const m = new Map<number | null, BoardRoom[]>();
  for (const r of rooms) {
    const list = m.get(r.floor);
    if (list) list.push(r);
    else m.set(r.floor, [r]);
  }
  return [...m]
    .sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))
    .map(([floor, list]) => ({
      label: floor === null ? "No floor" : `Floor ${floor}`,
      rooms: list,
    }));
}

// What the person cleaning needs to know about the guest. No names: they don't
// need them to do the room.
function guestNote(r: BoardRoom, day: string): { text: string; urgent?: boolean } {
  const expected = isExpected(r, day);
  if (occupantOf(r) !== null) {
    const out = r.occupant_check_out ?? r.check_out;
    if (!isDueOut(r, day)) {
      return {
        text: out
          ? `Guest staying until ${formatDateShort(out)}`
          : "Guest in the room",
      };
    }
    const leaving =
      out && out < day
        ? `Guest was due out ${formatDateShort(out)}`
        : "Guest leaving today";
    return expected
      ? { text: `${leaving}, next guest arriving`, urgent: true }
      : { text: leaving };
  }
  if (expected) {
    return {
      text: isArriving(r, day)
        ? "Guest arriving today"
        : `Guest was due ${formatDateShort(r.check_in)}`,
      urgent: needsCleaning(r),
    };
  }
  if (isBlocked(r)) {
    return {
      text: r.room_status === "out_of_order" ? "Out of order" : "Under maintenance",
    };
  }
  return {
    text: r.next_check_in
      ? `Next guest ${formatDateShort(r.next_check_in)}`
      : "No guest booked",
  };
}

interface Change {
  id: string;
  number: string;
  from: HousekeepingStatus;
  to: HousekeepingStatus;
}

const UNDO_MS = 10_000;

// ── Page ─────────────────────────────────────────────────────────────
export function HousekeepingPage() {
  const auth = useAuth();
  const canManage = can(auth, "housekeeping", "manage");
  const day = toApiDate(new Date());

  // Left open on a phone all shift, so pick up check-outs without a reload.
  const dashboard = useDashboard(60_000);
  const board = dashboard.data?.roomBoard;

  // View, floor and search live in the URL so a refresh keeps them.
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find((v) => v.key === params.get("view")) ?? VIEWS[0];
  const query = params.get("q") ?? "";
  const viewBeforeSearch = useRef<View>("todo");

  function show(next: { view?: View; q?: string; floor?: string }) {
    const p = new URLSearchParams(params);
    const put = (key: string, value: string, fallback: string) =>
      value === fallback ? p.delete(key) : p.set(key, value);
    if (next.view !== undefined) put("view", next.view, "todo");
    if (next.q !== undefined) put("q", next.q, "");
    if (next.floor !== undefined) put("floor", next.floor, "");
    setParams(p, { replace: true });
  }
  // A search looks through every room, and clearing it goes back.
  function search(q: string) {
    if (q && !query) {
      viewBeforeSearch.current = view.key;
      show({ view: "all", q });
    } else if (!q && query) {
      show({ view: view.key === "all" ? viewBeforeSearch.current : view.key, q });
    } else {
      show({ q });
    }
  }

  const floors = useMemo(
    () =>
      [...new Set((board ?? []).map((r) => r.floor))]
        .filter((f): f is number => f !== null)
        .sort((a, b) => a - b),
    [board],
  );
  const wanted = params.get("floor") ?? "";
  const floor = floors.some((f) => String(f) === wanted) ? wanted : "";

  const q = query.trim().toLowerCase();
  const found = (board ?? [])
    .filter(
      (r) =>
        (floor === "" || String(r.floor) === floor) &&
        (q === "" ||
          r.room_number.toLowerCase().startsWith(q) ||
          r.room_type_name.toLowerCase().includes(q)),
    )
    .sort(byNumber);
  const groups =
    view.key === "todo"
      ? workOrder(found, day)
      : byFloor(found.filter(view.match));

  // A wrong tap moves the room out of sight, so offer the way back.
  const [change, setChange] = useState<Change | null>(null);
  const undo = useUpdateHousekeeping();
  const clearSetupButton = useSetupButtonClearance();
  useEffect(() => {
    if (!change || undo.isPending || undo.isError) return;
    const t = setTimeout(() => setChange(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [change, undo.isPending, undo.isError]);

  return (
    // Header on the canvas; only the list inside the card scrolls.
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        title="Housekeeping"
        description="Which rooms to clean, in the order they're needed"
      />

      {dashboard.isError && board && (
        <StaleNotice
          updatedAt={dashboard.dataUpdatedAt}
          onRetry={() => void dashboard.refetch()}
          retrying={dashboard.isFetching}
        />
      )}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card shadow-panel">
        <div className="flex flex-col gap-3 border-b border-border px-3 pt-3 sm:px-4 lg:flex-row-reverse lg:items-center lg:justify-between lg:pt-0">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1 lg:w-48 lg:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="Room or type"
                aria-label="Search all rooms by number or type"
                className="h-9 w-full pl-8 shadow-none"
              />
            </div>
            {floors.length > 1 && (
              <div className="w-32 shrink-0">
                <Select
                  aria-label="Floor"
                  value={floor}
                  onChange={(e) => show({ floor: e.target.value })}
                  className="h-9 shadow-none"
                >
                  <option value="">All floors</option>
                  {floors.map((f) => (
                    <option key={f} value={f}>
                      Floor {f}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          <div
            role="group"
            aria-label="Which rooms"
            className="-mx-3 flex overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:-mx-4 sm:px-2 lg:mx-0 lg:-ml-2 lg:px-0"
          >
            {VIEWS.map((v) => {
              const active = v.key === view.key;
              return (
                <button
                  key={v.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => show({ view: v.key })}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-medium transition-colors focus-visible:rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:py-4",
                    active
                      ? "border-blue-600 text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {v.label}
                  {board && (
                    <span className="text-xs font-normal tabular-nums text-muted-foreground">
                      {found.filter(v.match).length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {dashboard.isLoading ? (
          <div className="flex flex-1 items-center justify-center">
            <CenteredSpinner label="Loading rooms…" />
          </div>
        ) : !board ? (
          <div className="flex flex-1 items-center justify-center">
            <LoadError
              title="Couldn't load rooms"
              body="We can't show which rooms need cleaning right now. Check your connection and try again."
              onRetry={() => void dashboard.refetch()}
              retrying={dashboard.isFetching}
            />
          </div>
        ) : groups.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm text-muted-foreground">
              {q
                ? `No ${view.key === "all" ? "room" : `room under ${view.label}`} matches “${query.trim()}”${floor ? ` on floor ${floor}` : ""}.`
                : `${view.empty}${floor ? ` on floor ${floor}` : ""}.`}
            </p>
            {q ? (
              <Button variant="outline" size="sm" onClick={() => search("")}>
                Clear search
              </Button>
            ) : (
              floor && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => show({ floor: "" })}
                >
                  Show all floors
                </Button>
              )
            )}
          </div>
        ) : (
          <div
            key={view.key}
            className={cn("setup-button-space min-h-0 flex-1 overflow-y-auto", change && "pb-20")}
          >
            {groups.map((g) => (
              <section key={g.label} aria-label={g.label}>
                <h2 className="sticky top-0 z-10 border-b border-border bg-[#f8f9fb] px-4 py-2.5 text-xs font-semibold">
                  {g.label}
                  <span className="ml-2 font-normal text-muted-foreground">
                    {g.rooms.length}
                    {g.hint && ` · ${g.hint}`}
                  </span>
                </h2>
                <ul>
                  {g.rooms.map((r) => (
                    <RoomRow
                      key={r.room_id}
                      room={r}
                      day={day}
                      canManage={canManage}
                      // Nothing to do yet: check-out marks it dirty by itself.
                      waiting={view.key === "todo" && !needsCleaning(r)}
                      onChanged={(c) => {
                        undo.reset();
                        setChange(c);
                      }}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {change && (
          <div
            ref={clearSetupButton}
            role="status"
            className="absolute inset-x-3 bottom-3 z-20 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-primary py-2 pl-4 pr-2 text-sm text-primary-foreground shadow-xl"
          >
            <span>
              {undo.isError
                ? `Couldn't undo room ${change.number}: ${undo.error.message}`
                : `Room ${change.number}: ${META[change.to].label.toLowerCase()}`}
            </span>
            <button
              type="button"
              disabled={undo.isPending}
              onClick={() =>
                undo.mutate(
                  { id: change.id, status: change.from },
                  { onSuccess: () => setChange(null) },
                )
              }
              className="inline-flex min-h-[2.5rem] shrink-0 items-center gap-1.5 rounded-xl px-3 font-semibold hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {undo.isPending && <Spinner />}
              {undo.isError ? "Try again" : "Undo"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── One room ─────────────────────────────────────────────────────────
function RoomRow({
  room,
  day,
  canManage,
  waiting,
  onChanged,
}: {
  room: BoardRoom;
  day: string;
  canManage: boolean;
  waiting: boolean;
  onChanged: (c: Change) => void;
}) {
  const update = useUpdateHousekeeping();
  const status = room.housekeeping_status as HousekeepingStatus;
  const meta = waiting
    ? { label: "Waiting", pill: "bg-slate-100 text-slate-700" }
    : (META[status] ?? {
        label: room.housekeeping_status,
        pill: "bg-slate-100 text-slate-700",
      });
  const note = guestNote(room, day);
  const steps = canManage && !waiting ? (STEPS[status] ?? []) : [];
  const busy = update.isPending ? update.variables.status : null;

  return (
    <li className="border-b border-border px-4 py-3 text-sm sm:flex sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center sm:gap-4">
        <div className="w-14 shrink-0 text-xl font-semibold tabular-nums">
          {room.room_number}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className={cn(
              note.urgent ? "font-semibold text-blue-800" : "font-medium",
            )}
          >
            {note.text}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {room.room_type_name}
            {room.floor != null && ` · Floor ${room.floor}`}
          </div>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-1 text-center text-xs font-medium sm:w-28",
            meta.pill,
          )}
        >
          {meta.label}
        </span>
      </div>

      {steps.length > 0 && (
        // Full-width on a phone: easy to hit with one hand, or a glove.
        <div className="mt-3 flex gap-2 sm:mt-0 sm:w-[17rem] sm:shrink-0 sm:justify-end">
          {steps.map((s, i) => (
            <Button
              key={s.to}
              size="sm"
              variant={i === 0 && needsCleaning(room) ? "default" : "outline"}
              disabled={update.isPending}
              aria-label={`${s.label}, room ${room.room_number}`}
              onClick={() =>
                update.mutate(
                  { id: room.room_id, status: s.to },
                  {
                    onSuccess: () =>
                      onChanged({
                        id: room.room_id,
                        number: room.room_number,
                        from: status,
                        to: s.to,
                      }),
                  },
                )
              }
              className="h-11 flex-1 sm:h-8 sm:flex-none"
            >
              {busy === s.to && <Spinner />}
              {s.label}
            </Button>
          ))}
        </div>
      )}
      {waiting && canManage && (
        <div aria-hidden className="hidden w-[17rem] shrink-0 sm:block" />
      )}
      <ActionError error={update.error} />
    </li>
  );
}
