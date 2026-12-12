import { normalizeName } from './names.js';
import { RULES } from './rules.js';

const DISCORD_USERNAME_RE = /^[a-z0-9_.]{2,32}$/;
const LOBBY_CODE_RE = /^[A-Za-z0-9_-]{3,32}$/;

export const EPIC_NAME_MIN = 3;
export const EPIC_NAME_MAX = 16;
export const SKIN_NAME_MAX = 64;

function cleanField(value) {
  return typeof value === 'string' ? value.trim() : null;
}

export function validateEpicName(value, label = 'Epic name') {
  const cleaned = cleanField(value);
  if (!cleaned || cleaned.length < EPIC_NAME_MIN || cleaned.length > EPIC_NAME_MAX) {
    return {
      ok: false,
      status: 400,
      error: `${label} must be between ${EPIC_NAME_MIN} and ${EPIC_NAME_MAX} characters`,
    };
  }
  return { ok: true, value: cleaned };
}

export function validateEpicPlayers(player1, player2, existingTeams) {
  const norm1 = normalizeName(player1);
  const norm2 = normalizeName(player2);
  if (norm1 === norm2) {
    return {
      ok: false,
      status: 400,
      error: 'Player 1 and Player 2 must be different Epic names',
    };
  }

  const usedPlayers = new Set();
  for (const team of existingTeams) {
    usedPlayers.add(normalizeName(team.player1));
    usedPlayers.add(normalizeName(team.player2));
  }

  if (usedPlayers.has(norm1)) {
    return {
      ok: false,
      status: 400,
      error: `Epic name "${player1}" is already registered on another team`,
    };
  }
  if (usedPlayers.has(norm2)) {
    return {
      ok: false,
      status: 400,
      error: `Epic name "${player2}" is already registered on another team`,
    };
  }

  return { ok: true };
}

export function normalizeDiscordUsername(value) {
  if (typeof value !== 'string') return null;
  let cleaned = value.trim();
  if (cleaned.startsWith('@')) {
    cleaned = cleaned.slice(1);
  }
  return cleaned.toLowerCase();
}

// existingTeams holds every registration, waitlisted ones included (reserve: true).
export function validateRegistration(body, existingTeams) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'Body must be a JSON object' };
  }

  const teamName = cleanField(body.teamName);
  const player1Check = validateEpicName(body.player1, 'Player 1 Epic name');
  const player2Check = validateEpicName(body.player2, 'Player 2 Epic name');
  const discord1 = normalizeDiscordUsername(body.discord1);
  const discord2 = normalizeDiscordUsername(body.discord2);

  if (!teamName || teamName.length < 2 || teamName.length > 32) {
    return {
      ok: false,
      status: 400,
      error: 'Team name must be between 2 and 32 characters',
    };
  }
  if (!player1Check.ok) {
    return player1Check;
  }
  if (!player2Check.ok) {
    return player2Check;
  }
  const player1 = player1Check.value;
  const player2 = player2Check.value;
  if (!discord1 || !DISCORD_USERNAME_RE.test(discord1)) {
    return {
      ok: false,
      status: 400,
      error:
        'Player 1 Discord username must be 2–32 characters using only letters, numbers, underscores, or periods (no #1234)',
    };
  }
  // Player 2's Discord is optional; only the player who signs up must be in the server.
  if (discord2 && !DISCORD_USERNAME_RE.test(discord2)) {
    return {
      ok: false,
      status: 400,
      error:
        'Player 2 Discord username must be 2–32 characters using only letters, numbers, underscores, or periods (no #1234)',
    };
  }

  if (normalizeName(player1) === normalizeName(player2)) {
    return {
      ok: false,
      status: 400,
      error: 'Player 1 and Player 2 must be different Epic names',
    };
  }
  if (discord1 === discord2) {
    return {
      ok: false,
      status: 400,
      error: 'Player 1 and Player 2 must have different Discord usernames',
    };
  }

  const reserveCount = existingTeams.filter((t) => t.reserve).length;
  const reserve = existingTeams.length - reserveCount >= RULES.maxTeams;
  if (reserve && reserveCount >= RULES.maxReserves) {
    return {
      ok: false,
      status: 409,
      error: `The tournament and the waitlist are both full (${RULES.maxTeams} teams, ${RULES.maxReserves} reserves)`,
    };
  }

  const lowerTeamName = teamName.toLowerCase();
  for (const team of existingTeams) {
    if (team.name.toLowerCase() === lowerTeamName) {
      return {
        ok: false,
        status: 400,
        error: `Team name "${teamName}" is already registered`,
      };
    }
  }

  const epicDupCheck = validateEpicPlayers(player1, player2, existingTeams);
  if (!epicDupCheck.ok) {
    return epicDupCheck;
  }

  return {
    ok: true,
    value: { name: teamName, player1, player2, discord1, discord2: discord2 || null, reserve },
  };
}

