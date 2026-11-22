import { describe, expect, it } from "vitest";
import manifest from "../src/app/manifest";
import { formatLocalTime } from "../src/i18n/format-time";

describe("Czech time format", () => {
  it.each([
    ["2026-01-20T23:05:00Z", "00:05"],
    ["2026-07-20T13:05:00Z", "15:05"],
  ])(
    "formats %s using the Prague time zone and a 24-hour clock",
    (instant, expected) => {
      expect(formatLocalTime(new Date(instant))).toBe(expected);
    },
  );
});

describe("web app manifest", () => {
  it("declares Czech and the standard and maskable install icons", () => {
    expect(manifest()).toMatchObject({
      lang: "cs-CZ",
      start_url: "/",
      display: "standalone",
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
    });
  });
});
