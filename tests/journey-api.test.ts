// @vitest-environment node

import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { messages } from "../src/i18n";
import type { JourneySearchRequest } from "../src/journeys/contract";
import { handleJourneySearch } from "../src/journeys/http";
import { ProviderRegistry } from "../src/providers/registry";
import { JourneySearchEngine, JourneySearchError } from "../src/search";
import { createDemoCalendar } from "../src/transport/demo/materialize";

const query = {
  fromStopId: "stop:HRA",
  toStopId: "stop:SID",
  serviceDate: "2026-11-20",
  departureFromMinutes: 480,
  maxTransfers: 2,
  maxResults: 5,
  allowedModes: ["rail", "tram"],
} as const satisfies JourneySearchRequest;

const calendar = createDemoCalendar({
  startDate: "2026-11-19",
  endDate: "2026-11-21",
});
const source = new ProviderRegistry(calendar).getProvider().getSourceInfo();
const engine = new JourneySearchEngine({ calendar });
const canonical = {
  source: () => source,
  search: (input: JourneySearchRequest) => engine.search(input),
};

function request(raw: string, headers?: HeadersInit) {
  return new Request("http://localhost/api/journeys/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: raw,
  });
}

function post(body: unknown, dependencies = canonical) {
  return handleJourneySearch(request(JSON.stringify(body)), dependencies);
}

describe("journey search HTTP contract", () => {
  it("returns serializable canonical journeys and fictional source metadata", async () => {
    const response = await post(query);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({
      ok: true,
      fictional: true,
      source,
      connections: await engine.search(query),
    });
    expect(body.connections[0]).toMatchObject({
      fictional: true,
      provenance: { kind: "fictional", sourceId: "source:cedis-demo" },
      transfers: [
        expect.objectContaining({
          stopId: "stop:NBN",
          minimumMinutes: expect.any(Number),
        }),
      ],
    });
  });

  it("returns 200 and an empty array within the supported search window", async () => {
    const response = await post({ ...query, departureFromMinutes: 1320 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      fictional: true,
      source,
      connections: [],
    });
  });

  it.each([
    ["{", "INVALID_JSON"],
    ["null", "INVALID_REQUEST"],
    ["[]", "INVALID_REQUEST"],
    ["{}", "INVALID_STOP_ID"],
    ['{"fromStopId":"stop:HRA"}', "INVALID_STOP_ID"],
    ['{"__proto__":{}}', "INVALID_REQUEST"],
    ['{"text":"' + "x".repeat(4096) + '"}', "BODY_TOO_LARGE"],
  ])("rejects invalid raw payloads with a safe code", async (raw, code) => {
    const handle = vi.fn(canonical.search);
    const response = await handleJourneySearch(request(raw), {
      ...canonical,
      search: handle,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      ok: false,
      error: { code, message: expect.any(String) },
    });
    expect(handle).not.toHaveBeenCalled();
  });

  it("rejects oversized content length before calculation", async () => {
    const response = await handleJourneySearch(
      request("{}", { "Content-Length": "4097" }),
      canonical,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "BODY_TOO_LARGE" },
    });
  });

  it.each([
    [{ providerId: "pid" }, "INVALID_REQUEST"],
    [{ serviceDate: undefined }, "INVALID_DATE"],
    [{ serviceDate: "2026-02-30" }, "INVALID_DATE"],
    [{ serviceDate: "2026-11-1" }, "INVALID_DATE"],
    [{ fromStopId: "route:HRA" }, "INVALID_STOP_ID"],
    [{ toStopId: "stop: " }, "INVALID_STOP_ID"],
    [{ toStopId: "stop:HRA" }, "SAME_STOP"],
    [{ departureFromMinutes: "480" }, "INVALID_DEPARTURE_TIME"],
    [{ departureFromMinutes: 299 }, "INVALID_DEPARTURE_TIME"],
    [{ departureFromMinutes: 1321 }, "INVALID_DEPARTURE_TIME"],
    [{ departureFromMinutes: 480.5 }, "INVALID_DEPARTURE_TIME"],
    [{ maxTransfers: -1 }, "INVALID_TRANSFER_LIMIT"],
    [{ maxTransfers: 15 }, "INVALID_TRANSFER_LIMIT"],
    [{ maxResults: 0 }, "INVALID_RESULT_LIMIT"],
    [{ maxResults: 21 }, "INVALID_RESULT_LIMIT"],
    [{ allowedModes: "rail" }, "INVALID_MODE"],
    [{ allowedModes: ["ferry"] }, "INVALID_MODE"],
    [{ allowedModes: [] }, "INVALID_MODE"],
    [{ allowedModes: ["rail", "rail"] }, "INVALID_MODE"],
  ])(
    "validates each query field before calling the engine",
    async (update, code) => {
      const handle = vi.fn(canonical.search);
      const response = await post(
        { ...query, ...update },
        { ...canonical, search: handle },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code } });
      expect(handle).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{ fromStopId: "stop:MISSING" }, 400, "UNKNOWN_ORIGIN", "fromStopId"],
    [{ toStopId: "stop:MISSING" }, 400, "UNKNOWN_DESTINATION", "toStopId"],
    [{ serviceDate: "2025-05-04" }, 422, "INVALID_SERVICE_DATE", "serviceDate"],
  ])(
    "maps authoritative engine validation to an actionable field error",
    async (update, status, code, field) => {
      const response = await post({ ...query, ...update });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code, field },
      });
    },
  );

  it("does not call the engine for a non-fictional provider", async () => {
    const search = vi.fn(canonical.search);
    const response = await post(query, {
      source: () => ({ ...source, kind: "real" }),
      search,
    });
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("PROVIDER_UNAVAILABLE");
    expect(search).not.toHaveBeenCalled();
  });

  it("refuses mismatched journey provenance", async () => {
    const connections = await engine.search(query);
    const response = await post(query, {
      ...canonical,
      search: async () =>
        connections.map((connection) => ({
          ...connection,
          source: { ...source, providerId: "other" },
        })),
    });
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("PROVIDER_UNAVAILABLE");
  });

  it.each([
    [new Error("private server detail"), 500, "INTERNAL_ERROR"],
    [
      new JourneySearchError("SEARCH_LIMIT_EXCEEDED"),
      503,
      "SEARCH_LIMIT_EXCEEDED",
    ],
    [new JourneySearchError("PROVIDER_DISABLED"), 503, "PROVIDER_UNAVAILABLE"],
  ] as const)(
    "serializes safe localized calculation and provider failures",
    async (error, status, code) => {
      const response = await post(query, {
        ...canonical,
        search: async () => {
          throw error;
        },
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({
        ok: false,
        error: { code, message: messages.operational.errors[code] },
      });
    },
  );
});