export function validateDiscordMembers(member1, member2, existingTeams) {
  if (member1.id === member2?.id) {
    return {
      ok: false,
      status: 400,
      error: 'Player 1 and Player 2 must be different Discord accounts',
    };
  }

  const usedDiscordIds = new Set();
  for (const team of existingTeams) {
    if (team.discord1Id) usedDiscordIds.add(team.discord1Id);
    if (team.discord2Id) usedDiscordIds.add(team.discord2Id);
  }

  if (usedDiscordIds.has(member1.id)) {
    return {
      ok: false,
      status: 400,
      error: `Discord user "${member1.username}" is already registered on another team`,
    };
  }
  if (member2 && usedDiscordIds.has(member2.id)) {
    return {
      ok: false,
      status: 400,
      error: `Discord user "${member2.username}" is already registered on another team`,
    };
  }

  return { ok: true };
}

export function validateGameResults(game, body, existingTeamIds) {
  if (!Number.isInteger(game) || game < 1 || game > RULES.games) {
    return {
      ok: false,
      error: `game must be an integer between 1 and ${RULES.games}`,
    };
  }
  if (!body || typeof body !== 'object' || !Array.isArray(body.results)) {
    return { ok: false, error: 'Body must contain a results array' };
  }

  const seenTeams = new Set();
  const seenPlacements = new Set();
  const results = [];

  for (let i = 0; i < body.results.length; i += 1) {
    const row = body.results[i];
    if (!row || typeof row !== 'object') {
      return { ok: false, error: `Row ${i + 1} must be an object` };
    }

    const { teamId, placement, kills } = row;
    if (!Number.isInteger(teamId) || !existingTeamIds.has(teamId)) {
      return { ok: false, error: `Row ${i + 1}: unknown teamId ${teamId}` };
    }
    if (seenTeams.has(teamId)) {
      return { ok: false, error: `Duplicate teamId ${teamId} in game ${game}` };
    }
    seenTeams.add(teamId);

    if (!Number.isInteger(placement) || placement < 1 || placement > 100) {
      return {
        ok: false,
        error: `Row ${i + 1}: placement must be an integer between 1 and 100`,
      };
    }
    if (seenPlacements.has(placement)) {
      return {
        ok: false,
        error: `Duplicate placement #${placement} in game ${game}`,
      };
    }
    seenPlacements.add(placement);

    if (!Number.isInteger(kills) || kills < 0) {
      return {
        ok: false,
        error: `Row ${i + 1}: kills must be an integer >= 0`,
      };
    }

    results.push({ teamId, placement, kills });
  }

  if (game === RULES.games) {
    if (!Array.isArray(body.winnerSkins) || body.winnerSkins.length !== 2) {
      return {
        ok: false,
        error: 'Final game requires winnerSkins with 2 outfit names',
      };
    }
    const winnerSkins = [];
    for (let i = 0; i < 2; i += 1) {
      const cleaned = cleanField(body.winnerSkins[i]);
      if (!cleaned || cleaned.length > SKIN_NAME_MAX) {
        return {
          ok: false,
          error: `Winner skin ${i + 1} must be between 1 and ${SKIN_NAME_MAX} characters`,
        };
      }
      winnerSkins.push(cleaned);
    }

    if (!body.mvp || typeof body.mvp !== 'object' || Array.isArray(body.mvp)) {
      return {
        ok: false,
        error: 'Final game requires mvp with teamId, player (1 or 2), and skin',
      };
    }
    const { teamId: mvpTeamId, player: mvpPlayer } = body.mvp;
    if (!Number.isInteger(mvpTeamId) || !existingTeamIds.has(mvpTeamId)) {
      return {
        ok: false,
        error: `MVP: unknown teamId ${mvpTeamId}`,
      };
    }
    if (mvpPlayer !== 1 && mvpPlayer !== 2) {
      return {
        ok: false,
        error: 'MVP player must be 1 or 2',
      };
    }
    const mvpSkin = cleanField(body.mvp.skin);
    if (!mvpSkin || mvpSkin.length > SKIN_NAME_MAX) {
      return {
        ok: false,
        error: `MVP skin must be between 1 and ${SKIN_NAME_MAX} characters`,
      };
    }

    return {
      ok: true,
      results,
      winnerSkins,
      mvp: { teamId: mvpTeamId, player: mvpPlayer, skin: mvpSkin },
    };
  }

  return { ok: true, results };
}

export function validateLobbyPost(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'Body must be a JSON object' };
  }

  const { game } = body;
  if (!Number.isInteger(game) || game < 1 || game > RULES.games) {
    return {
      ok: false,
      status: 400,
      error: `game must be an integer between 1 and ${RULES.games}`,
    };
  }

  const code = cleanField(body.code);
  if (!code || !LOBBY_CODE_RE.test(code)) {
    return {
      ok: false,
      status: 400,
      error:
        'Matchmaking code must be 3–32 characters using only letters, numbers, hyphens, or underscores',
    };
  }

  return { ok: true, value: { game, code, test: body.test === true } };
}
