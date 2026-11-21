"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { messages } from "../i18n";
import { Icon, type IconName } from "./icon";
import { LogoMark } from "./logo-mark";
import { ThemeToggle } from "./theme-toggle";

const { navigation } = messages;
const tabs = [
  { href: "/", label: navigation.planner, icon: "search" },
  { label: navigation.departures, icon: "departures" },
  { label: navigation.tickets, icon: "ticket" },
  { href: "/ulozene", label: navigation.saved, icon: "bookmark" },
  { href: "/osobni", label: navigation.personal, icon: "person" },
] satisfies readonly { href?: string; label: string; icon: IconName }[];

export function SiteNavigation() {
  const pathname = usePathname();
  if (
    pathname !== "/" &&
    pathname !== "/ulozene" &&
    pathname !== "/osobni" &&
    pathname !== "/mapa"
  )
    return null;

  return (
    <div className="site-toolbar">
      <Link
        className="toolbar-brand wordmark"
        href="/o-cedis"
        title={navigation.about}
      >
        <LogoMark />
        {messages.app.name}
      </Link>
      <nav aria-label={navigation.label} className="dock">
        {tabs.map(({ href, icon, label }) => {
          const content = (
            <>
              <Icon name={icon} />
              <span>{label}</span>
            </>
          );
          return href ? (
            <Link
              key={label}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
            >
              {content}
            </Link>
          ) : (
            <button
              key={label}
              type="button"
              disabled
              title={navigation.unavailable}
            >
              {content}
            </button>
          );
        })}
      </nav>
      <div className="toolbar-actions">
        <Link
          className="toolbar-map"
          href="/mapa"
          aria-current={pathname === "/mapa" ? "page" : undefined}
        >
          <Icon name="map" />
          <span>{messages.maps.title}</span>
        </Link>
        <ThemeToggle />
      </div>
    </div>
  );
}
