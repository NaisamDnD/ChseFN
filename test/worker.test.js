import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import worker, { countdownChannelName, createWorker } from '../src/worker.js';
import { createFakeD1 } from './helpers/d1.js';

const FIXTURE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'fnpr-full.html'
);

const GUILD_ID = '1566742218893566064';
const ROLE_ID = '777888999';
const LOBBY_CHANNEL_ID = '1580182048927252582';
const LEADERBOARD_CHANNEL_ID = '1580181998066995272';
const ANNOUNCEMENTS_CHANNEL_ID = '1580181992064942200';
const PUBLIC_SITE_URL = 'https://kaanifn.pages.dev';

function makeEnv(d1, adminPassword = 'test-admin-secret') {
  return {
    DB: d1,
    ADMIN_PASSWORD: adminPassword,
    DISCORD_BOT_TOKEN: 'test-bot-token',
    DISCORD_GUILD_ID: GUILD_ID,
    DISCORD_PARTICIPANT_ROLE_ID: ROLE_ID,
    DISCORD_LOBBY_CHANNEL_ID: LOBBY_CHANNEL_ID,
    DISCORD_LEADERBOARD_CHANNEL_ID: LEADERBOARD_CHANNEL_ID,
    DISCORD_ANNOUNCEMENTS_CHANNEL_ID: ANNOUNCEMENTS_CHANNEL_ID,
    PUBLIC_SITE_URL,
    FORTNITE_API_KEY: 'test-fortnite-key',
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

function createDiscordFetchStub({
  members = [],
  onSearch,
  onAddRole,
  onRemoveRole,
  onPostMessage,
  epicAccounts,
  onEpicLookup,
  outfits,
  onOutfitLookup,
} = {}) {
  const addedRoles = [];
  const removedRoles = [];
  const postedMessages = [];
  const epicCalls = [];
  const outfitCalls = [];

  const stubFetch = async (url, init = {}) => {
    const parsed = new URL(url);

    if (parsed.hostname === 'fortnite-api.com') {
      assert.equal(init.method, 'GET');

      if (parsed.pathname === '/v2/cosmetics/br/search') {
        assert.equal(parsed.searchParams.get('type'), 'outfit');
        assert.equal(parsed.searchParams.get('matchMethod'), 'full');
        const name = parsed.searchParams.get('name') || '';
        outfitCalls.push(name);

        if (onOutfitLookup) {
          const custom = await onOutfitLookup(name);
          if (custom) return custom;
        }

        if (outfits) {
          const match = outfits.find((o) => o.name.toLowerCase() === name.toLowerCase());
          if (!match) {
            return new Response(JSON.stringify({ status: 404, error: 'not found' }), {
              status: 404,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(
            JSON.stringify({
              status: 200,
              data: {
                name: match.name,
                images: {
                  ...(match.featured ? { featured: match.featured } : {}),
                  ...(match.icon ? { icon: match.icon } : {}),
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        return new Response(
          JSON.stringify({
            status: 200,
            data: {
              name,
              images: { featured: `https://fortnite-api.com/images/${encodeURIComponent(name)}.png` },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      assert.equal(init.headers?.Authorization, 'test-fortnite-key');
      assert.equal(parsed.pathname, '/v2/stats/br/v2');
      assert.equal(parsed.searchParams.get('timeWindow'), 'lifetime');
      const name = parsed.searchParams.get('name') || '';
      const accountType = parsed.searchParams.get('accountType') || '';
      epicCalls.push({ name, accountType });

      if (onEpicLookup) {
        const custom = await onEpicLookup(name, accountType);
        if (custom) return custom;
      }

      if (epicAccounts) {
        const match = epicAccounts.find(
          (a) =>
            a.query.toLowerCase() === name.toLowerCase() &&
            (a.platform || 'epic') === accountType
        );
        if (!match) {
          return new Response(
            JSON.stringify({ status: 404, error: 'the requested account does not exist' }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (match.private) {
          return new Response(JSON.stringify({ status: 403, error: 'stats are private' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            status: 200,
            data: { account: { id: match.id || `id-${match.name}`, name: match.name } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (accountType === 'epic') {
        return new Response(
          JSON.stringify({
            status: 200,
            data: { account: { id: `epic-${name}`, name } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ status: 404, error: 'the requested account does not exist' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (parsed.hostname === 'discord.com') {
      assert.equal(init.headers?.Authorization, 'Bot test-bot-token');

      if (
        init.method === 'GET' &&
        parsed.pathname === `/api/v10/guilds/${GUILD_ID}/members/search`
      ) {
        const query = parsed.searchParams.get('query') || '';
        if (onSearch) {
          const custom = await onSearch(query);
          if (custom) return custom;
        }
        const matches = members
          .filter((m) => m.username.toLowerCase().startsWith(query.toLowerCase()))
          .map((m) => ({ user: { id: m.id, username: m.username } }));
        return new Response(JSON.stringify(matches), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const roleMatch = parsed.pathname.match(
        new RegExp(`^/api/v10/guilds/${GUILD_ID}/members/([^/]+)/roles/${ROLE_ID}$`)
      );
      if (roleMatch && init.method === 'PUT') {
        const userId = decodeURIComponent(roleMatch[1]);
        if (onAddRole) {
          const custom = await onAddRole(userId);
          if (custom) return custom;
        }
        addedRoles.push(userId);
        return new Response(null, { status: 204 });
      }
      if (roleMatch && init.method === 'DELETE') {
        const userId = decodeURIComponent(roleMatch[1]);
        if (onRemoveRole) {
          const custom = await onRemoveRole(userId);
          if (custom) return custom;
        }
        removedRoles.push(userId);
        return new Response(null, { status: 204 });
      }

      const channelMsgMatch = parsed.pathname.match(/^\/api\/v10\/channels\/([^/]+)\/messages$/);
      if (channelMsgMatch && init.method === 'POST') {
        const channelId = decodeURIComponent(channelMsgMatch[1]);
        if (onPostMessage) {
          const custom = await onPostMessage(channelId, init);
          if (custom) return custom;
        }
        if (init.body instanceof FormData) {
          const payload = JSON.parse(init.body.get('payload_json'));
          const file = init.body.get('files[0]');
          postedMessages.push({
            channelId,
            kind: 'multipart',
            payload,
            file: file
              ? {
                  name: file.name,
                  type: file.type,
                  bytes: new Uint8Array(await file.arrayBuffer()),
                }
              : null,
          });
        } else {
          postedMessages.push({
            channelId,
            kind: 'json',
            payload: JSON.parse(init.body),
          });
        }
        return new Response(JSON.stringify({ id: `msg-${postedMessages.length}` }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    throw new Error(`Unexpected fetch call: ${init.method} ${url}`);
  };

  return { stubFetch, addedRoles, removedRoles, postedMessages, epicCalls, outfitCalls };
}

async function withStubbedFetch(stubFetch, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = stubFetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('worker handles Discord-verified registration, role assignment, leaderboard, admin import, game save, and delete', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  const { stubFetch, addedRoles, removedRoles } = createDiscordFetchStub({
    members: [
      { id: '101', username: 'falcon_p1' },
      { id: '102', username: 'falcon_p2' },
      { id: '201', username: 'oasis_p1' },
      { id: '202', username: 'oasis_p2' },
    ],
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      // Register two teams matching the FNPR fixture
      const reg1 = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Falcons',
            player1: 'DesertFalcon!',
            player2: 'Sand & Storm',
            discord1: '@Falcon_P1',
            discord2: 'falcon_p2',
          },
        }),
        env
      );
      assert.equal(reg1.status, 201);
      const { team: t1 } = await reg1.json();
      assert.equal(t1.name, 'Falcons');
      assert.equal('discord' in t1, false);
      assert.equal('discord1' in t1, false);
      assert.equal('discord1Id' in t1, false);
      assert.equal('discord2' in t1, false);
      assert.equal('discord2Id' in t1, false);
      assert.deepEqual([...addedRoles].sort(), ['101', '102']);

      const reg2 = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Oasis',
            player1: 'صقر الصحراء',
            player2: 'OasisRunner',
            discord1: 'oasis_p1',
            discord2: 'oasis_p2',
          },
        }),
        env
      );
      assert.equal(reg2.status, 201);
      const { team: t2 } = await reg2.json();
      assert.deepEqual([...addedRoles].sort(), ['101', '102', '201', '202']);

      // GET /api/teams and GET /api/leaderboard do not expose Discord info
      const teamsRes = await worker.fetch(apiRequest('/api/teams'), env);
      assert.equal(teamsRes.status, 200);
      const publicTeams = await teamsRes.json();
      assert.equal('discord1' in publicTeams.teams[0], false);
      assert.equal('discord1Id' in publicTeams.teams[0], false);

      const lbRes = await worker.fetch(apiRequest('/api/leaderboard'), env);
      assert.equal(lbRes.status, 200);
      assert.equal(lbRes.headers.get('cache-control'), 'no-store');
      const lb = await lbRes.json();
      assert.equal(lb.teamCount, 2);
      assert.equal(lb.teams.length, 2);
      assert.equal('discord1' in lb.teams[0], false);
      assert.equal('discord2' in lb.teams[0], false);
      assert.equal('discord1Id' in lb.teams[0], false);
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

      // Authorized GET /api/admin/teams includes both Discord handles and IDs
      const adminTeamsRes = await worker.fetch(
        apiRequest('/api/admin/teams', { token: 'test-admin-secret' }),
        env
      );
      assert.equal(adminTeamsRes.status, 200);
      const adminTeams = await adminTeamsRes.json();
      assert.equal(adminTeams.teams.length, 2);
      assert.equal(adminTeams.teams[0].discord1, 'falcon_p1');
      assert.equal(adminTeams.teams[0].discord1Id, '101');
      assert.equal(adminTeams.teams[0].discord2, 'falcon_p2');
      assert.equal(adminTeams.teams[0].discord2Id, '102');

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
      const putBody = await putRes.json();
      assert.equal(putBody.ok, true);
      assert.equal(putBody.game, 1);
      assert.equal(putBody.saved, 2);
      assert.equal(putBody.standingsPosted, false);
      assert.match(putBody.standingsError, /BROWSER/);

      // Leaderboard reflects saved scores
      const lbAfter = await (await worker.fetch(apiRequest('/api/leaderboard'), env)).json();
      assert.equal(lbAfter.leaderboard[0].teamId, t1.id);
      assert.equal(lbAfter.leaderboard[0].points, 43); // 25 + 9 kills x 2
      assert.equal(lbAfter.leaderboard[1].teamId, t2.id);
      assert.equal(lbAfter.leaderboard[1].points, 34); // 20 + 7 kills x 2

      // Delete team removes both roles and deletes team
      const delRes = await worker.fetch(
        apiRequest(`/api/admin/teams?id=${t1.id}`, {
          method: 'DELETE',
          token: 'test-admin-secret',
        }),
        env
      );
      assert.equal(delRes.status, 200);
      assert.deepEqual(await delRes.json(), { ok: true });
      assert.deepEqual([...removedRoles].sort(), ['101', '102']);

      const teamsAfter = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
      assert.equal(teamsAfter.count, 1);
      assert.equal(teamsAfter.teams[0].id, t2.id);
    });
  } finally {
    d1.close();
  }
});

test('registration rejects a teammate missing from Discord, but accepts a blank teammate', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  const { stubFetch, addedRoles } = createDiscordFetchStub({
    members: [{ id: '101', username: 'present_user' }],
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const res = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Ghost Duo',
            player1: 'EpicOne',
            player2: 'EpicTwo',
            discord1: 'present_user',
            discord2: 'missing_user',
          },
        }),
        env
      );
      assert.equal(res.status, 400);
      const data = await res.json();
      assert.match(data.error, /must be in the Discord server/);
      assert.match(data.error, /missing_user/);
      assert.equal(addedRoles.length, 0);

      const teams = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
      assert.equal(teams.count, 0);

      const soloRes = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: { teamName: 'Ghost Duo', player1: 'EpicOne', player2: 'EpicTwo', discord1: 'present_user', discord2: '' },
        }),
        env
      );
      assert.equal(soloRes.status, 201);
      assert.deepEqual([...addedRoles], ['101']);
    });
  } finally {
    d1.close();
  }
});

test('registration returns 503 and stores nothing when Discord API returns 500', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  const { stubFetch, addedRoles } = createDiscordFetchStub({
    onSearch: () => new Response('Discord outage', { status: 500 }),
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const res = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Outage Duo',
            player1: 'EpicOne',
            player2: 'EpicTwo',
            discord1: 'alice',
            discord2: 'bob',
          },
        }),
        env
      );
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), {
        error: 'Could not check Discord right now. Try again in a minute.',
      });
      assert.equal(addedRoles.length, 0);

      const teams = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
      assert.equal(teams.count, 0);
    });
  } finally {
    d1.close();
  }
});

test('registration rejects same Discord user on two teams', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  const { stubFetch, addedRoles } = createDiscordFetchStub({
    members: [
      { id: '101', username: 'player_a' },
      { id: '102', username: 'player_b' },
      { id: '103', username: 'player_c' },
    ],
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const first = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Team One',
            player1: 'EpicOne',
            player2: 'EpicTwo',
            discord1: 'player_a',
            discord2: 'player_b',
          },
        }),
        env
      );
      assert.equal(first.status, 201);
      assert.equal(addedRoles.length, 2);

      // player_b tries to register again on another team as player 1
      const second = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Team Two',
            player1: 'EpicThree',
            player2: 'EpicFour',
            discord1: 'player_b',
            discord2: 'player_c',
          },
        }),
        env
      );
      assert.equal(second.status, 400);
      const data = await second.json();
      assert.match(data.error, /player_b/);
      assert.equal(addedRoles.length, 2);

      const teams = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
      assert.equal(teams.count, 1);
    });
  } finally {
    d1.close();
  }
});

test('delete team returns 503 and keeps team if Discord role removal fails, but succeeds on 404', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  let removeStatus = 500;
  const { stubFetch, removedRoles } = createDiscordFetchStub({
    members: [
      { id: '301', username: 'keep_p1' },
      { id: '302', username: 'keep_p2' },
    ],
    onRemoveRole: (userId) => {
      if (removeStatus === 500) {
        return new Response('Internal Discord Error', { status: 500 });
      }
      if (removeStatus === 404 && userId === '301') {
        return new Response(JSON.stringify({ code: 10007, message: 'Unknown Member' }), {
          status: 404,
        });
      }
      return null;
    },
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const reg = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Retry Squad',
            player1: 'RetryOne',
            player2: 'RetryTwo',
            discord1: 'keep_p1',
            discord2: 'keep_p2',
          },
        }),
        env
      );
      assert.equal(reg.status, 201);
      const { team } = await reg.json();

      // 500 from Discord keeps team in DB so admin can retry
      const failedDel = await worker.fetch(
        apiRequest(`/api/admin/teams?id=${team.id}`, {
          method: 'DELETE',
          token: 'test-admin-secret',
        }),
        env
      );
      assert.equal(failedDel.status, 503);
      const stillThere = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
      assert.equal(stillThere.count, 1);

      // 404 Unknown Member on one player is treated as done and deletes team
      removeStatus = 404;
      const okDel = await worker.fetch(
        apiRequest(`/api/admin/teams?id=${team.id}`, {
          method: 'DELETE',
          token: 'test-admin-secret',
        }),
        env
      );
      assert.equal(okDel.status, 200);
      assert.deepEqual(removedRoles, ['302']);
      const afterDel = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
      assert.equal(afterDel.count, 0);
    });
  } finally {
    d1.close();
  }
});

