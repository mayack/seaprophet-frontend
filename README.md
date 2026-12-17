# SeaProphet frontend

The SeaProphet web app: a map of surf spots with forecasts, tides, webcams and
animated wind and swell layers.

It talks to two backends, each in its own repo:

- **Sargo** (Strapi): users, settings and the spot catalog.
- **Polvo** (Express): forecasts, map layer data and webcam streams.

## Tech stack

- Next.js 16 (App Router), React 19, TypeScript
- Tailwind CSS 4, shadcn components on Base UI
- Mapbox GL JS
- Vitest, ESLint, Prettier
- Hosted on Netlify; every push to `main` deploys

## Getting started

Needs Node 22 or later and pnpm.

```bash
pnpm install
pnpm dev
```

Create a `.env.local` file with:

```env
NEXT_PUBLIC_SARGO_API_URL=
NEXT_PUBLIC_POLVO_API_URL=
NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN=

# Server only
POLVO_SERVICE_API_KEY=
SESSION_COOKIE_SECRET=
```

`types/env.d.ts` explains the two server-only ones.

## Scripts

| Command             | What it does                    |
| ------------------- | ------------------------------- |
| `pnpm dev`          | Start the development server    |
| `pnpm build`        | Build for production            |
| `pnpm lint`         | Run ESLint                      |
| `pnpm test`         | Run the tests                   |
| `pnpm format`       | Format everything (Prettier)    |
| `pnpm format:check` | Check formatting, no changes    |
| `pnpm typecheck`    | Check the types                 |
| `pnpm check`        | Run every check, as GitHub does |

GitHub runs every check on each push to `main` and each pull request. Netlify
also runs lint and tests before building, so a failure stops the deploy.

## Project structure

```
app/          Pages, layouts and this app's own API routes (app/api)
api/          Server-side clients and Server Actions for Sargo and Polvo
components/   UI by area: maps, spot, forecast, multiviews, webcam, settings, common, ui
contexts/     React contexts shared across the map shell
hooks/        Shared hooks
lib/, utils/  Helpers
constants/    App configuration, units and layout values
types/        Shared types
tests/        Vitest tests
scripts/      One-off build scripts (the land mask)
```

## How it fits together

- **The map never remounts.** It lives in the `(map)` layout. Opening a spot is
  client state plus a URL update; see `lib/spotNavigation.ts`.
- **Reads go through `app/api` routes** (called from `lib/appApi.ts`), so they
  run in parallel and can be cancelled. Changes use Server Actions.
- **Each `app/api` route that returns data checks access itself**, because the
  auth proxy (`proxy.ts`) skips `/api`.
- **Webcam provider rules** are in `lib/webcamProviders.ts`.

Versioning rules are in `CLAUDE.md`.
