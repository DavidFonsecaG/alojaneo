import { SiteNav } from "./components/SiteNav";
import { Hero } from "./components/Hero";
import { Commission } from "./components/Commission";
import { Features } from "./components/Features";
import { HowItWorks } from "./components/HowItWorks";
import { EmbedShowcase } from "./components/EmbedShowcase";
import { Faq } from "./components/Faq";
import { CtaBand } from "./components/CtaBand";
import { SiteFooter } from "./components/SiteFooter";
import { CookieNotice } from "./components/CookieNotice";

export function App() {
  return (
    <div id="top">
      <SiteNav />
      <main>
        <Hero />
        <Commission />
        <Features />
        <HowItWorks />
        <EmbedShowcase />
        <Faq />
        <CtaBand />
      </main>
      <SiteFooter />
      <CookieNotice />
    </div>
  );
}
