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
  fetch: fetchFn = globalThis.fetch,
} = {}) {
  function assertConfigured() {
    if (!token || !guildId || !roleId) {
      throw new DiscordError('Discord bot configuration is incomplete', {
        status: 500,
        body: 'Missing DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, or DISCORD_PARTICIPANT_ROLE_ID',
      });
    }
  }

  function assertChannelId(channelId) {
    if (!channelId) {
      throw new DiscordError('Discord channel configuration is missing', {
        status: 500,
        body: 'Missing Discord channel ID',
      });
    }
  }

  async function request(path, options = {}) {
    assertConfigured();
    const url = `${DISCORD_API_BASE}${path}`;
    const headers = {
      Authorization: `Bot ${token}`,
      ...(options.headers || {}),
    };

    let res;
    try {
      res = await fetchFn(url, { ...options, headers });
    } catch (err) {
      throw new DiscordError('Discord network request failed', {
        status: 0,
        body: err instanceof Error ? err.message : String(err),
        cause: err,
      });
    }

    return res;
  }

  async function readErrorBody(res) {
    try {
      return await res.text();
    } catch {
      return '';
    }
  }

  return {
    async findMember(username) {
      const normalized = String(username).trim().replace(/^@/, '').toLowerCase();
      const qs = new URLSearchParams({ query: normalized, limit: '100' });
      const res = await request(
        `/guilds/${encodeURIComponent(guildId)}/members/search?${qs.toString()}`,
        { method: 'GET' }
      );

      if (!res.ok) {
        const body = await readErrorBody(res);
        throw new DiscordError(`Discord member search failed (${res.status})`, {
          status: res.status,
          body,
        });
      }

      let members;
      try {
        members = await res.json();
      } catch (err) {
        throw new DiscordError('Discord member search returned invalid JSON', {
          status: res.status,
          body: '',
          cause: err,
        });
      }

      if (!Array.isArray(members)) {
        throw new DiscordError('Discord member search returned unexpected payload', {
          status: res.status,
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

    async addRole(userId) {
      const res = await request(
        `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`,
        { method: 'PUT' }
      );

      if (!res.ok) {
        const body = await readErrorBody(res);
        throw new DiscordError(`Discord add role failed (${res.status})`, {
          status: res.status,
          body,
        });
      }
    },

    async removeRole(userId) {
      const res = await request(
        `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`,
        { method: 'DELETE' }
      );

      if (res.status === 404) {
        return;
      }

      if (!res.ok) {
        const body = await readErrorBody(res);
        throw new DiscordError(`Discord remove role failed (${res.status})`, {
          status: res.status,
          body,
        });
      }
    },

    async postMessage(channelId, { content }) {
      assertChannelId(channelId);
      const res = await request(
        `/channels/${encodeURIComponent(channelId)}/messages`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content,
            allowed_mentions: { parse: [], roles: [roleId] },
          }),
        }
      );

      if (!res.ok) {
        const body = await readErrorBody(res);
        throw new DiscordError(`Discord post message failed (${res.status})`, {
          status: res.status,
          body,
        });
      }
    },

    async postImage(channelId, { content, filename, image }) {
      assertChannelId(channelId);
      const form = new FormData();
      form.append(
        'payload_json',
        JSON.stringify({
          content,
          allowed_mentions: { parse: ['users'], roles: [roleId] },
        })
      );
      form.append('files[0]', new Blob([image], { type: 'image/png' }), filename);

      const res = await request(
        `/channels/${encodeURIComponent(channelId)}/messages`,
        {
          method: 'POST',
          body: form,
        }
      );

      if (!res.ok) {
        const body = await readErrorBody(res);
        throw new DiscordError(`Discord post image failed (${res.status})`, {
          status: res.status,
          body,
        });
      }
    },
  };
}
