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

test('postMessage posts JSON to channel with allowed_mentions restricted to Participant role', async () => {
  const calls = [];
  const discord = createDiscord({
    token: 'bot-secret-token',
    guildId: '123',
    roleId: '456',
    fetch: async (url, init) => {
      calls.push({ url, init });
      return jsonRes(200, { id: 'msg-1' });
    },
  });

  await discord.postMessage('999', { content: '<@&456> Lobby open' });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://discord.com/api/v10/channels/999/messages');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bot bot-secret-token');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    content: '<@&456> Lobby open',
    allowed_mentions: { parse: [], roles: ['456'] },
  });
});

test('postImage posts multipart FormData with payload_json and files[0] PNG', async () => {
  const calls = [];
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const discord = createDiscord({
    token: 'bot-secret-token',
    guildId: '123',
    roleId: '456',
    fetch: async (url, init) => {
      calls.push({ url, init });
      return jsonRes(200, { id: 'msg-2' });
    },
  });

  await discord.postImage('888', {
    content: 'Standings update',
    filename: 'standings-game-1.png',
    image: pngBytes,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://discord.com/api/v10/channels/888/messages');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bot bot-secret-token');
  assert.equal('Content-Type' in calls[0].init.headers, false);
  assert.ok(calls[0].init.body instanceof FormData);

  const payloadJson = calls[0].init.body.get('payload_json');
  assert.deepEqual(JSON.parse(payloadJson), {
    content: 'Standings update',
    allowed_mentions: { parse: ['users'], roles: ['456'] },
  });

  const file = calls[0].init.body.get('files[0]');
  assert.equal(file.name, 'standings-game-1.png');
  assert.equal(file.type, 'image/png');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), pngBytes);
});

test('postMessage and postImage throw DiscordError on missing channel or API errors', async () => {
  const discord = createDiscord({
    token: 'tok',
    guildId: '123',
    roleId: '456',
    fetch: async () => new Response('Forbidden', { status: 403 }),
  });

  await assert.rejects(
    () => discord.postMessage('', { content: 'hi' }),
    (err) => err instanceof DiscordError && err.status === 500
  );
  await assert.rejects(
    () => discord.postImage('', { content: 'hi', filename: 'a.png', image: new Uint8Array([1]) }),
    (err) => err instanceof DiscordError && err.status === 500
  );
  await assert.rejects(
    () => discord.postMessage('999', { content: 'hi' }),
    (err) => err instanceof DiscordError && err.status === 403
  );
  await assert.rejects(
    () => discord.postImage('999', { content: 'hi', filename: 'a.png', image: new Uint8Array([1]) }),
    (err) => err instanceof DiscordError && err.status === 403
  );
});
