import assert from 'node:assert/strict';
import test from 'node:test';

import { RULES } from '../src/rules.js';
import {
  normalizeDiscordUsername,
  validateDiscordMembers,
  validateEpicName,
  validateEpicPlayers,
  validateGameResults,
  validateLobbyPost,
  validateRegistration,
} from '../src/validation.js';

test('validateRegistration accepts valid duo, trims fields, and normalizes Discord usernames', () => {
  const res = validateRegistration(
    {
      teamName: '  Desert Duo  ',
      player1: '  FalconOne ',
      player2: ' OasisTwo ',
      discord1: '  @Falcon.One ',
      discord2: '  Oasis_2 ',
    },
    []
  );
  assert.equal(res.ok, true);
  assert.deepEqual(res.value, {
    name: 'Desert Duo',
    player1: 'FalconOne',
    player2: 'OasisTwo',
    discord1: 'falcon.one',
    discord2: 'oasis_2',
    reserve: false,
  });
});

test('validateRegistration enforces Discord username format and distinct handles', () => {
  assert.equal(normalizeDiscordUsername('  @My_User.1 '), 'my_user.1');

  const badInputs = [
    // discriminator rejected
    { discord1: 'falcon#0001', discord2: 'oasis_two' },
    // double @ rejected (only one leading @ stripped)
    { discord1: '@@falcon', discord2: 'oasis_two' },
    // too short
    { discord1: 'x', discord2: 'oasis_two' },
    // too long (33 chars)
    { discord1: 'a'.repeat(33), discord2: 'oasis_two' },
    // invalid characters
    { discord1: 'bad-user', discord2: 'oasis_two' },
    { discord1: 'good_user', discord2: 'bad user' },
    // missing discord1
    { discord2: 'good_user' },
    // same username after normalization
    { discord1: '@SameUser', discord2: 'sameuser' },
  ];

  for (const extra of badInputs) {
    const res = validateRegistration(
      {
        teamName: 'ValidTeam',
        player1: 'PlayerOne',
        player2: 'PlayerTwo',
        ...extra,
      },
      []
    );
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
  }
});

test('validateRegistration enforces field lengths, normalized duplicates, and team cap', () => {
  const existing = [
    {
      id: 1,
      name: 'Falcons',
      player1: 'DesertFalcon!',
      player2: 'SandStorm',
      discord1: 'falcon_one',
      discord1Id: '101',
      discord2: 'falcon_two',
      discord2Id: '102',
    },
  ];

  // Field lengths
  assert.equal(
    validateRegistration(
      {
        teamName: 'A',
        player1: 'Player1',
        player2: 'Player2',
        discord1: 'disc_one',
        discord2: 'disc_two',
      },
      existing
    ).status,
    400
  );
  assert.equal(
    validateRegistration(
      {
        teamName: 'Valid',
        player1: 'ab',
        player2: 'Player2',
        discord1: 'disc_one',
        discord2: 'disc_two',
      },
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
        discord1: 'disc_one',
        discord2: 'disc_two',
      },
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
      discord1: 'disc_one',
      discord2: 'disc_two',
    },
    existing
  );
  assert.equal(samePlayer.ok, false);
  assert.equal(samePlayer.status, 400);

  // Duplicate team name (case-insensitive)
  const dupTeam = validateRegistration(
    {
      teamName: 'falcons',
      player1: 'NewP1',
      player2: 'NewP2',
      discord1: 'disc_one',
      discord2: 'disc_two',
    },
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
      discord1: 'disc_one',
      discord2: 'disc_two',
    },
    existing
  );
  assert.equal(dupPlayer.ok, false);
  assert.equal(dupPlayer.status, 400);

  // Past RULES.maxTeams a duo joins the waitlist, and 409 once that fills too.
  const late = {
    teamName: 'Waitlist',
    player1: 'LateP1',
    player2: 'LateP2',
    discord1: 'late_one',
    discord2: 'late_two',
  };
  const fakeTeam = (i, reserve) => ({
    id: i + 1,
    name: `Team ${i + 1}`,
    player1: `P1_${i + 1}`,
    player2: `P2_${i + 1}`,
    discord1: `d1_${i + 1}`,
    discord1Id: `1000${i + 1}`,
    discord2: `d2_${i + 1}`,
    discord2Id: `2000${i + 1}`,
    reserve,
  });
  const full = Array.from({ length: RULES.maxTeams }, (_, i) => fakeTeam(i, false));
  assert.equal(validateRegistration(late, full.slice(1)).value.reserve, false);
  assert.equal(validateRegistration(late, full).value.reserve, true);
  const waitlistFull = [
    ...full,
    ...Array.from({ length: RULES.maxReserves }, (_, i) => fakeTeam(RULES.maxTeams + i, true)),
  ];
  const capped = validateRegistration(late, waitlistFull);
  assert.equal(capped.ok, false);
  assert.equal(capped.status, 409);
  assert.equal(validateRegistration(late, waitlistFull.slice(0, -1)).value.reserve, true);
});

test('validateDiscordMembers rejects duplicate Discord user IDs across existing teams', () => {
  const existing = [
    {
      id: 1,
      name: 'Falcons',
      discord1: 'falcon_one',
      discord1Id: '101',
      discord2: 'falcon_two',
      discord2Id: '102',
    },
  ];

  assert.equal(
    validateDiscordMembers(
      { id: '201', username: 'fresh_one' },
      { id: '202', username: 'fresh_two' },
      existing
    ).ok,
    true
  );

  // Same ID for both players
  assert.equal(
    validateDiscordMembers(
      { id: '201', username: 'a' },
      { id: '201', username: 'b' },
      existing
    ).status,
    400
  );

  // Player 1 already registered as Player 2 on another team
  assert.equal(
    validateDiscordMembers(
      { id: '102', username: 'falcon_two' },
      { id: '202', username: 'fresh_two' },
      existing
    ).status,
    400
  );

  // Player 2 already registered as Player 1 on another team
  assert.equal(
    validateDiscordMembers(
      { id: '201', username: 'fresh_one' },
      { id: '101', username: 'falcon_one' },
      existing
    ).status,
    400
  );
});

