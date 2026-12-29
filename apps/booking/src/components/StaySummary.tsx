import type { ReactNode } from "react";
import { formatMoney, formatShortDate, plural } from "../lib/format";
import type { CartLine, SearchParams } from "../types";

// What the guest is booking and what it costs. Beside the rooms while choosing,
// and beside the form at checkout.
export function StaySummary({
  stay,
  nights,
  lines,
  total,
  payNow,
  currency,
  children,
}: {
  stay: SearchParams;
  nights: number;
  lines: CartLine[];
  total: number;
  payNow: number;
  currency: string;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label="Your stay"
      className="rounded-3xl bg-card p-5 shadow-panel"
    >
      <h2 className="text-lg font-semibold tracking-tight">Your stay</h2>
      <p className="mt-1 text-[15px]">
        {formatShortDate(stay.checkIn)} – {formatShortDate(stay.checkOut)}
      </p>
      <p className="text-sm text-muted-foreground">
        {plural(nights, "night")} · {plural(stay.guests, "guest")}
      </p>

      {lines.length === 0 ? (
        <p className="mt-4 border-t border-border pt-4 text-sm text-muted-foreground">
          Select a room to continue.
        </p>
      ) : (
        <>
          <ul className="mt-4 space-y-3 border-t border-border pt-4">
            {groupLines(lines).map(({ line, qty }) => (
              <li
                key={line.ratePlan.id}
                className="flex items-baseline justify-between gap-3 text-[15px]"
              >
                <span className="min-w-0 break-words">
                  {qty > 1 && `${qty} × `}
                  {line.item.roomType.name}
                  <span className="block text-sm text-muted-foreground">
                    {line.ratePlan.name}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">
                  {formatMoney(
                    line.ratePlan.baseRateCents * nights * qty,
                    currency,
                  )}
                </span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1.5 border-t border-border pt-4 text-sm">
            <div className="flex items-baseline justify-between gap-3 text-base font-semibold">
              <dt>Total</dt>
              <dd className="text-xl tabular-nums">
                {formatMoney(total, currency)}
              </dd>
            </div>
            {payNow > 0 && (
              <Amount label="Pay now" value={formatMoney(payNow, currency)} />
            )}
            {payNow < total && (
              <Amount
                label="Pay at the hotel"
                value={formatMoney(total - payNow, currency)}
              />
            )}
          </dl>
        </>
      )}
      {children}
    </section>
  );
}

function Amount({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

// "2 × Ocean View" instead of the same line twice.
export function groupLines(lines: CartLine[]) {
  const groups = new Map<string, { line: CartLine; qty: number }>();
  for (const line of lines) {
    const group = groups.get(line.ratePlan.id);
    if (group) group.qty += 1;
    else groups.set(line.ratePlan.id, { line, qty: 1 });
  }
  return [...groups.values()];
}
