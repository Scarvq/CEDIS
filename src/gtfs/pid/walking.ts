import type { ServiceDate, StopId } from "../../transport/model";
import type { NetworkStop } from "../../transport/network";
import { openGtfsZip } from "../reader.ts";
import { metres, type PidNormalization } from "./normalize.ts";
import type { RoutedWalkingSegment } from "./walking-graph.ts";

export interface Pathway {
  readonly id: string;
  readonly from: StopId;
  readonly to: StopId;
  readonly mode: number;
  readonly bidirectional: boolean;
  readonly seconds?: number;
  readonly stairs?: number;
  readonly lengthMetres?: number;
}

export interface StreetEvidence {
  readonly from: string;
  readonly to: string;
  readonly start: readonly [lon: number, lat: number];
  readonly end: readonly [lon: number, lat: number];
  readonly distanceMetres: number;
  readonly snapMetres: readonly [number, number];
  readonly source: string;
  readonly checkedAt: ServiceDate;
  readonly validThrough: ServiceDate;
}

export type PidAccessibility = "supported" | "inaccessible" | "unknown";

export interface WalkingLink {
  readonly from: StopId;
  readonly to: StopId;
  readonly seconds: number;
  readonly kinds: readonly (
    | "gtfs-pathway"
    | "boarding-area"
    | "verified-pedestrian-route"
    | "valhalla-pedestrian-route"
    | "verified-same-pole"
  )[];
  readonly evidence: readonly string[];
  readonly confidence: "published" | "estimated";
  readonly accessibility: PidAccessibility;
  readonly distanceMetres: number | null;
  readonly distanceBasis: "routed-or-published" | "lower-bound" | "unknown";
}

const scopedStop = (id: string): StopId => `stop:pid:${encodeURIComponent(id)}`;

export async function readPidPathways(archivePath: string): Promise<Pathway[]> {
  const zip = await openGtfsZip(archivePath);
  const pathways: Pathway[] = [];
  const ids = new Set<string>();
  try {
    await zip.table(
      "pathways.txt",
      [
        "pathway_id",
        "from_stop_id",
        "to_stop_id",
        "pathway_mode",
        "is_bidirectional",
      ],
      (fields) => {
        const mode = fields.integer("pathway_mode", 7);
        const direction = fields.integer("is_bidirectional", 1);
        const id = fields.required("pathway_id");
        const stairs = fields.text("stair_count");
        if (
          !mode ||
          direction === null ||
          (mode === 7 && direction === 1) ||
          ids.has(id) ||
          (stairs !== null && !/^-?\d+$/.test(stairs))
        )
          throw new Error("Invalid pathway " + id);
        ids.add(id);
        pathways.push({
          id,
          from: scopedStop(fields.required("from_stop_id")),
          to: scopedStop(fields.required("to_stop_id")),
          mode,
          bidirectional: direction === 1,
          seconds: fields.integer("traversal_time") ?? undefined,
          stairs: stairs === null ? undefined : Math.abs(Number(stairs)),
          lengthMetres:
            fields.decimal("length", 0, Number.MAX_SAFE_INTEGER) ?? undefined,
        });
      },
      true,
    );
    return pathways;
  } finally {
    zip.close();
  }
}

type Edge = {
  readonly to: StopId;
  readonly seconds: number;
  readonly kind: WalkingLink["kinds"][number];
  readonly evidence: string;
  readonly estimated: boolean;
  readonly accessibility: PidAccessibility;
  readonly distanceMetres: number | null;
  readonly distanceBasis: WalkingLink["distanceBasis"];
};

function point(stop?: NetworkStop) {
  return stop && stop.latitude !== null && stop.longitude !== null
    ? { lat: stop.latitude, lon: stop.longitude }
    : undefined;
}

