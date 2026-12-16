# PID Beta passenger preview

PID is the default network on a clean browser. The planner selector saves an explicit choice in a same-site cookie. Results and detail links carry their own provider identity, and recent searches are stored separately. Demo Region remains available from the selector and retains its fictional-data disclosure. The PID endpoint rejects Demo Region stop IDs, raw GTFS poles and rail mode.

## Local data

Run CEDIS with a qualified local PID data directory containing the active pointer, imported snapshots, paired catalogs and precomputed walking graphs. Use an absolute `CEDIS_PID_DATA_DIR` when running a standalone build from another working directory. Generated datasets, SQLite stores, route graphs and tile archives are ignored by Git. The browser only requests same-origin assets.

The Prague and Central Bohemia basemap uses the existing Protomaps style and is served from `public/basemap/pid.pmtiles`. The local QA archive was extracted from the 11 December 2026 Protomaps build. This covers the primary operating region and adjacent areas. To reproduce it while the upstream archive is available:

```powershell
pmtiles extract https://build.protomaps.com/20261211.pmtiles public/basemap/pid.pmtiles --bbox=13.0,48.95,16.75,50.95 --maxzoom=12
```

[Protomaps extract guide](https://docs.protomaps.com/guide/getting-started) · [PID open data, ROPID](https://pid.cz/o-systemu/opendata/) · [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)

## Passenger behavior

The planner uses canonical active places and their municipalities. It folds accents for matching and preserves Czech spellings in the UI. Search checks a rolling 72-hour horizon with up to three transfers. It returns an initial useful connection and provides an opaque continuation point for the later-connections action. Departure windows are bounded separately from the permitted arrival window, with a conservative bound from the maximum trip span and the existing transfer-wait policy. Arrival times beyond midnight show a next-day suffix. Stops, transfer estimates, request-stop instructions and platform names come from the qualified data. The departure board shows scheduled departures only, including marked request stops.

Journey maps show the occupied portions of published GTFS route shapes. A shape that cannot be matched to the boarding and alighting places is withheld. Walking appears in the itinerary with minimum transfer times. The region overview shows the basemap and selected journeys show their own transport overlay. There is no network-wide PID route overlay.

The preview uses the existing PID health model. Stale and unavailable snapshots have explicit states and the user can choose Demo Region. Limited walking coverage remains documented by the Beta notice. A missing route is shown as a normal empty result. Access conditions and wheelchair suitability are not inferred.

Stop suggestions rank canonical names before prefixes, word prefixes, close spelling matches and weaker context matches. Czech accents are preserved in labels. Published non-rail line counts break ties between equally strong name matches, and the suggestions show municipality and supported modes.

Selecting an origin starts a separate conservative reachability request. Active daily route membership, canonical places, stop relationships and walking links produce an over-approximation with a lower bound on transit boardings. Incomplete horizon coverage and projection failures retain ordinary routing. The full timetable router determines actual timing and permitted transfers.

The runtime caches service IDs by date, immutable routes and transfer rules by provider instance, and generated daily reachability graphs under the ignored PID data directory. Snapshot and walking-file version metadata scope the cache. First generation can take several seconds. Later requests reuse memory or disk projections. Continuation tokens belong to the current process and qualified snapshot.

The Vlak control is visible while PID is selected. Selecting it alone displays the unavailable rail-provider state. PID continues to route its supported non-rail modes. The Demo Region keeps its fictional train service.
