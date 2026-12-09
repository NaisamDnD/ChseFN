# ChseFN — Fortnite Duos Reload Tournament Site

Minimal, zero-dependency Node.js web app for a free Middle East Duos Reload Fortnite tournament (20 duo teams = 40 players, 6 games). Teams register directly on the site, the admin imports per-game results from [FNPR](https://fnpr.site) replay exports (with manual entry as fallback), and the leaderboard updates live over SSE.

## Requirements

- **Node.js 22+** (uses built-in `node:sqlite`, `node:http`, and `node:test`; no `npm install` needed).

## Quick Start

```bash
cp .env.example .env
# Edit .env or export ADMIN_PASSWORD, then run:
ADMIN_PASSWORD=your-secret npm start
```

Run tests:

```bash
npm test
```

> **Schema note:** If you have an old `data.db` from a previous version, delete `data.db`, `data.db-wal`, and `data.db-shm` before starting the server so the updated `teams` and `results` tables are created cleanly.

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `ADMIN_PASSWORD` | Yes | — | Password for `/admin.html` and `/api/admin/*` (`Authorization: Bearer`). Server refuses to start if unset. |
| `PORT` | No | `3000` | HTTP listening port. |
| `DB_PATH` | No | `./data.db` | Path to the SQLite database file. |

## Deployment

Deploy on any Node 22+ host (Railway, Render, Fly.io, or a VPS):

- Start command: `npm start`
- Set `ADMIN_PASSWORD` in your host's environment settings.
- **Persistent disk:** Mount a persistent volume and point `DB_PATH` to it (e.g. `/data/chsefn.db`) so registrations and game results survive restarts and redeploys.

## Tournament Flow

1. **Register on the site:** Share `/register.html`. Duos submit their team name, both exact Epic Games display names, and a Discord username (kept admin-only). Registered teams appear live (`X/20`).
2. **Record each Reload custom lobby:** Make sure **Record Replays** is enabled in Fortnite settings for the host/recorder.
   - **Important recording tip:** The recorder **must stay in the match until it completely finishes**. Getting eliminated early and spectating until the Victory Royale screen is completely fine — leaving back to the lobby early causes FNPR to export placements as `"-"` (incomplete recording).
3. **Export HTML with FNPR:** After each game, upload the `.replay` file to [fnpr.site](https://fnpr.site) and download the HTML report.
4. **Import, review, and save:** Open `/admin.html`, select the game (1–6), and upload the FNPR `.html` file.
   - Player names are matched automatically (including Unicode/Cyrillic look-alikes), bot-only teams are dropped, and any unmatched rows or missing registered teams are highlighted for review.
   - Fix any unmatched team dropdowns or missing placements, then click **Save game**. The live leaderboard at `/` updates immediately for all viewers over SSE.
5. **Manual entry fallback:** If a replay file is missing or corrupted, click **Manual entry** on `/admin.html` to fill the same table with all registered teams and enter placements and kills by hand.
