import type { ReactNode } from "react";
import { LogoMark } from "./logo-mark";

const paths = {
  ferry: <path d="M3 15h18l-3 4H6l-3-4Zm4 0V9h10v6M10 9V5h4v4M3 22h18" />,
  funicular: <path d="m3 20 18-7M6 17V8l12-4v9M6 12l12-4m-6 2v5" />,
  metro: (
    <>
      <path d="M1.5 16V9a3 3 0 0 1 3-3H18a4.5 4.5 0 0 1 4.5 4.5V16H1.5Z" />
      <path d="M4.5 10h3M9 6v10m4-10v10m2-6h3m1 0h1M3 19h18" />
    </>
  ),
  bus: (
    <>
      <path d="M1.5 16V8a2 2 0 0 1 2-2H18l4.5 4v6h-21Z" />
      <path d="M1.5 11h21M7 6v5m5-5v5m5-5v5" />
      <circle cx="6" cy="18" r="1.5" />
      <circle cx="18" cy="18" r="1.5" />
    </>
  ),
  tram: (
    <>
      <rect x="3" y="8" width="18" height="9" rx="2" />
      <path d="M3 12h18M8 8v4m4-4v4m4-4v4M8 5l4 3 4-3M3 20h18" />
    </>
  ),
  trolley: (
    <>
      <rect x="3" y="8" width="18" height="10" rx="2" />
      <path d="M3 13h18M8 18v2m8-2v2M12 8l-4-4m8 4-4-4" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4m8-4v4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7m2-5v5l3 2" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  swap: <path d="M8 19V5m-3 3 3-3 3 3m5-3v14m-3-3 3 3 3-3" />,
  left: <path d="m14.5 6-6 6 6 6" />,
  right: <path d="m9 6 6 6-6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  sliders: (
    <>
      <path d="M4 7h7m4 0h5M4 17h3m4 0h9" />
      <circle cx="13" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  theme: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none" />
    </>
  ),
  map: <path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16m6-14v16" />,
  fit: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5M12 10v4m-2-2h4" />,
  warning: (
    <>
      <path d="M10.4 4.5a1.85 1.85 0 0 1 3.2 0l7.3 12.7a1.85 1.85 0 0 1-1.6 2.8H4.7a1.85 1.85 0 0 1-1.6-2.8z" />
      <path d="M12 9v3.5M12 16h.01" />
    </>
  ),
  departures: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M7 10h5m4 0h1M7 14h3m4 0h3" />
    </>
  ),
  ticket: (
    <path d="M3 6h18v4a2 2 0 1 0 0 4v4H3v-4a2 2 0 1 0 0-4V6Zm10 0v3m0 2v2m0 2v3" />
  ),
  bookmark: <path d="M6 3h12v18l-6-4-6 4V3Z" />,
  person: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6" />,
  card: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 10h18M7 15h4" />
    </>
  ),
  pin: (
    <>
      <path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z" />
      <circle cx="12" cy="10" r="2" />
    </>
  ),
  bell: (
    <>
      <path d="M4 17h16l-2-3v-3a6 6 0 0 0-12 0v3l-2 3Zm6 3a3 3 0 0 0 4 0" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths | "train";

export function Icon({
  name,
  className,
}: {
  name: IconName;
  className?: string;
}) {
  if (name === "train") return <LogoMark className={className} />;

  return (
    <svg
      aria-hidden="true"
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
