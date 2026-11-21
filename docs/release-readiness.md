# Fictional demonstration release

This record describes the approved Phase 7 checkpoint. [Release candidate 1](release-candidate-1.md) contains the current verdict, verified MapLibre update, production security policy, and private HTTPS preview steps.

CEDIS is a Czech journey planner for a fictional timetable and a schematic network. All operational stops, schedules and connection calculations come from the canonical demo provider. The application is suitable for evaluating the interface and search behavior on an online connection.

## Runtime and rollback

Use Node.js 24.15 through 24.x and pnpm 12.10.1. The demo connects to its own Next.js APIs. It requires no credentials, environment variables, database, external tiles, or provider accounts.

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm start
```

Use `pnpm dev` for local development. For a conventional Next.js host, build the checked-out release commit with the lockfile and run `pnpm start`, or use the host's native Next.js deployment adapter. Set the port through the host or pass `--port` to the start command. Terminate TLS at the host and serve the application and all three APIs on the same origin.

- Keep the response headers enabled and retain `Cache-Control: no-store` on the transport APIs. For any stricter host-level CSP, verify Next.js hydration, the initial theme script, and the same-origin MapLibre worker on the target host.
- Configure the host's standard request deadlines and reasonable per-client limits on the public search route. Observe status counts, latency percentiles, and 5xx or work-limit spikes. Avoid logging request bodies, full journey queries, or persistent visitor identifiers.
- Smoke-test a valid transferred journey, an empty search, the map with a transfer selected, the warnings, the manifest, and icon delivery over HTTPS before traffic is switched.
- Roll back by restoring the previous known-good build artifact or redeploying its exact commit with its lockfile. There are no data migrations or persisted user records to coordinate. Run the same smoke checks after rollback.

## Privacy, persistence, and offline behavior

The browser's `cedis-theme` key stores a light or dark preference locally. Current search criteria, results, and stop selections live in the active app session. Saved cards, personal history, fares, payment screens and transport statuses in the design gallery are marked as illustrations. The application contains no account service, analytics integration, ad SDK, or payment collection.

The manifest declares standalone display and includes 192×192 and 512×512 PNG icons. Install availability depends on the browser and the deployed origin. Online API access is required to obtain a catalog or run a new search. The app has no service worker. In an already-open session, a failed request exposes a Czech recovery message and retry, and a map failure leaves the selected itinerary and timed text list available.

## Audit findings

| Severity | Initial finding                                                                                                                   | Disposition                                                                                                                                                                                                                                                                                                                     |
| -------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical | The registry flagged MapLibre GL JS 5.24.1 for GHSA-jrc7-96c5-q579. The published range includes the pinned version.              | The installed source snapshots attribute names before removal and filters them through an allowlist. The release lists upstream fix #8189. CEDIS disables MapLibre's attribution control and passes a local style and provider GeoJSON, with its own static attribution. The registry result is retained in the release record. |
| High     | Client casts trusted nested catalog, timetable, and map response shapes. A malformed HTTP 200 response could terminate rendering. | Validate consumed wire data before setting view state and show local Czech failure and retry messages. Use a 15-second request deadline and preserve cancellation on navigation.                                                                                                                                                |
| Medium   | Search and catalog accepted unused query parameters. Unsupported methods returned bare Next.js errors.                            | Reject unexpected query strings and return typed JSON 405 responses with an accurate `Allow` header. `HEAD` and `OPTIONS` retain their HTTP body semantics.                                                                                                                                                                     |
| Medium   | Returning from detail focused the results heading, losing the keyboard user's position.                                           | Restore focus to the exact connection card.                                                                                                                                                                                                                                                                                     |
| Low      | Profile and itinerary fixtures could communicate example status more visibly.                                                     | Label illustrative fares, occupancy, delays, history and payments in place.                                                                                                                                                                                                                                                     |
| Low      | Deployment-critical response policy and the offline contract were implicit.                                                       | Add browser-facing headers and document the supported deployment and rollback steps.                                                                                                                                                                                                                                            |

The [MapLibre advisory](https://github.com/advisories/GHSA-jrc7-96c5-q579) describes untrusted attribution input and lists the 6.x fix. The [5.24.1 release notes](https://github.com/maplibre/maplibre-gl-js/releases/tag/v5.24.1) list the same upstream fix, and its bundled source contains the allowlist implementation. Assess the dependency advisory again before accepting any third-party style or attribution. See the [map guide](interactive-maps.md) for licenses, and the [planner guide](functional-planner.md) for API status and input details.

## Release checks

- [x] Approve the Phase 6 baseline and preserve the existing suites.
- [x] Cross-check canonical timetable results with an independent exhaustive enumeration for 58 cases. The reference compares full ranked IDs and verifies individual timed calls and minimum transfer durations. There were no differences in the tested scope.
- [x] Verify the 16 canonical coordinates and 22 directional patterns with no schedule or routing edits.
- [x] Review exposed endpoints, the fictional provider allowlist, and disabled PID, IDSOK and OpenTripPlanner boundaries.
- [x] Record final browser, accessibility, network and dependency evidence.
- [ ] Validate target-host HTTPS and host policies before publishing.

## Verified release evidence

The final local production run on 2026-11-21 used Windows, Node.js 24.15.0, Next.js 16.4.6, pnpm 12.10.1, Playwright 1.65.1, and axe-core 4.14.1. The reference search uses 2026-11-20 through 2026-11-23 fixed calendar cases. Browser searches used 2026-11-21 at 08:00 Prague time.

- Prettier, zero-warning ESLint, strict TypeScript, and the production build passed. Vitest passed **297 tests across 14 files**, including all 224 baseline tests.
- **66 HTTP checks** passed, including 24 concurrent searches with distinct dates and times, the three API contracts, malformed and overlong JSON including a streamed body, unsupported methods, icon dimensions, and headers. The expected Czech failures contain stable codes and no internal diagnostics.
- Chromium 159.0.8154.6 passed at 320, 375, 768, 1024, 1440 and 1920 CSS pixels. Firefox 159.0 and WebKit 27.2 passed at 375 and 1440. The flows covered date and time entry, Czech autocomplete, search, detail, maps, transfer controls, and theme persistence. The warning stayed visible and none of the tested views overflowed horizontally. In the default WebKit test profile, the skip link needed explicit keyboard focus. The browser and OS determine the native date and time controls' display format. The app interprets the submitted time in Europe/Prague and presents the itinerary in Czech 24-hour time.
- Axe found **zero violations in 12 scans** covering the operational workflow, region map, and illustrative pages. Manual keyboard testing at 320 px covered autocomplete dismissal, visible focus, map inspector focus, and return to the exact result card. Checked 200% text resizing and 640/320 CSS pixel reflow, equivalent to 200%/400% zoom from a 1280 px viewport. Real screen-reader speech, a physical mobile safe area, and installed standalone-window behavior remain unverified. These checks do not establish full WCAG 2.2 AA conformance.
- Offline map, search retry, and WebGL-disabled retry passed. The timeline and timed stop list remained available, and a failed renderer left no canvas. Neither the workflow nor the map requested third-party resources.
- Chromium reported zero manifest and installability diagnostics over loopback. The application name, launch path, scope, theme color, and served 192×192 and 512×512 PNGs were also checked. Search requires the online service.
- Both pnpm audits reported the same single critical registry advisory against a runtime dependency and no additional or development-only advisories. No common credential signatures matched the tracked files. The documented MapLibre backport and the local, controlled style were verified without changing the dependency version.

### Performance and resource use

These are local production measurements, not public-host latency. Browser times include automation overhead. Chromium used software WebGL. API times include JSON decoding after six warmups per endpoint.

| Check                                 | 375 px Chromium | 1440 px Chromium |
| ------------------------------------- | --------------: | ---------------: |
| Navigation to enabled stop catalog    |          262 ms |           530 ms |
| Search submission to first result     |           65 ms |           101 ms |
| Result activation to timeline heading |           37 ms |            66 ms |
| First map ready                       |          897 ms |           976 ms |
| Reopen rendered map                   |           40 ms |            51 ms |
| Redraw after desktop journey switch   |                 |            74 ms |

Search over 40 sequential requests measured **9.22 ms p50 and 11.36 ms p95**. Network GeoJSON over 25 requests measured **2.70 ms p50 and 3.91 ms p95**. The GeoJSON serialized to 10,551 bytes and 1,296 bytes when gzipped. Initial planner JavaScript totaled 513,382 decoded bytes and 154,267 encoded bytes at both sampled widths. The 274,130-byte gzipped MapLibre chunk was absent from the initial planner assets.

After a warmup, all 16 map open-and-dismiss cycles left zero MapLibre canvases. Post-GC Chromium JavaScript heap was 8,186,820 bytes before the cycles, 9,180,996 after eight, and 8,729,596 after sixteen. This sample covers JavaScript heap and DOM cleanup. GPU memory and long-running browser behavior remain unmeasured.

## Verdict

**READY WITH DOCUMENTED LIMITATIONS.** The online fictional demonstration passed its tested search, map, and browser release gates. Screen-reader speech, physical mobile install and safe areas, target-host HTTPS checks, and the still-flagged MapLibre advisory are recorded above.

## Phase 7 files

- Documentation and deployment guidance in `README.md`, `docs/architecture.md`, `docs/functional-planner.md`, `docs/interactive-maps.md`, and `docs/release-readiness.md`.
- HTTP settings and endpoints in `next.config.ts`, `src/http/api-methods.ts`, `src/http/json.ts`, `src/app/api/journeys/search/route.ts`, `src/app/api/journeys/stops/route.ts`, and `src/app/api/maps/network/route.ts`.
- Response validation in `src/journeys/client-response.ts`, `src/journeys/contract.ts`, `src/journeys/http.ts`, `src/journeys/server.ts`, and `src/maps/client-response.ts`.
- Browser interaction and copy in `src/components/journey-planner.tsx`, `src/components/operational-journey.tsx`, `src/components/map-canvas.tsx`, `src/components/transport-map.tsx`, `src/maps/targets.ts`, `src/app/_planner/maps.css`, `src/app/osobni/page.tsx`, `src/app/spojeni/[id]/page.tsx`, and `messages/cs.json`.
- Tests in `tests/journey-api.test.ts`, `tests/maps.test.ts`, `tests/operational-planner.test.tsx`, and `tests/search/reference-audit.test.ts`.
