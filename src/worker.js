import { createDb, publicTeam } from './db.js';
import { createDiscord } from './discord.js';
import { createEpic } from './epic.js';
import { RULES } from './event.js';
import { matchTeams, parseFnpr } from './fnpr.js';
import { renderHtmlResponse } from './pages.js';
import { leaderboard } from './scoring.js';
import { UpstreamError } from './upstream.js';
import {
  validateEpicName,
  validateGameResults,
  validateRegistrationInput,
  validateTeamSlot,
  validateVerifiedPlayers,
} from './validation.js';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_IMPORT_BYTES = 1024 * 1024;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

async function sha256(value) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(value)
  );
  return new Uint8Array(digest);
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function isAuthorized(request, env) {
  const expected = env.ADMIN_PASSWORD;
  if (typeof expected !== 'string' || expected.length === 0) return false;
  const header = request.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) return false;
  const candidate = header.slice('Bearer '.length);
  // Compare fixed-size SHA-256 digests so comparison never leaks password length.
  const [candidateHash, expectedHash] = await Promise.all([
    sha256(candidate),
    sha256(expected),
  ]);
  return timingSafeEqualBytes(candidateHash, expectedHash);
}

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readJsonBody(request, maxBytes = MAX_BODY_BYTES) {
  const contentLength = request.headers.get('content-length');
  if (
    contentLength !== null &&
    /^\d+$/.test(contentLength) &&
    Number(contentLength) > maxBytes
  ) {
    const err = new Error('Request body too large');
    err.status = 413;
    throw err;
  }

  if (!request.body) {
    const err = new Error('Invalid JSON body');
    err.status = 400;
    throw err;
  }

  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        const err = new Error('Request body too large');
        err.status = 413;
        throw err;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const raw = textDecoder.decode(combined);
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON body');
    err.status = 400;
    throw err;
  }
}

function createDiscordClient(env) {
  return createDiscord({
    token: env.DISCORD_BOT_TOKEN,
    guildId: env.DISCORD_GUILD_ID,
    roleId: env.DISCORD_PARTICIPANT_ROLE_ID,
  });
}

function createEpicClient(env) {
  return createEpic({ apiKey: env.FORTNITE_API_KEY });
}

function upstreamFailureResponse(err) {
  const service = err instanceof UpstreamError ? err.service : 'upstream service';
  console.error(`[worker] ${service} error:`, {
    status: err?.status,
    message: err?.message,
    body: err?.body,
  });
  return jsonResponse(503, {
    error: `Could not check ${service} right now. Try again in a minute.`,
  });
}

async function handleGetTeams({ db }) {
  const teams = (await db.listTeams()).map(publicTeam);
  return jsonResponse(200, {
    teams,
    count: teams.length,
    maxTeams: RULES.maxTeams,
  });
}

async function handleEpicLookup({ env, url }) {
  const nameCheck = validateEpicName(url.searchParams.get('name'));
  if (!nameCheck.ok) {
    return jsonResponse(nameCheck.status, { error: nameCheck.error });
  }

  const epic = createEpicClient(env);
  let account;
  try {
    account = await epic.findAccount(nameCheck.value);
  } catch (err) {
    return upstreamFailureResponse(err);
  }

  if (!account) {
    return jsonResponse(200, { found: false });
  }
  return jsonResponse(200, {
    found: true,
    name: account.name,
    platform: account.platform,
  });
}

async function handleRegister({ request, env, db }) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (err) {
    return jsonResponse(err.status || 400, { error: err.message });
  }

  const inputCheck = validateRegistrationInput(body);
  if (!inputCheck.ok) {
    return jsonResponse(inputCheck.status, { error: inputCheck.error });
  }
  const input = inputCheck.value;

  const existingTeams = await db.listTeams();
  const slotCheck = validateTeamSlot(input.name, existingTeams);
  if (!slotCheck.ok) {
    return jsonResponse(slotCheck.status, { error: slotCheck.error });
  }

  const epic = createEpicClient(env);
  const discord = createDiscordClient(env);
  const settled = await Promise.allSettled([
    epic.findAccount(input.player1),
    epic.findAccount(input.player2),
    discord.findMember(input.discord1),
    discord.findMember(input.discord2),
  ]);

  const failedLookup = settled.find((r) => r.status === 'rejected');
  if (failedLookup) {
    return upstreamFailureResponse(failedLookup.reason);
  }

  const [epic1, epic2, member1, member2] = settled.map((r) => r.value);

  const missingEpic = [
    !epic1 && input.player1,
    !epic2 && input.player2,
  ].filter(Boolean);
  if (missingEpic.length > 0) {
    return jsonResponse(400, {
      error: `Epic account not found: ${missingEpic.join(', ')}. Check the spelling.`,
      code: 'EPIC_NOT_FOUND',
    });
  }

  const missingDiscord = [
    !member1 && input.discord1,
    !member2 && input.discord2,
  ].filter(Boolean);
  if (missingDiscord.length > 0) {
    return jsonResponse(400, {
      error: `Both players must be in the Discord server. Not found: ${missingDiscord.join(', ')}.`,
      code: 'DISCORD_NOT_FOUND',
    });
  }

  const conflictCheck = validateVerifiedPlayers(
    { player1: epic1.name, player2: epic2.name, member1, member2 },
    existingTeams
  );
  if (!conflictCheck.ok) {
    return jsonResponse(conflictCheck.status, { error: conflictCheck.error });
  }

  const memberIds = [member1.id, member2.id];
  const roleResults = await Promise.allSettled(
    memberIds.map((id) => discord.addRole(id))
  );
  const failedRole = roleResults.find((r) => r.status === 'rejected');
  if (failedRole) {
    const addedIds = memberIds.filter((_, i) => roleResults[i].status === 'fulfilled');
    if (addedIds.length > 0) {
      // Discord has no multi-member role transaction; roll back whichever role succeeded.
      await Promise.allSettled(addedIds.map((id) => discord.removeRole(id)));
    }
    return upstreamFailureResponse(failedRole.reason);
  }

  let created;
  try {
    created = await db.addTeam({
      name: input.name,
      player1: epic1.name,
      player2: epic2.name,
      discord1: member1.username,
      discord1Id: member1.id,
      discord2: member2.username,
      discord2Id: member2.id,
    });
  } catch (err) {
    // Discord and D1 cannot share a transaction; best-effort remove roles if DB insert fails.
    await Promise.allSettled(memberIds.map((id) => discord.removeRole(id)));
    throw err;
  }

  return jsonResponse(201, { team: publicTeam(created) });
}

