export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width="48"
      height="28"
      viewBox="0 0 48 28"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 20V10a5 5 0 0 1 5-5h22c7 0 11 5 15 15H3Z" />
      <path d="M9 11h5m4 0h5m9-1 5 5M9 24h8m13 0h8" />
    </svg>
  );
}
