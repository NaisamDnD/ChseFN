const FORTNITE_API_BASE = 'https://fortnite-api.com/v2/stats/br/v2';
const FORTNITE_COSMETICS_SEARCH_URL = 'https://fortnite-api.com/v2/cosmetics/br/search';
const ACCOUNT_TYPES = ['epic', 'psn', 'xbl'];

export class EpicError extends Error {
  constructor(message, { status = 0, body = '', cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'EpicError';
    this.status = status;
    this.body = body;
  }
}

export function createEpic({
  apiKey,
  fetch: fetchFn = globalThis.fetch,
} = {}) {
  function assertConfigured() {
    if (typeof apiKey !== 'string' || apiKey.trim().length === 0) {
      throw new EpicError('Epic API configuration is incomplete', {
        status: 500,
        body: 'Missing FORTNITE_API_KEY',
      });
    }
  }

  async function request(name, accountType) {
    assertConfigured();
    const qs = new URLSearchParams({
      name,
      accountType,
      timeWindow: 'lifetime',
    });
    const url = `${FORTNITE_API_BASE}?${qs.toString()}`;

    let res;
    try {
      res = await fetchFn(url, {
        method: 'GET',
        headers: {
          Authorization: apiKey,
        },
      });
    } catch (err) {
      throw new EpicError('Epic API network request failed', {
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
    async findAccount(name) {
      const trimmed = String(name ?? '').trim();

      for (const accountType of ACCOUNT_TYPES) {
        const res = await request(trimmed, accountType);

        if (res.status === 404) {
          continue;
        }

        if (res.status === 403) {
          return {
            name: trimmed,
            platform: accountType,
            id: null,
          };
        }

        if (res.status === 200) {
          let payload;
          try {
            payload = await res.json();
          } catch (err) {
            throw new EpicError('Epic account lookup returned invalid JSON', {
              status: res.status,
              body: '',
              cause: err,
            });
          }

          const account = payload?.data?.account;
          if (!account || typeof account.name !== 'string' || !account.name.trim()) {
            throw new EpicError('Epic account lookup returned unexpected payload', {
              status: res.status,
              body: JSON.stringify(payload),
            });
          }

          return {
            name: account.name.trim(),
            platform: accountType,
            id: typeof account.id === 'string' && account.id ? account.id : null,
          };
        }

        const body = await readErrorBody(res);
        throw new EpicError(`Epic account lookup failed (${res.status})`, {
          status: res.status,
          body,
        });
      }

      return null;
    },

    async findOutfit(name) {
      const trimmed = String(name ?? '').trim();
      const qs = new URLSearchParams({
        name: trimmed,
        type: 'outfit',
        matchMethod: 'full',
      });
      const url = `${FORTNITE_COSMETICS_SEARCH_URL}?${qs.toString()}`;
      const headers =
        typeof apiKey === 'string' && apiKey.trim().length > 0
          ? { Authorization: apiKey }
          : {};

      let res;
      try {
        res = await fetchFn(url, { method: 'GET', headers });
      } catch (err) {
        throw new EpicError('Epic API network request failed', {
          status: 0,
          body: err instanceof Error ? err.message : String(err),
          cause: err,
        });
      }

      if (res.status === 404) {
        return null;
      }

      if (res.status === 200) {
        let payload;
        try {
          payload = await res.json();
        } catch (err) {
          throw new EpicError('Cosmetic lookup returned invalid JSON', {
            status: res.status,
            body: '',
            cause: err,
          });
        }

        const cosmetic = payload?.data;
        const image = cosmetic?.images?.featured ?? cosmetic?.images?.icon;
        if (!cosmetic || typeof image !== 'string' || !image.trim()) {
          throw new EpicError('Cosmetic lookup returned unexpected payload', {
            status: res.status,
            body: JSON.stringify(payload),
          });
        }

        return {
          name:
            typeof cosmetic.name === 'string' && cosmetic.name.trim()
              ? cosmetic.name.trim()
              : trimmed,
          image: image.trim(),
        };
      }

      const body = await readErrorBody(res);
      throw new EpicError(`Cosmetic lookup failed (${res.status})`, {
        status: res.status,
        body,
      });
    },
  };
}
