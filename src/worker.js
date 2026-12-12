import { awardCardHtml } from './award-card.js';
import { createDb } from './db.js';
import { createDiscord } from './discord.js';
import { createEpic } from './epic.js';
import { matchTeams, parseFnpr } from './fnpr.js';
import { RULES } from './rules.js';
import { captureGameScreenshots } from './screenshot.js';
import { leaderboard } from './scoring.js';
import { buildEdit, buildNewMessage, editableParts, parseMessageLink } from './bot-messages.js';
import { handlePurgeCommand } from './purge.js';
import { handleWithdrawInteraction, isWithdrawButton, removeTeam } from './withdraw.js';
import {
  buildTicketPanelPayload,
  handleTicketInteraction,
  INTERACTION_TYPE,
  verifyDiscordSignature,
} from './tickets.js';
import {
  validateDiscordMembers,
  validateEpicName,
  validateEpicPlayers,
  validateGameResults,
  validateLobbyPost,
  validateRegistration,
} from './validation.js';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_INTERACTION_BYTES = 256 * 1024;
const MAX_IMPORT_BYTES = 1024 * 1024;
const LOBBY_COUNTDOWN_SECONDS = 10 * 60;
// Must match the slower trigger in wrangler.jsonc; Discord allows 2 channel renames per 10 minutes.
const MEMBER_COUNT_CRON = '*/10 * * * *';
const MALDIVES_UTC_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Name for the countdown channel, counted in whole Maldives calendar days to tournamentDate (YYYY-MM-DD).
export function countdownChannelName(tournamentDate, nowMs) {
  const today = Math.floor((nowMs + MALDIVES_UTC_OFFSET_MS) / DAY_MS);
  const days = Date.parse(`${tournamentDate}T00:00:00Z`) / DAY_MS - today;
  if (days > 1) return `⏳ Starts in ${days} days`;
  if (days === 1) return '⏳ Starts tomorrow';
  if (days === 0) return '🔴 Tournament day!';
  return '🏁 Tournament over';
}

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

async function readRawBody(request, maxBytes = MAX_BODY_BYTES) {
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
    return '';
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

  return textDecoder.decode(combined);
}

async function readJsonBody(request, maxBytes = MAX_BODY_BYTES) {
  if (!request.body) {
    const err = new Error('Invalid JSON body');
    err.status = 400;
    throw err;
  }

  const raw = await readRawBody(request, maxBytes);
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON body');
    err.status = 400;
    throw err;
  }
}

function publicTeam(team) {
  return {
    id: team.id,
    name: team.name,
    player1: team.player1,
    player2: team.player2,
  };
}

function createDiscordClient(env) {
  return createDiscord({
    token: env.DISCORD_BOT_TOKEN,
    guildId: env.DISCORD_GUILD_ID,
    roleId: env.DISCORD_PARTICIPANT_ROLE_ID,
    reserveRoleId: env.DISCORD_RESERVE_ROLE_ID,
    fetch: globalThis.fetch,
  });
}

function createEpicClient(env) {
  return createEpic({
    apiKey: env.FORTNITE_API_KEY,
    fetch: globalThis.fetch,
  });
}

function discordFailureResponse(
  err,
  message = 'Could not check Discord right now. Try again in a minute.'
) {
  console.error('[worker] Discord API error:', {
    status: err?.status,
    message: err?.message,
    body: err?.body,
  });
  return jsonResponse(503, { error: message });
}

function formatLobbyMessage({ roleId, game, code, startUnix }) {
  return (
    `<@&${roleId}> **Game ${game} of ${RULES.games} — lobby is open!**\n` +
    `Matchmaking code: \`${code}\`\n` +
    `Queue up now. The match starts as soon as all teams are in the queue, and at the latest <t:${startUnix}:t> (<t:${startUnix}:R>).`
  );
}

function lobbyFollowUps({ roleId, game, startUnix }) {
  return [
    { sendAt: startUnix - 60, content: `<@&${roleId}> ⚠️ **1 minute left** — get in the Game ${game} queue now! Closes <t:${startUnix}:R>.` },
    { sendAt: startUnix, content: `🔴 **Game ${game} of ${RULES.games} is live — good luck!**` },
  ];
}

