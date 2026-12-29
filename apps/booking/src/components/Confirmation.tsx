import { useEffect, useRef, type ReactNode } from "react";
import { CalendarPlus, Check } from "lucide-react";
import { Button, Spinner } from "./ui";
import { groupLines } from "./StaySummary";
import { formatDate, formatMoney, nights, plural } from "../lib/format";
import type { BookingConfirmation, CartLine } from "../types";

export function Confirmation({
  confirmation: c,
  lines,
  onReset,
}: {
  confirmation: BookingConfirmation;
  lines: CartLine[]; // what was booked, for the room names
  onReset: () => void;
}) {
  const stayNights = nights(c.checkIn, c.checkOut);
  const paid = c.payment.status === "completed" ? c.payment.amountCents : 0;
  const due = c.totalAmountCents - paid;

  return (
    <Done title={`You're booked, ${c.guest.firstName}`}>
      <p className="mt-2 text-[15px] text-muted-foreground">
        We're emailing your confirmation to{" "}
        <span className="break-all text-foreground">{c.guest.email}</span>.
      </p>

      <dl className="mt-6 divide-y divide-border border-y border-border text-[15px]">
        <Row label="Booking number">
          <span className="select-all font-semibold">{c.bookingRef}</span>
        </Row>
        <Row label="Hotel">{c.hotelName}</Row>
        <Row label="Check-in">{formatDate(c.checkIn)}</Row>
        <Row label="Check-out">
          {formatDate(c.checkOut)}
          <span className="block text-sm text-muted-foreground">
            {plural(stayNights, "night")}
          </span>
        </Row>
        <Row label={c.rooms.length === 1 ? "Room" : "Rooms"}>
          {groupLines(lines).map(({ line, qty }) => (
            <span key={line.ratePlan.id} className="block">
              {qty > 1 && `${qty} × `}
              {line.item.roomType.name}
            </span>
          ))}
        </Row>
        <Row label="Total">{formatMoney(c.totalAmountCents, c.currency)}</Row>
        {paid > 0 && (
          <Row label="Paid now">{formatMoney(paid, c.currency)}</Row>
        )}
        {due > 0 && (
          <Row label="Pay at the hotel">
            <span className="font-semibold">{formatMoney(due, c.currency)}</span>
          </Row>
        )}
      </dl>

      <div className="mt-6 flex flex-wrap gap-2">
        <Button type="button" className="h-12 px-6" onClick={() => downloadStayIcs(c)}>
          <CalendarPlus className="size-4" />
          Add to calendar
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-12 px-5"
          onClick={onReset}
        >
          Book another stay
        </Button>
      </div>
    </Done>
  );
}

// The guest is back from a payment company's own page.
export function PaymentReturn({
  status,
  bookingRef,
  error,
  onHome,
}: {
  status: "confirming" | "done" | "failed" | "unknown";
  bookingRef?: string;
  error?: string;
  onHome: () => void;
}) {
  if (status === "confirming") {
    return (
      <Panel>
        <p className="flex items-center gap-3 text-[15px]" role="status">
          <Spinner className="size-5" />
          Confirming your payment. Please keep this page open.
        </p>
      </Panel>
    );
  }
  if (status === "done") {
    return (
      <Done title="You're booked">
        <p className="mt-2 text-[15px] text-muted-foreground">
          Your payment went through. Your booking number is{" "}
          <span className="select-all font-semibold text-foreground">
            {bookingRef}
          </span>
          , and we're emailing your confirmation.
        </p>
        <Button type="button" variant="outline" className="mt-6 h-12 px-6" onClick={onHome}>
          Book another stay
        </Button>
      </Done>
    );
  }
  return (
    <Panel>
      <h1 className="text-2xl font-semibold tracking-tight">
        {status === "failed"
          ? "Your payment didn't go through"
          : "We couldn't check your payment"}
      </h1>
      <p className="mt-2 text-[15px] text-muted-foreground" role="alert">
        {error ?? "The payment wasn't completed."}
      </p>
      <Button type="button" className="mt-6 h-12 px-6" onClick={onHome}>
        Back to rooms
      </Button>
    </Panel>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-xl rounded-3xl bg-card p-6 shadow-panel sm:p-8">
      {children}
    </div>
  );
}

function Done({ title, children }: { title: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  // Start screen readers at the outcome rather than at the top of the page.
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <Panel>
      <span className="animate-pop-in flex size-12 items-center justify-center rounded-full bg-emerald-700 text-white">
        <Check className="size-6" strokeWidth={2.5} />
      </span>
      <h1
        ref={ref}
        tabIndex={-1}
        className="mt-5 break-words text-3xl font-semibold tracking-tight focus:outline-none"
      >
        {title}
      </h1>
      {children}
    </Panel>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-6 py-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right tabular-nums">{children}</dd>
    </div>
  );
}

// Build and download a calendar event for the stay (all-day, check-in →
// check-out). Self-contained .ics, no external service.
function downloadStayIcs(c: BookingConfirmation) {
  const day = (iso: string) => iso.slice(0, 10).replace(/-/g, "");
  const stamp =
    new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const esc = (s: string) =>
    s.replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Alojaneo//Booking//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${c.bookingRef || stamp}@alojaneo`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${day(c.checkIn)}`,
    `DTEND;VALUE=DATE:${day(c.checkOut)}`,
    `SUMMARY:${esc(`Stay at ${c.hotelName}`)}`,
    `DESCRIPTION:${esc(`Booking ${c.bookingRef} · ${c.guest.firstName} ${c.guest.lastName}`)}`,
    `LOCATION:${esc(c.hotelName)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const url = URL.createObjectURL(
    new Blob([ics], { type: "text/calendar;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${c.bookingRef || "booking"}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
