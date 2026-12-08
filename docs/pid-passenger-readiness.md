# PID passenger launch readiness

The internal PID passenger provider handles scheduled trips, including up to three transfers. The CEDIS application keeps its existing Demo Region registry, UI, API and map. The December 6 and 8 source data remain local and ignored by Git.

## Stable place and platform identity

Each published place receives a provider-scoped ID derived at first issuance from its sorted set of published pole IDs. The identity ledger stores the ID and pole evidence independently of the current name and coordinates. A one-to-one overlap preserves the ID across renames, moved poles, added or removed platforms, tariff variants and temporarily missing places. Without surviving pole evidence, or when the overlap is a split or merge, the catalog receives new IDs and the predecessor IDs are retired rather than redirected to the wrong place. The update report records those relationships. The published pole ID identifies the physical boarding point. Individual GTFS IDs still identify timetable calls and tariff or dated variants.

## Service-date validity

For PID records with a dated suffix, the suffix is the effective GTFS service date. A matching successor closes the previous record's interval. A relocated or renamed dated record that conflicts with the paired catalog remains unavailable. When a later synchronized GTFS/catalog pair confirms it, that pair can use it from the effective date. Readers can use the retained previous pair for earlier dates. The folder's latest timestamp does not override the paired publication date.

The current router uses one paired catalog for a journey. It rejects a query at the opening boundary if an earlier service day can still overlap, instead of silently omitting those departures. An older copy is available to the date-based reader, but the router does not stitch two different paired catalogs into one journey. Detours or temporary relocations without a dated relationship or matching official evidence remain outside the guaranteed search coverage. Prague GTFS service dates and DST handling remain in effect. [PID open-data documentation](https://pid.cz/o-systemu/opendata/)

## Pedestrian links and station checks

PID publishes directed GTFS pathways through some metro stations. The qualifier retains 1,532 pathway rows from each official December input. CEDIS composes those paths through their published waypoints and boarding areas. A published traversal time is checked against a conservative timing floor. Where a published path lacks time, its component-specific minimum and coordinates, if present, bound an estimate. A boarding-area attachment costs 30 seconds. Every complete transfer adds 60 seconds and has a 120-second minimum.

The QA graph also uses 11 individually checked foot routes from named entrances to specific poles and one terminal pole-to-pole route. A street segment requires explicit direction, both endpoint snaps within 15 m, unchanged endpoints within 5 m, a routed distance no longer than 300 m, and dated evidence. It uses 0.8 m/s with additional time for the snapped offsets and a 60-second street buffer. Proximity, shared names and station membership never create a street edge. Street links expire on the evidence deadline. The route origin, destination, policy, evidence, estimated seconds and confidence are recorded. The system leaves accessibility unknown. The QA evidence is local and is supplied explicitly to the probe. No passenger request calls the public foot-routing service. [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · [FOSSGIS pedestrian routing](https://routing.openstreetmap.de/about.html) · [Correct the map](https://www.openstreetmap.org/fixthemap)

| Interchange        | Directed links in audited graph | Verified topology                                                                                      |
| ------------------ | ------------------------------: | ------------------------------------------------------------------------------------------------------ |
| Můstek             |                              14 | 12 platform-to-platform links across Metro A/B and within lines, plus 2 toward a specific surface pole |
| Muzeum             |                              14 | 12 platform links across A/C and within lines, plus 2 toward a surface pole                            |
| Nádraží Veleslavín |                               8 | 2 Metro A direction links and 6 toward specific tram and trolleybus poles                              |
| Anděl              |                               8 | 2 Metro B direction links and 6 toward distinct tram/bus poles                                         |
| Černý Most         |                               6 | 2 Metro B direction links and 4 regional-terminal links                                                |

Explicit GTFS transfer rules retain priority. Prohibitions are enforced. For a distinct-pole rule without a measured path, the probe requires a published minimum and applies a conservative physical lower bound. Maximum guaranteed waiting remains metadata. The router uses the published schedule and does not simulate holds. These are dataset checks. There was no physical station survey, lift accessibility assessment, or verification of temporary closures.

## Multi-leg search

The router indexes departures by exact platform, binary-searches the earliest candidate departure, and expands at most four transit legs. It checks the pickup and drop-off rules and stop validity on each actual trip, keeps the incoming trip identity for transfer rules, prunes by earliest feasible arrival, and caps an individual connection wait at 45 minutes. It excludes repeated trip instances and return transfers at already visited places. Score combines arrival, transfer count, walking and waiting, with later departure as the final tie-break for equivalent options. Each frontier keeps at most three distinct travel histories per incoming trip and stop. This is a bounded scheduled search. Unusual itineraries can require wider margins or more histories.

## Local qualification and provider health

```sh
pnpm pid:passenger download
pnpm pid:passenger qualify SNAPSHOT_ID CATALOG_DIRECTORY
pnpm pid:passenger activate SNAPSHOT_ID
pnpm pid:passenger health
pnpm pid:passenger rollback
```

Downloading and importing produces a candidate. Qualification verifies the GTFS archive digest against the validated SQLite import, validates the paired catalog and pathways, requires synchronized publication dates, compares route and stop changes, and rejects count changes above 25% in places, routes, or trips. Candidate files remain separate. Activation checks the candidate was compared against the still-active pair, then atomically replaces the local pointer. A single-writer lock guards changes. A validated active pair stays available during an update. Missing, invalid and out-of-coverage pairs fail closed. Rollback restores the retained known-good pair and is visible in health. The API does not silently select a candidate. If the machine exits during an update, verify that the process is gone before removing a stale local lock.

The actual December 6 → December 8 comparison found 4 added and 4 removed passenger places, no observed renames or overlaps needing a new identity, and 5 changed route records. Eight rollback/reactivation cycles succeeded. The newer qualified pair is selected for internal tools only. Basic scope checks continue excluding PID rail from stop search, journeys, departures, and transport geometry.

## Real December 8 routing suite

All 14 probes and 23 legs were checked against raw SQLite calls, service calendars and published endpoint poles. A leg records its headsign, exact poles, platforms, service date, times and intermediate calls. Walking duration fits the scheduled transfer interval in each reported result.

| Probe                      | Lines            | Prague-local departure → arrival        |
| -------------------------- | ---------------- | --------------------------------------- |
| Metro                      | A                | 09:05 → 09:34:40                        |
| Tram                       | 22               | 09:02 → 09:04                           |
| City bus                   | 135              | 09:00 → 09:01                           |
| Regional bus               | 412              | 09:55 → 09:57                           |
| Trolleybus                 | 58               | 09:09 → 09:10                           |
| Funicular                  | LD               | 09:00 → 09:04                           |
| Metro → Metro at Můstek    | A → B            | 09:02:25 → 09:11:45                     |
| Metro → Tram at Anděl      | B → 12           | 09:00:35 → 09:17                        |
| Metro → Bus at Anděl       | B → 904          | 23:52:35 → 00:18 Dec 9                  |
| Tram → Bus at Náměstí Míru | 10 → 135         | 09:04 → 09:11                           |
| Two transfers              | A → B → 12       | 09:04:55 → 09:27                        |
| Three transfers            | A → B → 10 → 135 | 09:07:25 → 09:47                        |
| Prior service day          | 94               | 01:30 → 01:33 Dec 9, service date Dec 8 |
| Crosses midnight           | 9                | 23:57 → 00:04 Dec 9                     |

```sh
node scripts/probe-pid-passenger.ts data/gtfs/pid/readiness/pedestrian-evidence.json 8
```

## Local performance and release verdict

The latest measured warm stop-level overnight query reached 2.1 ms p50 and 3.5 ms p95. This uses the stop departure index and a cached maximum service time. The prior 452–788 ms figures described broad overlapping timetable preparation and are not directly comparable. Broad preparation still dominates complex queries.

| Local benchmark                              |      p50 |      p95 |
| -------------------------------------------- | -------: | -------: |
| In-memory place resolution                   | 0.003 ms | 0.008 ms |
| Walking-link lookup                          | 0.003 ms | 0.004 ms |
| Indexed overnight stop/service lookup        |   2.1 ms |   3.5 ms |
| Metro direct search, after preparation       |   7.1 ms |    31 ms |
| One-transfer metro search, after preparation |   8.9 ms |    19 ms |
| Two-transfer search, after preparation       |    96 ms |   129 ms |
| Three-transfer search, after preparation     |   261 ms |   306 ms |
| Three-transfer timetable preparation         |   578 ms |   792 ms |
| Atomic activation                            |   174 ms |   198 ms |
| Rollback                                     |   157 ms |   193 ms |

The official update qualification and comparison took about 0.86 seconds in one run. Peak process RSS for the repeated real journey suite was 645 MB. The sample size was eight runs per journey and 30 lookup runs. Initial and concurrent I/O can increase timing.

Keep PID out of normal passenger search. Street-level evidence is limited to the audited cases, estimates have not had field validation, and date boundaries can require two synchronized versions within one journey. Wider pedestrian coverage, representative correctness tests across the service area, and a production resource budget are still required.
