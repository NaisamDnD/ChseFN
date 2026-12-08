import assert from 'node:assert/strict';
import test from 'node:test';

import { createDb } from '../src/db.js';

test('replaceTeams stores and replaces roster', () => {
  const db = createDb(':memory:');
  try {
    db.replaceTeams([
      { id: 't1', name: 'Alpha', players: ['EpicA', 'EpicB'] },
      { id: 't2', name: 'Bravo', players: ['EpicC', 'EpicD'] },
    ]);
    assert.deepEqual(db.listTeams(), [
      { id: 't1', name: 'Alpha', players: ['EpicA', 'EpicB'] },
      { id: 't2', name: 'Bravo', players: ['EpicC', 'EpicD'] },
    ]);

    db.replaceTeams([{ id: 't2', name: 'Bravo Updated', players: ['EpicC'] }]);
    assert.deepEqual(db.listTeams(), [
      { id: 't2', name: 'Bravo Updated', players: ['EpicC'] },
    ]);
  } finally {
    db.close();
  }
});

test('admin result overrides yunite result and restores yunite on delete', () => {
  const db = createDb(':memory:');
  try {
    db.upsertResults(
      [
        { game: 1, teamId: 't1', placement: 5, kills: 2 },
        { game: 1, teamId: 't2', placement: 2, kills: 6 },
      ],
      'yunite'
    );

    // Override (game 1, t1) and add a missing (game 2, t1) result via admin.
    db.upsertResults(
      [
        { game: 1, teamId: 't1', placement: 1, kills: 9 },
        { game: 2, teamId: 't1', placement: 3, kills: 4 },
      ],
      'admin'
    );

    assert.deepEqual(db.listResults(), [
      { game: 1, teamId: 't1', placement: 1, kills: 9, source: 'admin' },
      { game: 1, teamId: 't2', placement: 2, kills: 6, source: 'yunite' },
      { game: 2, teamId: 't1', placement: 3, kills: 4, source: 'admin' },
    ]);

    // Subsequent Yunite poll must not overwrite the admin override.
    db.upsertResults(
      [{ game: 1, teamId: 't1', placement: 8, kills: 1 }],
      'yunite'
    );
    const g1t1 = db
      .listResults()
      .find((r) => r.game === 1 && r.teamId === 't1');
    assert.deepEqual(g1t1, {
      game: 1,
      teamId: 't1',
      placement: 1,
      kills: 9,
      source: 'admin',
    });

    // Deleting the admin override falls back to the latest Yunite row.
    assert.equal(db.deleteAdminResult(1, 't1'), true);
    assert.equal(db.deleteAdminResult(1, 't1'), false);

    assert.deepEqual(db.listResults(), [
      { game: 1, teamId: 't2', placement: 2, kills: 6, source: 'yunite' },
      { game: 1, teamId: 't1', placement: 8, kills: 1, source: 'yunite' },
      { game: 2, teamId: 't1', placement: 3, kills: 4, source: 'admin' },
    ]);
  } finally {
    db.close();
  }
});
