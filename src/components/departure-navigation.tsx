"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { Icon } from "./icon";

const pendingTrip = "cedis:departure-navigation";

// A board opened at "now" must not advance while the passenger reads a trip.
// Store only a row reference and scroll offsets in this particular history entry.
export function BoardList({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    function restore() {
      const saved = history.state?.cedisDeparture;
      if (saved?.href !== href) return;
      const link = document.getElementById(saved.row);
      if (!link) return;
      link.focus({ preventScroll: true });
      const main = link.closest("main");
      if (main) main.scrollTop = saved.main;
      window.scrollTo({ top: saved.page, behavior: "instant" });
    }
    restore();
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [href]);
  return (
    <ul
      className="departure-board"
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const link =
          event.target instanceof Element ? event.target.closest("a") : null;
        if (!link) return;
        history.replaceState(
          {
            ...history.state,
            cedisDeparture: {
              href,
              row: link.id,
              main: link.closest("main")?.scrollTop ?? 0,
              page: window.scrollY,
            },
          },
          "",
          href,
        );
        // A same-tab handoff also works when the browser strips the referrer.
        try {
          sessionStorage.setItem(pendingTrip, link.href);
        } catch {
          // The pinned board link still works with storage disabled.
        }
      }}
    >
      {children}
    </ul>
  );
}

export function BoardBack({ href }: { href: string }) {
  useLayoutEffect(() => {
    try {
      const pending = sessionStorage.getItem(pendingTrip);
      sessionStorage.removeItem(pendingTrip);
      if (pending === location.href && history.length > 1)
        history.replaceState({ ...history.state, cedisTripParent: href }, "");
    } catch {
      // Direct entries use the link below.
    }
  }, [href]);
  return (
    <a
      className="live-link connection-page__back"
      href={href}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        if (
          (history.state?.cedisTripParent === href ||
            document.referrer === new URL(href, location.origin).href) &&
          history.length > 1
        ) {
          event.preventDefault();
          history.back();
        }
      }}
    >
      <Icon name="left" />
      Zpět na odjezdy
    </a>
  );
}
