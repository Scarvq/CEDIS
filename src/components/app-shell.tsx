import Link from "next/link";
import type { ReactNode } from "react";
import { messages } from "../i18n";
import { DemoWarning } from "./demo-warning";
import { LogoMark } from "./logo-mark";
import { SiteNavigation } from "./site-navigation";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a className="skip-link" href="#hlavni-obsah">
        {messages.navigation.skipLink}
      </a>
      <header className="site-header">
        <div className="content-width site-header__content">
          <Link className="brand" href="/">
            <LogoMark />
            <span>{messages.app.name}</span>
          </Link>
          <SiteNavigation />
        </div>
        <DemoWarning />
      </header>
      <main
        className="content-width page-content flex-1"
        id="hlavni-obsah"
        tabIndex={-1}
      >
        {children}
      </main>
      <footer className="site-footer">
        <div className="content-width">{messages.app.fullName}</div>
      </footer>
    </div>
  );
}