function formatStandingsCaption(roleId, game, siteUrl) {
  const base = String(siteUrl).replace(/\/+$/, '');
  return `<@&${roleId}> 📊 Standings after Game ${game} of ${RULES.games} — full table: ${base}/#standings`;
}

function formatAnnouncementMessage({ roleId, rows, championTeam, siteUrl }) {
  const base = String(siteUrl).replace(/\/+$/, '');
  const teamsWithResults = rows.filter((r) => r.games.length > 0).length;
  const first = rows[0];
  let topKills = first;
  for (const row of rows) {
    if (row.kills > topKills.kills) {
      topKills = row;
    }
  }

  const lines = [
    `<@&${roleId}> 🏆 **The Kaani Cup is over — thank you all for playing!**`,
    `Huge thanks to all ${teamsWithResults} duos who dropped in for ${RULES.games} games of Reload. You made it a great night.`,
    '',
    `👑 **Champions: ${first.name}** — <@${championTeam.discord1Id}> & ${championTeam.discord2Id ? `<@${championTeam.discord2Id}>` : championTeam.player2} · ${first.points} pts, ${first.wins} Victory Royale${first.wins === 1 ? '' : 's'}, ${first.kills} eliminations`,
  ];

  if (rows[1]) {
    lines.push(`🥈 ${rows[1].name} — ${rows[1].points} pts`);
  }
  if (rows[2]) {
    lines.push(`🥉 ${rows[2].name} — ${rows[2].points} pts`);
  }

  lines.push(
    `🎯 Most eliminations: ${topKills.name} (${topKills.kills})`,
    '',
    `Full results: ${base}/#standings`,
    'See you at the next Kaani Cup! 🎮'
  );

  return lines.join('\n');
}

function formatMvpMessage({ roleId, mvp }) {
  return `<@&${roleId}> ⭐ **Kaani Cup MVP: ${mvp.name}**${mvp.discordId ? ` — <@${mvp.discordId}>` : ''} from **${mvp.teamName}**. What a performance all tournament long. GG!`;
}

function errorMessage(err) {
  return err instanceof Error && err.message ? err.message : 'Unknown error';
}

