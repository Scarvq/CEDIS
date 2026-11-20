"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { messages } from "../i18n";

const links = [
  { href: "/", label: messages.navigation.planner },
  { href: "/o-cedis", label: messages.navigation.about },
];

export function SiteNavigation() {
  const pathname = usePathname();

  return (
    <nav aria-label={messages.navigation.label} className="site-nav">
      {links.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={pathname === href ? "page" : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
