"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { messages } from "../i18n";
import { CedisWordmark } from "./cedis-wordmark";
import { Icon, type IconName } from "./icon";
import { ThemeToggle } from "./theme-toggle";

const { navigation } = messages;
const tabs = [
  { href: "/", label: navigation.planner, icon: "search" },
  { href: "/odjezdy", label: navigation.departures, icon: "departures" },
  { href: "/jizdenky", label: navigation.tickets, icon: "ticket" },
  {
    href: "/mapa",
    label: messages.maps.title,
    compactLabel: navigation.mapShort,
    icon: "map",
  },
  { href: "/osobni", label: "Nastavení", icon: "person" },
] satisfies readonly {
  href: string;
  label: string;
  compactLabel?: string;
  icon: IconName;
}[];

export function SiteNavigation() {
  const pathname = usePathname();
  const tripDetail = pathname === "/odjezdy/detail";
  const connectionPage =
    pathname === "/spojeni/detail" || pathname === "/spojeni/detail/mapa";
  if (
    !connectionPage &&
    !tripDetail &&
    pathname !== "/" &&
    pathname !== "/ulozene" &&
    pathname !== "/osobni" &&
    pathname !== "/mapa" &&
    pathname !== "/odjezdy" &&
    pathname !== "/jizdenky" &&
    pathname !== "/o-cedis"
  )
    return null;

  return (
    <div className="site-toolbar">
      <Link
        className="toolbar-brand wordmark"
        href="/o-cedis"
        title={navigation.about}
      >
        <CedisWordmark />
      </Link>
      <nav aria-label={navigation.label} className="dock">
        {tabs.map(({ href, icon, label, compactLabel }) => {
          const content = (
            <>
              <Icon name={icon} />
              {compactLabel ? (
                <>
                  <span className="dock__label--wide">{label}</span>
                  <span className="dock__label--compact">{compactLabel}</span>
                </>
              ) : (
                <span>{label}</span>
              )}
            </>
          );
          return href ? (
            <Link
              key={label}
              href={href}
              aria-label={compactLabel ? label : undefined}
              aria-current={
                pathname === href
                  ? "page"
                  : (connectionPage && href === "/") ||
                      (tripDetail && href === "/odjezdy")
                    ? "location"
                    : undefined
              }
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
        <ThemeToggle />
      </div>
    </div>
  );
}
