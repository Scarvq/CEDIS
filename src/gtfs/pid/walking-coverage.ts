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

export function auditPassengerWalking(
  network: PidNormalization,
  walking: WalkingIndex,
  available: (id: StopId) => boolean,
  covered: (point: readonly [number, number]) => boolean,
) {
  type Group = {
    modes: Set<string>;
    lines: Set<string>;
    poles: Set<string>;
    local: boolean;
    prague: boolean;
  };
  const roles = new Map<
    StopId,
    { place: StopGroupId; pole: string; lines: Set<string> }
  >();
  const groups = new Map<StopGroupId, Group>();
  for (const [stop, match] of network.matches) {
    if (
      (match.state !== "exact" && match.state !== "confident") ||
      !available(stop)
    )
      continue;
    const { place, pole } = match.candidate;
    const lines = pole.lines.filter(({ type }) => type !== "train");
    const local = covered([pole.lon, pole.lat]);
    const group = groups.get(place.id) ?? {
      modes: new Set<string>(),
      lines: new Set<string>(),
      poles: new Set<string>(),
      local: false,
      prague: place.municipality === "Praha",
    };
    const services = new Set(lines.map(({ type, name }) => type + ":" + name));
    for (const { type } of lines) group.modes.add(type);
    for (const service of services) group.lines.add(service);
    group.poles.add(pole.id);
    group.local ||= local;
    groups.set(place.id, group);
    roles.set(stop, { place: place.id, pole: pole.id, lines: services });
  }
  const likely = new Set(
    [...groups].flatMap(([place, group]) =>
      group.poles.size > 1 && group.lines.size > 1 ? [place] : [],
    ),
  );
  const served = new Set<StopGroupId>();
  let usefulLinks = 0;
  let crossModeLinks = 0;
  for (const links of walking.values()) {
    for (const link of links.values()) {
      const a = roles.get(link.from);
      const b = roles.get(link.to);
      if (
        !a ||
        !b ||
        a.pole === b.pole ||
        ![...a.lines].some((line) =>
          [...b.lines].some((other) => other !== line),
        )
      )
        continue;
      usefulLinks++;
      if (
        [...a.lines].some((line) =>
          [...b.lines].some(
            (other) => line.split(":")[0] !== other.split(":")[0],
          ),
        )
      )
        crossModeLinks++;
      served.add(a.place);
      served.add(b.place);
    }
  }
  const localLikely = [...likely].filter((place) => groups.get(place)?.local);
  const localMultimodal = localLikely.filter(
    (place) => groups.get(place)!.modes.size > 1,
  );
  return {
    networkLikely: likely.size,
    networkLikelyUseful: [...likely].filter((place) => served.has(place))
      .length,
    extractLikely: localLikely.length,
    extractLikelyUseful: localLikely.filter((place) => served.has(place))
      .length,
    extractMultimodal: localMultimodal.length,
    extractMultimodalUseful: localMultimodal.filter((place) =>
      served.has(place),
    ).length,
    outsidePragueMultiPoleSingleLine: [...groups.values()].filter(
      (group) =>
        !group.prague && group.poles.size > 1 && group.lines.size === 1,
    ).length,
    usefulLinks,
    crossModeLinks,
  };
}
