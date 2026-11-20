import type { Metadata } from "next";
import { PlannerPreview } from "../components/planner-preview";
import { messages } from "../i18n";

const { planner } = messages;

export const metadata: Metadata = { title: planner.title };

export default function PlannerPage() {
  return (
    <>
      <div className="planner-intro">
        <div>
          <h1>{planner.title}</h1>
          <p className="page-lead">{planner.intro}</p>
        </div>
        <svg
          aria-hidden="true"
          className="route-mark"
          viewBox="0 0 270 110"
          fill="none"
        >
          <path
            d="M8 78h88a18 18 0 0 0 18-18V50a18 18 0 0 1 18-18h130"
            className="route-mark__branch"
          />
          <path
            d="M42 78h70a18 18 0 0 0 18-18v-2a18 18 0 0 1 18-18h75"
            className="route-mark__line"
          />
          <circle cx="42" cy="78" r="7" className="route-mark__stop" />
          <circle cx="130" cy="58" r="5" className="route-mark__stop" />
          <circle cx="223" cy="40" r="7" className="route-mark__stop" />
        </svg>
      </div>

      <PlannerPreview />

      <section className="results-space" aria-labelledby="results-title">
        <h2 id="results-title">{planner.resultsTitle}</h2>
        <div className="results-empty">
          <p>{planner.resultsDescription}</p>
        </div>
      </section>
    </>
  );
}
