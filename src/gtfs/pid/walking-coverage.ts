import type { StopGroupId } from "../../transport/network";
import type { StopId } from "../../transport/model";
import type { NetworkTransfer } from "../../transport/network";
import type { PidNormalization } from "./normalize.ts";
import type { WalkingIndex } from "./walking.ts";

export function auditPidWalkingCoverage(
  network: PidNormalization,
  walking: WalkingIndex,
  transfers: readonly NetworkTransfer[],
  available: (id: StopId) => boolean = () => true,
) {
  const members = new Map<
    StopId,
    { place: StopGroupId; pole: string; lines: readonly string[] }
  >();
  for (const [place, ids] of network.byPlace) {
    for (const id of ids) {
      if (!available(id)) continue;
      const match = network.matches.get(id);
      if (match?.state === "exact" || match?.state === "confident") {
        members.set(id, {
          place,
          pole: match.candidate.pole.id,
          lines: match.candidate.pole.lines
            .filter(({ type }) => type !== "train")
            .map(({ type, name }) => type + ":" + name),
        });
      }
    }
  }
  const activePlaces = new Set([...members.values()].map(({ place }) => place));
  const eligible = new Set<StopGroupId>();
  for (const [place, ids] of network.byPlace) {
    const references = ids.flatMap((id) => members.get(id) ?? []);
    if (
      new Set(references.map(({ pole }) => pole)).size > 1 &&
      new Set(references.flatMap(({ lines }) => lines)).size > 1
    )
      eligible.add(place);
  }
  const explicitStops = new Set<StopId>();
  const verifiedPoles = new Set<string>();
  const stationPoles = new Set<string>();
  const covered = new Set<StopGroupId>();
  let edges = 0;
  let estimatedEdges = 0;
  let inaccessibleEdges = 0;
  let supportedEdges = 0;
  for (const rule of transfers) {
    if (
      rule.policy === "prohibited" ||
      rule.policy === "reboard" ||
      rule.policy === "stay-onboard"
    )
      continue;
    if (rule.fromStopId && members.has(rule.fromStopId))
      explicitStops.add(rule.fromStopId);
    if (rule.toStopId && members.has(rule.toStopId))
      explicitStops.add(rule.toStopId);
  }
  for (const links of walking.values()) {
    for (const edge of links.values()) {
      const a = members.get(edge.from);
      const b = members.get(edge.to);
      if (!a || !b || a.pole === b.pole) continue;
      edges++;
      if (edge.confidence === "estimated") estimatedEdges++;
      if (edge.accessibility === "inaccessible") inaccessibleEdges++;
      if (edge.accessibility === "supported") supportedEdges++;
      if (edge.kinds.includes("gtfs-pathway")) {
        explicitStops.add(edge.from);
        explicitStops.add(edge.to);
        stationPoles.add(a.pole);
        stationPoles.add(b.pole);
      }
      verifiedPoles.add(a.pole);
      verifiedPoles.add(b.pole);
      covered.add(a.place);
      covered.add(b.place);
    }
  }
  const groupsWithWalking = [...covered].filter((place) =>
    eligible.has(place),
  ).length;
  return {
    activePlaces: activePlaces.size,
    likelyTransferGroups: eligible.size,
    groupsWithWalking,
    likelyTransferCoveragePercent: eligible.size
      ? (groupsWithWalking / eligible.size) * 100
      : 0,
    groupsWithoutValidatedWalking: activePlaces.size - covered.size,
    groupsWithAnyValidatedWalking: covered.size,
    stopsWithExplicitData: explicitStops.size,
    polesThroughVerifiedStationStructure: stationPoles.size,
    conservativeGeographicFallbackStops: 0,
    traversablePoles: verifiedPoles.size,
    edges,
    estimatedEdges,
    inaccessibleEdges,
    supportedEdges,
    unknownAccessibilityEdges: edges - inaccessibleEdges - supportedEdges,
  };
}
