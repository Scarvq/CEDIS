// @vitest-environment node

import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import * as search from "../../src/search";
import { searchWithProvider } from "../../src/search/engine";
import { createDemoCalendar } from "../../src/transport/demo/materialize";
import {
  baseQuery,
  direct,
  fixtureDate,
  fixtureProvider,
  service,
} from "./fixtures";

const provider = fixtureProvider([
  direct("direct", "rail", "stop:A", 480, "stop:Z", 500),
]);

describe("search request validation", () => {
  it.each([
    [{ fromStopId: "stop:Z" }, "SAME_STOP"],
    [{ fromStopId: "stop:absent" }, "UNKNOWN_ORIGIN"],
    [{ toStopId: "stop:absent" }, "UNKNOWN_DESTINATION"],
    [{ fromStopId: "stop:" }, "INVALID_STOP_ID"],
    [{ fromStopId: "stop:A\n" }, "INVALID_STOP_ID"],
    [{ serviceDate: "2027-2-08" }, "INVALID_SERVICE_DATE"],
    [{ departureFromMinutes: -1 }, "INVALID_DEPARTURE_TIME"],
    [{ departureFromMinutes: 1440 }, "INVALID_DEPARTURE_TIME"],
    [{ departureFromMinutes: 480.5 }, "INVALID_DEPARTURE_TIME"],
    [{ departureFromMinutes: Number.NaN }, "INVALID_DEPARTURE_TIME"],
    [
      { departureFromMinutes: Number.POSITIVE_INFINITY },
      "INVALID_DEPARTURE_TIME",
    ],
    [{ maxTransfers: -1 }, "INVALID_TRANSFER_LIMIT"],
    [{ maxTransfers: Number.NaN }, "INVALID_TRANSFER_LIMIT"],
    [{ maxTransfers: Number.POSITIVE_INFINITY }, "INVALID_TRANSFER_LIMIT"],
    [{ maxTransfers: 1.5 }, "INVALID_TRANSFER_LIMIT"],
    [{ maxTransfers: Number.MAX_SAFE_INTEGER + 1 }, "INVALID_TRANSFER_LIMIT"],
    [{ maxTransfers: null }, "INVALID_TRANSFER_LIMIT"],
    [{ maxResults: 0 }, "INVALID_RESULT_LIMIT"],
    [{ maxResults: 21 }, "INVALID_RESULT_LIMIT"],
    [{ maxResults: Number.NaN }, "INVALID_RESULT_LIMIT"],
    [{ maxResults: Number.POSITIVE_INFINITY }, "INVALID_RESULT_LIMIT"],
    [{ maxResults: 1.5 }, "INVALID_RESULT_LIMIT"],
    [{ maxResults: null }, "INVALID_RESULT_LIMIT"],
    [{ allowedModes: ["plane"] }, "INVALID_MODE"],
    [{ allowedModes: "rail" }, "INVALID_MODE"],
  ])("rejects %j with %s", async (patch, code) => {
    const query = { ...baseQuery, ...patch } as search.SearchQuery;
    await expect(searchWithProvider(provider, query)).rejects.toMatchObject({
      name: "JourneySearchError",
      code,
    });
  });

  it("validates the request object itself", async () => {
    await expect(
      searchWithProvider(provider, null as unknown as search.SearchQuery),
    ).rejects.toMatchObject({ code: "INVALID_QUERY" });
  });

  it("honors an empty restriction and does not treat it as all modes", async () => {
    const query = { ...baseQuery, allowedModes: [] };
    const getTrips = vi.fn(provider.getTrips);
    expect(await searchWithProvider({ ...provider, getTrips }, query)).toEqual(
      [],
    );
    expect(getTrips).toHaveBeenCalledWith(fixtureDate);
    expect(
      await searchWithProvider(provider, {
        ...baseQuery,
        allowedModes: ["bus"],
      }),
    ).toEqual([]);
    expect(await searchWithProvider(provider, baseQuery)).toHaveLength(1);
  });

  it("uses the real provider calendar for invalid dates, out-of-range dates and non-service days", async () => {
    const engine = new search.JourneySearchEngine({
      calendar: createDemoCalendar({
        startDate: "2027-02-08",
        endDate: "2027-02-09",
        weekdays: [1],
      }),
    });
    const query: search.SearchQuery = {
      fromStopId: "stop:NBN",
      toStopId: "stop:STU",
      serviceDate: fixtureDate,
      departureFromMinutes: 480,
    };
    await expect(
      engine.search({ ...query, serviceDate: "2027-02-30" }),
    ).rejects.toMatchObject({ code: "INVALID_SERVICE_DATE" });
    await expect(
      engine.search({ ...query, serviceDate: "2027-02-10" }),
    ).rejects.toMatchObject({ code: "INVALID_SERVICE_DATE" });
    await expect(
      engine.search({ ...query, serviceDate: "2027-02-10", allowedModes: [] }),
    ).rejects.toMatchObject({ code: "INVALID_SERVICE_DATE" });
    expect(
      await engine.search({ ...query, serviceDate: "2027-02-09" }),
    ).toEqual([]);
  });

  it("snapshots search inputs before the provider's asynchronous reads", async () => {
    const query = { ...baseQuery };
    const result = searchWithProvider(provider, query);
    query.fromStopId = "stop:absent";
    query.serviceDate = "2027-02-09";
    expect(await result).toMatchObject([
      { fromStopId: "stop:A", serviceDate: fixtureDate },
    ]);
  });
});

