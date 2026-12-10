# Untangle Log — Kaani Cup

Each fix is listed above the problems it solves.

---

## Backend Fixes & Problems Solved

### Fix B1 — Single event, rules, and validation-limits module (`src/event.js`)
Consolidate `RULES`, `EVENT` metadata (name, date text, long date, Discord invite URL, region, format/mode), `LIMITS` (team/Epic/Discord/placement bounds), `killPointsFor`, and `placementPointsFor` into `src/event.js` (replacing `src/rules.js`). Remove comments that merely restate the code. Have `/api/leaderboard` and `/api/admin/teams` return `rules: RULES` as one object instead of re-listing individual fields.

Solves:
- `src/rules.js:1-30` — Event metadata (name, date text, full date, Discord invite URL, region/servers, short format) lives in `public/site.js` and HTML pages instead of a single event config module alongside `RULES`.
- `src/rules.js:8,23` — Comments restate the code (`Inclusive placement bands...`, `Ordered tie-breakers consumed by scoring.js`).
- `src/validation.js:4-7,80,220` — Validation limits (`teamName` 2–32, `epicName` 3–16, Discord username 2–32, placement 1–100) are not exported as a single config shared with rendered HTML attributes and client checks.
- `src/worker.js:336-341,359-360` — `/api/leaderboard` re-lists `RULES` fields individually (any new rule requires editing `worker.js`), and `/api/admin/teams` re-lists `games` and `maxTeams`.

### Fix B2 — Declarative API route table and unified error handling in `src/worker.js`
Replace the long `if`-chain in `handleApiRequest` with a declarative route table (`method`, `path`/`pattern`, `auth`, `handler`) that handles 404, 401, and 405 in one place. Collapse the two numeric `id` error checks into one. Remove pass-through `fetch: globalThis.fetch` arguments in client factories. Replace the four repeated rejected-promise `if`s in registration with a single loop, and remove the singular/plural special case for missing Epic names in favor of one uniform format. Remove the dead `if (env.ASSETS)` fallback. Document best-effort Discord role rollback with a one-line comment explaining the external reason (no distributed transaction between Discord and D1).

Solves:
- `src/worker.js:164-474` — One long `if`-chain for API routes; every route repeats its own HTTP method check (`405`) and `isAuthorized` check (`401`). Route path, method, auth requirement, and handler are not declared in one place.
- `src/worker.js:126-140` — `createDiscordClient` and `createEpicClient` pass `fetch: globalThis.fetch`, which is already the default (pass-through).
- `src/worker.js:234-245` — Registration has four separate `if (...status === 'rejected')` checks for the parallel lookup results.
- `src/worker.js:252-264` — Registration has a singular/plural special-case `if` for missing Epic names while Discord missing names use one uniform message format.
- `src/worker.js:295-297,313-316` — Best-effort Discord role rollback on failure lacks a concise comment stating the external reason (Discord has no distributed transaction with D1).
- `src/worker.js:365-372` — Numeric `id` parsing repeats the exact same `400` error response in two `if` blocks.
- `src/worker.js:489-496` — `if (env.ASSETS)` guard and plain-text 404 fallback are dead because `wrangler.jsonc` always binds `ASSETS`.

### Fix B3 — Shared upstream HTTP helper and error class (`src/upstream.js`)
Extract `UpstreamError`, `readResponseText`, and `createUpstreamFetch` into `src/upstream.js` used by both `src/discord.js` and `src/epic.js`, and replace `discordFailureResponse`/`epicFailureResponse` in `src/worker.js` with one `upstreamFailureResponse(err)`. Remove dead `id` field from `epic.findAccount`. Remove duplicate Discord normalization in `discord.js` and duplicate Epic trimming in `epic.js` (inputs are normalized/trimmed once by `validation.js`). Add one-line external-fact comments on Discord's 404 role-removal and fortnite-api.com's 403 private-stats handling.

Solves:
- `src/discord.js:3-55`, `src/epic.js:4-60`, `src/worker.js:142-162` — `DiscordError` and `EpicError` are identical classes; `discord.js` and `epic.js` copy `assertConfigured`, `request`, and `readErrorBody`; `worker.js` copies `discordFailureResponse` and `epicFailureResponse` differing only by the upstream service noun.
- `src/validation.js:60-67`, `src/discord.js:59` — Discord username normalization (`trim`, strip leading `@`, lowercase) is duplicated in two places.
- `src/validation.js:13-23`, `src/epic.js:64` — Epic display name trimming is duplicated in two places.
- `src/epic.js:77,104` — `findAccount` returns an `id` field that no production caller reads (dead data).
- `src/discord.js:129-131` — Special case treating HTTP 404 on role removal as success lacks a comment stating the external Discord reason (member already left server).
- `src/epic.js:73-79` — Special case treating HTTP 403 as account-found lacks a comment stating the external fortnite-api.com reason (account exists with private stats).

