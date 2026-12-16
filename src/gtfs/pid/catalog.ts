import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { StopGroupId } from "../../transport/network";

export const pidStopCatalogUrl = "https://data.pid.cz/stops/json/stops.json";

interface CatalogLine {
  readonly name: string;
  readonly type: string;
  readonly direction?: string;
}

export interface CatalogPole {
  readonly id: string;
  readonly platform?: string;
  readonly lat: number;
  readonly lon: number;
  readonly zone?: string;
  readonly gtfsIds: readonly string[];
  readonly lines: readonly CatalogLine[];
}

export interface CatalogPlace {
  readonly id: StopGroupId;
  readonly name: string;
  readonly uniqueName: string;
  readonly municipality: string;
  readonly district: string;
  readonly isTrain: boolean;
  readonly node: number;
  readonly lat: number;
  readonly lon: number;
  readonly poles: readonly CatalogPole[];
}

export interface CatalogSource {
  readonly url: string;
  readonly retrievedAt: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly license: string;
  readonly publisher: string;
  readonly publishedAt: string;
}

export interface PidStopCatalog {
  readonly source: CatalogSource;
  readonly places: readonly CatalogPlace[];
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Expected a PID catalog object");
  }
  return value as Record<string, unknown>;
}

function string(value: unknown): string {
  if (typeof value !== "string")
    throw new Error("Expected a PID catalog string");
  return value;
}

function text(value: unknown): string {
  const result = string(value);
  if (!result.trim()) throw new Error("Missing required PID catalog text");
  return result;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Expected a PID catalog list");
  return value;
}

function coordinate(value: unknown, limit: number): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Math.abs(value) > limit
  ) {
    throw new Error("Invalid PID catalog coordinate");
  }
  return value;
}

export function parsePidStopCatalog(
  data: unknown,
  source: CatalogSource,
): PidStopCatalog {
  const root = object(data);
  if (
    (root.dataFormatVersion !== 3 && root.dataFormatVersion !== "3") ||
    root.generatedAt !== source.publishedAt
  ) {
    throw new Error("Unexpected PID stop catalog version or source timestamp");
  }
  const placeIds = new Set<string>();
  const poleIds = new Set<string>();
  const places = list(root.stopGroups).map((value): CatalogPlace => {
    const row = object(value);
    const node = row.node;
    if (
      typeof node !== "number" ||
      !Number.isSafeInteger(node) ||
      node <= 0 ||
      (row.isTrain !== undefined && typeof row.isTrain !== "boolean")
    ) {
      throw new Error("Invalid PID catalog node or railway flag");
    }
    const name = text(row.name);
    const district = string(row.districtCode);
    const isTrain = row.isTrain === true;
    const poles = list(row.stops).map((value): CatalogPole => {
      const row = object(value);
      const id = text(row.id);
      if (
        !/^\d+\/\d+$/.test(id) ||
        !id.startsWith(node + "/") ||
        poleIds.has(id)
      ) {
        throw new Error("Invalid or duplicate PID pole: " + id);
      }
      poleIds.add(id);
      return {
        id,
        platform: row.platform == null ? undefined : string(row.platform),
        lat: coordinate(row.lat, 90),
        lon: coordinate(row.lon, 180),
        zone: row.zone == null ? undefined : string(row.zone),
        gtfsIds: row.gtfsIds == null ? [] : list(row.gtfsIds).map(text),
        lines: list(row.lines ?? []).map((value) => {
          const line = object(value);
          return {
            name: text(line.name),
            type: text(line.type),
            direction:
              line.direction == null ? undefined : string(line.direction),
          };
        }),
      };
    });
    if (!poles.length)
      throw new Error("PID catalog place has no poles: " + name);
    // Duplicate published names exist. Use the complete identity and a stable catalog pole to separate them.
    const firstPole = poles.map(({ id }) => id).sort()[0];
    const id =
      `stop-group:pid:catalog:${encodeURIComponent(JSON.stringify([name, district, isTrain, firstPole]))}` as const;
    if (placeIds.has(id)) throw new Error("Duplicate PID place: " + name);
    placeIds.add(id);
    return {
      id,
      name,
      uniqueName: text(row.uniqueName),
      municipality: string(row.municipality),
      district,
      node,
      isTrain,
      lat: coordinate(row.avgLat, 90),
      lon: coordinate(row.avgLon, 180),
      poles,
    };
  });
  return { source, places };
}

export async function verifiedCatalogBytes(path: string, metadataPath: string) {
  const [buf, metadata] = await Promise.all([
    readFile(path),
    readFile(metadataPath, "utf8"),
  ]);
  const source = JSON.parse(metadata) as CatalogSource;
  if (
    source.url !== pidStopCatalogUrl ||
    buf.length !== source.bytes ||
    createHash("sha256").update(buf).digest("hex") !== source.sha256
  ) {
    throw new Error(
      "PID stop catalog does not match its saved source metadata",
    );
  }
  return { buf, source };
}
export async function readPidStopCatalog(path: string, metadataPath: string) {
  const { buf, source } = await verifiedCatalogBytes(path, metadataPath);
  return parsePidStopCatalog(JSON.parse(buf.toString("utf8")), source);
}
