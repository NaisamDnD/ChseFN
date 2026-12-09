import assert from 'node:assert/strict';
import test from 'node:test';

import { RULES } from '../src/rules.js';
import { validateGameResults, validateRegistration } from '../src/validation.js';

test('validateRegistration accepts valid duo and trims fields', () => {
  const res = validateRegistration(
    {
      teamName: '  Desert Duo  ',
      player1: '  FalconOne ',
      player2: ' OasisTwo ',
      discord: ' falcon#0001 ',
    },
    []
  );
  assert.equal(res.ok, true);
  assert.deepEqual(res.value, {
    name: 'Desert Duo',
    player1: 'FalconOne',
    player2: 'OasisTwo',
    discord: 'falcon#0001',
  });
});

test('validateRegistration enforces field lengths, normalized duplicates, and team cap', () => {
  const existing = [
    { id: 1, name: 'Falcons', player1: 'DesertFalcon!', player2: 'SandStorm' },
  ];

  // Field lengths
  assert.equal(
    validateRegistration(
      { teamName: 'A', player1: 'Player1', player2: 'Player2', discord: 'disc' },
      existing
    ).status,
    400
  );
  assert.equal(
    validateRegistration(
      { teamName: 'Valid', player1: 'ab', player2: 'Player2', discord: 'disc' },
      existing
    ).status,
    400
  );
  assert.equal(
    validateRegistration(
      {
        teamName: 'Valid',
        player1: 'Player1',
        player2: 'WayTooLongEpicName123',
        discord: 'disc',
      },
      existing
    ).status,
    400
  );
  assert.equal(
    validateRegistration(
      { teamName: 'Valid', player1: 'Player1', player2: 'Player2', discord: 'x' },
      existing
    ).status,
    400
  );

  // player1 === player2 after normalizeName (Cyrillic look-alike)
  const samePlayer = validateRegistration(
    {
      teamName: 'Valid',
      player1: 'PlayerOne',
      player2: 'Pl\u0430yer\u041Ene',
      discord: 'disc',
    },
    existing
  );
  assert.equal(samePlayer.ok, false);
  assert.equal(samePlayer.status, 400);

  // Duplicate team name (case-insensitive)
  const dupTeam = validateRegistration(
    { teamName: 'falcons', player1: 'NewP1', player2: 'NewP2', discord: 'disc' },
    existing
  );
  assert.equal(dupTeam.ok, false);
  assert.equal(dupTeam.status, 400);

  // Duplicate Epic name on another team (normalized Cyrillic + ǃ)
  const dupPlayer = validateRegistration(
    {
      teamName: 'OtherTeam',
      player1: 'DesertF\u0430lc\u043En\u01C3',
      player2: 'NewP2',
      discord: 'disc',
    },
    existing
  );
  assert.equal(dupPlayer.ok, false);
  assert.equal(dupPlayer.status, 400);

  // 409 when RULES.maxTeams reached
  const full = Array.from({ length: RULES.maxTeams }, (_, i) => ({
    id: i + 1,
    name: `Team ${i + 1}`,
    player1: `P1_${i + 1}`,
    player2: `P2_${i + 1}`,
  }));
  const capped = validateRegistration(
    { teamName: 'Waitlist', player1: 'LateP1', player2: 'LateP2', discord: 'late' },
    full
  );
  assert.equal(capped.ok, false);
  assert.equal(capped.status, 409);
});

test('validateGameResults checks game range, team uniqueness, placement uniqueness, and kills', () => {
  const ids = new Set([1, 2]);

  assert.equal(
    validateGameResults(
      1,
      {
        results: [
          { teamId: 1, placement: 1, kills: 7 },
          { teamId: 2, placement: 2, kills: 3 },
        ],
      },
      ids
    ).ok,
    true
  );

  assert.equal(validateGameResults(RULES.games + 1, { results: [] }, ids).ok, false);
  assert.equal(
    validateGameResults(1, { results: [{ teamId: 99, placement: 1, kills: 0 }] }, ids).ok,
    false
  );
  assert.equal(
    validateGameResults(
      1,
      {
        results: [
          { teamId: 1, placement: 1, kills: 2 },
          { teamId: 1, placement: 2, kills: 3 },
        ],
      },
      ids
    ).ok,
    false
  );
  assert.equal(
    validateGameResults(
      1,
      {
        results: [
          { teamId: 1, placement: 1, kills: 2 },
          { teamId: 2, placement: 1, kills: 3 },
        ],
      },
      ids
    ).ok,
    false
  );
  assert.equal(
    validateGameResults(1, { results: [{ teamId: 1, placement: 1, kills: -1 }] }, ids).ok,
    false
  );
});
