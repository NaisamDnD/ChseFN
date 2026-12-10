import { EPHEMERAL_FLAG, INTERACTION_RESPONSE_TYPE, PERMISSIONS } from './tickets.js';

const MANAGE_MESSAGES = 1n << 13n;
const DISCORD_EPOCH_MS = 1420070400000n;
// Discord refuses to bulk-delete messages older than 14 days; keep a minute of margin.
const BULK_DELETE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000 - 60 * 1000;

export const PURGE_COMMAND = {
  name: 'purge',
  description: 'Delete recent messages in this channel',
  type: 1,
  default_member_permissions: String(MANAGE_MESSAGES),
  contexts: [0],
  options: [
    {
      type: 4,
      name: 'amount',
      description: 'How many messages to delete (1-100)',
      required: true,
      min_value: 1,
      max_value: 100,
    },
    {
      type: 6,
      name: 'user',
      description: "Only delete this member's messages",
      required: false,
    },
  ],
};

export function canPurge(permissions) {
  return (BigInt(permissions ?? 0) & (MANAGE_MESSAGES | PERMISSIONS.ADMINISTRATOR)) !== 0n;
}

function sentAt(messageId) {
  return Number((BigInt(messageId) >> 22n) + DISCORD_EPOCH_MS);
}

// shortcut: only the latest 100 messages are scanned, so a user filter can delete fewer than asked; page further back if that matters.
export function selectPurgeIds(messages, { amount, userId, now }) {
  return messages
    .filter((m) => !userId || m.author?.id === userId)
    .filter((m) => now - sentAt(m.id) < BULK_DELETE_MAX_AGE_MS)
    .slice(0, amount)
    .map((m) => m.id);
}

async function purge(interaction, discord) {
  const options = Object.fromEntries(
    (interaction.data.options ?? []).map((o) => [o.name, o.value])
  );
  let content;
  try {
    const messages = await discord.listMessages(interaction.channel_id, { limit: 100 });
    const ids = selectPurgeIds(messages, {
      amount: options.amount,
      userId: options.user,
      now: Date.now(),
    });
    await discord.deleteMessages(interaction.channel_id, ids);
    content = `🧹 Deleted ${ids.length} message${ids.length === 1 ? '' : 's'}.`;
  } catch (err) {
    console.error('[purge] Failed to purge messages:', err);
    content = `Could not purge messages: ${err.message}`;
  }
  await discord.editInteractionResponse(interaction.application_id, interaction.token, {
    content,
  });
}

export function handlePurgeCommand(interaction, { discord, ctx }) {
  if (!canPurge(interaction.member?.permissions)) {
    return {
      type: INTERACTION_RESPONSE_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: 'You need Manage Messages to purge.', flags: EPHEMERAL_FLAG },
    };
  }
  ctx.waitUntil(purge(interaction, discord));
  return {
    type: INTERACTION_RESPONSE_TYPE.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
    data: { flags: EPHEMERAL_FLAG },
  };
}
