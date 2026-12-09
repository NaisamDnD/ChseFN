import { normalizeName } from './names.js';

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeHtmlEntities(str) {
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function cleanText(raw) {
  return decodeHtmlEntities(raw.replace(/<[^>]*>/g, '')).trim();
}

function hasClass(attrs, className) {
  const re = new RegExp(
    `\\bclass\\s*=\\s*(?:"[^"]*\\b${className}\\b[^"]*"|'[^']*\\b${className}\\b[^']*'|${className}\\b)`,
    'i'
  );
  return re.test(attrs);
}

function parseOptionalMeta(raw) {
  if (!raw) return null;
  const text = cleanText(raw);
  return !text || text === '-' ? null : text;
}

export function parseFnpr(html) {
  if (typeof html !== 'string' || !html.trim()) {
    throw new Error('FNPR HTML input must be a non-empty string');
  }

  const modeMatch = html.match(/Mode:\s*<b\b[^>]*>([\s\S]*?)<\/b>/i);
  const sessionMatch = html.match(/SessionID:\s*<code\b[^>]*>([\s\S]*?)<\/code>/i);

  const tableMatch = html.match(/<table\b[^>]*>([\s\S]*?)<\/table>/i);
  if (!tableMatch) {
    throw new Error('Expected FNPR standings table not found in HTML');
  }

  const tableInner = tableMatch[1];
  const headers = [...tableInner.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(
    (m) => cleanText(m[1]).toLowerCase()
  );
  if (headers[0] !== 'place' || headers[1] !== 'elims') {
    throw new Error(
      'First table does not match FNPR standings format (expected Place and Elims columns)'
    );
  }

  const tbodyMatch = tableInner.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i);
  const rowsSource = tbodyMatch
    ? tbodyMatch[1]
    : tableInner.replace(/<thead\b[^>]*>[\s\S]*?<\/thead>/i, '');

  const teams = [];
  for (const rowMatch of rowsSource.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)) {
    const [, trAttrs, trInner] = rowMatch;
    const cells = [...trInner.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
    if (cells.length < 2) continue;

    const placeText = cleanText(cells[0][2]);
    let placement;
    if (!placeText || placeText === '-') {
      placement = null;
    } else if (/^\d+$/.test(placeText)) {
      placement = Number(placeText);
    } else {
      throw new Error(`Invalid placement value in FNPR table: "${placeText}"`);
    }

    const killsText = cleanText(cells[1][2]);
    let kills;
    if (!killsText || killsText === '-') {
      kills = 0;
    } else if (/^\d+$/.test(killsText)) {
      kills = Number(killsText);
    } else {
      throw new Error(`Invalid eliminations value in FNPR table: "${killsText}"`);
    }

    const players = [];
    for (let i = 2; i < cells.length; i += 1) {
      const [, tdAttrs, tdInner] = cells[i];
      const text = cleanText(tdInner);
      if (!text) continue;

      const bot = hasClass(tdAttrs, 'bot');
      const playerMatch = text.match(/^\((\d+)\)\s*(.+)$/);
      if (bot) {
        players.push({
          name: playerMatch ? playerMatch[2].trim() : text,
          kills: playerMatch ? Number(playerMatch[1]) : 0,
          bot: true,
        });
      } else if (playerMatch) {
        players.push({
          name: playerMatch[2].trim(),
          kills: Number(playerMatch[1]),
          bot: false,
        });
      } else {
        players.push({ name: text, kills: 0, bot: false });
      }
    }

    teams.push({
      placement,
      kills,
      mine: hasClass(trAttrs, 'mine'),
      players,
    });
  }

  return {
    sessionId: parseOptionalMeta(sessionMatch?.[1]),
    mode: parseOptionalMeta(modeMatch?.[1]),
    teams,
  };
}

export function matchTeams(parsed, registeredTeams) {
  const playerToTeam = new Map();
  const teamById = new Map();

  for (const team of registeredTeams) {
    teamById.set(team.id, team);
    for (const rawName of [team.player1, team.player2]) {
      const norm = normalizeName(rawName);
      if (norm) playerToTeam.set(norm, team);
    }
  }

  const rows = [];
  const rowsByTeamId = new Map();

  for (const teamRow of parsed.teams) {
    const humans = teamRow.players.filter((p) => !p.bot);
    if (humans.length === 0) continue;

    const matchedTeams = new Map();
    for (const player of humans) {
      const found = playerToTeam.get(normalizeName(player.name));
      if (found) matchedTeams.set(found.id, found);
    }

    let teamId = null;
    let reason = null;

    if (matchedTeams.size === 0) {
      reason = 'No registered player matched';
    } else if (matchedTeams.size > 1) {
      const names = [...matchedTeams.values()].map((t) => t.name).join(', ');
      reason = `Players match multiple registered teams: ${names}`;
    } else {
      teamId = [...matchedTeams.keys()][0];
    }

    const row = {
      teamId,
      placement: teamRow.placement,
      kills: teamRow.kills,
      mine: teamRow.mine,
      players: teamRow.players,
      reason,
    };
    rows.push(row);

    if (teamId !== null) {
      const list = rowsByTeamId.get(teamId) ?? [];
      list.push(row);
      rowsByTeamId.set(teamId, list);
    }
  }

  // Flag teams matched by multiple replay rows as ambiguous so the admin resolves them explicitly.
  for (const [teamId, matchedRows] of rowsByTeamId) {
    if (matchedRows.length > 1) {
      const teamName = teamById.get(teamId)?.name ?? String(teamId);
      for (const row of matchedRows) {
        row.teamId = null;
        row.reason = `Multiple replay rows matched team "${teamName}"`;
      }
    }
  }

  const matchedIds = new Set(
    rows.map((r) => r.teamId).filter((id) => id !== null)
  );
  const missingTeams = registeredTeams
    .filter((t) => !matchedIds.has(t.id))
    .map((t) => ({
      id: t.id,
      name: t.name,
      player1: t.player1,
      player2: t.player2,
    }));

  return { rows, missingTeams };
}
