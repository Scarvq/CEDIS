# PID preview readiness

Normal CEDIS passenger search continues to use Demo Region. PID has an internal, scheduled-only Beta capability. Keep it out of normal search: most likely interchange groups still lack a validated platform-to-platform walking link, and the provider cannot yet explain the resulting gaps to a passenger.

## Paired timetable and stop catalog

A preview router is created from immutable qualified pairs opened from one read of the active pointer. Each trip retains its original calendar, GTFS service date and schedule, including times beyond 24:00. Arrival and departure call references separately pick the paired catalog effective at their Prague civil time. Pair boundaries use the advertised service start date and overlap the preceding service day when its archive is available. Missing query-window coverage fails closed.

A continuing service can use a renamed place across a boundary only when the exact GTFS ID still matches the same stable place, pole and platform within five metres. Changed or unverified platforms break the old continuation. New, removed and temporary platforms can still be resolved for trips from the version that publishes them. Cross-version transfers require the same exact, unchanged pole and both versions must allow the change at the stricter minimum. Distinct-pole cross-version walks are withheld. Only the active qualified pair and its older predecessor are opened. The process does not reconstruct history across missing publications.

## Walking and boarding

Authoritative GTFS transfer rules take precedence, including prohibitions and stop/route/trip scope. GTFS pathways use published directions and times, or conservative elapsed time derived from the pathway type. Same-pole aliases come from matched PID place and pole identity. A directed street link requires an audited pedestrian route between endpoints associated with the same published PID station node. The exact endpoints must match within five metres, each network snap must be within 15 m, and the routed section is limited to 300 m. Street evidence is valid only for its recorded dates and applies only if it covers the complete search window. The application does not send passenger journeys to the routing service.

The walking model uses 0.8 m/s, applies a 60-second allowance to a street segment and a further 60-second transfer allowance to a composed walk, and enforces a minimum of 120 seconds. Station stairs, gates, elevators, boarding areas and longer pathways retain their own costs. A copied same-pole alias adds 15 seconds per endpoint. Geographic distance can raise the time floor for an already documented link. It never creates a link on its own.

Accessibility is `supported`, `inaccessible`, or `unknown`. Published stairs and escalators establish an inaccessible path. A path is marked supported only when every segment has authoritative positive evidence. Mixed or incomplete data remain unknown. No wheelchair guarantee or filter is exposed. PID request stops retain an explicit board/alight coordination flag in the private preview. Phone-booked and prohibited calls are excluded. Rail remains excluded.

## Coverage audit, 8 December 2026

The denominator is 3,661 likely transfer groups: each has at least two active matched physical poles and at least two published non-rail line/mode identities. A group counts as covered when at least one composed directed walk connects distinct physical poles. This measure does not imply complete interchange connectivity or replace scope-specific GTFS transfer rules.

| Measure                                                                | Pathways alone | With audited foot routes |
| ---------------------------------------------------------------------- | -------------: | -----------------------: |
| Likely groups with at least one link                                   |     55 (1.50%) |               56 (1.53%) |
| All active groups with no validated walking link                       |          7,814 |                    7,813 |
| Timetable stop IDs with explicit transfer or composed pathway evidence |            639 |                      651 |
| Physical poles reached through published station structures            |            118 |                      132 |
| All physical poles reached by a composed walk                          |            118 |                      142 |
| Directed distinct-pole walking links                                   |            142 |                      227 |
| Stops linked by geographic fallback alone                              |              0 |                        0 |

The graph includes 71 directed links with stairs or escalators, 156 with unknown accessibility and none verified accessible end to end. Inspection covered Můstek, Muzeum, Florenc, Anděl, Nádraží Veleslavín, Černý Most, Palmovka, Náměstí Míru and Želivského. Háje's audited surface subgroup had no usable link. Letňany retained internal metro links only. Dejvická retained some composed links, while a longer platform-to-platform street route exceeded the limit. Other terminal bays and unverified road or rail crossings remain gaps.

## Reproducing the local checks

Run this with the two paired archives and the audited pedestrian evidence in the ignored `data/gtfs/pid` folder. Feed snapshots, databases, evidence and output files stay outside Git.

```text
node scripts/probe-pid-preview.ts data/gtfs/pid/readiness/preview-pedestrian-evidence.json 5
```

The report is written to `data/gtfs/pid/readiness/preview-probes.json`. It includes 20 test journeys and negative cases, route and corner-case evidence, coverage with and without street paths, capability state and timings. The required negative case is the Můstek connection in a 09:02–09:09 query. Its incoming metro arrives at 09:03:35 and the measured transfer needs six minutes, so boarding before 09:09 is impossible. A wider query finds a valid later B train. The overnight line 9 example departs on 7 December at 23:57 and arrives on 8 December at 00:04, keeping the previous service day's trip while switching the stop references. The detailed output can be checked against the exact two source ZIPs and dated catalogs without querying a live journey service.

The capability reports PID Beta identity, allowed modes, current and previous qualified snapshot IDs, Prague stop-catalog publication time, GTFS/catalog retrieval timestamps, service-date coverage and operating limitations. Status can be ready, degraded, stale or unavailable. The December pair was degraded due to walking coverage. The installed datasets report schedules only.

## Sources

- [PID open data, ROPID / Pražská integrovaná doprava](https://pid.cz/o-systemu/opendata/), normalized timetable and stop catalog under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [GTFS Schedule reference](https://gtfs.org/documentation/schedule/reference/).
- Directed pedestrian traces captured for local validation using [FOSSGIS routing](https://routing.openstreetmap.de/about.html). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- [DPP explanation of request stops](https://www.dpp.cz/spolecnost/aktuality/detail/66_2653-zastavky-na-znameni-trvala-zmena-rezimu).
