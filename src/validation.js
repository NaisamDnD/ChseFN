import { LIMITS, RULES } from './event.js';
import { normalizeName } from './names.js';

const DISCORD_USERNAME_RE = new RegExp(
  `^[a-z0-9_.]{${LIMITS.discordMin},${LIMITS.discordMax}}$`
);

function cleanField(value) {
  return typeof value === 'string' ? value.trim() : null;
}

function normalizeDiscordUsername(value) {
  const cleaned = cleanField(value);
  if (cleaned === null) return null;
  const withoutAt = cleaned.startsWith('@') ? cleaned.slice(1) : cleaned;
  return withoutAt.toLowerCase();
}

export function validateEpicName(value, label = 'Epic name') {
  const cleaned = cleanField(value);
  if (
    !cleaned ||
    cleaned.length < LIMITS.epicNameMin ||
    cleaned.length > LIMITS.epicNameMax
  ) {
    return {
      ok: false,
      status: 400,
      error: `${label} must be between ${LIMITS.epicNameMin} and ${LIMITS.epicNameMax} characters`,
    };
  }
  return { ok: true, value: cleaned };
}

export function validateRegistrationInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'Body must be a JSON object' };
  }

  const teamName = cleanField(body.teamName);
  if (
    !teamName ||
    teamName.length < LIMITS.teamNameMin ||
    teamName.length > LIMITS.teamNameMax
  ) {
    return {
      ok: false,
      status: 400,
      error: `Team name must be between ${LIMITS.teamNameMin} and ${LIMITS.teamNameMax} characters`,
    };
  }

  const player1Check = validateEpicName(body.player1, 'Player 1 Epic name');
  if (!player1Check.ok) return player1Check;

  const player2Check = validateEpicName(body.player2, 'Player 2 Epic name');
  if (!player2Check.ok) return player2Check;

  const discord1 = normalizeDiscordUsername(body.discord1);
  if (!discord1 || !DISCORD_USERNAME_RE.test(discord1)) {
    return {
      ok: false,
      status: 400,
      error: `Player 1 Discord username must be ${LIMITS.discordMin}–${LIMITS.discordMax} characters using only letters, numbers, underscores, or periods (no #1234)`,
    };
  }

  const discord2 = normalizeDiscordUsername(body.discord2);
  if (!discord2 || !DISCORD_USERNAME_RE.test(discord2)) {
    return {
      ok: false,
      status: 400,
      error: `Player 2 Discord username must be ${LIMITS.discordMin}–${LIMITS.discordMax} characters using only letters, numbers, underscores, or periods (no #1234)`,
    };
  }

  if (discord1 === discord2) {
    return {
      ok: false,
      status: 400,
      error: 'Player 1 and Player 2 must have different Discord usernames',
    };
  }

  return {
    ok: true,
    value: {
      name: teamName,
      player1: player1Check.value,
      player2: player2Check.value,
      discord1,
      discord2,
    },
  };
}

export function validateTeamSlot(teamName, existingTeams) {
  if (existingTeams.length >= RULES.maxTeams) {
    return {
      ok: false,
      status: 409,
      error: `Tournament is full (${RULES.maxTeams} teams max)`,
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

  return { ok: true };
}

export function validateVerifiedPlayers(
  { player1, player2, member1, member2 },
  existingTeams
) {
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
  const usedDiscordIds = new Set();
  for (const team of existingTeams) {
    usedPlayers.add(normalizeName(team.player1));
    usedPlayers.add(normalizeName(team.player2));
    if (team.discord1Id) usedDiscordIds.add(team.discord1Id);
    if (team.discord2Id) usedDiscordIds.add(team.discord2Id);
  }

  for (const [name, norm] of [
    [player1, norm1],
    [player2, norm2],
  ]) {
    if (usedPlayers.has(norm)) {
      return {
        ok: false,
        status: 400,
        error: `Epic name "${name}" is already registered on another team`,
      };
    }
  }

  if (member1.id === member2.id) {
    return {
      ok: false,
      status: 400,
      error: 'Player 1 and Player 2 must be different Discord accounts',
    };
  }

  for (const member of [member1, member2]) {
    if (usedDiscordIds.has(member.id)) {
      return {
        ok: false,
        status: 400,
        error: `Discord user "${member.username}" is already registered on another team`,
      };
    }
  }

  return { ok: true };
}

export function validateGameResults(rawGame, body, existingTeamIds) {
  const game =
    typeof rawGame === 'string' && /^\d+$/.test(rawGame)
      ? Number(rawGame)
      : rawGame;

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

    if (
      !Number.isInteger(placement) ||
      placement < LIMITS.placementMin ||
      placement > LIMITS.placementMax
    ) {
      return {
        ok: false,
        error: `Row ${i + 1}: placement must be an integer between ${LIMITS.placementMin} and ${LIMITS.placementMax}`,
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

  return { ok: true, game, results };
}
