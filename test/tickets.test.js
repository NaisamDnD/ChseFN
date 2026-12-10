import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildTicketChannelName,
  buildTicketPanelPayload,
  buildTicketPermissionOverwrites,
  buildTranscriptText,
  canCloseTicket,
  parseTicketOwner,
  parseTicketReason,
} from '../src/tickets.js';
import worker from '../src/worker.js';

const GUILD_ID = '1566742218893566064';
const PARTICIPANT_ROLE_ID = '777888999';
const STAFF_ROLE_ID = '111222333444';
const CATEGORY_ID = '555666777888';
const LOGS_CHANNEL_ID = '999000111222';
const SUPPORT_CHANNEL_ID = '333444555666';
const APP_ID = '888999000111';

const textEncoder = new TextEncoder();

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function generateEd25519Keypair() {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ]);
  const rawPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return {
    privateKey: pair.privateKey,
    publicKeyHex: bytesToHex(rawPublic),
  };
}

async function signedInteractionRequest(
  body,
  privateKey,
  { timestamp = '1700000000', rawBodyOverride } = {}
) {
  const signedBody = typeof body === 'string' ? body : JSON.stringify(body);
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      'Ed25519',
      privateKey,
      textEncoder.encode(timestamp + signedBody)
    )
  );
  return new Request('http://localhost:8787/api/discord/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Signature-Ed25519': bytesToHex(sig),
      'X-Signature-Timestamp': timestamp,
    },
    body: rawBodyOverride ?? signedBody,
  });
}

function makeEnv(publicKeyHex, overrides = {}) {
  return {
    ADMIN_PASSWORD: 'test-admin-secret',
    DISCORD_BOT_TOKEN: 'test-bot-token',
    DISCORD_GUILD_ID: GUILD_ID,
    DISCORD_PARTICIPANT_ROLE_ID: PARTICIPANT_ROLE_ID,
    DISCORD_PUBLIC_KEY: publicKeyHex,
    DISCORD_STAFF_ROLE_ID: STAFF_ROLE_ID,
    DISCORD_TICKETS_CATEGORY_ID: CATEGORY_ID,
    DISCORD_TICKET_LOGS_CHANNEL_ID: LOGS_CHANNEL_ID,
    DISCORD_SUPPORT_CHANNEL_ID: SUPPORT_CHANNEL_ID,
    ...overrides,
  };
}

