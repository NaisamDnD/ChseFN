const textEncoder = new TextEncoder();

export const INTERACTION_TYPE = {
  PING: 1,
  APPLICATION_COMMAND: 2,
  MESSAGE_COMPONENT: 3,
};

export const INTERACTION_RESPONSE_TYPE = {
  PONG: 1,
  CHANNEL_MESSAGE_WITH_SOURCE: 4,
  DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE: 5,
};

export const EPHEMERAL_FLAG = 64;

export const TICKET_REASONS = [
  { value: 'registration', label: 'Registration help' },
  { value: 'match', label: 'Match issue / dispute' },
  { value: 'report', label: 'Report a player' },
  { value: 'other', label: 'Other' },
];

export const PERMISSIONS = {
  ADMINISTRATOR: 1n << 3n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
};

export const EVERYONE_DENY_PERMISSIONS = String(PERMISSIONS.VIEW_CHANNEL);

export const TICKET_ALLOW_PERMISSIONS = String(
  PERMISSIONS.VIEW_CHANNEL |
    PERMISSIONS.SEND_MESSAGES |
    PERMISSIONS.READ_MESSAGE_HISTORY |
    PERMISSIONS.ATTACH_FILES |
    PERMISSIONS.EMBED_LINKS
);

const MAX_CHANNEL_NAME_LENGTH = 90;
const MAX_TRANSCRIPT_PAGES = 100;

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length % 2 !== 0) {
    return null;
  }
  if (!/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function verifyDiscordSignature({
  publicKey,
  signature,
  timestamp,
  rawBody,
} = {}) {
  if (
    typeof publicKey !== 'string' ||
    typeof signature !== 'string' ||
    typeof timestamp !== 'string' ||
    typeof rawBody !== 'string' ||
    !timestamp
  ) {
    return false;
  }

  const keyBytes = hexToBytes(publicKey);
  const sigBytes = hexToBytes(signature);
  if (!keyBytes || keyBytes.length !== 32 || !sigBytes || sigBytes.length !== 64) {
    return false;
  }

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      sigBytes,
      textEncoder.encode(timestamp + rawBody)
    );
  } catch {
    return false;
  }
}

