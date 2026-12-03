# OrbitDraft Daily — Devpost Submission Kit

## Project Title
**OrbitDraft Daily**

## Tagline
Daily deterministic RK4 gravitational slingshot & sequential beacon orbit puzzle built natively for Reddit Devvit.

## Links
- **GitHub Repository:** https://github.com/cocvn157/orbitdraft-devvit
- **Live Interactive Demo (GitHub Pages):** https://cocvn157.github.io/orbitdraft-devvit/
- **Demo Video (MP4 CDN):** https://cdn.jsdelivr.net/gh/cocvn157/orbitdraft-devvit@media/orbitdraft-demo.mp4

## Inspiration
Classic physics puzzles often rely on random trial-and-error rather than repeatable daily skill. OrbitDraft Daily brings the daily shared-seed cadence of Wordle to orbital mechanics: every Redditor faces the exact same planetary gravity field each UTC day and races to lock orbit in **3 launches (Par)** or fewer.

## What It Does
1. **Daily UTC Planetary Sector:** Seeded deterministically from `YYYY-MM-DD`, placing 2–3 gravitational bodies, Roche crash limits, 2–3 ordered relay beacons (`B1`, `B2`, `B3`), and an orbital target dock.
2. **Real-Time RK4 Aiming & Flight Telemetry:** Drag directly on the orbital chart or tune precision sliders (`Azimuth angle` and `Impulse Δv`) while watching a live `3.2s` 4th-order Runge-Kutta preview arc react to nearby gravity wells.
3. **3-Launch Par & Ghost Comparison:** Dock within `1–2` launches for **Gold**, `3` launches for **Silver**, or `4+` for **Bronze**. After docking (or anytime in Practice mode), toggle **Ghost** to overlay the solver's optimal reference slingshot trajectory and compare flight time and Δv.
4. **Spoiler-Free Reddit Sharing & Subreddit Ranks:** Export a compact Unicode flight log summary (`◎`, `✕`, `↗`) directly to the post comments via Devvit's `/api/share-comment` endpoint while Redis tracks daily streaks and subreddit rankings.

## How We Built It
- **Physics & Puzzle Solver (`shared/orbitEngine.ts`):** Implemented an energy-conserving 4th-order Runge-Kutta integrator (`dt = 0.025s`) in pure TypeScript. An inverse-forward generator simulates candidate curved slingshots (`>= 26°` gravitational deflection) and places sequential beacons and the target dock directly along a verified trajectory so 100% of daily puzzles are guaranteed solvable.
- **Devvit Web Backend (`src/server/index.ts`):** Built on `@devvit/web@0.15.6` with Express routes (`/api/daily`, `/api/submit`, `/api/share-comment`) backed by Devvit Redis and custom post triggers.
- **Astronomical Instrument UI (`web/`):** Built with React 19, TypeScript, Vite, IBM Plex Sans/Mono, and Lucide icons using a high-contrast Ink dark instrument palette with zero decorative clutter and full responsive support (`1280x720` desktop and `390x844` mobile).

## Challenges & Verification
- Ensuring every random daily seed produces a genuinely curved slingshot (not a straight line or instant Roche crash) required an automated multi-pass trajectory scanner with clearance checks and deterministic fallback verification.
- Verified with **45 passing Vitest unit tests** (`npx.cmd vitest run`), strict TypeScript checking (`npx.cmd tsc --noEmit`), production client/server bundling (`npm.cmd run build`), and automated Playwright Chromium QA across desktop (`1280x720`) and mobile (`390x844`) viewports with zero console/page errors and zero horizontal overflow.

## Built With
TypeScript, React 19, Vite, `@devvit/web` (`0.15.6`), Express, Devvit Redis, Vitest, SVG Orbital Telemetry.
