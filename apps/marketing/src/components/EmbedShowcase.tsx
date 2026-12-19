import { Container } from "./ui";

export function EmbedShowcase() {
  return (
    <section className="py-20 sm:py-28">
      <Container>
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 className="font-display text-3xl text-ink sm:text-[2.4rem] sm:leading-[1.12]">
              Already have a website? Add booking in one line.
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-slate">
              Paste one snippet and the booking engine appears right on your
              page — matched to your brand, resizing to fit. Or let it open as a
              tidy “Book now” pop-up. No developer required beyond the paste.
            </p>
          </div>

          <div>
            <div className="overflow-hidden rounded-2xl bg-ink shadow-lift">
              <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-3">
                <span className="h-2.5 w-2.5 rounded-full bg-white/25" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/25" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/25" />
                <span className="ml-2 text-xs text-white/50">your-website.com</span>
              </div>
              <pre className="overflow-x-auto px-5 py-5 text-[0.82rem] leading-relaxed text-sky">
                <code>{`<script src="https://book.alojaneo.com/embed.js"
        data-hotel="your-hotel"
        data-mode="inline">
</script>`}</code>
              </pre>
            </div>

            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-ink/10 bg-white p-4 shadow-card">
              <span
                aria-hidden="true"
                className="inline-flex h-10 items-center rounded-full bg-blue px-5 text-sm font-semibold text-white"
              >
                Book now
              </span>
              <span className="text-sm text-slate">
                Button mode drops a tidy pop-up on any page.
              </span>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
