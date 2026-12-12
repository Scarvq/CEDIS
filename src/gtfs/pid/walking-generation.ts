import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import type { Coordinate, WalkingCandidate } from "./walking-candidates.ts";
import type { PedestrianDataset, PedestrianResult } from "./walking-graph.ts";

export const sha256 = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");

export function walkingCacheKey(
  dataset: PedestrianDataset,
  pair: WalkingCandidate,
) {
  const identity = ({
    node,
    place,
    pole,
    parent,
    platform,
    kind,
    stationStructure,
    point,
  }: WalkingCandidate["from"]) => [
    node,
    place,
    pole,
    parent,
    platform,
    kind,
    stationStructure,
    point.map((value) => Number(value.toFixed(5))),
  ];
  return sha256(
    JSON.stringify([
      "pedestrian-valhalla-v2",
      dataset.osmSha256,
      dataset.configSha256,
      dataset.boundarySha256,
      dataset.engineVersion,
      identity(pair.from),
      identity(pair.to),
    ]),
  );
}

export async function collectPedestrianPaths(
  candidates: readonly WalkingCandidate[],
  dataset: PedestrianDataset,
  previous: ReadonlyMap<string, PedestrianResult>,
  route: (from: Coordinate, to: Coordinate) => Promise<PedestrianResult>,
) {
  const cache = new Map<string, PedestrianResult>();
  const output = [];
  let cacheHits = 0;
  let computed = 0;
  for (const pair of candidates) {
    const key = walkingCacheKey(dataset, pair);
    const existing = cache.get(key) ?? previous.get(key);
    if (existing) cacheHits++;
    else computed++;
    const path = existing ?? (await route(pair.from.point, pair.to.point));
    cache.set(key, path);
    output.push({ pair, key, path });
  }
  return { output, cache, cacheHits, computed };
}

type Ring = readonly Coordinate[];
type Polygon = readonly Ring[];

function insideRing([lon, lat]: Coordinate, ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i];
    const [lastX, lastY] = ring[j];
    if (
      y > lat !== lastY > lat &&
      lon < ((lastX - x) * (lat - y)) / (lastY - y) + x
    )
      inside = !inside;
  }
  return inside;
}

export function pedestrianCoverage(raw: string) {
  const source = JSON.parse(raw);
  const geometries =
    source.type === "FeatureCollection"
      ? source.features.map(
          (feature: { geometry: unknown }) => feature.geometry,
        )
      : [source.type === "Feature" ? source.geometry : source];
  const polygons: Polygon[] = geometries.flatMap(
    (geometry: { type: string; coordinates: unknown }) => {
      if (geometry.type === "MultiPolygon")
        return geometry.coordinates as Polygon[];
      if (geometry.type === "Polygon") return [geometry.coordinates as Polygon];
      throw new Error("Expected an OSM extract Polygon or MultiPolygon");
    },
  );
  if (
    !polygons.length ||
    polygons.some(
      (rings) => !rings.length || rings.some((ring) => ring.length < 4),
    )
  )
    throw new Error("Empty OSM extract boundary");
  return (point: Coordinate) =>
    polygons.some(
      ([outer, ...holes]) =>
        insideRing(point, outer) &&
        !holes.some((hole) => insideRing(point, hole)),
    );
}

export async function readWalkingCache(path: string) {
  try {
    const data = JSON.parse(await readFile(path, "utf8")) as [
      string,
      PedestrianResult,
    ][];
    return new Map(data);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return new Map<string, PedestrianResult>();
    throw error;
  }
}

export async function writeWalkingArtifact(path: string, value: unknown) {
  const staged = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(staged, JSON.stringify(value), { flag: "wx", flush: true });
    await rename(staged, path);
  } finally {
    await rm(staged, { force: true });
  }
}
