const DISCORD_API_BASE = 'https://discord.com/api/v10';

export class DiscordError extends Error {
  constructor(message, { status = 0, body = '', cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'DiscordError';
    this.status = status;
    this.body = body;
  }
}

export function createDiscord({
  token,
  guildId,
  roleId,
  reserveRoleId,
  fetch: fetchFn = globalThis.fetch,
} = {}) {
  function assertToken() {
    if (!token) {
      throw new DiscordError('Discord bot configuration is incomplete', {
        status: 500,
        body: 'Missing DISCORD_BOT_TOKEN',
      });
    }
  }

  function assertGuild() {
    if (!guildId) {
      throw new DiscordError('Discord bot configuration is incomplete', {
        status: 500,
        body: 'Missing DISCORD_GUILD_ID',
      });
    }
  }

  // Participants get roleId; waitlisted (reserve) players get reserveRoleId.
  function teamRoleId(reserve) {
    const id = reserve ? reserveRoleId : roleId;
    if (!id) {
      throw new DiscordError('Discord bot configuration is incomplete', {
        status: 500,
        body: reserve ? 'Missing DISCORD_RESERVE_ROLE_ID' : 'Missing DISCORD_PARTICIPANT_ROLE_ID',
      });
    }
    return id;
  }

  function assertChannelId(channelId) {
    if (!channelId) {
      throw new DiscordError('Discord channel configuration is missing', {
        status: 500,
        body: 'Missing Discord channel ID',
      });
    }
  }

  async function readErrorBody(res) {
    try {
      return await res.text();
    } catch {
      return '';
    }
  }

  async function request(
    path,
    {
      method = 'GET',
      headers,
      body,
      auth = true,
      action = 'request',
      allow404 = false,
      parseJson = false,
    } = {}
  ) {
    if (auth) assertToken();
    const url = `${DISCORD_API_BASE}${path}`;
    const reqHeaders = {
      ...(auth ? { Authorization: `Bot ${token}` } : {}),
      ...(headers || {}),
    };

    let res;
    try {
      res = await fetchFn(url, {
        method,
        headers: reqHeaders,
        ...(body !== undefined ? { body } : {}),
      });
    } catch (err) {
      throw new DiscordError('Discord network request failed', {
        status: 0,
        body: err instanceof Error ? err.message : String(err),
        cause: err,
      });
    }

    if (allow404 && res.status === 404) {
      return null;
    }

    if (!res.ok) {
      const errBody = await readErrorBody(res);
      throw new DiscordError(`Discord ${action} failed (${res.status})`, {
        status: res.status,
        body: errBody,
      });
    }

    if (!parseJson || res.status === 204) {
      return null;
    }

    try {
      return await res.json();
    } catch (err) {
      throw new DiscordError(`Discord ${action} returned invalid JSON`, {
        status: res.status,
        body: '',
        cause: err,
      });
    }
  }

  function buildMessagePayload({ content, embeds, components, allowed_mentions }, defaultMentions) {
    const payload = {};
    if (content !== undefined) payload.content = content;
    if (embeds !== undefined) payload.embeds = embeds;
    if (components !== undefined) payload.components = components;
    payload.allowed_mentions =
      allowed_mentions !== undefined ? allowed_mentions : defaultMentions;
    return payload;
  }

  async function postMultipart(
    channelId,
    {
      content,
      embeds,
      components,
      allowed_mentions,
      filename,
      data,
      contentType,
      action,
      defaultMentions,
    }
  ) {
    assertChannelId(channelId);
    const form = new FormData();
    form.append(
      'payload_json',
      JSON.stringify(
        buildMessagePayload(
          { content, embeds, components, allowed_mentions },
          defaultMentions
        )
      )
    );
    form.append('files[0]', new Blob([data], { type: contentType }), filename);

    return request(`/channels/${encodeURIComponent(channelId)}/messages`, {
      method: 'POST',
      body: form,
      action,
      parseJson: true,
    });
  }

  return {
    async findMember(username) {
      assertGuild();
      const normalized = String(username).trim().replace(/^@/, '').toLowerCase();
      const qs = new URLSearchParams({ query: normalized, limit: '100' });
      const members = await request(
        `/guilds/${encodeURIComponent(guildId)}/members/search?${qs.toString()}`,
        { method: 'GET', action: 'member search', parseJson: true }
      );

      if (!Array.isArray(members)) {
        throw new DiscordError('Discord member search returned unexpected payload', {
          status: 200,
          body: JSON.stringify(members),
        });
      }

      const match = members.find(
        (m) =>
          m &&
          m.user &&
          typeof m.user.id === 'string' &&
          typeof m.user.username === 'string' &&
          m.user.username.toLowerCase() === normalized
      );

      if (!match) return null;
      return {
        id: match.user.id,
        username: match.user.username,
      };
    },

    async addRole(userId, { reserve = false } = {}) {
      assertGuild();
      await request(
        `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(teamRoleId(reserve))}`,
        { method: 'PUT', action: 'add role' }
      );
    },

    async removeRole(userId, { reserve = false } = {}) {
      assertGuild();
      await request(
        `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(teamRoleId(reserve))}`,
        { method: 'DELETE', action: 'remove role', allow404: true }
      );
    },

    async postMessage(channelId, { content, embeds, components, allowed_mentions } = {}) {
      assertChannelId(channelId);
      const defaultMentions = roleId ? { parse: [], roles: [roleId] } : { parse: [] };
      const payload = buildMessagePayload(
        { content, embeds, components, allowed_mentions },
        defaultMentions
      );
      return request(`/channels/${encodeURIComponent(channelId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        action: 'post message',
        parseJson: true,
      });
    },

    async postFile(
      channelId,
      {
        content,
        embeds,
        components,
        allowed_mentions,
        filename,
        data,
        contentType = 'text/plain; charset=utf-8',
      } = {}
    ) {
      return postMultipart(channelId, {
        content,
        embeds,
        components,
        allowed_mentions,
        filename,
        data,
        contentType,
        action: 'post file',
        defaultMentions: { parse: [] },
      });
    },

    async postImage(channelId, { content, filename, image }) {
      const defaultMentions = roleId
        ? { parse: ['users'], roles: [roleId] }
        : { parse: ['users'] };
      return postMultipart(channelId, {
        content,
        filename,
        data: image,
        contentType: 'image/png',
        action: 'post image',
        defaultMentions,
      });
    },

    async getMessage(channelId, messageId) {
      assertChannelId(channelId);
      return request(`/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`, {
        method: 'GET',
        action: 'get message',
        parseJson: true,
      });
    },

    async editMessage(channelId, messageId, payload) {
      assertChannelId(channelId);
      return request(`/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        action: 'edit message',
        parseJson: true,
      });
    },

    async listChannels() {
      assertGuild();
      const channels = await request(`/guilds/${encodeURIComponent(guildId)}/channels`, {
        method: 'GET',
        action: 'list channels',
        parseJson: true,
      });
      if (!Array.isArray(channels)) {
        throw new DiscordError('Discord list channels returned unexpected payload', {
          status: 200,
          body: JSON.stringify(channels),
        });
      }
      return channels;
    },

    async createChannel(payload) {
      assertGuild();
      return request(`/guilds/${encodeURIComponent(guildId)}/channels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        action: 'create channel',
        parseJson: true,
      });
    },

    async getMemberCount() {
      assertGuild();
      const guild = await request(
        `/guilds/${encodeURIComponent(guildId)}?with_counts=true`,
        { method: 'GET', action: 'get guild', parseJson: true }
      );
      return guild.approximate_member_count;
    },

    async renameChannel(channelId, name) {
      assertChannelId(channelId);
      await request(`/channels/${encodeURIComponent(channelId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
        action: 'rename channel',
      });
    },

    async listMessages(channelId, { limit = 100, before } = {}) {
      assertChannelId(channelId);
      const qs = new URLSearchParams({ limit: String(limit) });
      if (before) qs.set('before', String(before));
      const messages = await request(
        `/channels/${encodeURIComponent(channelId)}/messages?${qs.toString()}`,
        { method: 'GET', action: 'list messages', parseJson: true }
      );
      if (!Array.isArray(messages)) {
        throw new DiscordError('Discord list messages returned unexpected payload', {
          status: 200,
          body: JSON.stringify(messages),
        });
      }
      return messages;
    },

    async deleteMessages(channelId, messageIds) {
      assertChannelId(channelId);
      const path = `/channels/${encodeURIComponent(channelId)}/messages`;
      if (messageIds.length === 1) {
        await request(`${path}/${encodeURIComponent(messageIds[0])}`, {
          method: 'DELETE',
          action: 'delete message',
        });
      } else if (messageIds.length > 1) {
        await request(`${path}/bulk-delete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: messageIds }),
          action: 'bulk delete messages',
        });
      }
    },

    async deleteChannel(channelId) {
      assertChannelId(channelId);
      await request(`/channels/${encodeURIComponent(channelId)}`, {
        method: 'DELETE',
        action: 'delete channel',
      });
    },

    async editInteractionResponse(applicationId, interactionToken, payload) {
      if (!applicationId || !interactionToken) {
        throw new DiscordError('Discord interaction configuration is incomplete', {
          status: 500,
          body: 'Missing applicationId or interactionToken',
        });
      }
      return request(
        `/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(interactionToken)}/messages/@original`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          auth: false,
          action: 'edit interaction response',
          parseJson: true,
        }
      );
    },
  };
}
