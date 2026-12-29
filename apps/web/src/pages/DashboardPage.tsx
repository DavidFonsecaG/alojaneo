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
import {
  ActionError,
  RoomBoard,
  isArriving,
  needsCleaning,
  nextCleaningStep,
  occupantOf,
} from "../components/RoomBoard";
import { LoadError, StaleNotice } from "../components/States";
import { StatusBadge } from "../components/StatusBadge";
import { Button } from "../components/ui/button";
import { CenteredSpinner, Spinner } from "../components/ui/spinner";
import { useAuth } from "../lib/auth";
import { useDashboard, useOccupancy } from "../lib/dashboard";
import { can } from "../lib/permissions";
import { useUpdateRoomStatus } from "../lib/reservations";
import { useUpdateHousekeeping } from "../lib/setup";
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
        <ArrivalsCard
          rows={arrivals}
          board={data?.roomBoard ?? []}
          loading={loading}
        />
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

// ── Housekeeping ─────────────────────────────────────────────────────
const HK_META: { key: string; label: string; bar: string }[] = [
  { key: "dirty", label: "Dirty", bar: "bg-orange-400" },
  { key: "in_progress", label: "Cleaning", bar: "bg-blue-500" },
  { key: "clean", label: "Clean", bar: "bg-emerald-500" },
  { key: "inspected", label: "Inspected", bar: "bg-violet-500" },
];

function Housekeeping({
  board,
  loading,
}: {
  board: DashboardRoomBoardItem[];
  loading: boolean;
}) {
  const day = today();
  const count = (key: string) =>
    board.filter((r) => r.housekeeping_status === key).length;
  const total = board.length || 1;
  // Rooms with a guest on the way come first.
  const toClean = board
    .filter(needsCleaning)
    .sort(
      (a, b) =>
        Number(isArriving(b, day)) - Number(isArriving(a, day)) ||
        a.room_number.localeCompare(b.room_number, undefined, { numeric: true }),
    );

  return (
    <Card delay="0.3s" className="p-4 sm:p-5 md:col-span-2 xl:col-span-1">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">To clean</h2>
        <Link
          to="/housekeeping"
          aria-label={`${toClean.length} rooms to clean, open housekeeping`}
          className="text-sm font-medium text-blue-600 hover:underline"
        >
          {toClean.length}
        </Link>
      </div>
      {loading ? (
        <div className="flex h-28 items-center justify-center">
          <CenteredSpinner />
        </div>
      ) : (
        <>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-muted">
            {HK_META.map((m) =>
              count(m.key) > 0 ? (
                <div
                  key={m.key}
                  className={cn("h-full origin-left animate-grow-x", m.bar)}
                  style={{ width: `${(100 * count(m.key)) / total}%` }}
                />
              ) : null,
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {HK_META.map((m) => (
              <span key={m.key} className="inline-flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", m.bar)} />
                {m.label} <span className="tabular-nums">{count(m.key)}</span>
              </span>
            ))}
          </div>
          {board.length > 0 && toClean.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Every room is clean.
            </p>
          ) : (
            <RailList
              rows={toClean}
              limit={4}
              isPending={(r) => isArriving(r, day)}
              pendingLabel="with a guest arriving"
              renderRow={(r) => <CleaningRow key={r.room_id} room={r} day={day} />}
            />
          )}
        </>
      )}
    </Card>
  );
}

function CleaningRow({
  room,
  day,
}: {
  room: DashboardRoomBoardItem;
  day: string;
}) {
  const auth = useAuth();
  const update = useUpdateHousekeeping();
  const step = nextCleaningStep(room.housekeeping_status);
  const arriving = isArriving(room, day);
  return (
    <li className="py-2.5">
      <div className="flex min-h-9 items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">
            Room {room.room_number}
          </div>
          <div
            className={cn(
              "truncate text-xs",
              arriving ? "font-medium text-amber-800" : "text-muted-foreground",
            )}
          >
            {arriving
              ? `${room.guest_last_name} arrives today`
              : room.room_type_name}
          </div>
        </div>
        {step && can(auth, "housekeeping", "manage") && (
          <Button
            size="sm"
            variant="outline"
            disabled={update.isPending}
            onClick={() => update.mutate({ id: room.room_id, status: step.to })}
          >
            {update.isPending && <Spinner />}
            {step.label}
          </Button>
        )}
      </div>
      <ActionError error={update.error} />
    </li>
  );
}

// ── Arrivals / Departures rail ───────────────────────────────────────
function RailRow({
  first,
  last,
  sub,
  status,
  action,
  error = null,
}: {
  first: string;
  last: string;
  sub: ReactNode;
  status: ReservationRoomStatus;
  action?: ReactNode;
  error?: Error | null;
}) {
  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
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
      </div>
      <ActionError error={error} />
    </li>
  );
}

// Long lists start short so one busy card doesn't stretch the whole row. The
// button says how much of the hidden part still needs doing.
function RailList<T>({
  rows,
  limit = 5,
  isPending,
  pendingLabel,
  renderRow,
}: {
  rows: T[];
  limit?: number;
  isPending: (row: T) => boolean;
  pendingLabel: string;
  renderRow: (row: T) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  // Never hide a single row: the button would take the same space.
  const collapsible = rows.length > limit + 1;
  const visible = collapsible && !expanded ? rows.slice(0, limit) : rows;
  const hidden = rows.slice(limit);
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
  board,
  loading,
}: {
  rows: DashboardArrival[];
  board: DashboardRoomBoardItem[];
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
          renderRow={(r) => (
            <ArrivalRow
              key={r.reservation_room_id}
              arrival={r}
              room={board.find((b) => b.room_number === r.room_number)}
            />
          )}
        />
      )}
    </Card>
  );
}

// Why a room isn't ready for the guest who is about to walk in.
function notReady(room: DashboardRoomBoardItem | undefined): string | null {
  if (!room) return null;
  const occupant = occupantOf(room);
  if (occupant) return `${occupant} still in room`;
  if (room.housekeeping_status === "dirty") return "Needs cleaning";
  if (room.housekeeping_status === "in_progress") return "Being cleaned";
  return null;
}

function ArrivalRow({
  arrival,
  room,
}: {
  arrival: DashboardArrival;
  room: DashboardRoomBoardItem | undefined;
}) {
  const mutation = useUpdateRoomStatus(arrival.reservation_id);
  const canCheckIn = arrival.status === "confirmed";
  const problem = canCheckIn ? notReady(room) : null;
  return (
    <RailRow
      first={arrival.first_name}
      last={arrival.last_name}
      sub={
        <>
          Room {arrival.room_number} ·{" "}
          {problem ? (
            <span className="font-medium text-amber-800">{problem}</span>
          ) : (
            arrival.room_type_name
          )}
        </>
      }
      error={mutation.error}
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
      error={mutation.error}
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
