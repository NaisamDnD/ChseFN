const env = process.env;

if (!env.ADMIN_PASSWORD) {
  throw new Error('ADMIN_PASSWORD environment variable is required');
}

function parseIntEnv(value, fallback, min) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new Error(`Invalid integer environment value: ${value}`);
  }
  return parsed;
}

export const config = Object.freeze({
  port: parseIntEnv(env.PORT, 3000, 0),
  adminPassword: env.ADMIN_PASSWORD,
  dbPath: env.DB_PATH || './data.db',
  pollMs: parseIntEnv(env.POLL_MS, 30000, 1000),
  yunite: Object.freeze({
    token: env.YUNITE_API_TOKEN || '',
    guildId: env.YUNITE_GUILD_ID || '',
    tournamentId: env.YUNITE_TOURNAMENT_ID || '',
  }),
});

export const yuniteConfigured = Boolean(
  config.yunite.token && config.yunite.guildId && config.yunite.tournamentId
);