### Fix B4 — Single team record owner and public projection (`src/db.js`)
Define the `teams` column list and `publicTeam()` projection once in `src/db.js` and reuse `publicTeam` in `src/worker.js` and `src/fnpr.js`. Eliminate the repeated 9-field object mappings in `db.js` (`mapTeamRow`, `addTeam`, `listResults`). Collapse bot/human player parsing branches in `src/fnpr.js` and remove its code-restating comment.

Solves:
- `src/worker.js:117-124`, `src/db.js:2-55,60,73`, `src/worker.js:303-311`, `src/fnpr.js:210-215` — The team record shape and its public projection (`id, name, player1, player2`) are duplicated across `db.js`, `worker.js`, and `fnpr.js`.
- `src/db.js:114-119` — `listResults` maps every column 1-to-1 even though the `SELECT` already aliases `team_id AS teamId`.
- `src/fnpr.js:108-122` — Bot vs human player parsing branches duplicate extracting `name` and `kills` from `playerMatch`.
- `src/fnpr.js:194` — Comment restates the code (`Flag teams matched by multiple replay rows...`).

### Fix B5 — Validate input once; check conflicts once on canonical values (`src/validation.js`)
Split registration validation cleanly into:
1. `validateRegistrationInput(body)` — validates JSON shape, field lengths/formats, and distinct Discord usernames once.
2. `validateTeamSlot(teamName, existingTeams)` — checks team cap and team-name uniqueness before external lookups.
3. `validateVerifiedPlayers({ player1, player2, member1, member2 }, existingTeams)` — runs once after lookups on canonical Epic names and Discord user IDs.
Parse and validate the game number inside `validateGameResults(rawGame, body, existingTeamIds)` so the check and error message live in one place.

Solves:
- `src/validation.js:28-34,112-118,146-149`, `src/worker.js:266` — "Player 1 and Player 2 must be different Epic names" is checked twice inside `validation.js`, and Epic duplicates are checked once on typed names and again on canonical names.
- `src/worker.js:449-454`, `src/validation.js:191-196` — Game number validation and its exact error message are duplicated between `worker.js` regex parsing and `validateGameResults`.

### Fix B6 — Update `README.md`
Remove "free" from `README.md:3` and update local/deployment descriptions to accurately describe Worker-rendered HTML pages.

Solves:
- `README.md:3` — Describes the tournament as "free" and docs need to reflect Worker-rendered HTML routes.

---

## Frontend Fixes & Problems Solved

### Fix F1 — Server-side page chrome & single-source event/rule rendering (`src/pages.js` + `wrangler.jsonc`)
Add `src/pages.js` to render shared `<site-head>`, `<site-sprite>`, `<site-header page="...">`, and `<site-footer page="...">` partials and expand `{{token}}` values from `EVENT`, `RULES`, and `LIMITS` in one pass (throwing on unknown tokens). Update `wrangler.jsonc` `run_worker_first` to route all HTML pages (`/`, `/index.html`, `/register`, `/register.html`, `/admin`, `/admin.html`, `/terms`, `/terms.html`, `/privacy`, `/privacy.html`) through the Worker while keeping CSS/JS/fonts/images as static assets. Remove stray closing tags and dead `#format` anchor in `public/index.html`. Remove client-side `[data-event-date]` / `[data-discord-link]` hydration from `public/site.js`.

Solves:
- `wrangler.jsonc:10` — `run_worker_first: ["/api/*"]` prevents the Worker from rendering shared page chrome and single-source event/rule values into HTML pages.
- `public/index.html:16-46`, `public/register.html:16-41`, `public/admin.html:16-43`, `public/terms.html:16-41`, `public/privacy.html:16-41` — Inline SVG sprite is hand-copied into all 5 HTML pages (and drifted slightly between pages).
- `public/index.html:48-103`, `public/register.html:43-98`, `public/terms.html:43-98`, `public/privacy.html:43-98` — Primary `<nav class="site-nav">` and `<div class="mobile-menu">` are hand-copied into 4 HTML pages.
- `public/index.html:535-578`, `public/register.html:270-313`, `public/terms.html:158-201`, `public/privacy.html:157-200` — `<footer class="site-footer">` is hand-copied into 4 HTML pages.
- `public/index.html:366-367` — Stray closing `</article></div>` tags break HTML nesting after `.maps-grid`.
- `public/index.html:251` — Dead `<span id="format" class="sr-only"></span>` anchor; nothing links to `#format`.
- `public/site.js:2-3,111-121` — `EVENT_DATE_TEXT` and `DISCORD_INVITE_URL` are duplicated in client JS and patched into `[data-event-date]` / `[data-discord-link]` on the client instead of being rendered from one server config.
- `public/index.html`, `public/register.html`, `public/admin.html`, `public/terms.html`, `public/privacy.html` — Tournament rules, limits, event dates, mode/region strings, and Discord invite URL are hand-written across all 5 HTML pages and inline scripts.

