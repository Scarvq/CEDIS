# Interactive transport maps

## Map views

Open **Mapa regionu** from the planner to explore all 16 canonical CEDIS stops. From a calculated itinerary, **Zobrazit na mapě** opens its route and **Zpět na detail** restores the same timeline. On mobile the map replaces the detail panel and takes most of the viewport. Desktop keeps the planner and results available, and selecting another connection while the map is open updates the existing map.

The canvas supports keyboard panning and touch gestures. Its zoom and fit controls and each stop marker are labeled buttons. The legend distinguishes rail, regional bus and tram by color and line pattern. A diamond marks a scheduled transfer. The stop list is an alternative to the canvas and includes ordered timed calls and explicitly named transfers. Selecting a stop gives its canonical transport modes and, for a journey transfer, the engine's scheduled wait and minimum.

## Data and rendering

`GET /api/maps/network` reads the fictional V1 provider through the server-only registry. The request accepts no query parameters. The response is uncached and uses this structure:

- `stops` is a GeoJSON FeatureCollection of Points. Each feature ID is the canonical stop ID. Coordinates use `[longitude, latitude]` and properties include `name`, `modes`, `fictional`, and `sourceId`.
- `routes` is a FeatureCollection of LineStrings. Each feature ID is the canonical route ID. Properties include ordered `stopIds`, `routeId`, `lineCode`, `mode`, `fictional`, `schematic`, and `sourceId`.
- The envelope includes provider `source` metadata, fictional and schematic flags, and counts of omitted stops and route lines. Invalid coordinates are omitted. Lines with a missing point are omitted in full so the remaining points are never joined across the gap.
- Unexpected query parameters return HTTP 400 with `INVALID_MAP_REQUEST`. Unavailable or non-fictional providers return HTTP 503 with `MAP_DATA_UNAVAILABLE`. Unsupported methods return HTTP 405 with `METHOD_NOT_ALLOWED`. The response includes an `Allow` header, and `OPTIONS` returns HTTP 204.

The selected overlay uses one LineString per timed search leg, in engine order. Its vertices come from that leg's boarding, intermediate, and alighting calls in order. The browser looks up their canonical coordinates. It does not solve routes or infer infrastructure. Transfer markers use the engine's transfer stop IDs. The overview keeps the canonical network visible in muted context behind a selected route.

## Style, licenses and performance

The Home preview, regional map, and selected journey all draw OpenStreetMap-derived Protomaps vector tiles beneath the existing CEDIS GeoJSON layers. MapLibre requests tiles from a PMTiles v3 archive via HTTP byte ranges. CEDIS tunes the Protomaps light and dark flavors and uses Czech place names where available. The retained text-only labels use local Noto Sans glyphs and require no sprite service. Attribution for OpenStreetMap contributors and Protomaps appears in each map.

The existing Demo Region coordinates serve as an illustrative placement on the real terrain. Colored lines and stop markers remain fictional, with no association with the real towns, roads, or tracks shown below them. The map labels the overlay **Fiktivní síť CEDIS** and the regional and journey maps explain what the positions mean.

### Local basemap setup

Install a [go-pmtiles release](https://github.com/protomaps/go-pmtiles/releases) and run this from the repository root. The command creates a Czech regional extract at the path expected by Next.js.

```sh
pmtiles extract https://build.protomaps.com/20261205.pmtiles public/basemap/cedis.pmtiles --bbox=14.45,49.05,15.95,50.05 --maxzoom=12
pmtiles verify public/basemap/cedis.pmtiles
```

The 2026-12-05 snapshot is the development reference. If that snapshot is unavailable, substitute a current [Protomaps daily build](https://docs.protomaps.com/basemaps/downloads). The browser reads the local extract, and the archive is ignored by Git. Detail inside the extract overzooms beyond zoom 12. Outside its bounds, higher-zoom tiles have no coverage. If a basemap request fails, CEDIS falls back to the original schematic and the regional and journey maps offer a retry. The in-app attribution then identifies the schematic.

Set `NEXT_PUBLIC_CEDIS_BASEMAP_PATH` before building to use a future Czechia archive at another same-origin path. The endpoint must support byte-range requests (`206 Partial Content`) and serve a Protomaps-schema vector archive. The viewer can use the same style, glyphs, worker and overlays with the wider extract.

The renderer is [MapLibre GL JS 6.19.0](https://github.com/maplibre/maplibre-gl-js/releases/tag/v6.19.0), distributed under the [BSD 3-Clause license](https://github.com/maplibre/maplibre-gl-js/blob/v6.19.0/LICENSE.txt). The production build serves the bundled MapLibre module worker from the same origin. The full distribution license is served at /licenses/maplibre-gl.txt and linked inside the map.

Home loads the non-interactive preview when it enters the viewport. Other maps load their renderer on demand. The renderer responds to container resizing and updates its GeoJSON source and theme in place while mounted. Returning to the timeline hides the ready map for the same selected journey. Closing the selection or leaving the planner releases its WebGL context, markers, and observers. Fit and button zoom operations are immediate, with no camera animation.

If the map-data fetch, style, renderer, or WebGL context fails, the map shows an actionable Czech message. A selected itinerary keeps its textual calls, transfer roles, and back control even when offline. The region's list remains available if the geometry loaded before the renderer failed. First-load offline use requires the app assets and provider endpoint to have been reachable. The interactive canvas requires WebGL 2. The timed calls and map controls for returning to the itinerary remain available when canvas rendering fails.
