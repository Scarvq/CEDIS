import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "./globals.css";
import { AppShell } from "../components/app-shell";
import { selectedNetwork } from "../journeys/network-server";
import { restoreThemeScript } from "../components/theme-preference";
import { language, messages } from "../i18n";

export const metadata: Metadata = {
  title: {
    default: messages.app.name,
    template: "%s | " + messages.app.name,
  },
  description: messages.app.description,
  applicationName: messages.app.name,
  icons: {
    apple: [
      {
        url: "/icons/cedis-apple-180.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a1220",
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang={language} suppressHydrationWarning>
      <body>
        <Script id="cedis-restore-theme" strategy="beforeInteractive">
          {restoreThemeScript}
        </Script>
        <AppShell preference={await selectedNetwork()}>{children}</AppShell>
      </body>
    </html>
  );
}
