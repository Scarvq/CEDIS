# CEDIS release candidate 3

**READY FOR DEPLOYMENT APPROVAL**

RC3 starts from RC2 commit `f2821f65a33cf4c00525c747f434e19145b15adb` on `codex/rc3-deployment-preparation`. This checkout had no remote or designated hosting environment, and the supplied materials named no preview server or DNS account. All application traffic and lifecycle testing stayed on the local machine. The planner, journey engine, canonical data, providers, and maps are unchanged.

## Deployment plan

Caddy is the only web-facing process. It redirects HTTP to the named HTTPS origin, obtains and renews the certificate there, and authenticates every application, API, and asset request. It proxies to Next.js on `127.0.0.1:3082`. The Linux service runs the read-only standalone application as `cedis-preview`, with no application credentials or external provider configuration. Caddy's existing service account handles certificates and reviewer authentication. [Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output) · [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

Before approving deployment, supply or designate:

- An Ubuntu or comparable systemd host, its CPU architecture, operating system, and administrator-approved way to reach it. For a few testers, start with 2 vCPUs and 2 GiB RAM if building on the host, and enough disk for the build tools, proxy state, logs and at least two releases. Size it again after measuring the host.
- A dedicated preview hostname and the approved operator for its DNS records. Publish an A record for the chosen address. Add AAAA only when IPv6 reaches the same protected proxy. Confirm the Caddy interface, certificate issuance method, and firewall rules. Typical public ACME automation needs TCP 80 or 443 reachable for its challenge. A VPN-only preview needs an approved certificate or DNS-validation arrangement that fits its ingress.
- The intended reviewer count and access approver, any permitted network ranges, the release operator, maintenance window, and rollback contact. Keep reviewer names and credentials in the approved private channel, outside Git and the application.
- Explicit approval to deploy to the specified host and make the specified DNS and firewall changes. Then verify TLS, the access gate and origin isolation from a separate client before sharing access.

On the isolated host, expose TCP 80 for redirects and certificate validation, and TCP 443 for the protected site. Keep the application port and Caddy administration off the remote network. Limit administrative access to the approved channel. Use an ingress allowlist and connection limits appropriate to the reviewer group.

## Prepare the artifact

Use Node.js 24.15.0, pnpm 12.10.1, and the frozen lockfile. Build on the target operating system, architecture and libc. The supplied archive targets Linux x86-64 with glibc, verified on Ubuntu 24.04 under WSL. A release artifact includes the traced production server and dependencies, the built static assets and public files. It runs without pnpm or a dependency install. The packager refuses an existing output directory, public source maps, credential-like files, and symbolic links escaping the artifact.

From a clean checkout at the approved Git commit, run:

```sh
git rev-parse HEAD
git status --short
test "$(node --version)" = v24.15.0
test "$(pnpm --version)" = 12.10.1
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm audit --json
pnpm audit --prod --json
NEXT_TELEMETRY_DISABLED=1 pnpm build

release_id=$(git rev-parse HEAD)
staging=$(mktemp -d)
node deploy/preview/package.mjs "$staging/app"
tar -C "$staging/app" -czf "cedis-$release_id-linux-x64.tar.gz" .
sha256sum "cedis-$release_id-linux-x64.tar.gz" > "cedis-$release_id-linux-x64.tar.gz.sha256"
```

Build worktrees require no `.env` files. Keep proxy configuration, CA keys and reviewer credentials outside the checkout and archive. Next.js packages files traced during its build, so use a clean source checkout and compare the release checksum. [Next.js environment files and output tracing](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)

## Install after approval

1. Obtain the pinned Node runtime from its official distribution and verify its checksum. Install it outside the release, with `/opt/cedis-preview/node/bin/node` pointing at the verified binary. Install the official Caddy service on the dedicated host with web ingress closed during setup. Keep only this preview's configuration on that Caddy instance. [Running Caddy as a service](https://caddyserver.com/docs/running)
2. Create the unprivileged app service account once and install the provided units and environment templates from the approved checkout. The paths and permissions below assume the official `caddy` service account. The app unit pins loopback, disables framework telemetry, restarts on failure, grants no capabilities, and sets memory, process and file limits. [systemd execution settings](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html) · [systemd resource control](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html)

