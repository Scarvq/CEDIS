# CEDIS release candidate 2

**READY WITH MANUAL VERIFICATION REQUIRED**

RC2 starts from RC1 commit `66bc612ff17c9f6cfc8959bac2b12c6500a3e822` on `codex/rc2-private-preview`. The private HTTPS gate passed on loopback on 21 November 2026. External deployment, accounts, and reviewer access remain pending separate approval. The planner UI, canonical timetable, search engine, providers, map code and dependency lockfile are unchanged.

## Hosting comparison

Plan details were checked on 21 November 2026. Costs are in USD before any tax.

| Option             | Next.js and API execution                                                                                                                                                                       | HTTPS and private access                                                                                                                                                                                                  | Limits, cost and rollback                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel             | Native Next.js builds and Node.js route handlers. The managed option has the least build setup.                                                                                                 | Managed HTTPS. Hobby offers Vercel Authentication under Standard Protection, which excludes production domains. Password Protection requires a paid plan. A private-only project needs every reachable hostname verified. | Hobby is free for personal, noncommercial use and includes 4 CPU-hours and one million function invocations. Pro starts at $20/month. Password Protection adds $20/month per protected Pro project. Hobby production rollback is limited to the immediately previous deployment. [Protection](https://vercel.com/docs/deployment-protection) · [Password pricing](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/password-protection) · [Hobby limits](https://vercel.com/docs/plans/hobby) · [Pro pricing](https://vercel.com/docs/plans/pro-plan) · [Rollback](https://vercel.com/docs/deployments/rollback-production-deployment)                            |
| Cloudflare Workers | Route handlers can run through vinext or the OpenNext adapter. The documented default, vinext, is in beta. The adapter and Workers runtime would need their own regression pass for this build. | Managed HTTPS. Cloudflare Access can restrict the private hostname to reviewer identities. Any default Worker URL and alternate hostname must also be protected or disabled.                                              | Workers Free allows 100,000 requests/day and 10 ms of CPU per invocation, with 128 MB per isolate. Workers Paid starts at $5/month, with usage charges. Access has a separate free offering for small teams. Workers can roll back to a previously deployed version. [Next.js guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) · [Limits](https://developers.cloudflare.com/workers/platform/limits/) · [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Access plans](https://www.cloudflare.com/plans/zero-trust-services/) · [Rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) |
| Node.js and Caddy  | Runs the exact Next.js build locally verified for RC1 and RC2. The APIs run in full Node.js. The operator manages the host, firewall, certificates and updates.                                 | Caddy terminates HTTPS and checks a separate reviewer credential for every request before proxying. Next.js listens on loopback.                                                                                          | No paid framework or proxy tier. An existing isolated host can have no incremental hosting charge. A later rented host and DNS carry operator-selected recurring costs. Capacity and rollback depend on the host and retained artifacts. [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting) · [Caddy HTTPS](https://caddyserver.com/docs/automatic-https) · [Caddy Basic auth](https://caddyserver.com/docs/caddyfile/directives/basic_auth)                                                                                                                                                                                                                             |

**Recommendation.** Use Node.js behind Caddy on an isolated preview host. This keeps the production runtime and same-origin worker that passed local verification, covers every route with one server-side gate, and requires no application account system or Cloudflare-specific build adapter. Caddy 2.11.9 was verified locally. [Caddy release](https://github.com/caddyserver/caddy/releases/tag/v2.11.9)

## Private access and deployment

The [Caddyfile](../deploy/preview/Caddyfile) is HTTPS-only and defaults to loopback. Its gate covers pages, APIs, the manifest, icons, the license, fonts and all bundled assets. Each reviewer has a separately revocable, high-entropy password. Caddy imports bcrypt hashes from a restricted file outside the checkout. The browser's HTTP Basic prompt sends credentials in an Authorization header over HTTPS. Caddy strips the credential headers before forwarding. There are no custom sessions, client-side route guards, URL tokens or credential variables in the application.

Anonymous and invalid requests receive a generic HTTP 401 with a Basic challenge. Caddy adds `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow, noarchive` to preview responses. The latter is an indexing directive. Caddy's authentication is the access control. Caddy caps inbound bodies at 16 KiB and bounds header, body and upstream response waits. The search API still enforces its 4,096-byte JSON limit and typed errors. Caddy leaves the application's CSP and same-origin API protections in place. Access logging is disabled in the template. Keep host monitoring to operational health, counts and timings, without recording credentials, request bodies or journey queries.

| Setting                                                          | Scope                        | Value                                                                                                                                                       |
| ---------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CEDIS_PREVIEW_SITE`                                             | Caddy                        | HTTPS hostname with optional port. Defaults to `localhost:3443` for the local check. Set the separate approved preview hostname on the host.                |
| `CEDIS_PREVIEW_BIND`                                             | Caddy                        | Interface address for the HTTPS listener. Defaults to `127.0.0.1`. Use the host's designated preview interface remotely.                                    |
| `CEDIS_PREVIEW_APP_PORT`                                         | Caddy and Next start command | Defaults to `3082`. Start Next.js on the same port with `--hostname 127.0.0.1`.                                                                             |
| `CEDIS_PREVIEW_USERS_FILE`                                       | Caddy                        | Required absolute path to a protected file with one username and bcrypt hash per line. Generate hashes using the interactive `caddy hash-password` command. |
| `CEDIS_PREVIEW_SMOKE_ORIGIN` and `CEDIS_PREVIEW_SMOKE_AUTH_FILE` | Node smoke check             | HTTPS origin and absolute path to a private JSON file containing `user` and `password`. Use a disposable authorized reviewer and keep its file outside Git. |
| `NODE_EXTRA_CA_CERTS`                                            | Local Node smoke check       | Path to the temporary loopback CA's public certificate. A publicly trusted certificate on the approved hostname uses the client's normal trust.             |

Next.js requires Node.js 24.15 through 24.x and pnpm 12.10.1. The app needs no database, provider keys, or public build variables. Use the same built artifact for the proxy smoke check so it can find the hashed font and worker files.

### Automated checks and future operator steps

1. **Automated build.** Check out the exact approved RC2 commit from a clean checkout and run the commands below. Retain the commit, lockfile and complete build artifact for rollback. Only the normal Next.js routes serve assets. Keep server code, source and dependency directories out of any static document root.
2. **Manual host setup after approval.** Assign a dedicated preview hostname and host firewall rules. Expose HTTPS on the preview interface and keep the Next.js port and Caddy administration unavailable remotely. Provision CA trust for that hostname. With Caddy ACME and only port 443 exposed, allow the TLS-ALPN challenge to reach Caddy, or provision a trusted certificate using the host's approved certificate process. The template has no cleartext application listener. Restrict edge ingress to the intended reviewer network where available and use the host's connection and rate limits. Keep preview DNS, users, logs, release directories and proxy rules separate from future public hosting.
3. **Manual reviewer setup.** Generate a different password per reviewer in a password manager. Create its hash with `caddy hash-password` without passing the password as a command-line argument. Add only the username and hash to the protected reviewer file. Start Next.js under the app supervisor. Validate and start the proxy under its service account.
4. **Automated health and smoke.** Check that the uncredentialed HTTPS origin produces a generic 401 and that the authorized catalog is fictional and healthy. Run the checked-in smoke test from the same release build with an authorized disposable reviewer. It checks access, APIs, files and modest concurrent load. From outside the preview host, verify hostname trust, the absence of a reachable direct Next.js port, and 401 responses at all intended hostnames. Allow reviewer access only after those checks pass. Open an authorized browser and confirm hydration, warnings, worker MIME type, maps and icon delivery.
5. **Manual revoke and roll back.** Remove a reviewer from the protected file, validate Caddy, and restart it through the service manager. Confirm the former credentials get 401 and a remaining authorized reviewer still passes smoke. For rollback, restore the previous audited build behind the same current access gate and rerun smoke. Retain the current reviewer list, so a code rollback cannot restore revoked access. If the first preview fails and there is no known-good artifact, take the preview listener offline. There are no application data migrations.

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm audit --json
pnpm audit --prod --json

pnpm start --hostname 127.0.0.1 --port 3082
```

With the application running and the Caddy environment configured in a separate shell:

```sh
caddy validate --config deploy/preview/Caddyfile --adapter caddyfile
caddy run --config deploy/preview/Caddyfile --adapter caddyfile
```

Run `node deploy/preview/smoke.mjs` from the repository root in a separate shell after setting its origin, credential file and, for the loopback configuration, `NODE_EXTRA_CA_CERTS`. For the local test only, a separate temporary Caddy storage directory supplied the CA. No system trust store was changed.

## Verification evidence

| Check                                  | RC2 result                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen package installation            | Passed in a fresh temp directory with the unchanged manifests.                                                                                                                                                                                                                                                                                            |
| Prettier, ESLint and strict TypeScript | Passed. ESLint emitted zero lint warnings.                                                                                                                                                                                                                                                                                                                |
| `pnpm test`                            | 297 passed in 14 test files.                                                                                                                                                                                                                                                                                                                              |
| Production build and start             | Passed on Node.js 24.15.0, pnpm 12.10.1 and Next.js 16.4.6. The Turbopack build generated 16 static pages. The server was started with `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3082`. Next.js and Caddy both bound to `127.0.0.1` during the test.                                                                        |
| Direct live HTTP                       | 74 checks passed, including 24 concurrent requests and the three approved journeys, API validation and errors, CSP, same-origin behavior, 16 stops and 22 directional routes.                                                                                                                                                                             |
| HTTPS smoke                            | 23 anonymous or invalid requests denied and 87 authorized checks passed, including 24 concurrent searches. Covered all five required paths and the bundled font, JavaScript, worker, manifest, icons and license resources. Auth rejections took precedence on preflight and oversized unauthenticated posts. Cleartext to the TLS listener returned 400. |
| Access lifecycle                       | A missing reviewer file failed validation. After a Caddy restart, the removed credential got 401 on all five required routes and a replacement reviewer could load the catalog. With Next.js stopped, anonymous visitors still got 401 and authorized reviewers got a generic 502.                                                                        |
| Browser through the proxy              | Firefox 159.0 at 375 px completed the Basic challenge, loaded the planner, operated search and rendered the same-origin MapLibre worker over TLS 1.3. Certificate verification used a disposable Firefox profile with only the test CA added. No CSP violations, failed authenticated assets or third-party requests were observed.                       |
| Dependency audits and secrets          | Both pnpm audits returned zero advisories. The review checked tracked filenames and common credential signatures across source and configuration. No matches were found. The fresh install emitted slow-download notices for some registry tarballs and completed.                                                                                        |

The browser test commands below use the audit scripts included with the QA evidence. Install Playwright 1.65.1 and axe-core 4.14.1 into a separate QA directory with those scripts, then install that Playwright release's Chromium, Firefox and WebKit. Run from the project root with the loopback production app active.

```powershell
$env:CEDIS_QA_URL = 'http://127.0.0.1:3082'
$env:CEDIS_QA_SHOTS = Join-Path $qaDirectory 'evidence'
$env:CEDIS_QA_REPORT = Join-Path $env:CEDIS_QA_SHOTS 'browser-report.json'
node (Join-Path $qaDirectory 'http-rc1.mjs')
node (Join-Path $qaDirectory 'browser-rc1.mjs')
node (Join-Path $qaDirectory 'targeted-rc1.mjs')
node (Join-Path $qaDirectory 'accessibility-rc2.mjs')
```

The Firefox HTTPS check used the same Caddy origin and a disposable Firefox profile with the test CA added to its NSS database. To repeat, prepare a disposable profile and import the local CA using Mozilla NSS tools or the browser's certificate settings in that profile. Set `CEDIS_QA_URL` to the HTTPS origin, keep the preview smoke credential file available, and run the following with the QA dependencies already installed.

```powershell
$env:CEDIS_QA_FIREFOX_EXE = $qaFirefoxExecutable
$env:CEDIS_QA_FIREFOX_PROFILE = $qaFirefoxProfile
node (Join-Path $qaDirectory 'browser-https-rc2.mjs')
```

## Mobile, PWA and accessibility

Chromium 159.0.8154.6 passed at 320, 375, 768, 1024, 1440 and 1920 px. Firefox 159.0 and WebKit 27.2 passed at 375 and 1440 px. The matrix and extended Chromium checks exercised search, dates and time, touch emulation, the fixed bottom dock, map selection, theme persistence, offline recovery, and WebGL failure and retry. Chromium reported zero installability errors and served a standalone manifest with valid 192×192 and 512×512 icons. Headless Chromium could not emulate standalone display mode or open a standalone app window. Actual install, installed warnings and operating system integration remain unverified.

Axe had zero violations across 12 WCAG A/AA scans. Targeted Chromium checks confirmed the Czech invalid field explanation in the accessibility tree, named and selected combobox options after entering accent marks, live loading and result count, heading and marker focus, return to the selected result, and timed text for the map. Dock transitions changed from 140 ms to zero when reduced motion was active. The 375 px dock links were at least 63×59 CSS px. The checked map controls and five visible markers were at least 44×44 CSS px. The browser checks also passed at 200% root text size and at viewport widths representing 200% and 400% reflow. WebKit's default keyboard traversal skipped the skip link in automation, so the test activated it directly and checked its destination.

Physical iOS and Android devices and verifiable screen-reader speech were unavailable. Browser checks establish authoring semantics and behavior in tested flows. WCAG 2.2 AA conformance and the order, completeness and timing of actual spoken announcements remain unverified.

### Manual iOS Safari and Android Chrome checklist

- Use the approved private HTTPS hostname. With portrait and landscape orientations, check display cutouts, the safe-area insets, both warning messages and the fixed dock while scrolling.
- Use the Czech keyboard to enter diacritics, choose autocomplete options, handle an invalid field, set date and time and apply filters. Confirm the keyboard leaves suggestions, errors and the submit action reachable.
- Open a transferred and a direct journey. On iOS check Safari Back and the in-app back controls. On Android also check the system back gesture or button and the software keyboard's back action.
- Tap the map stops, pan, pinch, use zoom and fit, open the timed text list, switch connections, change the theme and verify it persists. Repeat with the network off and restore connectivity to check retry and the itinerary fallback.
- Install from each browser when offered. Launch from the home screen and confirm standalone navigation, safe areas, both warnings, icons, theme persistence and private access, including the initial authentication prompt if the browser scopes installed credentials separately.
- With NVDA, VoiceOver or TalkBack, listen for option names and state, announced validation and search updates, itinerary headings, transfer wait, map inspector and stop-list names. Check focus after dismissal and Safari keyboard navigation with full keyboard access enabled.

The preview remains fictional and same-origin. The observed pages and maps preserved the warnings below. No PID, IDSOK or OpenTripPlanner integration was enabled.

> Fiktivní demonstrační data. Nejde o skutečný odjezd ani o provozovanou dopravu.
>
> Schematické znázornění. Trasy neodpovídají skutečné dopravní infrastruktuře.

## Performance and stability

Loopback timings are measured using the same Chromium software WebGL setup and fixture date as [RC1](release-candidate-1.md). Browser times include automation overhead. API timing uses 40 warmed sequential searches with JSON decoding.

| Measurement                                       |                      RC1 |                      RC2 |
| ------------------------------------------------- | -----------------------: | -----------------------: |
| Direct search p50 / p95                           |          8.76 / 10.69 ms |          8.48 / 10.06 ms |
| HTTPS proxy search p50 / p95                      |                        — |          8.56 / 10.32 ms |
| Planner enabled at 375 / 1440 px                  |             257 / 591 ms |             320 / 588 ms |
| Search to results at 375 / 1440 px                |               51 / 73 ms |               53 / 84 ms |
| First map at 375 / 1440 px                        |             930 / 943 ms |             922 / 944 ms |
| Reopen map at 375 / 1440 px                       |               35 / 59 ms |               75 / 50 ms |
| Map redraw on desktop journey switch              |                    48 ms |                    66 ms |
| Initial planner JavaScript, decoded / encoded     |      513,533 / 154,390 B |      513,533 / 154,390 B |
| 48-cycle post-GC heap, after warmup → last sample | 8,710,428 → 10,626,488 B | 8,713,444 → 10,641,556 B |

The renderer and worker remained lazy, at 292,030 B and 158,316 B gzipped respectively. The varied reopen times came from single browser samples on each width. Since the application and bundles are unchanged, the timings do not establish a sustained regression. Every dismissal in the 48-cycle run left zero canvases, and every memory sample reported zero live page workers. DOM counts were stable after the first sample. The heap trend was close to RC1 and still rose over the run. A steady state, long-running GPU memory and mobile behavior remain unmeasured. Direct and proxied searches each passed 24 concurrent requests.

## Remaining gates

- **Before sharing a preview.** Obtain deployment approval and validate public CA trust or approved managed trust, every ingress hostname, the firewall, direct-origin isolation, and authentication on the actual target host. The local Caddy result applies to the tested template.
- **Before broader use.** Complete physical phone and installed PWA checks and listen to actual screen-reader output. Confirm long-session behavior on representative hardware.