async function postGameMedia(env, { game, finalContext, captureScreenshots }) {
  // Game results are already saved in D1; report screenshot/Discord failures without failing the save.
  const cardEntries = [];
  if (finalContext?.championRow && finalContext?.championTeam) {
    cardEntries.push({
      kind: 'announcement',
      html: awardCardHtml({
        title: 'WINNER',
        kicker: 'Tournament Champions',
        name: finalContext.championRow.name,
        subtitle: finalContext.championRow.players,
        skins: finalContext.winnerOutfits,
        siteUrl: env.PUBLIC_SITE_URL,
      }),
    });
  }
  if (finalContext?.mvp) {
    cardEntries.push({
      kind: 'mvp',
      html: awardCardHtml({
        title: 'MVP',
        kicker: 'Most Valuable Player',
        name: finalContext.mvp.name,
        subtitle: finalContext.mvp.teamName,
        skins: [finalContext.mvp.outfit],
        siteUrl: env.PUBLIC_SITE_URL,
      }),
    });
  }

  let shots;
  try {
    shots = await captureScreenshots(env.BROWSER, env.PUBLIC_SITE_URL, {
      cards: cardEntries.map((entry) => entry.html),
    });
  } catch (err) {
    const message = errorMessage(err);
    console.error('[worker] Failed to capture game screenshots:', {
      game,
      status: err?.status,
      message: err?.message,
      body: err?.body,
    });
    return {
      standings: { posted: false, error: message },
      announcement: finalContext ? { posted: false, error: message } : null,
      mvp: finalContext ? { posted: false, error: message } : null,
    };
  }

  const cardImages = new Map();
  cardEntries.forEach((entry, i) => {
    cardImages.set(entry.kind, shots.cards?.[i] ?? null);
  });

  const discord = createDiscordClient(env);

  let standings;
  try {
    await discord.postImage(env.DISCORD_LEADERBOARD_CHANNEL_ID, {
      content: formatStandingsCaption(
        env.DISCORD_PARTICIPANT_ROLE_ID,
        game,
        env.PUBLIC_SITE_URL
      ),
      filename: `standings-game-${game}.png`,
      image: shots.standings,
    });
    standings = { posted: true };
  } catch (err) {
    console.error('[worker] Failed to post standings screenshot:', {
      game,
      status: err?.status,
      message: err?.message,
      body: err?.body,
    });
    standings = { posted: false, error: errorMessage(err) };
  }

  let announcement = null;
  let mvp = null;
  if (finalContext) {
    const winnerCardImage = cardImages.get('announcement');
    if (!finalContext.championRow || !finalContext.championTeam || !winnerCardImage) {
      announcement = { posted: false, error: 'No champion available to announce' };
    } else {
      try {
        await discord.postImage(env.DISCORD_ANNOUNCEMENTS_CHANNEL_ID, {
          content: formatAnnouncementMessage({
            roleId: env.DISCORD_PARTICIPANT_ROLE_ID,
            rows: finalContext.rows,
            championTeam: finalContext.championTeam,
            siteUrl: env.PUBLIC_SITE_URL,
          }),
          filename: 'kaani-cup-winner.png',
          image: winnerCardImage,
        });
        announcement = { posted: true };
      } catch (err) {
        console.error('[worker] Failed to post champion announcement:', {
          game,
          status: err?.status,
          message: err?.message,
          body: err?.body,
        });
        announcement = { posted: false, error: errorMessage(err) };
      }
    }

    const mvpCardImage = cardImages.get('mvp');
    if (!finalContext.mvp || !mvpCardImage) {
      mvp = { posted: false, error: 'No MVP available to announce' };
    } else {
      try {
        await discord.postImage(env.DISCORD_ANNOUNCEMENTS_CHANNEL_ID, {
          content: formatMvpMessage({
            roleId: env.DISCORD_PARTICIPANT_ROLE_ID,
            mvp: finalContext.mvp,
          }),
          filename: 'kaani-cup-mvp.png',
          image: mvpCardImage,
        });
        mvp = { posted: true };
      } catch (err) {
        console.error('[worker] Failed to post MVP announcement:', {
          game,
          status: err?.status,
          message: err?.message,
          body: err?.body,
        });
        mvp = { posted: false, error: errorMessage(err) };
      }
    }
  }

  return { standings, announcement, mvp };
}

function epicFailureResponse(
  err,
  message = 'Could not check Epic accounts right now. Try again in a minute.'
) {
  console.error('[worker] Epic API error:', {
    status: err?.status,
    message: err?.message,
    body: err?.body,
  });
  return jsonResponse(503, { error: message });
}

