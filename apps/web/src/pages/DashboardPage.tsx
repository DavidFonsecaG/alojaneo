import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type ComponentType,
} from "react";
import { Link } from "react-router-dom";
import {
  LogIn,
  LogOut,
  CalendarPlus,
  XCircle,
  UserX,
  CheckCircle2,
} from "lucide-react";
import { PageHeader } from "../components/Layout";
import { GettingStarted } from "../components/GettingStarted";
import { LoadError, StaleNotice } from "../components/States";
import { StatusBadge } from "../components/StatusBadge";
import { Button } from "../components/ui/button";
import { CenteredSpinner, Spinner } from "../components/ui/spinner";
import { useDashboard, useOccupancy } from "../lib/dashboard";
import { useUpdateRoomStatus } from "../lib/reservations";
import { useUiPrefs } from "../lib/prefs";
import { parseApiDate, toApiDate, formatMoney } from "../lib/format";
import { cn } from "../lib/utils";
import type {
  DashboardArrival,
  DashboardDeparture,
  DashboardData,
  DashboardRoomBoardItem,
  OccupancySpan,
  ReservationRoomStatus,
} from "../types";

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SPANS: OccupancySpan[] = ["day", "week", "month"];
const today = () => toApiDate(new Date());

function relativeTime(isoStr: string): string {
  const diff = Date.now() - new Date(isoStr).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(isoStr).toLocaleDateString();
}

function initials(first: string, last: string) {
  return ((first[0] ?? "") + (last[0] ?? "")).toUpperCase() || "–";
}

// Count a value up from 0 on mount / when the target changes — the small
// dashboard flourish. Honours the user's reduce-motion preference (jumps
// straight to the value) and cleans up its animation frame.
function useCountUp(target: number, enabled: boolean): number {
  const { reduceMotion } = useUiPrefs();
  const [val, setVal] = useState(0);
  const raf = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!enabled) return;
    if (reduceMotion) {
      setVal(target);
      return;
    }
    const dur = 700;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      setVal(Math.round(target * eased));
      if (k < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [target, enabled, reduceMotion]);

  return val;
}

function CountNum({
  value,
  loading,
  format,
}: {
  value: number;
  loading: boolean;
  format?: (n: number) => string;
}) {
  const v = useCountUp(value, !loading);
  if (loading) return <>–</>;
  return <>{format ? format(v) : v}</>;
}

