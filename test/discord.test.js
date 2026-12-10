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

test('postMessage accepts embeds, components, and custom allowed_mentions', async () => {
  const calls = [];
  const discord = createDiscord({
    token: 'bot-secret-token',
    guildId: '123',
    roleId: '456',
    fetch: async (url, init) => {
      calls.push({ url, init });
      return jsonRes(200, { id: 'msg-3' });
    },
  });

  const msg = await discord.postMessage('999', {
    content: '<@111> <@&222>',
    embeds: [{ title: 'Help' }],
    components: [{ type: 1, components: [] }],
    allowed_mentions: { parse: [], users: ['111'], roles: ['222'] },
  });

  assert.deepEqual(msg, { id: 'msg-3' });
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    content: '<@111> <@&222>',
    embeds: [{ title: 'Help' }],
    components: [{ type: 1, components: [] }],
    allowed_mentions: { parse: [], users: ['111'], roles: ['222'] },
  });
});

test('postFile posts multipart text file with allowed_mentions', async () => {
  const calls = [];
  const discord = createDiscord({
    token: 'bot-secret-token',
    guildId: '123',
    fetch: async (url, init) => {
      calls.push({ url, init });
      return jsonRes(200, { id: 'msg-file-1' });
    },
  });

  await discord.postFile('777', {
    content: 'Transcript attached',
    filename: 'transcript-ticket.txt',
    data: 'line 1\nline 2',
    allowed_mentions: { parse: [] },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://discord.com/api/v10/channels/777/messages');
  assert.equal(calls[0].init.method, 'POST');
  assert.ok(calls[0].init.body instanceof FormData);
  assert.deepEqual(JSON.parse(calls[0].init.body.get('payload_json')), {
    content: 'Transcript attached',
    allowed_mentions: { parse: [] },
  });
  const file = calls[0].init.body.get('files[0]');
  assert.equal(file.name, 'transcript-ticket.txt');
  assert.match(file.type, /^text\/plain/);
  assert.equal(await file.text(), 'line 1\nline 2');
});

test('listChannels, createChannel, listMessages, deleteChannel, and editInteractionResponse call expected endpoints', async () => {
  const calls = [];
  const discord = createDiscord({
    token: 'bot-secret-token',
    guildId: '123',
    fetch: async (url, init) => {
      calls.push({ url, method: init.method, headers: init.headers, body: init.body });
      if (init.method === 'DELETE') return new Response(null, { status: 204 });
      if (url.endsWith('/channels') && init.method === 'GET') {
        return jsonRes(200, [{ id: 'c1', name: 'general' }]);
      }
      if (url.endsWith('/channels') && init.method === 'POST') {
        return jsonRes(201, { id: 'c2', name: 'ticket-other-alice' });
      }
      if (url.includes('/messages?')) {
        return jsonRes(200, [{ id: 'm1', content: 'hi' }]);
      }
      if (url.includes('/webhooks/')) {
        return jsonRes(200, { id: 'orig-1' });
      }
      throw new Error(`Unexpected call ${init.method} ${url}`);
    },
  });

  const channels = await discord.listChannels();
  assert.deepEqual(channels, [{ id: 'c1', name: 'general' }]);

  const created = await discord.createChannel({ name: 'ticket-other-alice', type: 0 });
  assert.deepEqual(created, { id: 'c2', name: 'ticket-other-alice' });

  const messages = await discord.listMessages('c2', { limit: 100, before: 'm9' });
  assert.deepEqual(messages, [{ id: 'm1', content: 'hi' }]);

  await discord.deleteChannel('c2');

  const edited = await discord.editInteractionResponse('app-1', 'tok-1', { content: 'Done' });
  assert.deepEqual(edited, { id: 'orig-1' });

  assert.equal(calls[0].url, 'https://discord.com/api/v10/guilds/123/channels');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[1].url, 'https://discord.com/api/v10/guilds/123/channels');
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[2].url, 'https://discord.com/api/v10/channels/c2/messages?limit=100&before=m9');
  assert.equal(calls[2].method, 'GET');
  assert.equal(calls[3].url, 'https://discord.com/api/v10/channels/c2');
  assert.equal(calls[3].method, 'DELETE');
  assert.equal(
    calls[4].url,
    'https://discord.com/api/v10/webhooks/app-1/tok-1/messages/@original'
  );
  assert.equal(calls[4].method, 'PATCH');
  assert.equal('Authorization' in calls[4].headers, false);
  assert.deepEqual(JSON.parse(calls[4].body), { content: 'Done' });
});
