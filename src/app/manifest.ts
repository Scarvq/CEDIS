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
    background_color: "#0a1220",
    theme_color: "#0a1220",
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
      {
        src: "/icons/cedis-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