export function DashboardPage() {
  const dash = useDashboard();
  const data = dash.data;
  const loading = dash.isLoading;

  const rs = data?.roomStatus;
  const occupied = rs?.occupied ?? 0;
  const available = rs?.available ?? 0;
  const inHouse = rs?.inHouse;
  const total = rs?.total ?? 0;
  const pct = total ? Math.round((100 * occupied) / total) : 0;
  const arrivals = data?.arrivingToday ?? [];
  const departures = data?.departingToday ?? [];
  const revenue = data?.revenueToday;
  const notCheckedIn = arrivals.filter((a) => a.status === "confirmed").length;
  const stillInRoom = departures.filter((d) => d.status === "checked_in").length;

  // Without data every card below would read as an empty hotel.
  if (dash.isError && !data) {
    return (
      <>
        <PageHeader
          title="Dashboard"
          description="Today at your hotel, at a glance."
        />
        <div className="rounded-3xl bg-card shadow-panel">
          <LoadError
            title="Couldn't load today's dashboard"
            body="Arrivals, departures and room status aren't available right now. Check your connection and try again."
            onRetry={() => dash.refetch()}
            retrying={dash.isFetching}
          />
        </div>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title="Dashboard"
        description="Today at your hotel, at a glance."
      />

      {dash.isError && (
        <StaleNotice
          updatedAt={dash.dataUpdatedAt}
          onRetry={() => dash.refetch()}
          retrying={dash.isFetching}
        />
      )}

      <GettingStarted />

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <KpiOccupancy pct={pct} occupied={occupied} total={total} loading={loading} />
        <Kpi
          label="Arrivals today"
          value={<CountNum value={arrivals.length} loading={loading} />}
          sub={notCheckedIn > 0 ? `${notCheckedIn} not yet checked in` : "all checked in"}
          delay="0.05s"
        />
        <Kpi
          label="Departures today"
          value={<CountNum value={departures.length} loading={loading} />}
          sub={stillInRoom > 0 ? `${stillInRoom} still in room` : "all departed"}
          delay="0.10s"
        />
        <Kpi
          label="In-house"
          value={
            <CountNum
              value={inHouse ?? 0}
              loading={loading || inHouse === undefined}
            />
          }
          sub={`${available} room${available === 1 ? "" : "s"} free tonight`}
          delay="0.15s"
        />
        <Kpi
          label="Revenue today"
          value={
            <CountNum
              value={revenue?.cents ?? 0}
              loading={loading}
              format={(c) => formatMoney(c, revenue?.currency ?? "USD")}
            />
          }
          sub="collected"
          delay="0.20s"
        />
      </div>

      {/* Today's work, in cards of similar height */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <ArrivalsCard rows={arrivals} loading={loading} />
        <DeparturesCard rows={departures} loading={loading} />
        <Housekeeping board={data?.roomBoard ?? []} loading={loading} />
      </div>

      {/* The board grows with the hotel, so it gets a row of its own */}
      <RoomBoard board={data?.roomBoard ?? []} loading={loading} />

      {/* Secondary: occupancy trend + activity feed */}
      <div className="grid gap-3 lg:grid-cols-3">
        <OccupancyCard />
        <RecentActivityCard data={data} loading={loading} />
      </div>
    </div>
  );
}

// ── KPI cards ────────────────────────────────────────────────────────
function Card({
  className,
  delay,
  children,
}: {
  className?: string;
  delay?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn("animate-fade-up rounded-3xl bg-card shadow-panel", className)}
      style={delay ? { animationDelay: delay } : undefined}
    >
      {children}
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  delay,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  delay?: string;
}) {
  return (
    <Card delay={delay} className="p-4 sm:p-5">
      <div className="text-[0.8125rem] font-medium text-muted-foreground">
        {label}
      </div>
      <div className="mt-1.5 text-[1.75rem] font-semibold leading-none tabular-nums">
        {value}
      </div>
      {sub && <div className="mt-2 text-xs text-muted-foreground">{sub}</div>}
    </Card>
  );
}

function KpiOccupancy({
  pct,
  occupied,
  total,
  loading,
}: {
  pct: number;
  occupied: number;
  total: number;
  loading: boolean;
}) {
  const animated = useCountUp(pct, !loading);
  return (
    <Card className="relative overflow-hidden bg-blue-500 p-4 text-white sm:p-5">
      <div className="text-[0.8125rem] font-medium text-white/75">Occupancy</div>
      <div className="mt-1.5 text-[1.75rem] font-semibold leading-none tabular-nums">
        {loading ? "–" : `${animated}%`}
      </div>
      <div className="mt-2 text-xs text-white/75">
        {loading ? "\u00a0" : `${occupied} of ${total} rooms tonight`}
      </div>
      <OccupancyRing pct={loading ? 0 : animated} />
    </Card>
  );
}

function OccupancyRing({ pct }: { pct: number }) {
  return (
    <svg
      viewBox="0 0 36 36"
      className="absolute right-4 top-4 h-11 w-11"
      aria-hidden
    >
      <circle
        cx="18"
        cy="18"
        r="15.9"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="3.4"
      />
      <circle
        cx="18"
        cy="18"
        r="15.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeDasharray={`${pct} 100`}
        transform="rotate(-90 18 18)"
        style={{ transition: "stroke-dasharray 0.3s ease-out" }}
      />
    </svg>
  );
}

// ── Room board ───────────────────────────────────────────────────────
type BoardState = "in" | "arr" | "out" | "gone" | "dirty" | "free";

const BOARD_STYLES: Record<
  BoardState,
  { label: string; chip: string; dot: string }
> = {
  in: { label: "In-house", chip: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  arr: { label: "Arriving", chip: "bg-blue-50 text-blue-700", dot: "bg-blue-500" },
  out: { label: "Due out", chip: "bg-amber-50 text-amber-700", dot: "bg-amber-500" },
  gone: { label: "Checked out", chip: "bg-slate-100 text-slate-500", dot: "bg-slate-400" },
  dirty: { label: "Dirty", chip: "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200", dot: "bg-orange-400" },
  free: { label: "Free", chip: "bg-card text-muted-foreground ring-1 ring-inset ring-border", dot: "bg-slate-300" },
};

// Whoever is physically in the room decides its state; a booking that hasn't
// checked in yet never makes a room read as in-house.
function boardState(r: DashboardRoomBoardItem, day: string): BoardState {
  if (r.occupant_last_name != null) {
    return r.occupant_check_out != null && r.occupant_check_out <= day
      ? "out"
      : "in";
  }
  // Only reached with an API that does not send the occupant fields yet.
  if (r.stay_status === "checked_in") return r.check_out === day ? "out" : "in";
  if (r.stay_status === "confirmed") return "arr";
  if (r.stay_status === "checked_out") return "gone";
  return r.housekeeping_status === "dirty" ? "dirty" : "free";
}

// The guest due in today while someone else is still in the room.
function nextGuest(r: DashboardRoomBoardItem, day: string): string | null {
  return r.occupant_last_name != null &&
    r.stay_status === "confirmed" &&
    r.check_in === day
    ? r.guest_last_name
    : null;
}

// Cleaning still to do, whatever the booking state.
function cleaningNote(r: DashboardRoomBoardItem): string | null {
  if (r.housekeeping_status === "dirty") return "Dirty";
  if (r.housekeeping_status === "in_progress") return "Cleaning";
  return null;
}

function RoomBoard({
  board,
  loading,
}: {
  board: DashboardRoomBoardItem[];
  loading: boolean;
}) {
  const day = today();
  // Preserve the server's room-type order while grouping.
  const groups: { type: string; rooms: DashboardRoomBoardItem[] }[] = [];
  for (const r of board) {
    let g = groups.find((x) => x.type === r.room_type_name);
    if (!g) {
      g = { type: r.room_type_name, rooms: [] };
      groups.push(g);
    }
    g.rooms.push(r);
  }

  const legend: BoardState[] = ["in", "arr", "out", "dirty", "free"];

  return (
    <Card delay="0.24s" className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Room board · today</h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {legend.map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span className={cn("h-2 w-2 rounded-sm", BOARD_STYLES[s].dot)} />
              {BOARD_STYLES[s].label}
            </span>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex h-40 items-center justify-center">
          <CenteredSpinner />
        </div>
      ) : groups.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No rooms yet. Add rooms to see the board.
        </p>
      ) : (
        <div
          className={cn(
            "mt-4 grid gap-x-6 gap-y-5",
            groups.length > 1 && "md:grid-cols-2",
            groups.length > 2 && "xl:grid-cols-3",
          )}
        >
          {groups.map((g) => (
            <div
              key={g.type}
              // A very large type would tower over its neighbours in one column.
              className={cn("min-w-0", g.rooms.length > 15 && "col-span-full")}
            >
              <div className="mb-1.5 text-sm font-semibold">
                {g.type}
                <span className="ml-1 font-normal text-muted-foreground">
                  · {g.rooms.length}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {g.rooms.map((r) => {
                  const st = boardState(r, day);
                  const next = nextGuest(r, day);
                  const cleaning = cleaningNote(r);
                  const sub =
                    st === "free"
                      ? cleaning
                        ? null
                        : "free"
                      : st === "dirty"
                        ? null
                        : (r.occupant_last_name ?? r.guest_last_name);
                  return (
                    <div
                      key={r.room_id}
                      title={[
                        `Room ${r.room_number}`,
                        BOARD_STYLES[st].label,
                        sub !== "free" && sub,
                        next && `${next} arriving today`,
                        st !== "dirty" && cleaning,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      className={cn(
                        "min-w-[3.25rem] max-w-[7rem] rounded-lg px-2 py-1 text-center text-xs font-semibold transition-transform hover:-translate-y-px",
                        BOARD_STYLES[st].chip,
                      )}
                    >
                      {r.room_number}
                      {sub && (
                        <span className="mt-0.5 block truncate text-[11px] font-medium">
                          {sub}
                        </span>
                      )}
                      {next && (
                        <span className="mt-0.5 block truncate text-[11px] font-medium text-blue-700">
                          then {next}
                        </span>
                      )}
                      {cleaning && (
                        <span className="mt-0.5 block text-[11px] font-semibold text-orange-700">
                          {cleaning}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ── Housekeeping ─────────────────────────────────────────────────────
const HK_META: { key: string; label: string; bar: string; dot: string }[] = [
  { key: "clean", label: "Clean", bar: "bg-emerald-500", dot: "bg-emerald-500" },
  { key: "dirty", label: "Dirty", bar: "bg-orange-400", dot: "bg-orange-400" },
  { key: "in_progress", label: "In progress", bar: "bg-blue-500", dot: "bg-blue-500" },
  { key: "inspected", label: "Inspected", bar: "bg-slate-400", dot: "bg-slate-400" },
];

function Housekeeping({
  board,
  loading,
}: {
  board: DashboardRoomBoardItem[];
  loading: boolean;
}) {
  const counts: Record<string, number> = {
    clean: 0,
    dirty: 0,
    in_progress: 0,
    inspected: 0,
  };
  for (const r of board) {
    if (r.housekeeping_status in counts) counts[r.housekeeping_status]++;
  }
  const total = board.length || 1;

  return (
    <Card delay="0.3s" className="p-4 sm:p-5 md:col-span-2 xl:col-span-1">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Housekeeping</h2>
        <span className="text-xs text-muted-foreground">{board.length} rooms</span>
      </div>
      {loading ? (
        <div className="flex h-24 items-center justify-center">
          <CenteredSpinner />
        </div>
      ) : (
        <>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-muted">
            {HK_META.map((m) =>
              counts[m.key] > 0 ? (
                <div
                  key={m.key}
                  className={cn("h-full origin-left animate-grow-x", m.bar)}
                  style={{ width: `${(100 * counts[m.key]) / total}%` }}
                />
              ) : null,
            )}
          </div>
          <div className="mt-3 divide-y divide-border">
            {HK_META.map((m) => (
              <div key={m.key} className="flex items-center justify-between py-2 text-sm">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <span className={cn("h-2 w-2 rounded-sm", m.dot)} />
                  {m.label}
                </span>
                <span className="font-semibold tabular-nums">{counts[m.key]}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

// ── Arrivals / Departures rail ───────────────────────────────────────
function RailRow({
  first,
  last,
  sub,
  status,
  action,
}: {
  first: string;
  last: string;
  sub: string;
  status: ReservationRoomStatus;
  action?: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-500/10 text-xs font-semibold text-blue-600">
        {initials(first, last)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">
          {first} {last}
        </div>
        <div className="truncate text-xs text-muted-foreground">{sub}</div>
      </div>
      {action ?? <StatusBadge status={status} />}
    </li>
  );
}

// Long lists start short so one busy card doesn't stretch the whole row. The
// button says how much of the hidden part still needs doing.
const RAIL_ROWS = 5;

function RailList<T extends { reservation_room_id: string }>({
  rows,
  isPending,
  pendingLabel,
  renderRow,
}: {
  rows: T[];
  isPending: (row: T) => boolean;
  pendingLabel: string;
  renderRow: (row: T) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  // Never hide a single row: the button would take the same space.
  const collapsible = rows.length > RAIL_ROWS + 1;
  const visible = collapsible && !expanded ? rows.slice(0, RAIL_ROWS) : rows;
  const hidden = rows.slice(RAIL_ROWS);
  const pending = hidden.filter(isPending).length;
  return (
    <>
      <ul className="mt-1 divide-y divide-border">{visible.map(renderRow)}</ul>
      {collapsible && (
        <Button
          size="sm"
          variant="ghost"
          className="mt-1 w-full"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded
            ? "Show fewer"
            : `Show ${hidden.length} more${pending ? ` · ${pending} ${pendingLabel}` : ""}`}
        </Button>
      )}
    </>
  );
}

function ArrivalsCard({
  rows,
  loading,
}: {
  rows: DashboardArrival[];
  loading: boolean;
}) {
  return (
    <Card delay="0.24s" className="p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Arrivals today</h2>
        <Link to="/reservations" className="text-sm font-medium text-blue-500 hover:underline">
          {rows.length}
        </Link>
      </div>
      {loading ? (
        <div className="flex h-28 items-center justify-center">
          <CenteredSpinner />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No arrivals today.
        </p>
      ) : (
        <RailList
          rows={rows}
          isPending={(r) => r.status === "confirmed"}
          pendingLabel="to check in"
          renderRow={(r) => <ArrivalRow key={r.reservation_room_id} arrival={r} />}
        />
      )}
    </Card>
  );
}

function ArrivalRow({ arrival }: { arrival: DashboardArrival }) {
  const mutation = useUpdateRoomStatus(arrival.reservation_id);
  const canCheckIn = arrival.status === "confirmed";
  return (
    <RailRow
      first={arrival.first_name}
      last={arrival.last_name}
      sub={`Room ${arrival.room_number} · ${arrival.room_type_name}`}
      status={arrival.status}
      action={
        canCheckIn ? (
          <Button
            size="sm"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() =>
              mutation.mutate({
                roomId: arrival.reservation_room_id,
                status: "checked_in",
              })
            }
          >
            {mutation.isPending && <Spinner />}
            Check in
          </Button>
        ) : undefined
      }
    />
  );
}

function DeparturesCard({
  rows,
  loading,
}: {
  rows: DashboardDeparture[];
  loading: boolean;
}) {
  return (
    <Card delay="0.3s" className="p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Departures today</h2>
        <span className="text-sm font-medium text-muted-foreground">{rows.length}</span>
      </div>
      {loading ? (
        <div className="flex h-28 items-center justify-center">
          <CenteredSpinner />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No departures today.
        </p>
      ) : (
        <RailList
          rows={rows}
          isPending={(r) => r.status === "checked_in"}
          pendingLabel="to check out"
          renderRow={(r) => (
            <DepartureRow key={r.reservation_room_id} departure={r} />
          )}
        />
      )}
    </Card>
  );
}

function DepartureRow({ departure }: { departure: DashboardDeparture }) {
  const mutation = useUpdateRoomStatus(departure.reservation_id);
  const canCheckOut = departure.status === "checked_in";
  return (
    <RailRow
      first={departure.first_name}
      last={departure.last_name}
      sub={`Room ${departure.room_number} · ${departure.room_type_name}`}
      status={departure.status}
      action={
        canCheckOut ? (
          <Button
            size="sm"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() =>
              mutation.mutate({
                roomId: departure.reservation_room_id,
                status: "checked_out",
              })
            }
          >
            {mutation.isPending && <Spinner />}
            Check out
          </Button>
        ) : undefined
      }
    />
  );
}

// ── Occupancy statistics (bar chart) — preserved ─────────────────────
function OccupancyCard() {
  const [span, setSpan] = useState<OccupancySpan>("week");
  const occ = useOccupancy(span);
  const total = occ.data?.total ?? 0;
  const series = occ.data?.series ?? [];
  const isMonth = span === "month";
  const singleBar = series.length <= 1;
  const todayStr = today();

  return (
    <Card delay="0.34s" className="flex flex-col p-5 lg:col-span-2">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Occupancy</h2>
          <p className="text-sm text-muted-foreground">Rooms occupied per day</p>
        </div>
        <div className="flex rounded-lg bg-muted p-0.5 text-sm">
          {SPANS.map((s) => (
            <button
              key={s}
              onClick={() => setSpan(s)}
              className={cn(
                "rounded-md px-3 py-1 capitalize transition-colors",
                span === s
                  ? "bg-card font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {occ.isLoading ? (
        <div className="flex h-56 items-center justify-center">
          <CenteredSpinner />
        </div>
      ) : occ.isError && !occ.data ? (
        <LoadError
          title="Couldn't load occupancy"
          body="Check your connection and try again."
          onRetry={() => occ.refetch()}
          retrying={occ.isFetching}
        />
      ) : (
        <div className="mt-6 flex min-h-56 flex-1 items-stretch gap-1.5">
          {series.map((p) => {
            const pct = total
              ? Math.min(100, Math.round((100 * p.occupied) / total))
              : 0;
            const barHeight = p.occupied > 0 ? Math.max(pct, 6) : 0;
            const d = parseApiDate(p.date);
            const isToday = p.date === todayStr;
            const label = isMonth ? String(d.getDate()) : WEEKDAY[d.getDay()];
            return (
              <div key={p.date} className="flex flex-1 flex-col items-center gap-1.5">
                <span className="h-4 text-[11px] font-medium tabular-nums text-muted-foreground">
                  {p.occupied > 0 ? p.occupied : ""}
                </span>
                <div
                  className={cn(
                    "relative flex w-full flex-1 items-end overflow-hidden rounded-lg bg-muted",
                    singleBar && "max-w-[140px]",
                  )}
                  title={`${p.occupied}/${total} rooms · ${pct}%`}
                >
                  <div
                    className={cn(
                      "w-full rounded-lg transition-[height] duration-300",
                      isToday ? "bg-primary" : "bg-primary/70",
                    )}
                    style={{ height: `${barHeight}%` }}
                  />
                </div>
                <span
                  className={cn(
                    "h-3 text-[11px]",
                    isToday ? "font-semibold text-foreground" : "text-muted-foreground",
                  )}
                >
                  {isMonth ? (d.getDate() % 5 === 0 || isToday ? label : "") : label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

// ── Recent activity — preserved ──────────────────────────────────────
interface Activity {
  key: string;
  at: string;
  icon: ComponentType<{ className?: string }>;
  iconClass: string;
  title: string;
  detail: string;
}

function statusMeta(status: ReservationRoomStatus): {
  icon: Activity["icon"];
  iconClass: string;
  title: string;
} {
  switch (status) {
    case "checked_in":
      return { icon: LogIn, iconClass: "bg-emerald-100 text-emerald-600", title: "Check-in complete" };
    case "checked_out":
      return { icon: LogOut, iconClass: "bg-slate-100 text-slate-600", title: "Check-out complete" };
    case "cancelled":
      return { icon: XCircle, iconClass: "bg-red-100 text-red-600", title: "Reservation cancelled" };
    case "no_show":
      return { icon: UserX, iconClass: "bg-amber-100 text-amber-600", title: "Guest no-show" };
    default:
      return { icon: CheckCircle2, iconClass: "bg-violet-100 text-violet-600", title: "Reservation confirmed" };
  }
}

function buildActivity(data?: DashboardData): Activity[] {
  if (!data) return [];
  const events: Activity[] = data.recentStatusEvents.map((e, i) => {
    const meta = statusMeta(e.new_status);
    return {
      key: `s${i}`,
      at: e.created_at,
      icon: meta.icon,
      iconClass: meta.iconClass,
      title: meta.title,
      detail: `Room ${e.room_number} · ${e.first_name} ${e.last_name}`,
    };
  });
  const bookings: Activity[] = data.recentBookings.map((b, i) => ({
    key: `b${i}`,
    at: b.created_at,
    icon: CalendarPlus,
    iconClass: "bg-primary/10 text-primary",
    title: "New booking",
    detail: `${b.first_name} ${b.last_name}`,
  }));
  return [...events, ...bookings]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 6);
}

function RecentActivityCard({
  data,
  loading,
}: {
  data?: DashboardData;
  loading: boolean;
}) {
  const items = buildActivity(data);
  return (
    <Card delay="0.4s" className="p-5">
      <h2 className="text-base font-semibold">Recent activity</h2>
      {loading ? (
        <div className="flex h-40 items-center justify-center">
          <CenteredSpinner />
        </div>
      ) : items.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No recent activity.</p>
      ) : (
        <ul className="mt-4 space-y-4">
          {items.map((it) => {
            const Icon = it.icon;
            return (
              <li key={it.key} className="flex gap-3">
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                    it.iconClass,
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{it.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{it.detail}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground/70">
                    {relativeTime(it.at)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
