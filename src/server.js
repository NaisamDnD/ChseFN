import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { config } from './config.js';
import { createDb } from './db.js';
import { matchTeams, parseFnpr } from './fnpr.js';
import { RULES } from './rules.js';
import { leaderboard } from './scoring.js';
import { validateGameResults, validateRegistration } from './validation.js';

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
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
};

const MAX_BODY_BYTES = 16 * 1024;
const MAX_IMPORT_BYTES = 1024 * 1024;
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

async function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const err = new Error('Request body too large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON body');
    err.status = 400;
    throw err;
  }
}

function publicTeam(team) {
  return {
    id: team.id,
    name: team.name,
    player1: team.player1,
    player2: team.player2,
  };
}

const db = createDb(config.dbPath);
const sseClients = new Set();

function buildState() {
  const teams = db.listTeams().map(publicTeam);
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
    const teams = db.listTeams().map(publicTeam);
    return sendJson(res, 200, {
      teams,
      count: teams.length,
      maxTeams: RULES.maxTeams,
    });
  }

  if (pathname === '/api/register') {
    if (req.method !== 'POST') {
      return sendJson(res, 405, { error: 'Method Not Allowed' });
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, err.status || 400, { error: err.message });
    }

    const check = validateRegistration(body, db.listTeams());
    if (!check.ok) {
      return sendJson(res, check.status, { error: check.error });
    }

    const created = db.addTeam(check.value);
    broadcastState();
    return sendJson(res, 201, { team: publicTeam(created) });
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

  if (pathname === '/api/admin/teams') {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { error: 'Unauthorized' });
    }

    if (req.method === 'GET') {
      return sendJson(res, 200, {
        teams: db.listTeams(),
        results: db.listResults(),
        games: RULES.games,
        maxTeams: RULES.maxTeams,
      });
    }

    if (req.method === 'DELETE') {
      const idParam = url.searchParams.get('id');
      if (!idParam || !/^\d+$/.test(idParam)) {
        return sendJson(res, 400, { error: 'Query requires a valid numeric id' });
      }
      const id = Number(idParam);
      if (!Number.isSafeInteger(id) || id < 1) {
        return sendJson(res, 400, { error: 'Query requires a valid numeric id' });
      }

      const deleted = db.deleteTeam(id);
      if (!deleted) {
        return sendJson(res, 404, { error: 'Team not found' });
      }
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 405, { error: 'Method Not Allowed' });
  }

  if (pathname === '/api/admin/import') {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { error: 'Unauthorized' });
    }
    if (req.method !== 'POST') {
      return sendJson(res, 405, { error: 'Method Not Allowed' });
    }

    let body;
    try {
      body = await readJsonBody(req, MAX_IMPORT_BYTES);
    } catch (err) {
      return sendJson(res, err.status || 400, { error: err.message });
    }

    if (!body || typeof body !== 'object' || typeof body.html !== 'string' || !body.html.trim()) {
      return sendJson(res, 400, { error: 'html must be a non-empty string' });
    }

    let parsed;
    try {
      parsed = parseFnpr(body.html);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }

    const matched = matchTeams(parsed, db.listTeams());
    return sendJson(res, 200, {
      sessionId: parsed.sessionId,
      mode: parsed.mode,
      rows: matched.rows,
      missingTeams: matched.missingTeams,
    });
  }

  const gameMatch = pathname.match(/^\/api\/admin\/games\/([^/]+)$/);
  if (gameMatch) {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { error: 'Unauthorized' });
    }
    if (req.method !== 'PUT') {
      return sendJson(res, 405, { error: 'Method Not Allowed' });
    }

    const rawGame = gameMatch[1];
    if (!/^\d+$/.test(rawGame)) {
      return sendJson(res, 400, {
        error: `game must be an integer between 1 and ${RULES.games}`,
      });
    }
    const game = Number(rawGame);

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, err.status || 400, { error: err.message });
    }

    const existingTeamIds = new Set(db.listTeams().map((t) => t.id));
    const check = validateGameResults(game, body, existingTeamIds);
    if (!check.ok) {
      return sendJson(res, 400, { error: check.error });
    }

    db.replaceGameResults(game, check.results);
    broadcastState();
    return sendJson(res, 200, { ok: true, game, saved: check.results.length });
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

server.listen(config.port, () => {
  console.log(`[server] Listening on http://localhost:${config.port}`);
});

function shutdown() {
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
