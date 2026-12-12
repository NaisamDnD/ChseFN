import assert from 'node:assert/strict';
import test from 'node:test';

import { buildEdit, buildNewMessage, editableParts, parseMessageLink } from '../src/bot-messages.js';

const CHANNEL = '1580181992064942200';
const GUILD = '1566742218893566064';
const roles = { participantRoleId: '555' };

test('new messages carry exactly the ping that was picked', () => {
  const plain = buildNewMessage({ channelId: CHANNEL, text: ' hi ', ping: 'none' }, roles);
  assert.deepEqual(plain.payload, { content: 'hi', allowed_mentions: { parse: [] } });

  const everyone = buildNewMessage({ channelId: CHANNEL, text: 'hi', ping: 'everyone' }, roles);
  assert.deepEqual(everyone.payload, { content: '@everyone\n\nhi', allowed_mentions: { parse: ['everyone'] } });

  // Embed pings go in the content, because mentions inside an embed never notify.
  const embed = buildNewMessage({ channelId: CHANNEL, embed: true, title: 'News', text: 'body', ping: 'participant' }, roles);
  assert.equal(embed.payload.content, '<@&555>');
  assert.deepEqual(embed.payload.allowed_mentions, { parse: [], roles: ['555'] });
  assert.equal(embed.payload.embeds[0].title, 'News');
  assert.equal(embed.payload.embeds[0].description, 'body');

  assert.equal(buildNewMessage({ channelId: CHANNEL, text: '   ' }, roles).ok, false);
  assert.equal(buildNewMessage({ channelId: 'general', text: 'hi' }, roles).ok, false);
  assert.equal(buildNewMessage({ channelId: CHANNEL, text: 'x'.repeat(2001) }, roles).ok, false);
  assert.equal(buildNewMessage({ channelId: CHANNEL, text: 'hi', ping: 'here' }, roles).ok, false);
});

test('message links must point into this server', () => {
  const link = `https://discord.com/channels/${GUILD}/${CHANNEL}/1581207569135837196`;
  assert.deepEqual(parseMessageLink(link, GUILD), { ok: true, channelId: CHANNEL, messageId: '1581207569135837196' });
  assert.equal(parseMessageLink(link.replace(GUILD, '1111111111111111111'), GUILD).ok, false);
  assert.equal(parseMessageLink('not a link', GUILD).ok, false);
});

test('editing an embed changes only its title and text and keeps everything else', () => {
  const message = {
    content: '@everyone',
    embeds: [
      { type: 'rich', title: 'Old', description: 'old text', color: 1, fields: [{ name: 'a', value: 'b' }], image: { url: 'https://x/i.png', width: 10, proxy_url: 'p' } },
      { type: 'rich', title: 'Second' },
    ],
  };
  assert.deepEqual(editableParts(message), { embed: true, title: 'Old', text: 'old text' });

  const { payload } = buildEdit(message, { title: 'New', text: 'new text' });
  assert.equal(payload.content, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(payload.embeds)), [
    { title: 'New', description: 'new text', color: 1, fields: [{ name: 'a', value: 'b' }], image: { url: 'https://x/i.png' } },
    { title: 'Second' },
  ]);

  assert.deepEqual(buildEdit({ content: 'typo', embeds: [] }, { text: 'fixed' }).payload, {
    content: 'fixed',
    allowed_mentions: { parse: [] },
  });
});
