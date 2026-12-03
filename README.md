# OrbitDraft Daily

**Daily gravitational slingshot & sequential beacon orbit puzzle built for Reddit Devvit (`@devvit/web@0.15.6`).**

Play the live static web preview: https://cocvn157.github.io/orbitdraft-devvit/

![OrbitDraft Daily Screenshot](demo/screenshot.png)

## Overview

OrbitDraft Daily is a precision celestial navigation puzzle. Every UTC day generates a deterministic planetary sector seeded by `YYYY-MM-DD`:

- **Deterministic RK4 Physics (`shared/orbitEngine.ts`):** 4th-order Runge-Kutta orbital integration (`dt = 0.025s`, `560` max steps) across multi-body Newtonian gravity wells with Roche crash limits.
- **Sequential Relay Beacons & Target Dock:** Plot a single initial impulse burn (`Azimuth angle` in `[-70°, +70°]` and `Δv` in `[100, 260] m/s`) that bends past gravitational wells, grazes `B1 → B2 (→ B3)` in strict ascending order, and locks into the orbital dock ring.
- **3-Launch Par & Medal Scoring:**
  - `1–2` launches: **Gold** (Under Par)
  - `3` launches: **Silver** (Par 3)
  - `4+` launches: **Bronze** (Completed)
- **Live Preview & Ghost Reference:** Real-time `3.2s` RK4 preview arc while aiming, full animated flight playback, and post-solve **Ghost Optimal Reference** trajectory comparison.
- **Reddit Integration (`src/server/index.ts`):** Express server backed by Devvit Redis for daily state (`GET /api/daily`), verified submission & streak tracking (`POST /api/submit`), subreddit leaderboard, user streak flair, and one-click spoiler-free comment sharing (`POST /api/share-comment`).

## Project Structure

- `shared/orbitEngine.ts` — Pure TypeScript RK4 integrator, deterministic daily sector generator, sequential beacon/dock validator, and spoiler-free share card formatter.
- `src/server/index.ts` — `@devvit/web/server` Express API (`/api/daily`, `/api/submit`, `/api/share-comment`, `/internal/on-app-install`, `/internal/menu/post-create`).
- `web/` — React 19 + Vite astronomical instrument UI (`OrbitCanvas.tsx`, `App.tsx`, `styles.css`, `sound.ts`).
- `tests/orbitEngine.test.ts` — 45 Vitest unit tests covering date indexing, daily determinism across 25 dates, RK4 energy conservation, slingshot deflection, Roche collision, sequential beacon order, and share card formatting.

## Local Development & Verification

```bash
npm.cmd install
npx.cmd tsc --noEmit
npx.cmd vitest run
npm.cmd run build
```

## Devvit Deployment Checklist

1. Authenticate CLI:
   ```bash
   npx.cmd devvit login
   ```
2. Build client (`dist/`) and server (`dist-server/index.cjs`):
   ```bash
   npm.cmd run build
   ```
3. Playtest on a test subreddit:
   ```bash
   npx.cmd devvit playtest r/<your_test_subreddit>
   ```
4. Upload app version & create daily custom post via subreddit moderator menu (`Create OrbitDraft Daily Post`):
   ```bash
   npx.cmd devvit upload
   ```

## License

MIT License — Copyright (c) 2026 Luu Quoc Trung (`@cocvn157`).