function makeCtx() {
  const promises = [];
  return {
    ctx: {
      waitUntil(promise) {
        promises.push(promise);
      },
    },
    async flush() {
      await Promise.all(promises);
    },
  };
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

test('pure helpers sanitize names, parse owner/reason, build overwrites, and format transcripts', () => {
  assert.equal(
    buildTicketChannelName('registration', 'Desert_Falcon! 99'),
    'ticket-registration-desert-falcon-99'
  );
  assert.equal(buildTicketChannelName('other', 'صقر'), 'ticket-other-user');
  const longName = buildTicketChannelName('match', 'a'.repeat(120));
  assert.ok(longName.length <= 90);
  assert.match(longName, /^[a-z0-9-]+$/);

  assert.equal(parseTicketOwner('Registration help ticket · owner:424242'), '424242');
  assert.equal(parseTicketReason('Registration help ticket · owner:424242'), 'Registration help');
  assert.equal(parseTicketOwner('No owner here'), null);

  const overwrites = buildTicketPermissionOverwrites({
    guildId: GUILD_ID,
    userId: '101',
    staffRoleId: STAFF_ROLE_ID,
  });
  assert.deepEqual(overwrites, [
    { id: GUILD_ID, type: 0, allow: '0', deny: '1024' },
    { id: '101', type: 1, allow: '117760', deny: '0' },
    { id: STAFF_ROLE_ID, type: 0, allow: '117760', deny: '0' },
  ]);

  assert.equal(
    canCloseTicket({
      userId: '101',
      member: { roles: [], permissions: '0' },
      channelTopic: 'Other ticket · owner:101',
      staffRoleId: STAFF_ROLE_ID,
    }),
    true
  );
  assert.equal(
    canCloseTicket({
      userId: '999',
      member: { roles: [STAFF_ROLE_ID], permissions: '0' },
      channelTopic: 'Other ticket · owner:101',
      staffRoleId: STAFF_ROLE_ID,
    }),
    true
  );
  assert.equal(
    canCloseTicket({
      userId: '999',
      member: { roles: [], permissions: String((1n << 40n) | 8n) },
      channelTopic: 'Other ticket · owner:101',
      staffRoleId: STAFF_ROLE_ID,
    }),
    true
  );
  assert.equal(
    canCloseTicket({
      userId: '999',
      member: { roles: ['other-role'], permissions: '1024' },
      channelTopic: 'Other ticket · owner:101',
      staffRoleId: STAFF_ROLE_ID,
    }),
    false
  );

  // Discord returns newest-first; transcript should be oldest-first with attachments & embed titles
  const transcript = buildTranscriptText([
    {
      id: '3',
      timestamp: '2026-04-01T12:02:00.000Z',
      author: { username: 'staff_mod' },
      content: 'Resolved!',
      attachments: [{ url: 'https://cdn.discordapp.com/proof.png' }],
      embeds: [],
    },
    {
      id: '2',
      timestamp: '2026-04-01T12:01:00.000Z',
      author: { username: 'alice' },
      content: 'Cannot register my duo',
      attachments: [],
      embeds: [],
    },
    {
      id: '1',
      timestamp: '2026-04-01T12:00:00.000Z',
      author: { username: 'Kaani Bot' },
      content: '<@101> <@&111222333444>',
      attachments: [],
      embeds: [{ title: 'Registration help' }],
    },
  ]);

  assert.equal(
    transcript,
    [
      '[2026-04-01T12:00:00.000Z] Kaani Bot: <@101> <@&111222333444> [embed: Registration help]',
      '[2026-04-01T12:01:00.000Z] alice: Cannot register my duo',
      '[2026-04-01T12:02:00.000Z] staff_mod: Resolved! [attachment: https://cdn.discordapp.com/proof.png]',
    ].join('\n')
  );
});

test('POST /api/discord/interactions verifies Ed25519 signature, rejects tampered body with 401, and answers PING', async () => {
  const { privateKey, publicKeyHex } = await generateEd25519Keypair();
  const env = makeEnv(publicKeyHex);

  // Valid PING
  const pingReq = await signedInteractionRequest({ type: 1 }, privateKey);
  const pingRes = await worker.fetch(pingReq, env);
  assert.equal(pingRes.status, 200);
  assert.deepEqual(await pingRes.json(), { type: 1 });

  // Tampered body -> 401
  const tamperedReq = await signedInteractionRequest({ type: 1 }, privateKey, {
    rawBodyOverride: JSON.stringify({ type: 1, extra: 'tampered' }),
  });
  const tamperedRes = await worker.fetch(tamperedReq, env);
  assert.equal(tamperedRes.status, 401);

  // Missing headers -> 401
  const unsignedRes = await worker.fetch(
    new Request('http://localhost:8787/api/discord/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 1 }),
    }),
    env
  );
  assert.equal(unsignedRes.status, 401);
});

