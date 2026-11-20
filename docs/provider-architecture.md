# Transport provider architecture

> Fiktivní demonstrační data. Nejde o skutečný odjezd ani o provozovanou dopravu.

The provider layer is a server-side data boundary built on the [canonical Phase 2 timetable](demo-region.md). Future consumers use the order Frontend → Validated API → Journey Search Engine → Provider Registry → Transport Provider. Provider queries return normalized data for a single service date. The Boroluh and Jasanov presentation examples stay in the existing planner fixture.

## Contract and demo provider

[ITransportDataProvider](../src/providers/types.ts) exposes asynchronous region, stop, route, trip, departure, and transfer-rule queries. Source metadata and the status flags are synchronous. Trips include an ordered `stopTimes` array, with the canonical arrival and departure minutes retained at intermediate stops. Source and region metadata identify the provider, fictional region, source version, and documentation. Queries return detached records and arrays with readonly TypeScript types.

`CedisDemoProvider` uses the Phase 2 materializer and its Prague-local calendar. Callers can supply a Phase 2 `ServiceCalendar` to the provider or registry constructor. The provider snapshots that calendar. The default uses the rolling calendar, and repeated queries for the same date within that window return identical data. Stops, routes, trips, stop times, departures, and transfer rules retain `source:cedis-demo` provenance.

```ts
import { ProviderRegistry } from "../src/providers";
import { createDemoCalendar } from "../src/transport/demo/materialize";

const registry = new ProviderRegistry(
  createDemoCalendar({ startDate: "2027-02-08", endDate: "2027-02-08" }),
);
const provider = registry.getProvider();
const trips = await provider.getTrips("2027-02-08");
const departures = await provider.getDeparturesFromStop(
  "stop:NBN",
  "2027-02-08",
  510,
  4,
);
```

A service date is a Gregorian `YYYY-MM-DD` string in the configured calendar range. An invalid or out-of-range date raises `INVALID_SERVICE_DATE`. An excluded weekday within the range produces an empty timetable. Stop and route IDs require the matching prefix and a nonempty suffix with no whitespace. Malformed IDs raise `INVALID_QUERY_PARAMETERS`. Well-formed unknown IDs return `undefined` from direct lookups and empty arrays from filtered queries. Dated queries validate the date even for unknown IDs.

### Departures

A departure is a boardable call. Terminal-only arrivals carry a `null` departure in the canonical timetable and are excluded from departure lists. `fromMinutes` is an inclusive integer from 0 through 1,439, measured from local midnight. `limit` is a positive safe integer. Invalid query numbers raise `INVALID_QUERY_PARAMETERS`. Results are sorted by departure minute and then by canonical stop-time ID in ordinal order. The limit is applied after sorting. Valid queries with no matches return `[]`.

Each departure retains its stop-time ID, trip ID, route ID, stop ID, service date, sequence, arrival, departure, and provenance. Platform assignments and commercial or operational fields such as fares, occupancy, and delays are outside the timetable contract.

## Registry policy

`ProviderRegistry` constructs its own fixed map of exact string IDs. It accepts provider IDs through `getProvider(providerId?)`, with `cedis-demo` selected when the ID is omitted. An explicit unknown ID fails. Registry selection checks enabled state and fictional status, then requires exact identity with the registry-owned demo instance. Metadata and status labels alone cannot authorize an adapter. The registry freezes its owned provider objects and has no registration mechanism or environment-controlled selection. A rejected selection raises a typed error and never falls back.

| Condition                                                                         | Error code                 |
| --------------------------------------------------------------------------------- | -------------------------- |
| Unknown ID, caller-supplied provider object, or instance outside the V1 allowlist | `UNKNOWN_PROVIDER`         |
| A recognized provider is disabled                                                 | `PROVIDER_DISABLED`        |
| An enabled adapter reports real data                                              | `REAL_PROVIDER_REJECTED`   |
| Invalid or out-of-range service date                                              | `INVALID_SERVICE_DATE`     |
| Malformed ID or invalid departure parameters                                      | `INVALID_QUERY_PARAMETERS` |
| Unexpected timetable failure                                                      | `PROVIDER_UNAVAILABLE`     |
| Blocked integration operation                                                     | `INTEGRATION_BLOCKED`      |

Errors are instances of `TransportProviderError` with stable codes and fixed messages. The original cause of a timetable failure is available to server-side diagnostics. Future API responses should expose only the public code and message.

## Disabled integrations

`PidProvider` and `IdsokProvider` expose reserved source metadata and report `isEnabled() === false`. Data methods reject with `PROVIDER_DISABLED` before reading any timetable or network resource. Before activation, each integration requires separate legal, licensing, attribution, and data-freshness review. Licensing and attribution fields are reserved for reviewed source metadata.

`otpIntegrationBoundary.isAvailable()` returns `false`, and its reserved `connect()` operation rejects with `INTEGRATION_BLOCKED`. This boundary documents the future OpenTripPlanner option. It ships with neither an OTP runtime nor an API client.