async function handleGetLeaderboard({ db }) {
  const [rawTeams, results] = await Promise.all([
    db.listTeams(),
    db.listResults(),
  ]);
  const teams = rawTeams.map(publicTeam);
  return jsonResponse(200, {
    leaderboard: leaderboard(teams, results),
    teams,
    teamCount: teams.length,
    rules: RULES,
    updatedAt: new Date().toISOString(),
  });
}

async function handleAdminGetTeams({ db }) {
  const [teams, results] = await Promise.all([
    db.listTeams(),
    db.listResults(),
  ]);
  return jsonResponse(200, {
    teams,
    results,
    rules: RULES,
  });
}

async function handleAdminDeleteTeam({ env, url, db }) {
  const idParam = url.searchParams.get('id');
  const id = /^\d+$/.test(idParam || '') ? Number(idParam) : NaN;
  if (!Number.isSafeInteger(id) || id < 1) {
    return jsonResponse(400, { error: 'Query requires a valid numeric id' });
  }

  const team = await db.getTeam(id);
  if (!team) {
    return jsonResponse(404, { error: 'Team not found' });
  }

  const discord = createDiscordClient(env);
  try {
    await Promise.all([
      discord.removeRole(team.discord1Id),
      discord.removeRole(team.discord2Id),
    ]);
  } catch (err) {
    return upstreamFailureResponse(err);
  }

  const deleted = await db.deleteTeam(id);
  if (!deleted) {
    return jsonResponse(404, { error: 'Team not found' });
  }
  return jsonResponse(200, { ok: true });
}

async function handleAdminImport({ request, db }) {
  let body;
  try {
    body = await readJsonBody(request, MAX_IMPORT_BYTES);
  } catch (err) {
    return jsonResponse(err.status || 400, { error: err.message });
  }

  if (
    !body ||
    typeof body !== 'object' ||
    typeof body.html !== 'string' ||
    !body.html.trim()
  ) {
    return jsonResponse(400, { error: 'html must be a non-empty string' });
  }

  let parsed;
  try {
    parsed = parseFnpr(body.html);
  } catch (err) {
    return jsonResponse(400, { error: err.message });
  }

  const matched = matchTeams(parsed, await db.listTeams());
  return jsonResponse(200, {
    sessionId: parsed.sessionId,
    mode: parsed.mode,
    rows: matched.rows,
    missingTeams: matched.missingTeams,
  });
}

async function handleAdminSaveGame({ request, db, params }) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (err) {
    return jsonResponse(err.status || 400, { error: err.message });
  }

  const existingTeamIds = new Set((await db.listTeams()).map((t) => t.id));
  const check = validateGameResults(params[0], body, existingTeamIds);
  if (!check.ok) {
    return jsonResponse(400, { error: check.error });
  }

  await db.replaceGameResults(check.game, check.results);
  return jsonResponse(200, {
    ok: true,
    game: check.game,
    saved: check.results.length,
  });
}

const API_ROUTES = [
  { method: 'GET', path: '/api/teams', handler: handleGetTeams },
  { method: 'GET', path: '/api/epic-lookup', handler: handleEpicLookup },
  { method: 'POST', path: '/api/register', handler: handleRegister },
  { method: 'GET', path: '/api/leaderboard', handler: handleGetLeaderboard },
  { method: 'GET', path: '/api/admin/teams', auth: true, handler: handleAdminGetTeams },
  { method: 'DELETE', path: '/api/admin/teams', auth: true, handler: handleAdminDeleteTeam },
  { method: 'POST', path: '/api/admin/import', auth: true, handler: handleAdminImport },
  { method: 'PUT', pattern: /^\/api\/admin\/games\/([^/]+)$/, auth: true, handler: handleAdminSaveGame },
];

async function handleApiRequest(request, env, url) {
  const matches = [];
  for (const route of API_ROUTES) {
    if (route.path) {
      if (route.path === url.pathname) {
        matches.push({ route, params: [] });
      }
    } else {
      const m = url.pathname.match(route.pattern);
      if (m) {
        matches.push({ route, params: m.slice(1) });
      }
    }
  }

  if (matches.length === 0) {
    return jsonResponse(404, { error: 'Not Found' });
  }

  if (matches.some(({ route }) => route.auth)) {
    if (!(await isAuthorized(request, env))) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }
  }

  const matched = matches.find(({ route }) => route.method === request.method);
  if (!matched) {
    return jsonResponse(405, { error: 'Method Not Allowed' });
  }

  const db = createDb(env.DB);
  return matched.route.handler({
    request,
    env,
    url,
    db,
    params: matched.params,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await handleApiRequest(request, env, url);
      } catch (err) {
        console.error('[worker] Unhandled request error:', err);
        return jsonResponse(500, { error: 'Internal Server Error' });
      }
    }

    const assetRes = await env.ASSETS.fetch(request);
    return renderHtmlResponse(assetRes);
  },
};
