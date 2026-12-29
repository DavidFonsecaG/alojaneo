import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Search, Upload } from "lucide-react";
import { PageHeader } from "../components/Layout";
import { LoadError, StaleNotice } from "../components/States";
import { ActionError } from "../components/RoomBoard";
import { StatusBadge } from "../components/StatusBadge";
import { Button, buttonVariants } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";
import {
  SortableHead,
  sortRows,
  type SortState,
} from "../components/ui/sortable";
import { CenteredSpinner, Spinner } from "../components/ui/spinner";
import { useAuth } from "../lib/auth";
import { can } from "../lib/permissions";
import { useReservations, useUpdateRoomStatus } from "../lib/reservations";
import {
  formatDateShort,
  formatMoney,
  nights,
  parseApiDate,
  toApiDate,
} from "../lib/format";
import { cn } from "../lib/utils";
import type { ReservationListItem, ReservationListRoom } from "../types";

// ── Views ────────────────────────────────────────────────────────────
type View = "upcoming" | "in-house" | "past" | "cancelled" | "all";

const VIEWS: { key: View; label: string; empty: string }[] = [
  { key: "upcoming", label: "Upcoming", empty: "No upcoming arrivals" },
  { key: "in-house", label: "In-house", empty: "Nobody is checked in" },
  { key: "past", label: "Past", empty: "No past stays yet" },
  { key: "cancelled", label: "Cancelled", empty: "No cancelled bookings" },
  { key: "all", label: "All", empty: "No reservations yet" },
];

// Each view opens on the order that answers its question: who's next to
// arrive, who's next to leave, who left last.
const DEFAULT_SORT: Record<View, SortState> = {
  upcoming: { key: "check_in", dir: "asc" },
  "in-house": { key: "check_out", dir: "asc" },
  past: { key: "check_out", dir: "desc" },
  cancelled: { key: "check_in", dir: "desc" },
  all: { key: "check_in", dir: "desc" },
};

const PAGE = 100; // rows drawn at a time; a long history would freeze the page

const day = (d: string | null) => (d ? d.slice(0, 10) : "");

export function viewOf(r: ReservationListItem, today: string): Exclude<View, "all"> {
  if (r.status === "cancelled" || r.status === "no_show") return "cancelled";
  if (r.status === "checked_out") return "past";
  if (r.status === "active") return "in-house";
  // Booked, but the whole stay went by without a check-in.
  return r.check_out && day(r.check_out) < today ? "past" : "upcoming";
}

// A date that no longer fits the status, so somebody has to act.
function problemOf(r: ReservationListItem, today: string): string | null {
  if (r.status === "confirmed" && r.check_in && day(r.check_in) < today)
    return "Not checked in";
  if (r.status === "active" && r.check_out && day(r.check_out) < today)
    return "Overdue check-out";
  return null;
}

// ── Formatting ───────────────────────────────────────────────────────
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const guestName = (r: ReservationListItem) =>
  `${r.guest_first_name ?? ""} ${r.guest_last_name ?? ""}`.trim() || "Guest";

const sourceLabel = (source: string) => {
  const s = source.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// "Mon, Dec 28". The year only appears when it could be mistaken.
export function shortDay(date: string | null): string {
  if (!date) return "—";
  const d = parseApiDate(date);
  const far = Math.abs(d.getTime() - Date.now()) > 180 * 86_400_000;
  return d.toLocaleDateString("en-US", {
    weekday: far ? undefined : "short",
    month: "short",
    day: "numeric",
    year: far ? "numeric" : undefined,
  });
}

function groupLabel(date: string, view: View, today: string): string {
  if (date < today)
    return view === "in-house" ? "Overdue check-out" : "Late arrivals";
  const t = parseApiDate(today);
  const tomorrow = toApiDate(
    new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1),
  );
  if (view === "in-house") {
    if (date === today) return "Leaving today";
    return `Leaving ${date === tomorrow ? "tomorrow" : shortDay(date)}`;
  }
  if (date === today) return "Today";
  return date === tomorrow ? "Tomorrow" : shortDay(date);
}

// Rooms still part of the stay; for a cancelled booking, the ones it had.
function shownRooms(r: ReservationListItem): ReservationListRoom[] {
  const live = (r.rooms ?? []).filter(
    (x) => x.status !== "cancelled" && x.status !== "no_show",
  );
  return live.length > 0 ? live : (r.rooms ?? []);
}

