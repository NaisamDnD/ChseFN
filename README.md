# ChseFN — Fortnite Duos Reload Tournament Site

Minimal, zero-dependency Node.js web app for a custom Middle East Duos Reload Fortnite tournament (max 32 teams, 6 games). Registration and automatic match tracking happen in **Yunite** (Discord bot); this site displays registration steps, registered teams, a live SSE leaderboard, and an admin override console.

## Requirements

- **Node.js 22+** (uses built-in `node:sqlite`, `node:http`, `node:test`, and global `fetch`; no `npm install` needed).

## Quick Start

```bash
cp .env.example .env
# Edit .env or export environment variables, then run:
ADMIN_PASSWORD=your-secret npm start
```

Run tests:

```bash
npm test
```

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `ADMIN_PASSWORD` | Yes | — | Password for `/admin.html` and `/api/admin/results` (`Authorization: Bearer`). Server refuses to start if unset. |
| `PORT` | No | `3000` | HTTP listening port. |
| `DB_PATH` | No | `./data.db` | Path to the SQLite database file. |
| `POLL_MS` | No | `30000` | Yunite polling interval in milliseconds. |
| `YUNITE_API_TOKEN` | No | — | Yunite API token. If any `YUNITE_*` var is blank, polling is disabled and admin overrides still work. |
| `YUNITE_GUILD_ID` | No | — | Discord server (guild) ID configured in Yunite. |
| `YUNITE_TOURNAMENT_ID` | No | — | Yunite tournament ID. |

> **Before the event:** Verify the Yunite API base URL, auth header, endpoint paths, and response shape inside `src/yunite.js` against [yunite.xyz/developers](https://yunite.xyz/developers), and update `DISCORD_INVITE_URL` in `public/register.html`.

## Deployment

Deploy on any Node 22+ host (Railway, Render, Fly.io, or a VPS):

- Start command: `npm start`
- Set `ADMIN_PASSWORD` (and `YUNITE_*` once verified) in your host's environment settings.
- **Persistent disk:** Mount a persistent volume and point `DB_PATH` to it (e.g. `/data/chsefn.db`) so SQLite data and admin overrides survive restarts and redeploys.

## Tournament Run-of-Show

1. **Pre-event test lobby:** Run a test game with friends using your custom key to confirm Reload mode works as expected and Yunite picks up team placements and eliminations cleanly.
2. **Open registration (1–2 weeks before):** Publish the Yunite registration channel in Discord and share `/register.html`.
3. **Check-in (30 minutes before start):** Open check-in in Discord so confirmed duos lock their slots (up to 32 teams).
4. **Live games:** Post each custom lobby code in Discord for Games 1–6.
5. **Post-game verification:** After every game, check `/` against the in-game results. If Yunite misses a team or game, enter the override on `/admin.html` (updates stream live to all viewers).
6. **Final standings:** Once all games are verified, announce the final top teams from the leaderboard.
