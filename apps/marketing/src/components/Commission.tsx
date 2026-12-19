import { Container } from "./ui";

export function Commission() {
  return (
    <section className="pb-4 pt-16 sm:pt-20">
      <Container>
        <div className="grid items-center gap-8 rounded-3xl bg-sky p-8 sm:grid-cols-2 sm:p-12">
          <div>
            <div className="font-display text-6xl text-slate-600 sm:text-7xl">
              15&ndash;25%
            </div>
            <p className="mt-2 text-slate">
              What the big booking sites take from every reservation they send
              you.
            </p>
          </div>
          <div className="sm:border-l sm:border-ink/10 sm:pl-12">
            <div className="font-display text-6xl text-blue sm:text-7xl">0%</div>
            <p className="mt-2 text-ink">
              What Alojaneo takes from a booking. Guests reserve on your own
              page, so the full price is yours to keep.
            </p>
          </div>
        </div>
      </Container>
    </section>
  );
}