### Fix F2 — ES modules for frontend JS (`public/site.js`, `public/index.js`, `public/register.js`, `public/admin.js`)
Convert `public/site.js` to an ES module exporting `el`, `svgUse`, `appendDuoNames`, `setStatus`, and `createPoller` (removing `window.CHSE_SITE`), and extract the large inline `<script>` blocks from `index.html`, `register.html`, and `admin.html` into `public/index.js`, `public/register.js`, and `public/admin.js`. Read `rules` from the API object, read validation bounds / Discord URL / event date from server-rendered DOM attributes, and remove the fragile `/Discord server/i` regex fallback in registration error handling.

Solves:
- `public/site.js:104-108` — Legacy global `window.CHSE_SITE` couples pages via a hidden global with an old name instead of ES module imports.
- `public/index.html:602-607`, `public/register.html:379-384`, `public/admin.html:432-437` — Identical `el()` DOM helper is copied into 3 inline scripts.
- `public/index.html:609-617`, `public/register.html:581-587` — SVG `<use>` icon builder is duplicated across `index.html` and `register.html`.
- `public/index.html:736-744`, `public/register.html:656-663`, `public/admin.html:672-688` — `dir="auto"` duo pair rendering (`a & b`) is duplicated 4 times across 3 pages.
- `public/register.html:592-602`, `public/admin.html:417-420` — `setStatus` helper is duplicated across `register.html` and `admin.html`.
- `public/register.html:720-722` — Fallback regex `/Discord server/i.test(data.error || '')` duplicates the structured `data.code === 'DISCORD_NOT_FOUND'` check.
- `public/index.html:581-823`, `public/register.html:316-749`, `public/admin.html:317-936` — Large inline scripts mix page markup with client logic and cannot cleanly share ES module helpers.

---

## CSS Fixes & Problems Solved

### Fix C1 — Prune unused tokens/selectors, deduplicate shared styles, and use `:root` tokens (`public/style.css`, `public/admin.css`)
Remove unused `:root` tokens and dead/redundant selectors from `style.css` and `admin.css`. Share panel surface (`fn-panel`), form field base styles (`form-field`), and table base styles (`fn-table`) from `style.css` with `admin.html` / `admin.css` so admin only defines layout/density overrides. Replace `#ffffff`, `#05060a`, `#2b6bff`, `#5c96ff`, and `rgba(255, 255, 255, 0.08)` literals with their `:root` tokens.

Solves:
- `public/style.css:22-24,27-31,34,85,96-101,105,116,118,128,130` — Unused `:root` tokens.
- `public/style.css:245-251,254-260,553,558,593-595,780-787,1122-1138,1255-1259,1648-1652,2024-2029,2321-2322,2335,2340-2341,2660,2848-2851` — Dead or redundant selectors.
- `public/admin.css:217-224,481` — Redundant `[hidden]` selector list and dead `.checklist-item svg`.
- `public/admin.css:359-379,433-457,538-558` vs `public/style.css:1070-1089,1237-1273,2312-2346` — Panel chrome, form field labels/inputs, and table header/cell base styling duplicated between `style.css` and `admin.css`.
- `public/style.css`, `public/admin.css` — Color literals duplicating existing `:root` tokens.

---

## Test Fixes & Problems Solved (Done Last)

### Fix T1 — Behaviour-focused test suite + HTML rendering tests (`package.json`, `test/*.test.js`)
Update `package.json` `"test"` script to `node --test test/*.test.js` so `test/helpers/d1.js` is not executed as a zero-assertion test. Remove tests that mirror implementation constants, test internal helpers, or duplicate end-to-end coverage; rewrite internals-tied tests to check behaviour; add behaviour tests for Worker HTML page rendering.

Solves:
- `package.json:10`, `test/helpers/d1.js` — `node --test` discovers `test/helpers/d1.js` as a test file with 0 assertions.
- `test/scoring.test.js:7-30` — Repeats the full placement-point table and asserts `RULES.pointsPerKill === 2`.
- `test/discord.test.js`, `test/epic.test.js` — Tied to internal error classes (`DiscordError`/`EpicError`) and exact request plumbing; overlaps with `test/worker.test.js`.
- `test/validation.test.js` — Tests internal helper functions separately and duplicates registration validation covered in `test/worker.test.js`.
- `test/worker.test.js:245-248` — Tests the removed legacy `/api/stream` endpoint by name.
- `test/` — No behaviour tests verifying Worker HTML rendering.
