import type { FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { DateRangePicker } from "./DateRangePicker";
import { Button, Spinner } from "./ui";
import { MAX_GUESTS } from "../lib/search";

export function SearchBar({
  checkIn,
  checkOut,
  guests,
  minDate,
  error,
  busy,
  onDates,
  onGuests,
  onSubmit,
}: {
  checkIn: string;
  checkOut: string;
  guests: number;
  minDate: Date;
  error: string | null;
  busy: boolean;
  onDates: (checkIn: string, checkOut: string) => void;
  onGuests: (v: number) => void;
  onSubmit: () => void;
}) {
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
      className="relative z-20 rounded-3xl bg-card p-3 shadow-panel"
    >
      <div className="grid gap-2 md:grid-cols-[1fr_auto_auto]">
        <DateRangePicker
          checkIn={checkIn}
          checkOut={checkOut}
          minDate={minDate}
          onChange={onDates}
        />
        <div className="grid grid-cols-2 gap-2 md:contents">
          <label className="relative flex h-14 flex-col justify-center rounded-2xl ring-1 ring-inset ring-input transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-muted md:w-36">
            <span className="px-4 text-xs text-muted-foreground">Guests</span>
            <select
              value={guests}
              onChange={(e) => onGuests(Number(e.target.value))}
              className="absolute inset-0 w-full cursor-pointer appearance-none rounded-2xl bg-transparent px-4 pb-1.5 pt-6 text-[15px] font-medium focus:outline-none"
            >
              {Array.from({ length: MAX_GUESTS }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "guest" : "guests"}
                </option>
              ))}
            </select>
            {/* Holds the line the select is drawn over. */}
            <span aria-hidden className="h-[22px]" />
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          </label>
          <Button type="submit" className="h-14 px-8 text-base" disabled={busy}>
            {busy && <Spinner />}
            Search
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="px-2 pt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
