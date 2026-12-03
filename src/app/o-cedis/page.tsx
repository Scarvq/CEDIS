import type { Metadata } from "next";
import { ScreenHeader } from "../../components/screen-header";
import { messages } from "../../i18n";

const { about } = messages;
export const metadata: Metadata = { title: about.title };

export default function AboutPage() {
  return (
    <div className="about-screen">
      <ScreenHeader title={about.title} backTo="/" />
      <p className="about-intro">{about.intro}</p>
      <section className="about-section" aria-labelledby="demo-title">
        <h2 id="demo-title">Demonstrační data</h2>
        <p>
          Spojení, zastávky a jízdní řády jsou fiktivní a neslouží k plánování
          skutečných cest.
        </p>
      </section>
      <section className="about-section" aria-labelledby="version-title">
        <h2 id="version-title">Verze</h2>
        <p>CEDIS 0.1.0 · demonstrační verze</p>
      </section>
      <section className="about-section">
        <h2>Soukromí</h2>
        <p>
          Volba vzhledu a nedávná hledání se ukládají ve vašem prohlížeči.
          Aplikace nepoužívá účet.
        </p>
      </section>
      <section className="about-credit" aria-labelledby="development-credit">
        <h2 id="development-credit">
          Počáteční vývoj a pomoc s architekturou — GPT-5.6 Sol
        </h2>
        <p>
          Počáteční plánování CEDIS, směřování UX, strategie testování a vedení
          vydání
        </p>
        <p>2026</p>
      </section>
    </div>
  );
}
