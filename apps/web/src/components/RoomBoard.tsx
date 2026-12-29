import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  LogIn,
  LogOut,
  Sparkles,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Button, buttonVariants } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { CenteredSpinner, Spinner } from "./ui/spinner";
import { useAuth } from "../lib/auth";
import { formatDateShort, toApiDate } from "../lib/format";
import { can } from "../lib/permissions";
import { useUpdateRoomStatus } from "../lib/reservations";
import { useUpdateHousekeeping, type HousekeepingStatus } from "../lib/setup";
import { cn } from "../lib/utils";
import type { DashboardRoomBoardItem as BoardRoom } from "../types";

const today = () => toApiDate(new Date());

// ── What a room is doing today ───────────────────────────────────────
export const needsCleaning = (r: BoardRoom) =>
  r.housekeeping_status === "dirty" || r.housekeeping_status === "in_progress";

export const isBlocked = (r: BoardRoom) =>
  r.room_status != null && r.room_status !== "available";

// Whoever is physically in the room. The fallback covers an API that does not
// send the occupant fields yet.
export const occupantOf = (r: BoardRoom): string | null =>
  r.occupant_last_name ??
  (r.stay_status === "checked_in" ? r.guest_last_name : null);

export const isDueOut = (r: BoardRoom, day: string) => {
  const out = r.occupant_check_out ?? r.check_out;
  return occupantOf(r) !== null && out !== null && out <= day;
};

export const isArriving = (r: BoardRoom, day: string) =>
  r.stay_status === "confirmed" && r.check_in === day;

// Booked for tonight but nobody has checked in, including a guest who is late.
export const isExpected = (r: BoardRoom, day: string) =>
  r.stay_status === "confirmed" && r.check_out !== day;

export const isFree = (r: BoardRoom, day: string) =>
  occupantOf(r) === null && !isExpected(r, day) && !isBlocked(r);

type Filter = "arr" | "out" | "in" | "clean" | "free";

const FILTERS: {
  key: Filter;
  label: string;
  dot: string;
  match: (r: BoardRoom, day: string) => boolean;
}[] = [
  { key: "arr", label: "Arriving", dot: "bg-blue-500", match: isExpected },
  { key: "out", label: "Due out", dot: "bg-amber-500", match: isDueOut },
  {
    key: "in",
    label: "In-house",
    dot: "bg-emerald-500",
    match: (r) => occupantOf(r) !== null,
  },
  { key: "clean", label: "To clean", dot: "bg-orange-400", match: needsCleaning },
  { key: "free", label: "Free", dot: "bg-slate-300", match: isFree },
];

interface TileLook {
  tone: string;
  icon: LucideIcon | null;
  // Someone else arrives today once this guest has left.
  turnover?: boolean;
  text: string;
  textTone: string;
  spoken: string;
}

function lookOf(r: BoardRoom, day: string): TileLook {
  const occupant = occupantOf(r);
  const guest = r.guest_last_name ?? "";
  if (occupant !== null) {
    const next = isExpected(r, day) ? guest : null;
    const out = isDueOut(r, day);
    return {
      tone: out
        ? "bg-amber-50 text-amber-900 hover:bg-amber-100"
        : "bg-emerald-50 text-emerald-900 hover:bg-emerald-100",
      icon: out ? LogOut : null,
      turnover: next !== null,
      text: occupant,
      textTone: out ? "text-amber-800" : "text-emerald-800",
      spoken: `${occupant}, ${out ? "due out" : "in-house"}${next ? `, then ${next} arriving` : ""}`,
    };
  }
  if (isExpected(r, day)) {
    return {
      tone: "bg-blue-50 text-blue-900 hover:bg-blue-100",
      icon: LogIn,
      text: guest,
      textTone: "text-blue-800",
      spoken: `${guest}, arriving`,
    };
  }
  if (isBlocked(r)) {
    const label =
      r.room_status === "out_of_order" ? "Out of order" : "Maintenance";
    return {
      tone: "bg-slate-100 text-slate-600 hover:bg-slate-200",
      icon: Wrench,
      text: label,
      textTone: "text-slate-600",
      spoken: label,
    };
  }
  return {
    tone: "bg-card text-foreground ring-1 ring-inset ring-border hover:bg-accent",
    icon: null,
    text: "Free",
    textTone: "text-muted-foreground",
    spoken: "free",
  };
}

