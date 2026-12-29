import { useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Search, ChevronDown, Settings } from "lucide-react";
import { PageHeader } from "../components/Layout";
import {
  ActionError,
  RoomDialog,
  isArriving,
  isBlocked,
  isDueOut,
  isExpected,
  isFree,
  needsCleaning,
  nextCleaningStep,
  occupantOf,
} from "../components/RoomBoard";
import { Button, buttonVariants } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { LoadError, StaleNotice } from "../components/States";
import { CenteredSpinner, Spinner } from "../components/ui/spinner";
import { useAuth } from "../lib/auth";
import { useDashboard } from "../lib/dashboard";
import { can } from "../lib/permissions";
import { useRoomTypes, useUpdateHousekeeping } from "../lib/setup";
import { useUpdateRoomStatus } from "../lib/reservations";
import { formatDateShort, nights, toApiDate } from "../lib/format";
import { cn } from "../lib/utils";
import type { DashboardRoomBoardItem as BoardRoom } from "../types";

// ── Views ────────────────────────────────────────────────────────────
type View = "all" | "free" | "arriving" | "in-house" | "due-out" | "clean" | "blocked";

const VIEWS: {
  key: View;
  label: string;
  empty: string;
  match: (r: BoardRoom, day: string) => boolean;
}[] = [
  { key: "all", label: "All", empty: "No rooms yet", match: () => true },
  { key: "free", label: "Free", empty: "No free rooms tonight", match: isFree },
  { key: "arriving", label: "Arriving", empty: "Nobody left to check in", match: isExpected },
  {
    key: "in-house",
    label: "In-house",
    empty: "Nobody is checked in",
    match: (r) => occupantOf(r) !== null,
  },
  { key: "due-out", label: "Due out", empty: "Nobody is due out", match: isDueOut },
  { key: "clean", label: "To clean", empty: "Every room is clean", match: needsCleaning },
  {
    key: "blocked",
    label: "Out of service",
    empty: "Every room is in service",
    match: isBlocked,
  },
];

type Grouping = "type" | "floor";
const GROUPING_KEY = "alojaneo.rooms.grouping";

function readGrouping(): Grouping {
  try {
    return localStorage.getItem(GROUPING_KEY) === "floor" ? "floor" : "type";
  } catch {
    return "type";
  }
}

const fullName = (first: string | null | undefined, last: string | null) =>
  [first, last].filter(Boolean).join(" ") || "Guest";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function matchesSearch(r: BoardRoom, q: string): boolean {
  if (!q) return true;
  return (
    r.room_number.toLowerCase().startsWith(q) ||
    r.room_type_name.toLowerCase().includes(q) ||
    (occupantOf(r) !== null &&
      fullName(r.occupant_first_name, occupantOf(r)).toLowerCase().includes(q)) ||
    (r.stay_status === "confirmed" &&
      fullName(r.guest_first_name, r.guest_last_name).toLowerCase().includes(q))
  );
}

// Shared by the column headings and the rows so they stay aligned.
const COLUMNS =
  "xl:grid-cols-[10rem_minmax(0,1.4fr)_minmax(0,1fr)_9rem_7.5rem] xl:gap-x-5";