export function buildWalkingLinks(
  network: PidNormalization,
  pathways: readonly Pathway[],
  street: readonly StreetEvidence[],
  date: ServiceDate,
  routed: readonly RoutedWalkingSegment[] = [],
) {
  const passengers = new Set([...network.byPlace.values()].flat());
  const graph = new Map<StopId, Edge[]>();
  const lookup = (id: StopId) => network.evidence.get(id)?.stop;

  function add(from: StopId, edge: Edge) {
    const links = graph.get(from) ?? [];
    links.push(edge);
    graph.set(from, links);
  }

  for (const edge of pathways) {
    const from = lookup(edge.from);
    const to = lookup(edge.to);
    if (!from || !to)
      throw new Error("GTFS pathway has an unrecognized stop " + edge.id);
    // GTFS links establish traversability. Distance is a lower bound for timing an existing link only.
    const a = point(from);
    const b = point(to);
    const lowerBound = a && b ? metres(a, b) : null;
    const distance = edge.lengthMetres ?? lowerBound;
    const floor = Math.ceil(Math.max(distance ?? 0, lowerBound ?? 0) / 0.8);
    const fallback =
      edge.mode === 2
        ? Math.max(30, 2 * (edge.stairs ?? 30))
        : edge.mode === 5 || edge.mode === 4
          ? 90
          : edge.mode >= 6
            ? 20
            : 60;
    const item = {
      seconds: Math.max(floor, edge.seconds ?? fallback, 10),
      kind: "gtfs-pathway" as const,
      evidence: edge.id,
      estimated: !edge.seconds || floor > edge.seconds,
      accessibility:
        edge.mode === 2 || edge.mode === 4
          ? ("inaccessible" as const)
          : ("unknown" as const),
      distanceMetres: distance,
      distanceBasis:
        edge.lengthMetres !== undefined
          ? ("routed-or-published" as const)
          : lowerBound !== null
            ? ("lower-bound" as const)
            : ("unknown" as const),
    };
    add(edge.from, { ...item, to: edge.to });
    if (edge.bidirectional) add(edge.to, { ...item, to: edge.from });
  }

  const pathwayNodes = new Set(pathways.flatMap(({ from, to }) => [from, to]));
  for (const { stop } of network.evidence.values()) {
    if (
      stop.kind !== "boarding-area" ||
      !stop.parentId ||
      !passengers.has(stop.parentId)
    )
      continue;
    if (!pathwayNodes.has(stop.id)) continue;
    const link = {
      seconds: 30,
      kind: "boarding-area" as const,
      evidence: stop.externalId,
      estimated: true,
      accessibility: "unknown" as const,
      distanceMetres: null,
      distanceBasis: "unknown" as const,
    };
    add(stop.parentId, { ...link, to: stop.id });
    add(stop.id, { ...link, to: stop.parentId });
  }

  function stationNode(id: StopId) {
    const row = network.evidence.get(id);
    const match = network.matches.get(id);
    if (match?.state === "exact" || match?.state === "confident")
      return String(match.candidate.place.node);
    if (row?.stop.kind !== "entrance" || !row.stop.parentId) return;
    return network.evidence.get(row.stop.parentId)?.nodeId;
  }

  for (const row of street) {
    const from = scopedStop(row.from);
    const to = scopedStop(row.to);
    const a = point(lookup(from));
    const b = point(lookup(to));
    const node = stationNode(from);
    if (
      !a ||
      !b ||
      !node ||
      node !== stationNode(to) ||
      row.checkedAt > date ||
      row.validThrough < date ||
      !row.snapMetres.every(
        (distance) =>
          Number.isFinite(distance) && distance >= 0 && distance <= 15,
      ) ||
      ![...row.start, ...row.end].every(Number.isFinite) ||
      !Number.isFinite(row.distanceMetres) ||
      row.distanceMetres <= 0 ||
      row.distanceMetres > 300 ||
      !row.source.startsWith("https://routing.openstreetmap.de/routed-foot/") ||
      metres(a, { lat: row.start[1], lon: row.start[0] }) > 5 ||
      metres(b, { lat: row.end[1], lon: row.end[0] }) > 5
    )
      continue;
    add(from, {
      to,
      seconds:
        Math.ceil(
          (Math.max(metres(a, b), row.distanceMetres) +
            row.snapMetres[0] +
            row.snapMetres[1]) /
            0.8,
        ) + 60,
      kind: "verified-pedestrian-route",
      evidence: row.source,
      estimated: true,
      accessibility: "unknown",
      distanceMetres: row.distanceMetres,
      distanceBasis: "routed-or-published",
    });
  }

  for (const segment of routed) {
    if (!lookup(segment.from) || !lookup(segment.to))
      throw new Error("Unknown generated walking endpoint");
    add(segment.from, {
      to: segment.to,
      seconds: segment.seconds,
      kind: "valhalla-pedestrian-route",
      evidence: segment.id,
      estimated: true,
      accessibility: segment.accessibility,
      distanceMetres: segment.distanceMetres,
      distanceBasis: "routed-or-published",
    });
  }

  const links = new Map<StopId, Map<StopId, WalkingLink>>();
  for (const origin of passengers) {
    if (!graph.has(origin)) continue;
    const pending = [{ id: origin, seconds: 0, path: [] as Edge[] }];
    const best = new Map<StopId, number>([[origin, 0]]);
    const outbound = new Map<StopId, WalkingLink>();
    while (pending.length) {
      pending.sort((a, b) => b.seconds - a.seconds);
      const at = pending.pop()!;
      if (at.seconds !== best.get(at.id)) continue;
      if (at.id !== origin && passengers.has(at.id)) {
        outbound.set(at.id, {
          from: origin,
          to: at.id,
          seconds: Math.max(120, at.seconds + 60),
          kinds: [...new Set(at.path.map(({ kind }) => kind))],
          evidence: at.path.map(({ evidence }) => evidence),
          confidence: at.path.some(({ estimated }) => estimated)
            ? "estimated"
            : "published",
          accessibility: aggregateWalkingAccessibility(
            at.path.map(({ accessibility }) => accessibility),
          ),
          distanceMetres: at.path.every(
            ({ distanceMetres }) => distanceMetres !== null,
          )
            ? Math.round(
                at.path.reduce(
                  (total, { distanceMetres }) => total + distanceMetres!,
                  0,
                ),
              )
            : null,
          distanceBasis: at.path.some(
            ({ distanceBasis }) => distanceBasis === "unknown",
          )
            ? "unknown"
            : at.path.some(
                  ({ distanceBasis }) => distanceBasis === "lower-bound",
                )
              ? "lower-bound"
              : "routed-or-published",
        });
        // Do not shortcut through any other passenger platform while walking.
        continue;
      }
      for (const edge of graph.get(at.id) ?? []) {
        const seconds = at.seconds + edge.seconds;
        if (seconds > 720 || seconds >= (best.get(edge.to) ?? Infinity))
          continue;
        best.set(edge.to, seconds);
        pending.push({ id: edge.to, seconds, path: [...at.path, edge] });
      }
    }
    if (outbound.size) links.set(origin, outbound);
  }
  // A verified walking path can serve other timetable IDs of the same physical pole.
  // Never run this recursively or walk through an unrelated passenger platform.
  const measured = [...links.values()].flatMap((edges) => [...edges.values()]);
  for (const link of measured) {
    for (const from of [link.from, ...(network.aliases.get(link.from) ?? [])]) {
      for (const to of [link.to, ...(network.aliases.get(link.to) ?? [])]) {
        const aliases = Number(from !== link.from) + Number(to !== link.to);
        if (!aliases || from === to) continue;
        const seconds = link.seconds + 15 * aliases;
        const neighbors = links.get(from) ?? new Map<StopId, WalkingLink>();
        if (seconds >= (neighbors.get(to)?.seconds ?? Infinity)) continue;
        neighbors.set(to, {
          ...link,
          from,
          to,
          seconds,
          kinds: [...new Set([...link.kinds, "verified-same-pole" as const])],
          evidence: [
            ...link.evidence,
            "PID catalog pole aliases: " +
              link.from +
              " to " +
              from +
              "; " +
              link.to +
              " to " +
              to,
          ],
          confidence: "estimated",
          accessibility:
            link.accessibility === "inaccessible" ? "inaccessible" : "unknown",
        });
        links.set(from, neighbors);
      }
    }
  }
  return links;
}

export function aggregateWalkingAccessibility(
  edges: readonly PidAccessibility[],
): PidAccessibility {
  if (edges.includes("inaccessible")) return "inaccessible";
  return edges.length && edges.every((edge) => edge === "supported")
    ? "supported"
    : "unknown";
}

export type WalkingIndex = ReturnType<typeof buildWalkingLinks>;
