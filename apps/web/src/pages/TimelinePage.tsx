import { useCallback, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Plus,
  Search,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { Input, Select } from "../components/ui/input";
import { CenteredSpinner } from "../components/ui/spinner";
import { PageHeader } from "../components/Layout";
import { LoadError, StaleNotice } from "../components/States";
import { useRooms } from "../lib/setup";
import { useTimeline } from "../lib/reservations";
import { parseApiDate, toApiDate } from "../lib/format";
import { cn } from "../lib/utils";
import {
  QuickCreateDialog,
  ReservationDetailDialog,
} from "../components/TimelineDialogs";
import type { Room, TimelineStay } from "../types";

// ── Geometry ─────────────────────────────────────────────────────────
// The day-column width is computed at runtime so the selected range fills
// the card's width: every column shares one `dayW`, which keeps the lanes,
// the date header and the reservation bars aligned. It only falls back to a
// minimum (and horizontal scroll) when the range can't fit the screen.
const LEFT_W = 164; // frozen room column
const MIN_DAY_W = 52; // below this we scroll instead of shrinking (keeps the date on one line)
const DEFAULT_DAY_W = 112; // used for the first paint, before the card is measured
const FIT_SLACK = 0; // px kept free so a fitting range never flashes a phantom scrollbar
const ROW_H = 52; // one room lane
const HEADER_H = 62; // date header lane — a touch taller than the room lanes
const DAY_MS = 86_400_000;

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Bar colour per stay status, each at least 4.5:1 with the white label.
// Cancelled / no-show never reach the client —
// the timeline endpoint filters them out (the room is released).
const BAR: Record<string, string> = {
  confirmed: "bg-blue-600 hover:bg-blue-700",
  checked_in: "bg-teal-700 hover:bg-teal-800",
  checked_out: "bg-neutral-500 hover:bg-neutral-600",
};

// Room operational status → the dot next to the room number.
const ROOM_DOT: Record<string, string> = {
  available: "bg-emerald-500",
  maintenance: "bg-amber-500",
  out_of_order: "bg-red-500",
};

const WINDOWS = [7, 14, 30];

// Room operational statuses, shown as filter pills in the header.
const STATUS_FILTERS: { key: string; label: string; dot: string }[] = [
  { key: "available", label: "Available", dot: "bg-emerald-500" },
  { key: "maintenance", label: "Maintenance", dot: "bg-amber-500" },
  { key: "out_of_order", label: "Out of order", dot: "bg-red-500" },
];

// What the reservation-bar colours mean — shown as a legend in the grid's
// top-left corner (distinct from the room-status pills above).
const RES_STATUS_LEGEND: { color: string; label: string }[] = [
  { color: "bg-blue-600", label: "Confirmed" },
  { color: "bg-teal-700", label: "Checked in" },
  { color: "bg-neutral-500", label: "Checked out" },
];

interface RoomGroup {
  typeId: string;
  typeName: string;
  rooms: Room[];
}

function midnight(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// Cheap vertical day gridlines: one right border per column, drawn as a
// repeating background so an empty lane costs zero extra DOM.
const gridBg = (dayW: number) =>
  `repeating-linear-gradient(to right, transparent 0, transparent ${
    dayW - 1
  }px, hsl(var(--border)) ${dayW - 1}px, hsl(var(--border)) ${dayW}px)`;

// Weekend + today column tints. Only the special columns get a div; plain
// weekdays render nothing.
function ColumnTints({
  days,
  today,
  dayW,
}: {
  days: Date[];
  today: Date;
  dayW: number;
}) {
  return (
    <>
      {days.map((d, i) => {
        const isToday = d.getTime() === today.getTime();
        const weekend = d.getDay() === 0 || d.getDay() === 6;
        if (!weekend && !isToday) return null;
        return (
          <div
            key={i}
            className={cn(
              "pointer-events-none absolute inset-y-0",
              isToday ? "bg-blue-100/40" : "bg-muted/40",
            )}
            style={{ left: i * dayW, width: dayW }}
          />
        );
      })}
    </>
  );
}

export function TimelinePage() {
  const navigate = useNavigate();
  const today = midnight(new Date());
  // Open a few days before today so recent check-outs are visible on load,
  // rather than sitting off the left edge.
  const LEAD_DAYS = 1;
  const defaultStart = midnight(new Date(today.getTime() - LEAD_DAYS * DAY_MS));

  const [windowDays, setWindowDays] = useState(14);
  const [start, setStart] = useState<Date>(defaultStart);

  // In-place popups: a bar opens its reservation; an empty cell starts one.
  const [detailId, setDetailId] = useState<string | null>(null);
  const [createFor, setCreateFor] = useState<{
    room: Room;
    checkIn: string;
    checkOut: string;
  } | null>(null);

  // Header filters: search by room number/type, and by operational status.
  const [roomQuery, setRoomQuery] = useState("");
  const [statuses, setStatuses] = useState<Set<string>>(
    () => new Set(STATUS_FILTERS.map((f) => f.key)),
  );
  const toggleStatus = (key: string) =>
    setStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Measure the scroll card so the day columns can stretch to fill its width.
  // A callback ref (re-runs when the card mounts after loading) plus a
  // ResizeObserver keeps `containerW` in sync with layout and scrollbar changes.
  const [containerW, setContainerW] = useState(0);
  const roRef = useRef<ResizeObserver | null>(null);
  const measureRef = useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    if (!el) return;
    const update = () => setContainerW(el.clientWidth);
    update();
    roRef.current = new ResizeObserver(update);
    roRef.current.observe(el);
  }, []);

  const days = useMemo(
    () =>
      Array.from({ length: windowDays }, (_, i) =>
        midnight(new Date(start.getTime() + i * DAY_MS)),
      ),
    [start, windowDays],
  );

  const from = toApiDate(start);
  const to = toApiDate(new Date(start.getTime() + windowDays * DAY_MS));

  const rooms = useRooms();
  const timeline = useTimeline(from, to);

  // Rooms grouped by type, groups ordered by type name, rooms by number
  // (the API already returns them number-ordered).
  const groups = useMemo<RoomGroup[]>(() => {
    const q = roomQuery.trim().toLowerCase();
    const matches = (r: Room) =>
      statuses.has(r.status) &&
      (q === "" ||
        r.room_number.toLowerCase().includes(q) ||
        (r.room_type_name ?? "").toLowerCase().includes(q));
    const byType = new Map<string, RoomGroup>();
    for (const r of rooms.data ?? []) {
      if (!matches(r)) continue;
      const key = r.room_type_id;
      let g = byType.get(key);
      if (!g) {
        g = { typeId: key, typeName: r.room_type_name ?? "Rooms", rooms: [] };
        byType.set(key, g);
      }
      g.rooms.push(r);
    }
    return [...byType.values()].sort((a, b) =>
      a.typeName.localeCompare(b.typeName),
    );
  }, [rooms.data, roomQuery, statuses]);

  // Stays bucketed by room for O(1) lane lookup.
  const staysByRoom = useMemo(() => {
    const m = new Map<string, TimelineStay[]>();
    for (const s of timeline.data ?? []) {
      const list = m.get(s.room_id);
      if (list) list.push(s);
      else m.set(s.room_id, [s]);
    }
    return m;
  }, [timeline.data]);

  const rangeEnd = new Date(start.getTime() + windowDays * DAY_MS);
  const rangeLabel = `${start.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
  })} – ${new Date(rangeEnd.getTime() - DAY_MS).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;

  // Stretch each day column to fill the card; only fall back to the minimum
  // (which then scrolls horizontally) when the range can't fit the width.
  // FIT_SLACK keeps the columns a hair narrower than the container so
  // sub-pixel rounding of a fractional dayW can't tip the body over the edge
  // and flash a phantom horizontal scrollbar when everything already fits.
  const dayW =
    containerW > 0
      ? Math.max(MIN_DAY_W, (containerW - LEFT_W - FIT_SLACK) / windowDays)
      : DEFAULT_DAY_W;
  const bodyWidth = LEFT_W + windowDays * dayW;

  // Positive = forward, negative = back. Paging uses ±windowDays, the
  // single-day arrows use ±1.
  function shift(days: number) {
    setStart((s) => midnight(new Date(s.getTime() + days * DAY_MS)));
  }

  const loading = rooms.isLoading || timeline.isLoading;
  // Without bookings every lane would look free, so a failed load replaces the
  // grid instead of drawing an empty one.
  const failed =
    (rooms.isError && !rooms.data) || (timeline.isError && !timeline.data);
  const stale = !failed && (rooms.isError || timeline.isError);
  const retrying = rooms.isFetching || timeline.isFetching;
  function retry() {
    if (rooms.isError) void rooms.refetch();
    if (timeline.isError) void timeline.refetch();
  }
  const noRooms = !rooms.isLoading && (rooms.data ?? []).length === 0;

  return (
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        title="Calendar"
        description="Rooms down the side, stays across the days"
      />

      {stale && (
        <StaleNotice
          updatedAt={Math.min(rooms.dataUpdatedAt, timeline.dataUpdatedAt)}
          onRetry={retry}
          retrying={retrying}
        />
      )}

      {failed ? (
        <div className="flex flex-1 items-center justify-center rounded-3xl bg-card shadow-panel">
          <LoadError
            title="Couldn't load the calendar"
            body="Rooms may be booked for these dates. Check your connection and try again before taking a reservation."
            onRetry={retry}
            retrying={retrying}
          />
        </div>
      ) : loading ? (
        <div className="flex flex-1 items-center justify-center rounded-3xl bg-card shadow-panel">
          <CenteredSpinner label="Loading calendar…" />
        </div>
      ) : noRooms ? (
        <div className="flex flex-1 items-center justify-center rounded-3xl bg-card shadow-panel">
          <div className="p-8 text-center text-sm text-muted-foreground">
            No rooms yet. Add rooms on the{" "}
            <button
              className="font-medium text-blue-500 hover:underline"
              onClick={() => navigate("/rooms")}
            >
              Rooms
            </button>{" "}
            page to see them here.
          </div>
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card shadow-panel">
            {/* Controls — the card header under the title */}
            <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
              {/* Search rooms */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={roomQuery}
                  onChange={(e) => setRoomQuery(e.target.value)}
                  placeholder="Search rooms…"
                  aria-label="Search rooms"
                  className="h-9 w-44 pl-8 shadow-none"
                />
              </div>

              {/* Room-status filters */}
              <div className="flex items-center gap-1.5">
                {STATUS_FILTERS.map((f) => {
                  const on = statuses.has(f.key);
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => toggleStatus(f.key)}
                      aria-pressed={on}
                      title={on ? `Hide ${f.label}` : `Show ${f.label}`}
                      className={cn(
                        "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        on
                          ? "border-border text-foreground hover:bg-accent"
                          : "border-transparent text-muted-foreground/50 hover:text-muted-foreground",
                      )}
                    >
                      <span className={cn("h-2 w-2 rounded-full", f.dot)} />
                      {f.label}
                    </button>
                  );
                })}
              </div>

              {/* Time picker · date nav · Today */}
              <div className="ml-auto flex items-center gap-2">
                <div className="relative">
                  <Select
                    value={windowDays}
                    onChange={(e) => setWindowDays(Number(e.target.value))}
                    className="w-28 appearance-none pr-8 shadow-none"
                    aria-label="Days shown"
                  >
                    {WINDOWS.map((w) => (
                      <option key={w} value={w}>
                        {w} days
                      </option>
                    ))}
                  </Select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => shift(-windowDays)}
                    aria-label={`Back ${windowDays} days`}
                    title={`Back ${windowDays} days`}
                  >
                    <ChevronsLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => shift(-1)}
                    aria-label="Back one day"
                    title="Back one day"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  {/* Click the range to jump to any date (a native picker
                      overlaid on the label, so it works without showPicker). */}
                  <div className="relative flex w-44 cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1 text-sm font-medium transition-colors hover:bg-accent">
                    <CalendarDays className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    {rangeLabel}
                    <input
                      type="date"
                      aria-label="Jump to date"
                      value={toApiDate(start)}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        setStart(midnight(parseApiDate(e.target.value)));
                      }}
                      className="absolute inset-0 cursor-pointer opacity-0"
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => shift(1)}
                    aria-label="Forward one day"
                    title="Forward one day"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => shift(windowDays)}
                    aria-label={`Forward ${windowDays} days`}
                    title={`Forward ${windowDays} days`}
                  >
                    <ChevronsRight className="h-4 w-4" />
                  </Button>
                </div>
                <Button
                  variant="default"
                  size="default"
                  onClick={() => setStart(defaultStart)}
                >
                  Today
                </Button>
              </div>
            </div>

            {/* Calendar */}
            <div ref={measureRef} className="min-h-0 flex-1 overflow-auto">
              <div className="flex min-h-full flex-col" style={{ width: bodyWidth }}>
                {/* Date header */}
                <div
                  className="sticky top-0 z-20 flex border-b border-border bg-card"
                  style={{ height: HEADER_H }}
                >
                  <div
                    className="sticky left-0 z-30 flex shrink-0 flex-col justify-center gap-1 border-r border-border bg-card px-3"
                    style={{ width: LEFT_W }}
                  >
                    {RES_STATUS_LEGEND.map((x) => (
                      <span
                        key={x.label}
                        className="flex items-center gap-1.5 text-[10px] leading-none text-muted-foreground"
                      >
                        <span className={cn("h-2 w-3 rounded-[3px]", x.color)} />
                        {x.label}
                      </span>
                    ))}
                  </div>
                  {days.map((d) => {
                    const isToday = d.getTime() === today.getTime();
                    const weekend = d.getDay() === 0 || d.getDay() === 6;
                    return (
                      <div
                        key={d.toISOString()}
                        className={cn(
                          "flex shrink-0 flex-col justify-center whitespace-nowrap border-r border-border px-2 text-left text-xs leading-tight",
                          weekend && "bg-muted/40",
                          isToday && "bg-blue-100/40",
                        )}
                        style={{ width: dayW }}
                      >
                        <div
                          className={cn(
                            isToday
                              ? "text-blue-700"
                              : "text-muted-foreground",
                          )}
                        >
                          {WEEKDAY[d.getDay()]}
                        </div>
                        <div className="flex items-center gap-2">
                          <div
                            className={cn(
                              "font-semibold",
                              isToday && "font-bold text-blue-700",
                            )}
                          >
                            {d.toLocaleString("en-US", {
                              month: "short",
                              day: "numeric",
                            })}
                          </div>
                          {isToday && <div className="w-1.5 h-1.5 rounded-full bg-blue-500"></div>}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Groups + lanes */}
                {groups.map((group) => (
                  <div key={group.typeId}>
                    {/* Group header */}
                    <div className="flex border-b border-border">
                      <div
                        className="sticky left-0 z-10 shrink-0 border-r border-border bg-muted/60 px-3 py-1.5 text-xs font-semibold text-muted-foreground"
                        style={{ width: LEFT_W }}
                      >
                        {group.typeName}
                      </div>
                      <div
                        className="bg-muted/25"
                        style={{ width: windowDays * dayW }}
                      />
                    </div>

                    {group.rooms.map((room) => (
                      <div
                        key={room.id}
                        className="flex border-b border-border last:border-b-0"
                        style={{ height: ROW_H }}
                      >
                        {/* Frozen room cell */}
                        <div
                          className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-border bg-card px-3"
                          style={{ width: LEFT_W }}
                        >
                          <span
                            className={cn(
                              "h-2 w-2 shrink-0 rounded-full",
                              ROOM_DOT[room.status] ?? "bg-slate-400",
                            )}
                            title={room.status.replace("_", " ")}
                          />
                          <span className="text-sm font-bold">
                            {room.room_number}
                          </span>
                        </div>

                        {/* Lane */}
                        <Lane
                          room={room}
                          stays={staysByRoom.get(room.id) ?? []}
                          days={days}
                          start={start}
                          today={today}
                          dayW={dayW}
                          onOpen={setDetailId}
                          onCreate={(clickedRoom, checkIn, checkOut) =>
                            setCreateFor({ room: clickedRoom, checkIn, checkOut })
                          }
                        />
                      </div>
                    ))}
                  </div>
                ))}

                {/* Filler: keeps the column grid running to the bottom of the
                    card when the rooms don't fill the available height. It
                    collapses to nothing once the lanes overflow and scroll. */}
                <div className="flex flex-1">
                  <div
                    className="sticky left-0 z-10 shrink-0 border-r border-border bg-card"
                    style={{ width: LEFT_W }}
                  />
                  <div
                    className="relative flex-1"
                    style={{ backgroundImage: gridBg(dayW) }}
                  >
                    <ColumnTints days={days} today={today} dayW={dayW} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {detailId && (
        <ReservationDetailDialog
          id={detailId}
          onClose={() => setDetailId(null)}
        />
      )}
      {createFor && (
        <QuickCreateDialog
          room={createFor.room}
          checkIn={createFor.checkIn}
          checkOut={createFor.checkOut}
          onClose={() => setCreateFor(null)}
        />
      )}
    </div>
  );
}

// ── One room lane ────────────────────────────────────────────────────
function Lane({
  room,
  stays,
  days,
  start,
  today,
  dayW,
  onOpen,
  onCreate,
}: {
  room: Room;
  stays: TimelineStay[];
  days: Date[];
  start: Date;
  today: Date;
  dayW: number;
  onOpen: (reservationId: string) => void;
  onCreate: (room: Room, checkIn: string, checkOut: string) => void;
}) {
  const windowDays = days.length;
  const offset = (d: Date) => Math.round((d.getTime() - start.getTime()) / DAY_MS);
  const outOfService = room.status !== "available";
  const laneRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Keyboard path to the same "+" cell: one button per lane that the left and
  // right arrows move between free nights.
  const freeIdx = days.flatMap((d, i) => {
    const day = toApiDate(d);
    const taken = stays.some(
      (s) => s.check_in.slice(0, 10) <= day && s.check_out.slice(0, 10) > day,
    );
    return taken ? [] : [i];
  });
  const todayIdx = Math.max(0, offset(today));
  const [keyIdx, setKeyIdx] = useState<number | null>(null);
  const focusIdx =
    keyIdx !== null && freeIdx.includes(keyIdx)
      ? keyIdx
      : (freeIdx.find((i) => i >= todayIdx) ?? freeIdx[0]);

  const onCellKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.key === "ArrowRight" ? 1 : -1;
    const next = freeIdx[freeIdx.indexOf(focusIdx) + step];
    if (next === undefined) return;
    setKeyIdx(next);
    const el = e.currentTarget;
    requestAnimationFrame(() =>
      el.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
  };

  // Which day column the pointer is over, or null when it's over a bar / off-lane.
  const cellAt = (clientX: number): number | null => {
    const el = laneRef.current;
    if (!el) return null;
    const idx = Math.floor((clientX - el.getBoundingClientRect().left) / dayW);
    return idx >= 0 && idx < windowDays ? idx : null;
  };

  const onMove = (e: React.MouseEvent) => {
    if (outOfService) return;
    // Over a reservation bar → that cell is taken, no create affordance.
    if ((e.target as HTMLElement).closest("button")) {
      setHoverIdx(null);
      return;
    }
    setHoverIdx(cellAt(e.clientX));
  };

  const createAt = (idx: number) => {
    const ci = days[idx];
    const co = new Date(ci.getTime() + DAY_MS);
    onCreate(room, toApiDate(ci), toApiDate(co));
  };

  const onLaneClick = (e: React.MouseEvent) => {
    if (outOfService) return;
    const idx = cellAt(e.clientX);
    if (idx !== null) createAt(idx);
  };

  const cellLabel = (idx: number) =>
    `New reservation, room ${room.room_number}, ${days[idx].toLocaleDateString(
      "en-US",
      { weekday: "long", month: "long", day: "numeric" },
    )}`;

  return (
    <div
      ref={laneRef}
      onMouseMove={onMove}
      onMouseLeave={() => setHoverIdx(null)}
      onClick={onLaneClick}
      className={cn("relative", !outOfService && "cursor-pointer")}
      style={{ width: windowDays * dayW, backgroundImage: gridBg(dayW) }}
    >
      <ColumnTints days={days} today={today} dayW={dayW} />

      {/* Hover affordance: a "+" cell inviting a new reservation on empty space */}
      {hoverIdx !== null && (
        <div
          className="pointer-events-none absolute inset-y-1.5 flex items-center justify-center rounded-md border border-dashed border-primary/50 bg-primary/5 text-primary/70"
          style={{ left: hoverIdx * dayW + 2, width: dayW - 4 }}
        >
          <Plus className="h-3.5 w-3.5" />
        </div>
      )}

      {!outOfService && focusIdx !== undefined && (
        <>
          <button
            type="button"
            aria-label={cellLabel(focusIdx)}
            title="Left and right arrows change the day"
            onKeyDown={onCellKey}
            onClick={(e) => {
              e.stopPropagation();
              createAt(focusIdx);
            }}
            className="pointer-events-none absolute inset-y-1.5 z-[5] flex items-center justify-center rounded-md border border-primary bg-card text-primary opacity-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{
              left: focusIdx * dayW + 2,
              width: dayW - 4,
              scrollMarginLeft: LEFT_W,
            }}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          {/* A changed label on a focused button isn't always announced. */}
          <span className="sr-only" aria-live="polite">
            {keyIdx !== null ? cellLabel(focusIdx) : ""}
          </span>
        </>
      )}

      {/* Out-of-order / maintenance band across the whole window */}
      {outOfService && (
        <div
          className="absolute inset-y-1.5 left-1 flex items-center rounded-md border border-dashed border-border px-2 text-xs text-muted-foreground"
          style={{
            width: windowDays * dayW - 8,
            backgroundImage:
              "repeating-linear-gradient(45deg, transparent, transparent 6px, rgba(100,116,139,0.12) 6px, rgba(100,116,139,0.12) 12px)",
          }}
        >
          {room.status === "out_of_order" ? "Out of order" : "Maintenance"}
        </div>
      )}

      {/* Reservation bars */}
      {!outOfService &&
        stays.map((s) => {
          const ci = parseApiDate(s.check_in);
          const co = parseApiDate(s.check_out);
          const winPx = windowDays * dayW;
          // Half-day convention: a stay starts at the middle of its check-in
          // day and ends at the middle of its check-out day. This leaves the
          // morning of the arrival day and the afternoon of the departure day
          // free, so the same room can be checked out and checked back in on
          // the same day and the two bars sit side by side, meeting mid-cell.
          const rawLeft = (offset(ci) + 0.5) * dayW;
          const rawRight = (offset(co) + 0.5) * dayW;
          const left = Math.max(0, rawLeft);
          const right = Math.min(winPx, rawRight);
          if (right <= left) return null; // outside this window

          const clippedL = rawLeft < 0;
          const clippedR = rawRight > winPx;
          const GAP = 2; // keeps neighbouring bars visually distinct
          const barW =
            right - left - (clippedL ? 0 : GAP) - (clippedR ? 0 : GAP);

          // Richer label as the bar widens: the full name once it fits, and
          // the night count when there's plenty of room. Narrow bars keep the
          // compact "Last, F." form (and everything truncates as a backstop).
          const stayN = Math.max(
            1,
            Math.round((co.getTime() - ci.getTime()) / DAY_MS),
          );
          const name =
            barW >= 110
              ? `${s.guest_first_name} ${s.guest_last_name}`.trim()
              : `${s.guest_last_name}${
                  s.guest_first_name ? `, ${s.guest_first_name[0]}.` : ""
                }`;

          return (
            <button
              key={s.id}
              onClick={(e) => {
                e.stopPropagation();
                onOpen(s.reservation_id);
              }}
              title={`${s.guest_first_name} ${s.guest_last_name} · Room ${s.room_number} · ${s.check_in.slice(
                0,
                10,
              )} → ${s.check_out.slice(0, 10)}`}
              className={cn(
                "absolute inset-y-1.5 flex items-center overflow-hidden px-2 text-left text-xs text-white shadow-md font-medium transition-colors",
                BAR[s.status] ??
                  "bg-slate-100 text-slate-600 ring-slate-200 hover:bg-slate-200",
                clippedL ? "rounded-l-none" : "rounded-l-xl",
                clippedR ? "rounded-r-none" : "rounded-r-xl",
              )}
              style={{
                left: left + (clippedL ? 0 : GAP),
                width: barW,
              }}
            >
              <span className="truncate">{name}</span>
              {barW >= 150 && (
                <span className="ml-auto shrink-0 pl-2 text-[10px] font-normal text-white">
                  {stayN} {stayN === 1 ? "night" : "nights"}
                </span>
              )}
            </button>
          );
        })}
    </div>
  );
}
