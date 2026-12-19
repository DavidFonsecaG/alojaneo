import { Container } from "./ui";

const STEPS = [
  {
    title: "Set up your rooms and rates",
    body: "Add room types, prices and a deposit rule. Most hotels are ready in an afternoon.",
  },
  {
    title: "Share your link or embed the widget",
    body: "Send guests your booking page, or drop one line of code onto the website you already have.",
  },
  {
    title: "Run every stay from one screen",
    body: "Reservations, check-ins, payments and housekeeping all live in your dashboard.",
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <Container>
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl text-ink sm:text-[2.6rem] sm:leading-[1.1]">
            Live in a day, not a quarter
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-slate">
            Three steps from signing up to taking your first direct booking.
          </p>
        </div>

        {/* A genuine sequence, so the numbers belong here. */}
        <ol className="mt-12 grid gap-8 sm:grid-cols-3 sm:gap-6">
          {STEPS.map((step, i) => (
            <li key={step.title} className="relative">
              <div className="flex items-center gap-3">
                <span className="font-display flex h-10 w-10 items-center justify-center rounded-full bg-ink text-base text-white">
                  {i + 1}
                </span>
                {i < STEPS.length - 1 && (
                  <span className="hidden h-px flex-1 bg-ink/10 sm:block" />
                )}
              </div>
              <h3 className="mt-4 text-lg font-semibold text-ink">{step.title}</h3>
              <p className="mt-1.5 leading-relaxed text-slate">{step.body}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
