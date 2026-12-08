// shortcut: endpoints/shape unverified against Yunite docs, confirm at yunite.xyz/developers before the event
import { config } from './config.js';

const API_BASE = 'https://yunite.xyz/api/v3';

async function yuniteGet(path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Y-Api-Token': config.yunite.token,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`Yunite API ${res.status} on ${path}`);
  }
  return res.json();
}

function tournamentBasePath() {
  const guildId = encodeURIComponent(config.yunite.guildId);
  const tournamentId = encodeURIComponent(config.yunite.tournamentId);
  return `/guild/${guildId}/tournaments/${tournamentId}`;
}

export async function fetchTeams() {
  const data = await yuniteGet(`${tournamentBasePath()}/teams`);
  const list = Array.isArray(data) ? data : (data.teams ?? []);
  return list.map((t) => ({
    id: String(t.id),
    name: String(t.name ?? t.teamName ?? t.id),
    players: (t.players ?? []).map((p) =>
      typeof p === 'string' ? p : String(p.epicName ?? p.name ?? '')
    ),
  }));
}

export async function fetchResults() {
  const data = await yuniteGet(`${tournamentBasePath()}/results`);
  const list = Array.isArray(data) ? data : (data.results ?? []);
  return list.map((r) => ({
    game: Number(r.game ?? r.match ?? r.session),
    teamId: String(r.teamId ?? r.team_id),
    placement: Number(r.placement ?? r.place),
    kills: Number(r.kills ?? r.eliminations ?? 0),
  }));
}
