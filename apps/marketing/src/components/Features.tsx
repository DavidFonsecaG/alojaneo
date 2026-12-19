import {
  CalendarRange,
  Code2,
  CreditCard,
  Globe,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { Container } from "./ui";

type Feature = { icon: LucideIcon; title: string; body: string };

const FEATURES: Feature[] = [
  {
    icon: Globe,
    title: "Your own booking page",
    body: "A branded page where guests see live availability and reserve in a minute — no OTA in the middle.",
  },
  {
    icon: CalendarRange,
    title: "One calendar for every room",
    body: "A clear timeline of arrivals, stays and departures, colour-coded by status so nothing slips.",
  },
  {
    icon: CreditCard,
    title: "Deposits paid online",
    body: "Collect a card deposit at the moment of booking through Kushki, the Latin-American payment gateway.",
  },
  {
    icon: Sparkles,
    title: "Housekeeping that keeps up",
    body: "Rooms turn to “needs cleaning” on checkout, so your team always knows what to prepare next.",
  },
  {
    icon: Code2,
    title: "Embed it anywhere",
    body: "One line of code puts the booking engine on the website you already have. No rebuild.",
  },
  {
    icon: ShieldCheck,
    title: "Never double-booked",
    body: "The same room can’t be sold twice — it’s enforced in the database, not left to chance.",
  },
];

export function Features() {
  return (
    <section id="features" className="scroll-mt-20 py-20 sm:py-28">
      <Container>
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl text-ink sm:text-[2.6rem] sm:leading-[1.1]">
            Everything the front desk needs, in one place
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-slate">
            Run reservations, rooms, payments and housekeeping from a single
            screen — and let guests book you directly.
          </p>
        </div>

        {/* A hairline grid (gap shows the panel colour through), not a tray of
            identical floating cards. Renders cleanly at any row/column count. */}
        <div className="mt-12 overflow-hidden rounded-3xl border border-ink/10 shadow-card">
          <div className="grid gap-px bg-ink/10 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <div key={title} className="bg-white p-7">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-sky text-blue-700">
                  <Icon className="h-[22px] w-[22px]" strokeWidth={2} />
                </span>
                <h3 className="mt-4 text-lg font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 leading-relaxed text-slate">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </Container>
    </section>
  );
}
