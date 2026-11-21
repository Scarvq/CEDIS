# CEDIS

Český dopravní informační systém is a fictional Czech public-transport demonstration. The planner calculates journeys from the canonical demo timetable and displays them as timed itineraries and schematic maps.

## Local development

Use Node.js 24.15 or a newer 24.x release and pnpm 12.10.1.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000). The planner is at `/`, the illustrative gallery at `/spojeni`, saved examples at `/ulozene`, and the personal preview at `/osobni`. The personal settings panel includes the appearance switch. The wordmark on the planner links to `/o-cedis`.

## Checks

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Run `pnpm start` after a successful build to serve it locally. Search requires an online connection to the app. The appearance choice is stored on the device.

## Project structure

- `src/app` contains the App Router screens, metadata, manifest, and semantic design tokens.
- `src/app/_planner` contains the presentation fixture, journey markup, and planner styles.
- `src/components` contains the application shell and reusable controls.
- `src/i18n` exposes Czech messages, locale configuration, and Prague-local 24-hour time formatting.
- `messages/cs.json` contains the Czech interface copy.
- `public/icons` contains the CEDIS train icons used by the manifest.
- `tests` contains the Vitest and React Testing Library suite.
- [Functional journey planner](docs/functional-planner.md) describes the experience and its JSON API.
- [Interactive transport maps](docs/interactive-maps.md) describes the map views, data and rendering.
- [Architecture](docs/architecture.md) describes the application boundaries.
- [Release candidate 3](docs/release-candidate-3.md) covers Linux packaging, private HTTPS deployment, verification and rollback.
- [Release candidate 2](docs/release-candidate-2.md) records the private HTTPS preview setup, local verification, and manual deployment gates.
- [Release candidate 1](docs/release-candidate-1.md) records current security and release evidence, the private preview procedure, and the remaining device checks.
- [Phase 7 release readiness](docs/release-readiness.md) records the approved baseline and its historical audit.
