import assert from 'node:assert/strict';
import test from 'node:test';

import { RULES, killPointsFor, placementPointsFor } from '../src/rules.js';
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
  assert.equal(RULES.pointsPerKill, 2);
});

test('leaderboard sums placement + kill points and orders per-game breakdown', () => {
  const teams = [
    { id: 't1', name: 'Alpha', player1: 'P1', player2: 'P2' },
    { id: 't2', name: 'Bravo', player1: 'P3', player2: 'P4' },
    { id: 't3', name: 'ZeroGames', player1: 'P5', player2: 'P6' },
  ];
  const results = [
    { game: 2, teamId: 't1', placement: 1, kills: 5 }, // 25 + 10 = 35
    { game: 1, teamId: 't1', placement: 12, kills: 2 }, // 4 + 4 = 8
    { game: 1, teamId: 't2', placement: 2, kills: 8 }, // 20 + 16 = 36
  ];

  const rows = leaderboard(teams, results);
  assert.equal(rows.length, 3);

  assert.deepEqual(rows[0], {
    rank: 1,
    teamId: 't1',
    name: 'Alpha',
    players: ['P1', 'P2'],
    points: 43,
    wins: 1,
    kills: 7,
    games: [
      { game: 1, placement: 12, kills: 2, points: 8 },
      { game: 2, placement: 1, kills: 5, points: 35 },
    ],
  });
  assert.equal(rows[1].teamId, 't2');
  assert.equal(rows[1].points, 36);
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

  // Every team scores exactly 45 points; no game passes the 10-kill cap.
  const results = [
    // wins: 1 win, 10 kills (25 + 20)
    { game: 1, teamId: 'wins', placement: 1, kills: 10 },

    // kills: 0 wins, 17 kills, best #7 (9+20 + 2+14)
    { game: 1, teamId: 'kills', placement: 7, kills: 10 },
    { game: 2, teamId: 'kills', placement: 16, kills: 7 },

    // best: 0 wins, 15 kills, best #4 (13+16 + 2+14)
    { game: 1, teamId: 'best', placement: 4, kills: 8 },
    { game: 2, teamId: 'best', placement: 16, kills: 7 },

    // worse: 0 wins, 15 kills, best #5 (11+16 + 4+14)
    { game: 1, teamId: 'worse', placement: 5, kills: 8 },
    { game: 2, teamId: 'worse', placement: 12, kills: 7 },
  ];

  const rows = leaderboard(teams, results);
  assert.deepEqual(
    rows.map((r) => ({ rank: r.rank, teamId: r.teamId, points: r.points })),
    [
      { rank: 1, teamId: 'wins', points: 45 },
      { rank: 2, teamId: 'kills', points: 45 },
      { rank: 3, teamId: 'best', points: 45 },
      { rank: 4, teamId: 'worse', points: 45 },
    ]
  );
});

test('kill points cap at 10 kills per game while raw kills still count', () => {
  assert.equal(killPointsFor(0), 0);
  assert.equal(killPointsFor(10), 20);
  assert.equal(killPointsFor(17), 20);

  const teams = [{ id: 't1', name: 'Fraggers', player1: 'P1', player2: 'P2' }];
  const results = [
    { game: 1, teamId: 't1', placement: 1, kills: 15 }, // 25 + 20 (capped)
    { game: 2, teamId: 't1', placement: 12, kills: 3 }, // 4 + 6
  ];
  const [row] = leaderboard(teams, results);
  assert.equal(row.points, 55);
  assert.equal(row.kills, 18);
  assert.equal(row.games[0].points, 45);
});
