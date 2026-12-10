import { UpstreamError, createUpstreamFetch, readResponseText } from './upstream.js';

const FORTNITE_API_BASE = 'https://fortnite-api.com/v2/stats/br/v2';
// fortnite-api.com looks up accounts per platform; try Epic first, then linked console platforms.
const ACCOUNT_TYPES = ['epic', 'psn', 'xbl'];
const SERVICE = 'Epic accounts';

export function createEpic({ apiKey, fetch } = {}) {
  const upstreamFetch = createUpstreamFetch({
    service: SERVICE,
    missingConfigMessage: 'Missing FORTNITE_API_KEY',
    isConfigured: () => typeof apiKey === 'string' && apiKey.trim().length > 0,
    authHeader: apiKey,
    fetch,
  });

  return {
    async findAccount(name) {
      for (const accountType of ACCOUNT_TYPES) {
        const qs = new URLSearchParams({
          name,
          accountType,
          timeWindow: 'lifetime',
        });
        const res = await upstreamFetch(`${FORTNITE_API_BASE}?${qs.toString()}`, {
          method: 'GET',
        });

        if (res.status === 404) continue;

        // fortnite-api.com returns 403 when the account exists but its stats are set to private.
        if (res.status === 403) {
          return { name, platform: accountType };
        }

        if (res.status === 200) {
          let payload;
          try {
            payload = await res.json();
          } catch (err) {
            throw new UpstreamError(SERVICE, 'Epic account lookup returned invalid JSON', {
              status: res.status,
              cause: err,
            });
          }

          const account = payload?.data?.account;
          if (!account || typeof account.name !== 'string' || !account.name.trim()) {
            throw new UpstreamError(SERVICE, 'Epic account lookup returned unexpected payload', {
              status: res.status,
              body: JSON.stringify(payload),
            });
          }

          return { name: account.name.trim(), platform: accountType };
        }

        const body = await readResponseText(res);
        throw new UpstreamError(SERVICE, `Epic account lookup failed (${res.status})`, {
          status: res.status,
          body,
        });
      }

      return null;
    },
  };
}