test('registration rolls back roles if DB insert fails', async () => {
  const d1 = createFakeD1();
  const failingD1 = {
    prepare(sql) {
      const stmt = d1.prepare(sql);
      if (/INSERT INTO teams/i.test(sql)) {
        return {
          bind() {
            return {
              async run() {
                throw new Error('simulated DB write failure');
              },
            };
          },
        };
      }
      return stmt;
    },
    batch: (...args) => d1.batch(...args),
  };

  const env = makeEnv(failingD1);
  const { stubFetch, addedRoles, removedRoles } = createDiscordFetchStub({
    members: [
      { id: '401', username: 'rb_p1' },
      { id: '402', username: 'rb_p2' },
    ],
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const res = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Rollback Duo',
            player1: 'RollOne',
            player2: 'RollTwo',
            discord1: 'rb_p1',
            discord2: 'rb_p2',
          },
        }),
        env
      );
      assert.equal(res.status, 500);
      assert.deepEqual([...addedRoles].sort(), ['401', '402']);
      assert.deepEqual([...removedRoles].sort(), ['401', '402']);
    });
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

test('GET /api/epic-lookup returns found, not-found, invalid 400, and 503 on Epic API error', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  let forceError = false;
  const { stubFetch } = createDiscordFetchStub({
    epicAccounts: [
      { query: 'tfue', name: 'Tfue', platform: 'epic', id: 'secret-epic-id-1' },
      { query: 'psn_guy', name: 'PSN_Guy', platform: 'psn', id: 'secret-psn-id-2' },
    ],
    onEpicLookup: () => {
      if (forceError) {
        return new Response('Upstream error', { status: 500 });
      }
      return null;
    },
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      // Found on Epic: returns canonical name + platform, never exposes id
      const foundRes = await worker.fetch(apiRequest('/api/epic-lookup?name=tfue'), env);
      assert.equal(foundRes.status, 200);
      assert.equal(foundRes.headers.get('cache-control'), 'no-store');
      const foundBody = await foundRes.json();
      assert.deepEqual(foundBody, { found: true, name: 'Tfue', platform: 'epic' });
      assert.equal('id' in foundBody, false);

      // Found via PSN fallback
      const psnRes = await worker.fetch(apiRequest('/api/epic-lookup?name=psn_guy'), env);
      assert.equal(psnRes.status, 200);
      assert.deepEqual(await psnRes.json(), { found: true, name: 'PSN_Guy', platform: 'psn' });

      // Not found
      const missingRes = await worker.fetch(apiRequest('/api/epic-lookup?name=NoSuchPlayer'), env);
      assert.equal(missingRes.status, 200);
      assert.equal(missingRes.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await missingRes.json(), { found: false });

      // Invalid names -> 400
      for (const badPath of [
        '/api/epic-lookup',
        '/api/epic-lookup?name=ab',
        `/api/epic-lookup?name=${'a'.repeat(17)}`,
      ]) {
        const badRes = await worker.fetch(apiRequest(badPath), env);
        assert.equal(badRes.status, 400);
      }

      // Wrong method -> 405
      const postRes = await worker.fetch(
        apiRequest('/api/epic-lookup?name=tfue', { method: 'POST' }),
        env
      );
      assert.equal(postRes.status, 405);

      // Epic API failure -> 503
      forceError = true;
      const errRes = await worker.fetch(apiRequest('/api/epic-lookup?name=tfue'), env);
      assert.equal(errRes.status, 503);
      assert.equal(errRes.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await errRes.json(), {
        error: 'Could not check Epic accounts right now. Try again in a minute.',
      });
    });
  } finally {
    d1.close();
  }
});

