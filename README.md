# Kaani Cup — Fortnite Duos Reload Tournament Site

Cloudflare Workers + D1 web app for a free Middle East Duos Reload Fortnite tournament (20 duo teams = 40 players, 6 games). Teams register directly on the site, the admin imports per-game results from [FNPR](https://fnpr.site) replay exports (with manual entry as fallback), and the leaderboard refreshes automatically every 5 seconds.

## Requirements

- **Node.js 22+** (used by `wrangler` and built-in `node:test` / `node:sqlite` tests).
- A Cloudflare account for deployment (via `wrangler`).

## Quick Start (Local Development)

```bash
npm install
cp .dev.vars.example .dev.vars
# Set ADMIN_PASSWORD, DISCORD_BOT_TOKEN, and FORTNITE_API_KEY in .dev.vars, then apply D1 migrations locally and start Wrangler:
npm run db:local
npm run dev
```

Wrangler serves the app locally at `http://localhost:8787` (static assets from `public/`, API routes from `src/worker.js`, and local D1 SQLite storage under `.wrangler/`).

Run tests:

```bash
npm test
```

## Secrets & Configuration

| Variable / Binding | Required | Description |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Yes | Secret password for `/admin` and `/api/admin/*` (`Authorization: Bearer`). Set in `.dev.vars` locally and via `npx wrangler secret put ADMIN_PASSWORD` for production. |
| `DISCORD_BOT_TOKEN` | Yes | Secret Discord bot token used to verify server membership on registration and assign/remove the Participant role. Set in `.dev.vars` locally and via `npx wrangler secret put DISCORD_BOT_TOKEN` for production. |
| `FORTNITE_API_KEY` | Yes | Secret [fortnite-api.com](https://fortnite-api.com) API key used to look up and verify Epic Games display names (`GET /api/epic-lookup` and `POST /api/register`). Set in `.dev.vars` locally and via `npx wrangler secret put FORTNITE_API_KEY` for production. |
| `DISCORD_GUILD_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the tournament Discord server ID. |
| `DISCORD_PARTICIPANT_ROLE_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the Participant role ID assigned on registration, removed when a team is deleted, and pinged in `#lobby-codes`, `#leaderboard`, and `#announcements`. |
| `DISCORD_RESERVE_ROLE_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the Reserve role given to waitlisted duos. It has the same channel access as Participant. |
| `DISCORD_LOBBY_CHANNEL_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the `#lobby-codes` channel ID where custom matchmaking codes are posted. |
| `DISCORD_LEADERBOARD_CHANNEL_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the `#leaderboard` channel ID where standings screenshots are posted after each saved game. |
| `DISCORD_ANNOUNCEMENTS_CHANNEL_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the `#announcements` channel ID where the final champion summary and winner card image are posted after the final game. |
| `DISCORD_PUBLIC_KEY` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the Discord application's Ed25519 Public Key (from Developer Portal → **General Information**) used to verify HTTP interactions on `POST /api/discord/interactions`. |
| `DISCORD_STAFF_ROLE_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the Staff role ID granted access to opened support tickets and allowed to close tickets. |
| `DISCORD_TICKETS_CATEGORY_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the Discord category channel ID under which support ticket text channels are created. |
| `DISCORD_TICKET_LOGS_CHANNEL_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the channel ID where plain-text transcripts (`transcript-<channel>.txt`) are archived when tickets are closed. |
| `DISCORD_SUPPORT_CHANNEL_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the support channel ID where `POST /api/admin/ticket-panel` (the **Post Ticket Panel** button in `/admin`) posts the ticket panel message. |
| `DISCORD_MEMBER_COUNT_CHANNEL_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the locked voice channel the Worker renames to `👥 Members: N` every 10 minutes (cron trigger). |
| `DISCORD_TEAM_COUNT_CHANNEL_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the locked voice channel renamed to `🏆 Teams: N/20` on the same 10-minute cron. |
| `DISCORD_COUNTDOWN_CHANNEL_ID` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the locked voice channel renamed to `⏳ Starts in N days` (Maldives time) on the same cron. |
| `TOURNAMENT_DATE` | Yes | Plain var in `wrangler.jsonc` (`vars`), `YYYY-MM-DD`, that the countdown channel counts down to. |
| `PUBLIC_SITE_URL` | Yes | Plain var in `wrangler.jsonc` (`vars`) for the public site URL (`https://kaanifn.pages.dev`) rendered for leaderboard screenshots and linked in captions. |
| `BROWSER` (Browser Rendering binding) | Yes | Cloudflare Browser Rendering binding configured in `wrangler.jsonc` (`browser`) used via `@cloudflare/puppeteer` to capture `#standings` and final winner card screenshots. |
| `DB` (D1 binding) | Yes | Cloudflare D1 database (`chsefn`), configured in `wrangler.jsonc` with migrations in `migrations/`. |
| `ASSETS` | Yes | Cloudflare Workers static assets binding serving `./public`. |

## Discord Bot Setup

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**.
2. Go to **Bot**, click **Reset Token**, and copy the bot token (you will store it as `DISCORD_BOT_TOKEN`).
3. Under **Bot → Privileged Gateway Intents**, enable **Server Members Intent** and save changes.
4. Go to **OAuth2 → URL Generator**:
   - Under **Scopes**, check **`bot`**.
   - Under **Bot Permissions**, check **`Manage Roles`**, **`Manage Channels`**, **`View Channels`**, **`Send Messages`**, **`Read Message History`**, **`Attach Files`**, and **`Embed Links`**.
   - Open the generated URL and invite the bot to your tournament Discord server.
5. In your Discord server settings (**Roles**):
   - Create a **`Participant`** role (or use an existing one) and copy its Role ID (enable Discord Developer Mode → right-click role → **Copy Role ID**).
   - Drag the bot's own role **above** the `Participant` role in the role list so Discord allows the bot to assign and remove it.
6. Configure HTTP Interactions for support tickets:
   - In the Discord Developer Portal under **General Information**, copy the **Public Key** into `wrangler.jsonc` under `vars.DISCORD_PUBLIC_KEY`.
   - Set `vars.DISCORD_STAFF_ROLE_ID`, `vars.DISCORD_TICKETS_CATEGORY_ID`, `vars.DISCORD_TICKET_LOGS_CHANNEL_ID`, and `vars.DISCORD_SUPPORT_CHANNEL_ID` in `wrangler.jsonc` and deploy the Worker.
   - In the Discord Developer Portal under **General Information → Interactions Endpoint URL**, set:
     ```
     https://chsefn.nrgnaisam.workers.dev/api/discord/interactions
     ```
     and click **Save Changes** (Discord sends a signed `PING` request to verify the endpoint).
   - Open `/admin` and click **Post Ticket Panel** under **Support Tickets** to post the ticket panel embed and reason picker to your support channel.
7. Set `vars.DISCORD_PARTICIPANT_ROLE_ID` in `wrangler.jsonc` and upload the bot token secret:
   ```bash
   npx wrangler secret put DISCORD_BOT_TOKEN
   ```

## Deployment (Cloudflare Workers + D1)

1. Create the D1 database and put its `database_id` into `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create chsefn
   ```
2. Set the production secrets (`ADMIN_PASSWORD`, `DISCORD_BOT_TOKEN`, and `FORTNITE_API_KEY`) and configure `DISCORD_PARTICIPANT_ROLE_ID` in `wrangler.jsonc`:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put DISCORD_BOT_TOKEN
   npx wrangler secret put FORTNITE_API_KEY
   ```
3. Apply remote D1 migrations and deploy the Worker:
   ```bash
   npm run deploy
   ```

## Public Address

The site's public link is **https://kaanifn.pages.dev**. That Cloudflare Pages project (`pages-proxy/`) only forwards every request to the `chsefn` Worker through a service binding, so it needs no redeploy when the Worker changes. Redeploy it only if `pages-proxy/` itself changes:

```bash
cd pages-proxy && npx wrangler pages deploy --branch main
```

## Tournament Flow

1. **Register on the site:** Share `/register`. The player signing up must join the Discord server first; their teammate's Discord username is optional (both are encouraged to join). Duos enter their team name, each player's in-game Epic Games display name, and the Discord usernames (kept admin-only). Each Epic name is looked up against Epic Games (falling back across Epic, PlayStation, and Xbox) with an inline **"Is this you?"** confirmation before the form can be submitted. On submit, the worker re-verifies both Epic accounts and every Discord account given in parallel, stores the canonical Epic display names, and automatically assigns the `Participant` role to each listed player. Registered teams update live (`X/20`). Deleting a team in `/admin` automatically removes the `Participant` role from the listed players.
2. **Host a game (post lobby code):** Open `/admin`, select the game (1–6) in **Host a Game**, enter the Fortnite custom matchmaking key, review the confirmation preview, and click **Confirm & Post**. The bot posts the code to `#lobby-codes`, pinging `@Participant` with a live 10-minute Discord countdown, then (via the every-minute cron) posts a 1-minute warning and an untagged "Game X is live" message. Re-sending a code replaces the pending reminders.
3. **Record each Reload custom lobby:** Make sure **Record Replays** is enabled in Fortnite settings for the host/recorder.
   - **Important recording tip:** The recorder **must stay in the match until it completely finishes**. Getting eliminated early and spectating until the Victory Royale screen is completely fine — leaving back to the lobby early causes FNPR to export placements as `"-"` (incomplete recording).
4. **Export HTML with FNPR:** After each game, upload the `.replay` file to [fnpr.site](https://fnpr.site) and download the HTML report.
   - **If FNPR is down or stuck:** run `kaani-replay.exe` instead (see "Local replay reader" below). It writes the same HTML report to your Downloads folder in a second or two.
5. **Import, review, and save:** Open `/admin`, select the game (1–6), and upload the FNPR `.html` file.
   - Player names are matched automatically (including Unicode/Cyrillic look-alikes), bot-only teams are dropped, and any unmatched rows or missing registered teams are highlighted for review.
   - Fix any unmatched team dropdowns or missing placements (and on the final game, enter the winning duo's two Fortnite outfit names), then click **Save Game**. The live leaderboard at `/` updates automatically, and the Worker captures a screenshot of `#standings` via Browser Rendering and posts it to `#leaderboard` pinging `@Participant`; on the final game it also renders a winner card in the same browser session and posts the champion announcement to `#announcements` (if capturing or posting fails, the game save still succeeds and `/admin` shows the error).
6. **Manual entry fallback:** If a replay file is missing or corrupted, click **Manual Entry** on `/admin` to fill the same table with all registered teams and enter placements and kills by hand.

## Slash Commands

`/purge amount [user]` deletes up to 100 recent messages in the current channel (only messages under 14 days old, a Discord limit). Only members with Manage Messages or Administrator can use it. The command definition is `PURGE_COMMAND` in `src/purge.js`; after changing it, re-register it for the server:

```sh
node --input-type=module -e "import {PURGE_COMMAND} from './src/purge.js'; console.log(JSON.stringify(PURGE_COMMAND))" > purge.json
curl -X POST -H "Authorization: Bot $DISCORD_BOT_TOKEN" -H "Content-Type: application/json" --data-binary @purge.json \
  https://discord.com/api/v10/applications/1580161611870634026/guilds/1566742218893566064/commands
```

`/withdraw` lets a registered player cancel their own team's registration before any results are saved. It asks for confirmation, removes the Participant role from the listed players, and logs the withdrawal in the ticket-logs channel. The definition is `WITHDRAW_COMMAND` in `src/withdraw.js`; register it the same way as `/purge`.

### Waitlist

Once `RULES.maxTeams` (20) teams are registered, up to `RULES.maxReserves` (5) more duos can register as reserves (`teams.reserve = 1`) and get the Reserve role. Whenever a playing team is removed (by `/withdraw` or the admin Delete button), the earliest reserve is moved into the tournament, swapped to the Participant role and pinged in `#lobby-codes`. To swap a no-show on the day, delete that team in `/admin`.


## Local replay reader

`tools/replay-reader` is a small .NET app that reads a Fortnite `.replay` with [FortniteReplayReader](https://github.com/Shiqan/FortniteReplayDecompressor) (the library FNPR uses) and writes an FNPR-format HTML report, so the admin import accepts it unchanged.

Build the double-click exe once (needs the .NET 11 SDK):

```
cd tools/replay-reader
dotnet publish -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -o bin/kaani-replay
```

Double-click `bin/kaani-replay/kaani-replay.exe` after a game: it reads the newest replay in `%LOCALAPPDATA%\FortniteGame\Saved\Demos` and saves `<replay name>.html` to Downloads. To read a specific file, run `kaani-replay.exe C:\path\to\game.replay`. If Epic changes the replay format, update the `FortniteReplayReader` version in `replay-reader.csproj` and rebuild.
