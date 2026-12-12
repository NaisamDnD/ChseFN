export const RULES = Object.freeze({
  mode: 'Duos — Reload (Middle East)',
  maxTeams: 20,
  // Duos that can wait for a slot once maxTeams is reached.
  maxReserves: 5,
  games: 6,
  pointsPerKill: 2,
  // Kills past this in one game still count for stats and tie-breakers, but score no points.
  maxScoredKillsPerGame: 10,
  // Inclusive placement bands; placements past the last band score 0.
  placementPoints: Object.freeze([
    Object.freeze({ from: 1, to: 1, points: 25 }),
    Object.freeze({ from: 2, to: 2, points: 20 }),
    Object.freeze({ from: 3, to: 3, points: 16 }),
    Object.freeze({ from: 4, to: 4, points: 13 }),
    Object.freeze({ from: 5, to: 5, points: 11 }),
    Object.freeze({ from: 6, to: 6, points: 10 }),
    Object.freeze({ from: 7, to: 7, points: 9 }),
    Object.freeze({ from: 8, to: 8, points: 8 }),
    Object.freeze({ from: 9, to: 9, points: 7 }),
    Object.freeze({ from: 10, to: 10, points: 6 }),
    Object.freeze({ from: 11, to: 15, points: 4 }),
    Object.freeze({ from: 16, to: 20, points: 2 }),
  ]),
  // Ordered tie-breakers consumed by scoring.js.
  tieBreakers: Object.freeze([
    Object.freeze({ key: 'points', direction: 'desc' }),
    Object.freeze({ key: 'wins', direction: 'desc' }),
    Object.freeze({ key: 'kills', direction: 'desc' }),
    Object.freeze({ key: 'bestPlacement', direction: 'asc' }),
  ]),
});

export function killPointsFor(kills) {
  return Math.min(kills, RULES.maxScoredKillsPerGame) * RULES.pointsPerKill;
}

export function placementPointsFor(placement) {
  const band = RULES.placementPoints.find(
    (b) => placement >= b.from && placement <= b.to
  );
  return band ? band.points : 0;
}
