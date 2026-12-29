import { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import { Button, buttonVariants } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { CenteredSpinner } from "../components/ui/spinner";
import { PageHeader } from "../components/Layout";
import { LoadError, StaleNotice } from "../components/States";
import { useAuth } from "../lib/auth";
import { can } from "../lib/permissions";
import { useRooms } from "../lib/setup";
import { usePrefetchTimeline, useTimeline } from "../lib/reservations";
import { formatDateShort, parseApiDate, toApiDate } from "../lib/format";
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
const ROW_H = 40; // one room lane
const GROUP_H = 36; // room-type row with the free counts
const HEADER_H = 60; // date header
const DEFAULT_DAY_W = 72; // first paint, before the card is measured
const NARROW = 640; // card width below which the phone sizes apply
const DAY_MS = 86_400_000;

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WINDOWS = [7, 14, 30];
const WINDOW_KEY = "alojaneo.calendar.days";
const COLLAPSED_KEY = "alojaneo.calendar.collapsed";

function readStored<T>(key: string, parse: (raw: unknown) => T | null): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : parse(JSON.parse(raw));
  } catch {
    return null;
  }
}
function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

function midnight(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
// Calendar arithmetic, not 24-hour steps: when the clocks change, a day is 23
// or 25 hours long and adding milliseconds repeats or skips a date.
function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
const daysBetween = (a: Date, b: Date) =>
  Math.round((b.getTime() - a.getTime()) / DAY_MS);

// ── How a stay looks ─────────────────────────────────────────────────
// Same colours as the dashboard's room map. Cancelled / no-show never reach the
// client: the timeline endpoint filters them out (the room is released).
type Look = "booked" | "in" | "out" | "done";

const LOOKS: Record<Look, { label: string; bar: string; swatch: string }> = {
  booked: {
    label: "Booked",
    bar: "bg-blue-100 text-blue-950 ring-blue-300 hover:bg-blue-200",
    swatch: "bg-blue-100 ring-blue-300",
  },
  in: {
    label: "In-house",
    bar: "bg-emerald-100 text-emerald-950 ring-emerald-300 hover:bg-emerald-200",
    swatch: "bg-emerald-100 ring-emerald-300",
  },
  out: {
    label: "Due out",
    bar: "bg-amber-100 text-amber-950 ring-amber-300 hover:bg-amber-200",
    swatch: "bg-amber-100 ring-amber-300",
  },
  done: {
    label: "Checked out",
    bar: "bg-slate-100 text-slate-600 ring-slate-300 hover:bg-slate-200",
    swatch: "bg-slate-100 ring-slate-300",
  },
};

const HATCH =
  "repeating-linear-gradient(45deg, transparent 0 6px, rgb(100 116 139 / 0.14) 6px 12px)";

function lookOf(s: TimelineStay, todayStr: string): Look {
  if (s.status === "checked_out") return "done";
  if (s.status === "checked_in") {
    return s.check_out.slice(0, 10) <= todayStr ? "out" : "in";
  }
  return "booked";
}

// A stay whose status no longer fits the date, so somebody has to act.
function problemOf(s: TimelineStay, todayStr: string): string | null {
  if (s.status === "confirmed" && s.check_in.slice(0, 10) < todayStr)
    return "Not checked in";
  if (s.status === "checked_in" && s.check_out.slice(0, 10) < todayStr)
    return "Overdue check-out";
  return null;
}

const guestName = (s: TimelineStay) =>
  `${s.guest_first_name ?? ""} ${s.guest_last_name ?? ""}`.trim();

const coversNight = (s: TimelineStay, day: string) =>
  s.check_in.slice(0, 10) <= day && s.check_out.slice(0, 10) > day;

interface RoomGroup {
  typeId: string;
  typeName: string;
  all: Room[]; // every room of the type, for the free counts
  rooms: Room[]; // the ones matching the search
}

interface Selection {
  room: Room;
  checkIn: string;
  checkOut: string;
}

// Cheap vertical day gridlines: one right border per column, drawn as a
// repeating background so an empty lane costs zero extra DOM.
const gridBg = (dayW: number) =>
  `repeating-linear-gradient(to right, transparent 0, transparent ${
    dayW - 1
  }px, hsl(var(--border)) ${dayW - 1}px, hsl(var(--border)) ${dayW}px)`;

const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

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
        if (!isWeekend(d) && !isToday) return null;
        return (
          <div
            key={i}
            className={cn(
              "pointer-events-none absolute inset-y-0",
              isToday ? "bg-blue-100/40" : "bg-muted/50",
            )}
            style={{ left: i * dayW, width: dayW }}
          />
        );
      })}
    </>
  );
}