describe("provider and module boundaries", () => {
  it.each(["pid", "idsok"])(
    "uses the registry to block %s from the public engine",
    (providerId) => {
      expect(() => new search.JourneySearchEngine({ providerId })).toThrow(
        expect.objectContaining({ code: "PROVIDER_DISABLED" }),
      );
    },
  );

  it("rejects unknown providers and keeps fixture injection off the public API", () => {
    expect(
      () => new search.JourneySearchEngine({ providerId: "unknown" }),
    ).toThrow(expect.objectContaining({ code: "UNKNOWN_PROVIDER" }));
    expect(search).not.toHaveProperty("searchWithProvider");
  });

  it("rejects disabled and nonfictional injected providers before any read", async () => {
    const getStops = vi.fn(provider.getStops);
    await expect(
      searchWithProvider(
        { ...provider, isEnabled: () => false, getStops },
        baseQuery,
      ),
    ).rejects.toMatchObject({ code: "PROVIDER_DISABLED" });
    await expect(
      searchWithProvider(
        { ...provider, isFictional: () => false, getStops },
        baseQuery,
      ),
    ).rejects.toMatchObject({ code: "REAL_PROVIDER_REJECTED" });
    await expect(
      searchWithProvider(
        {
          ...provider,
          getStops,
          getSourceInfo: () => ({ ...provider.getSourceInfo(), kind: "real" }),
        },
        baseQuery,
      ),
    ).rejects.toMatchObject({ code: "REAL_PROVIDER_REJECTED" });
    expect(getStops).not.toHaveBeenCalled();
  });

  it("masks an unexpected provider failure with a typed search error", async () => {
    const cause = new Error("internal provider diagnostic");
    await expect(
      searchWithProvider(
        {
          ...provider,
          getTrips: async () => {
            throw cause;
          },
        },
        baseQuery,
      ),
    ).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
      message: "The transport provider could not serve the request.",
      cause,
    });
  });

  it("rejects inconsistent schedules and mismatched source provenance", async () => {
    const corrupt = fixtureProvider([
      service("backwards", "rail", [
        ["stop:A", null, 480],
        ["stop:B", 475, 486],
        ["stop:Z", 500, null],
      ]),
    ]);
    await expect(searchWithProvider(corrupt, baseQuery)).rejects.toMatchObject({
      code: "INVALID_PROVIDER_DATA",
    });
    await expect(
      searchWithProvider(
        {
          ...provider,
          getSourceInfo: () => ({
            ...provider.getSourceInfo(),
            sourceId: "source:other",
          }),
        },
        baseQuery,
      ),
    ).rejects.toMatchObject({ code: "INVALID_PROVIDER_DATA" });
  });

  it("keeps search modules independent of demo data, React, UI, API routes and integrations", () => {
    const root = new URL("../../src/search/", import.meta.url);
    const allowed = {
      "types.ts": ["../providers/types", "../transport/model"],
      "errors.ts": [],
      "dominance.ts": ["./types"],
      "transfer-rules.ts": ["../transport/model", "./errors"],
      "timetable.ts": [
        "../providers/errors",
        "../providers/types",
        "../transport/model",
        "./dominance",
        "./errors",
        "./transfer-rules",
        "./types",
      ],
      "engine.ts": [
        "../providers/types",
        "../transport/model",
        "./dominance",
        "./errors",
        "./timetable",
        "./types",
      ],
      "index.ts": [
        "../providers/registry",
        "../providers/types",
        "../transport/model",
        "./engine",
        "./errors",
        "./types",
      ],
    };
    const files = readdirSync(root, { encoding: "utf8", recursive: true })
      .filter((path) => /\.[cm]?tsx?$/.test(path))
      .map((path) => path.replaceAll("\\", "/"));
    expect(files.sort()).toEqual(Object.keys(allowed).sort());

    for (const [path, imports] of Object.entries(allowed)) {
      const code = readFileSync(new URL(path, root), "utf8");
      const dependencies = ts.preProcessFile(code, true, true);
      const actual = new Set(
        dependencies.importedFiles.map(({ fileName }) => fileName),
      );
      expect([...actual].sort(), path).toEqual([...imports].sort());
      expect(dependencies.referencedFiles, path).toEqual([]);
    }
  });
});
