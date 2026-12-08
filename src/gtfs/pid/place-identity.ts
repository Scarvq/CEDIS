import { createHash } from "node:crypto";
import type { StopGroupId } from "../../transport/network";
import type { CatalogPlace, PidStopCatalog } from "./catalog.ts";

export interface PlaceIdentity {
  readonly id: StopGroupId;
  readonly poles: readonly string[];
  readonly name: string;
  readonly isTrain: boolean;
  readonly retired?: true;
}

export function assignPlaceIds(
  catalog: PidStopCatalog,
  previous: readonly PlaceIdentity[] = [],
) {
  const priorByPole = new Map<string, PlaceIdentity[]>();
  for (const old of previous) {
    if (old.retired) continue;
    for (const pole of old.poles) {
      const entries = priorByPole.get(pole) ?? [];
      entries.push(old);
      priorByPole.set(pole, entries);
    }
  }

  const successors = new Map<StopGroupId, number>();
  const places = catalog.places.map((place) => {
    const poles = place.poles.map(({ id }) => id).sort();
    const matches = [
      ...new Set(poles.flatMap((id) => priorByPole.get(id) ?? [])),
    ];
    for (const match of matches)
      successors.set(match.id, (successors.get(match.id) ?? 0) + 1);
    return { place, poles, matches };
  });
  const used = new Set(previous.map(({ id }) => id));
  const live = new Set<StopGroupId>();
  const present: PlaceIdentity[] = [];
  const conflicts: { place: string; related: StopGroupId[] }[] = [];
  const added: StopGroupId[] = [];
  const renamed: { id: StopGroupId; from: string; to: string }[] = [];

  const normalized = places.map(({ place, poles, matches }): CatalogPlace => {
    const candidate = matches[0];
    const prior =
      matches.length === 1 &&
      successors.get(candidate.id) === 1 &&
      candidate.isTrain === place.isTrain
        ? candidate
        : undefined;
    let id = prior?.id;
    if (!id) {
      const hash = createHash("sha256")
        .update(poles.join("|"))
        .digest("hex")
        .slice(0, 24);
      let attempt = 0;
      do {
        id = `stop-group:pid:place:${hash}${attempt ? "-" + attempt : ""}`;
        attempt++;
      } while (used.has(id));
      added.push(id);
      if (matches.length)
        conflicts.push({
          place: place.uniqueName,
          related: matches.map(({ id }) => id),
        });
    } else if (prior && prior.name !== place.uniqueName) {
      renamed.push({ id, from: prior.name, to: place.uniqueName });
    }
    used.add(id);
    live.add(id);
    present.push({ id, poles, name: place.uniqueName, isTrain: place.isTrain });
    return { ...place, id };
  });

  // Preserve unseen records for return on a later publication. Split/merge predecessors remain retired.
  const missing = previous
    .filter(({ id }) => !live.has(id))
    .map((old): PlaceIdentity =>
      successors.has(old.id) ? { ...old, retired: true } : old,
    );
  return {
    catalog: { ...catalog, places: normalized },
    identities: [...present, ...missing],
    changes: {
      added,
      renamed,
      missing: missing.filter(({ retired }) => !retired).map(({ id }) => id),
      conflicts,
    },
  };
}