test('POST /api/register stores canonical Epic names and enforces canonical duplicate checks', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  const { stubFetch, addedRoles } = createDiscordFetchStub({
    members: [
      { id: '501', username: 'canon_p1' },
      { id: '502', username: 'canon_p2' },
      { id: '503', username: 'canon_p3' },
      { id: '504', username: 'canon_p4' },
    ],
    epicAccounts: [
      { query: 'desertfalcon!', name: 'DesertFalcon!', platform: 'epic' },
      { query: 'psn_sandstorm', name: 'SandStorm', platform: 'psn' },
      { query: 'alias_for_falcon', name: 'DesertFalcon!', platform: 'xbl' },
      { query: 'fresh_partner', name: 'FreshPartner', platform: 'epic' },
    ],
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const reg = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Canonical Duo',
            player1: 'desertfalcon!',
            player2: 'psn_sandstorm',
            discord1: 'canon_p1',
            discord2: 'canon_p2',
          },
        }),
        env
      );
      assert.equal(reg.status, 201);
      const { team } = await reg.json();
      assert.equal(team.player1, 'DesertFalcon!');
      assert.equal(team.player2, 'SandStorm');

      const teamsRes = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
      assert.equal(teamsRes.teams[0].player1, 'DesertFalcon!');
      assert.equal(teamsRes.teams[0].player2, 'SandStorm');
      assert.deepEqual([...addedRoles].sort(), ['501', '502']);

      // Different typed alias that resolves to already-registered canonical Epic name is rejected
      const dupCanon = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Sneaky Duo',
            player1: 'alias_for_falcon',
            player2: 'fresh_partner',
            discord1: 'canon_p3',
            discord2: 'canon_p4',
          },
        }),
        env
      );
      assert.equal(dupCanon.status, 400);
      const dupBody = await dupCanon.json();
      assert.match(dupBody.error, /DesertFalcon!/);
      assert.equal(addedRoles.length, 2);
    });
  } finally {
    d1.close();
  }
});