export function roomsLabel(r: ReservationListItem): string {
  const rooms = shownRooms(r);
  if (rooms.length === 0) return r.room_count ? plural(r.room_count, "room") : "—";
  const numbers = rooms.map((x) => x.room_number);
  return numbers.length > 3
    ? `${numbers.slice(0, 2).join(", ")} +${numbers.length - 2}`
    : numbers.join(", ");
}

function balanceOf(r: ReservationListItem): number | null {
  if (r.total_amount_cents == null || r.paid_cents == null) return null;
  return r.total_amount_cents - r.paid_cents;
}

function sortValue(r: ReservationListItem, key: string) {
  switch (key) {
    case "guest":
      return `${r.guest_last_name} ${r.guest_first_name}`.toLowerCase();
    case "room":
      return shownRooms(r)[0]?.room_number;
    case "check_in":
      return r.check_in;
    case "check_out":
      return r.check_out;
    case "status":
      return r.status;
    case "total":
      return r.total_amount_cents;
    default:
      return null;
  }
}

// ── Next step for a booking ──────────────────────────────────────────
interface NextStep {
  label: string;
  to: "checked_in" | "checked_out";
  rooms: ReservationListRoom[];
  note: string | null;
}

function nextStep(
  r: ReservationListItem,
  today: string,
  occupants: Map<string, string>,
): NextStep | null {
  const rooms = r.rooms ?? [];
  const leaving = rooms.filter(
    (x) => x.status === "checked_in" && day(x.check_out) <= today,
  );
  if (leaving.length > 0)
    return { label: "Check out", to: "checked_out", rooms: leaving, note: null };

  const arriving = rooms.filter(
    (x) =>
      x.status === "confirmed" &&
      day(x.check_in) <= today &&
      day(x.check_out) >= today,
  );
  if (arriving.length === 0) return null;
  const notes = arriving.map((x) => {
    const occupant = occupants.get(x.room_id);
    if (occupant) return `${occupant} still in room`;
    if (x.housekeeping_status === "dirty") return "Needs cleaning";
    if (x.housekeeping_status === "in_progress") return "Being cleaned";
    return null;
  });
  return {
    label: "Check in",
    to: "checked_in",
    rooms: arriving,
    note: notes.find((n) => n !== null) ?? null,
  };
}

