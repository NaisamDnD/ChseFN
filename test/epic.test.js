import assert from 'node:assert/strict';
import test from 'node:test';

import { createEpic, EpicError } from '../src/epic.js';

function jsonRes(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('findAccount returns canonical name from 200 and sends raw Authorization header', async () => {
  const calls = [];
  const epic = createEpic({
    apiKey: 'fn-raw-api-key',
    fetch: async (url, init) => {
      calls.push({ url, init });
      return jsonRes(200, {
        status: 200,
        data: {
          account: { id: 'acc-123', name: 'DesertFalcon!' },
        },
      });
    },
  });

  const account = await epic.findAccount('  desertfalcon!  ');
  assert.deepEqual(account, {
    name: 'DesertFalcon!',
    platform: 'epic',
    id: 'acc-123',
  });
  assert.equal(calls.length, 1);

  const parsed = new URL(calls[0].url);
  assert.equal(parsed.origin + parsed.pathname, 'https://fortnite-api.com/v2/stats/br/v2');
  assert.equal(parsed.searchParams.get('name'), 'desertfalcon!');
  assert.equal(parsed.searchParams.get('accountType'), 'epic');
  assert.equal(parsed.searchParams.get('timeWindow'), 'lifetime');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers.Authorization, 'fn-raw-api-key');
});

test('findAccount treats 403 private stats as found with trimmed typed name', async () => {
  const calls = [];
  const epic = createEpic({
    apiKey: 'fn-raw-api-key',
    fetch: async (url) => {
      calls.push(new URL(url).searchParams.get('accountType'));
      return jsonRes(403, { status: 403, error: "the requested account's stats are not public" });
    },
  });

  const account = await epic.findAccount('  PrivatePlayer  ');
  assert.deepEqual(account, {
    name: 'PrivatePlayer',
    platform: 'epic',
    id: null,
  });
  assert.deepEqual(calls, ['epic']);
});

test('findAccount falls back in order epic -> psn -> xbl and stops at first found', async () => {
  const psnCalls = [];
  const epicPsn = createEpic({
    apiKey: 'fn-raw-api-key',
    fetch: async (url) => {
      const accountType = new URL(url).searchParams.get('accountType');
      psnCalls.push(accountType);
      if (accountType === 'psn') {
        return jsonRes(200, {
          status: 200,
          data: { account: { id: 'psn-1', name: 'PSN_Hero' } },
        });
      }
      return jsonRes(404, { status: 404, error: 'the requested account does not exist' });
    },
  });

  const psnAccount = await epicPsn.findAccount('psn_hero');
  assert.deepEqual(psnAccount, { name: 'PSN_Hero', platform: 'psn', id: 'psn-1' });
  assert.deepEqual(psnCalls, ['epic', 'psn']);

  const xblCalls = [];
  const epicXbl = createEpic({
    apiKey: 'fn-raw-api-key',
    fetch: async (url) => {
      const accountType = new URL(url).searchParams.get('accountType');
      xblCalls.push(accountType);
      if (accountType === 'xbl') {
        return jsonRes(403, { status: 403, error: 'private' });
      }
      return jsonRes(404, { status: 404, error: 'the requested account does not exist' });
    },
  });

  const xblAccount = await epicXbl.findAccount('XboxLegend');
  assert.deepEqual(xblAccount, { name: 'XboxLegend', platform: 'xbl', id: null });
  assert.deepEqual(xblCalls, ['epic', 'psn', 'xbl']);
});

test('findAccount returns null when all platforms return 404', async () => {
  const tried = [];
  const epic = createEpic({
    apiKey: 'fn-raw-api-key',
    fetch: async (url) => {
      tried.push(new URL(url).searchParams.get('accountType'));
      return jsonRes(404, { status: 404, error: 'the requested account does not exist' });
    },
  });

  const account = await epic.findAccount('NobodyHere999');
  assert.equal(account, null);
  assert.deepEqual(tried, ['epic', 'psn', 'xbl']);
});

test('findAccount throws EpicError with status on 401, 429, 500, and network failure', async () => {
  for (const status of [401, 429, 500, 502]) {
    const epic = createEpic({
      apiKey: 'fn-raw-api-key',
      fetch: async () => new Response(`err-${status}`, { status }),
    });

    await assert.rejects(
      () => epic.findAccount('SomePlayer'),
      (err) => err instanceof EpicError && err.status === status
    );
  }

  const failingNet = createEpic({
    apiKey: 'fn-raw-api-key',
    fetch: async () => {
      throw new Error('socket hang up');
    },
  });
  await assert.rejects(
    () => failingNet.findAccount('SomePlayer'),
    (err) => err instanceof EpicError && err.status === 0
  );
});

test('missing apiKey throws EpicError without calling fetch', async () => {
  const epic = createEpic({
    apiKey: '',
    fetch: async () => {
      throw new Error('fetch should not be called');
    },
  });

  await assert.rejects(
    () => epic.findAccount('SomePlayer'),
    (err) => err instanceof EpicError && err.status === 500
  );
});
