"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export function ResultsBackLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      className="live-link connection-page__back"
      href={href}
      prefetch={false}
      onNavigate={(event) => {
        if (history.state?.cedisBackToResults !== href) return;
        event.preventDefault();
        history.back();
      }}
    >
      {children}
    </Link>
  );
}