export function buildTicketPanelPayload() {
  return {
    embeds: [
      {
        title: '🎫 Need help? Open a ticket',
        description:
          'Select a reason below to open a private support channel with Kaani Cup staff.',
        color: 0x2b6bff,
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 3,
            custom_id: 'ticket:open',
            placeholder: 'Choose a reason…',
            options: TICKET_REASONS.map(({ value, label }) => ({
              label,
              value,
            })),
          },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

function sanitizeSlug(value, fallback) {
  const slug = String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || fallback;
}

export function buildTicketChannelName(reason, username) {
  const safeReason = sanitizeSlug(reason, 'other');
  const safeUsername = sanitizeSlug(username, 'user');
  const raw = `ticket-${safeReason}-${safeUsername}`;
  return raw.slice(0, MAX_CHANNEL_NAME_LENGTH).replace(/-+$/, '') || `ticket-${safeReason}`;
}

export function buildTicketTopic(reasonLabel, ownerId) {
  return `${reasonLabel} ticket · owner:${ownerId}`;
}

export function parseTicketOwner(topic) {
  if (typeof topic !== 'string') return null;
  const match = topic.match(/(?:^|[\s·|])owner:(\d+)(?:$|[\s·|])/);
  return match ? match[1] : null;
}

export function parseTicketReason(topic) {
  if (typeof topic !== 'string') return 'Support';
  const match = topic.match(/^(.+?)\s+ticket\s*·\s*owner:\d+/i);
  return match ? match[1].trim() : 'Support';
}

export function buildTicketPermissionOverwrites({ guildId, userId, staffRoleId }) {
  const overwrites = [
    {
      id: String(guildId),
      type: 0,
      allow: '0',
      deny: EVERYONE_DENY_PERMISSIONS,
    },
    {
      id: String(userId),
      type: 1,
      allow: TICKET_ALLOW_PERMISSIONS,
      deny: '0',
    },
  ];
  if (staffRoleId) {
    overwrites.push({
      id: String(staffRoleId),
      type: 0,
      allow: TICKET_ALLOW_PERMISSIONS,
      deny: '0',
    });
  }
  return overwrites;
}

export function buildTicketWelcomePayload({ userId, staffRoleId, reasonLabel }) {
  const mentions = [`<@${userId}>`];
  if (staffRoleId) mentions.push(`<@&${staffRoleId}>`);

  return {
    content: mentions.join(' '),
    embeds: [
      {
        title: reasonLabel,
        description: "Tell us what's going on — a staff member will reply here.",
        color: 0x2b6bff,
      },
    ],
    components: [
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
    ],
    allowed_mentions: {
      parse: [],
      users: [String(userId)],
      roles: staffRoleId ? [String(staffRoleId)] : [],
    },
  };
}

export function hasAdministratorPermission(permissions) {
  if (permissions === undefined || permissions === null || permissions === '') {
    return false;
  }
  try {
    return (BigInt(permissions) & PERMISSIONS.ADMINISTRATOR) !== 0n;
  } catch {
    return false;
  }
}

export function canCloseTicket({ userId, member, channelTopic, staffRoleId }) {
  const ownerId = parseTicketOwner(channelTopic);
  if (ownerId && userId && String(userId) === ownerId) {
    return true;
  }
  const roles = Array.isArray(member?.roles) ? member.roles.map(String) : [];
  if (staffRoleId && roles.includes(String(staffRoleId))) {
    return true;
  }
  if (hasAdministratorPermission(member?.permissions)) {
    return true;
  }
  return false;
}

export function buildTranscriptText(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return '(No messages)';
  }

  const ordered = [...messages].reverse().sort((a, b) => {
    const ta = Date.parse(a?.timestamp ?? '');
    const tb = Date.parse(b?.timestamp ?? '');
    if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
    return ta - tb;
  });

  return ordered
    .map((msg) => {
      const time = msg?.timestamp || '';
      const username = msg?.author?.username || 'unknown';
      const parts = [];
      if (msg?.content) {
        parts.push(msg.content);
      }
      if (Array.isArray(msg?.attachments)) {
        for (const att of msg.attachments) {
          if (att?.url) parts.push(`[attachment: ${att.url}]`);
        }
      }
      if (Array.isArray(msg?.embeds)) {
        for (const emb of msg.embeds) {
          if (emb?.title) parts.push(`[embed: ${emb.title}]`);
        }
      }
      const body = parts.join(' ');
      return body ? `[${time}] ${username}: ${body}` : `[${time}] ${username}:`;
    })
    .join('\n');
}

function errorMessage(err) {
  return err instanceof Error && err.message ? err.message : 'Unknown error';
}

function findReason(value) {
  return (
    TICKET_REASONS.find((r) => r.value === value) ||
    TICKET_REASONS[TICKET_REASONS.length - 1]
  );
}

async function fetchAllChannelMessages(discord, channelId) {
  const all = [];
  let before;
  for (let page = 0; page < MAX_TRANSCRIPT_PAGES; page += 1) {
    const batch = await discord.listMessages(channelId, { limit: 100, before });
    if (batch.length === 0) break;
    all.push(...batch);
    const oldest = batch[batch.length - 1];
    if (!oldest?.id || oldest.id === before) break;
    before = oldest.id;
    if (batch.length < 100) break;
  }
  return all;
}

async function openTicket(interaction, { discord, env }) {
  const applicationId = interaction.application_id;
  const token = interaction.token;
  const user = interaction.member?.user || interaction.user;
  const userId = user?.id;
  const username = user?.username || 'user';
  const guildId = interaction.guild_id || env.DISCORD_GUILD_ID;
  const categoryId = env.DISCORD_TICKETS_CATEGORY_ID;
  const staffRoleId = env.DISCORD_STAFF_ROLE_ID;
  const reason = findReason(interaction.data?.values?.[0]);

  try {
    if (!userId || !guildId || !categoryId || !staffRoleId) {
      throw new Error('Ticket system is not fully configured.');
    }

    const channels = await discord.listChannels();
    const existing = channels.find(
      (ch) =>
        ch &&
        ch.parent_id === categoryId &&
        parseTicketOwner(ch.topic) === String(userId)
    );
    if (existing) {
      await discord.editInteractionResponse(applicationId, token, {
        content: `You already have an open ticket: <#${existing.id}>`,
      });
      return;
    }

    const created = await discord.createChannel({
      name: buildTicketChannelName(reason.value, username),
      type: 0,
      parent_id: categoryId,
      topic: buildTicketTopic(reason.label, userId),
      permission_overwrites: buildTicketPermissionOverwrites({
        guildId,
        userId,
        staffRoleId,
      }),
    });

    await discord.postMessage(
      created.id,
      buildTicketWelcomePayload({
        userId,
        staffRoleId,
        reasonLabel: reason.label,
      })
    );

    await discord.editInteractionResponse(applicationId, token, {
      content: `Your ticket is open: <#${created.id}>`,
    });
  } catch (err) {
    console.error('[tickets] Failed to open ticket:', err);
    try {
      await discord.editInteractionResponse(applicationId, token, {
        content: `Could not open a ticket right now: ${errorMessage(err)}`,
      });
    } catch (editErr) {
      console.error('[tickets] Failed to send open-ticket error reply:', editErr);
    }
  }
}

async function closeTicket(interaction, { discord, env }) {
  const applicationId = interaction.application_id;
  const token = interaction.token;
  const channelId = interaction.channel_id || interaction.channel?.id;
  const channelName = interaction.channel?.name || channelId || 'ticket';
  const channelTopic = interaction.channel?.topic || '';
  const closerId = (interaction.member?.user || interaction.user)?.id;
  const ownerId = parseTicketOwner(channelTopic);
  const reason = parseTicketReason(channelTopic);
  const logsChannelId = env.DISCORD_TICKET_LOGS_CHANNEL_ID;

  try {
    if (!channelId) {
      throw new Error('Missing ticket channel ID.');
    }
    if (!logsChannelId) {
      throw new Error('Ticket logs channel is not configured.');
    }

    const messages = await fetchAllChannelMessages(discord, channelId);
    const transcript = buildTranscriptText(messages);
    const ownerLabel = ownerId ? `<@${ownerId}>` : 'unknown';
    const closerLabel = closerId ? `<@${closerId}>` : 'unknown';
    const logContent = `📁 Ticket closed: **#${channelName}** · ${reason} · opened by ${ownerLabel} · closed by ${closerLabel}`;

    await discord.postFile(logsChannelId, {
      content: logContent,
      filename: `transcript-${channelName}.txt`,
      data: transcript,
      contentType: 'text/plain; charset=utf-8',
      allowed_mentions: { parse: [] },
    });

    await discord.deleteChannel(channelId);
  } catch (err) {
    console.error('[tickets] Failed to close ticket:', err);
    try {
      await discord.editInteractionResponse(applicationId, token, {
        content: `Could not close ticket: ${errorMessage(err)}`,
      });
    } catch (editErr) {
      console.error('[tickets] Failed to send close-ticket error reply:', editErr);
    }
  }
}

export function handleTicketInteraction(interaction, { discord, env, ctx }) {
  if (!interaction || typeof interaction !== 'object') {
    return {
      type: INTERACTION_RESPONSE_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: 'Invalid interaction payload.', flags: EPHEMERAL_FLAG },
    };
  }

  if (interaction.type === INTERACTION_TYPE.PING) {
    return { type: INTERACTION_RESPONSE_TYPE.PONG };
  }

  const schedule = (promise) => {
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(promise);
    }
  };

  if (interaction.type === INTERACTION_TYPE.MESSAGE_COMPONENT) {
    const customId = interaction.data?.custom_id;

    if (customId === 'ticket:open') {
      schedule(openTicket(interaction, { discord, env }));
      return {
        type: INTERACTION_RESPONSE_TYPE.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
        data: { flags: EPHEMERAL_FLAG },
      };
    }

    if (customId === 'ticket:close') {
      const user = interaction.member?.user || interaction.user;
      const allowed = canCloseTicket({
        userId: user?.id,
        member: interaction.member,
        channelTopic: interaction.channel?.topic,
        staffRoleId: env.DISCORD_STAFF_ROLE_ID,
      });

      if (!allowed) {
        return {
          type: INTERACTION_RESPONSE_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            content: 'Only the ticket owner or staff can close this ticket.',
            flags: EPHEMERAL_FLAG,
          },
        };
      }

      schedule(closeTicket(interaction, { discord, env }));
      return {
        type: INTERACTION_RESPONSE_TYPE.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
      };
    }
  }

  return {
    type: INTERACTION_RESPONSE_TYPE.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content: 'Unsupported interaction.', flags: EPHEMERAL_FLAG },
  };
}