```sh
sudo useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin cedis-preview
sudo install -d -m 0755 /srv/cedis-preview/releases
sudo install -d -o root -g caddy -m 0750 /etc/cedis-preview
sudo install -m 0644 deploy/preview/cedis-preview.service /etc/systemd/system/
sudo install -m 0644 deploy/preview/app.env.example /etc/cedis-preview/app.env
sudo install -o root -g caddy -m 0640 deploy/preview/caddy.env.example /etc/cedis-preview/caddy.env
sudo install -m 0644 deploy/preview/Caddyfile /etc/caddy/Caddyfile
sudo install -d /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/cedis-preview/caddy.env\n' |
  sudo tee /etc/systemd/system/caddy.service.d/cedis-preview.conf >/dev/null
sudoedit /etc/cedis-preview/caddy.env
sudo systemd-analyze verify /etc/systemd/system/cedis-preview.service
```

| Setting                                                  | Meaning                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App `PORT` and Caddy `CEDIS_PREVIEW_APP_PORT`            | Match both to 3082 unless changing the private port deliberately. The unit fixes the Next.js bind to `127.0.0.1`.                                                                                                                                                                                                                                                                        |
| `CEDIS_PREVIEW_HOST`                                     | The approved DNS hostname, without a scheme or port. Local default is `localhost`.                                                                                                                                                                                                                                                                                                       |
| `CEDIS_PREVIEW_BIND`                                     | The designated Caddy interface. Local default is `127.0.0.1`. Choose a remote interface consistent with the host firewall and DNS.                                                                                                                                                                                                                                                       |
| `CEDIS_PREVIEW_HTTP_PORT` and `CEDIS_PREVIEW_HTTPS_PORT` | 80 and 443 on the approved host. Loopback defaults are 3080 and 3443.                                                                                                                                                                                                                                                                                                                    |
| `CEDIS_PREVIEW_USERS_FILE`                               | Absolute path to the protected reviewer hash file. The service example uses `/etc/cedis-preview/reviewers.caddy`.                                                                                                                                                                                                                                                                        |
| Smoke test variables                                     | `CEDIS_PREVIEW_SMOKE_ORIGIN` is the HTTPS origin. `CEDIS_PREVIEW_SMOKE_HTTP_ORIGIN` checks the HTTP redirect when supplied. `CEDIS_PREVIEW_SMOKE_ARTIFACT` is the extracted release directory. `CEDIS_PREVIEW_SMOKE_AUTH_FILE` points to a private, disposable reviewer JSON file with `user` and `password` fields. `NODE_EXTRA_CA_CERTS` is used only for an approved private test CA. |

