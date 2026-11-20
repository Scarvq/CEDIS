import type {
  ITransportDataProvider,
  TransportSourceInfo,
} from "../providers/types";
import type { StopId, TransportMode } from "../transport/model";
import {
  compareJourneys,
  continuationIsDominated,
  retainJourney,
} from "./dominance";
import { JourneySearchError } from "./errors";
import { loadTimetable, type Boarding } from "./timetable";
import type { JourneyConnection, JourneyTransfer, SearchQuery } from "./types";

const supportedModes: readonly TransportMode[] = ["rail", "bus", "tram"];
const maxWork = 250_000;

interface Ride {
  readonly boarding: Boarding;
  readonly alightIndex: number;
  readonly arrival: number;
  readonly transfer?: JourneyTransfer;
}

interface SearchState {
  readonly stopId: StopId;
  readonly time: number;
  readonly rides: readonly Ride[];
  readonly visited: ReadonlySet<StopId>;
}

function validateQuery(query: SearchQuery) {
  if (!query || typeof query !== "object" || Array.isArray(query)) {
    throw new JourneySearchError("INVALID_QUERY");
  }
  for (const id of [query.fromStopId, query.toStopId]) {
    if (
      typeof id !== "string" ||
      !id.startsWith("stop:") ||
      id.length === 5 ||
      /\s/.test(id)
    ) {
      throw new JourneySearchError("INVALID_STOP_ID");
    }
  }
  if (query.fromStopId === query.toStopId)
    throw new JourneySearchError("SAME_STOP");
  if (
    typeof query.serviceDate !== "string" ||
    query.serviceDate.length !== 10 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(query.serviceDate)
  ) {
    throw new JourneySearchError("INVALID_SERVICE_DATE");
  }
  if (
    !Number.isInteger(query.departureFromMinutes) ||
    query.departureFromMinutes < 0 ||
    query.departureFromMinutes >= 24 * 60
  ) {
    throw new JourneySearchError("INVALID_DEPARTURE_TIME");
  }

  const maxTransfers =
    query.maxTransfers === undefined ? 2 : query.maxTransfers;
  const maxResults = query.maxResults === undefined ? 5 : query.maxResults;
  if (!Number.isSafeInteger(maxTransfers) || maxTransfers < 0) {
    throw new JourneySearchError("INVALID_TRANSFER_LIMIT");
  }
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 20) {
    throw new JourneySearchError("INVALID_RESULT_LIMIT");
  }

  const modes =
    query.allowedModes === undefined ? supportedModes : query.allowedModes;
  if (
    !Array.isArray(modes) ||
    [...modes].some((mode) => !supportedModes.includes(mode))
  ) {
    throw new JourneySearchError("INVALID_MODE");
  }
  return {
    maxTransfers,
    maxResults,
    allowedModes: new Set<TransportMode>(modes),
  };
}

function lowerBound(boardings: readonly Boarding[], time: number): number {
  let first = 0;
  let end = boardings.length;
  while (first < end) {
    const middle = Math.floor((first + end) / 2);
    if (boardings[middle].departure < time) first = middle + 1;
    else end = middle;
  }
  return first;
}

function connection(
  query: SearchQuery,
  rides: readonly Ride[],
  source: TransportSourceInfo,
): JourneyConnection {
  const first = rides[0].boarding;
  const { arrival } = rides[rides.length - 1];
  const serviceDate = first.trip.serviceDate;
  const segments = rides.map(({ boarding, alightIndex }) => [
    boarding.trip.id,
    boarding.index,
    alightIndex,
  ]);

  return {
    id: `journey:${JSON.stringify([source.providerId, serviceDate, segments])}`,
    fromStopId: query.fromStopId,
    toStopId: query.toStopId,
    serviceDate,
    departure: first.departure,
    arrival,
    durationMinutes: arrival - first.departure,
    transferCount: rides.length - 1,
    legs: rides.map(({ boarding, alightIndex, arrival }) => ({
      mode: boarding.route.service.mode,
      routeId: boarding.route.id,
      lineCode: boarding.route.lineCode,
      tripId: boarding.trip.id,
      boarding: {
        stopId: boarding.trip.stopTimes[boarding.index].stopId,
        departure: boarding.departure,
      },
      alighting: {
        stopId: boarding.trip.stopTimes[alightIndex].stopId,
        arrival,
      },
      intermediateStops: boarding.trip.stopTimes.slice(
        boarding.index + 1,
        alightIndex,
      ),
    })),
    transfers: rides.flatMap(({ transfer }) => (transfer ? [transfer] : [])),
    fictional: true,
    source,
    provenance: first.trip.provenance,
  };
}

