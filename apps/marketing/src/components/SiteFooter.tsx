import { Container, Logo } from "./ui";
import { APP_URL, DEMO_URL } from "../lib/cn";

const COLS: { heading: string; links: { label: string; href: string; external?: boolean }[] }[] = [
  {
    heading: "Product",
    links: [
      { label: "Features", href: "#features" },
      { label: "How it works", href: "#how" },
      { label: "Pricing", href: "#pricing" },
      { label: "Live booking page", href: DEMO_URL, external: true },
    ],
  },
  {
    heading: "For hotels",
    links: [
      { label: "Start free", href: APP_URL, external: true },
      { label: "Staff login", href: APP_URL, external: true },
    ],
  },
  {
    heading: "Legal",
    links: [
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
      { label: "Cookies", href: "/cookies" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-ink/10 bg-paper py-14">
      <Container>
        <div className="grid gap-10 sm:grid-cols-[1.5fr_1fr_1fr]">
          <div className="max-w-xs">
            <Logo />
            <p className="mt-4 text-sm leading-relaxed text-slate">
              The booking engine and front desk for independent hotels in Ecuador
              and across the Pacific coast.
            </p>
          </div>

          {COLS.map((col) => (
            <div key={col.heading}>
              <h3 className="text-sm font-semibold text-ink">{col.heading}</h3>
              <ul className="mt-3 space-y-2.5">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <a
                      href={l.href}
                      {...(l.external ? { target: "_blank", rel: "noreferrer" } : {})}
                      className="text-sm text-slate transition-colors hover:text-ink"
                    >
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t border-ink/10 pt-6 text-xs text-slate sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Alojaneo. All rights reserved.</span>
          <span>
            Hero photo by{" "}
            <a
              href="https://unsplash.com/@akaunas"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2 hover:text-ink"
            >
              Sasha Kaunas
            </a>{" "}
            on Unsplash.
          </span>
        </div>
      </Container>
    </footer>
  );
}
