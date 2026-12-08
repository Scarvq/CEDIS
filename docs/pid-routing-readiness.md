# PID Routing Readiness 1.0

PID's passenger provider is available for internal validation. The normal CEDIS application continues using the fictional Demo Region. GTFS supplies the schedule, and the official PID stop list supplies evidence about passenger places and poles. [PID open data and CC BY 4.0 attribution](https://pid.cz/o-systemu/opendata/)

## Inputs and local checks

The December 6 inputs reproduce the dated journey probes. The December 8 inputs verify that stop normalization and field locations still hold on a newer publication. The catalog was generated December 8, 2026 at 04:13:31 Prague time and retrieved at 19:26:24 CET (18:26:24 UTC). The paired GTFS archive was retrieved at 19:26:35 CET. Its advertised feed window is December 8–21. The catalog source is ROPID / Pražská integrovaná doprava. [Official catalog JSON](https://data.pid.cz/stops/json/stops.json)

Save a catalog as `stops.json` beside a `source.json` manifest with `url`, `retrievedAt` (UTC ISO string), `sha256` (hex), `bytes`, `license`, `publisher` and `publishedAt` (the catalog's `generatedAt` as published). The validator checks the source URL, hash, byte size, format and timestamp. Use a GTFS snapshot and catalog from the same publication date.

```sh
pnpm gtfs:pid
pnpm pid:validate 20261206T123549349Z-a33183f8fa5a
pnpm pid:validate 20261208T182635422Z-d997c521ecc8 data/gtfs/pid/catalog-current --compare-only
```

The CLI reads the snapshot without modifying it. It writes the per-record normalization sidecar and the audit report under `data/gtfs/pid/readiness/`. Source ZIPs, catalogs, reports and SQLite snapshots are ignored by Git. The December 8 import took approximately 60 seconds and produced a 421 MB snapshot. Its 7.01 MB normalization sidecar leaves SQLite storage unchanged.

## Place and pole reconciliation

A published place keeps the name, published unique-name label, municipality, district, rail status, node and coordinates. A pole keeps its ID, platform label, coordinates, serving line, direction and linked GTFS IDs. Typos or repeated values in a label never establish identity. The catalog contains repeated published unique-name labels. The place ID includes the published name, district, rail flag and first pole, so long-lived favorites need a migration policy for catalog changes.

An explicit `gtfsIds` member identifies a pole. If it conflicts with the ASW node/pole pair, the record remains ambiguous. An ASW-only fallback needs the exact node/pole pair, compatible name, rail distinction and platform, and coordinates within 50 m. The paired feeds did not need that fallback. Ambiguous inferred groups remain visible in the local audit with every candidate. Internal queries use the published place, its pole identities and the separate GTFS stop records.

A catalog pole can hold several GTFS records with different tariff fields. The probe treats a pair as a shared boarding location only when both records point explicitly to the same pole, agree on normalized name and raw platform, and lie within 25 m. A dated variant with conflicting name, platform or position stays in the source snapshot and is withheld from routing. No stop ID or timetable row is removed. At Černý Most, three records with fare zones `0`, `P` and `B,1` share physical platform V1.

| Comparison                                                                  |      December 6 |      December 8 |
| --------------------------------------------------------------------------- | --------------: | --------------: |
| Raw GTFS stop records                                                       |          20,020 |          20,001 |
| Boardable GTFS records / published physical poles                           | 17,417 / 17,042 | 17,380 / 17,025 |
| Inferred GTFS groups / published groups                                     |   8,566 / 8,534 |   8,567 / 8,533 |
| Exact / confident fallback / ambiguous inferred groups                      |   8,561 / 0 / 5 |   8,563 / 0 / 4 |
| Unmatched inferred GTFS / published groups                                  |          0 / 33 |          0 / 32 |
| Exact boardable pole records / ambiguous pole IDs                           |      17,417 / 0 |      17,380 / 0 |
| Equal coordinate sets / additional records at those coordinates             |       908 / 962 |       896 / 949 |
| Physical poles with more than one GTFS ID                                   |             602 |             599 |
| Tariff-variant poles / affected places                                      |       548 / 292 |       547 / 291 |
| Dated records withheld                                                      |              44 |              43 |
| Name / platform / position (over 50 m) discrepancies among exact ID matches |   34 / 214 / 69 |   33 / 214 / 69 |
| Repeated names / affected places                                            |       194 / 405 |       192 / 401 |
| Eligible non-rail platform records / passenger places                       |  16,742 / 7,870 |  16,706 / 7,870 |

Exact refers to the published pole ID evidence. Four inferred groups still split on December 8. They cover Veltruby,Na Návsi and the Kolín groups Vodní svět, Benešova and Říční. The December 6 surface Hlavní nádraží split no longer appears on December 8. Node 237 contains distinctly named places including Karlovo náměstí, Moráň, Novoměstská radnice and Palackého náměstí. The catalog also gives five Chrášťany groups in separate locations. Those cases verify that node, name and coordinates alone never merge places.

### Metro and surface platforms

- Jiřího z Poděbrad parent `U209S1` resolves to the two directional Metro A children, with official platform labels M1 and M2. Its broader published place also includes surface poles.
- Můstek parent `U1072S1` resolves to four directional children across Metro A and B. The catalog supplies M1A, M2A, M1B and M2B where GTFS leaves the platform code empty.
- Muzeum parent `U400S1` resolves to the two directions of A and C. Explicit pole IDs resolve the C platforms even where the order of the catalog platform and GTFS suffix differ.
- Nádraží Veleslavín retains separate tram platforms A and B, bus poles and trolleybus line 59. Catalog pole `462/11` is boarding position 2 towards the airport, and `462/15` is position V towards Nádraží Veleslavín. The operator's stop name is not a substitute for the exact pole.

## PID mode boundary

The normal application registry stays on Demo Region. For future PID use, `PidPassengerProvider` applies the positive mode allowlist at the schedule query boundary. Generic `StaticNetworkProvider` and the raw GTFS SQLite database retain rail for validation and other providers. PID route type **2** is excluded, as are any other source types mapped to canonical rail or outside the allowlist. Rail-only poles and groups are absent from passenger search. A shared location retains only active modes. Route, trip and shape geometry, departures, and route/trip-scoped transfers all use the same boundary. Tests prove that the same railway rows and shape remain available in the raw provider.

| GTFS type | Mode                              | December 8 inventory |
| --------- | --------------------------------- | -------------------: |
| 0         | Tram                              |                   39 |
| 1         | Metro                             |                    3 |
| 2         | Railway, excluded from active PID |                   97 |
| 3         | City bus / regional bus           |            226 / 499 |
| 4         | Ferry                             |                    2 |
| 7         | Funicular                         |                    1 |
| 11        | Trolleybus                        |                    5 |

The 775 active route records include 14 with the replacement-transport flag. Regional service and replacement service retain the underlying transport mode. The feed contained no unmapped route type.

## Scheduled routing and transfers

A usable probe leg requires regular pickup and drop-off at the actual calls used. Forbidden and conditional calls cannot be used as automatic boarding or alighting points. Timed pass-through calls stay in the underlying trip. A Prague civil query checks each overlapping GTFS service day and applies weekly schedules and exceptions to that service date. `25:13:00` on December 6 is 01:13 on December 7. GTFS time uses local noon minus 12 elapsed hours, including on DST transition dates. Nonexistent civil times are rejected, and an ambiguous autumn time can select either occurrence. [GTFS Schedule reference](https://gtfs.org/documentation/schedule/reference/)

Transfer rules keep direction and stop, route or trip specificity. Explicit station-scoped rules expand to the station's children, and the most specific prohibition blocks a connection. A timed rule retains the PID maximum wait in seconds. The probe evaluates the printed schedule without moving departures or claiming a hold. December 8 contained 16,001 timed rules and 50 minimum-time rules in the raw feed, and no prohibitions. The active non-rail set retained 12,168 timed rules. Fixture tests cover ordinary, minimum, prohibited and trip-specific transfers. In-seat and reboard policies are retained as data and deferred in the probe.

Implicit walking links exist only for the exact GTFS stop or positively identified aliases of the same physical pole, with a 120-second default. Distinct poles require an explicit directed transfer. There are no name-based links, proximity-only links or inferred paths within stations. The 25 m and 50 m checks corroborate pole identity and do not estimate walking time. This leaves real inter-platform paths missing, including some metro interchanges.

## PID-specific field audit

December 6 and December 8 headers agree for these fields. [Official PID extensions](https://pid.cz/o-systemu/opendata/)

| Actual table                             | Fields                                                            | Handling                                                                                     |
| ---------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `routes.txt`                             | `is_night`, `is_regional`, `is_substitute_transport`              | Preserved. Regional bus and replacement flags are exposed on passenger routes.               |
| `trips.txt` and `route_sub_agencies.txt` | `sub_agency_id`                                                   | Preserved and linked to route-operator data.                                                 |
| `trips.txt`                              | `exceptional`                                                     | Preserved.                                                                                   |
| `stop_times.txt`                         | `trip_operation_type`                                             | Preserved per call. Absent from current trip headers.                                        |
| `stop_times.txt`                         | `pickup_type`, `drop_off_type`                                    | Imported and enforced for each leg and departure.                                            |
| `trips.txt` and `stop_times.txt`         | `bikes_allowed`, `headsign_icons`                                 | Present and deferred. Bike policies and icon strings are intentionally skipped by ingestion. |
| `stop_times.txt`                         | `stop_icons`                                                      | Present and intentionally skipped. Icon rendering is deferred.                               |
| `stops.txt`                              | `zone_region_type`, `platform_code`, `asw_node_id`, `asw_stop_id` | Imported or preserved for matching and display. Fares remain deferred.                       |
| `transfers.txt`                          | `max_waiting_time`                                                | Preserved as a maximum hold in seconds. Scheduled probes do not simulate holds.              |

## Internal journey probes

| December 6 GTFS service-day probe   | Lines and transfer                 | Prague civil times      |
| ----------------------------------- | ---------------------------------- | ----------------------- |
| Depo Hostivař → Nemocnice Motol     | Metro A                            | 09:02:40–09:33:50       |
| I. P. Pavlova → Náměstí Míru        | Tram 10                            | 09:02–09:04             |
| Jana Masaryka → Krymská             | City bus 135                       | 09:10–09:11             |
| Sobotka,nám. → Sobotka,Na Syrovandě | Regional bus 713                   | 09:00–09:02             |
| Anděl → Národní třída               | Tram 20 → 9 via Arbesovo náměstí   | 09:03–09:13             |
| I. P. Pavlova → Krymská             | Tram 10 → bus 135 via Náměstí Míru | 09:02–09:11             |
| Arbesovo náměstí → Klamovka         | Tram 9                             | 23:57 Dec 6–00:04 Dec 7 |
| Sídliště Barrandov → K Barrandovu   | Tram 94                            | 01:30–01:33 Dec 7       |

The report records boarding and alighting pole IDs, platform labels, headsigns, service dates and ordered intermediate calls for all legs. The overnight audit also checks 23:50, 00:05, 00:30 and 01:30 and finds prior-service-day departures in each window.

## Before passenger launch

The bounded internal probes demonstrate scheduled feasibility for selected journeys. Normal CEDIS search still needs validated walking and station paths, broader routing and more than one transfer, checks across supported modes, coverage messaging and attribution. Decide how to refresh the catalog and handle changes to place identities. Keep PID out of the default registry until these are verified.