export function RoomsPage() {
  const auth = useAuth();
  const isAdmin = auth.user?.role === "admin";
  const day = toApiDate(new Date());

  // The same data as the dashboard's board, so the two always agree.
  const dashboard = useDashboard();
  const board = dashboard.data?.roomBoard;
  const roomTypes = useRoomTypes();

  // View and search live in the URL so a refresh or the back button keeps them.
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find((v) => v.key === params.get("view")) ?? VIEWS[0];
  const query = params.get("q") ?? "";
  const viewBeforeSearch = useRef<View>("all");

  const [grouping, setGrouping] = useState<Grouping>(readGrouping);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [openId, setOpenId] = useState<string | null>(null);

  function show(next: { view: View; q: string }) {
    const p = new URLSearchParams();
    if (next.view !== "all") p.set("view", next.view);
    if (next.q) p.set("q", next.q);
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
      show({ view: view.key, q });
    }
  }
  function changeGrouping(g: Grouping) {
    setGrouping(g);
    try {
      localStorage.setItem(GROUPING_KEY, g);
    } catch {
      /* ignore */
    }
  }
  function toggleGroup(label: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(label)) next.add(label);
      return next;
    });
  }

  const q = query.trim().toLowerCase();
  const found = useMemo(
    () => (board ?? []).filter((r) => matchesSearch(r, q)),
    [board, q],
  );
  const rows = found.filter((r) => view.match(r, day));

  const groups = useMemo(() => {
    const m = new Map<string, { floor: number | null; rooms: BoardRoom[] }>();
    for (const r of rows) {
      const label =
        grouping === "type"
          ? r.room_type_name
          : r.floor != null
            ? `Floor ${r.floor}`
            : "No floor";
      const g = m.get(label);
      if (g) g.rooms.push(r);
      else m.set(label, { floor: r.floor, rooms: [r] });
    }
    const list = [...m].map(([label, g]) => ({ label, ...g }));
    list.sort((a, b) =>
      grouping === "floor"
        ? (a.floor ?? Infinity) - (b.floor ?? Infinity)
        : a.label.localeCompare(b.label),
    );
    for (const g of list) {
      g.rooms.sort((a, b) =>
        a.room_number.localeCompare(b.room_number, undefined, { numeric: true }),
      );
    }
    return list;
  }, [rows, grouping]);

  const sleeps = new Map(
    (roomTypes.data ?? []).map((t) => [t.name, t.max_occupancy]),
  );
  const open = board?.find((r) => r.room_id === openId);

  return (
    // Header on the canvas; only the list inside the card scrolls.
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        title="Rooms"
        description="Find a free room, and see what each one needs"
        actions={
          isAdmin && (
            <Link
              to="/settings#rooms"
              aria-label="Set up rooms"
              className={buttonVariants({ variant: "outline" })}
            >
              <Settings className="h-4 w-4" />
              <span className="hidden sm:inline">Set up rooms</span>
            </Link>
          )
        }
      />

      {dashboard.isError && board && (
        <StaleNotice
          updatedAt={dashboard.dataUpdatedAt}
          onRetry={() => void dashboard.refetch()}
          retrying={dashboard.isFetching}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card shadow-panel">
        <div className="flex flex-col gap-3 border-b border-border px-3 pt-3 sm:px-4 xl:flex-row-reverse xl:items-center xl:justify-between xl:pt-0">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1 xl:w-48 xl:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="Room or guest"
                aria-label="Search all rooms by number, type or guest"
                className="h-9 w-full pl-8 shadow-none"
              />
            </div>
            <div
              role="group"
              aria-label="Group rooms by"
              className="flex shrink-0 rounded-lg bg-muted p-0.5 text-xs"
            >
              {(["type", "floor"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={grouping === g}
                  onClick={() => changeGrouping(g)}
                  className={cn(
                    "rounded-md px-2.5 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    grouping === g
                      ? "bg-card font-medium text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {g === "floor" ? "By floor" : "By type"}
                </button>
              ))}
            </div>
          </div>
          <div
            role="group"
            aria-label="Which rooms"
            className="-mx-3 flex overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:-mx-4 sm:px-2 xl:mx-0 xl:-ml-2 xl:px-0"
          >
            {VIEWS.map((v) => {
              const active = v.key === view.key;
              return (
                <button
                  key={v.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => show({ view: v.key, q: query })}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-medium transition-colors focus-visible:rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring xl:py-4",
                    active
                      ? "border-blue-600 text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {v.label}
                  {board && (
                    <span className="text-xs font-normal tabular-nums text-muted-foreground">
                      {found.filter((r) => v.match(r, day)).length}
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
              body="We can't show which rooms are free right now. Check your connection and try again."
              onRetry={() => void dashboard.refetch()}
              retrying={dashboard.isFetching}
            />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm text-muted-foreground">
              {q
                ? `No ${view.key === "all" ? "room" : `room under ${view.label}`} matches “${query.trim()}”.`
                : `${view.empty}.`}
            </p>
            {q ? (
              <Button variant="outline" size="sm" onClick={() => search("")}>
                Clear search
              </Button>
            ) : (
              board.length === 0 &&
              isAdmin && (
                <Link to="/settings#rooms" className={buttonVariants()}>
                  Add room types and rooms
                </Link>
              )
            )}
          </div>
        ) : (
          <div
            key={view.key}
            className="setup-button-space min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]"
          >
            <div
              aria-hidden
              className={cn(
                "sticky top-0 z-20 hidden h-10 items-center border-b border-border bg-card px-4 text-xs font-medium text-muted-foreground xl:grid",
                COLUMNS,
              )}
            >
              <span>Room</span>
              <span>Today</span>
              <span>Next arrival</span>
              <span>Cleaning</span>
            </div>
            {groups.map((g) => {
              // A search or filter always shows what it found.
              const canCollapse = view.key === "all" && !q;
              const isCollapsed = canCollapse && collapsed.has(g.label);
              const max = grouping === "type" ? sleeps.get(g.label) : undefined;
              const free = g.rooms.filter((r) => isFree(r, day)).length;
              const heading = (
                <>
                  {canCollapse && (
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                        isCollapsed && "-rotate-90",
                      )}
                    />
                  )}
                  <span className="truncate font-semibold">{g.label}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {max && <span>Sleeps {max} · </span>}
                    {canCollapse
                      ? `${free} of ${g.rooms.length} free`
                      : plural(g.rooms.length, "room")}
                  </span>
                </>
              );
              return (
                <section key={g.label} aria-label={g.label}>
                  <h2 className="sticky top-0 z-10 border-b border-border bg-[#f8f9fb] text-xs xl:top-10">
                    {canCollapse ? (
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleGroup(g.label)}
                        className="flex w-full items-center gap-2 px-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        {heading}
                      </button>
                    ) : (
                      <span className="flex items-center gap-2 px-4 py-2.5">
                        {heading}
                      </span>
                    )}
                  </h2>
                  {!isCollapsed && (
                    <ul>
                      {g.rooms.map((r) => (
                        <RoomRow
                          key={r.room_id}
                          room={r}
                          day={day}
                          detail={
                            grouping === "floor"
                              ? r.room_type_name
                              : r.floor != null
                                ? `Floor ${r.floor}`
                                : null
                          }
                          onOpen={() => setOpenId(r.room_id)}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {open && (
        <RoomDialog
          key={open.room_id}
          room={open}
          day={day}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

// ── One room ─────────────────────────────────────────────────────────
interface Tonight {
  label: string;
  tone: string;
  name?: string;
  dates?: string;
  problem?: string;
}

function tonightOf(r: BoardRoom, day: string): Tonight {
  const occupant = occupantOf(r);
  if (occupant !== null) {
    const out = r.occupant_check_out ?? r.check_out;
    const due = isDueOut(r, day);
    return {
      label: due ? "Due out" : "In-house",
      tone: due ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-900",
      name: fullName(r.occupant_first_name, occupant),
      dates: `${formatDateShort(r.occupant_check_in ?? r.check_in)} – ${formatDateShort(out)}`,
      problem: out && out < day ? `Was due out ${formatDateShort(out)}` : undefined,
    };
  }
  if (isExpected(r, day)) {
    return {
      label: "Arriving",
      tone: "bg-blue-50 text-blue-900",
      name: fullName(r.guest_first_name, r.guest_last_name),
      dates: `${formatDateShort(r.check_in)} – ${formatDateShort(r.check_out)}`,
      problem: isArriving(r, day)
        ? undefined
        : `Was due ${formatDateShort(r.check_in)}`,
    };
  }
  if (isBlocked(r)) {
    return {
      label: r.room_status === "out_of_order" ? "Out of order" : "Maintenance",
      tone: "bg-slate-100 text-slate-700",
    };
  }
  return { label: "Free", tone: "bg-card text-foreground ring-1 ring-inset ring-border" };
}

function RoomRow({
  room,
  day,
  detail,
  onOpen,
}: {
  room: BoardRoom;
  day: string;
  detail: string | null;
  onOpen: () => void;
}) {
  const tonight = tonightOf(room, day);
  const free = isFree(room, day);
  const turnover = occupantOf(room) !== null && isExpected(room, day);
  return (
    <li
      className={cn(
        "relative grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-start gap-x-3 border-b border-border px-4 py-3 text-sm transition-colors hover:bg-muted/50 xl:min-h-[4rem] xl:items-center",
        COLUMNS,
      )}
    >
      <div className="row-span-3 min-w-0 xl:row-span-1">
        {/* Stretched over the row, so anywhere that isn't a button opens it. */}
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Room ${room.room_number}, ${tonight.label}${tonight.name ? `, ${tonight.name}` : ""}`}
          className="text-base font-semibold tabular-nums after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
        >
          {room.room_number}
        </button>
        {detail && (
          <div className="text-xs text-muted-foreground xl:truncate" title={detail}>
            {detail}
          </div>
        )}
      </div>

      <div className="min-w-0 sm:flex sm:items-center sm:gap-3">
        <span
          className={cn(
            "inline-block shrink-0 rounded-full px-2.5 py-1 text-center text-xs font-medium sm:w-24",
            tonight.tone,
          )}
        >
          {tonight.label}
        </span>
        {tonight.name && (
          <div className="mt-1 min-w-0 sm:mt-0">
            <div className="truncate font-medium">{tonight.name}</div>
            <div
              className={cn(
                "text-xs",
                tonight.problem ? "font-medium text-red-700" : "text-muted-foreground",
              )}
            >
              {tonight.problem ?? tonight.dates}
            </div>
          </div>
        )}
      </div>

      <div className="col-span-2 col-start-2 min-w-0 empty:hidden xl:col-span-1 xl:col-start-auto">
        {turnover ? (
          <span className="mt-1 block truncate text-xs font-medium text-blue-800 xl:mt-0 xl:text-sm">
            <span className="xl:hidden">Next: </span>
            {fullName(room.guest_first_name, room.guest_last_name)},{" "}
            {isArriving(room, day) ? "today" : "late"}
          </span>
        ) : room.next_check_in ? (
          <>
            <span className="text-xs text-muted-foreground xl:hidden">
              Next arrival{" "}
            </span>
            <span className="text-xs xl:text-sm">
              {formatDateShort(room.next_check_in)}
            </span>
            {free && (
              <span className="text-xs text-muted-foreground xl:block">
                <span className="xl:hidden"> · </span>
                Free for {plural(nights(day, room.next_check_in), "night")}
              </span>
            )}
          </>
        ) : (
          room.next_check_in === null && (
            <span className="hidden text-muted-foreground xl:inline">
              None booked
            </span>
          )
        )}
      </div>

      <Cleaning room={room} />

      <div className="relative z-10 col-start-3 row-start-1 justify-self-end empty:hidden xl:col-start-5">
        <NextStep room={room} day={day} />
      </div>
    </li>
  );
}

const CLEANING_LABEL: Record<string, string> = {
  dirty: "Needs cleaning",
  in_progress: "Being cleaned",
  clean: "Clean",
  inspected: "Inspected",
};

function Cleaning({ room }: { room: BoardRoom }) {
  const auth = useAuth();
  const update = useUpdateHousekeeping();
  const step = nextCleaningStep(room.housekeeping_status);
  return (
    // Below xl there is no column to fill, so only say it when it needs doing.
    <div
      className={cn(
        "col-span-2 col-start-2 flex-wrap items-center gap-x-2 xl:col-span-1 xl:col-start-auto xl:block",
        step ? "flex" : "hidden",
      )}
    >
      <div
        className={cn(
          "text-xs xl:text-sm",
          step ? "font-medium text-orange-800" : "text-muted-foreground",
        )}
      >
        {CLEANING_LABEL[room.housekeeping_status] ?? room.housekeeping_status}
      </div>
      {step && can(auth, "housekeeping", "manage") && (
        <button
          type="button"
          disabled={update.isPending}
          aria-label={`${step.label}, room ${room.room_number}`}
          onClick={() => update.mutate({ id: room.room_id, status: step.to })}
          className="relative z-10 -ml-1 inline-flex min-h-[2.25rem] items-center gap-1.5 rounded px-1 text-xs font-medium text-blue-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 xl:min-h-[1.5rem]"
        >
          {update.isPending && <Spinner />}
          {step.label}
        </button>
      )}
      <ActionError error={update.error} />
    </div>
  );
}

// The one thing the front desk would do with this room now, if anything.
function NextStep({ room, day }: { room: BoardRoom; day: string }) {
  const auth = useAuth();
  if (isDueOut(room, day)) {
    return (
      <StayButton
        label="Check out"
        to="checked_out"
        reservationId={room.occupant_reservation_id}
        stayId={room.occupant_reservation_room_id}
        who={`${fullName(room.occupant_first_name, occupantOf(room))}, room ${room.room_number}`}
      />
    );
  }
  if (occupantOf(room) === null && isExpected(room, day)) {
    return (
      <StayButton
        label="Check in"
        to="checked_in"
        reservationId={room.reservation_id}
        stayId={room.reservation_room_id}
        who={`${fullName(room.guest_first_name, room.guest_last_name)}, room ${room.room_number}`}
      />
    );
  }
  if (isFree(room, day) && can(auth, "reservations", "create")) {
    return (
      <Link
        to={`/reservations/new?roomId=${room.room_id}&checkIn=${day}`}
        aria-label={`Book room ${room.room_number}`}
        className={buttonVariants({ variant: "outline", size: "sm" })}
      >
        Book
      </Link>
    );
  }
  return null;
}

function StayButton({
  label,
  to,
  reservationId,
  stayId,
  who,
}: {
  label: string;
  to: "checked_in" | "checked_out";
  reservationId: string | null | undefined;
  stayId: string | null | undefined;
  who: string;
}) {
  const auth = useAuth();
  const update = useUpdateRoomStatus(reservationId ?? "");
  if (!stayId || !can(auth, "reservations", "update")) return null;
  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        disabled={update.isPending}
        aria-label={`${label} ${who}`}
        onClick={() => update.mutate({ roomId: stayId, status: to })}
      >
        {update.isPending && <Spinner />}
        {label}
      </Button>
      <ActionError error={update.error} />
    </div>
  );
}
