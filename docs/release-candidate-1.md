# CEDIS release candidate 1

**READY FOR PRIVATE PREVIEW**

RC1 builds on Phase 7 commit `69c4ee968472fae9deab3855149fc205047c6457` on `codex/rc1-release-candidate`. The candidate was verified on a local production server on 21 November 2026. No deployment was made.

## Security and privacy

The MapLibre advisory **GHSA-jrc7-96c5-q579 is resolved through a verified dependency update**. The advisory covers the attribution sanitizer walking a live list of attributes while removing entries, which can skip the next attribute. The 6.4.1 patch copies the live collection with `Array.from(elem.attributes)` before removal. The installed 5.24.1 backport lists fix #8189, and inspection of its `src/util/dom.ts` confirmed that it snapshots attribute names with `getAttributeNames` and applies an allowlist. The advisory's published range includes versions through 6.4.0, so the registry audit still matched 5.24.1 by version. CEDIS supplies its own local style and fictional provider GeoJSON, disables the library's attribution control, and renders its own static attribution and license. No external style or attribution input reached this path. [Official advisory](https://github.com/advisories/GHSA-jrc7-96c5-q579), [upstream sanitizer fix](https://github.com/maplibre/maplibre-gl-js/pull/8189), [5.24.1 release notes](https://github.com/maplibre/maplibre-gl-js/releases/tag/v5.24.1).

