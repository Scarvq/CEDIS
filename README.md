# CEDIS

**Český dopravní informační systém**

CEDIS is an independent web app and PWA for planning journeys on Czech integrated public transport. It is under active development and has no affiliation with PID, ROPID, IDSOK or České dráhy.

The public baseline includes journey search, scheduled departure boards and interactive MapLibre maps. An OpenStreetMap-derived Protomaps basemap can be supplied as a local PMTiles archive. The default **Demo Region** uses a fictional network and timetable for reproducible testing.

CEDIS has a modular transport-provider architecture, a GTFS Static importer, and a pedestrian-transfer graph for PID development. The PID Beta work includes service-day routing and after-midnight trips. It is currently internal development work, while the public baseline uses Demo Region for ordinary planner searches. Realtime data is not generally supported. Nationwide rail integration is a separate future project.

## Local development

Use Node.js 24.15.0 or a newer 24.x release and pnpm 12.10.1.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000). Demo Region works without downloading a GTFS feed, walking data or a basemap archive. The repository excludes generated transport data and local map archives.

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

After building, `pnpm start` serves the production build locally.

## Documentation

- [Architecture](docs/architecture.md) and [transport providers](docs/provider-architecture.md)
- [Demo Region](docs/demo-region.md) and [interactive maps](docs/interactive-maps.md)
- [GTFS Static importer](docs/gtfs-provider.md), [PID readiness](docs/pid-preview-readiness.md) and [pedestrian transfers](docs/pid-walking-graph.md)

## Data and software credits

- Basemap data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License. The cartographic format and style are from [Protomaps](https://protomaps.com/), with rendering by [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/).
- PID development uses [PID / ROPID open data](https://pid.cz/o-systemu/opendata/) in the [GTFS Static format](https://gtfs.org/documentation/schedule/reference/). Follow the individual feed and catalog terms when obtaining or sharing snapshots.
- Pedestrian-transfer preprocessing uses [Valhalla](https://valhalla.github.io/valhalla/) with OpenStreetMap data. Its generated graph is kept local.