test('POST /api/register rejects unknown Epic names with 400, stores nothing, and adds no Discord roles', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  const { stubFetch, addedRoles } = createDiscordFetchStub({
    members: [
      { id: '601', username: 'epic_miss_p1' },
      { id: '602', username: 'epic_miss_p2' },
    ],
    epicAccounts: [{ query: 'RealPlayer', name: 'RealPlayer', platform: 'epic' }],
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      // Single unknown Epic account
      const oneMissing = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Typo Duo',
            player1: 'RealPlayer',
            player2: 'GhostPlayer99',
            discord1: 'epic_miss_p1',
            discord2: 'epic_miss_p2',
          },
        }),
        env
      );
      assert.equal(oneMissing.status, 400);
      const oneBody = await oneMissing.json();
      assert.equal(oneBody.error, 'Epic account "GhostPlayer99" not found. Check the spelling.');
      assert.equal(addedRoles.length, 0);

      // Both Epic accounts unknown -> names both
      const bothMissing = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Ghost Squad',
            player1: 'GhostOne',
            player2: 'GhostTwo',
            discord1: 'epic_miss_p1',
            discord2: 'epic_miss_p2',
          },
        }),
        env
      );
      assert.equal(bothMissing.status, 400);
      const bothBody = await bothMissing.json();
      assert.match(bothBody.error, /GhostOne/);
      assert.match(bothBody.error, /GhostTwo/);
      assert.equal(addedRoles.length, 0);

      const teams = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
      assert.equal(teams.count, 0);
    });
  } finally {
    d1.close();
  }
});

test('POST /api/register returns 503, stores nothing, and adds no roles when Epic API returns 500', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  const { stubFetch, addedRoles } = createDiscordFetchStub({
    members: [
      { id: '701', username: 'epic_err_p1' },
      { id: '702', username: 'epic_err_p2' },
    ],
    onEpicLookup: () => new Response('Fortnite API outage', { status: 500 }),
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const res = await worker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Epic Outage Duo',
            player1: 'AlphaOne',
            player2: 'BetaTwo',
            discord1: 'epic_err_p1',
            discord2: 'epic_err_p2',
          },
        }),
        env
      );
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), {
        error: 'Could not check Epic accounts right now. Try again in a minute.',
      });
      assert.equal(addedRoles.length, 0);

      const teams = await (await worker.fetch(apiRequest('/api/teams'), env)).json();
      assert.equal(teams.count, 0);
    });
  } finally {
    d1.close();
  }
});

test('POST /api/admin/lobby requires auth, validates input, posts role-ping countdown message, and handles Discord errors', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  let failDiscord = false;
  const { stubFetch, postedMessages } = createDiscordFetchStub({
    onPostMessage: () => {
      if (failDiscord) {
        return new Response('Discord outage', { status: 500 });
      }
      return null;
    },
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      // Auth checks
      const noAuth = await worker.fetch(
        apiRequest('/api/admin/lobby', { method: 'POST', body: { game: 1, code: 'KAANI-1' } }),
        env
      );
      assert.equal(noAuth.status, 401);

      const badAuth = await worker.fetch(
        apiRequest('/api/admin/lobby', {
          method: 'POST',
          token: 'wrong-password',
          body: { game: 1, code: 'KAANI-1' },
        }),
        env
      );
      assert.equal(badAuth.status, 401);

      // Method check
      const wrongMethod = await worker.fetch(
        apiRequest('/api/admin/lobby', { method: 'GET', token: 'test-admin-secret' }),
        env
      );
      assert.equal(wrongMethod.status, 405);

      // Validation errors -> 400
      for (const badBody of [
        { game: 0, code: 'KAANI-1' },
        { game: 7, code: 'KAANI-1' },
        { game: '1', code: 'KAANI-1' },
        { game: 1, code: 'ab' },
        { game: 1, code: 'a'.repeat(33) },
        { game: 1, code: 'bad code!' },
      ]) {
        const res = await worker.fetch(
          apiRequest('/api/admin/lobby', {
            method: 'POST',
            token: 'test-admin-secret',
            body: badBody,
          }),
          env
        );
        assert.equal(res.status, 400);
      }
      assert.equal(postedMessages.length, 0);

      // Valid post
      const beforeUnix = Math.floor(Date.now() / 1000);
      const okRes = await worker.fetch(
        apiRequest('/api/admin/lobby', {
          method: 'POST',
          token: 'test-admin-secret',
          body: { game: 2, code: '  KAANI_G2-ME  ' },
        }),
        env
      );
      const afterUnix = Math.floor(Date.now() / 1000);

      assert.equal(okRes.status, 200);
      const okBody = await okRes.json();
      assert.equal(okBody.ok, true);
      assert.equal(okBody.game, 2);
      assert.equal(okBody.code, 'KAANI_G2-ME');
      assert.ok(okBody.startUnix >= beforeUnix + 600 && okBody.startUnix <= afterUnix + 600);

      assert.equal(postedMessages.length, 1);
      assert.equal(postedMessages[0].channelId, LOBBY_CHANNEL_ID);
      assert.equal(postedMessages[0].kind, 'json');
      assert.deepEqual(postedMessages[0].payload.allowed_mentions, {
        parse: [],
        roles: [ROLE_ID],
      });
      const content = postedMessages[0].payload.content;
      assert.match(content, new RegExp(`^<@&${ROLE_ID}> \\*\\*Game 2 of 6 — lobby is open!\\*\\*`));
      assert.match(content, /Matchmaking code: `KAANI_G2-ME`/);
      assert.match(
        content,
        new RegExp(`<t:${okBody.startUnix}:t> \\(<t:${okBody.startUnix}:R>\\)`)
      );

      // Discord failure -> 503
      failDiscord = true;
      const errRes = await worker.fetch(
        apiRequest('/api/admin/lobby', {
          method: 'POST',
          token: 'test-admin-secret',
          body: { game: 3, code: 'KAANI-G3' },
        }),
        env
      );
      assert.equal(errRes.status, 503);
      assert.deepEqual(await errRes.json(), {
        error: 'Could not post to Discord right now. Try again in a minute.',
      });
    });
  } finally {
    d1.close();
  }
});