The lockfile now pins 6.19.0, above the advisory's 6.4.1 fixed version. The installed 6.19.0 source also snapshots attribute names before filtering. Both the full and production-only pnpm audits returned exit code 0 and zero advisories across all severities. The package's BSD 3-Clause notice matched the served copy byte for byte. [6.19.0 release notes](https://github.com/maplibre/maplibre-gl-js/releases/tag/v6.19.0), [v6 migration guide](https://maplibre.org/maplibre-gl-js/docs/guides/v5-to-v6-migration-guide/).

The v6 module worker is emitted as a versioned static asset, served locally as JavaScript, and loaded on demand alongside the map. The production Content Security Policy restricts default resources, scripts, styles, connections, workers and form submissions to the app's origin. Images may also use data URLs. Inline scripts and styles remain enabled for static Next.js hydration, the initial theme, and runtime positioning. The policy blocks framing, objects, external base URLs and external worker sources, and grants no `unsafe-eval` exception. API responses add `Cross-Origin-Resource-Policy: same-origin`, retain `Cache-Control: no-store`, and send no CORS permission or cookies in the checked cases. Existing MIME-sniffing and referrer protections remain in force. These browser policies supplement the preview host's access gate.

The search API validates JSON, field values and limits, and caps request bodies at 4,096 bytes for declared lengths and streamed bodies. Tested error responses return typed messages without stack traces or local paths. The API services import `server-only` and the client uses relative, validated JSON endpoints. Public browser source maps were disabled and the worker's map URL returned 404. The source and tracked-file scan found no public environment variables, common credential signatures, or application logging of journey queries. Source review is bounded to this checkout and lockfile.

The 16 stops and 22 directional patterns came from `cedis-demo`. Search results were marked fictional and other provider IDs were rejected. PID, IDSOK and OpenTripPlanner remain disconnected. CEDIS has no account system, real payments, analytics, cloud journey history or service worker. The browser stores only the theme preference locally, and keeps current searches in session state. First use and new searches require the app and its APIs to be online. The verified pages preserve both notices.

> Fiktivní demonstrační data. Nejde o skutečný odjezd ani o provozovanou dopravu.
>
> Schematické znázornění. Trasy neodpovídají skutečné dopravní infrastruktuře.

## Verification

The test environment used Windows, Node.js 24.15.0, pnpm 12.10.1, Next.js 16.4.6, Playwright 1.65.1 and axe-core 4.14.1. RC1 preserved the original 297 tests. The map component test mock now supplies the v6 worker setter. Canonical timetable data, route ranking and provider logic are unchanged.

| Command                                            | Result                                                                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                   | Succeeded in a fresh directory with the committed manifests. Recheck with `--offline` also passed using the local package cache.            |
| `pnpm format:check`                                | Passed.                                                                                                                                     |
| `pnpm lint`                                        | Passed with zero warnings.                                                                                                                  |
| `pnpm typecheck`                                   | Next.js route types and strict TypeScript passed.                                                                                           |
| `pnpm test`                                        | 297 passed across 14 files.                                                                                                                 |
| `pnpm build`                                       | Turbopack production build passed and generated 16 static pages.                                                                            |
| `pnpm start --hostname 127.0.0.1 --port 3082`      | The local-only server started. The final audit used the same Next.js entry point through Node directly to retain a separate server session. |
| `pnpm audit --json` and `pnpm audit --prod --json` | Both passed with zero advisories.                                                                                                           |
| `node http-rc1.mjs`                                | 74 live checks, including 24 concurrent requests and all three approved journeys.                                                           |
| `node browser-rc1.mjs`                             | 10 browser and viewport combinations passed. The extended Chromium checks passed.                                                           |
| `node targeted-rc1.mjs`                            | Confirmed validation semantics, inspector focus restoration, touch panning, control sizes and extended cleanup.                             |

The live HTTP check covered named pages, manifest and declared icon dimensions, the served license and worker MIME type, same-origin headers, a cross-origin preflight, API methods and error bodies, accepted and rejected payloads, and the provider geometry. The approved fixture date was 8 February 2027 with an 08:00 departure threshold. Times are Prague local time.

| Fixture                                | Result                                                                                    |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| A, Hrádek to Lhotice                   | R-101 to R-301, 08:04–08:51 with an 11-minute rail transfer at Nový Brod, nádraží.        |
| B, Staré Údolí to Nový Brod, nemocnice | R-502 to T-1, 08:02–08:42 with an eight-minute rail-to-tram transfer at the same station. |
| C, Javorov to Velín, hostinec          | B-24, 08:06–08:57 with zero transfers and the 08:34–08:36 station dwell.                  |

For a local repeat, save the three audit scripts from the evidence in a separate directory and set `$qaDirectory` to its absolute path. Open PowerShell at the repository root so the HTTP script can read the production assets and package license. Run the following with the test server running.

```powershell
npm install --prefix $qaDirectory playwright@1.65.1 axe-core@4.14.1
& (Join-Path $qaDirectory 'node_modules/.bin/playwright.cmd') install chromium firefox webkit
$env:CEDIS_QA_URL = 'http://127.0.0.1:3082'
$env:CEDIS_QA_SHOTS = Join-Path $qaDirectory 'evidence'
$env:CEDIS_QA_REPORT = Join-Path $env:CEDIS_QA_SHOTS 'browser-report.json'
node (Join-Path $qaDirectory 'http-rc1.mjs')
node (Join-Path $qaDirectory 'browser-rc1.mjs')
node (Join-Path $qaDirectory 'targeted-rc1.mjs')
```

## Browser and accessibility results

Chromium 159.0.8154.6 covered 320, 375, 768, 1024, 1440 and 1920 px. Firefox 159.0 and WebKit 27.2 covered 375 and 1440 px. The test performed search, keyboard combobox selection, date and time entry, itinerary and map selection, map zoom and fit, and return to the selected result. It checked theme persistence, the fixed mobile dock, both warnings, width overflow, and same-origin worker loading. Chromium and WebKit emulated mobile viewports and tapped map stops. Chromium also covered touch panning, timed-stop fallback, simulated network and WebGL failures, retry, and manifest installability diagnostics. At 375 px, the three enabled dock links had a minimum size of 63×59 CSS px. The map zoom and fit buttons and five visible markers each measured at least 44×44 CSS px.

Axe found zero violations in 12 scans using its WCAG 2.0, 2.1 and 2.2 A/AA rules. Coverage included dark mobile and light desktop search, detail and map states, plus six standalone routes. The extended checks found no horizontal overflow at 640 and 320 px as viewport equivalents of 200% and 400% zoom, or with 200% root text size. Manual input at 320 px covered the skip link, visible focus, an invalid field's error association, combobox dismissal and selection, focus on the itinerary heading and map inspector, the timed text list, and return to the same journey card. A targeted browser check confirmed that closing the map inspector restores focus to its marker. WebKit's default Tab sequence skipped the link in the headless test. The test activated it directly and confirmed its destination. Recheck Safari with full keyboard access and VoiceOver.

Physical iOS and Android hardware and screen-reader speech were unavailable. Safe-area behavior under OS insets, keyboard occlusion, native pinch zoom, screen-reader announcements, and a real installed launch remain open. Chromium's local installability check reported zero errors. The checks establish coverage for the tested flows and leave overall WCAG 2.2 AA conformance unassessed.

## Production performance

Measurements use the local production build and software WebGL on the same Windows host as [Phase 7](release-readiness.md). Browser timings include automation overhead. The API sample includes JSON decoding after six warmups per endpoint.

| Check                                    |             Phase 7 |                 RC1 |
| ---------------------------------------- | ------------------: | ------------------: |
| Planner JavaScript, decoded / encoded    | 513,382 / 154,267 B | 513,533 / 154,390 B |
| Search API, p50 / p95 over 40 requests   |     9.22 / 11.36 ms |     8.76 / 10.69 ms |
| Network API, p50 / p95 over 25 requests  |      2.70 / 3.91 ms |      3.21 / 4.11 ms |
| Planner enabled, 375 / 1440 px           |        262 / 530 ms |        257 / 591 ms |
| Search to visible results, 375 / 1440 px |         65 / 101 ms |          51 / 73 ms |
| First map ready, 375 / 1440 px           |        897 / 976 ms |        930 / 943 ms |
| Reopen rendered map, 375 / 1440 px       |          40 / 51 ms |          35 / 59 ms |
| Map redraw on desktop journey switch     |               74 ms |               48 ms |

The fictional network stayed at 10,551 serialized bytes and 1,296 bytes gzipped. The lazy MapLibre chunk grew from 274,130 to 292,030 bytes gzipped. The v6 module worker adds 158,316 bytes gzipped as a separate, cacheable asset. Both stay out of the initial planner load. The first-map samples changed by 33 ms on mobile and 33 ms on desktop, in opposite directions. Measure first draws on a phone over the intended preview connection.

The initial 16-cycle run left zero canvases after every dismissal. Phase 7 post-GC heap was 8,186,820 bytes at baseline, 9,180,996 after eight cycles and 8,729,596 after sixteen. RC1 measured 8,216,540, 9,333,096 and 9,612,380 bytes.

A second comparison used the same 375 px browser scenario and 48 open-and-dismiss cycles on separate local production builds of Phase 7 and RC1. After the first map warmup, post-GC heap was 8,623,020 bytes on Phase 7 and 8,710,428 on RC1. After 48 cycles it was 9,473,608 and 10,626,488 bytes, respectively. Every dismissal left zero canvases. At each eight-cycle sample RC1 had zero live page workers and Phase 7 reported one. The page DOM count did not grow across the RC1 samples. Heap grew at a slower rate in the final 16 cycles and was 1,152,880 bytes above Phase 7 at the last sample. These measurements do not identify the cause or establish a steady state. GPU memory, long-running use and physical-device behavior remain unmeasured.

## Remaining findings

| Severity        | Open verification                                                                                                                                                                                                                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical / High | No open finding identified in the audited dependency tree, application configuration or tested routes.                                                                                                                                                                                              |
| Medium          | Target-host HTTPS, edge access controls and HTTP behavior still require a private preview smoke pass. Physical iOS and Android and screen-reader speech remain public demonstration gates.                                                                                                          |
| Low             | The larger lazy MapLibre download and post-GC heap increase merit measurement on representative mobile hardware. WebGL 2 is required for the interactive canvas. Without it, the timed itinerary remains available. One tooling deprecation was reported for ESLint 9.39.5, with no audit advisory. |

## Private HTTPS preview and rollback

1. Use conventional Next.js hosting with Node.js 24.15 through 24.x and pnpm 12.10.1. Build from this commit and its lockfile using the checks above. Run `pnpm start` on a private port behind a TLS reverse proxy or use the host's Next.js adapter. Serve the app, APIs, manifest, hashed static assets and `public/` files from one HTTPS origin. Keep source, server build files and dependency directories outside the static document root.
2. Restrict ingress to invited reviewers using the host's VPN, identity proxy or equivalent access gate. Apply it to API and static routes as well. Set the host's normal body size, timeout and rate limits. Retain the app CSP, same-origin API policy and `no-store` headers. Keep access logs to operational status and timing and exclude bodies, full journey parameters and visitor identifiers. No app credentials, public environment variables or external transport accounts are required.
3. On the preview origin, confirm the certificate, redirect policy and unauthenticated denial. Verify both themes and hydration, the module worker MIME type, journey searches and map fallbacks, manifest and icons, warning copy, and no cross-origin or unauthorized provider requests. Confirm that generic host errors expose no internals.
4. Roll back to the most recent known-good, audited preview artifact built from a pinned commit and lockfile. Repeat these smoke checks. If this is the first preview and no compatible artifact exists, take the preview offline. There are no schema or account migrations. Phase 7 remains an offline comparison checkpoint with its historical registry finding.

### Physical-device and screen-reader checklist

- Open the authorized HTTPS preview in iOS Safari and Android Chrome. Check portrait and landscape insets, warning copy, the fixed dock and scrolling at the top and bottom of the screen.
- Type and select stops using the virtual keyboard, then change date and time. Confirm that the keyboard and safe areas leave suggestions, validation text and submission reachable.
- Search a transferred and a direct trip. Tap map stops, pan and pinch, then use zoom, fit and the timed text list. Dismiss the map, switch connections, reopen it and check light and dark appearance.
- Install from each browser when supported. Launch in standalone mode and check icons, theme persistence, navigation, warnings and recovery after a network failure.
- With VoiceOver and TalkBack or a desktop screen reader, verify combobox option announcements, invalid fields, results updates, detail and inspector focus, stop timing, and back navigation. Confirm Safari keyboard traversal with the system keyboard navigation option enabled.
