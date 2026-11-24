import type { Metadata } from "next";
import Image from "next/image";
import { ScreenHeader } from "../../components/screen-header";
import { messages } from "../../i18n";

const { about, app } = messages;
export const metadata: Metadata = { title: about.title };

const colors = [
  { name: about.navy, color: "#001A3F" },
  { name: about.white, color: "#FFFFFF" },
  { name: about.red, color: "#EF0305" },
];

export default function AboutPage() {
  return (
    <div className="about-screen">
      <ScreenHeader title={about.title} backTo="/" />
      <p className="about-intro">{about.intro}</p>
      <section className="brand-identity" aria-labelledby="brand-title">
        <div className="brand-splash">
          <Image
            src="/icons/cedis-stacked.webp"
            width={384}
            height={384}
            alt={app.name}
            unoptimized
          />
        </div>
        <div>
          <h2 id="brand-title">{about.statusTitle}</h2>
          <p>{about.statusDescription}</p>
          <ul className="brand-versions" role="list">
            <li>
              <span className="brand-variant">
                <Image
                  className="brand-variant__mark"
                  src="/icons/cedis-192.png"
                  width={192}
                  height={192}
                  alt=""
                  unoptimized
                />
              </span>
              {about.symbol}
            </li>
            <li>
              <span className="brand-variant">
                <Image
                  src="/icons/cedis-wordmark.webp"
                  width={384}
                  height={114}
                  alt=""
                  unoptimized
                />
              </span>
              {about.wordmark}
            </li>
          </ul>
          <ul className="brand-colors" role="list">
            {colors.map(({ name, color }) => (
              <li key={name}>
                <span style={{ backgroundColor: color }} />
                {name} {color}
              </li>
            ))}
          </ul>
        </div>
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
