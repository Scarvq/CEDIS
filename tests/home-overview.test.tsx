import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomeOverview } from "../src/components/home-overview";
import type {
  JourneySearchRequest,
  StopCatalog,
} from "../src/journeys/contract";
import {
  addRecentSearch,
  parseRecentSearches,
  readRecentSearches,
  writeRecentSearches,
} from "../src/journeys/recent";

const query = {
  fromStopId: "stop:HRA",
  toStopId: "stop:VEL",
  serviceDate: "2026-11-21",
  departureFromMinutes: 480,
  maxTransfers: 0,
  maxResults: 5,
  allowedModes: ["rail"],
} as const satisfies JourneySearchRequest;
const catalog: StopCatalog = {
  ok: true,
  fictional: true,
  stops: [
    { id: "stop:HRA", name: "Hrádek" },
    { id: "stop:VEL", name: "Velín" },
  ],
  calendar: { startDate: "2026-11-20", endDate: "2026-11-30" },
};
const usedAt = Date.UTC(2026, 10, 21, 7);

describe("home demo region and device history", () => {
  it("links to the region and omits sample journeys", () => {
    render(<HomeOverview catalog={catalog} recent={[]} onReuse={vi.fn()} />);
    expect(
      screen.getByRole("heading", { name: "Demonstrační region CEDIS" }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Otevřít mapu regionu" }),
    ).toHaveAttribute("href", "/mapa");
    expect(
      screen.getByRole("heading", { name: "Nedávná hledání" }),
    ).toBeVisible();
    expect(
      screen.getByText("Zatím nemáte žádná nedávná hledání."),
    ).toBeVisible();
    expect(screen.queryByText("Domů")).toBeNull();
  });

  it("shows only currently usable stop pairs and restores the selected search", () => {
    const onReuse = vi.fn();
    render(
      <HomeOverview
        catalog={catalog}
        recent={[
          { query, usedAt },
          { query: { ...query, toStopId: "stop:JAV" }, usedAt },
          { query: { ...query, serviceDate: "2026-12-01" }, usedAt },
        ]}
        onReuse={onReuse}
      />,
    );
    const reviews = screen.getAllByRole("button");
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toHaveTextContent("Hrádek → Velín");
    expect(reviews[0]).toHaveTextContent("Vlak");
    fireEvent.click(reviews[0]);
    expect(onReuse).toHaveBeenCalledWith(query);
  });

  it("bounds and deduplicates device history by the directional stop pair", () => {
    localStorage.clear();
    const next = addRecentSearch(
      ["JAV", "SID", "NEM", "UDM"].map((code) => ({
        query: { ...query, toStopId: `stop:${code}` },
        usedAt,
      })),
      query,
      usedAt + 1,
    );
    expect(next).toHaveLength(4);
    const changedQuery = { ...query, departureFromMinutes: 600 };
    const updated = addRecentSearch(next, changedQuery, usedAt + 2);
    expect(updated).toHaveLength(4);
    expect(updated[0]).toEqual({ query: changedQuery, usedAt: usedAt + 2 });
    writeRecentSearches(updated);
    expect(readRecentSearches()).toEqual(updated);
    localStorage.clear();
  });

  it("ignores malformed, out-of-hours, or unsupported stored records", () => {
    expect(parseRecentSearches("{")).toEqual([]);
    expect(
      parseRecentSearches(
        JSON.stringify([
          { query, usedAt },
          { query: { ...query, departureFromMinutes: 1440 }, usedAt },
          { query: { ...query, allowedModes: ["air"] }, usedAt },
          { query, usedAt: "yesterday" },
        ]),
      ),
    ).toEqual([{ query, usedAt }]);
  });
});
