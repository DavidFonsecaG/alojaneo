import { Button, Container, Logo } from "./ui";
import { APP_URL } from "../lib/cn";

const LINKS = [
  { label: "Features", href: "#features" },
  { label: "How it works", href: "#how" },
  { label: "Pricing", href: "#pricing" },
  { label: "FAQ", href: "#faq" },
];

export function SiteNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-ink/5 bg-paper/85 backdrop-blur">
      <Container className="flex h-16 items-center justify-between">
        <a href="#top" aria-label="Alojaneo home" className="shrink-0">
          <Logo />
        </a>

        <nav className="hidden items-center gap-8 md:flex">
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="text-sm font-medium text-slate transition-colors hover:text-ink"
            >
              {l.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Button href={APP_URL} variant="ghost" external className="hidden sm:inline-flex">
            Staff login
          </Button>
          <Button href={APP_URL} external>
            Start free
          </Button>
        </div>
      </Container>
    </header>
  );
}