export function TimelinePage() {
  const auth = useAuth();
  const canCreate = can(auth, "reservations", "create");
  const today = midnight(new Date());
  const todayStr = toApiDate(today);
  // Open a day before today so last night's guests are visible on load.
  const defaultStart = addDays(today, -1);

  const [windowDays, setWindowDays] = useState<number>(
    () =>
      readStored(WINDOW_KEY, (v) =>
        typeof v === "number" && WINDOWS.includes(v) ? v : null,
      ) ?? (window.innerWidth < NARROW ? 7 : 14),
  );
  const [start, setStart] = useState<Date>(defaultStart);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(
    () =>
      new Set(
        readStored(COLLAPSED_KEY, (v) => (Array.isArray(v) ? (v as string[]) : null)) ??
          [],
      ),
  );

  // In-place popups: a bar opens its reservation; empty nights start one.
  const [detailId, setDetailId] = useState<string | null>(null);
  const [createFor, setCreateFor] = useState<Selection | null>(null);

  function changeWindow(n: number) {
    setWindowDays(n);
    store(WINDOW_KEY, n);
  }
  function changeCollapsed(next: Set<string>) {
    setCollapsed(next);
    store(COLLAPSED_KEY, [...next]);
  }

  // Measure the scroll card so the day columns can stretch to fill its width.
  // A callback ref (re-runs when the card mounts after loading) plus a
  // ResizeObserver keeps `containerW` in sync with layout and scrollbar changes.
  const [containerW, setContainerW] = useState(0);
  const roRef = useRef<ResizeObserver | null>(null);
  // The grid unmounts while new dates load; come back to the same rooms.
  const gridRef = useRef<HTMLDivElement | null>(null);
  const scrollTop = useRef(0);
  const measureRef = useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    // React clears the ref before removing the element, so it can still be read.
    if (!el) scrollTop.current = gridRef.current?.scrollTop ?? 0;
    gridRef.current = el;
    if (!el) return;
    const update = () => setContainerW(el.clientWidth);
    update();
    roRef.current = new ResizeObserver(update);
    roRef.current.observe(el);
    el.scrollTop = scrollTop.current;
  }, []);

  const startKey = toApiDate(start);
  const days = useMemo(
    () =>
      Array.from({ length: windowDays }, (_, i) =>
        addDays(parseApiDate(startKey), i),
      ),
    [startKey, windowDays],
  );
  const dayKeys = useMemo(() => days.map(toApiDate), [days]);

  const rangeAt = (from: Date) => ({
    from: toApiDate(from),
    to: toApiDate(addDays(from, windowDays)),
  });
  const { from, to } = rangeAt(start);
  const rooms = useRooms();
  const timeline = useTimeline(from, to);
  usePrefetchTimeline([rangeAt(addDays(start, 7)), rangeAt(addDays(start, -7))]);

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

  const q = query.trim().toLowerCase();
  const matchesGuest = useCallback(
    (s: TimelineStay) => q !== "" && guestName(s).toLowerCase().includes(q),
    [q],
  );

  // Rooms grouped by type, groups ordered by type name, rooms by number
  // (the API already returns them number-ordered).
  const groups = useMemo<RoomGroup[]>(() => {
    const byType = new Map<string, RoomGroup>();
    for (const r of rooms.data ?? []) {
      let g = byType.get(r.room_type_id);
      if (!g) {
        g = {
          typeId: r.room_type_id,
          typeName: r.room_type_name ?? "Rooms",
          all: [],
          rooms: [],
        };
        byType.set(r.room_type_id, g);
      }
      g.all.push(r);
      if (
        q === "" ||
        r.room_number.toLowerCase().includes(q) ||
        g.typeName.toLowerCase().includes(q) ||
        (staysByRoom.get(r.id) ?? []).some(matchesGuest)
      ) {
        g.rooms.push(r);
      }
    }
    return [...byType.values()]
      .filter((g) => g.rooms.length > 0)
      .sort((a, b) => a.typeName.localeCompare(b.typeName));
  }, [rooms.data, staysByRoom, q, matchesGuest]);

  // Rooms that can still be sold, per night. Out-of-service rooms never count.
  const freeCounts = (list: Room[]) =>
    dayKeys.map(
      (day) =>
        list.filter(
          (r) =>
            r.status === "available" &&
            !(staysByRoom.get(r.id) ?? []).some((s) => coversNight(s, day)),
        ).length,
    );
  const totalFree = freeCounts(rooms.data ?? []);

  const narrow = containerW > 0 && containerW < NARROW;
  const leftW = narrow ? 120 : 200;
  const minDayW = narrow ? 48 : 34;
  const dayW =
    containerW > 0
      ? Math.max(minDayW, (containerW - leftW) / windowDays)
      : DEFAULT_DAY_W;
  const laneW = windowDays * dayW;
  // Without this, the first paint can leave a scrollbar behind when all fits.
  const fits = containerW > 0 && leftW + windowDays * minDayW <= containerW;

  const last = addDays(start, windowDays - 1);
  const rangeLabel = `${formatDateShort(startKey)} – ${last.toLocaleString(
    "en-US",
    { month: "short", day: "numeric", year: "numeric" },
  )}`;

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
  const noRooms = !rooms.isLoading && !failed && (rooms.data ?? []).length === 0;
  const allCollapsed =
    groups.length > 0 && groups.every((g) => collapsed.has(g.typeId));

  return (
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        title="Calendar"
        description="Every room and stay, day by day"
        actions={
          canCreate && (
            <Link
              to="/reservations/new"
              aria-label="New reservation"
              className={buttonVariants()}
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">New reservation</span>
            </Link>
          )
        }
      />

      {stale && (
        <StaleNotice
          updatedAt={Math.min(rooms.dataUpdatedAt, timeline.dataUpdatedAt)}
          onRetry={retry}
          retrying={retrying}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card shadow-panel">
        {/* Controls stay put while a new range loads. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-3 sm:px-4">
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              className="mr-1"
              onClick={() => setStart(defaultStart)}
            >
              Today
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setStart(addDays(start, -7))}
              aria-label="Back one week"
              title="Back one week"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setStart(addDays(start, 7))}
              aria-label="Forward one week"
              title="Forward one week"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            {/* Click the range to jump to any date (a native picker overlaid
                on the label, so it works without showPicker). */}
            <div className="relative flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-2 text-sm font-semibold tabular-nums transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-accent">
              {rangeLabel}
              <CalendarDays className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" />
              <input
                type="date"
                aria-label="Jump to date"
                title="Jump to date"
                value={startKey}
                onChange={(e) => {
                  if (e.target.value) setStart(parseApiDate(e.target.value));
                }}
                onClick={(e) => {
                  try {
                    e.currentTarget.showPicker();
                  } catch {
                    /* the browser opens its own picker */
                  }
                }}
                className="absolute inset-0 w-full cursor-pointer opacity-0"
              />
            </div>
          </div>

          <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Room or guest"
                aria-label="Search rooms, types or guests"
                className="h-9 w-full pl-8 shadow-none sm:w-52"
              />
            </div>
            <div
              role="group"
              aria-label="Days shown"
              className="flex shrink-0 rounded-lg bg-muted p-0.5 text-sm"
            >
              {WINDOWS.map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={windowDays === w}
                  aria-label={`${w} days`}
                  onClick={() => changeWindow(w)}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 leading-5 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3",
                    windowDays === w
                      ? "bg-card font-medium text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {w}
                  <span className="hidden xl:inline"> days</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {failed ? (
          <div className="flex flex-1 items-center justify-center">
            <LoadError
              title="Couldn't load the calendar"
              body="Rooms may be booked for these dates. Check your connection and try again before taking a reservation."
              onRetry={retry}
              retrying={retrying}
            />
          </div>
        ) : loading ? (
          <div className="flex flex-1 items-center justify-center">
            <CenteredSpinner label="Loading calendar…" />
          </div>
        ) : noRooms ? (
          <p className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
            <span>
              No rooms yet.{" "}
              <Link
                to="/rooms"
                className="font-medium text-blue-600 hover:underline"
              >
                Add your rooms
              </Link>{" "}
              to see them here.
            </span>
          </p>
        ) : groups.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm text-muted-foreground">
              No room, type or guest matches “{query.trim()}” in these dates.
            </p>
            <Button variant="outline" size="sm" onClick={() => setQuery("")}>
              Clear search
            </Button>
          </div>
        ) : (
          <div
            // Keyed so React never reuses the spinner's element, which would
            // reset the scroll position before it can be saved.
            key="grid"
            ref={measureRef}
            className={cn(
              "setup-button-space min-h-0 flex-1 overflow-y-auto",
              fits ? "overflow-x-hidden" : "overflow-x-auto",
            )}
          >
            <div
              className="flex min-h-full flex-col"
              style={{ width: leftW + laneW }}
            >
              {/* Date header, with how many rooms are left each night */}
              <div
                className="sticky top-0 z-30 flex border-b border-border bg-card"
                style={{ height: HEADER_H }}
              >
                <div
                  className="sticky left-0 z-10 flex shrink-0 items-end border-r border-border bg-card px-2 pb-1.5"
                  style={{ width: leftW }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      changeCollapsed(
                        allCollapsed
                          ? new Set()
                          : new Set(groups.map((g) => g.typeId)),
                      )
                    }
                    disabled={q !== ""}
                    className="flex items-center gap-1 whitespace-nowrap rounded-md px-1 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:invisible"
                  >
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 transition-transform",
                        allCollapsed && "-rotate-90",
                      )}
                    />
                    {allCollapsed ? "Show rooms" : "Hide rooms"}
                  </button>
                </div>
                {days.map((d, i) => (
                  <DayHeading
                    key={dayKeys[i]}
                    day={d}
                    first={i === 0}
                    isToday={dayKeys[i] === todayStr}
                    past={dayKeys[i] < todayStr}
                    free={totalFree[i]}
                    dayW={dayW}
                  />
                ))}
              </div>

              {groups.map((group) => {
                const open = q !== "" || !collapsed.has(group.typeId);
                const free = freeCounts(group.all);
                return (
                  <section key={group.typeId} aria-label={group.typeName}>
                    {/* Room type, with free rooms per night. Sticks under the
                        dates so it's always clear which type you're in. */}
                    <div
                      className="sticky z-20 flex border-b border-border bg-[#f8f9fb]"
                      style={{ top: HEADER_H, height: GROUP_H }}
                    >
                      <button
                        type="button"
                        aria-expanded={open}
                        disabled={q !== ""}
                        title={group.typeName}
                        onClick={() => {
                          const next = new Set(collapsed);
                          if (next.has(group.typeId)) next.delete(group.typeId);
                          else next.add(group.typeId);
                          changeCollapsed(next);
                        }}
                        className="sticky left-0 z-10 flex shrink-0 items-center gap-1 border-r border-border bg-[#f8f9fb] px-2 text-left text-xs font-semibold transition-colors enabled:hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        style={{ width: leftW }}
                      >
                        <ChevronDown
                          className={cn(
                            "h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform",
                            !open && "-rotate-90",
                          )}
                        />
                        <span className="truncate">{group.typeName}</span>
                      </button>
                      {free.map((n, i) => (
                        <FreeCell
                          key={dayKeys[i]}
                          free={n}
                          past={dayKeys[i] < todayStr}
                          dayW={dayW}
                        />
                      ))}
                    </div>

                    {open &&
                      group.rooms.map((room) => (
                        <div
                          key={room.id}
                          className="flex border-b border-border"
                          style={{ height: ROW_H }}
                        >
                          <RoomCell room={room} width={leftW} />
                          <Lane
                            room={room}
                            stays={staysByRoom.get(room.id) ?? []}
                            days={days}
                            dayKeys={dayKeys}
                            start={start}
                            today={today}
                            todayStr={todayStr}
                            dayW={dayW}
                            leftW={leftW}
                            canCreate={canCreate}
                            isFaded={(s) =>
                              q !== "" &&
                              !matchesGuest(s) &&
                              (staysByRoom.get(room.id) ?? []).some(matchesGuest)
                            }
                            onOpen={setDetailId}
                            onCreate={setCreateFor}
                          />
                        </div>
                      ))}
                  </section>
                );
              })}

              {/* Filler: keeps the column grid running to the bottom of the
                  card when the rooms don't fill the available height. */}
              <div className="flex flex-1">
                <div
                  className="sticky left-0 z-10 shrink-0 border-r border-border bg-card"
                  style={{ width: leftW }}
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
        )}

        {/* Colour key */}
        <div className="setup-button-inset flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {Object.values(LOOKS).map((l) => (
            <span key={l.label} className="inline-flex items-center gap-1.5">
              <span
                className={cn("h-3 w-4 rounded ring-1 ring-inset", l.swatch)}
              />
              {l.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-3 w-4 rounded ring-1 ring-inset ring-border"
              style={{ backgroundImage: HATCH }}
            />
            Out of service
          </span>
          {canCreate && (
            <span className="ml-auto hidden lg:inline">
              Drag across free nights to book them
            </span>
          )}
        </div>
      </div>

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

function DayHeading({
  day,
  first,
  isToday,
  past,
  free,
  dayW,
}: {
  day: Date;
  first: boolean;
  isToday: boolean;
  past: boolean;
  free: number;
  dayW: number;
}) {
  const tight = dayW < 58;
  const showMonth = first || day.getDate() === 1;
  return (
    <div
      aria-current={isToday ? "date" : undefined}
      className={cn(
        "flex shrink-0 flex-col items-center justify-center overflow-hidden whitespace-nowrap border-r border-border text-xs leading-tight",
        isWeekend(day) && "bg-muted/50",
        isToday && "bg-blue-100/40",
      )}
      style={{ width: dayW }}
    >
      <span className={isToday ? "font-medium text-blue-700" : "text-muted-foreground"}>
        {showMonth && (tight || !isToday)
          ? day.toLocaleString("en-US", { month: "short" })
          : tight
            ? WEEKDAY[day.getDay()].slice(0, 2)
            : WEEKDAY[day.getDay()]}
      </span>
      <span
        className={cn(
          "my-px flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-sm font-semibold tabular-nums",
          isToday && "bg-blue-600 text-white",
        )}
      >
        {day.getDate()}
      </span>
      <span
        className={cn(
          "text-[11px] tabular-nums",
          free === 0 ? "font-medium text-red-700" : "text-muted-foreground",
          past && "invisible",
        )}
      >
        {free === 0 ? "Full" : tight ? free : `${free} free`}
        {tight && free > 0 && <span className="sr-only"> free</span>}
      </span>
    </div>
  );
}

function FreeCell({
  free,
  past,
  dayW,
}: {
  free: number;
  past: boolean;
  dayW: number;
}) {
  return (
    <div
      className="flex shrink-0 items-center justify-center text-xs tabular-nums"
      style={{ width: dayW }}
    >
      {!past &&
        (free === 0 ? (
          <span className="font-medium text-red-700">Full</span>
        ) : (
          <span className="text-muted-foreground">
            <span className="font-semibold text-foreground">{free}</span>
            <span className={dayW < 58 ? "sr-only" : undefined}> free</span>
          </span>
        ))}
    </div>
  );
}

function RoomCell({ room, width }: { room: Room; width: number }) {
  const cleaning =
    room.housekeeping_status === "dirty"
      ? "Needs cleaning"
      : room.housekeeping_status === "in_progress"
        ? "Being cleaned"
        : null;
  return (
    <div
      className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-border bg-card pl-[1.625rem] pr-3"
      style={{ width }}
    >
      <span className="truncate text-sm font-semibold tabular-nums">
        {room.room_number}
      </span>
      {cleaning && (
        <span title={cleaning} className="ml-auto shrink-0">
          <Sparkles className="h-3.5 w-3.5 text-orange-600" aria-hidden />
          <span className="sr-only">{cleaning}</span>
        </span>
      )}
    </div>
  );
}

// ── One room lane ────────────────────────────────────────────────────
function Lane({
  room,
  stays,
  days,
  dayKeys,
  start,
  today,
  todayStr,
  dayW,
  leftW,
  canCreate,
  isFaded,
  onOpen,
  onCreate,
}: {
  room: Room;
  stays: TimelineStay[];
  days: Date[];
  dayKeys: string[];
  start: Date;
  today: Date;
  todayStr: string;
  dayW: number;
  leftW: number;
  canCreate: boolean;
  isFaded: (s: TimelineStay) => boolean;
  onOpen: (reservationId: string) => void;
  onCreate: (selection: Selection) => void;
}) {
  const windowDays = days.length;
  const outOfService = room.status !== "available";
  const bookable = canCreate && !outOfService;
  const laneRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  // First and last night while dragging; `from` is where the drag began.
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const pointerType = useRef("mouse");

  const freeIdx = dayKeys.flatMap((day, i) =>
    stays.some((s) => coversNight(s, day)) ? [] : [i],
  );

  // Keyboard path to the same thing: one button per lane that the left and
  // right arrows move between free nights.
  const todayIdx = Math.max(0, daysBetween(start, today));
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

  const cellAt = (clientX: number): number => {
    const left = laneRef.current?.getBoundingClientRect().left ?? 0;
    const idx = Math.floor((clientX - left) / dayW);
    return Math.min(windowDays - 1, Math.max(0, idx));
  };

  // Extend from the first night towards the pointer, stopping at a booking.
  const reach = (from: number, target: number): number => {
    const step = target >= from ? 1 : -1;
    let to = from;
    while (to !== target && freeIdx.includes(to + step)) to += step;
    return to;
  };

  const create = (a: number, b: number) =>
    onCreate({
      room,
      checkIn: dayKeys[Math.min(a, b)],
      checkOut: toApiDate(addDays(days[Math.max(a, b)], 1)),
    });

  const onBar = (e: React.SyntheticEvent) =>
    !!(e.target as HTMLElement).closest("button");

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerType.current = e.pointerType;
    // Touch keeps its native scrolling; a tap books one night (see onClick).
    if (!bookable || e.pointerType !== "mouse" || e.button !== 0 || onBar(e))
      return;
    const idx = cellAt(e.clientX);
    if (!freeIdx.includes(idx)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setHoverIdx(null);
    setDrag({ from: idx, to: idx });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!bookable || e.pointerType !== "mouse") return;
    const idx = cellAt(e.clientX);
    if (drag) {
      const to = reach(drag.from, idx);
      if (to !== drag.to) setDrag({ from: drag.from, to });
      return;
    }
    setHoverIdx(!onBar(e) && freeIdx.includes(idx) ? idx : null);
  };

  const onPointerUp = () => {
    if (!drag) return;
    setDrag(null);
    create(drag.from, drag.to);
  };

  const onClick = (e: React.MouseEvent) => {
    if (!bookable || pointerType.current === "mouse" || onBar(e)) return;
    const idx = cellAt(e.clientX);
    if (freeIdx.includes(idx)) create(idx, idx);
  };

  const cellLabel = (idx: number) =>
    `New reservation, room ${room.room_number}, ${days[idx].toLocaleDateString(
      "en-US",
      { weekday: "long", month: "long", day: "numeric" },
    )}`;

  const ghost = drag
    ? { a: Math.min(drag.from, drag.to), b: Math.max(drag.from, drag.to) }
    : hoverIdx !== null
      ? { a: hoverIdx, b: hoverIdx }
      : null;
  const ghostNights = ghost ? ghost.b - ghost.a + 1 : 0;

  return (
    <div
      ref={laneRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
      onPointerLeave={() => setHoverIdx(null)}
      onClick={onClick}
      className={cn(
        "relative select-none",
        (hoverIdx !== null || drag) && "cursor-pointer",
      )}
      style={{ width: windowDays * dayW, backgroundImage: gridBg(dayW) }}
    >
      <ColumnTints days={days} today={today} dayW={dayW} />

      {ghost && (
        <div
          className="pointer-events-none absolute inset-y-1 z-[4] flex items-center justify-center gap-1 overflow-hidden whitespace-nowrap rounded-lg border border-dashed border-primary/60 bg-card text-xs font-medium text-primary"
          style={{ left: ghost.a * dayW + 2, width: ghostNights * dayW - 5 }}
        >
          {drag && ghostNights * dayW >= 64 ? (
            `${ghostNights} ${ghostNights === 1 ? "night" : "nights"}`
          ) : drag ? (
            ghostNights
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
        </div>
      )}

      {bookable && focusIdx !== undefined && (
        <>
          <button
            type="button"
            aria-label={cellLabel(focusIdx)}
            title="Left and right arrows change the day"
            onKeyDown={onCellKey}
            onClick={(e) => {
              e.stopPropagation();
              create(focusIdx, focusIdx);
            }}
            className="pointer-events-none absolute inset-y-1 z-[5] flex items-center justify-center rounded-lg border border-primary bg-card text-primary opacity-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{
              left: focusIdx * dayW + 2,
              width: dayW - 5,
              scrollMarginLeft: leftW,
              scrollMarginTop: HEADER_H + GROUP_H,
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

      {/* Out of service: hatched, with any bookings still visible on top. A
          guest due in a room that's being repaired needs to be noticed. */}
      {outOfService && (
        <div
          className="absolute inset-0 flex items-center px-3 text-xs text-slate-600"
          style={{ backgroundImage: HATCH }}
        >
          <span className="rounded bg-card px-1.5 py-0.5">
            {room.status === "out_of_order" ? "Out of order" : "Maintenance"}
          </span>
        </div>
      )}

      {stays.map((s) => (
        <StayBar
          key={s.id}
          stay={s}
          start={start}
          todayStr={todayStr}
          windowDays={windowDays}
          dayW={dayW}
          leftW={leftW}
          faded={isFaded(s)}
          onOpen={() => onOpen(s.reservation_id)}
        />
      ))}
    </div>
  );
}

function StayBar({
  stay: s,
  start,
  todayStr,
  windowDays,
  dayW,
  leftW,
  faded,
  onOpen,
}: {
  stay: TimelineStay;
  start: Date;
  todayStr: string;
  windowDays: number;
  dayW: number;
  leftW: number;
  faded: boolean;
  onOpen: () => void;
}) {
  const ci = parseApiDate(s.check_in);
  const co = parseApiDate(s.check_out);
  const winPx = windowDays * dayW;
  // Half-day convention: a stay starts at the middle of its check-in day and
  // ends at the middle of its check-out day, so a room can be checked out and
  // back in on the same day and the two bars meet mid-cell.
  const rawLeft = (daysBetween(start, ci) + 0.5) * dayW;
  const rawRight = (daysBetween(start, co) + 0.5) * dayW;
  const left = Math.max(0, rawLeft);
  const right = Math.min(winPx, rawRight);
  if (right <= left) return null; // outside this window

  const clippedL = rawLeft < 0;
  const clippedR = rawRight > winPx;
  const GAP = 1.5; // keeps neighbouring bars visually distinct
  const barW = right - left - (clippedL ? 0 : GAP) - (clippedR ? 0 : GAP);

  const nights = Math.max(1, daysBetween(ci, co));
  const nightsLabel = `${nights} ${nights === 1 ? "night" : "nights"}`;
  const look = LOOKS[lookOf(s, todayStr)];
  const problem = problemOf(s, todayStr);
  // The full name once it fits; narrow bars keep the surname.
  const name = barW >= 110 ? guestName(s) : s.guest_last_name || guestName(s);
  const summary = [
    guestName(s),
    `Room ${s.room_number}`,
    `${formatDateShort(s.check_in)} to ${formatDateShort(s.check_out)}`,
    nightsLabel,
    look.label,
    problem,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      title={summary}
      aria-label={summary}
      className={cn(
        "absolute inset-y-1 flex items-center gap-1 overflow-hidden px-2 text-left text-xs font-medium ring-1 ring-inset transition-[background-color,opacity] focus-visible:z-[6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        look.bar,
        clippedL ? "rounded-l-none" : "rounded-l-lg",
        clippedR ? "rounded-r-none" : "rounded-r-lg",
        faded && "opacity-30",
      )}
      style={{
        left: left + (clippedL ? 0 : GAP),
        width: barW,
        scrollMarginLeft: leftW,
        scrollMarginTop: HEADER_H + GROUP_H,
      }}
    >
      {problem && (
        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-700" aria-hidden />
      )}
      <span className="truncate">{name}</span>
      {barW >= 170 && (
        <span className="ml-auto shrink-0 pl-2 text-[11px] font-normal opacity-80">
          {nightsLabel}
        </span>
      )}
    </button>
  );
}
