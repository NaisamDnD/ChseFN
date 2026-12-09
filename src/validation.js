import { normalizeName } from './names.js';
import { RULES } from './rules.js';

function cleanField(value) {
  return typeof value === 'string' ? value.trim() : null;
}

export function validateRegistration(body, existingTeams) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'Body must be a JSON object' };
  }

  const teamName = cleanField(body.teamName);
  const player1 = cleanField(body.player1);
  const player2 = cleanField(body.player2);
  const discord = cleanField(body.discord);

  if (!teamName || teamName.length < 2 || teamName.length > 32) {
    return {
      ok: false,
      status: 400,
      error: 'Team name must be between 2 and 32 characters',
    };
  }
  if (!player1 || player1.length < 3 || player1.length > 16) {
    return {
      ok: false,
      status: 400,
      error: 'Player 1 Epic name must be between 3 and 16 characters',
    };
  }
  if (!player2 || player2.length < 3 || player2.length > 16) {
    return {
      ok: false,
      status: 400,
      error: 'Player 2 Epic name must be between 3 and 16 characters',
    };
  }
  if (!discord || discord.length < 2 || discord.length > 37) {
    return {
      ok: false,
      status: 400,
      error: 'Discord username must be between 2 and 37 characters',
    };
  }

  const norm1 = normalizeName(player1);
  const norm2 = normalizeName(player2);
  if (norm1 === norm2) {
    return {
      ok: false,
      status: 400,
      error: 'Player 1 and Player 2 must be different Epic names',
    };
  }

  if (existingTeams.length >= RULES.maxTeams) {
    return {
      ok: false,
      status: 409,
      error: `Tournament is full (${RULES.maxTeams} teams max)`,
    };
  }

  const lowerTeamName = teamName.toLowerCase();
  const usedPlayers = new Set();
  for (const team of existingTeams) {
    if (team.name.toLowerCase() === lowerTeamName) {
      return {
        ok: false,
        status: 400,
        error: `Team name "${teamName}" is already registered`,
      };
    }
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

  return {
    ok: true,
    value: { name: teamName, player1, player2, discord },
  };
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

  return { ok: true, results };
}
