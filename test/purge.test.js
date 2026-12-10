import assert from 'node:assert/strict';
import test from 'node:test';

import { createDiscord } from '../src/discord.js';
import { canPurge, handlePurgeCommand, selectPurgeIds } from '../src/purge.js';

const DISCORD_EPOCH_MS = 1420070400000;
const NOW = Date.UTC(2026, 11, 18);
const DAY = 24 * 60 * 60 * 1000;

function idAt(ms) {
  return String(BigInt(ms - DISCORD_EPOCH_MS) << 22n);
}

const messages = [
  { id: idAt(NOW - 1000), author: { id: 'a' } },
  { id: idAt(NOW - 2000), author: { id: 'b' } },
  { id: idAt(NOW - 3000), author: { id: 'a' } },
  { id: idAt(NOW - 15 * DAY), author: { id: 'a' } },
];

test('selectPurgeIds takes the newest messages up to the amount, skipping ones too old to bulk-delete', () => {
  assert.deepEqual(selectPurgeIds(messages, { amount: 2, now: NOW }), [messages[0].id, messages[1].id]);
  assert.deepEqual(selectPurgeIds(messages, { amount: 10, now: NOW }).length, 3);
});

test('selectPurgeIds can limit to one member', () => {
  assert.deepEqual(selectPurgeIds(messages, { amount: 10, userId: 'a', now: NOW }), [
    messages[0].id,
    messages[2].id,
  ]);
});

test('canPurge requires Manage Messages or Administrator', () => {
  assert.equal(canPurge(String(1n << 13n)), true);
  assert.equal(canPurge('8'), true);
  assert.equal(canPurge('2048'), false);
  assert.equal(canPurge(undefined), false);
});

test('purge refuses members without permission and defers for moderators', () => {
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const refused = handlePurgeCommand({ member: { permissions: '0' } }, { discord: {}, ctx });
  assert.equal(refused.type, 4);
  assert.equal(pending.length, 0);
});

test('purge deletes the selected messages and reports the count', async () => {
  const calls = [];
  const discord = {
    listMessages: async () => messages,
    deleteMessages: async (channelId, ids) => calls.push({ channelId, ids }),
    editInteractionResponse: async (appId, token, payload) => calls.push(payload),
  };
  const pending = [];
  const res = handlePurgeCommand(
    {
      member: { permissions: '8' },
      channel_id: 'chan',
      application_id: 'app',
      token: 'tok',
      data: { options: [{ name: 'amount', value: 2 }] },
    },
    { discord, ctx: { waitUntil: (p) => pending.push(p) } }
  );
  assert.equal(res.type, 5);
  await Promise.all(pending);
  assert.deepEqual(calls[0], { channelId: 'chan', ids: [messages[0].id, messages[1].id] });
  assert.equal(calls[1].content, '🧹 Deleted 2 messages.');
});

test('deleteMessages uses single delete for one message and bulk delete for several', async () => {
  const requests = [];
  const discord = createDiscord({
    token: 't',
    guildId: 'g',
    roleId: 'r',
    fetch: async (url, init) => {
      requests.push({ url: String(url), method: init.method, body: init.body });
      return new Response(null, { status: 204 });
    },
  });
  await discord.deleteMessages('chan', ['1']);
  await discord.deleteMessages('chan', ['1', '2']);
  await discord.deleteMessages('chan', []);
  assert.equal(requests.length, 2);
  assert.match(requests[0].url, /\/channels\/chan\/messages\/1$/);
  assert.equal(requests[0].method, 'DELETE');
  assert.match(requests[1].url, /\/channels\/chan\/messages\/bulk-delete$/);
  assert.deepEqual(JSON.parse(requests[1].body), { messages: ['1', '2'] });
});
