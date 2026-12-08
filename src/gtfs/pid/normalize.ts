import type { StopId } from "../../transport/model";
import type {
  NetworkStop,
  StopGroup,
  StopGroupId,
} from "../../transport/network";
import type { CatalogPlace, CatalogPole, PidStopCatalog } from "./catalog.ts";

export interface PidStopEvidence {
  readonly stop: NetworkStop;
  readonly nodeId?: string;
  readonly poleId?: string;
  readonly zoneRegionType?: number;
  readonly passenger: boolean;
}

interface Candidate {
  readonly place: CatalogPlace;
  readonly pole: CatalogPole;
}

export type PoleMatch =
  | {
      readonly state: "exact" | "confident";
      readonly candidate: Candidate;
      readonly metres: number;
    }
  | {
      readonly state: "ambiguous";
      readonly candidates: readonly Candidate[];
      readonly reason: string;
    }
  | { readonly state: "unmatched" };

export interface GroupComparison {
  readonly inferred: StopGroupId;
  readonly state: "exact" | "confident" | "ambiguous" | "unmatched";
  readonly published: readonly StopGroupId[];
}

export function metres(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function nameKey(name: string) {
  return name
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("cs");
}

function push<Key, Item>(map: Map<Key, Item[]>, key: Key, item: Item) {
  const entries = map.get(key);
  if (entries) entries.push(item);
  else map.set(key, [item]);
}

export function reconcileStops(
  catalog: PidStopCatalog,
  gtfsStops: readonly PidStopEvidence[],
  inferred: readonly StopGroup[],
) {
  const ids = new Map<string, Candidate[]>();
  const poles = new Map<string, Candidate>();
  for (const place of catalog.places) {
    for (const pole of place.poles) {
      const entry = { place, pole };
      poles.set(pole.id, entry);
      for (const id of new Set(pole.gtfsIds)) push(ids, id, entry);
    }
  }

  const evidence = new Map(gtfsStops.map((row) => [row.stop.id, row]));
  const matches = new Map<StopId, PoleMatch>();
  for (const row of gtfsStops) {
    const { stop, nodeId, poleId } = row;
    if (!row.passenger || stop.latitude === null || stop.longitude === null)
      continue;
    const published = ids.get(stop.externalId) ?? [];
    const aswPole =
      nodeId && poleId ? poles.get(nodeId + "/" + poleId) : undefined;
    const point = { lat: stop.latitude, lon: stop.longitude };
    if (
      published.length > 1 ||
      (published.length === 1 && aswPole && published[0] !== aswPole)
    ) {
      matches.set(stop.id, {
        state: "ambiguous",
        candidates: [...new Set([...published, ...(aswPole ? [aswPole] : [])])],
        reason: "conflicting catalog pole identifiers",
      });
      continue;
    }
    const exact = published[0];
    if (exact) {
      matches.set(stop.id, {
        state: "exact",
        candidate: exact,
        metres: metres(point, exact.pole),
      });
    } else if (aswPole) {
      const named = [aswPole.place.name, aswPole.place.uniqueName].some(
        (name) => nameKey(name) === nameKey(stop.name),
      );
      const train =
        stop.modes.length > 0 && stop.modes.every((mode) => mode === "rail");
      const separation = metres(point, aswPole.pole);
      if (
        named &&
        train === aswPole.place.isTrain &&
        separation <= 50 &&
        (!stop.platform ||
          !aswPole.pole.platform ||
          stop.platform === aswPole.pole.platform)
      ) {
        matches.set(stop.id, {
          state: "confident",
          candidate: aswPole,
          metres: separation,
        });
      } else {
        matches.set(stop.id, {
          state: "ambiguous",
          candidates: [aswPole],
          reason:
            "ASW-only candidate disagrees with GTFS name, mode, platform or position",
        });
      }
    } else {
      matches.set(stop.id, { state: "unmatched" });
    }
  }

  const quarantined = new Set<StopId>();
  const byPlace = new Map<StopGroupId, StopId[]>();
  const byPole = new Map<string, StopId[]>();
  const parents = new Map<StopId, Set<StopGroupId>>();
  for (const [stopId, match] of matches) {
    if (match.state !== "exact" && match.state !== "confident") continue;
    const stop = evidence.get(stopId)!.stop;
    // A matched future-dated GTFS variant can describe a move or rename not yet reflected in today's catalog.
    if (
      /_\d{6}$/.test(stop.externalId) &&
      (match.metres > 50 ||
        nameKey(stop.name) !== nameKey(match.candidate.place.name) ||
        stop.platform !== match.candidate.pole.platform)
    ) {
      quarantined.add(stopId);
      continue;
    }
    push(byPlace, match.candidate.place.id, stopId);
    if (match.state === "exact") push(byPole, match.candidate.pole.id, stopId);
    const parent = evidence.get(stopId)?.stop.parentId;
    if (parent) {
      const groups = parents.get(parent) ?? new Set();
      groups.add(match.candidate.place.id);
      parents.set(parent, groups);
    }
  }

  const comparisons = inferred.map(({ id, stopIds }): GroupComparison => {
    const matched = stopIds.map((stop) => matches.get(stop));
    const places = new Set<StopGroupId>();
    for (const match of matched) {
      if (match?.state === "exact" || match?.state === "confident")
        places.add(match.candidate.place.id);
      if (match?.state === "ambiguous")
        for (const { place } of match.candidates) places.add(place.id);
    }
    const state =
      places.size > 1 || matched.some((match) => match?.state === "ambiguous")
        ? "ambiguous"
        : places.size === 0
          ? "unmatched"
          : matched.every((match) => match?.state === "exact")
            ? "exact"
            : "confident";
    return { inferred: id, state, published: [...places].sort() };
  });

  // One inferred group can split across catalog places. Never use such a group as a routing endpoint.
  const aliases = new Map<StopId, Set<StopId>>();
  const maxAliasMetres = 25;
  const variantPlaces = new Set<StopGroupId>();
  let multiIdPoles = 0;
  let tariffVariantPoles = 0;
  let safeTariffVariantPoles = 0;
  let extraTariffRecords = 0;
  for (const [poleId, ids] of byPole) {
    if (ids.length < 2) continue;
    multiIdPoles += 1;
    const candidate = poles.get(poleId)!;
    const rows = ids.map((id) => evidence.get(id)!.stop);
    const fares = new Set(rows.map(({ fareZone }) => fareZone));
    if (fares.size > 1) {
      tariffVariantPoles += 1;
      extraTariffRecords += rows.length - 1;
      variantPlaces.add(candidate.place.id);
    }
    // Same exact published pole does not establish walking links when a stop was moved or renamed.
    let safeVariant = false;
    for (const [i, a] of rows.entries()) {
      for (const b of rows.slice(i + 1)) {
        if (
          a.platform !== b.platform ||
          nameKey(a.name) !== nameKey(b.name) ||
          metres(
            { lat: a.latitude!, lon: a.longitude! },
            { lat: b.latitude!, lon: b.longitude! },
          ) > maxAliasMetres
        )
          continue;
        if (a.fareZone !== b.fareZone) safeVariant = true;
        const left = aliases.get(a.id) ?? new Set<StopId>();
        const right = aliases.get(b.id) ?? new Set<StopId>();
        left.add(b.id);
        right.add(a.id);
        aliases.set(a.id, left);
        aliases.set(b.id, right);
      }
    }
    if (safeVariant) safeTariffVariantPoles += 1;
  }

  const coords = new Map<string, number>();
  for (const { stop } of gtfsStops) {
    if (stop.kind !== "platform" || stop.latitude === null) continue;
    const key = stop.latitude + "," + stop.longitude;
    coords.set(key, (coords.get(key) ?? 0) + 1);
  }
  const duplicates = [...coords.values()].filter((count) => count > 1);
  const names = new Map<string, number>();
  for (const place of catalog.places) {
    const key = nameKey(place.name);
    names.set(key, (names.get(key) ?? 0) + 1);
  }
  const repeatedNames = [...names.values()].filter((count) => count > 1);
  const matchedRows = [...matches.values()];
  const exactPoleCounts = new Map<string, number>();
  for (const match of matchedRows) {
    if (match.state === "exact") {
      const { id } = match.candidate.pole;
      exactPoleCounts.set(id, (exactPoleCounts.get(id) ?? 0) + 1);
    }
  }
  return {
    matches,
    comparisons,
    byPlace,
    parents,
    aliases,
    evidence,
    quarantined,
    counts: {
      gtfsRawStops: gtfsStops.length,
      inferredGroups: inferred.length,
      publishedGroups: catalog.places.length,
      publishedPoles: poles.size,
      exact: comparisons.filter(({ state }) => state === "exact").length,
      confident: comparisons.filter(({ state }) => state === "confident")
        .length,
      ambiguous: comparisons.filter(({ state }) => state === "ambiguous")
        .length,
      unmatchedGtfs: comparisons.filter(({ state }) => state === "unmatched")
        .length,
      unmatchedPublished: catalog.places.length - byPlace.size,
      quarantinedDatedRecords: quarantined.size,
      exactPoles: matchedRows.filter(({ state }) => state === "exact").length,
      ambiguousPoles: matchedRows.filter(({ state }) => state === "ambiguous")
        .length,
      groupNameDisagreements: gtfsStops.filter(({ stop }) => {
        const match = matches.get(stop.id);
        return (
          match?.state === "exact" &&
          nameKey(stop.name) !== nameKey(match.candidate.place.name)
        );
      }).length,
      platformDisagreements: gtfsStops.filter(({ stop }) => {
        const match = matches.get(stop.id);
        return (
          match?.state === "exact" &&
          stop.platform !== match.candidate.pole.platform
        );
      }).length,
      coordinatesOver50m: matchedRows.filter(
        (match) => match.state === "exact" && match.metres > 50,
      ).length,
      duplicateCoordinateSets: duplicates.length,
      extraExactCoordinateRecords: duplicates.reduce(
        (sum, n) => sum + n - 1,
        0,
      ),
      multiIdPoles: [...exactPoleCounts.values()].filter((count) => count > 1)
        .length,
      routableMultiIdPoles: multiIdPoles,
      tariffVariantPoles,
      safeTariffVariantPoles,
      extraTariffRecords,
      groupsWithTariffVariants: variantPlaces.size,
      helpersWithTPrefix: gtfsStops.filter(
        ({ stop }) => stop.externalId.startsWith("T") && !matches.has(stop.id),
      ).length,
      nonPassengerPlatformRows: gtfsStops.filter(
        ({ stop, passenger }) => stop.kind === "platform" && !passenger,
      ).length,
      duplicateNames: repeatedNames.length,
      placesWithDuplicateNames: repeatedNames.reduce((sum, n) => sum + n, 0),
    },
  };
}

export type PidNormalization = ReturnType<typeof reconcileStops>;

export function resolvePassengerStops(
  network: PidNormalization,
  id: StopGroupId | StopId,
): readonly StopId[] {
  if (id.startsWith("stop-group:"))
    return network.byPlace.get(id as StopGroupId) ?? [];
  const stop = id as StopId;
  const children = network.parents.get(stop);
  if (children) {
    return [...children].flatMap((place) =>
      (network.byPlace.get(place) ?? []).filter(
        (id) => network.evidence.get(id)?.stop.parentId === stop,
      ),
    );
  }
  if (network.quarantined.has(stop)) return [];
  const match = network.matches.get(stop);
  return match?.state === "exact" || match?.state === "confident" ? [stop] : [];
}