/** Internal routing core. Tests may inject a provider here; applications use the registry-backed class. */
export async function searchWithProvider(
  provider: ITransportDataProvider,
  input: SearchQuery,
): Promise<readonly JourneyConnection[]> {
  const { maxTransfers, maxResults, allowedModes } = validateQuery(input);
  const query = { ...input };
  const { source, stopCount, boardings, minimumTransfer } = await loadTimetable(
    provider,
    query,
    allowedModes,
  );

  // A loop-free leg must visit at least one new stop.
  const maxLegs = Math.min(maxTransfers + 1, stopCount - 1);
  const frontier: JourneyConnection[] = [];
  let examined = 0;
  const examine = () => {
    if (++examined > maxWork)
      throw new JourneySearchError("SEARCH_LIMIT_EXCEEDED");
  };
  let states: SearchState[] = [
    {
      stopId: query.fromStopId,
      time: query.departureFromMinutes,
      rides: [],
      visited: new Set([query.fromStopId]),
    },
  ];

  while (states.length > 0) {
    const next: SearchState[] = [];
    for (const state of states) {
      const firstDeparture = state.rides[0]?.boarding.departure;
      if (
        firstDeparture !== undefined &&
        continuationIsDominated(
          frontier,
          state.time,
          firstDeparture,
          state.rides.length,
        )
      )
        continue;

      const candidates = boardings.get(state.stopId) ?? [];
      const previous = state.rides.at(-1);
      for (
        let index = lowerBound(candidates, state.time);
        index < candidates.length;
        index++
      ) {
        examine();
        const boarding = candidates[index];
        // At this stop the boarding times only get later. With a fixed first
        // departure, a dominated boarding also rules out the remaining calls.
        if (
          firstDeparture !== undefined &&
          continuationIsDominated(
            frontier,
            boarding.departure,
            firstDeparture,
            state.rides.length,
          )
        )
          break;
        let transfer: JourneyTransfer | undefined;
        if (previous) {
          if (
            state.rides.some(
              (ride) => ride.boarding.trip.id === boarding.trip.id,
            )
          )
            continue;
          const minimumMinutes = minimumTransfer(
            state.stopId,
            previous.boarding.route.service.mode,
            boarding.route.service.mode,
          );
          const waitMinutes = boarding.departure - state.time;
          if (minimumMinutes === undefined || waitMinutes < minimumMinutes)
            continue;
          transfer = {
            stopId: state.stopId,
            arrival: state.time,
            departure: boarding.departure,
            waitMinutes,
            minimumMinutes,
            fromTripId: previous.boarding.trip.id,
            toTripId: boarding.trip.id,
          };
        }

        const visited = new Set(state.visited);
        for (
          let alightIndex = boarding.index + 1;
          alightIndex < boarding.trip.stopTimes.length;
          alightIndex++
        ) {
          examine();
          const { stopId, arrival } = boarding.trip.stopTimes[alightIndex];
          if (visited.has(stopId)) break;
          visited.add(stopId);
          if (arrival === null) continue;

          const rides = [
            ...state.rides,
            { boarding, alightIndex, arrival, transfer },
          ];
          if (stopId === query.toStopId) {
            retainJourney(frontier, connection(query, rides, source));
            break;
          }

          if (
            rides.length < maxLegs &&
            boardings.has(stopId) &&
            !continuationIsDominated(
              frontier,
              arrival,
              firstDeparture ?? boarding.departure,
              rides.length,
            )
          ) {
            next.push({
              stopId,
              time: arrival,
              rides,
              visited: new Set(visited),
            });
          }
        }
      }
    }
    states = next;
  }

  return frontier.sort(compareJourneys).slice(0, maxResults);
}