const cleaningLabel = (r: BoardRoom) =>
  r.housekeeping_status === "in_progress" ? "being cleaned" : "needs cleaning";

function Tile({
  room,
  day,
  dimmed,
  onOpen,
}: {
  room: BoardRoom;
  day: string;
  dimmed: boolean;
  onOpen: () => void;
}) {
  const look = lookOf(room, day);
  const Icon = look.icon;
  const clean = needsCleaning(room);
  const spoken = `Room ${room.room_number}, ${look.spoken}${clean ? `, ${cleaningLabel(room)}` : ""}`;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={spoken}
      title={spoken}
      className={cn(
        "flex h-[3.25rem] min-w-0 flex-col justify-center rounded-xl px-3 text-left transition-[background-color,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        look.tone,
        dimmed && "opacity-30",
      )}
    >
      <span className="flex items-center gap-1.5">
        <span className="text-[0.9375rem] font-semibold leading-tight tabular-nums">
          {room.room_number}
        </span>
        <span className="ml-auto flex items-center gap-1">
          {clean && <Sparkles className="h-3.5 w-3.5 text-orange-600" />}
          {Icon && <Icon className="h-3.5 w-3.5 opacity-70" />}
          {look.turnover && <LogIn className="h-3.5 w-3.5 text-blue-700" />}
        </span>
      </span>
      <span className={cn("mt-0.5 block truncate text-xs", look.textTone)}>
        {look.text}
      </span>
    </button>
  );
}

// ── The board ────────────────────────────────────────────────────────
type Grouping = "floor" | "type";
const GROUPING_KEY = "alojaneo.board.grouping";

function readGrouping(): Grouping {
  try {
    return localStorage.getItem(GROUPING_KEY) === "type" ? "type" : "floor";
  } catch {
    return "floor";
  }
}

function groupRooms(board: BoardRoom[], by: Grouping) {
  const groups = new Map<string, { floor: number | null; rooms: BoardRoom[] }>();
  for (const r of board) {
    const key =
      by === "type"
        ? r.room_type_name
        : r.floor != null
          ? `Floor ${r.floor}`
          : "No floor";
    const g = groups.get(key);
    if (g) g.rooms.push(r);
    else groups.set(key, { floor: r.floor, rooms: [r] });
  }
  const list = [...groups].map(([label, g]) => ({ label, ...g }));
  if (by === "floor") {
    list.sort((a, b) => (a.floor ?? Infinity) - (b.floor ?? Infinity));
  }
  for (const g of list) {
    g.rooms.sort((a, b) =>
      a.room_number.localeCompare(b.room_number, undefined, { numeric: true }),
    );
  }
  return list;
}

