import { Button, Container } from "./ui";
import { APP_URL, DEMO_URL } from "../lib/cn";

export function CtaBand() {
  return (
    <section id="pricing" className="scroll-mt-20 py-6 sm:py-10">
      <Container>
        <div className="relative overflow-hidden rounded-[2rem] bg-ink px-8 py-14 text-center text-white sm:px-12 sm:py-20">
          <div className="dot-field pointer-events-none absolute inset-0 opacity-60" />
          <div className="pointer-events-none absolute left-1/2 top-0 h-80 w-80 -translate-x-1/2 rounded-full bg-blue/25 blur-[110px]" />

          <div className="relative mx-auto max-w-2xl">
            <h2 className="font-display text-3xl sm:text-5xl sm:leading-[1.08]">
              Simple pricing. Never a cut of your bookings.
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-white/80">
              Free to start. One flat monthly plan when you&rsquo;re ready — so
              every reservation you take stays yours.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button href={APP_URL} variant="light" size="lg" external>
                Start free
              </Button>
              <Button href={DEMO_URL} variant="outline-light" size="lg" external>
                See a live booking page
              </Button>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
