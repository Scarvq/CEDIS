import type { StopId, TransferRule, TransportMode } from "../transport/model";
import { JourneySearchError } from "./errors";

function modePair(
  stop: StopId,
  fromMode: TransportMode,
  toMode: TransportMode,
): string {
  return `${stop}:${fromMode}:${toMode}`;
}

export function indexTransferRules(rules: readonly TransferRule[]) {
  let sameStopMinimum: number | undefined;
  const byModePair = new Map<string, number>();

  for (const { scope, minimumMinutes } of rules) {
    if (!Number.isSafeInteger(minimumMinutes) || minimumMinutes < 0) {
      throw new JourneySearchError("INVALID_PROVIDER_DATA");
    }

    if (scope.kind === "same-stop-default") {
      if (sameStopMinimum !== undefined)
        throw new JourneySearchError("INVALID_PROVIDER_DATA");
      sameStopMinimum = minimumMinutes;
    } else {
      const key = modePair(scope.stopId, scope.fromMode, scope.toMode);
      if (byModePair.has(key))
        throw new JourneySearchError("INVALID_PROVIDER_DATA");
      byModePair.set(key, minimumMinutes);
    }
  }

  return (
    stop: StopId,
    fromMode: TransportMode,
    toMode: TransportMode,
  ): number | undefined =>
    byModePair.get(modePair(stop, fromMode, toMode)) ?? sameStopMinimum;
}
