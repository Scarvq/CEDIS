import type { ServiceDate, StopId } from "../../transport/model";
import type { NetworkStop } from "../../transport/network";
import { openGtfsZip } from "../reader.ts";
import { metres, type PidNormalization } from "./normalize.ts";

export interface Pathway {
  readonly id: string;
  readonly from: StopId;
  readonly to: StopId;
  readonly mode: number;
  readonly bidirectional: boolean;
  readonly seconds?: number;
  readonly stairs?: number;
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

export interface WalkingLink {
  readonly from: StopId;
  readonly to: StopId;
  readonly seconds: number;
  readonly kinds: readonly (
    "gtfs-pathway" | "boarding-area" | "verified-pedestrian-route"
  )[];
  readonly evidence: readonly string[];
  readonly confidence: "published" | "estimated";
  readonly accessibility: "unknown";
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
    const distance = a && b ? metres(a, b) : 0;
    const floor = Math.ceil(distance / 0.8);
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
    };
    add(stop.parentId, { ...link, to: stop.id });
    add(stop.id, { ...link, to: stop.parentId });
  }

  for (const row of street) {
    const from = scopedStop(row.from);
    const to = scopedStop(row.to);
    const a = point(lookup(from));
    const b = point(lookup(to));
    if (
      !a ||
      !b ||
      row.checkedAt > date ||
      row.validThrough < date ||
      !row.snapMetres.every(
        (distance) =>
          Number.isFinite(distance) && distance >= 0 && distance <= 15,
      ) ||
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
          accessibility: "unknown",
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
  return links;
}

export type WalkingIndex = ReturnType<typeof buildWalkingLinks>;
