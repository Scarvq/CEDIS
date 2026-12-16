import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ServiceDate, StopId } from "../../transport/model";
import type { WalkingIndex, WalkingLink } from "./walking.ts";
import {
  coordinateDistance,
  walkingLimits,
  type Coordinate,
  type WalkingCandidate,
} from "./walking-candidates.ts";

export interface PedestrianDataset {
  readonly source: string;
  readonly extractDate: ServiceDate;
  readonly osmSha256: string;
  readonly configSha256: string;
  readonly boundarySha256: string;
  readonly accessSha256: string;
  readonly engineVersion: string;
}

export type PedestrianResult =
  | { readonly result: "no-path"; readonly code: number }
  | {
      readonly result: "restricted" | "unverified-trace" | "major-road";
      readonly geometry: readonly Coordinate[];
    }
  | {
      readonly result: "routed";
      readonly geometry: readonly Coordinate[];
      readonly distanceMetres: number;
      readonly durationSeconds: number;
      readonly steps: boolean;
      readonly osmWays: readonly number[];
    };

export interface RoutedWalkingSegment {
  readonly from: StopId;
  readonly to: StopId;
  readonly id: string;
  readonly distanceMetres: number;
  readonly seconds: number;
  readonly accessibility: "inaccessible" | "unknown";
}

type PathValidation =
  | { readonly reason: string; readonly segment?: undefined }
  | {
      readonly segment: RoutedWalkingSegment;
      readonly reason?: undefined;
      readonly snaps: readonly [number, number];
      readonly distance: number;
      readonly ratio: number;
    };

export interface PedestrianAccess {
  readonly restricted: ReadonlySet<number>;
  readonly steps: ReadonlySet<number>;
}

export function evaluatePedestrianRoute(
  candidate: WalkingCandidate,
  path: PedestrianResult,
  id: string,
  access?: PedestrianAccess,
): PathValidation {
  if (path.result !== "routed") return { reason: path.result } as const;
  if (
    !path.osmWays.length ||
    path.osmWays.some((way) => !Number.isSafeInteger(way) || way < 1)
  )
    return { reason: "unverified-osm-way" };
  if (access && path.osmWays.some((way) => access.restricted.has(way)))
    return { reason: "restricted-osm-way" };
  const geometry = path.geometry;
  if (
    !Array.isArray(geometry) ||
    geometry.some(
      (point) =>
        point.length !== 2 ||
        !point.every(Number.isFinite) ||
        Math.abs(point[0]) > 180 ||
        Math.abs(point[1]) > 90,
    ) ||
    !Number.isFinite(path.durationSeconds) ||
    path.durationSeconds < 0 ||
    !Number.isFinite(path.distanceMetres) ||
    path.distanceMetres < 0
  )
    throw new Error("Valhalla returned invalid pedestrian geometry or timing");
  if (geometry.length < 2 || !path.distanceMetres || !path.durationSeconds)
    return { reason: "collapsed-shortcut" };
  const limit = walkingLimits[candidate.context];
  const startSnap = coordinateDistance(candidate.from.point, geometry[0]);
  const endSnap = coordinateDistance(candidate.to.point, geometry.at(-1)!);
  const maxSnap = candidate.context === "nearby-modes" ? 8 : 12;
  if (Math.max(startSnap, endSnap) > maxSnap)
    return { reason: "unsafe-snap" } as const;

  const geometryLength = geometry
    .slice(1)
    .reduce(
      (total, point, index) =>
        total + coordinateDistance(geometry[index], point),
      0,
    );
  if (
    Math.abs(geometryLength - path.distanceMetres) >
    Math.max(12, path.distanceMetres * 0.18)
  )
    return { reason: "geometry-mismatch" } as const;

  const physicalLength = Math.max(path.distanceMetres, geometryLength);
  const distance = physicalLength + startSnap + endSnap;
  const direct = candidate.directMetres;
  if (
    physicalLength < 6 ||
    distance < direct - 2 ||
    (physicalLength < direct * 0.65 && startSnap + endSnap > 8)
  )
    return { reason: "collapsed-shortcut" } as const;
  if (distance > limit.routed) return { reason: "distance" } as const;
  if (distance > Math.max(direct + 55, direct * limit.ratio))
    return { reason: "detour" } as const;

  // This is the street segment cost. The graph adds a further minute at the
  // passenger transfer level, with a 120-second minimum.
  const seconds = Math.ceil(Math.max(direct, distance) / 0.8) + 60;
  if (seconds + 60 > limit.seconds || path.durationSeconds > limit.seconds)
    return { reason: "duration" } as const;
  const segment: RoutedWalkingSegment = {
    from: candidate.from.stop,
    to: candidate.to.stop,
    id,
    distanceMetres: path.distanceMetres,
    seconds,
    accessibility:
      path.steps || path.osmWays.some((way) => access?.steps.has(way))
        ? "inaccessible"
        : "unknown",
  };
  return {
    segment,
    snaps: [startSnap, endSnap] as const,
    distance,
    ratio: distance / Math.max(1, direct),
  };
}

