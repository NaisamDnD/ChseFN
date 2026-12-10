import { UpstreamError, createUpstreamFetch, readResponseText } from './upstream.js';

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const SERVICE = 'Discord';

export function createDiscord({ token, guildId, roleId, fetch } = {}) {
  const upstreamFetch = createUpstreamFetch({
    service: SERVICE,
    missingConfigMessage:
      'Missing DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, or DISCORD_PARTICIPANT_ROLE_ID',
    isConfigured: () => Boolean(token && guildId && roleId),
    authHeader: `Bot ${token}`,
    fetch,
  });

  function request(path, options) {
    return upstreamFetch(`${DISCORD_API_BASE}${path}`, options);
  }

  return {
    async findMember(username) {
      const qs = new URLSearchParams({ query: username, limit: '100' });
      const res = await request(
        `/guilds/${encodeURIComponent(guildId)}/members/search?${qs.toString()}`,
        { method: 'GET' }
      );

      if (!res.ok) {
        const body = await readResponseText(res);
        throw new UpstreamError(SERVICE, `Discord member search failed (${res.status})`, {
          status: res.status,
          body,
        });
      }

      let members;
      try {
        members = await res.json();
      } catch (err) {
        throw new UpstreamError(SERVICE, 'Discord member search returned invalid JSON', {
          status: res.status,
          cause: err,
        });
      }

      if (!Array.isArray(members)) {
        throw new UpstreamError(SERVICE, 'Discord member search returned unexpected payload', {
          status: res.status,
          body: JSON.stringify(members),
        });
      }

      // Discord's members/search endpoint returns prefix matches, so filter for an exact username match.
      const match = members.find(
        (m) =>
          m?.user &&
          typeof m.user.id === 'string' &&
          typeof m.user.username === 'string' &&
          m.user.username.toLowerCase() === username
      );

      if (!match) return null;
      return { id: match.user.id, username: match.user.username };
    },

    async addRole(userId) {
      const res = await request(
        `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`,
        { method: 'PUT' }
      );

      if (!res.ok) {
        const body = await readResponseText(res);
        throw new UpstreamError(SERVICE, `Discord add role failed (${res.status})`, {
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

      // Discord returns 404 when the member already left the server; treat role removal as done.
      if (res.status === 404) return;

      if (!res.ok) {
        const body = await readResponseText(res);
        throw new UpstreamError(SERVICE, `Discord remove role failed (${res.status})`, {
          status: res.status,
          body,
        });
      }
    },
  };
}
