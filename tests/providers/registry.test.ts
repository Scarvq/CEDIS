// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CEDIS_DEMO_PROVIDER_ID,
  CedisDemoProvider,
  IdsokProvider,
  PidProvider,
  ProviderRegistry,
  TransportProviderError,
} from "../../src/providers";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("V1 provider registry", () => {
  it("selects its own demo provider by default or by the exact ID", () => {
    const registry = new ProviderRegistry();
    const demo = registry.getProvider();
    expect(demo).toBeInstanceOf(CedisDemoProvider);
    expect(registry.getProvider(CEDIS_DEMO_PROVIDER_ID)).toBe(demo);
    expect(Object.isFrozen(demo)).toBe(true);
  });

  it.each(["unregistered", "", "CEDIS-DEMO", "otp", "__proto__", "toString"])(
    "rejects unknown ID %s without falling back",
    (id) => {
      const registry = new ProviderRegistry();
      expect(() => registry.getProvider(id)).toThrow(
        expect.objectContaining({ code: "UNKNOWN_PROVIDER" }),
      );
    },
  );

  it.each(["pid", "idsok"])(
    "rejects disabled provider %s without falling back",
    (id) => {
      expect(() => new ProviderRegistry().getProvider(id)).toThrow(
        expect.objectContaining({ code: "PROVIDER_DISABLED" }),
      );
    },
  );

  it("checks enabled state for the active provider", () => {
    vi.spyOn(CedisDemoProvider.prototype, "isEnabled").mockReturnValue(false);
    expect(() => new ProviderRegistry().getProvider()).toThrow(
      expect.objectContaining({ code: "PROVIDER_DISABLED" }),
    );
  });

  it("rejects a real provider even if a reserved adapter is accidentally enabled", () => {
    vi.spyOn(PidProvider.prototype, "isEnabled").mockReturnValue(true);
    const select = () => new ProviderRegistry().getProvider("pid");
    expect(select).toThrow(TransportProviderError);
    expect(select).toThrow(
      expect.objectContaining({ code: "REAL_PROVIDER_REJECTED" }),
    );
  });

  it("rejects a reserved adapter that forges enabled, fictional and demo metadata", () => {
    const metadata = new CedisDemoProvider().getSourceInfo();
    vi.spyOn(IdsokProvider.prototype, "isEnabled").mockReturnValue(true);
    vi.spyOn(IdsokProvider.prototype, "isFictional").mockReturnValue(true);
    vi.spyOn(IdsokProvider.prototype, "getSourceInfo").mockReturnValue(
      metadata,
    );

    const registry = new ProviderRegistry();
    expect(() => registry.getProvider("idsok")).toThrow(
      expect.objectContaining({ code: "UNKNOWN_PROVIDER" }),
    );
    expect(registry.getProvider()).toBeInstanceOf(CedisDemoProvider);
  });

  it("rejects arbitrary provider objects without coercing them or calling their methods", () => {
    const registry = new ProviderRegistry();
    const forged = {
      toString: vi.fn(() => CEDIS_DEMO_PROVIDER_ID),
      isEnabled: vi.fn(() => true),
      isFictional: vi.fn(() => true),
      getSourceInfo: vi.fn(() => registry.getProvider().getSourceInfo()),
    };
    expect(() => registry.getProvider(forged as unknown as string)).toThrow(
      expect.objectContaining({ code: "UNKNOWN_PROVIDER" }),
    );
    for (const method of Object.values(forged))
      expect(method).not.toHaveBeenCalled();
  });
});