test('validateEpicName and validateEpicPlayers enforce length and canonical duplicates', () => {
  assert.deepEqual(validateEpicName('  Tfue  '), { ok: true, value: 'Tfue' });
  assert.equal(validateEpicName('').status, 400);
  assert.equal(validateEpicName('ab').status, 400);
  assert.equal(validateEpicName('a'.repeat(17)).status, 400);
  assert.equal(validateEpicName(null).status, 400);

  const existing = [{ id: 1, name: 'Falcons', player1: 'DesertFalcon!', player2: 'SandStorm' }];
  assert.equal(validateEpicPlayers('FreshOne', 'FreshTwo', existing).ok, true);
  assert.equal(validateEpicPlayers('Same', 's\u0430me', existing).status, 400);
  assert.equal(validateEpicPlayers('desertfalcon!', 'FreshTwo', existing).status, 400);
  assert.equal(validateEpicPlayers('FreshOne', 'sandstorm', existing).status, 400);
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

  // Non-final game ignores winnerSkins and mvp
  assert.equal(
    validateGameResults(
      RULES.games - 1,
      {
        results: [{ teamId: 1, placement: 1, kills: 2 }],
        winnerSkins: 'ignored',
        mvp: 'ignored',
      },
      ids
    ).ok,
    true
  );

  // Final game requires two trimmed winnerSkins <= 64 chars and valid mvp
  const validFinal = validateGameResults(
    RULES.games,
    {
      results: [{ teamId: 1, placement: 1, kills: 2 }],
      winnerSkins: ['  Peely  ', '  Jonesy The First '],
      mvp: { teamId: 2, player: 2, skin: '  Fishstick  ' },
    },
    ids
  );
  assert.equal(validFinal.ok, true);
  assert.deepEqual(validFinal.winnerSkins, ['Peely', 'Jonesy The First']);
  assert.deepEqual(validFinal.mvp, { teamId: 2, player: 2, skin: 'Fishstick' });

  const validFinalP1 = validateGameResults(
    RULES.games,
    {
      results: [{ teamId: 1, placement: 1, kills: 2 }],
      winnerSkins: ['Peely', 'Aura'],
      mvp: { teamId: 1, player: 1, skin: 'Drift' },
    },
    ids
  );
  assert.equal(validFinalP1.ok, true);
  assert.deepEqual(validFinalP1.mvp, { teamId: 1, player: 1, skin: 'Drift' });

  for (const badSkins of [
    undefined,
    null,
    'Peely',
    [],
    ['Peely'],
    ['Peely', 'Aura', 'Drift'],
    ['', 'Peely'],
    ['   ', 'Peely'],
    ['Peely', 'a'.repeat(65)],
    ['Peely', 123],
  ]) {
    const res = validateGameResults(
      RULES.games,
      {
        results: [{ teamId: 1, placement: 1, kills: 2 }],
        winnerSkins: badSkins,
        mvp: { teamId: 1, player: 1, skin: 'Fishstick' },
      },
      ids
    );
    assert.equal(res.ok, false);
  }

  for (const badMvp of [
    undefined,
    null,
    [],
    'Fishstick',
    {},
    { teamId: 99, player: 1, skin: 'Fishstick' },
    { teamId: '1', player: 1, skin: 'Fishstick' },
    { teamId: 1, player: 0, skin: 'Fishstick' },
    { teamId: 1, player: 3, skin: 'Fishstick' },
    { teamId: 1, player: '1', skin: 'Fishstick' },
    { teamId: 1, player: 1, skin: '' },
    { teamId: 1, player: 1, skin: '   ' },
    { teamId: 1, player: 1, skin: 'a'.repeat(65) },
    { teamId: 1, player: 1, skin: 42 },
  ]) {
    const res = validateGameResults(
      RULES.games,
      {
        results: [{ teamId: 1, placement: 1, kills: 2 }],
        winnerSkins: ['Peely', 'Aura'],
        mvp: badMvp,
      },
      ids
    );
    assert.equal(res.ok, false);
  }
});

test('validateLobbyPost trims valid matchmaking codes and rejects invalid games or codes', () => {
  assert.deepEqual(validateLobbyPost({ game: 1, code: '  Kaani_Cup-01  ' }), {
    ok: true,
    value: { game: 1, code: 'Kaani_Cup-01', test: false },
  });
  assert.deepEqual(validateLobbyPost({ game: RULES.games, code: 'abc', test: true }), {
    ok: true,
    value: { game: RULES.games, code: 'abc', test: true },
  });

  const badInputs = [
    null,
    [],
    { game: 0, code: 'VALID' },
    { game: RULES.games + 1, code: 'VALID' },
    { game: 1.5, code: 'VALID' },
    { game: '1', code: 'VALID' },
    { game: 1, code: '' },
    { game: 1, code: 'ab' },
    { game: 1, code: 'a'.repeat(33) },
    { game: 1, code: 'bad code' },
    { game: 1, code: 'bad!code' },
    { game: 1, code: 'bad\n@everyone' },
    { game: 1, code: 12345 },
  ];

  for (const input of badInputs) {
    const res = validateLobbyPost(input);
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
  }
});
