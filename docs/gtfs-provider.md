# GTFS Static snapshots

CEDIS can import scheduled transport data offline and query it via a read-only provider. The default application registry, map endpoint and journey search still use the fictional Demo Region. The PID reader is available to local tools through an explicitly selected snapshot.

## Run locally

From the repository root with the project's Node and pnpm versions:

```sh
pnpm gtfs:pid
pnpm test tests/gtfs-provider.test.ts
```

The first command streams the official [PID GTFS archive](https://data.pid.cz/PID_GTFS.zip) into `data/gtfs/pid/feeds/`, then imports, validates and writes a new snapshot to `data/gtfs/pid/snapshots/<id>/`. Each snapshot contains a SQLite database and a manifest recording its schema version, source URL, retrieval time, archive SHA-256, attribution, size, date coverage and counts. Keep local archives and generated snapshots outside Git. PID publishes the dataset daily and states a 14-day coverage window, with some rail calendars covering the full timetable. Use the feed's advertised range for general availability. The first and last active service dates are a separate measurement. [PID open data and license](https://pid.cz/o-systemu/opendata/)

Importing creates a candidate. The following explicit local command activates it after review:

```sh
pnpm gtfs:pid --activate SNAPSHOT_ID
```

Publication renames the completed snapshot directory into place. Activation replaces a small `active.json` pointer under a single-writer lock. It records both the current and previous snapshot IDs. To roll back, activate the previous ID with the same command. Running readers keep their read-only handle to the snapshot they opened. Retain the previous snapshot until the new one has been verified. This workflow does not contact the app or change any deployment settings. If the process is interrupted during activation, check that it has exited before removing `.activate.lock`.

## Canonical mapping

| Feed input                           | CEDIS representation                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Agency and optional feed information | Agency records plus snapshot source, attribution, publisher and timezone                                     |
| Stops                                | Stop with a location type, parent, optional platform/zone and provider-scoped ID                             |
| Routes                               | Public line, canonical transport mode and agency. The source route-type number is preserved in the snapshot. |
| Trips and calls                      | Dated trip instances, ordered canonical calls, pickup and drop-off permissions and optional shape reference  |
| Calendars and exceptions             | Weekly pattern plus exact date overrides, including services defined entirely by exceptions                  |
| Shapes                               | Trip or route LineString geometry, in longitude/latitude order, with distances where supplied                |
| Transfers                            | Directed stop, route and trip scopes, a transfer policy and precise second-based minimums and wait limits    |

Source IDs stay available on canonical objects. For example, `stop:pid:<id>` and `stop:idsok:<id>` remain distinct. Trip dates are service days in the feed's agency timezone, which is `Europe/Prague` for PID. `25:13:00` remains 1,513 minutes after the start of the service day. Optional second-level timing and shape distances survive ingestion. Providers with more than one agency must agree on timezone for this snapshot version.

CSV records stream into SQLite using prepared statements inside a transaction. The importer validates headers, IDs, numeric values and relationships, including duplicate keys, stop parents, trip chronology, missing terminal times and shape references. ZIP entries are streamed without extracting arbitrary files. A failed import leaves the existing candidate and active snapshots intact. The query provider opens an already-built database read-only. Large callers should prefer a scoped route or stop query to materializing a full PID service day.

## PID-specific behavior

- Keep `is_night`, `is_regional` and `is_substitute_transport` as route metadata.
- Keep `exceptional`, `sub_agency_id` and any trip-level `trip_operation_type`. Current PID call-level `trip_operation_type` is available on request. `route_sub_agencies.txt` supplies route operators and optional national route license numbers.
- Keep `asw_node_id`, `asw_stop_id`, `zone_region_type`, platform code and raw fare-zone values. Keep block IDs for future through-service interpretation. Routing and fare calculation are outside this phase.
- Preserve timed transfers and PID's `max_waiting_time` in seconds. A trip-specific timed rule stays attached to its exact trips and directed stop pair. Minimum, prohibited and linked-trip rules remain distinct.
- Keep every raw stop location and scheduled call. Build a separate passenger stop catalog from locations with a pickup or drop-off call, usable coordinates and a name. Entrances, generic nodes, nonpublic PID points and pass-through-only calls stay available as underlying records.
- Group eligible platforms under an explicit station first. Otherwise, PID groups by ASW node, normalized name and rail versus other service so same-pole tariff/date variants can share a catalog entry. A record without a usable node falls back to its own ID. Raw stop IDs, platform codes and transfers survive grouping. Non-station group coordinates come from the first deterministically ordered member with usable coordinates. The groups are candidates for stop search, never an instruction that every member is mutually walkable.
- Defer fare tables, accessibility routing through levels and pathways, bike policies, icon fields, experimental `route_stops.txt` and vehicle allocation files. Frequency-based and on-demand service require separate support before importing providers for passenger routing.

See the [GTFS Schedule reference](https://gtfs.org/documentation/schedule/reference/) and [official PID extensions](https://pid.cz/o-systemu/opendata/).

## Before passenger use

Validate stop groups against PID's published stop catalog, then decide disambiguation and walking links. Make the search layer handle previous-service-day spillover after midnight, calendar and pickup/drop-off restrictions, trip-specific waits, and PID's full set of transport modes. Confirm the snapshot storage/read strategy and import cadence on the intended runtime. Clip or assemble real trip shapes for selected journey legs, provide a Czechia basemap, and expose attribution and feed validity before offering real journeys.