test('POST /api/admin/ticket-panel requires admin auth and posts panel to support channel', async () => {
  const env = makeEnv('');
  const posted = [];
  let failDiscord = false;

  const stubFetch = async (url, init) => {
    if (failDiscord) return new Response('Discord error', { status: 500 });
    posted.push({ url, method: init.method, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: 'panel-msg-1' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  await withStubbedFetch(stubFetch, async () => {
    const unauth = await worker.fetch(
      new Request('http://localhost:8787/api/admin/ticket-panel', { method: 'POST' }),
      env
    );
    assert.equal(unauth.status, 401);

    const wrongMethod = await worker.fetch(
      new Request('http://localhost:8787/api/admin/ticket-panel', {
        method: 'GET',
        headers: { Authorization: 'Bearer test-admin-secret' },
      }),
      env
    );
    assert.equal(wrongMethod.status, 405);

    const ok = await worker.fetch(
      new Request('http://localhost:8787/api/admin/ticket-panel', {
        method: 'POST',
        headers: { Authorization: 'Bearer test-admin-secret' },
      }),
      env
    );
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true });

    assert.equal(posted.length, 1);
    assert.equal(
      posted[0].url,
      `https://discord.com/api/v10/channels/${SUPPORT_CHANNEL_ID}/messages`
    );
    assert.deepEqual(posted[0].body, buildTicketPanelPayload());
    assert.equal(posted[0].body.embeds[0].title, '🎫 Need help? Open a ticket');
    const select = posted[0].body.components[0].components[0];
    assert.equal(select.custom_id, 'ticket:open');
    assert.equal(select.placeholder, 'Choose a reason…');
    assert.deepEqual(select.options, [
      { value: 'registration', label: 'Registration help' },
      { value: 'match', label: 'Match issue / dispute' },
      { value: 'report', label: 'Report a player' },
      { value: 'other', label: 'Other' },
    ]);

    failDiscord = true;
    const failed = await worker.fetch(
      new Request('http://localhost:8787/api/admin/ticket-panel', {
        method: 'POST',
        headers: { Authorization: 'Bearer test-admin-secret' },
      }),
      env
    );
    assert.equal(failed.status, 503);
  });
});

test('ticket:open creates channel with overwrites/name/topic, posts welcome, and short-circuits existing tickets', async () => {
  const { privateKey, publicKeyHex } = await generateEd25519Keypair();
  const env = makeEnv(publicKeyHex);

  const existingChannels = [];
  const createdChannels = [];
  const postedMessages = [];
  const editedResponses = [];

  const stubFetch = async (url, init = {}) => {
    const parsed = new URL(url);

    if (
      parsed.pathname === `/api/v10/guilds/${GUILD_ID}/channels` &&
      init.method === 'GET'
    ) {
      assert.equal(init.headers.Authorization, 'Bot test-bot-token');
      return new Response(JSON.stringify(existingChannels), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (
      parsed.pathname === `/api/v10/guilds/${GUILD_ID}/channels` &&
      init.method === 'POST'
    ) {
      const payload = JSON.parse(init.body);
      const created = { id: 'ticket-chan-42', ...payload };
      createdChannels.push(payload);
      existingChannels.push(created);
      return new Response(JSON.stringify(created), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const msgMatch = parsed.pathname.match(/^\/api\/v10\/channels\/([^/]+)\/messages$/);
    if (msgMatch && init.method === 'POST') {
      postedMessages.push({
        channelId: msgMatch[1],
        payload: JSON.parse(init.body),
      });
      return new Response(JSON.stringify({ id: 'welcome-msg-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const hookMatch = parsed.pathname.match(
      /^\/api\/v10\/webhooks\/([^/]+)\/([^/]+)\/messages\/@original$/
    );
    if (hookMatch && init.method === 'PATCH') {
      editedResponses.push({
        applicationId: hookMatch[1],
        token: hookMatch[2],
        payload: JSON.parse(init.body),
      });
      return new Response(JSON.stringify({ id: 'orig-msg' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch: ${init.method} ${url}`);
  };

  await withStubbedFetch(stubFetch, async () => {
    // 1. First open creates channel and posts welcome
    const { ctx: ctx1, flush: flush1 } = makeCtx();
    const openPayload = {
      type: 3,
      application_id: APP_ID,
      token: 'inter-tok-1',
      guild_id: GUILD_ID,
      member: {
        user: { id: '2020', username: 'Desert_Falcon!' },
        roles: [],
        permissions: '0',
      },
      data: {
        custom_id: 'ticket:open',
        component_type: 3,
        values: ['match'],
      },
    };

    const res1 = await worker.fetch(
      await signedInteractionRequest(openPayload, privateKey),
      env,
      ctx1
    );
    assert.equal(res1.status, 200);
    assert.deepEqual(await res1.json(), { type: 5, data: { flags: 64 } });

    await flush1();

    assert.equal(createdChannels.length, 1);
    assert.deepEqual(createdChannels[0], {
      name: 'ticket-match-desert-falcon',
      type: 0,
      parent_id: CATEGORY_ID,
      topic: 'Match issue / dispute ticket · owner:2020',
      permission_overwrites: [
        { id: GUILD_ID, type: 0, allow: '0', deny: '1024' },
        { id: '2020', type: 1, allow: '117760', deny: '0' },
        { id: STAFF_ROLE_ID, type: 0, allow: '117760', deny: '0' },
      ],
    });

    assert.equal(postedMessages.length, 1);
    assert.equal(postedMessages[0].channelId, 'ticket-chan-42');
    assert.equal(postedMessages[0].payload.content, `<@2020> <@&${STAFF_ROLE_ID}>`);
    assert.equal(postedMessages[0].payload.embeds[0].title, 'Match issue / dispute');
    assert.equal(
      postedMessages[0].payload.embeds[0].description,
      "Tell us what's going on — a staff member will reply here."
    );
    assert.deepEqual(postedMessages[0].payload.components, [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 4,
            custom_id: 'ticket:close',
            label: 'Close ticket',
            emoji: { name: '🔒' },
          },
        ],
      },
    ]);
    assert.deepEqual(postedMessages[0].payload.allowed_mentions, {
      parse: [],
      users: ['2020'],
      roles: [STAFF_ROLE_ID],
    });

    assert.equal(editedResponses.length, 1);
    assert.equal(editedResponses[0].applicationId, APP_ID);
    assert.equal(editedResponses[0].token, 'inter-tok-1');
    assert.deepEqual(editedResponses[0].payload, {
      content: 'Your ticket is open: <#ticket-chan-42>',
    });

    // 2. Second open by same user short-circuits to existing ticket
    const { ctx: ctx2, flush: flush2 } = makeCtx();
    const res2 = await worker.fetch(
      await signedInteractionRequest(
        { ...openPayload, token: 'inter-tok-2', data: { ...openPayload.data, values: ['other'] } },
        privateKey
      ),
      env,
      ctx2
    );
    assert.equal(res2.status, 200);
    assert.deepEqual(await res2.json(), { type: 5, data: { flags: 64 } });

    await flush2();

    assert.equal(createdChannels.length, 1);
    assert.equal(postedMessages.length, 1);
    assert.equal(editedResponses.length, 2);
    assert.deepEqual(editedResponses[1].payload, {
      content: 'You already have an open ticket: <#ticket-chan-42>',
    });
  });
});

test('ticket:close refuses non-owner non-staff, archives paged transcript then deletes for owner, and keeps channel on transcript failure', async () => {
  const { privateKey, publicKeyHex } = await generateEd25519Keypair();
  const env = makeEnv(publicKeyHex);

  const listMessageCalls = [];
  const uploadedLogs = [];
  const deletedChannels = [];
  const editedResponses = [];
  let failLogUpload = false;

  // Build 102 messages (newest-first) to verify pagination across 2 pages (100 + 2)
  const allMessages = [];
  for (let i = 102; i >= 1; i -= 1) {
    const iso = new Date(Date.UTC(2026, 3, 1, 12, 0, i)).toISOString();
    allMessages.push({
      id: String(1000 + i),
      timestamp: iso,
      author: { username: i === 1 ? 'Kaani Bot' : 'player_one' },
      content: `Message #${i}`,
      attachments: i === 50 ? [{ url: 'https://cdn.discordapp.com/clip.mp4' }] : [],
      embeds: i === 1 ? [{ title: 'Registration help' }] : [],
    });
  }

  const stubFetch = async (url, init = {}) => {
    const parsed = new URL(url);

    const listMatch = parsed.pathname.match(/^\/api\/v10\/channels\/([^/]+)\/messages$/);
    if (listMatch && init.method === 'GET') {
      const before = parsed.searchParams.get('before');
      const limit = Number(parsed.searchParams.get('limit') || '100');
      listMessageCalls.push({ channelId: listMatch[1], limit, before });
      const startIndex = before
        ? allMessages.findIndex((m) => m.id === before) + 1
        : 0;
      const slice = startIndex > 0 || !before
        ? allMessages.slice(startIndex, startIndex + limit)
        : [];
      return new Response(JSON.stringify(slice), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (listMatch && init.method === 'POST') {
      if (failLogUpload) {
        return new Response('Logs channel unreachable', { status: 500 });
      }
      assert.ok(init.body instanceof FormData);
      const payload = JSON.parse(init.body.get('payload_json'));
      const file = init.body.get('files[0]');
      uploadedLogs.push({
        channelId: listMatch[1],
        payload,
        filename: file.name,
        contentType: file.type,
        text: await file.text(),
      });
      return new Response(JSON.stringify({ id: 'log-msg-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const deleteMatch = parsed.pathname.match(/^\/api\/v10\/channels\/([^/]+)$/);
    if (deleteMatch && init.method === 'DELETE') {
      deletedChannels.push(deleteMatch[1]);
      return new Response(null, { status: 204 });
    }

    const hookMatch = parsed.pathname.match(
      /^\/api\/v10\/webhooks\/([^/]+)\/([^/]+)\/messages\/@original$/
    );
    if (hookMatch && init.method === 'PATCH') {
      editedResponses.push({
        applicationId: hookMatch[1],
        token: hookMatch[2],
        payload: JSON.parse(init.body),
      });
      return new Response(JSON.stringify({ id: 'orig-err' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch: ${init.method} ${url}`);
  };

  const baseCloseInteraction = {
    type: 3,
    application_id: APP_ID,
    guild_id: GUILD_ID,
    channel_id: 'ticket-chan-99',
    channel: {
      id: 'ticket-chan-99',
      name: 'ticket-registration-player-one',
      topic: 'Registration help ticket · owner:3030',
    },
    data: {
      custom_id: 'ticket:close',
      component_type: 2,
    },
  };

  await withStubbedFetch(stubFetch, async () => {
    // 1. Non-owner, non-staff, non-admin is immediately refused (ephemeral) with zero Discord calls
    const { ctx: ctxDenied, flush: flushDenied } = makeCtx();
    const deniedRes = await worker.fetch(
      await signedInteractionRequest(
        {
          ...baseCloseInteraction,
          token: 'close-tok-denied',
          member: {
            user: { id: '9999', username: 'random_user' },
            roles: ['some-other-role'],
            permissions: '1024',
          },
        },
        privateKey
      ),
      env,
      ctxDenied
    );
    assert.equal(deniedRes.status, 200);
    assert.deepEqual(await deniedRes.json(), {
      type: 4,
      data: {
        content: 'Only the ticket owner or staff can close this ticket.',
        flags: 64,
      },
    });
    await flushDenied();
    assert.equal(listMessageCalls.length, 0);
    assert.equal(uploadedLogs.length, 0);
    assert.equal(deletedChannels.length, 0);

    // 2. Transcript upload failure keeps the channel and edits deferred response with error
    failLogUpload = true;
    const { ctx: ctxFail, flush: flushFail } = makeCtx();
    const failRes = await worker.fetch(
      await signedInteractionRequest(
        {
          ...baseCloseInteraction,
          token: 'close-tok-fail',
          member: {
            user: { id: '3030', username: 'player_one' },
            roles: [],
            permissions: '0',
          },
        },
        privateKey
      ),
      env,
      ctxFail
    );
    assert.equal(failRes.status, 200);
    assert.deepEqual(await failRes.json(), { type: 5 });

    await flushFail();

    assert.equal(deletedChannels.length, 0);
    assert.equal(editedResponses.length, 1);
    assert.equal(editedResponses[0].token, 'close-tok-fail');
    assert.match(editedResponses[0].payload.content, /Could not close ticket.*500/);

    // 3. Owner close succeeds: pages history, uploads oldest-first transcript, then deletes channel
    failLogUpload = false;
    listMessageCalls.length = 0;
    const { ctx: ctxOk, flush: flushOk } = makeCtx();
    const okRes = await worker.fetch(
      await signedInteractionRequest(
        {
          ...baseCloseInteraction,
          token: 'close-tok-ok',
          member: {
            user: { id: '3030', username: 'player_one' },
            roles: [],
            permissions: '0',
          },
        },
        privateKey
      ),
      env,
      ctxOk
    );
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), { type: 5 });

    await flushOk();

    assert.equal(listMessageCalls.length, 2);
    assert.deepEqual(listMessageCalls[0], {
      channelId: 'ticket-chan-99',
      limit: 100,
      before: null,
    });
    assert.deepEqual(listMessageCalls[1], {
      channelId: 'ticket-chan-99',
      limit: 100,
      before: '1003',
    });

    assert.equal(uploadedLogs.length, 1);
    assert.equal(uploadedLogs[0].channelId, LOGS_CHANNEL_ID);
    assert.equal(uploadedLogs[0].filename, 'transcript-ticket-registration-player-one.txt');
    assert.match(uploadedLogs[0].contentType, /^text\/plain/);
    assert.deepEqual(uploadedLogs[0].payload, {
      content:
        '📁 Ticket closed: **#ticket-registration-player-one** · Registration help · opened by <@3030> · closed by <@3030>',
      allowed_mentions: { parse: [] },
    });

    const lines = uploadedLogs[0].text.split('\n');
    assert.equal(lines.length, 102);
    assert.match(lines[0], /Kaani Bot: Message #1 \[embed: Registration help\]$/);
    assert.match(lines[49], /player_one: Message #50 \[attachment: https:\/\/cdn\.discordapp\.com\/clip\.mp4\]$/);
    assert.match(lines[101], /player_one: Message #102$/);

    assert.deepEqual(deletedChannels, ['ticket-chan-99']);

    // 4. Staff member closing another user's ticket logs distinct owner and closer
    uploadedLogs.length = 0;
    deletedChannels.length = 0;
    const { ctx: ctxStaff, flush: flushStaff } = makeCtx();
    const staffRes = await worker.fetch(
      await signedInteractionRequest(
        {
          ...baseCloseInteraction,
          token: 'close-tok-staff',
          member: {
            user: { id: '7777', username: 'staff_mod' },
            roles: [STAFF_ROLE_ID],
            permissions: '0',
          },
        },
        privateKey
      ),
      env,
      ctxStaff
    );
    assert.equal(staffRes.status, 200);
    assert.deepEqual(await staffRes.json(), { type: 5 });

    await flushStaff();

    assert.equal(uploadedLogs.length, 1);
    assert.deepEqual(uploadedLogs[0].payload, {
      content:
        '📁 Ticket closed: **#ticket-registration-player-one** · Registration help · opened by <@3030> · closed by <@7777>',
      allowed_mentions: { parse: [] },
    });
    assert.deepEqual(deletedChannels, ['ticket-chan-99']);
  });
});