test('lobby reminders go out once when due, and a re-sent code replaces them', async () => {
  const d1 = createFakeD1();
  const env = makeEnv(d1);
  const { stubFetch, postedMessages } = createDiscordFetchStub({});
  const realNow = Date.now;
  const postLobby = (game) =>
    worker.fetch(
      apiRequest('/api/admin/lobby', { method: 'POST', token: 'test-admin-secret', body: { game, code: `KAANI-${game}` } }),
      env
    );

  try {
    await withStubbedFetch(stubFetch, async () => {
      await postLobby(1);
      const { startUnix } = await (await postLobby(2)).json();
      postedMessages.length = 0;

      Date.now = () => (startUnix - 60) * 1000;
      await worker.scheduled({ cron: '* * * * *' }, env);
      assert.deepEqual(postedMessages.map((m) => m.payload.content.match(/\*\*(.+?)\*\*/)[1]), ['1 minute left']);

      Date.now = () => (startUnix + 30) * 1000;
      await worker.scheduled({ cron: '* * * * *' }, env);
      await worker.scheduled({ cron: '* * * * *' }, env);
      const contents = postedMessages.map((m) => m.payload.content);
      assert.equal(contents.length, 2);
      assert.match(contents[0], new RegExp(`^<@&${ROLE_ID}> .*1 minute left.*Game 2`));
      // The "live" post tags nobody.
      assert.equal(contents[1], '🔴 **Game 2 of 6 is live — good luck!**');
      assert.ok(postedMessages.every((m) => m.channelId === LOBBY_CHANNEL_ID));
    });
  } finally {
    Date.now = realNow;
    d1.close();
  }
});

test('a test lobby post and its reminders go to the staff test channel and ping nobody', async () => {
  const d1 = createFakeD1();
  const env = { ...makeEnv(d1), DISCORD_LOBBY_TEST_CHANNEL_ID: 'test-lobby', DISCORD_STAFF_ROLE_ID: 'staff-role' };
  const { stubFetch, postedMessages } = createDiscordFetchStub({});
  const realNow = Date.now;
  try {
    await withStubbedFetch(stubFetch, async () => {
      const res = await worker.fetch(
        apiRequest('/api/admin/lobby', { method: 'POST', token: 'test-admin-secret', body: { game: 1, code: 'KAANI-1', test: true } }),
        env
      );
      const { startUnix } = await res.json();
      Date.now = () => (startUnix + 30) * 1000;
      await worker.scheduled({ cron: '* * * * *' }, env);
    });
    assert.equal(postedMessages.length, 3);
    assert.ok(postedMessages.every((m) => m.channelId === 'test-lobby'));
    assert.ok(postedMessages.slice(0, 2).every((m) => m.payload.content.startsWith('<@&staff-role>')));
    assert.ok(postedMessages.every((m) => !(m.payload.allowed_mentions.roles ?? []).includes('staff-role')));
  } finally {
    Date.now = realNow;
    d1.close();
  }
});

test('PUT /api/admin/games/:n posts standings PNG with role ping to #leaderboard, and still saves when screenshot or Discord fails', async () => {
  const d1 = createFakeD1();
  const fakeBrowser = { kind: 'fake-browser-binding' };
  const env = { ...makeEnv(d1), BROWSER: fakeBrowser };
  const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 42]);
  const captureCalls = [];
  let captureError = null;
  let discordPostFail = false;

  const testWorker = createWorker({
    captureScreenshots: async (browserBinding, siteUrl, opts = {}) => {
      captureCalls.push({ browserBinding, siteUrl, cards: opts.cards ?? [] });
      if (captureError) throw captureError;
      return { standings: fakePng, cards: [] };
    },
  });

  const { stubFetch, postedMessages } = createDiscordFetchStub({
    members: [
      { id: '801', username: 'lb_p1' },
      { id: '802', username: 'lb_p2' },
    ],
    onPostMessage: () => {
      if (discordPostFail) {
        return new Response('Discord upload error', { status: 500 });
      }
      return null;
    },
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const reg = await testWorker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Board Team',
            player1: 'BoardOne',
            player2: 'BoardTwo',
            discord1: 'lb_p1',
            discord2: 'lb_p2',
          },
        }),
        env
      );
      assert.equal(reg.status, 201);
      const { team } = await reg.json();

      // 1. Happy path: saves game and posts PNG to #leaderboard with Participant role ping
      const okRes = await testWorker.fetch(
        apiRequest('/api/admin/games/1', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: { results: [{ teamId: team.id, placement: 1, kills: 5 }] },
        }),
        env
      );
      assert.equal(okRes.status, 200);
      assert.deepEqual(await okRes.json(), {
        ok: true,
        game: 1,
        saved: 1,
        standingsPosted: true,
      });

      assert.equal(captureCalls.length, 1);
      assert.equal(captureCalls[0].browserBinding, fakeBrowser);
      assert.equal(captureCalls[0].siteUrl, PUBLIC_SITE_URL);
      assert.deepEqual(captureCalls[0].cards, []);

      assert.equal(postedMessages.length, 1);
      assert.equal(postedMessages[0].channelId, LEADERBOARD_CHANNEL_ID);
      assert.equal(postedMessages[0].kind, 'multipart');
      assert.deepEqual(postedMessages[0].payload, {
        content: `<@&${ROLE_ID}> 📊 Standings after Game 1 of 6 — full table: ${PUBLIC_SITE_URL}/#standings`,
        allowed_mentions: { parse: ['users'], roles: [ROLE_ID] },
      });
      assert.equal(postedMessages[0].file.name, 'standings-game-1.png');
      assert.equal(postedMessages[0].file.type, 'image/png');
      assert.deepEqual(postedMessages[0].file.bytes, fakePng);

      // 2. Screenshot failure: game save still succeeds and stores results
      captureError = new Error('Browser Rendering daily limit reached');
      const captureFailRes = await testWorker.fetch(
        apiRequest('/api/admin/games/2', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: { results: [{ teamId: team.id, placement: 2, kills: 3 }] },
        }),
        env
      );
      assert.equal(captureFailRes.status, 200);
      assert.deepEqual(await captureFailRes.json(), {
        ok: true,
        game: 2,
        saved: 1,
        standingsPosted: false,
        standingsError: 'Browser Rendering daily limit reached',
      });

      // 3. Discord upload failure: game save still succeeds and reports Discord error
      captureError = null;
      discordPostFail = true;
      const discordFailRes = await testWorker.fetch(
        apiRequest('/api/admin/games/3', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: { results: [{ teamId: team.id, placement: 3, kills: 2 }] },
        }),
        env
      );
      assert.equal(discordFailRes.status, 200);
      const discordFailBody = await discordFailRes.json();
      assert.equal(discordFailBody.ok, true);
      assert.equal(discordFailBody.game, 3);
      assert.equal(discordFailBody.saved, 1);
      assert.equal(discordFailBody.standingsPosted, false);
      assert.match(discordFailBody.standingsError, /500/);

      // Verify all three games were persisted in D1 despite failures on games 2 & 3
      const lb = await (await testWorker.fetch(apiRequest('/api/leaderboard'), env)).json();
      assert.equal(lb.leaderboard[0].games.length, 3);
    });
  } finally {
    d1.close();
  }
});

