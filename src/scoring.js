import { RULES, placementPointsFor } from './rules.js';

export function leaderboard(teams, results) {
  const byTeam = new Map(
    teams.map((team) => [
      team.id,
      {
        teamId: team.id,
        name: team.name,
        players: team.players
          ? [...team.players]
          : [team.player1, team.player2].filter(Boolean),
        points: 0,
        wins: 0,
        kills: 0,
        bestPlacement: Infinity,
        games: [],
      },
    ])
  );

  for (const r of results) {
    const entry = byTeam.get(r.teamId);
    if (!entry) continue;

    const points =
      placementPointsFor(r.placement) + r.kills * RULES.pointsPerKill;
    entry.points += points;
    if (r.placement === 1) entry.wins += 1;
    entry.kills += r.kills;
    if (r.placement < entry.bestPlacement) entry.bestPlacement = r.placement;
    entry.games.push({
      game: r.game,
      placement: r.placement,
      kills: r.kills,
      points,
    });
  }

  const rows = [...byTeam.values()];
  for (const row of rows) {
    row.games.sort((a, b) => a.game - b.game);
  }

  rows.sort((a, b) => {
    for (const { key, direction } of RULES.tieBreakers) {
      const diff = direction === 'desc' ? b[key] - a[key] : a[key] - b[key];
      if (diff !== 0) return diff;
    }
    return (
      a.name.localeCompare(b.name) ||
      String(a.teamId).localeCompare(String(b.teamId))
    );
  });

  return rows.map((row, index) => ({
    rank: index + 1,
    teamId: row.teamId,
    name: row.name,
    players: row.players,
    points: row.points,
    wins: row.wins,
    kills: row.kills,
    games: row.games,
  }));
}
