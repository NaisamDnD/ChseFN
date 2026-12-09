import assert from 'node:assert/strict';
import test from 'node:test';

import { RULES, placementPointsFor } from '../src/rules.js';
import { leaderboard } from '../src/scoring.js';

test('placementPointsFor matches every scoring band', () => {
  const expected = [
    [1, 25],
    [2, 20],
    [3, 16],
    [4, 13],
    [5, 11],
    [6, 10],
    [7, 9],
    [8, 8],
    [9, 7],
    [10, 6],
    [11, 4],
    [15, 4],
    [16, 2],
    [20, 2],
    [21, 0],
    [32, 0],
  ];
  for (const [place, pts] of expected) {
    assert.equal(placementPointsFor(place), pts, `placement #${place}`);
  }
  assert.equal(RULES.pointsPerKill, 1);
});

test('leaderboard sums placement + kill points and orders per-game breakdown', () => {
  const teams = [
    { id: 't1', name: 'Alpha', player1: 'P1', player2: 'P2' },
    { id: 't2', name: 'Bravo', player1: 'P3', player2: 'P4' },
    { id: 't3', name: 'ZeroGames', player1: 'P5', player2: 'P6' },
  ];
  const results = [
    { game: 2, teamId: 't1', placement: 1, kills: 5 }, // 25 + 5 = 30
    { game: 1, teamId: 't1', placement: 12, kills: 2 }, // 4 + 2 = 6
    { game: 1, teamId: 't2', placement: 2, kills: 8 }, // 20 + 8 = 28
  ];

  const rows = leaderboard(teams, results);
  assert.equal(rows.length, 3);

  assert.deepEqual(rows[0], {
    rank: 1,
    teamId: 't1',
    name: 'Alpha',
    players: ['P1', 'P2'],
    points: 36,
    wins: 1,
    kills: 7,
    games: [
      { game: 1, placement: 12, kills: 2, points: 6 },
      { game: 2, placement: 1, kills: 5, points: 30 },
    ],
  });
  assert.equal(rows[1].teamId, 't2');
  assert.equal(rows[1].points, 28);
  assert.equal(rows[2].teamId, 't3');
  assert.equal(rows[2].points, 0);
  assert.deepEqual(rows[2].games, []);
});

test('leaderboard applies tie-breakers: points -> wins -> kills -> best placement', () => {
  const teams = [
    { id: 'wins', name: 'WinTie', player1: 'A', player2: 'B' },
    { id: 'kills', name: 'KillTie', player1: 'A', player2: 'B' },
    { id: 'best', name: 'BestPlaceTie', player1: 'A', player2: 'B' },
    { id: 'worse', name: 'WorsePlaceTie', player1: 'A', player2: 'B' },
  ];

  // Every team scores exactly 30 points across games.
  const results = [
    // wins: 1 win (25) + 5 kills = 30 pts, 1 win, 5 kills, best #1
    { game: 1, teamId: 'wins', placement: 1, kills: 5 },

    // kills: 0 wins, 14 kills, best #3 (16 + 14 = 30)
    { game: 1, teamId: 'kills', placement: 3, kills: 14 },

    // best: 0 wins, 10 kills, best #2 (20 + 10 = 30)
    { game: 1, teamId: 'best', placement: 2, kills: 10 },

    // worse: 0 wins, 10 kills, best #6 across two games (10+6 + 10+4 = 30)
    { game: 1, teamId: 'worse', placement: 6, kills: 6 },
    { game: 2, teamId: 'worse', placement: 6, kills: 4 },
  ];

  const rows = leaderboard(teams, results);
  assert.deepEqual(
    rows.map((r) => ({ rank: r.rank, teamId: r.teamId, points: r.points })),
    [
      { rank: 1, teamId: 'wins', points: 30 },
      { rank: 2, teamId: 'kills', points: 30 },
      { rank: 3, teamId: 'best', points: 30 },
      { rank: 4, teamId: 'worse', points: 30 },
    ]
  );
});