export interface SerializedWalkingGraph {
  readonly schema: 1;
  readonly snapshotId: string;
  readonly validFrom: ServiceDate;
  readonly validThrough: ServiceDate;
  readonly dataset: PedestrianDataset;
  readonly links: readonly WalkingLink[];
}

export interface PrecomputedPidWalkingGraph {
  readonly digest?: string;
  readonly validFrom: ServiceDate;
  readonly validThrough: ServiceDate;
  readonly index: WalkingIndex;
}

export function indexPrecomputedWalkingGraph(
  graph: SerializedWalkingGraph,
  snapshotId: string,
): PrecomputedPidWalkingGraph {
  if (
    graph.schema !== 1 ||
    graph.snapshotId !== snapshotId ||
    !/^\d{4}-\d{2}-\d{2}$/.test(graph.validFrom) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(graph.validThrough) ||
    graph.validFrom > graph.validThrough ||
    !Array.isArray(graph.links)
  )
    throw new Error("PID walking graph does not match the qualified snapshot");

  const index: WalkingIndex = new Map();
  for (const link of graph.links as readonly WalkingLink[]) {
    if (
      !link.from.startsWith("stop:pid:") ||
      !link.to.startsWith("stop:pid:") ||
      link.from === link.to ||
      !Number.isSafeInteger(link.seconds) ||
      link.seconds < 120 ||
      link.seconds > 810 ||
      !link.evidence.length ||
      !link.kinds.length ||
      !["supported", "inaccessible", "unknown"].includes(link.accessibility) ||
      (link.distanceMetres !== null &&
        (!Number.isFinite(link.distanceMetres) || link.distanceMetres < 0))
    )
      throw new Error("Invalid link in the PID walking graph");
    const neighbors = index.get(link.from) ?? new Map<StopId, WalkingLink>();
    if (neighbors.has(link.to))
      throw new Error("Duplicate link in the PID walking graph");
    neighbors.set(link.to, link);
    index.set(link.from, neighbors);
  }
  return {
    validFrom: graph.validFrom,
    validThrough: graph.validThrough,
    index,
  };
}

export async function readPrecomputedPidWalkingGraphs(
  directory: string,
  snapshotIds: readonly string[],
) {
  const graphs = new Map<string, PrecomputedPidWalkingGraph>();
  for (const id of snapshotIds) {
    if (!/^[\w-]+$/.test(id)) throw new Error("Invalid PID snapshot ID");
    try {
      const file = await readFile(
        /* turbopackIgnore: true */ join(directory, id + ".json"),
        "utf8",
      );
      graphs.set(id, {
        ...indexPrecomputedWalkingGraph(
          JSON.parse(file) as SerializedWalkingGraph,
          id,
        ),
        digest: createHash("sha256").update(file).digest("hex"),
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return graphs;
}
