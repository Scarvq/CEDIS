# Journey search engine

> Fiktivní demonstrační data. Nejde o skutečný odjezd ani o provozovanou dopravu.

Phase 4 adds a standalone, registry-backed timetable search. It reads stops, routes, ordered trip calls, transfer rules, and provenance through [ITransportDataProvider](../src/providers/types.ts). The public [JourneySearchEngine](../src/search/index.ts) creates a closed `ProviderRegistry` from its optional provider ID and calendar. The routing core's direct provider parameter is internal and allows controlled fixtures in tests. The approved planner continues to use its separate Boroluh/Jasanov presentation examples.

## Public contract

`JourneySearchEngine.search(query: SearchQuery): Promise<readonly JourneyConnection[]>` uses the [request and result types](../src/search/types.ts).

| Request field            | Behavior                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fromStopId`, `toStopId` | Distinct, existing stop IDs with the canonical `stop:` prefix                                                                                                 |
| `serviceDate`            | `YYYY-MM-DD` validated by the provider's service calendar                                                                                                     |
| `departureFromMinutes`   | Inclusive integer from 0 through 1,439 in Prague local time                                                                                                   |
| `maxTransfers`           | Defaults to **2**. Zero searches direct rides only. The value must be a nonnegative safe integer                                                              |
| `maxResults`             | Defaults to **5**. Values outside the integer range **1–20** are rejected                                                                                     |
| `allowedModes`           | Supports `rail`, `bus`, and `tram`. Omission allows all three. An empty array allows none and returns an empty list after validating the request and calendar |

Each connection has an opaque deterministic ID derived from provider ID, service date, and ordered trip IDs and call indices. It includes origin, destination, service date, departure, arrival, duration from first boarding to final arrival, transfer count, ordered legs and transfers, and fictional source metadata. A leg includes its mode, route ID and line code, trip ID, boarding and alighting events, and canonical intermediate stop calls. A transfer includes the shared stop, both trip IDs, arrival and connecting departure, actual wait, and required minimum. The whole response serializes to JSON.

An excluded service weekday, a valid late query after the final departure, or a route with no feasible journey produces `[]`. Invalid input raises `JourneySearchError` with a stable code. Unknown, disabled, or disallowed provider selections at construction keep their existing `TransportProviderError` codes. Unexpected provider reads map to `PROVIDER_UNAVAILABLE` with a fixed public message. Inconsistent timetable records, stop sequences, transfer rules or provenance raise `INVALID_PROVIDER_DATA`.

## Search and pruning

1. Read the requested service day. Index its boardable calls per stop and sort by departure time, trip ID, then call index. A candidate trip must belong to the service date and start at or after 05:00 and end by 22:00. Terminal-only calls are excluded from boarding.
2. Expand in rounds by ride count. A boarding can reach any later call on its trip. A continuous ride includes every intermediate call and counts as one leg.
3. For a change of vehicle, use the exact stop-and-mode-pair rule when present and the provider's same-stop default otherwise. A change requires a rule and an actual wait of at least the required minimum. The canonical Nový Brod, nádraží rule accepts six minutes and rejects five. Eligibility describes the scheduled connection.
4. Keep the sequence of visited stops, including intermediate calls, and rides already taken. A candidate cannot revisit a stop or reboard an already-used trip. A loop-free journey can have no more rides than the number of stops minus one, which bounds the effective transfer limit.
5. Keep the nondominated destination journeys. Rank them by earliest arrival, fewest transfers, shortest duration, earliest departure, then stable ID in ordinal order. Apply the result limit after ranking.

A completed journey dominates another if it arrives no later, uses no more transfers, and has no longer duration, with at least one strict improvement. When all three metrics match, retain the stable-ID winner. A later-departing journey with the same arrival and fewer minutes aboard and waiting can therefore replace an earlier departure.

Earlier intermediate arrival alone never prunes another state. The engine prunes a state only when a completed result already beats the optimistic continuation, which must add a transfer and a positive ride. The bound uses the fixed initial departure and either the current arrival or a candidate boarding time. At a given stop, once that bound excludes a boarding, its later sorted boardings can also be skipped. The rule preserves later-starting and different-history paths when they can still improve the result.

A deterministic guard caps inspected boardings and onward calls at 250,000 per search. Exceeding it raises `SEARCH_LIMIT_EXCEEDED`. The engine returns complete results or a typed error. The guard covers unusually dense timetables beyond the size of the current demo network.

## Verified canonical journeys

All three were calculated through the public registry-backed engine for 2027-02-08, ready at 08:00.

| Case             | Calculated itinerary                                                              | Transfer            | Duration |
| ---------------- | --------------------------------------------------------------------------------- | ------------------- | -------: |
| A · Rail only    | R-101 Hrádek 08:04 → Nový Brod 08:19. R-301 Nový Brod 08:30 → Lhotice 08:51.      | 11 min at Nový Brod |   47 min |
| B · Rail to tram | R-502 Staré Údolí 08:02 → Nový Brod 08:27. T-1 Nový Brod 08:35 → nemocnice 08:42. | 8 min at Nový Brod  |   40 min |
| C · Through bus  | B-24 Javorov 08:06 → Nový Brod 08:34/08:36 → Velín, hostinec 08:57.               | Zero                |   51 min |

## Measured latency

Run `node tests/search/measure-latency.mjs` from the repository. Measurements include the search and Phase 2 timetable materialization through the registry, with 10 warmups and 50 sequential samples per case. The recorded run used Windows, Node 24.15.0, and an AMD Ryzen 7 7445HS. Module startup is outside the timed samples.

| Query                                              |     p50 |      p95 |
| -------------------------------------------------- | ------: | -------: |
| A                                                  | 4.88 ms |  7.59 ms |
| B                                                  | 6.16 ms | 11.82 ms |
| C                                                  | 4.57 ms |  7.60 ms |
| Hrádek → sídliště at opening, up to four transfers | 5.24 ms | 11.79 ms |
| After the last hospital boarding                   | 5.80 ms |  7.37 ms |

The initial opening-time sweep hit the work guard for five of 240 ordered stop pairs at a 14-transfer limit. After adding the boarding-time bound, all 240 returned connections at 05:00 with that limit. The final sweep measured 8.94 ms p95 and an 11.29 ms maximum.

## Scope limits

The engine searches one Prague-local service date and scheduled boardings at the same stop for transfers. Overnight trips, cross-stop walking, live delay and occupancy, fares, and platform assignments require additional modeling. Transfer feasibility uses the provider's scheduled times and rules.
