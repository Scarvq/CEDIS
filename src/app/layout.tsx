import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "./globals.css";
import { AppShell } from "../components/app-shell";
import { language, messages } from "../i18n";

export const metadata: Metadata = {
  title: {
    default: messages.app.name,
    template: "%s | " + messages.app.name,
  },
  description: messages.app.description,
  applicationName: messages.app.name,
  icons: {
    icon: [
      { url: "/icons/cedis-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [
      { url: "/icons/cedis-192.png", sizes: "192x192", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#f6f7f9",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={language}>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