async function handleApiRequest(request, env, ctx, url, captureScreenshots) {
  const { pathname } = url;
  const { method } = request;

  if (pathname === '/api/discord/interactions') {
    if (method !== 'POST') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }

    let rawBody;
    try {
      rawBody = await readRawBody(request, MAX_INTERACTION_BYTES);
    } catch (err) {
      return jsonResponse(err.status || 400, { error: err.message });
    }

    const valid = await verifyDiscordSignature({
      publicKey: env.DISCORD_PUBLIC_KEY,
      signature: request.headers.get('x-signature-ed25519'),
      timestamp: request.headers.get('x-signature-timestamp'),
      rawBody,
    });
    if (!valid) {
      return jsonResponse(401, { error: 'Invalid request signature' });
    }

    let interaction;
    try {
      interaction = JSON.parse(rawBody);
    } catch {
      return jsonResponse(400, { error: 'Invalid JSON body' });
    }

    const deps = { discord: createDiscordClient(env), db: createDb(env.DB), env, ctx };
    const isCommand = interaction.type === INTERACTION_TYPE.APPLICATION_COMMAND;
    const payload =
      isCommand && interaction.data?.name === 'purge'
        ? handlePurgeCommand(interaction, deps)
        : isCommand || isWithdrawButton(interaction)
          ? handleWithdrawInteraction(interaction, deps)
          : handleTicketInteraction(interaction, deps);
    return jsonResponse(200, payload);
  }

  if (pathname === '/api/admin/ticket-panel') {
    if (!(await isAuthorized(request, env))) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }
    if (method !== 'POST') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }

    const discord = createDiscordClient(env);
    try {
      await discord.postMessage(
        env.DISCORD_SUPPORT_CHANNEL_ID,
        buildTicketPanelPayload()
      );
    } catch (err) {
      return discordFailureResponse(
        err,
        'Could not post to Discord right now. Try again in a minute.'
      );
    }

    return jsonResponse(200, { ok: true });
  }

  const db = createDb(env.DB);

  if (pathname === '/api/teams') {
    if (method !== 'GET') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }
    const [teams, reserves] = await Promise.all([db.listTeams(), db.listReserves()]);
    return jsonResponse(200, {
      teams: teams.map(publicTeam),
      count: teams.length,
      maxTeams: RULES.maxTeams,
      reserves: reserves.map(publicTeam),
      maxReserves: RULES.maxReserves,
    });
  }

  if (pathname === '/api/epic-lookup') {
    if (method !== 'GET') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }
    const nameCheck = validateEpicName(url.searchParams.get('name'));
    if (!nameCheck.ok) {
      return jsonResponse(nameCheck.status, { error: nameCheck.error });
    }

    const epic = createEpicClient(env);
    let account;
    try {
      account = await epic.findAccount(nameCheck.value);
    } catch (err) {
      return epicFailureResponse(err);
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

  if (pathname === '/api/register') {
    if (method !== 'POST') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }
    let body;
    try {
      body = await readJsonBody(request);
    } catch (err) {
      return jsonResponse(err.status || 400, { error: err.message });
    }

    const existingTeams = [...(await db.listTeams()), ...(await db.listReserves())];
    const check = validateRegistration(body, existingTeams);
    if (!check.ok) {
      return jsonResponse(check.status, { error: check.error });
    }
    const { reserve } = check.value;

    const epic = createEpicClient(env);
    const discord = createDiscordClient(env);
    const [epic1Res, epic2Res, member1Res, member2Res] = await Promise.allSettled([
      epic.findAccount(check.value.player1),
      epic.findAccount(check.value.player2),
      discord.findMember(check.value.discord1),
      check.value.discord2 ? discord.findMember(check.value.discord2) : null,
    ]);

    if (epic1Res.status === 'rejected') {
      return epicFailureResponse(epic1Res.reason);
    }
    if (epic2Res.status === 'rejected') {
      return epicFailureResponse(epic2Res.reason);
    }
    if (member1Res.status === 'rejected') {
      return discordFailureResponse(member1Res.reason);
    }
    if (member2Res.status === 'rejected') {
      return discordFailureResponse(member2Res.reason);
    }

    const epic1 = epic1Res.value;
    const epic2 = epic2Res.value;
    const member1 = member1Res.value;
    const member2 = member2Res.value;

    const missingEpic = [];
    if (!epic1) missingEpic.push(check.value.player1);
    if (!epic2) missingEpic.push(check.value.player2);
    if (missingEpic.length > 0) {
      const error =
        missingEpic.length === 1
          ? `Epic account "${missingEpic[0]}" not found. Check the spelling.`
          : `Epic accounts "${missingEpic[0]}" and "${missingEpic[1]}" not found. Check the spelling.`;
      return jsonResponse(400, {
        error,
        code: 'EPIC_NOT_FOUND',
      });
    }

    const epicCheck = validateEpicPlayers(epic1.name, epic2.name, existingTeams);
    if (!epicCheck.ok) {
      return jsonResponse(epicCheck.status, { error: epicCheck.error });
    }

    const missing = [];
    if (!member1) missing.push(check.value.discord1);
    if (check.value.discord2 && !member2) missing.push(check.value.discord2);
    if (missing.length > 0) {
      return jsonResponse(400, {
        error: `Every Discord username entered must be in the Discord server. Not found: ${missing.join(', ')}.`,
        code: 'DISCORD_NOT_FOUND',
      });
    }

    const memberCheck = validateDiscordMembers(member1, member2, existingTeams);
    if (!memberCheck.ok) {
      return jsonResponse(memberCheck.status, { error: memberCheck.error });
    }

    const memberIds = [member1.id, member2?.id].filter(Boolean);
    const roleResults = await Promise.allSettled(memberIds.map((id) => discord.addRole(id, { reserve })));
    const addedIds = memberIds.filter((_, i) => roleResults[i].status === 'fulfilled');
    const failedRole = roleResults.find((r) => r.status === 'rejected');
    if (failedRole) {
      if (addedIds.length > 0) {
        await Promise.allSettled(addedIds.map((id) => discord.removeRole(id, { reserve })));
      }
      return discordFailureResponse(failedRole.reason);
    }

    let created;
    try {
      created = await db.addTeam({
        name: check.value.name,
        player1: epic1.name,
        player2: epic2.name,
        discord1: member1.username,
        discord1Id: member1.id,
        discord2: member2?.username ?? null,
        discord2Id: member2?.id ?? null,
        reserve,
      });
    } catch (err) {
      await Promise.allSettled(memberIds.map((id) => discord.removeRole(id, { reserve })));
      throw err;
    }

    return jsonResponse(201, { team: publicTeam(created), reserve });
  }

  if (pathname === '/api/leaderboard') {
    if (method !== 'GET') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }
    const [rawTeams, reserves, results] = await Promise.all([
      db.listTeams(),
      db.listReserves(),
      db.listResults(),
    ]);
    const teams = rawTeams.map(publicTeam);
    return jsonResponse(200, {
      leaderboard: leaderboard(teams, results),
      teams,
      teamCount: teams.length,
      maxTeams: RULES.maxTeams,
      reserves: reserves.map(publicTeam),
      maxReserves: RULES.maxReserves,
      games: RULES.games,
      mode: RULES.mode,
      placementPoints: RULES.placementPoints,
      pointsPerKill: RULES.pointsPerKill,
      maxScoredKillsPerGame: RULES.maxScoredKillsPerGame,
      updatedAt: new Date().toISOString(),
    });
  }

  if (pathname === '/api/admin/teams') {
    if (!(await isAuthorized(request, env))) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }

    if (method === 'GET') {
      const [teams, reserves, results] = await Promise.all([
        db.listTeams(),
        db.listReserves(),
        db.listResults(),
      ]);
      return jsonResponse(200, {
        teams,
        reserves,
        results,
        games: RULES.games,
        maxTeams: RULES.maxTeams,
      });
    }

    if (method === 'DELETE') {
      const idParam = url.searchParams.get('id');
      if (!idParam || !/^\d+$/.test(idParam)) {
        return jsonResponse(400, { error: 'Query requires a valid numeric id' });
      }
      const id = Number(idParam);
      if (!Number.isSafeInteger(id) || id < 1) {
        return jsonResponse(400, { error: 'Query requires a valid numeric id' });
      }

      const team = await db.getTeam(id);
      if (!team) {
        return jsonResponse(404, { error: 'Team not found' });
      }

      let deleted;
      try {
        deleted = await removeTeam(team, { db, discord: createDiscordClient(env), env });
      } catch (err) {
        return discordFailureResponse(err);
      }
      if (!deleted) {
        return jsonResponse(404, { error: 'Team not found' });
      }
      return jsonResponse(200, { ok: true });
    }

    return jsonResponse(405, { error: 'Method Not Allowed' });
  }

  if (pathname === '/api/admin/lobby') {
    if (!(await isAuthorized(request, env))) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }
    if (method !== 'POST') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }

    let body;
    try {
      body = await readJsonBody(request);
    } catch (err) {
      return jsonResponse(err.status || 400, { error: err.message });
    }

    const check = validateLobbyPost(body);
    if (!check.ok) {
      return jsonResponse(check.status, { error: check.error });
    }

    const { game, code, test } = check.value;
    // A test run goes to the staff-only channel and names the Staff role. Posts only notify the
    // Participant role (postMessage's allowed_mentions), so a test pings nobody.
    const channelId = test ? env.DISCORD_LOBBY_TEST_CHANNEL_ID : env.DISCORD_LOBBY_CHANNEL_ID;
    const roleId = test ? env.DISCORD_STAFF_ROLE_ID : env.DISCORD_PARTICIPANT_ROLE_ID;
    const startUnix = Math.floor(Date.now() / 1000) + LOBBY_COUNTDOWN_SECONDS;
    const content = formatLobbyMessage({ roleId, game, code, startUnix });

    const discord = createDiscordClient(env);
    try {
      await discord.postMessage(channelId, { content });
    } catch (err) {
      return discordFailureResponse(
        err,
        'Could not post to Discord right now. Try again in a minute.'
      );
    }

    // A re-sent code replaces the previous lobby's pending reminders.
    await db.replaceScheduledPosts(
      lobbyFollowUps({ roleId, game, startUnix }).map((post) => ({ ...post, channelId }))
    );

    return jsonResponse(200, { ok: true, game, code, test, startUnix });
  }

  if (pathname === '/api/admin/channels') {
    if (!(await isAuthorized(request, env))) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }
    if (method !== 'GET') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }
    let channels;
    try {
      channels = await createDiscordClient(env).listChannels();
    } catch (err) {
      return discordFailureResponse(err);
    }
    // Text (0) and announcement (5) channels, in the order Discord shows them.
    const textChannels = channels
      .filter((ch) => ch.type === 0 || ch.type === 5)
      .sort((a, b) => a.position - b.position)
      .map((ch) => ({ id: ch.id, name: ch.name }));
    return jsonResponse(200, { channels: textChannels });
  }

  if (pathname === '/api/admin/message') {
    if (!(await isAuthorized(request, env))) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }
    const discord = createDiscordClient(env);
    const discordError = (err) =>
      discordFailureResponse(err, `Discord said no: ${errorMessage(err)}. The bot can only post where it has access, and only edit its own messages.`);

    if (method === 'POST') {
      let body;
      try {
        body = await readJsonBody(request);
      } catch (err) {
        return jsonResponse(err.status || 400, { error: err.message });
      }
      const built = buildNewMessage(body, { participantRoleId: env.DISCORD_PARTICIPANT_ROLE_ID });
      if (!built.ok) return jsonResponse(built.status, { error: built.error });
      try {
        const sent = await discord.postMessage(built.channelId, built.payload);
        return jsonResponse(200, { ok: true, link: `https://discord.com/channels/${env.DISCORD_GUILD_ID}/${built.channelId}/${sent.id}` });
      } catch (err) {
        return discordError(err);
      }
    }

    if (method === 'GET' || method === 'PATCH') {
      let body = {};
      if (method === 'PATCH') {
        try {
          body = await readJsonBody(request);
        } catch (err) {
          return jsonResponse(err.status || 400, { error: err.message });
        }
      }
      const link = parseMessageLink(method === 'GET' ? url.searchParams.get('link') : body.link, env.DISCORD_GUILD_ID);
      if (!link.ok) return jsonResponse(link.status, { error: link.error });
      try {
        const message = await discord.getMessage(link.channelId, link.messageId);
        if (method === 'GET') return jsonResponse(200, editableParts(message));
        const edit = buildEdit(message, body);
        if (!edit.ok) return jsonResponse(edit.status, { error: edit.error });
        await discord.editMessage(link.channelId, link.messageId, edit.payload);
        return jsonResponse(200, { ok: true });
      } catch (err) {
        return discordError(err);
      }
    }

    return jsonResponse(405, { error: 'Method Not Allowed' });
  }

  if (pathname === '/api/admin/import') {
    if (!(await isAuthorized(request, env))) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }
    if (method !== 'POST') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }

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

  const gameMatch = pathname.match(/^\/api\/admin\/games\/([^/]+)$/);
  if (gameMatch) {
    if (!(await isAuthorized(request, env))) {
      return jsonResponse(401, { error: 'Unauthorized' });
    }
    if (method !== 'PUT') {
      return jsonResponse(405, { error: 'Method Not Allowed' });
    }

    const rawGame = gameMatch[1];
    if (!/^\d+$/.test(rawGame)) {
      return jsonResponse(400, {
        error: `game must be an integer between 1 and ${RULES.games}`,
      });
    }
    const game = Number(rawGame);

    let body;
    try {
      body = await readJsonBody(request);
    } catch (err) {
      return jsonResponse(err.status || 400, { error: err.message });
    }

    const teams = await db.listTeams();
    const existingTeamIds = new Set(teams.map((t) => t.id));
    const check = validateGameResults(game, body, existingTeamIds);
    if (!check.ok) {
      return jsonResponse(400, { error: check.error });
    }

    const isFinalGame = game === RULES.games;
    let winnerOutfits = null;
    let mvpOutfit = null;
    if (isFinalGame) {
      const skinNames = [...check.winnerSkins, check.mvp.skin];
      const epic = createEpicClient(env);
      let outfits;
      try {
        outfits = await Promise.all(skinNames.map((skin) => epic.findOutfit(skin)));
      } catch (err) {
        return epicFailureResponse(
          err,
          'Could not look up Fortnite skins right now. Try again in a minute.'
        );
      }
      const missing = skinNames.find((_, i) => !outfits[i]);
      if (missing) {
        return jsonResponse(400, { error: `Skin "${missing}" not found` });
      }
      winnerOutfits = outfits.slice(0, 2);
      mvpOutfit = outfits[2];
    }

    await db.replaceGameResults(game, check.results);

    let finalContext = null;
    if (isFinalGame) {
      const rows = leaderboard(teams, await db.listResults());
      const championRow = rows[0] ?? null;
      const championTeam = championRow
        ? teams.find((t) => t.id === championRow.teamId) ?? null
        : null;
      const mvpTeam = teams.find((t) => t.id === check.mvp.teamId) ?? null;
      const mvp = mvpTeam
        ? {
            name: check.mvp.player === 1 ? mvpTeam.player1 : mvpTeam.player2,
            discordId: check.mvp.player === 1 ? mvpTeam.discord1Id : mvpTeam.discord2Id,
            teamName: mvpTeam.name,
            outfit: mvpOutfit,
          }
        : null;
      finalContext = { rows, championRow, championTeam, winnerOutfits, mvp };
    }

    const { standings, announcement, mvp } = await postGameMedia(env, {
      game,
      finalContext,
      captureScreenshots,
    });
    return jsonResponse(200, {
      ok: true,
      game,
      saved: check.results.length,
      standingsPosted: standings.posted,
      ...(standings.error ? { standingsError: standings.error } : {}),
      ...(announcement
        ? {
            announcementPosted: announcement.posted,
            ...(announcement.error ? { announcementError: announcement.error } : {}),
          }
        : {}),
      ...(mvp
        ? {
            mvpPosted: mvp.posted,
            ...(mvp.error ? { mvpError: mvp.error } : {}),
          }
        : {}),
    });
  }

  return jsonResponse(404, { error: 'Not Found' });
}

