export class UpstreamError extends Error {
  constructor(service, message, { status = 0, body = '', cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'UpstreamError';
    this.service = service;
    this.status = status;
    this.body = body;
  }
}

export async function readResponseText(res) {
  try {
    return await res.text();
  } catch {
    // Upstream error responses can have an unreadable or aborted body stream.
    return '';
  }
}

export function createUpstreamFetch({
  service,
  missingConfigMessage,
  isConfigured,
  authHeader,
  fetch: fetchFn = globalThis.fetch,
}) {
  return async function upstreamFetch(url, options = {}) {
    if (!isConfigured()) {
      throw new UpstreamError(service, `${service} configuration is incomplete`, {
        status: 500,
        body: missingConfigMessage,
      });
    }

    try {
      return await fetchFn(url, {
        ...options,
        headers: {
          Authorization: authHeader,
          ...(options.headers || {}),
        },
      });
    } catch (err) {
      throw new UpstreamError(service, `${service} network request failed`, {
        status: 0,
        body: err instanceof Error ? err.message : String(err),
        cause: err,
      });
    }
  };
}