3. For each reviewer, generate a unique high-entropy password with the approved password manager. Run interactive `caddy hash-password --algorithm bcrypt` and add only the username and hash to the protected reviewer file, one space-delimited pair per line. Give each reviewer only their own credential through the approved channel after the off-host checks pass. Caddy requires TLS 1.2 or 1.3 and removes credential headers before forwarding. The template sets HSTS and indexing and caching controls, preserves the app CSP, rejects mismatched hostnames, and limits request size and time. Generic proxy errors reveal no upstream detail. [Caddy Basic authentication](https://caddyserver.com/docs/caddyfile/directives/basic_auth)
4. Verify the artifact checksum and extract it into a fresh, root-owned release directory. Switch the `current` link atomically. Retain the former target if there is one. Validate the Caddy configuration with the installed service environment before starting either service.

```sh
archive="cedis-$release_id-linux-x64.tar.gz"
sha256sum -c "$archive.sha256"
release="/srv/cedis-preview/releases/$release_id"
sudo mkdir -m 0755 "$release"
sudo tar --no-same-owner -xzf "$archive" -C "$release"
sudo test -r "$release/server.js"
sudo -u cedis-preview test -r "$release/server.js"
sudo -u caddy sh -c 'set -a; . /etc/cedis-preview/caddy.env; set +a; exec /usr/bin/caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile'

previous=$(readlink /srv/cedis-preview/current 2>/dev/null || true)
link="/srv/cedis-preview/.switch-$release_id-$$"
sudo ln -s "$release" "$link"
sudo mv -Tf "$link" /srv/cedis-preview/current
sudo systemctl daemon-reload
sudo systemctl enable cedis-preview caddy
sudo systemctl restart cedis-preview
sudo systemctl restart caddy
```

Have `/etc/cedis-preview/reviewers.caddy` installed as `root:caddy` with mode `0640` before validation. Keep `previous` in the change record. On an existing installation, back up its service configuration and reviewer hashes securely before replacing them. Use a restart for proxy configuration changes because the Caddy admin API is off.

## Post-start verification and recovery

- On the host, use `ss -ltn` to confirm Next.js listens only on loopback and the approved Caddy interface owns the web ports. Check `systemctl status cedis-preview caddy`.
- From a separate client, open the URL with standard certificate validation enabled. Verify that HTTP redirects to the dedicated HTTPS origin, unauthenticated pages, APIs and assets return 401, alternate names and direct IP requests return no app content, and the private application port cannot be reached. Check DNS records and firewall behavior on both address families used by the hostname. These are required target-host checks.
- With the smoke environment set, run `node deploy/preview/smoke.mjs` from the approved checkout. The script checks authorization, the fictional catalog, direct and transfer journeys, route geometry, browser assets and icons, source-map and internal-file denials, API failure behavior, and 24 concurrent searches. Use an authenticated browser to open a result and the map and confirm both warnings, a same-origin worker and no external timetable requests.
- To revoke a reviewer, remove that line from the protected hash file, validate Caddy with the same environment, restart it, and recheck former and surviving credentials. Changing or rolling back the app leaves the reviewer list in place.
- For rollback, point a new temporary link at the recorded intact release and use `sudo mv -Tf` as above to replace `current`, then restart Next.js and rerun smoke. If there is no audited prior build, stop the Caddy listener and app until the issue is resolved. A proxy failure must never be worked around by opening the app port.

### Monitoring and backups

Record process state and restart counts, generic reverse-proxy errors, authenticated health status, API failure rates and aggregate latency. Check process RSS, CPU, disk and log usage with `systemctl show`, `ps` and `df -h`. Watch Caddy certificate renewal errors and probe the certificate expiry from an authorized monitor. Keep access logs off unless there is a defined operational need. Avoid logging credentials, queries, bodies and visitor identifiers. Retain an encrypted copy of the proxy and service configuration and reviewer hashes, protected Caddy certificate state, and two known-good release archives with their checksums. There are no user records or database migrations. Review dependency advisories before each upgrade and repeat smoke after changes.

## Local verification

All results are from loopback. The Linux production processes ran in Ubuntu 24.04 with Node.js 24.15.0, Next.js 16.4.6 and Caddy 2.11.9. Browser emulation ran on Windows. The systemd unit passed `systemd-analyze verify`. The app ran as an unprivileged local process from a read-only artifact for the main verification. Production Linux service activation and the target network still require validation.

| Check                                       | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen install and development verification | Fresh Ubuntu install passed. Prettier, ESLint and strict TypeScript passed. Vitest passed all 297 tests in 14 files. One passing planner test emitted a React `act` setup diagnostic on Ubuntu.                                                                                                                                                                                                                                                                  |
| Production packaging                        | Standalone startup passed without the build checkout or development tools on its module path. All 16 static pages built. Assets, icons, fonts and the MapLibre worker were served from the package.                                                                                                                                                                                                                                                              |
| Registry audits and secrets                 | Full and production audits returned zero advisories. The artifact scan found no credential-like files or public browser maps. The app served 404 for the tested internal paths, and no third-party access was observed in browser checks.                                                                                                                                                                                                                        |
| Local HTTPS and isolation                   | 29 anonymous or invalid requests denied. 126 authorized checks passed, including 24 concurrent searches. Alternate HTTP Host over TLS returned 421, direct-IP HTTP returned 421, direct-IP HTTPS failed, and HTTP to the named host redirected with 308. TLS 1.2 and 1.3 passed with the temporary CA verified and TLS 1.1 was rejected.                                                                                                                         |
| Direct app HTTP                             | 74 checks passed, including 24 concurrent requests and all three approved journeys.                                                                                                                                                                                                                                                                                                                                                                              |
| Browser and recovery                        | Chromium 159.0.8154.6 passed at 320, 375, 768, 1024, 1440 and 1920 px. Firefox 159.0 and WebKit 27.2 passed at 375 and 1440 px. A separate Firefox session completed a Basic challenge and rendered the map through Caddy on TLS 1.3, with the loopback CA imported into a disposable browser profile. Offline and WebGL failure recovery and Chromium manifest installability diagnostics passed.                                                               |
| Accessibility                               | Twelve axe scans found zero violations. At 320 px, manual keyboard use confirmed the skip link, an associated error, autocomplete dismissal and selection, the result count, detail heading focus, stop inspector and timed list, and return focus to the original result. Chromium also verified Czech accessible option names, status updates and reduced motion. WebKit automation activated the skip link directly because default Tab traversal skipped it. |
| Restart and rollback                        | While Next.js was stopped, the proxy gave anonymous users 401 and authorized testers a generic 502. An atomic symlink swap to a second independently built package and restoration of the original both passed the HTTPS suite, with each running build ID verified.                                                                                                                                                                                             |

To repeat browser and accessibility verification, use the scripts in the QA bundle with Playwright 1.65.1 and axe-core 4.14.1 installed in their separate directory. Install the matching Chromium, Firefox and WebKit builds. Start the packaged app and run these commands from the original checkout.

```powershell
$env:CEDIS_QA_URL = 'http://127.0.0.1:3082'
node (Join-Path $qaDirectory 'browser-rc1.mjs')
node (Join-Path $qaDirectory 'targeted-rc1.mjs')
node (Join-Path $qaDirectory 'accessibility-rc2.mjs')
```

For the HTTPS browser check, set `CEDIS_QA_URL` to the loopback HTTPS origin and run `browser-https-rc2.mjs` with the private smoke credential file, a compatible Firefox executable in `CEDIS_QA_FIREFOX_EXE` and a disposable Firefox profile containing the local CA in `CEDIS_QA_FIREFOX_PROFILE`. The direct HTTP script runs from the full build checkout, so it can compare package assets and the MapLibre license.

### Local comparison with RC2

The browser numbers are local automation timings in Chromium with software WebGL, including automation overhead. RC2 used Windows for the server. RC3 used a Linux package under WSL. RC3 cannot establish target-host performance.

| Metric                                       |                 RC2 |                 RC3 |
| -------------------------------------------- | ------------------: | ------------------: |
| Direct search p50 / p95, 40 warmed requests  |     8.48 / 10.06 ms |     8.11 / 13.54 ms |
| HTTPS search p50 / p95, 40 warmed requests   |     8.56 / 10.32 ms |     9.66 / 13.33 ms |
| Direct map API p50 / p95, 25 warmed requests |      3.20 / 4.30 ms |      3.72 / 4.90 ms |
| HTTPS map API p50 / p95, 25 warmed requests  |          Unmeasured |      4.90 / 5.79 ms |
| Planner enabled at 375 / 1440 px             |        320 / 588 ms |        338 / 545 ms |
| First map at 375 / 1440 px                   |        922 / 944 ms |        935 / 947 ms |
| Reopened map at 375 / 1440 px                |          75 / 50 ms |         39 / 131 ms |
| Initial JavaScript, decoded / encoded        | 513,533 / 154,390 B | 513,635 / 154,468 B |
| Page heap after 48 map cycles                |        10,641,556 B |        10,627,144 B |

During the RC3 HTTPS suite, Next.js used about 142 MiB RSS and 1.22 CPU seconds. Caddy used about 48 MiB RSS and 2.39 CPU seconds, including invalid-credential bcrypt work. RC2 did not record process CPU or RSS. Browser heap and OS resources measure different parts of the system. Observe both over longer sessions on the intended host and reviewer devices. Every dismissal across the 48-cycle browser test left zero canvases and zero workers at each sample. Post-GC heap rose from 8,711,876 to 10,627,144 bytes, close to RC2. Desktop reopen varied between local browser runs and is a single-sample comparison. The first map timings and the lazy worker and map payload sizes remained close to RC2.

## Device and accessibility handoff

1. Start with iOS Safari on the approved HTTPS preview. Check the certificate and authentication prompt, Czech autocomplete input, date and time, search and results announcements, an invalid field, and a journey with a transfer. Rerun with VoiceOver and verify spoken status, option selection, error associations, heading focus, itinerary calls, inspector focus, text alternatives and back navigation.
2. In portrait and landscape, check bottom navigation, safe-area spacing and keyboard occlusion. Open the map, tap stops, pan, pinch, fit the view and use the timed stop list. Switch light and dark themes and confirm persistence. Repeat Android Chrome and confirm its system back behavior.
3. Add to the home screen from each browser where available. Launch the installed app, repeat the credential prompt if needed, and confirm both warnings, navigation, theme, and recovery when connectivity returns. An installed app may maintain credentials separately from its browser. Record that separately from normal browser authentication.
4. On Windows with NVDA, repeat the same focus and announcement sequence. Record browser, device and OS versions and whether the spoken output and focus order match the actions.

Physical devices, live screen-reader speech, real OS standalone install, and the target HTTPS host were not verified. Browser installability diagnostics do not establish those results.

> Fiktivní demonstrační data. Nejde o skutečný odjezd ani o provozovanou dopravu.
>
> Schematické znázornění. Trasy neodpovídají skutečné dopravní infrastruktuře.

The canonical demo provider remains the only active timetable source. No real transport integrations, ticket purchasing or user accounts were enabled.
