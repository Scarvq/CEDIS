# PID walking graph

CEDIS owns timetable search, journey ranking, GTFS service dates and transfer rules. A local Valhalla process supplies only directed pedestrian paths. A preprocessing command combines these with the qualified PID stop and pathway data, validates the result and stores one complete graph per PID snapshot. The internal preview router loads the graph by snapshot ID and civil-date coverage. Passenger requests make no call to Valhalla. Normal CEDIS search uses Demo Region.

## Reproduce the local build

The reference run used the [Geofabrik Středočeský kraj extract, including Prague](https://download.geofabrik.de/europe/czech-republic/stredocesky/) from 7 December 2026. Its PBF replication timestamp is `2026-12-07T21:21:35Z` and SHA-256 is `43b7c8d7236dc30010d75f4c12d1cc9056536d183b94e5bdbfc3c36da0a01fed`. Download the dated PBF and verify it against the published checksum. Also obtain the extract boundary GeoJSON. The same source PBF supplies the independent pedestrian-access and stairs index.

Install [pyvalhalla 3.9.3](https://pypi.org/project/pyvalhalla/3.9.3/) and `osmium==4.3.2` in an isolated Python 3.12+ environment. Windows uses the wheel's bundled libraries and tile-builder binary. Set `CEDIS_VALHALLA_PYTHON` to that environment's Python executable if it differs from `python`. Use a new directory within the ignored PID data tree for the build.

```powershell
$localPid = "data/gtfs/pid/walking-dev"
$extract = "$localPid/stredocesky-261207.osm.pbf"
$boundary = "$localPid/stredocesky.geojson"
$source = "https://download.geofabrik.de/europe/czech-republic/stredocesky/stredocesky-261207.osm.pbf"
python scripts/prepare-pid-valhalla.py $extract $boundary "$localPid/valhalla-build" --source $source --extract-date 2026-12-07
node scripts/build-pid-walking.ts "$localPid/valhalla-build/valhalla.json" "$localPid/valhalla-build/dataset.json" $boundary
```

The tiles use four build workers. OSM platforms are included. Construction and private driveways are excluded at tile build. No traffic, transit, hosted routing service or admin database is required. Requests use pedestrian costing at 2.88 km/h, prefer the same side of the street, use a 25 m candidate search cutoff and a 15 m snap radius, with tighter acceptance checks below. Each returned route must include a usable exact-edge trace. Ferry segments, time-dependent restrictions and motorway or trunk carriageway segments are rejected. OSM attribution applies to the route geometry and audit maps. [Valhalla Routing API](https://valhalla.github.io/valhalla/api/route/api-reference/) · [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)

The graph builder uses a lock and writes a new graph atomically after validation. If the engine or dataset is unavailable, the last graph for that snapshot remains available. A graph for one catalog is never applied to a different snapshot. The raw route cache uses stable physical endpoints, coordinates rounded to five decimal places, station/platform relationships and an OSM/config fingerprint. Unchanged paths are reused across timetable updates and revalidated against current acceptance rules. Output, audit JSON, PBFs, tiles and caches stay in ignored directories.

## Candidate and path limits

Published GTFS pathways are composed first. Trip-, route-, and stop-scoped transfer rules remain in the timetable transfer resolver and still control the legal change. The spatial grid enumerates nearby matched poles with different non-rail line options. Shared official groups and station nodes take precedence. Cross-group proximity needs matching municipality and stop name plus a different mode. Metro platforms stay on the published indoor graph. Valhalla routes only between matched surface poles and linked official entrances. Nearby coordinates alone never produce a link.

| Candidate relation                 | Straight-line candidate ceiling | Walk length including snaps | Total segment-based minimum cap | Detour ratio |
| ---------------------------------- | ------------------------------: | --------------------------: | ------------------------------: | -----------: |
| Official PID group                 |                           320 m |                       400 m |                           650 s |         3.5× |
| Official station node              |                           260 m |                       350 m |                           600 s |           3× |
| Nearby same-name, cross-mode poles |                            85 m |                       150 m |                           310 s |           2× |

The detour rejection allows 55 m of absolute overhead for short, real crossings and requires a complete routed geometry. A snap can be at most 12 m, or 8 m for the lowest-confidence candidate class. Routing distance and traced geometry are cross-checked. A collapsed snap, major road shortcut, explicit OSM foot or access restriction, time-dependent path, or unsupported trace removes the direction. CEDIS applies 0.8 m/s to the validated path plus a 60-second margin for the street portion and a further 60-second transfer allowance, with a 120-second minimum. The resolver also applies any stricter published timing. The OSM way index rejects private, conditional and sidepath-only carriageways, including cases the routing trace alone missed. [OSM pedestrian access tags](https://wiki.openstreetmap.org/wiki/Pedestrian) · [OSM sidepath access](https://wiki.openstreetmap.org/wiki/Tag:foot%3Duse_sidepath)

The limits were checked against actual terminal geometry. The Nádraží Braník path from 449/1 to 449/8 came in just under 400 m with snaps. The Nádraží Holešovice entrance path came in at 349 m. A Letňany bay pair only 43 m apart required a 421 m route and was rejected. Shorter apparent shortcuts at Háje collapsed to a single map position and were rejected. At Jíloviště,Cukrák the motorway-area trace was rejected in both directions. Tuchoměřice,rozc. had no route at all between the tested poles.

## Coverage and audit

The 8 December PID data had 3,661 likely transfer groups. The approved graph covered 56 of them (1.53%). The generated graph covers 2,497 (68.21%). Within the extract, 230 of 242 multimodal groups have a usable link between different lines, up from 10. These measures mean at least one usable direction. They do not measure complete connectivity or verify every passenger connection. The 2,824 multi-pole, single-line groups outside Prague are reported separately because the line inventory alone does not establish a need to change poles.

The build processed 20,980 candidate directions. Of those, 530 lay outside the extract and 20,450 were evaluated. It accepted 14,665 OSM segments and rejected 5,785 after evaluation, including 829 using restricted OSM ways and 22 with no route. The compiled graph has 15,672 distinct-pole links, including published pathways and composed links. It retains 1,532 published GTFS pathway rows and 12,168 qualified transfer rules as source inputs. Published pathways alone produced 142 composed distinct-pole links. The graph contains 2,487 links marked inaccessible and 13,185 unknown. No link is verified accessible end to end and there is no accessibility filter.

| Audited Prague interchange | Accepted street directions | Rejected street directions | Representative issue                                               |
| -------------------------- | -------------------------: | -------------------------: | ------------------------------------------------------------------ |
| Háje                       |                         96 |                          8 | Collapsed snaps and multiple surface/underground levels            |
| Letňany                    |                        190 |                         96 | Long bay detours and restricted service roads                      |
| Dejvická                   |                        287 |                         73 | Steps and underpasses, with restricted approaches excluded         |
| Můstek                     |                         41 |                          7 | Published metro connection retained, street detours withheld       |
| Muzeum                     |                         66 |                          2 | Connected walks use marked pedestrian approaches                   |
| Nádraží Veleslavín         |                         98 |                        130 | Dedicated foot crossings and prohibited carriageway segments       |
| Anděl                      |                        128 |                         48 | Stops with ambiguous snaps and long detours withheld               |
| Černý Most                 |                        296 |                        154 | Bridge and terminal links, plus bay paths lacking a verified trace |

The audit renderer uses the same OSM PBF as the routing tiles and the raw GTFS poles. It produces eight maps with selected accepted and rejected routes, pole markers, route lengths and minimum times. Install `matplotlib` and pass the generated review JSON, the qualified PID source ZIP, the OSM PBF and an output path to `scripts/audit-pid-walking.py`. These are sample visual inspections with source geometry. They do not establish on-site conditions.

## Route verification and Beta status

To run the 20 approved probes and five added cases, pass the approved street evidence file as the baseline, the graph directory and `scripts/pid-walking-profiles.json` to `scripts/probe-pid-preview.ts`. This baseline comparison includes old archived cases, known impossible transfer timing and the midday cases. Added cases require a Valhalla path and confirm the baseline could not return the same requested journey. Rail remains excluded.

Keep PID out of normal CEDIS search. The graph now supports supervised tests on far more useful interchanges. Better geographic coverage outside the extract, missing platform directions at complex interchanges, unresolved access and seasonal conditions, and performance for wider searches still need review before a general Beta. Walking coverage is not a guarantee of wheelchair access.