test('PUT /api/admin/games/6 validates winnerSkins and mvp, verifies outfits before saving, and posts standings, champion, and MVP via one capture call', async () => {
  const d1 = createFakeD1();
  const fakeBrowser = { kind: 'fake-browser-binding' };
  const env = { ...makeEnv(d1), BROWSER: fakeBrowser };
  const standingsPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 1, 1]);
  const winnerCardPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 2, 2, 2]);
  const mvpCardPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 3, 3, 3]);
  const captureCalls = [];
  let captureError = null;
  let failPostPredicate = null;
  let outfitError = false;

  const testWorker = createWorker({
    captureScreenshots: async (browserBinding, siteUrl, opts = {}) => {
      const cards = opts.cards ?? [];
      captureCalls.push({ browserBinding, siteUrl, cards });
      if (captureError) throw captureError;
      const cardPngs = [winnerCardPng, mvpCardPng].slice(0, cards.length);
      return {
        standings: standingsPng,
        cards: cardPngs,
      };
    },
  });

  let announcementsPostAttempt = 0;
  const { stubFetch, postedMessages, outfitCalls } = createDiscordFetchStub({
    members: [
      { id: '901', username: 'reef_p1' },
      { id: '902', username: 'reef_p2' },
      { id: '903', username: 'slayer_p1' },
      { id: '904', username: 'slayer_p2' },
      { id: '905', username: 'wave_p1' },
      { id: '906', username: 'wave_p2' },
      { id: '907', username: 'bench_p1' },
      { id: '908', username: 'bench_p2' },
    ],
    outfits: [
      { name: 'Peely', featured: 'https://fortnite-api.com/images/peely.png' },
      { name: 'Jonesy The First', icon: 'https://fortnite-api.com/images/jonesy-icon.png' },
      { name: 'Fishstick', featured: 'https://fortnite-api.com/images/fishstick.png' },
    ],
    onOutfitLookup: () => {
      if (outfitError) {
        return new Response('Cosmetics outage', { status: 500 });
      }
      return null;
    },
    onPostMessage: (channelId) => {
      if (channelId === ANNOUNCEMENTS_CHANNEL_ID) {
        announcementsPostAttempt += 1;
      }
      if (failPostPredicate && failPostPredicate(channelId, announcementsPostAttempt)) {
        return new Response('Channel post error', { status: 500 });
      }
      return null;
    },
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const regTeam = async (teamName, p1, p2, d1u, d2u) => {
        const res = await testWorker.fetch(
          apiRequest('/api/register', {
            method: 'POST',
            body: { teamName, player1: p1, player2: p2, discord1: d1u, discord2: d2u },
          }),
          env
        );
        assert.equal(res.status, 201);
        return (await res.json()).team;
      };

      const t1 = await regTeam('Reef Raiders', 'ReefOne', 'ReefTwo', 'reef_p1', 'reef_p2');
      const t2 = await regTeam('Frag Squad', 'FragOne', 'FragTwo', 'slayer_p1', 'slayer_p2');
      const t3 = await regTeam('Wave Runners', 'WaveOne', 'WaveTwo', 'wave_p1', 'wave_p2');
      // 4th team registered but plays 0 games -> should not count toward teamsWithResults
      await regTeam('No Show Duo', 'BenchOne', 'BenchTwo', 'bench_p1', 'bench_p2');

      // 1. Missing winnerSkins or mvp on final game -> 400 and nothing saved
      for (const badBody of [
        { results: [{ teamId: t1.id, placement: 1, kills: 4 }] },
        {
          results: [{ teamId: t1.id, placement: 1, kills: 4 }],
          winnerSkins: ['Peely', 'Jonesy The First'],
        },
        {
          results: [{ teamId: t1.id, placement: 1, kills: 4 }],
          winnerSkins: ['Peely', 'Jonesy The First'],
          mvp: { teamId: 9999, player: 1, skin: 'Fishstick' },
        },
        {
          results: [{ teamId: t1.id, placement: 1, kills: 4 }],
          winnerSkins: ['Peely', 'Jonesy The First'],
          mvp: { teamId: t2.id, player: 3, skin: 'Fishstick' },
        },
      ]) {
        const res = await testWorker.fetch(
          apiRequest('/api/admin/games/6', {
            method: 'PUT',
            token: 'test-admin-secret',
            body: badBody,
          }),
          env
        );
        assert.equal(res.status, 400);
      }
      assert.equal(captureCalls.length, 0);
      assert.equal(postedMessages.length, 0);
      let adminData = await (
        await testWorker.fetch(apiRequest('/api/admin/teams', { token: 'test-admin-secret' }), env)
      ).json();
      assert.equal(adminData.results.length, 0);

      // 2a. Unknown winner skin -> 400 `Skin "X" not found` and nothing saved
      const unknownSkinRes = await testWorker.fetch(
        apiRequest('/api/admin/games/6', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: {
            results: [{ teamId: t1.id, placement: 1, kills: 4 }],
            winnerSkins: ['Peely', 'FakeOutfit999'],
            mvp: { teamId: t2.id, player: 2, skin: 'Fishstick' },
          },
        }),
        env
      );
      assert.equal(unknownSkinRes.status, 400);
      assert.deepEqual(await unknownSkinRes.json(), {
        error: 'Skin "FakeOutfit999" not found',
      });
      assert.equal(captureCalls.length, 0);
      assert.equal(postedMessages.length, 0);

      // 2b. Unknown MVP skin -> 400 `Skin "X" not found` and nothing saved
      const unknownMvpSkinRes = await testWorker.fetch(
        apiRequest('/api/admin/games/6', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: {
            results: [{ teamId: t1.id, placement: 1, kills: 4 }],
            winnerSkins: ['Peely', 'Jonesy The First'],
            mvp: { teamId: t2.id, player: 2, skin: 'NoSuchMvpSkin' },
          },
        }),
        env
      );
      assert.equal(unknownMvpSkinRes.status, 400);
      assert.deepEqual(await unknownMvpSkinRes.json(), {
        error: 'Skin "NoSuchMvpSkin" not found',
      });
      assert.equal(captureCalls.length, 0);
      assert.equal(postedMessages.length, 0);
      adminData = await (
        await testWorker.fetch(apiRequest('/api/admin/teams', { token: 'test-admin-secret' }), env)
      ).json();
      assert.equal(adminData.results.length, 0);

      // 3. Cosmetic API 500 -> 503 and nothing saved
      outfitError = true;
      const errSkinRes = await testWorker.fetch(
        apiRequest('/api/admin/games/6', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: {
            results: [{ teamId: t1.id, placement: 1, kills: 4 }],
            winnerSkins: ['Peely', 'Jonesy The First'],
            mvp: { teamId: t2.id, player: 2, skin: 'Fishstick' },
          },
        }),
        env
      );
      assert.equal(errSkinRes.status, 503);
      outfitError = false;
      adminData = await (
        await testWorker.fetch(apiRequest('/api/admin/teams', { token: 'test-admin-secret' }), env)
      ).json();
      assert.equal(adminData.results.length, 0);

      // 4. Happy path on final game:
      // t1: 1st (25) + 5 kills (10) = 35 pts, 1 win, 5 kills
      // t2: 2nd (20) + 6 kills (12) = 32 pts, 0 wins, 6 kills (most eliminations!)
      // t3: 3rd (16) + 1 kill (2) = 18 pts, 0 wins, 1 kill
      const okFinalRes = await testWorker.fetch(
        apiRequest('/api/admin/games/6', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: {
            results: [
              { teamId: t1.id, placement: 1, kills: 5 },
              { teamId: t2.id, placement: 2, kills: 6 },
              { teamId: t3.id, placement: 3, kills: 1 },
            ],
            winnerSkins: ['peely', 'jonesy the first'],
            mvp: { teamId: t2.id, player: 2, skin: 'fishstick' },
          },
        }),
        env
      );
      assert.equal(okFinalRes.status, 200);
      assert.deepEqual(await okFinalRes.json(), {
        ok: true,
        game: 6,
        saved: 3,
        standingsPosted: true,
        announcementPosted: true,
        mvpPosted: true,
      });

      // Single browser capture call used for standings + winner card + MVP card
      assert.equal(captureCalls.length, 1);
      assert.equal(captureCalls[0].cards.length, 2);
      const [winnerHtml, mvpHtml] = captureCalls[0].cards;
      assert.match(winnerHtml, />WINNER</);
      assert.ok(winnerHtml.includes('Reef Raiders'));
      assert.ok(winnerHtml.includes('ReefOne'));
      assert.ok(winnerHtml.includes('ReefTwo'));
      assert.ok(winnerHtml.includes('https://fortnite-api.com/images/peely.png'));
      assert.ok(winnerHtml.includes('https://fortnite-api.com/images/jonesy-icon.png'));

      assert.match(mvpHtml, />MVP</);
      assert.match(mvpHtml, />Most Valuable Player</);
      assert.ok(mvpHtml.includes('FragTwo'));
      assert.ok(mvpHtml.includes('Frag Squad'));
      assert.ok(mvpHtml.includes('https://fortnite-api.com/images/fishstick.png'));

      // Three Discord posts: #leaderboard + #announcements (champion) + #announcements (MVP)
      assert.equal(postedMessages.length, 3);
      const lbPost = postedMessages[0];
      assert.equal(lbPost.channelId, LEADERBOARD_CHANNEL_ID);
      assert.deepEqual(lbPost.payload, {
        content: `<@&${ROLE_ID}> 📊 Standings after Game 6 of 6 — full table: ${PUBLIC_SITE_URL}/#standings`,
        allowed_mentions: { parse: ['users'], roles: [ROLE_ID] },
      });
      assert.equal(lbPost.file.name, 'standings-game-6.png');
      assert.deepEqual(lbPost.file.bytes, standingsPng);

      const annPost = postedMessages[1];
      assert.equal(annPost.channelId, ANNOUNCEMENTS_CHANNEL_ID);
      assert.equal(annPost.kind, 'multipart');
      assert.deepEqual(annPost.payload.allowed_mentions, {
        parse: ['users'],
        roles: [ROLE_ID],
      });
      assert.equal(annPost.payload.content, [
        `<@&${ROLE_ID}> 🏆 **The Kaani Cup is over — thank you all for playing!**`,
        'Huge thanks to all 3 duos who dropped in for 6 games of Reload. You made it a great night.',
        '',
        '👑 **Champions: Reef Raiders** — <@901> & <@902> · 35 pts, 1 Victory Royale, 5 eliminations',
        '🥈 Frag Squad — 32 pts',
        '🥉 Wave Runners — 18 pts',
        '🎯 Most eliminations: Frag Squad (6)',
        '',
        `Full results: ${PUBLIC_SITE_URL}/#standings`,
        'See you at the next Kaani Cup! 🎮',
      ].join('\n'));
      assert.equal(annPost.file.name, 'kaani-cup-winner.png');
      assert.equal(annPost.file.type, 'image/png');
      assert.deepEqual(annPost.file.bytes, winnerCardPng);

      const mvpPost = postedMessages[2];
      assert.equal(mvpPost.channelId, ANNOUNCEMENTS_CHANNEL_ID);
      assert.equal(mvpPost.kind, 'multipart');
      assert.deepEqual(mvpPost.payload.allowed_mentions, {
        parse: ['users'],
        roles: [ROLE_ID],
      });
      assert.equal(
        mvpPost.payload.content,
        `<@&${ROLE_ID}> ⭐ **Kaani Cup MVP: FragTwo** — <@904> from **Frag Squad**. What a performance all tournament long. GG!`
      );
      assert.equal(mvpPost.file.name, 'kaani-cup-mvp.png');
      assert.equal(mvpPost.file.type, 'image/png');
      assert.deepEqual(mvpPost.file.bytes, mvpCardPng);

      assert.ok(outfitCalls.includes('peely'));
      assert.ok(outfitCalls.includes('fishstick'));

      // 5. Partial Discord failure: #leaderboard fails, champion & MVP still post (200)
      failPostPredicate = (channelId) => channelId === LEADERBOARD_CHANNEL_ID;
      const lbFailFinalRes = await testWorker.fetch(
        apiRequest('/api/admin/games/6', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: {
            results: [{ teamId: t1.id, placement: 1, kills: 5 }],
            winnerSkins: ['Peely', 'Jonesy The First'],
            mvp: { teamId: t2.id, player: 2, skin: 'Fishstick' },
          },
        }),
        env
      );
      assert.equal(lbFailFinalRes.status, 200);
      const lbFailFinalBody = await lbFailFinalRes.json();
      assert.equal(lbFailFinalBody.standingsPosted, false);
      assert.match(lbFailFinalBody.standingsError, /500/);
      assert.equal(lbFailFinalBody.announcementPosted, true);
      assert.equal('announcementError' in lbFailFinalBody, false);
      assert.equal(lbFailFinalBody.mvpPosted, true);
      assert.equal('mvpError' in lbFailFinalBody, false);

      // 6. Partial Discord failure: MVP post fails while standings & champion succeed (200)
      announcementsPostAttempt = 0;
      failPostPredicate = (channelId, attempt) =>
        channelId === ANNOUNCEMENTS_CHANNEL_ID && attempt === 2;
      const mvpFailFinalRes = await testWorker.fetch(
        apiRequest('/api/admin/games/6', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: {
            results: [{ teamId: t1.id, placement: 1, kills: 5 }],
            winnerSkins: ['Peely', 'Jonesy The First'],
            mvp: { teamId: t2.id, player: 2, skin: 'Fishstick' },
          },
        }),
        env
      );
      assert.equal(mvpFailFinalRes.status, 200);
      const mvpFailFinalBody = await mvpFailFinalRes.json();
      assert.equal(mvpFailFinalBody.standingsPosted, true);
      assert.equal(mvpFailFinalBody.announcementPosted, true);
      assert.equal(mvpFailFinalBody.mvpPosted, false);
      assert.match(mvpFailFinalBody.mvpError, /500/);

      // 7. Capture failure on final game reports all three failures without failing the save
      failPostPredicate = null;
      captureError = new Error('Browser crashed');
      const capFailFinalRes = await testWorker.fetch(
        apiRequest('/api/admin/games/6', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: {
            results: [{ teamId: t1.id, placement: 1, kills: 5 }],
            winnerSkins: ['Peely', 'Jonesy The First'],
            mvp: { teamId: t2.id, player: 2, skin: 'Fishstick' },
          },
        }),
        env
      );
      assert.equal(capFailFinalRes.status, 200);
      assert.deepEqual(await capFailFinalRes.json(), {
        ok: true,
        game: 6,
        saved: 1,
        standingsPosted: false,
        standingsError: 'Browser crashed',
        announcementPosted: false,
        announcementError: 'Browser crashed',
        mvpPosted: false,
        mvpError: 'Browser crashed',
      });
    });
  } finally {
    d1.close();
  }
});

