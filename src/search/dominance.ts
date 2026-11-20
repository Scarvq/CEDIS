import type { JourneyConnection } from "./types";

export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareJourneys(
  a: JourneyConnection,
  b: JourneyConnection,
): number {
  return (
    a.arrival - b.arrival ||
    a.transferCount - b.transferCount ||
    a.durationMinutes - b.durationMinutes ||
    a.departure - b.departure ||
    compareIds(a.id, b.id)
  );
}

function dominates(a: JourneyConnection, b: JourneyConnection): boolean {
  return (
    a.arrival <= b.arrival &&
    a.transferCount <= b.transferCount &&
    a.durationMinutes <= b.durationMinutes &&
    compareJourneys(a, b) <= 0
  );
}

export function retainJourney(
  frontier: JourneyConnection[],
  candidate: JourneyConnection,
): void {
  if (frontier.some((journey) => dominates(journey, candidate))) return;

  for (let index = frontier.length - 1; index >= 0; index--) {
    if (dominates(candidate, frontier[index])) frontier.splice(index, 1);
  }
  frontier.push(candidate);
}

export function continuationIsDominated(
  frontier: readonly JourneyConnection[],
  arrivalAtStop: number,
  firstDeparture: number,
  transfersAfterNextBoarding: number,
): boolean {
  // Every continuation must add a transfer and a strictly positive ride.
  return frontier.some(
    (journey) =>
      journey.arrival <= arrivalAtStop &&
      journey.transferCount <= transfersAfterNextBoarding &&
      journey.durationMinutes <= arrivalAtStop - firstDeparture,
  );
}