// ── Page ─────────────────────────────────────────────────────────────
export function ReservationsPage() {
  const auth = useAuth();
  const canCreate = can(auth, "reservations", "create");
  const canUpdate = can(auth, "reservations", "update");
  const today = toApiDate(new Date());

  // The view and search live in the URL, so Back returns to the same list.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const view = VIEWS.find((v) => v.key === params.get("view"))?.key ?? "upcoming";
  const viewBeforeSearch = useRef<View>("upcoming");
  const [sorts, setSorts] = useState(DEFAULT_SORT);
  const [limit, setLimit] = useState(PAGE);
  const sort = sorts[view];

  function show(next: { view: View; q: string }) {
    const p = new URLSearchParams();
    if (next.view !== "upcoming") p.set("view", next.view);
    if (next.q) p.set("q", next.q);
    setParams(p, { replace: true });
    setLimit(PAGE);
  }
  // Someone looking up a name rarely knows which tab it's under, so a search
  // starts across all bookings and clearing it goes back.
  function search(q: string) {
    if (q && !query) {
      viewBeforeSearch.current = view;
      show({ view: "all", q });
    } else if (!q && query) {
      show({ view: view === "all" ? viewBeforeSearch.current : view, q });
    } else {
      show({ view, q });
    }
  }
  function toggleSort(key: string) {
    setSorts((s) => ({
      ...s,
      [view]: {
        key,
        dir: s[view].key === key && s[view].dir === "asc" ? "desc" : "asc",
      },
    }));
  }

  const reservations = useReservations();
  const data = reservations.data;

  // Who is in each room right now, to warn before checking the next guest in.
  const occupants = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of data ?? []) {
      for (const x of r.rooms ?? []) {
        if (x.status === "checked_in")
          m.set(x.room_id, r.guest_last_name || r.guest_first_name);
      }
    }
    return m;
  }, [data]);

  const q = query.trim().toLowerCase();
  const byView = useMemo(() => {
    const out: Record<View, ReservationListItem[]> = {
      upcoming: [],
      "in-house": [],
      past: [],
      cancelled: [],
      all: [],
    };
    for (const r of data ?? []) {
      const hit =
        q === "" ||
        guestName(r).toLowerCase().includes(q) ||
        (r.booking_ref ?? "").toLowerCase().includes(q) ||
        (r.rooms ?? []).some((x) => x.room_number.toLowerCase() === q);
      if (!hit) continue;
      out.all.push(r);
      out[viewOf(r, today)].push(r);
    }
    return out;
  }, [data, q, today]);

  const sorted = sortRows(byView[view], sort, sortValue);
  const rows = sorted.slice(0, limit);

  // Date headings only make sense while the list is in that date's order.
  const grouped =
    (view === "upcoming" && sort.key === "check_in") ||
    (view === "in-house" && sort.key === "check_out");
  const labelOf = (r: ReservationListItem) => {
    const date = day(view === "in-house" ? r.check_out : r.check_in);
    return date ? groupLabel(date, view, today) : "No dates";
  };
  const groups: { label: string | null; count: number; rows: ReservationListItem[] }[] =
    [];
  if (grouped) {
    const counts = new Map<string, number>();
    for (const r of sorted)
      counts.set(labelOf(r), (counts.get(labelOf(r)) ?? 0) + 1);
    for (const r of rows) {
      const label = labelOf(r);
      const last = groups[groups.length - 1];
      if (last?.label === label) last.rows.push(r);
      else groups.push({ label, count: counts.get(label) ?? 0, rows: [r] });
    }
  } else {
    groups.push({ label: null, count: rows.length, rows });
  }

  // Upcoming and In-house already say the status in their name.
  const showStatus = view !== "upcoming" && view !== "in-house";
  const failed = reservations.isError && !data;
  const listState = { list: params.toString() ? `?${params}` : "" };
  const rowProps = (r: ReservationListItem) => ({
    r,
    today,
    showStatus,
    step: canUpdate ? nextStep(r, today, occupants) : null,
    listState,
  });
  const columns = showStatus ? 7 : 6;
  const hidden = sorted.length - rows.length;
  const more = hidden > 0 && (
    <Button variant="outline" onClick={() => setLimit(limit + PAGE)}>
      Show {Math.min(PAGE, hidden)} more of {hidden}
    </Button>
  );

  return (
    // Header on the canvas; only the list inside the card scrolls.
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        title="Reservations"
        description="Find a booking, or see who's arriving next"
        actions={
          <>
            {auth.user?.role === "admin" && (
              <Link
                to="/reservations/import"
                aria-label="Import reservations"
                className={buttonVariants({ variant: "outline" })}
              >
                <Upload className="h-4 w-4" />
                <span className="hidden sm:inline">Import</span>
              </Link>
            )}
            {canCreate && (
              <Link
                to="/reservations/new"
                aria-label="New reservation"
                className={buttonVariants()}
              >
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">New reservation</span>
              </Link>
            )}
          </>
        }
      />

      {reservations.isError && data && (
        <StaleNotice
          updatedAt={reservations.dataUpdatedAt}
          onRetry={() => void reservations.refetch()}
          retrying={reservations.isFetching}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card shadow-panel">
        <div className="flex flex-col gap-3 border-b border-border px-3 pt-3 sm:px-4 lg:flex-row-reverse lg:items-center lg:justify-between lg:pt-0">
          <div className="relative lg:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Guest, booking or room number"
              aria-label="Search all reservations by guest, booking or room number"
              className="h-9 w-full pl-8 shadow-none"
            />
          </div>
          <div
            role="group"
            aria-label="Which reservations"
            className="-mx-3 flex overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:-mx-4 sm:px-2 lg:mx-0 lg:-ml-2 lg:px-0"
          >
            {VIEWS.map((v) => {
              const active = v.key === view;
              return (
                <button
                  key={v.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => show({ view: v.key, q: query })}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-medium transition-colors focus-visible:rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:py-4",
                    active
                      ? "border-blue-600 text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {v.label}
                  {data && (
                    <span className="text-xs font-normal tabular-nums text-muted-foreground">
                      {byView[v.key].length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {reservations.isLoading ? (
          <div className="flex flex-1 items-center justify-center">
            <CenteredSpinner label="Loading reservations…" />
          </div>
        ) : failed ? (
          <div className="flex flex-1 items-center justify-center">
            <LoadError
              title="Couldn't load reservations"
              body="Your bookings are safe, but we can't show them right now. Check your connection and try again."
              onRetry={() => void reservations.refetch()}
              retrying={reservations.isFetching}
            />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm text-muted-foreground">
              {q
                ? `No ${view === "all" ? "" : `${VIEWS.find((v) => v.key === view)!.label.toLowerCase()} `}reservation matches “${query.trim()}”.`
                : `${VIEWS.find((v) => v.key === view)!.empty}.`}
            </p>
            {q && view !== "all" && byView.all.length > 0 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => show({ view: "all", q: query })}
              >
                Search all reservations ({byView.all.length})
              </Button>
            ) : (
              q && (
                <Button variant="outline" size="sm" onClick={() => search("")}>
                  Clear search
                </Button>
              )
            )}
          </div>
        ) : (
          <>
            {/* Phone and tablet: the columns would be cut off */}
            <div
              key={`list-${view}`}
              className="setup-button-space min-h-0 flex-1 overflow-y-auto xl:hidden"
            >
              {groups.map((g) => (
                <section key={g.label ?? "rows"} aria-label={g.label ?? undefined}>
                  {g.label && (
                    <h2 className="sticky top-0 z-10 border-b border-border bg-[#f8f9fb] px-4 py-2 text-xs font-semibold">
                      {g.label}
                      <span className="ml-2 font-normal text-muted-foreground">
                        {g.count}
                      </span>
                    </h2>
                  )}
                  <ul>
                    {g.rows.map((r) => (
                      <ListRow key={r.id} {...rowProps(r)} />
                    ))}
                  </ul>
                </section>
              ))}
              {more && <div className="p-4 text-center">{more}</div>}
            </div>

            <Table
              key={`table-${view}`}
              containerClassName="setup-button-space hidden min-h-0 flex-1 xl:block"
            >
              <TableHeader className="sticky top-0 z-10 bg-card">
                <tr>
                  <SortableHead label="Guest" sortKey="guest" sort={sort} onToggle={toggleSort} />
                  <SortableHead label="Room" sortKey="room" sort={sort} onToggle={toggleSort} />
                  <SortableHead label="Check-in" sortKey="check_in" sort={sort} onToggle={toggleSort} />
                  <SortableHead label="Check-out" sortKey="check_out" sort={sort} onToggle={toggleSort} />
                  {showStatus && (
                    <SortableHead label="Status" sortKey="status" sort={sort} onToggle={toggleSort} />
                  )}
                  <SortableHead label="Total" sortKey="total" sort={sort} onToggle={toggleSort} align="right" />
                  <TableHead className="w-32">
                    <span className="sr-only">Next step</span>
                  </TableHead>
                </tr>
              </TableHeader>
              {groups.map((g) => (
                <TableBody key={g.label ?? "rows"} className="[&_tr:last-child_td]:border-b">
                  {g.label && (
                    <tr>
                      <th
                        scope="rowgroup"
                        colSpan={columns}
                        className="border-b border-border bg-[#f8f9fb] px-4 py-2 text-left text-xs font-semibold"
                      >
                        {g.label}
                        <span className="ml-2 font-normal text-muted-foreground">
                          {g.count}
                        </span>
                      </th>
                    </tr>
                  )}
                  {g.rows.map((r) => (
                    <DesktopRow key={r.id} {...rowProps(r)} />
                  ))}
                </TableBody>
              ))}
              {more && (
                <tbody>
                  <tr>
                    <td colSpan={columns} className="p-4 text-center">
                      {more}
                    </td>
                  </tr>
                </tbody>
              )}
            </Table>
          </>
        )}
      </div>
    </div>
  );
}

// ── Rows ─────────────────────────────────────────────────────────────
interface RowProps {
  r: ReservationListItem;
  today: string;
  showStatus: boolean;
  step: NextStep | null;
  listState: { list: string };
}

function DesktopRow({ r, today, showStatus, step, listState }: RowProps) {
  const navigate = useNavigate();
  const problem = problemOf(r, today);
  const late = r.status === "active" ? "out" : "in";
  const open = () => navigate(`/reservations/${r.id}`, { state: listState });
  return (
    <TableRow className="cursor-pointer" onClick={open}>
      <TableCell className="py-3">
        {/* The row click is a mouse shortcut; this link is the keyboard,
            screen-reader and open-in-new-tab path. */}
        <Link
          to={`/reservations/${r.id}`}
          state={listState}
          onClick={(e) => e.stopPropagation()}
          className="rounded font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {guestName(r)}
        </Link>
        <div className="whitespace-nowrap text-xs text-muted-foreground">
          {r.booking_ref} · {sourceLabel(r.source)}
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap py-3 font-medium tabular-nums">
        {roomsLabel(r)}
        {step?.note && (
          <div className="text-xs font-normal text-orange-800">{step.note}</div>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap py-3 tabular-nums">
        {shortDay(r.check_in)}
        {problem && late === "in" && <Problem text={problem} />}
      </TableCell>
      <TableCell className="whitespace-nowrap py-3 tabular-nums">
        {shortDay(r.check_out)}
        {problem && late === "out" ? (
          <Problem text={problem} />
        ) : (
          r.check_in &&
          r.check_out && (
            <div className="text-xs text-muted-foreground">
              {plural(nights(r.check_in, r.check_out), "night")}
            </div>
          )
        )}
      </TableCell>
      {showStatus && (
        <TableCell className="whitespace-nowrap py-3">
          <StatusBadge status={r.status} />
        </TableCell>
      )}
      <TableCell className="whitespace-nowrap py-3 text-right tabular-nums">
        <Money r={r} />
      </TableCell>
      <TableCell className="py-2 text-right" onClick={(e) => step && e.stopPropagation()}>
        {step && <StepButton r={r} step={step} listState={listState} />}
      </TableCell>
    </TableRow>
  );
}

function ListRow({ r, today, showStatus, step, listState }: RowProps) {
  const problem = problemOf(r, today);
  return (
    <li className="border-b border-border">
      <Link
        to={`/reservations/${r.id}`}
        state={listState}
        className="flex items-start justify-between gap-3 px-4 py-3 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="min-w-0">
          <span className="block truncate font-medium">{guestName(r)}</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">
            {(r.rooms?.length ?? 0) > 0 && (
              <span className="font-medium text-foreground">
                {shownRooms(r).length === 1 ? "Room" : "Rooms"} {roomsLabel(r)}
                {" · "}
              </span>
            )}
            <span className="whitespace-nowrap">
              {formatDateShort(r.check_in)} – {formatDateShort(r.check_out)}
            </span>
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {r.booking_ref}
            {r.check_in &&
              r.check_out &&
              ` · ${plural(nights(r.check_in, r.check_out), "night")}`}
          </span>
          {problem && <Problem text={problem} />}
        </span>
        <span className="shrink-0 text-right text-sm tabular-nums">
          <Money r={r} />
          {showStatus && (
            <span className="mt-1 block">
              <StatusBadge status={r.status} />
            </span>
          )}
        </span>
      </Link>
      {step && (
        <div className="flex items-center justify-between gap-3 px-4 pb-3">
          <span className="text-xs text-orange-800">{step.note}</span>
          <StepButton r={r} step={step} listState={listState} />
        </div>
      )}
    </li>
  );
}

function Problem({ text }: { text: string }) {
  return <span className="block text-xs font-medium text-red-700">{text}</span>;
}

// The total, and what is left to collect while that still matters.
function Money({ r }: { r: ReservationListItem }) {
  const balance = balanceOf(r);
  const released = r.status === "cancelled" || r.status === "no_show";
  return (
    <>
      <span className={cn("block", released ? "text-muted-foreground" : "font-medium")}>
        {formatMoney(r.total_amount_cents)}
      </span>
      {balance !== null &&
        !released &&
        (balance > 0 ? (
          <span className="block text-xs text-amber-800">
            {r.paid_cents ? `${formatMoney(balance)} due` : "Not paid"}
          </span>
        ) : (
          <span className="block text-xs text-emerald-700">Paid</span>
        ))}
    </>
  );
}

function StepButton({
  r,
  step,
  listState,
}: {
  r: ReservationListItem;
  step: NextStep;
  listState: { list: string };
}) {
  const update = useUpdateRoomStatus(r.id);
  // Several rooms may not all move at once, so choose them on the booking.
  if (step.rooms.length > 1) {
    return (
      <Link
        to={`/reservations/${r.id}`}
        state={listState}
        aria-label={`${step.label} ${step.rooms.length} rooms for ${guestName(r)}`}
        className={buttonVariants({ variant: "outline", size: "sm" })}
      >
        {step.label} {step.rooms.length} rooms
      </Link>
    );
  }
  const room = step.rooms[0];
  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        disabled={update.isPending}
        aria-label={`${step.label} ${guestName(r)}, room ${room.room_number}`}
        onClick={() => update.mutate({ roomId: room.id, status: step.to })}
      >
        {update.isPending && <Spinner />}
        {step.label}
      </Button>
      <ActionError error={update.error} />
    </div>
  );
}
