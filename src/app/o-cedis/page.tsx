import type { Metadata } from "next";
import { LogoMark } from "../../components/logo-mark";
import { ScreenHeader } from "../../components/screen-header";
import { messages } from "../../i18n";

const { about, app } = messages;
export const metadata: Metadata = { title: about.title };

const versions = [about.dark, about.inverse, about.light];
const colors = [
  { name: about.cyan, color: "#5CE1F2" },
  { name: about.navy, color: "#0A1220" },
  { name: about.ice, color: "#EAF1FA" },
];

export default function AboutPage() {
  return (
    <div className="about-screen">
      <ScreenHeader title={about.title} backTo="/" />
      <p className="about-intro">{about.intro}</p>
      <section className="brand-identity" aria-labelledby="brand-title">
        <div className="brand-splash">
          <LogoMark />
          <strong>{app.name}</strong>
        </div>
        <div>
          <h2 id="brand-title">{about.statusTitle}</h2>
          <p>{about.statusDescription}</p>
          <ul className="brand-versions" role="list">
            {versions.map((label, index) => (
              <li key={label}>
                <span className={"brand-variant brand-variant--" + index}>
                  <LogoMark />
                </span>
                {label}
              </li>
            ))}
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
    </div>
  );
}
