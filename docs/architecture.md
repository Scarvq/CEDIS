# CEDIS architecture

## Phase 1

The Next.js App Router renders the planner and About pages. The root layout owns the shell, main landmark, and fictional-data warning. The navigation reads the active route so it can expose `aria-current="page"`. Planner fields are grouped in a disabled fieldset, and the preview has no form submission or data source.

All Czech interface copy comes from `messages/cs.json`. The locale module keeps the document language and the `cs-CZ` locale consistent. Time formatting uses the Europe/Prague time zone and a 24-hour clock. Tailwind 4 exposes provisional design tokens in `src/app/globals.css`, and the app serves Inter locally with Latin and Latin Extended coverage.

The app manifest declares standalone display and references the original icons. Phase 1 includes no service worker or offline behavior.

## Phase 1.5

The mobile-first reference design uses separate planner, illustrative results, journey detail, saved, and personal screens. The planner fields are disabled. A dedicated link opens the fictional results. A private route fixture supplies the examples and stays independent of future routing and provider code.

Server components render the timetable and detail screens. Local browser state stores the appearance choice. The navy reference theme is the default, and the personal settings panel exposes a light alternative. The global warning remains visible across all screens.

The manifest uses the train mark and navy identity. Its launch route, display mode, and install scope follow the original foundation.

## Phase 3

The [provider layer](provider-architecture.md) exposes the canonical demo catalog through asynchronous, typed queries with detached results. The V1 registry admits its own fictional demo instance. PID, IDSOK, and OpenTripPlanner have disabled boundaries.

## Phase 4

The [journey search engine](journey-search.md) calculates scheduled fictional connections through the provider registry. It uses canonical transfer rules, bounded timetable traversal, and deterministic Pareto filtering. The existing planner presentation stays separate from the engine.

## Phase 5

The [functional planner](functional-planner.md) loads canonical stops and sends validated requests to the server-only search API. The home page renders returned itineraries, while the original showcase routes preserve the illustrative design examples.

## Phase 6

The [transport maps](interactive-maps.md) fetch a provider-derived GeoJSON network on demand. The client joins existing timed itinerary calls to those stops and draws schematic lines in a lazy, tile-free MapLibre view.

## Phase 7

The [release review](release-readiness.md) adds HTTP method and query validation, defensive client response parsing, actionable network failures, and an independent timetable reference test. Both operational maps and searches use the same fictional provider boundary.

## Request flow

```text
Frontend → Validated API → Journey Search Engine → Provider Registry → Transport Provider
```

| Boundary                       | Responsibility                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Experience and UI              | Collect search criteria and display returned journeys, detail views, and errors.                                                      |
| Validated API                  | Validate and normalize external inputs, call the engine, and serialize a stable response.                                             |
| Journey search engine          | Calculate routes from canonical transport data through a provider interface. Keep the engine independent of React and the UI runtime. |
| Provider registry and adapters | Select and query transport data sources on the server. Normalize provider-specific records to canonical transport data.               |
| Map rendering                  | Display prepared journeys and geometry received from the application. Route calculation stays in the engine.                          |

Introduce each layer when its phase is approved. Phase 2 defines the [canonical fictional demonstration network](demo-region.md).
