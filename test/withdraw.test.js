import assert from 'node:assert/strict';
import test from 'node:test';

import { createDb } from '../src/db.js';
import { handleWithdrawInteraction } from '../src/withdraw.js';
import { createFakeD1 } from './helpers/d1.js';

function setup() {
  const d1 = createFakeD1();
  const db = createDb(d1);
  const calls = { added: [], removed: [], posted: [], replies: [] };
  const role = (reserve) => (reserve ? 'reserve' : 'participant');
  const discord = {
    addRole: async (id, { reserve = false } = {}) => calls.added.push(`${id}:${role(reserve)}`),
    removeRole: async (id, { reserve = false } = {}) => calls.removed.push(`${id}:${role(reserve)}`),
    postMessage: async (channelId, payload) => calls.posted.push({ channelId, payload }),
    editInteractionResponse: async (_app, _token, payload) => calls.replies.push(payload),
  };
  async function run(interaction) {
    let work;
    const response = handleWithdrawInteraction(interaction, {
      discord,
      db,
      env: { DISCORD_TICKET_LOGS_CHANNEL_ID: 'logs', DISCORD_LOBBY_CHANNEL_ID: 'lobby' },
      ctx: { waitUntil: (p) => (work = p) },
    });
    assert.equal(response.type, 5);
    await work;
    return calls.replies.at(-1);
  }
  return { d1, db, calls, run };
}

const command = (userId) => ({ type: 2, data: { name: 'withdraw' }, member: { user: { id: userId } } });
const button = (userId, customId) => ({ type: 3, data: { custom_id: customId }, member: { user: { id: userId } } });

test('/withdraw confirms, then removes only the caller\'s own team', async () => {
  const { d1, db, calls, run } = setup();
  try {
    await db.addTeam({ name: 'Alpha', player1: 'A1', player2: 'A2', discord1: 'a1', discord1Id: '11', discord2: null, discord2Id: null });
    await db.addTeam({ name: 'Bravo', player1: 'B1', player2: 'B2', discord1: 'b1', discord1Id: '21', discord2: 'b2', discord2Id: '22' });

    assert.match((await run(command('99'))).content, /not on a registered team/);

    const prompt = await run(command('11'));
    assert.match(prompt.content, /\*\*Alpha\*\*/);
    const customId = prompt.components[0].components[0].custom_id;

    // A button for another team (or a stale one) does nothing.
    assert.match((await run(button('11', 'withdraw:confirm:999'))).content, /out of date/);
    assert.equal((await db.listTeams()).length, 2);

    assert.match((await run(button('11', customId))).content, /Alpha\*\* has been withdrawn/);
    assert.deepEqual((await db.listTeams()).map((t) => t.name), ['Bravo']);
    assert.deepEqual(calls.removed, ['11:participant']);
    assert.equal(calls.posted[0].channelId, 'logs');
  } finally {
    d1.close();
  }
});

test('/withdraw is refused once results have been saved', async () => {
  const { d1, db, calls, run } = setup();
  try {
    const team = await db.addTeam({ name: 'Alpha', player1: 'A1', player2: 'A2', discord1: 'a1', discord1Id: '11', discord2: null, discord2Id: null });
    await db.replaceGameResults(1, [{ teamId: team.id, placement: 1, kills: 0 }]);

    assert.match((await run(button('11', `withdraw:confirm:${team.id}`))).content, /tournament has started/);
    assert.equal((await db.listTeams()).length, 1);
    assert.deepEqual(calls.removed, []);
  } finally {
    d1.close();
  }
});

test('a freed slot goes to the first duo on the waitlist, and a reserve can leave the waitlist', async () => {
  const { d1, db, calls, run } = setup();
  try {
    await db.addTeam({ name: 'Alpha', player1: 'A1', player2: 'A2', discord1: 'a1', discord1Id: '11', discord2: null, discord2Id: null });
    await db.addTeam({ name: 'Bravo', player1: 'B1', player2: 'B2', discord1: 'b1', discord1Id: '21', discord2: 'b2', discord2Id: '22', reserve: true });
    const charlie = await db.addTeam({ name: 'Charlie', player1: 'C1', player2: 'C2', discord1: 'c1', discord1Id: '31', discord2: null, discord2Id: null, reserve: true });

    const confirmAlpha = (await run(command('11'))).components[0].components[0].custom_id;
    await run(button('11', confirmAlpha));

    assert.deepEqual((await db.listTeams()).map((t) => t.name), ['Bravo']);
    assert.deepEqual((await db.listReserves()).map((t) => t.name), ['Charlie']);
    assert.deepEqual(calls.added, ['21:participant', '22:participant']);
    assert.deepEqual(calls.removed, ['11:participant', '21:reserve', '22:reserve']);
    const promotion = calls.posted.find((p) => p.channelId === 'lobby');
    assert.match(promotion.payload.content, /<@21> <@22>.*\*\*Bravo\*\* is off the waitlist/);

    // Leaving the waitlist promotes nobody.
    await run(button('31', `withdraw:confirm:${charlie.id}`));
    assert.deepEqual(await db.listReserves(), []);
    assert.deepEqual(calls.removed.at(-1), '31:reserve');
    assert.equal(calls.added.length, 2);
  } finally {
    d1.close();
  }
});
