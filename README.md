# CEDIS

Český dopravní informační systém is a Czech public-transport planner in development. Phase 1 provides the application shell, an unavailable search preview, and an About page.

## Local development

Use Node.js 24.15 or a newer 24.x release and pnpm 12.10.1.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000). The planner is at `/` and the project information is at `/o-cedis`.

## Checks

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Run `pnpm start` after a successful build to serve it locally.

## Project structure

- `src/app` contains the App Router pages, metadata, manifest, and Tailwind design tokens.
- `src/components` contains the app shell, navigation, demo warning, and planner preview.
- `src/i18n` exposes Czech messages, locale configuration, and Prague-local 24-hour time formatting.
- `messages/cs.json` contains the Czech interface copy.
- `public/icons` contains the original CEDIS icons used by the manifest.
- `tests` contains the Vitest and React Testing Library suite.
- [Architecture](docs/architecture.md) describes the boundaries planned for later phases.
