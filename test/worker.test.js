import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import worker from '../src/worker.js';
import { createFakeD1 } from './helpers/d1.js';

const FIXTURE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'fnpr-full.html'
);

function makeEnv(d1, adminPassword = 'test-admin-secret') {
  return {
    DB: d1,
    ADMIN_PASSWORD: adminPassword,
  };
}

function apiRequest(pathname, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`http://localhost:8787${pathname}`, {
    method,
    headers,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

test('worker handles registration, leaderboard with public teams, admin import, game save, and delete', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  try {
    // Register two teams matching the FNPR fixture
    const reg1 = await worker.fetch(
      apiRequest('/api/register', {
        method: 'POST',
        body: {
          teamName: 'Falcons',
          player1: 'DesertFalcon!',
          player2: 'Sand & Storm',
          discord: 'falcon_lead',
        },
      }),
      env
    );
    assert.equal(reg1.status, 201);
    const { team: t1 } = await reg1.json();
    assert.equal(t1.name, 'Falcons');
    assert.equal('discord' in t1, false);

    const reg2 = await worker.fetch(
      apiRequest('/api/register', {
        method: 'POST',
        body: {
          teamName: 'Oasis',
          player1: 'صقر الصحراء',
          player2: 'OasisRunner',
          discord: 'oasis_lead',
        },
      }),
      env
    );
    assert.equal(reg2.status, 201);
    const { team: t2 } = await reg2.json();

    // GET /api/leaderboard includes public teams without discord
    const lbRes = await worker.fetch(apiRequest('/api/leaderboard'), env);
    assert.equal(lbRes.status, 200);
    assert.equal(lbRes.headers.get('cache-control'), 'no-store');
    const lb = await lbRes.json();
    assert.equal(lb.teamCount, 2);
    assert.equal(lb.teams.length, 2);
    assert.equal('discord' in lb.teams[0], false);
    assert.equal(lb.leaderboard.length, 2);

    // Removed SSE route and unknown /api routes return 404 JSON
    const streamRes = await worker.fetch(apiRequest('/api/stream'), env);
    assert.equal(streamRes.status, 404);
    assert.deepEqual(await streamRes.json(), { error: 'Not Found' });

    // Unauthorized admin request returns 401
    const unauth = await worker.fetch(apiRequest('/api/admin/teams'), env);
    assert.equal(unauth.status, 401);

    const wrongPw = await worker.fetch(
      apiRequest('/api/admin/teams', { token: 'wrong-password' }),
      env
    );
    assert.equal(wrongPw.status, 401);

    // Authorized GET /api/admin/teams includes discord
    const adminTeamsRes = await worker.fetch(
      apiRequest('/api/admin/teams', { token: 'test-admin-secret' }),
      env
    );
    assert.equal(adminTeamsRes.status, 200);
    const adminTeams = await adminTeamsRes.json();
    assert.equal(adminTeams.teams.length, 2);
    assert.equal(adminTeams.teams[0].discord, 'falcon_lead');

    // Import FNPR fixture
    const html = fs.readFileSync(FIXTURE_PATH, 'utf8');
    const importRes = await worker.fetch(
      apiRequest('/api/admin/import', {
        method: 'POST',
        token: 'test-admin-secret',
        body: { html },
      }),
      env
    );
    assert.equal(importRes.status, 200);
    const imported = await importRes.json();
    assert.equal(imported.mode, 'Duos');
    assert.equal(imported.rows.length, 3);
    assert.equal(imported.rows[0].teamId, t1.id);
    assert.equal(imported.rows[1].teamId, t2.id);

    // Save Game 1
    const putRes = await worker.fetch(
      apiRequest('/api/admin/games/1', {
        method: 'PUT',
        token: 'test-admin-secret',
        body: {
          results: [
            { teamId: t1.id, placement: 1, kills: 9 },
            { teamId: t2.id, placement: 2, kills: 7 },
          ],
        },
      }),
      env
    );
    assert.equal(putRes.status, 200);
    assert.deepEqual(await putRes.json(), { ok: true, game: 1, saved: 2 });

    // Leaderboard reflects saved scores
    const lbAfter = await (await worker.fetch(apiRequest('/api/leaderboard'), env)).json();
    assert.equal(lbAfter.leaderboard[0].teamId, t1.id);
    assert.equal(lbAfter.leaderboard[0].points, 43); // 25 + 9 kills x 2
    assert.equal(lbAfter.leaderboard[1].teamId, t2.id);
    assert.equal(lbAfter.leaderboard[1].points, 34); // 20 + 7 kills x 2

    // Delete team
    const delRes = await worker.fetch(
      apiRequest(`/api/admin/teams?id=${t1.id}`, {
        method: 'DELETE',
        token: 'test-admin-secret',
      }),
      env
    );
    assert.equal(delRes.status, 200);
    assert.deepEqual(await delRes.json(), { ok: true });

    const teamsAfter = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
    assert.equal(teamsAfter.count, 1);
    assert.equal(teamsAfter.teams[0].id, t2.id);
  } finally {
    d1.close();
  }
});

test('worker enforces 16 KB body limit and rejects missing ADMIN_PASSWORD', async () => {
  const d1 = createFakeD1();
  try {
    const oversized = 'x'.repeat(20 * 1024);
    const res = await worker.fetch(
      apiRequest('/api/register', {
        method: 'POST',
        body: JSON.stringify({ teamName: oversized }),
      }),
      makeEnv(d1)
    );
    assert.equal(res.status, 413);

    const noSecretRes = await worker.fetch(
      apiRequest('/api/admin/teams', { token: '' }),
      makeEnv(d1, '')
    );
    assert.equal(noSecretRes.status, 401);
  } finally {
    d1.close();
  }
});
