import assert from 'node:assert/strict';
import test from 'node:test';

import { createDb } from '../src/db.js';
import { createFakeD1 } from './helpers/d1.js';

test('addTeam, getTeam, listTeams, and deleteTeam cascade results', async () => {
  const d1 = createFakeD1();
  const db = createDb(d1);
  try {
    const t1 = await db.addTeam({
      name: 'Alpha',
      player1: 'EpicA',
      player2: 'EpicB',
      discord1: 'alpha_one',
      discord1Id: '1001',
      discord2: 'alpha_two',
      discord2Id: '1002',
    });
    const t2 = await db.addTeam({
      name: 'Bravo',
      player1: 'EpicC',
      player2: 'EpicD',
      discord1: 'bravo_one',
      discord1Id: '2001',
      discord2: 'bravo_two',
      discord2Id: '2002',
    });

    assert.equal(typeof t1.id, 'number');
    assert.deepEqual(await db.getTeam(t1.id), t1);
    assert.equal(await db.getTeam(999999), null);

    const teams = await db.listTeams();
    assert.equal(teams.length, 2);
    assert.equal(teams[0].discord1, 'alpha_one');
    assert.equal(teams[0].discord1Id, '1001');
    assert.equal(teams[0].discord2, 'alpha_two');
    assert.equal(teams[0].discord2Id, '1002');
    assert.equal('discord' in teams[0], false);

    // UNIQUE constraint on discord1_id / discord2_id
    await assert.rejects(() =>
      db.addTeam({
        name: 'Charlie',
        player1: 'EpicE',
        player2: 'EpicF',
        discord1: 'alpha_one',
        discord1Id: '1001',
        discord2: 'charlie_two',
        discord2Id: '3002',
      })
    );

    await db.replaceGameResults(1, [
      { teamId: t1.id, placement: 1, kills: 8 },
      { teamId: t2.id, placement: 2, kills: 5 },
    ]);
    assert.equal((await db.listResults()).length, 2);

    assert.equal(await db.deleteTeam(t1.id), true);
    assert.equal(await db.deleteTeam(t1.id), false);
    assert.deepEqual(
      (await db.listTeams()).map((t) => t.id),
      [t2.id]
    );
    // Foreign key ON DELETE CASCADE must remove t1's game results.
    assert.deepEqual(await db.listResults(), [
      { game: 1, teamId: t2.id, placement: 2, kills: 5 },
    ]);
  } finally {
    d1.close();
  }
});

test('replaceGameResults replaces a single game atomically', async () => {
  const d1 = createFakeD1();
  const db = createDb(d1);
  try {
    const t1 = await db.addTeam({
      name: 'Alpha',
      player1: 'EpicA',
      player2: 'EpicB',
      discord1: 'alpha_one',
      discord1Id: '1001',
      discord2: 'alpha_two',
      discord2Id: '1002',
    });
    const t2 = await db.addTeam({
      name: 'Bravo',
      player1: 'EpicC',
      player2: 'EpicD',
      discord1: 'bravo_one',
      discord1Id: '2001',
      discord2: 'bravo_two',
      discord2Id: '2002',
    });

    await db.replaceGameResults(1, [
      { teamId: t1.id, placement: 1, kills: 6 },
      { teamId: t2.id, placement: 2, kills: 4 },
    ]);
    await db.replaceGameResults(2, [{ teamId: t2.id, placement: 1, kills: 9 }]);

    // Replacing Game 1 keeps Game 2 untouched.
    await db.replaceGameResults(1, [{ teamId: t2.id, placement: 1, kills: 10 }]);
    assert.deepEqual(await db.listResults(), [
      { game: 1, teamId: t2.id, placement: 1, kills: 10 },
      { game: 2, teamId: t2.id, placement: 1, kills: 9 },
    ]);

    // A failing insert inside replaceGameResults must roll back the DELETE too.
    await assert.rejects(() =>
      db.replaceGameResults(1, [
        { teamId: t1.id, placement: 2, kills: 3 },
        { teamId: 999999, placement: 1, kills: 5 },
      ])
    );

    assert.deepEqual(await db.listResults(), [
      { game: 1, teamId: t2.id, placement: 1, kills: 10 },
      { game: 2, teamId: t2.id, placement: 1, kills: 9 },
    ]);
  } finally {
    d1.close();
  }
});
