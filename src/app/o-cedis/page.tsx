import type { Metadata } from "next";
import { messages } from "../../i18n";

const { about } = messages;

export const metadata: Metadata = { title: about.title };

export default function AboutPage() {
  return (
    <article className="info-page">
      <h1>{about.title}</h1>
      <p className="page-lead">{about.intro}</p>
      <section className="preview-panel" aria-labelledby="project-status">
        <h2 id="project-status">{about.statusTitle}</h2>
        <p className="preview-description">{about.statusDescription}</p>
      </section>
    </article>
  );
}