it("keeps the planner's engine and model dependencies type-only and the API composition server-only", () => {
  const modules = [
    "../src/components/journey-planner.tsx",
    "../src/components/operational-journey.tsx",
    "../src/components/stop-combobox.tsx",
    "../src/journeys/contract.ts",
    "../src/journeys/time.ts",
  ];
  for (const path of modules) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest);
    for (const statement of file.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteral(statement.moduleSpecifier)
      )
        continue;
      if (
        /\/(?:search|providers|transport)(?:\/|$)|\.\/(?:server|http)$/.test(
          statement.moduleSpecifier.text,
        )
      )
        expect(statement.importClause?.isTypeOnly, path).toBe(true);
    }
  }
  const server = readFileSync(
    new URL("../src/journeys/server.ts", import.meta.url),
    "utf8",
  );
  expect(server).toMatch(/^import "server-only";/);
});

it("rejects unexpected search query strings before reading provider data", async () => {
  const sourceInfo = vi.fn(canonical.source);
  const response = await handleJourneySearch(
    new Request("http://localhost/api/journeys/search?providerId=idsok", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(query),
    }),
    { ...canonical, source: sourceInfo },
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    ok: false,
    error: { code: "INVALID_REQUEST" },
  });
  expect(sourceInfo).not.toHaveBeenCalled();
});

it.each([
  ['"departureFromMinutes": 1e309', "INVALID_DEPARTURE_TIME"],
  ['"maxTransfers": 9007199254740993', "INVALID_TRANSFER_LIMIT"],
  ['"maxResults": 1e307', "INVALID_RESULT_LIMIT"],
  ['"departureFromMinutes": NaN', "INVALID_JSON"],
])(
  "rejects unsafe numeric JSON without calculating a journey",
  async (fragment, code) => {
    const search = vi.fn(canonical.search);
    const response = await handleJourneySearch(
      request(JSON.stringify(query).slice(0, -1) + "," + fragment + "}"),
      { ...canonical, search },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, error: { code } });
    expect(search).not.toHaveBeenCalled();
  },
);

it("returns a typed error for an unexpected media type", async () => {
  const response = await handleJourneySearch(
    request(JSON.stringify(query), { "Content-Type": "text/plain" }),
    canonical,
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    ok: false,
    error: { code: "INVALID_JSON" },
  });
});
