import type { RouteId, StopId, TripId } from "../../transport/model";
import type { NetworkTransfer } from "../../transport/network";
import { metres, type PidNormalization } from "./normalize.ts";
import type { WalkingIndex, WalkingLink } from "./walking.ts";

export interface TransferEndpoint {
  readonly stopId: StopId;
  readonly routeId: RouteId;
  readonly tripId: TripId;
}

export interface ScheduledTransfer {
  readonly kind: "same-stop" | "same-pole" | "walk" | NetworkTransfer["policy"];
  readonly minimumSeconds: number;
  readonly rule?: NetworkTransfer;
  readonly walk?: WalkingLink;
}

const ordinaryTransferSeconds = 120;

export function createTransferIndex(
  network: PidNormalization,
  rules: readonly NetworkTransfer[],
  walking?: WalkingIndex,
) {
  const outbound = new Map<StopId, NetworkTransfer[]>();
  const linked = new Map<TripId, NetworkTransfer[]>();
  const children = new Map<StopId, StopId[]>();
  for (const [stop, evidence] of network.evidence) {
    if (!evidence.passenger || !evidence.stop.parentId) continue;
    const parent = evidence.stop.parentId;
    const members = children.get(parent) ?? [];
    members.push(stop);
    children.set(parent, members);
  }

  for (const rule of rules) {
    if (rule.fromStopId) {
      const row = outbound.get(rule.fromStopId) ?? [];
      row.push(rule);
      outbound.set(rule.fromStopId, row);
    } else if (rule.fromTripId) {
      const row = linked.get(rule.fromTripId) ?? [];
      row.push(rule);
      linked.set(rule.fromTripId, row);
    }
  }

  function scopes(id: StopId) {
    const parent = network.evidence.get(id)?.stop.parentId;
    return parent ? [id, parent] : [id];
  }

  function destinations(from: TransferEndpoint) {
    const result = new Set([
      from.stopId,
      ...(network.aliases.get(from.stopId) ?? []),
      ...(walking?.get(from.stopId)?.keys() ?? []),
    ]);
    for (const source of scopes(from.stopId)) {
      for (const rule of outbound.get(source) ?? []) {
        if (
          !rule.toStopId ||
          (rule.fromTripId && rule.fromTripId !== from.tripId) ||
          (rule.fromRouteId && rule.fromRouteId !== from.routeId) ||
          rule.policy === "prohibited" ||
          rule.policy === "stay-onboard" ||
          rule.policy === "reboard"
        )
          continue;
        result.add(rule.toStopId);
        for (const child of children.get(rule.toStopId) ?? [])
          result.add(child);
      }
    }
    return result;
  }

  function match(
    from: TransferEndpoint,
    to: TransferEndpoint,
  ): ScheduledTransfer | undefined {
    const fromScopes = scopes(from.stopId);
    const toScopes = scopes(to.stopId);
    let best = -1;
    let selected: NetworkTransfer[] = [];
    for (const rule of [
      ...fromScopes.flatMap((id) => outbound.get(id) ?? []),
      ...(linked.get(from.tripId) ?? []),
    ]) {
      if (
        (rule.toStopId && !toScopes.includes(rule.toStopId)) ||
        (rule.fromRouteId && rule.fromRouteId !== from.routeId) ||
        (rule.toRouteId && rule.toRouteId !== to.routeId) ||
        (rule.fromTripId && rule.fromTripId !== from.tripId) ||
        (rule.toTripId && rule.toTripId !== to.tripId)
      )
        continue;
      const tripRank = Number(!!rule.fromTripId) + Number(!!rule.toTripId);
      const routeRank =
        Number(!!rule.fromRouteId && !rule.fromTripId) +
        Number(!!rule.toRouteId && !rule.toTripId);
      const poleRank =
        Number(rule.fromStopId === from.stopId) +
        Number(rule.toStopId === to.stopId);
      const specificity = 9 * tripRank + 3 * routeRank + poleRank;
      if (specificity < best) continue;
      if (specificity > best) {
        best = specificity;
        selected = [];
      }
      selected.push(rule);
    }

    // Treat equally specific contradictory rules conservatively.
    if (
      selected.some(
        ({ policy }) =>
          policy === "prohibited" ||
          policy === "stay-onboard" ||
          policy === "reboard",
      )
    )
      return;
    const walk = walking?.get(from.stopId)?.get(to.stopId);
    if (selected.length) {
      const minimumSeconds = Math.max(
        ...selected.map(
          (rule) =>
            rule.minimumSeconds ??
            (rule.policy === "timed" ? 0 : ordinaryTransferSeconds),
        ),
      );
      const rule =
        selected.find(({ policy }) => policy === "timed") ?? selected[0];
      // For a documented inter-pole rule without a measured path, distance is a
      // lower bound only. A rule still needs a published time or a walk for scheduling.
      if (
        walking &&
        !walk &&
        from.stopId !== to.stopId &&
        !network.aliases.get(from.stopId)?.has(to.stopId)
      ) {
        const a = network.evidence.get(from.stopId)?.stop;
        const b = network.evidence.get(to.stopId)?.stop;
        if (
          rule.minimumSeconds === undefined ||
          a?.latitude == null ||
          a.longitude == null ||
          b?.latitude == null ||
          b.longitude == null
        )
          return;
        const floor =
          Math.ceil(
            metres(
              { lat: a.latitude, lon: a.longitude },
              { lat: b.latitude, lon: b.longitude },
            ) / 0.8,
          ) + 60;
        return {
          kind: rule.policy,
          minimumSeconds: Math.max(minimumSeconds, floor),
          rule,
        };
      }
      return {
        kind: rule.policy,
        minimumSeconds: Math.max(minimumSeconds, walk?.seconds ?? 0),
        rule,
        walk,
      };
    }
    if (walk) return { kind: "walk", minimumSeconds: walk.seconds, walk };
    if (from.stopId === to.stopId)
      return { kind: "same-stop", minimumSeconds: ordinaryTransferSeconds };
    if (network.aliases.get(from.stopId)?.has(to.stopId))
      return { kind: "same-pole", minimumSeconds: ordinaryTransferSeconds };
  }

  // Superset for pruning: retain even restricted transfers. Only match()
  // can authorize an edge in a passenger journey.
  function possibleTargets(stop: StopId) {
    const result = new Set([
      stop,
      ...(network.aliases.get(stop) ?? []),
      ...(walking?.get(stop)?.keys() ?? []),
    ]);
    for (const id of scopes(stop)) {
      for (const rule of outbound.get(id) ?? []) {
        if (!rule.toStopId) continue;
        result.add(rule.toStopId);
        for (const child of children.get(rule.toStopId) ?? [])
          result.add(child);
      }
    }
    return result;
  }
  function lowerBound(from: StopId, to: StopId) {
    const walk = walking?.get(from)?.get(to);
    if (walk) return walk.seconds;
    // A timed exception can be shorter than the ordinary same-stop buffer.
    if (linked.size || scopes(from).some((s) => outbound.has(s))) return 0;
    return ordinaryTransferSeconds;
  }
  return { destinations, match, possibleTargets, lowerBound };
}

export type TransferIndex = Pick<
  ReturnType<typeof createTransferIndex>,
  "destinations" | "match"
>;
