import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { config, yuniteConfigured } from './config.js';
import { createDb } from './db.js';
import { startPoller } from './poller.js';
import { RULES } from './rules.js';
import { leaderboard } from './scoring.js';
import { fetchResults, fetchTeams } from './yunite.js';

const PUBLIC_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public'
);

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const MAX_BODY_BYTES = 16 * 1024;
const SSE_HEARTBEAT_MS = 25000;

const expectedPasswordHash = crypto
  .createHash('sha256')
  .update(config.adminPassword)
  .digest();

function isAuthorized(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return false;
  const candidateHash = crypto
    .createHash('sha256')
    .update(header.slice('Bearer '.length))
    .digest();
  // Compare fixed-size SHA-256 digests so timingSafeEqual never leaks length.
  return crypto.timingSafeEqual(candidateHash, expectedPasswordHash);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new Error('Request body too large');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON body');
  }
}

function validateAdminResult(body, existingTeamIds) {
  if (!body || typeof body !== 'object') return 'Body must be a JSON object';

  const { game, teamId, placement, kills } = body;
  if (!Number.isInteger(game) || game < 1 || game > RULES.games) {
    return `game must be an integer between 1 and ${RULES.games}`;
  }
  if (typeof teamId !== 'string' || !teamId.trim()) {
    return 'teamId must be a non-empty string';
  }
  if (!existingTeamIds.has(teamId)) {
    return `Unknown teamId: ${teamId}`;
  }
  if (!Number.isInteger(placement) || placement < 1 || placement > 100) {
    return 'placement must be an integer between 1 and 100';
  }
  if (!Number.isInteger(kills) || kills < 0) {
    return 'kills must be an integer >= 0';
  }
  return null;
}

const db = createDb(config.dbPath);
const sseClients = new Set();

function buildState() {
  const teams = db.listTeams();
  const results = db.listResults();
  return {
    leaderboard: leaderboard(teams, results),
    teams,
    teamCount: teams.length,
    maxTeams: RULES.maxTeams,
    games: RULES.games,
    mode: RULES.mode,
    placementPoints: RULES.placementPoints,
    pointsPerKill: RULES.pointsPerKill,
    updatedAt: new Date().toISOString(),
  };
}

function writeSse(frame) {
  for (const res of sseClients) {
    if (res.writableEnded || res.destroyed) {
      sseClients.delete(res);
      continue;
    }
    res.write(frame);
  }
}

function broadcastState() {
  if (sseClients.size === 0) return;
  writeSse(`data: ${JSON.stringify(buildState())}\n\n`);
}

const heartbeat = setInterval(() => {
  if (sseClients.size > 0) writeSse(': ping\n\n');
}, SSE_HEARTBEAT_MS);
heartbeat.unref();

async function serveStatic(pathname, res) {
  const routes = {
    '/': 'index.html',
    '/register': 'register.html',
    '/admin': 'admin.html',
  };
  const relative = routes[pathname] ?? pathname.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relative);

  if (!resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const content = await fs.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
    });
    res.end(content);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'EISDIR') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    throw err;
  }
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;

  if (req.method === 'GET' && pathname === '/api/teams') {
    const teams = db.listTeams();
    return sendJson(res, 200, {
      teams,
      count: teams.length,
      maxTeams: RULES.maxTeams,
    });
  }

  if (req.method === 'GET' && pathname === '/api/leaderboard') {
    const state = buildState();
    return sendJson(res, 200, {
      leaderboard: state.leaderboard,
      teamCount: state.teamCount,
      maxTeams: state.maxTeams,
      games: state.games,
      mode: state.mode,
      placementPoints: state.placementPoints,
      pointsPerKill: state.pointsPerKill,
      updatedAt: state.updatedAt,
    });
  }

  if (req.method === 'GET' && pathname === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(buildState())}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (pathname === '/api/admin/results') {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { error: 'Unauthorized' });
    }

    if (req.method === 'GET') {
      const overrides = db.listResults().filter((r) => r.source === 'admin');
      return sendJson(res, 200, {
        overrides,
        teams: db.listTeams(),
        games: RULES.games,
      });
    }

    if (req.method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }

      const teamIds = new Set(db.listTeams().map((t) => t.id));
      const error = validateAdminResult(body, teamIds);
      if (error) return sendJson(res, 400, { error });

      db.upsertResults(
        [
          {
            game: body.game,
            teamId: body.teamId,
            placement: body.placement,
            kills: body.kills,
          },
        ],
        'admin'
      );
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'DELETE') {
      const gameParam = url.searchParams.get('game');
      const teamId = url.searchParams.get('teamId') ?? '';
      const game = Number(gameParam);
      if (
        !gameParam ||
        !Number.isInteger(game) ||
        game < 1 ||
        game > RULES.games ||
        !teamId.trim()
      ) {
        return sendJson(res, 400, {
          error: `Query requires valid game (1..${RULES.games}) and teamId`,
        });
      }

      const deleted = db.deleteAdminResult(game, teamId);
      if (!deleted) {
        return sendJson(res, 404, { error: 'Admin override not found' });
      }
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 405, { error: 'Method Not Allowed' });
  }

  if (req.method === 'GET') {
    return serveStatic(pathname, res);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    console.error('[server] Unhandled request error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Internal Server Error' });
    } else {
      res.end();
    }
  });
});

let poller = null;
if (yuniteConfigured) {
  poller = startPoller({
    db,
    fetchTeams,
    fetchResults,
    pollMs: config.pollMs,
    onChange: broadcastState,
  });
  console.log(`[server] Yunite poller started (${config.pollMs}ms interval)`);
} else {
  console.log(
    '[server] Yunite env vars missing; poller disabled (admin overrides active)'
  );
}

server.listen(config.port, () => {
  console.log(`[server] Listening on http://localhost:${config.port}`);
});

function shutdown() {
  poller?.stop();
  clearInterval(heartbeat);
  for (const res of sseClients) res.end();
  sseClients.clear();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
