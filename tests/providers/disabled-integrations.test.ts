// @vitest-environment node

import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IdsokProvider,
  otpIntegrationBoundary,
  PidProvider,
  ProviderRegistry,
  TransportProviderError,
} from "../../src/providers";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("reserved integrations", () => {
  it.each([
    ["pid", PidProvider],
    ["idsok", IdsokProvider],
  ] as const)(
    "exposes only metadata and blocks every %s data query",
    async (id, Adapter) => {
      vi.stubEnv("CEDIS_PROVIDER", id);
      vi.stubEnv("PID_ENABLED", "true");
      vi.stubEnv("IDSOK_ENABLED", "true");
      const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValue(new Error("No network allowed"));
      const provider = new Adapter();

      expect(provider.isEnabled()).toBe(false);
      expect(provider.isFictional()).toBe(false);
      expect(provider.getSourceInfo()).toEqual({
        providerId: id,
        regionName:
          id === "pid"
            ? "Prague Integrated Transport"
            : "Olomouc Regional Integrated Transport",
        kind: "real",
        documentation: "docs/provider-architecture.md#disabled-integrations",
      });
      Reflect.set(provider.getSourceInfo(), "kind", "fictional");
      expect(provider.getSourceInfo().kind).toBe("real");

      const date = "2027-02-08";
      const queries = [
        provider.getRegionInfo(),
        provider.getStops(),
        provider.getStopById("stop:HRA"),
        provider.getRoutes(),
        provider.getRouteById("route:R-101"),
        provider.getTrips(date),
        provider.getTripsByRouteId("route:R-101", date),
        provider.getDeparturesFromStop("stop:HRA", date, 0, 10),
        provider.getTransferRules(),
      ];

      await Promise.all(
        queries.map(async (query) => {
          await expect(query).rejects.toBeInstanceOf(TransportProviderError);
          await expect(query).rejects.toMatchObject({
            code: "PROVIDER_DISABLED",
          });
        }),
      );
      const registry = new ProviderRegistry();
      expect(() => registry.getProvider(id)).toThrow(
        expect.objectContaining({ code: "PROVIDER_DISABLED" }),
      );
      expect(registry.getProvider().getSourceInfo().providerId).toBe(
        "cedis-demo",
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("keeps OTP unavailable and rejects connection attempts without network access", async () => {
    vi.stubEnv("OTP_ENABLED", "true");
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("No network allowed"));
    expect(otpIntegrationBoundary.isAvailable()).toBe(false);
    const connection = otpIntegrationBoundary.connect();
    await expect(connection).rejects.toBeInstanceOf(TransportProviderError);
    await expect(connection).rejects.toMatchObject({
      code: "INTEGRATION_BLOCKED",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("provider import boundaries", () => {
  it("restricts provider modules to local types, boundaries and the Phase 2 generator", () => {
    const root = new URL("../../src/providers/", import.meta.url);
    const allowed = {
      "types.ts": ["../transport/model"],
      "errors.ts": [],
      "disabled.ts": ["./errors", "./types"],
      "demo/CedisDemoProvider.ts": [
        "../../transport/demo/catalog",
        "../../transport/demo/materialize",
        "../../transport/model",
        "../errors",
        "../types",
      ],
      "pid/PidProvider.ts": ["../disabled"],
      "idsok/IdsokProvider.ts": ["../disabled"],
      "otp/OtpIntegrationBoundary.ts": ["../errors"],
      "registry.ts": [
        "../transport/model",
        "./demo/CedisDemoProvider",
        "./errors",
        "./idsok/IdsokProvider",
        "./pid/PidProvider",
        "./types",
      ],
      "index.ts": [
        "./demo/CedisDemoProvider",
        "./errors",
        "./idsok/IdsokProvider",
        "./otp/OtpIntegrationBoundary",
        "./pid/PidProvider",
        "./registry",
        "./types",
      ],
    };

    const files = readdirSync(root, { encoding: "utf8", recursive: true })
      .filter((path) => /\.[cm]?tsx?$/.test(path))
      .map((path) => path.replaceAll("\\", "/"));
    expect(files.sort()).toEqual(Object.keys(allowed).sort());

    for (const [path, imports] of Object.entries(allowed)) {
      const file = readFileSync(new URL(path, root), "utf8");
      const dependencies = ts.preProcessFile(file, true, true);
      expect(
        dependencies.importedFiles.map((entry) => entry.fileName).sort(),
        path,
      ).toEqual([...imports].sort());
      expect(dependencies.referencedFiles, path).toEqual([]);
    }
  });
});