test('PUT /api/admin/games/6 skips 2nd/3rd lines when only one team exists and pluralizes Victory Royales', async () => {
  const d1 = createFakeD1();
  const env = { ...makeEnv(d1), BROWSER: { kind: 'fake' } };
  const fakePng = new Uint8Array([1, 2, 3]);
  const testWorker = createWorker({
    captureScreenshots: async (_b, _u, opts = {}) => ({
      standings: fakePng,
      cards: (opts.cards ?? []).map(() => fakePng),
    }),
  });
  const { stubFetch, postedMessages } = createDiscordFetchStub({
    members: [
      { id: '951', username: 'solo_p1' },
      { id: '952', username: 'solo_p2' },
    ],
  });

  try {
    await withStubbedFetch(stubFetch, async () => {
      const reg = await testWorker.fetch(
        apiRequest('/api/register', {
          method: 'POST',
          body: {
            teamName: 'Lone Champs',
            player1: 'SoloOne',
            player2: 'SoloTwo',
            discord1: 'solo_p1',
            discord2: 'solo_p2',
          },
        }),
        env
      );
      const { team } = await reg.json();

      // Save Game 1 win + Game 6 win => 2 Victory Royales
      await testWorker.fetch(
        apiRequest('/api/admin/games/1', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: { results: [{ teamId: team.id, placement: 1, kills: 3 }] },
        }),
        env
      );
      const finalRes = await testWorker.fetch(
        apiRequest('/api/admin/games/6', {
          method: 'PUT',
          token: 'test-admin-secret',
          body: {
            results: [{ teamId: team.id, placement: 1, kills: 4 }],
            winnerSkins: ['Peely', 'Aura'],
            mvp: { teamId: team.id, player: 1, skin: 'Fishstick' },
          },
        }),
        env
      );
      assert.equal(finalRes.status, 200);

      const annPost = postedMessages.at(-2);
      assert.equal(annPost.channelId, ANNOUNCEMENTS_CHANNEL_ID);
      assert.doesNotMatch(annPost.payload.content, /🥈/);
      assert.doesNotMatch(annPost.payload.content, /🥉/);
      assert.match(annPost.payload.content, /2 Victory Royales, 7 eliminations/);

      const mvpPost = postedMessages.at(-1);
      assert.equal(mvpPost.channelId, ANNOUNCEMENTS_CHANNEL_ID);
      assert.equal(
        mvpPost.payload.content,
        `<@&${ROLE_ID}> ⭐ **Kaani Cup MVP: SoloOne** — <@951> from **Lone Champs**. What a performance all tournament long. GG!`
      );
    });
  } finally {
    d1.close();
  }
});

