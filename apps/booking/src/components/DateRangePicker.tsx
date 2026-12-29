import { useEffect, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";
import { formatShortDate, parseApiDate, toApiDate } from "../lib/format";
import { cn } from "../lib/utils";

// Check-in and check-out side by side, both opening one range calendar. The
// chosen days pick up the hotel accent through the --rdp-* variables in
// index.css.
export function DateRangePicker({
  checkIn,
  checkOut,
  minDate,
  onChange,
}: {
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD, empty while the guest is choosing it
  minDate: Date;
  onChange: (checkIn: string, checkOut: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [months, setMonths] = useState(1);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  // Two months where they fit, one on narrow screens.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const apply = () => setMonths(mq.matches ? 2 : 1);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // First click is the check-in, second the check-out. Clicking an earlier day
  // (or the same one) moves the check-in instead: a stay is at least one night.
  function pick(day: Date) {
    const date = toApiDate(day);
    if (!checkIn || checkOut || date <= checkIn) {
      onChange(date, "");
      return;
    }
    onChange(checkIn, date);
    setOpen(false);
    trigger.current?.focus();
  }

  const segment = (label: string, value: string, choosing: boolean) => (
    <button
      type="button"
      onClick={(e) => {
        trigger.current = e.currentTarget;
        setOpen((o) => !o);
      }}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={cn(
        "flex h-14 min-w-0 flex-col justify-center rounded-2xl px-4 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        choosing && "bg-muted",
      )}
    >
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={cn(
          "truncate text-[15px] font-medium",
          !value && "font-normal text-muted-foreground",
        )}
      >
        {value ? formatShortDate(value) : "Pick a day"}
      </span>
    </button>
  );

  return (
    <div ref={ref} className="relative">
      <div className="relative grid grid-cols-2 rounded-2xl ring-1 ring-inset ring-input before:absolute before:inset-y-3 before:left-1/2 before:w-px before:bg-input">
        {segment("Check-in", checkIn, open && !!checkOut)}
        {segment("Check-out", checkOut, open && !checkOut)}
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Choose check-in and check-out dates"
          className="no-scrollbar animate-rise-in absolute -left-3 top-full z-30 mt-2 max-w-[calc(100vw-2rem)] overflow-x-auto rounded-3xl sm:left-0 bg-card p-3 shadow-pop"
        >
          <DayPicker
            mode="range"
            numberOfMonths={months}
            defaultMonth={checkIn ? parseApiDate(checkIn) : minDate}
            startMonth={minDate}
            selected={
              checkIn
                ? {
                    from: parseApiDate(checkIn),
                    to: checkOut ? parseApiDate(checkOut) : undefined,
                  }
                : undefined
            }
            onSelect={(_, day) => pick(day)}
            disabled={{ before: minDate }}
            weekStartsOn={1}
          />
          <p className="px-2 pb-1 text-sm text-muted-foreground" aria-live="polite">
            {checkIn && !checkOut ? "Now pick your check-out day" : "Pick your check-in day"}
          </p>
        </div>
      )}
    </div>
  );
}
