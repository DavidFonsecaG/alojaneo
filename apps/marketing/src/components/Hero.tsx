import { CalendarCheck, ShieldCheck } from "lucide-react";
import { Button, Container } from "./ui";
import { APP_URL, DEMO_URL } from "../lib/cn";

const HERO_IMG =
  "https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=1400&q=70";

export function Hero() {
  return (
    <section className="relative overflow-hidden bg-ink text-white">
      {/* Quiet texture + a blue glow bleeding from the seam with the photo. */}
      <div className="dot-field pointer-events-none absolute inset-0 opacity-70" />
      <div className="pointer-events-none absolute -right-40 top-10 h-[34rem] w-[34rem] rounded-full bg-blue/25 blur-[120px]" />

      <Container className="relative grid items-center gap-12 py-16 sm:py-20 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:py-24">
        <div className="animate-rise-in">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-medium text-sky ring-1 ring-inset ring-white/15">
            <span className="h-1.5 w-1.5 rounded-full bg-blue" />
            For independent hotels on the coast
          </span>

          <h1 className="font-display mt-5 text-[2.6rem] leading-[1.05] sm:text-6xl">
            Take bookings directly.
            <br />
            Keep the commission.
          </h1>

          <p className="mt-5 max-w-[34ch] text-lg leading-relaxed text-white/80">
            Alojaneo is the booking engine and front desk for your hotel. Guests
            reserve on your own site, pay a deposit, and every stay lands in one
            screen your team runs all day.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button href={APP_URL} variant="light" size="lg" external>
              Start free
            </Button>
            <Button href={DEMO_URL} variant="outline-light" size="lg" external>
              See a live booking page
            </Button>
          </div>

          <p className="mt-5 text-sm text-white/55">
            No setup fee. No booking fees. Cancel whenever you like.
          </p>
        </div>

        {/* The memorable moment: a real coastal room, with the direct-booking
            card floating over it — the whole product in one glance. */}
        <div className="relative">
          <div className="overflow-hidden rounded-3xl shadow-lift ring-1 ring-white/10">
            <img
              src={HERO_IMG}
              alt="An ocean-view terrace and pool at an independent coastal hotel"
              width={1400}
              height={1000}
              className="h-[22rem] w-full object-cover sm:h-[28rem]"
            />
          </div>

          <div className="absolute -bottom-6 left-4 w-[18rem] max-w-[82%] rounded-2xl bg-white p-4 text-ink shadow-lift sm:-left-6">
            <div className="flex items-center justify-between text-xs text-slate">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <CalendarCheck className="h-4 w-4 text-blue" />
                2 nights
              </span>
              <span className="rounded-full bg-sky px-2 py-0.5 font-medium text-blue-700">
                No booking fees
              </span>
            </div>
            <div className="mt-2 text-[1.05rem] font-semibold">Ocean View Suite</div>
            <div className="text-sm text-slate">Fri 12 Jun → Sun 14 Jun</div>
            <div className="my-3 h-px bg-ink/10" />
            <div className="flex items-end justify-between">
              <span className="text-sm text-slate">Deposit today</span>
              <span className="text-xl font-bold tabular-nums">$90</span>
            </div>
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              className="mt-3 h-11 w-full rounded-full bg-blue text-sm font-semibold text-white"
            >
              Pay $90 &amp; confirm
            </button>
          </div>

          <div className="absolute -right-3 top-5 hidden items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-medium text-ink shadow-card sm:flex">
            <ShieldCheck className="h-4 w-4 text-blue" />
            Room held instantly
          </div>
        </div>
      </Container>
    </section>
  );
}
