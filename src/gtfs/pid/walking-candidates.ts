import { createHash } from "node:crypto";
import type { ServiceDate, StopId } from "../../transport/model";
import type { StopGroupId } from "../../transport/network";
import { metres, type PidNormalization } from "./normalize.ts";
import type { Pathway } from "./walking.ts";

export type Coordinate = readonly [lon: number, lat: number];
export type WalkingContext = "pid-group" | "station-node" | "nearby-modes";

export interface WalkingEndpoint {
  readonly stop: StopId;
  readonly pole: string;
  readonly place?: StopGroupId;
  readonly node: string;
  readonly name: string;
  readonly municipality: string;
  readonly parent?: StopId;
  readonly platform?: string;
  readonly stationStructure?: string;
  readonly point: Coordinate;
  readonly kind: "platform" | "entrance";
  readonly lines: readonly string[];
}

export interface WalkingCandidate {
  readonly from: WalkingEndpoint;
  readonly to: WalkingEndpoint;
  readonly context: WalkingContext;
  readonly directMetres: number;
}

export const walkingLimits = {
  "pid-group": { candidate: 320, routed: 400, seconds: 650, ratio: 3.5 },
  "station-node": { candidate: 260, routed: 350, seconds: 600, ratio: 3 },
  "nearby-modes": { candidate: 85, routed: 150, seconds: 310, ratio: 2 },
} as const;

export const coordinateDistance = (a: Coordinate, b: Coordinate) =>
  metres({ lon: a[0], lat: a[1] }, { lon: b[0], lat: b[1] });

const nameKey = (name: string) =>
  name.normalize("NFC").toLocaleLowerCase("cs").replace(/\s+/g, " ").trim();

const surfaceModes = new Set(["bus", "tram", "trolleybus"]);

function differentLines(a: WalkingEndpoint, b: WalkingEndpoint) {
  return a.lines.some((first) => b.lines.some((second) => first !== second));
}

function relation(
  a: WalkingEndpoint,
  b: WalkingEndpoint,
): WalkingContext | undefined {
  if (a.pole === b.pole || (a.kind === "entrance" && b.kind === "entrance"))
    return;
  if (a.kind === "platform" && b.kind === "platform" && !differentLines(a, b))
    return;
  if (a.place && a.place === b.place) return "pid-group";
  if (a.node === b.node) return "station-node";
  if (
    a.kind === "platform" &&
    b.kind === "platform" &&
    a.municipality &&
    a.municipality === b.municipality &&
    nameKey(a.name) === nameKey(b.name) &&
    a.lines.some((first) =>
      b.lines.some((second) => first.split(":")[0] !== second.split(":")[0]),
    )
  )
    return "nearby-modes";
}

export function spatialWalkingCandidates(
  endpoints: readonly WalkingEndpoint[],
) {
  // 0.004° cells are at least 275 m wide in the PID operating area.
  const latitudeCell = 0.004;
  const longitudeCell = 0.006;
  const buckets = new Map<string, WalkingEndpoint[]>();
  const pairs: WalkingCandidate[] = [];
  for (const endpoint of endpoints) {
    const x = Math.floor(endpoint.point[0] / longitudeCell);
    const y = Math.floor(endpoint.point[1] / latitudeCell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const other of buckets.get(x + dx + "," + (y + dy)) ?? []) {
          const context = relation(endpoint, other);
          if (!context) continue;
          const directMetres = coordinateDistance(endpoint.point, other.point);
          if (directMetres > walkingLimits[context].candidate) continue;
          pairs.push(
            { from: endpoint, to: other, directMetres, context },
            { from: other, to: endpoint, directMetres, context },
          );
        }
      }
    }
    const key = x + "," + y;
    const bucket = buckets.get(key) ?? [];
    bucket.push(endpoint);
    buckets.set(key, bucket);
  }
  return pairs;
}

export function getPidWalkingCandidates(
  network: PidNormalization,
  pathways: readonly Pathway[],
  available: (id: StopId, date: ServiceDate) => boolean,
  date: ServiceDate,
) {
  const poles = new Map<string, WalkingEndpoint>();
  for (const [stop, match] of network.matches) {
    if (match.state !== "exact" && match.state !== "confident") continue;
    const row = network.evidence.get(stop)?.stop;
    const { pole, place } = match.candidate;
    if (
      !row ||
      row.latitude === null ||
      row.longitude === null ||
      !available(stop, date) ||
      place.isTrain ||
      !row.modes.some((mode) => surfaceModes.has(mode)) ||
      row.modes.includes("metro") ||
      metres({ lat: row.latitude, lon: row.longitude }, pole) > 10
    )
      continue;
    const lines = [
      ...new Set(
        pole.lines
          .filter(({ type }) => surfaceModes.has(type))
          .map(({ type, name }) => type + ":" + name),
      ),
    ].sort();
    if (!lines.length) continue;
    const old = poles.get(pole.id);
    // Keep tariff aliases at the same physical endpoint. Prefer the
    // lexicographically first active ID for deterministic output.
    if (old && old.stop.localeCompare(stop) <= 0) continue;
    poles.set(pole.id, {
      stop,
      pole: pole.id,
      place: place.id,
      node: String(place.node),
      name: place.name,
      municipality: place.municipality,
      parent: row.parentId,
      platform: pole.platform,
      point: [row.longitude, row.latitude],
      kind: "platform",
      lines,
    });
  }
  const ends = [...poles.values()];
  const linked = new Set(pathways.flatMap(({ from, to }) => [from, to]));
  for (const { stop } of network.evidence.values()) {
    if (
      stop.kind !== "entrance" ||
      !stop.parentId ||
      !linked.has(stop.id) ||
      stop.longitude === null ||
      stop.latitude === null
    )
      continue;
    const node = network.evidence.get(stop.parentId)?.nodeId;
    if (!node) continue;
    ends.push({
      stop: stop.id,
      pole: stop.id,
      node,
      name: stop.name,
      municipality: "",
      parent: stop.parentId,
      point: [stop.longitude, stop.latitude],
      kind: "entrance",
      lines: [],
    });
  }
  const structure = new Map<string, string[]>();
  const append = (node: string, value: string) => {
    const rows = structure.get(node) ?? [];
    rows.push(value);
    structure.set(node, rows);
  };
  const places = new Set<StopGroupId>();
  for (const match of network.matches.values()) {
    if (
      (match.state !== "exact" && match.state !== "confident") ||
      places.has(match.candidate.place.id)
    )
      continue;
    const { place } = match.candidate;
    places.add(place.id);
    for (const pole of place.poles)
      append(
        String(place.node),
        JSON.stringify([
          place.id,
          pole.id,
          pole.platform,
          Number(pole.lat.toFixed(5)),
          Number(pole.lon.toFixed(5)),
        ]),
      );
  }
  for (const path of pathways) {
    for (const endpoint of new Set([path.from, path.to])) {
      const row = network.evidence.get(endpoint);
      const node =
        row?.nodeId ??
        (row?.stop.parentId
          ? network.evidence.get(row.stop.parentId)?.nodeId
          : undefined);
      if (node)
        append(
          node,
          JSON.stringify([
            path.from,
            path.to,
            path.mode,
            path.bidirectional,
            path.seconds,
          ]),
        );
    }
  }
  const fingerprints = new Map(
    [...structure].map(([node, rows]) => [
      node,
      createHash("sha256").update(rows.sort().join("\n")).digest("hex"),
    ]),
  );
  const endpoints = ends.map((end) => ({
    ...end,
    stationStructure: fingerprints.get(end.node),
  }));
  return { endpoints, candidates: spatialWalkingCandidates(endpoints) };
}
