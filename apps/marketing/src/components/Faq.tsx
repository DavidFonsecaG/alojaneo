import { Container } from "./ui";

const FAQS: { q: string; a: string }[] = [
  {
    q: "How much does Alojaneo cost?",
    a: "No setup fee and no per-booking commission — unlike the OTAs that take a cut of every reservation. You keep what your guests pay. See the pricing section for current plans.",
  },
  {
    q: "Do my guests pay a booking fee?",
    a: "No. Guests book directly on your page with no added booking fees, so your rates stay competitive and the full value of each stay is yours.",
  },
  {
    q: "Can I add the booking engine to my existing website?",
    a: "Yes. Share your Alojaneo booking link, or drop a single line of code to embed the booking widget right inside the website you already have.",
  },
  {
    q: "How do guests pay?",
    a: "You connect a payment provider (such as Kushki or Payphone) to take deposits or full payments online. You can also run on a deposit policy that fits your property.",
  },
  {
    q: "Do I need technical skills to set it up?",
    a: "No. Add your room types, prices, and a deposit rule, and you're ready to take bookings — most hotels are live in an afternoon.",
  },
  {
    q: "Can I run the whole front desk from Alojaneo?",
    a: "Yes. Reservations, per-room check-in and check-out, payments, and housekeeping all live in one dashboard, built for small independent hotels.",
  },
  {
    q: "Is my data secure?",
    a: "Each hotel's data is strictly isolated, passwords are hashed, payment credentials are encrypted, and all traffic is served over HTTPS.",
  },
];

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-20 bg-paper py-20 sm:py-28">
      <Container>
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl text-ink sm:text-[2.6rem] sm:leading-[1.1]">
            Frequently asked questions
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-slate">
            Everything you need to know before taking your first direct booking.
          </p>
        </div>

        <div className="mt-10 divide-y divide-ink/10 border-y border-ink/10">
          {FAQS.map((item) => (
            <details key={item.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold text-ink">
                {item.q}
                <span className="shrink-0 text-2xl font-normal text-slate transition-transform duration-200 group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-slate">
                {item.a}
              </p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}
