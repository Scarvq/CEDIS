"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

import { usePlannerHistory } from "./planner-history";

// Match the order of the persistent navigation, from left to right.
const tabOrder = ["/", "/odjezdy", "/jizdenky", "/mapa", "/osobni"];

export function RouteTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const plannerHistory = usePlannerHistory();
  const pending = useRef<(() => void) | null>(null);
  const active = useRef<ViewTransition | null>(null);

  useLayoutEffect(() => {
    plannerHistory?.recordArrival(location.pathname + location.search);
  }, [pathname, plannerHistory]);

  useEffect(() => {
    pending.current?.();
    pending.current = null;
  }, [pathname]);

  useEffect(() => {
    function navigate(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !document.startViewTransition ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      )
        return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]");
      if (
        !(link instanceof HTMLAnchorElement) ||
        !link.closest("nav.dock") ||
        link.target ||
        link.hasAttribute("download")
      )
        return;
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname)
        return;

      event.preventDefault();
      active.current?.skipTransition();
      pending.current?.();
      const fromIndex = tabOrder.indexOf(location.pathname);
      const toIndex = tabOrder.indexOf(url.pathname);
      document.documentElement.dataset.pageDirection =
        fromIndex !== -1 && toIndex !== -1 && toIndex < fromIndex
          ? "backward"
          : "forward";
      document.documentElement.dataset.pageTransition = "";
      const transition = document.startViewTransition(
        () =>
          new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
              pending.current = null;
              resolve();
            }, 3000);
            pending.current = () => {
              clearTimeout(timer);
              resolve();
            };
            router.push(url.pathname + url.search + url.hash);
          }),
      );
      active.current = transition;
      void transition.finished
        .catch(() => {})
        .finally(() => {
          if (active.current !== transition) return;
          active.current = null;
          delete document.documentElement.dataset.pageTransition;
          delete document.documentElement.dataset.pageDirection;
        });
    }
    document.addEventListener("click", navigate, true);
    return () => document.removeEventListener("click", navigate, true);
  }, [router]);

  return (
    <div key={pathname} className="route-transition">
      {children}
    </div>
  );
}