test('scheduled run renames the member, team and countdown channels', async () => {
  const calls = [];
  const stubFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method, body: init.body });
    if (String(url).includes('with_counts=true')) {
      return Response.json({ id: GUILD_ID, approximate_member_count: 42 });
    }
    return Response.json({ id: 'count-channel' });
  };

  await withStubbedFetch(stubFetch, () =>
    worker.scheduled({ cron: '*/10 * * * *' }, {
      ...makeEnv(createFakeD1()),
      DISCORD_MEMBER_COUNT_CHANNEL_ID: 'count-channel',
      DISCORD_TEAM_COUNT_CHANNEL_ID: 'team-channel',
      DISCORD_COUNTDOWN_CHANNEL_ID: 'countdown-channel',
      TOURNAMENT_DATE: '2999-01-01',
    })
  );

  const renames = calls.filter((c) => c.method === 'PATCH').map((c) => [c.url.split('/').at(-1), JSON.parse(c.body).name]);
  assert.deepEqual(renames.slice(0, 2), [['count-channel', '👥 Members: 42'], ['team-channel', '🏆 Teams: 0/20']]);
  assert.deepEqual(renames[2][0], 'countdown-channel');
  assert.match(renames[2][1], /^⏳ Starts in \d+ days$/);
});

test('countdown counts Maldives calendar days', () => {
  // 18:59 UTC on the 12th is 23:59 on the 12th in the Maldives; 19:00 UTC is already the 13th.
  assert.equal(countdownChannelName('2026-12-18', Date.parse('2026-12-12T18:59:00Z')), '⏳ Starts in 6 days');
  assert.equal(countdownChannelName('2026-12-18', Date.parse('2026-12-12T19:00:00Z')), '⏳ Starts in 5 days');
  assert.equal(countdownChannelName('2026-12-18', Date.parse('2026-12-17T12:00:00Z')), '⏳ Starts tomorrow');
  assert.equal(countdownChannelName('2026-12-18', Date.parse('2026-12-17T19:00:00Z')), '🔴 Tournament day!');
  assert.equal(countdownChannelName('2026-12-18', Date.parse('2026-12-18T19:00:00Z')), '🏁 Tournament over');
});
