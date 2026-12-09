import assert from 'node:assert/strict';
import test from 'node:test';

import { createDb } from '../src/db.js';

test('addTeam, listTeams, and deleteTeam cascade results', () => {
  const db = createDb(':memory:');
  try {
    const t1 = db.addTeam({
      name: 'Alpha',
      player1: 'EpicA',
      player2: 'EpicB',
      discord: 'alpha_lead',
    });
    const t2 = db.addTeam({
      name: 'Bravo',
      player1: 'EpicC',
      player2: 'EpicD',
      discord: 'bravo_lead',
    });

    assert.equal(typeof t1.id, 'number');
    assert.equal(db.listTeams().length, 2);
    assert.equal(db.listTeams()[0].discord, 'alpha_lead');

    db.replaceGameResults(1, [
      { teamId: t1.id, placement: 1, kills: 8 },
      { teamId: t2.id, placement: 2, kills: 5 },
    ]);
    assert.equal(db.listResults().length, 2);

    assert.equal(db.deleteTeam(t1.id), true);
    assert.equal(db.deleteTeam(t1.id), false);
    assert.deepEqual(
      db.listTeams().map((t) => t.id),
      [t2.id]
    );
    // Foreign key ON DELETE CASCADE must remove t1's game results.
    assert.deepEqual(db.listResults(), [
      { game: 1, teamId: t2.id, placement: 2, kills: 5 },
    ]);
  } finally {
    db.close();
  }
});

test('replaceGameResults replaces a single game atomically', () => {
  const db = createDb(':memory:');
  try {
    const t1 = db.addTeam({
      name: 'Alpha',
      player1: 'EpicA',
      player2: 'EpicB',
      discord: 'alpha_lead',
    });
    const t2 = db.addTeam({
      name: 'Bravo',
      player1: 'EpicC',
      player2: 'EpicD',
      discord: 'bravo_lead',
    });

    db.replaceGameResults(1, [
      { teamId: t1.id, placement: 1, kills: 6 },
      { teamId: t2.id, placement: 2, kills: 4 },
    ]);
    db.replaceGameResults(2, [{ teamId: t2.id, placement: 1, kills: 9 }]);

    // Replacing Game 1 keeps Game 2 untouched.
    db.replaceGameResults(1, [{ teamId: t2.id, placement: 1, kills: 10 }]);
    assert.deepEqual(db.listResults(), [
      { game: 1, teamId: t2.id, placement: 1, kills: 10 },
      { game: 2, teamId: t2.id, placement: 1, kills: 9 },
    ]);

    // A failing insert inside replaceGameResults must roll back the DELETE too.
    assert.throws(() => {
      db.replaceGameResults(1, [
        { teamId: t1.id, placement: 2, kills: 3 },
        { teamId: 999999, placement: 1, kills: 5 },
      ]);
    });

    assert.deepEqual(db.listResults(), [
      { game: 1, teamId: t2.id, placement: 1, kills: 10 },
      { game: 2, teamId: t2.id, placement: 1, kills: 9 },
    ]);
  } finally {
    db.close();
  }
});