export function createWorker({ captureScreenshots = captureGameScreenshots } = {}) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);

      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        try {
          return await handleApiRequest(request, env, ctx, url, captureScreenshots);
        } catch (err) {
          console.error('[worker] Unhandled request error:', err);
          return jsonResponse(500, { error: 'Internal Server Error' });
        }
      }

      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    },

    async scheduled(event, env) {
      const discord = createDiscordClient(env);
      const due = await createDb(env.DB).takeDuePosts(Math.floor(Date.now() / 1000));
      for (const post of due) {
        await discord.postMessage(post.channelId, { content: post.content });
      }
      if (event.cron === MEMBER_COUNT_CRON) {
        const count = await discord.getMemberCount();
        await discord.renameChannel(env.DISCORD_MEMBER_COUNT_CHANNEL_ID, `👥 Members: ${count}`);
        const teams = await createDb(env.DB).listTeams();
        await discord.renameChannel(env.DISCORD_TEAM_COUNT_CHANNEL_ID, `🏆 Teams: ${teams.length}/${RULES.maxTeams}`);
        await discord.renameChannel(
          env.DISCORD_COUNTDOWN_CHANNEL_ID,
          countdownChannelName(env.TOURNAMENT_DATE, Date.now())
        );
      }
    },
  };
}

export default createWorker();
