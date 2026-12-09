import assert from 'node:assert/strict';
import test from 'node:test';

import { createDiscord, DiscordError } from '../src/discord.js';

function jsonRes(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('findMember matches exact username over prefix results and sends Bot auth header', async () => {
  const calls = [];
  const discord = createDiscord({
    token: 'bot-secret-token',
    guildId: '1566742218893566064',
    roleId: '999888777',
    fetch: async (url, init) => {
      calls.push({ url, init });
      return jsonRes(200, [
        { user: { id: '1', username: 'falcon_lead' } },
        { user: { id: '2', username: 'falcon' } },
        { user: { id: '3', username: 'falcon2' } },
      ]);
    },
  });

  const member = await discord.findMember('falcon');
  assert.deepEqual(member, { id: '2', username: 'falcon' });
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'https://discord.com/api/v10/guilds/1566742218893566064/members/search?query=falcon&limit=100'
  );
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers.Authorization, 'Bot bot-secret-token');
});

test('findMember returns null when only prefix matches exist', async () => {
  const discord = createDiscord({
    token: 'bot-secret-token',
    guildId: '1566742218893566064',
    roleId: '999888777',
    fetch: async () =>
      jsonRes(200, [
        { user: { id: '1', username: 'falcon_lead' } },
        { user: { id: '3', username: 'falcon2' } },
      ]),
  });

  const member = await discord.findMember('falcon');
  assert.equal(member, null);
});

test('addRole sends PUT and removeRole treats 404 as already done', async () => {
  const calls = [];
  const discord = createDiscord({
    token: 'bot-secret-token',
    guildId: '123',
    roleId: '456',
    fetch: async (url, init) => {
      calls.push({ url, method: init.method, auth: init.headers.Authorization });
      if (init.method === 'PUT') {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/members/left_user/')) {
        return jsonRes(404, { code: 10007, message: 'Unknown Member' });
      }
      return new Response(null, { status: 204 });
    },
  });

  await discord.addRole('user_1');
  await discord.removeRole('user_1');
  await discord.removeRole('left_user');

  assert.deepEqual(calls, [
    {
      url: 'https://discord.com/api/v10/guilds/123/members/user_1/roles/456',
      method: 'PUT',
      auth: 'Bot bot-secret-token',
    },
    {
      url: 'https://discord.com/api/v10/guilds/123/members/user_1/roles/456',
      method: 'DELETE',
      auth: 'Bot bot-secret-token',
    },
    {
      url: 'https://discord.com/api/v10/guilds/123/members/left_user/roles/456',
      method: 'DELETE',
      auth: 'Bot bot-secret-token',
    },
  ]);
});

test('Discord API error statuses throw DiscordError carrying status', async () => {
  for (const status of [401, 403, 429, 500]) {
    const discord = createDiscord({
      token: 'tok',
      guildId: '123',
      roleId: '456',
      fetch: async () => new Response(`err-${status}`, { status }),
    });

    await assert.rejects(
      () => discord.findMember('alice'),
      (err) => err instanceof DiscordError && err.status === status
    );
    await assert.rejects(
      () => discord.addRole('u1'),
      (err) => err instanceof DiscordError && err.status === status
    );
    await assert.rejects(
      () => discord.removeRole('u1'),
      (err) => err instanceof DiscordError && err.status === status
    );
  }
});

test('missing bot configuration throws DiscordError rather than passing silently', async () => {
  const discord = createDiscord({
    token: '',
    guildId: '123',
    roleId: '456',
    fetch: async () => {
      throw new Error('fetch should not be called');
    },
  });

  await assert.rejects(
    () => discord.findMember('alice'),
    (err) => err instanceof DiscordError && err.status === 500
  );
});