export function RoomBoard({
  board,
  loading,
}: {
  board: BoardRoom[];
  loading: boolean;
}) {
  const day = today();
  const [filter, setFilter] = useState<Filter | null>(null);
  const [grouping, setGrouping] = useState<Grouping>(readGrouping);
  const [openId, setOpenId] = useState<string | null>(null);

  const groups = groupRooms(board, grouping);
  const active = FILTERS.find((f) => f.key === filter);
  const open = board.find((r) => r.room_id === openId);

  function changeGrouping(g: Grouping) {
    setGrouping(g);
    try {
      localStorage.setItem(GROUPING_KEY, g);
    } catch {
      /* ignore */
    }
  }

  return (
    <section
      aria-label="Rooms today"
      className="animate-fade-up rounded-3xl bg-card p-4 shadow-panel sm:p-5"
      style={{ animationDelay: "0.24s" }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 className="text-base font-semibold">Rooms today</h2>

        {/* Counts double as the colour key and as highlighters. */}
        <div className="order-last flex w-full flex-wrap gap-1.5 lg:order-none lg:w-auto">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(filter === f.key ? null : f.key)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filter === f.key
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground hover:bg-neutral-200",
              )}
            >
              <span className={cn("h-2 w-2 rounded-full", f.dot)} />
              {f.label}
              <span className="tabular-nums">
                {loading ? "–" : board.filter((r) => f.match(r, day)).length}
              </span>
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Group rooms by"
          className="ml-auto flex rounded-lg bg-muted p-0.5 text-xs"
        >
          {(["floor", "type"] as const).map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={grouping === g}
              onClick={() => changeGrouping(g)}
              className={cn(
                "rounded-md px-3 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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

      {loading ? (
        <div className="flex h-40 items-center justify-center">
          <CenteredSpinner />
        </div>
      ) : groups.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No rooms yet.{" "}
          <Link to="/rooms" className="font-medium text-blue-600 hover:underline">
            Add your rooms
          </Link>{" "}
          to see them here.
        </p>
      ) : (
        <div className="mt-4 space-y-3 sm:space-y-2">
          {groups.map((g) => (
            <div
              key={g.label}
              className={cn(
                "grid gap-x-4 gap-y-1.5",
                grouping === "floor"
                  ? "sm:grid-cols-[4rem_minmax(0,1fr)]"
                  : "sm:grid-cols-[9rem_minmax(0,1fr)]",
              )}
            >
              <h3 className="text-xs font-medium text-muted-foreground sm:flex sm:min-h-[3.25rem] sm:items-center">
                {g.label}
              </h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-2">
                {g.rooms.map((r) => (
                  <Tile
                    key={r.room_id}
                    room={r}
                    day={day}
                    dimmed={!!active && !active.match(r, day)}
                    onOpen={() => setOpenId(r.room_id)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {open && (
        <RoomDialog
          key={open.room_id}
          room={open}
          day={day}
          onClose={() => setOpenId(null)}
        />
      )}
    </section>
  );
}

// ── One room: who is in it, who is next, and what to do about it ─────
const HK_LABEL: Record<string, string> = {
  dirty: "Dirty",
  in_progress: "Being cleaned",
  clean: "Clean",
  inspected: "Inspected",
};

export function nextCleaningStep(
  status: string,
): { to: HousekeepingStatus; label: string } | null {
  if (status === "dirty") return { to: "in_progress", label: "Start cleaning" };
  if (status === "in_progress") return { to: "clean", label: "Mark clean" };
  return null;
}

// Less common moves: skipping a step, undoing one, or signing off a room.
function otherCleaningStep(
  status: string,
): { to: HousekeepingStatus; label: string } | null {
  if (status === "dirty") return { to: "clean", label: "Mark clean" };
  if (status === "in_progress") return { to: "dirty", label: "Mark dirty" };
  if (status === "clean") return { to: "inspected", label: "Mark inspected" };
  return null;
}

export function RoomDialog({
  room,
  day,
  onClose,
}: {
  room: BoardRoom;
  day: string;
  onClose: () => void;
}) {
  const auth = useAuth();
  const housekeeping = useUpdateHousekeeping();
  const occupant = occupantOf(room);
  const expected = isExpected(room, day);
  const step = nextCleaningStep(room.housekeeping_status);
  const other = otherCleaningStep(room.housekeeping_status);
  const free = isFree(room, day);

  const setCleaning = (status: HousekeepingStatus) =>
    housekeeping.mutate({ id: room.room_id, status });

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Room ${room.room_number}`}
      description={[
        room.room_type_name,
        room.floor != null && `Floor ${room.floor}`,
      ]
        .filter(Boolean)
        .join(" · ")}
      className="sm:max-w-md"
    >
      <div className="divide-y divide-border">
        {occupant !== null && (
          <StaySection
            heading={isDueOut(room, day) ? "Due out" : "In the room"}
            name={fullName(room.occupant_first_name, occupant)}
            checkIn={room.occupant_check_in}
            checkOut={room.occupant_check_out}
            note={
              room.occupant_check_out && room.occupant_check_out < day
                ? `Was due out ${formatDateShort(room.occupant_check_out)}`
                : undefined
            }
            reservationId={room.occupant_reservation_id}
            stayId={room.occupant_reservation_room_id}
            action={{ status: "checked_out", label: "Check out" }}
          />
        )}

        {expected && (
          <StaySection
            heading={isArriving(room, day) ? "Arriving today" : "Not checked in yet"}
            name={fullName(room.guest_first_name, room.guest_last_name)}
            checkIn={room.check_in}
            checkOut={room.check_out}
            note={
              occupant !== null
                ? `${occupant} is still in the room`
                : needsCleaning(room)
                  ? `Room ${cleaningLabel(room)}`
                  : undefined
            }
            reservationId={room.reservation_id}
            stayId={room.reservation_room_id}
            action={{ status: "checked_in", label: "Check in" }}
          />
        )}

        {free && (
          <Section heading="Free tonight">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">
                {room.next_check_in
                  ? `Next booking arrives ${formatDateShort(room.next_check_in)}`
                  : "No upcoming bookings"}
              </p>
              {can(auth, "reservations", "create") && (
                <Link
                  to={`/reservations/new?roomId=${room.room_id}&checkIn=${day}`}
                  className={buttonVariants({ size: "sm" })}
                >
                  New reservation
                </Link>
              )}
            </div>
          </Section>
        )}

        {isBlocked(room) && (
          <Section heading="Not available">
            <p className="text-sm">
              {room.room_status === "out_of_order"
                ? "This room is out of order."
                : "This room is under maintenance."}
            </p>
          </Section>
        )}

        <Section heading="Cleaning">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              {HK_LABEL[room.housekeeping_status] ?? room.housekeeping_status}
            </p>
            {can(auth, "housekeeping", "manage") && (
              <div className="flex flex-wrap gap-2">
                {other && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={housekeeping.isPending}
                    onClick={() => setCleaning(other.to)}
                  >
                    {other.label}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={housekeeping.isPending}
                  onClick={() => setCleaning(step?.to ?? "dirty")}
                >
                  {housekeeping.isPending && <Spinner />}
                  {step?.label ?? "Mark dirty"}
                </Button>
              </div>
            )}
          </div>
          <ActionError error={housekeeping.error} />
        </Section>
      </div>
    </Dialog>
  );
}

const fullName = (
  first: string | null | undefined,
  last: string | null | undefined,
) => [first, last].filter(Boolean).join(" ") || "Guest";

function Section({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) {
  return (
    <section className="py-4 first:pt-0 last:pb-0">
      <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">
        {heading}
      </h3>
      {children}
    </section>
  );
}

export function ActionError({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-2 text-xs text-destructive">
      That didn't work: {error.message}
    </p>
  );
}

function StaySection({
  heading,
  name,
  checkIn,
  checkOut,
  note,
  reservationId,
  stayId,
  action,
}: {
  heading: string;
  name: string;
  checkIn: string | null | undefined;
  checkOut: string | null | undefined;
  note?: string;
  reservationId: string | null | undefined;
  stayId: string | null | undefined;
  action: { status: "checked_in" | "checked_out"; label: string };
}) {
  const auth = useAuth();
  const mutation = useUpdateRoomStatus(reservationId ?? "");
  return (
    <Section heading={heading}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{name}</p>
          {checkIn && checkOut && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
              {formatDateShort(checkIn)}
              <ArrowRight className="h-3.5 w-3.5" aria-label="to" />
              {formatDateShort(checkOut)}
            </p>
          )}
          {note && (
            <p className="mt-1 text-sm font-medium text-amber-800">{note}</p>
          )}
          {reservationId && (
            <Link
              to={`/reservations/${reservationId}`}
              className="mt-1.5 inline-block text-sm font-medium text-blue-600 hover:underline"
            >
              Open booking
            </Link>
          )}
        </div>
        {stayId && can(auth, "reservations", "update") && (
          <Button
            size="sm"
            // Still possible, but not the obvious next step, while `note` applies.
            variant={note && action.status === "checked_in" ? "outline" : "default"}
            disabled={mutation.isPending}
            onClick={() =>
              mutation.mutate({ roomId: stayId, status: action.status })
            }
          >
            {mutation.isPending && <Spinner />}
            {action.label}
          </Button>
        )}
      </div>
      <ActionError error={mutation.error} />
    </Section>
  );
}
