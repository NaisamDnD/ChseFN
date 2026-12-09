import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { matchTeams, parseFnpr } from '../src/fnpr.js';

const FIXTURE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'fnpr-full.html'
);

test('parseFnpr extracts metadata, placements, team kills, entities, Arabic, bots, and mine', () => {
  const html = fs.readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = parseFnpr(html);

  assert.equal(parsed.mode, 'Duos');
  assert.equal(parsed.sessionId, 'deadbeef00112233445566778899aabb');
  assert.equal(parsed.teams.length, 5);

  assert.deepEqual(parsed.teams[0], {
    placement: 1,
    kills: 9,
    mine: false,
    players: [
      { name: 'DesertF\u0430lc\u043En\u01C3', kills: 5, bot: false },
      { name: 'Sand & Storm', kills: 4, bot: false },
    ],
  });

  assert.deepEqual(parsed.teams[1], {
    placement: 2,
    kills: 7,
    mine: true,
    players: [
      { name: 'صقر الصحراء', kills: 4, bot: false },
      { name: 'OasisRunner', kills: 3, bot: false },
    ],
  });

  assert.deepEqual(parsed.teams[3], {
    placement: 4,
    kills: 0,
    mine: false,
    players: [
      { name: 'RoboBot01', kills: 0, bot: true },
      { name: 'RoboBot02', kills: 0, bot: true },
    ],
  });
});

test('parseFnpr maps "-" placement to null for incomplete recordings', () => {
  const html = `
    <p>Mode: <b>-</b></p>
    <p>SessionID: <code>-</code></p>
    <table>
      <thead><tr><th>Place</th><th>Elims</th><th>Player 1</th><th>Player 2</th></tr></thead>
      <tbody>
        <tr><td>-</td><td>10</td><td>(6) AlphaOne</td><td>(4) AlphaTwo</td></tr>
      </tbody>
    </table>
  `;
  const parsed = parseFnpr(html);
  assert.equal(parsed.mode, null);
  assert.equal(parsed.sessionId, null);
  assert.equal(parsed.teams.length, 1);
  assert.equal(parsed.teams[0].placement, null);
  assert.equal(parsed.teams[0].kills, 10);
});

test('parseFnpr throws a clear Error when expected table is missing', () => {
  assert.throws(
    () => parseFnpr('<html><body><p>Not an FNPR export</p></body></html>'),
    /standings table/i
  );
  assert.throws(
    () =>
      parseFnpr(
        '<table><thead><tr><th>Time</th><th>By</th></tr></thead><tbody></tbody></table>'
      ),
    /Place and Elims/i
  );
});

test('matchTeams matches look-alikes, drops bots, flags unmatched/ambiguous, and lists missing teams', () => {
  const html = fs.readFileSync(FIXTURE_PATH, 'utf8');
  const parsed = parseFnpr(html);

  const registered = [
    { id: 1, name: 'Falcons', player1: 'DesertFalcon!', player2: 'Sand & Storm' },
    { id: 2, name: 'Oasis', player1: 'صقر الصحراء', player2: 'OasisRunner' },
    { id: 3, name: 'NoShow', player1: 'AbsentOne', player2: 'AbsentTwo' },
  ];

  const { rows, missingTeams } = matchTeams(parsed, registered);

  // 2 bot-only rows dropped from 5 total -> 3 human rows left.
  assert.equal(rows.length, 3);

  assert.equal(rows[0].teamId, 1);
  assert.equal(rows[0].placement, 1);
  assert.equal(rows[0].kills, 9);
  assert.equal(rows[0].reason, null);

  assert.equal(rows[1].teamId, 2);
  assert.equal(rows[1].mine, true);
  assert.equal(rows[1].reason, null);

  assert.equal(rows[2].teamId, null);
  assert.match(rows[2].reason, /no registered player/i);

  assert.deepEqual(missingTeams, [
    { id: 3, name: 'NoShow', player1: 'AbsentOne', player2: 'AbsentTwo' },
  ]);
});

test('matchTeams flags ambiguous rows when players belong to different registered teams', () => {
  const parsed = {
    sessionId: null,
    mode: 'Duos',
    teams: [
      {
        placement: 1,
        kills: 5,
        mine: false,
        players: [
          { name: 'PlayerA', kills: 3, bot: false },
          { name: 'PlayerC', kills: 2, bot: false },
        ],
      },
    ],
  };
  const registered = [
    { id: 1, name: 'TeamOne', player1: 'PlayerA', player2: 'PlayerB' },
    { id: 2, name: 'TeamTwo', player1: 'PlayerC', player2: 'PlayerD' },
  ];

  const { rows, missingTeams } = matchTeams(parsed, registered);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].teamId, null);
  assert.match(rows[0].reason, /multiple registered teams/i);
  assert.equal(missingTeams.length, 2);
});
