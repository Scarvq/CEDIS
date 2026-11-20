import type { MetadataRoute } from "next";
import { locale, messages } from "../i18n";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: messages.app.fullName,
    short_name: messages.app.name,
    description: messages.app.description,
    lang: locale,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f7f9",
    theme_color: "#f6f7f9",
    icons: [
      {
        src: "/icons/cedis-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/cedis-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
