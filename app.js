'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { openDatabase, PERMISSIONS } = require('./db');
const { currentUser } = require('./auth');
const { HttpError, fail } = require('./validate');

const VERSION = require('../package.json').version;
const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
};

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { chunks.length = 0; reject(new HttpError(413, 'O arquivo enviado é grande demais')); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function createApp({ dbFile = path.join(__dirname, '..', 'data', 'bpchoque.db') } = {}) {
  const db = openDatabase(dbFile);
  const settings = () => Object.fromEntries(db.all('SELECT key,value FROM settings').map(r => [r.key, r.value]));
  const routes = [];
  const route = (method, pattern, permission, handler, options = {}) =>
    routes.push({ method, permission, handler, options, regex: new RegExp(`^${pattern.replace(/:id/g, '(?<id>\\d+)')}$`) });
  const context = { db, settings, PERMISSIONS, VERSION };
  for (const name of ['core', 'schedule', 'people', 'files', 'admin']) require(`./routes/${name}`)(route, context);

  // Server-sent events keep open screens in step with changes made elsewhere.
  const clients = new Set();
  const broadcast = area => clients.forEach(c => c.res.write(`data: ${area}\n\n`));
  const heartbeat = setInterval(() => clients.forEach(c => {
    if (currentUser(db, c.req)) c.res.write(': ping\n\n'); else { c.res.end(); clients.delete(c); }
  }), 25000);
  heartbeat.unref();

  async function api(req, res, url) {
    if (url.pathname === '/api/stream') {
      if (!currentUser(db, req)) fail('Faça login para continuar', 401);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': connected\n\n');
      const client = { req, res };
      clients.add(client);
      req.on('close', () => clients.delete(client));
      return;
    }
    const match = routes.find(r => r.method === req.method && r.regex.test(url.pathname));
    if (!match) fail('Não encontrado', 404);
    // Custom header blocks cross-site form posts (CSRF).
    if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'bpchoque') fail('Requisição recusada', 403);
    let user = null;
    if (match.permission) {
      user = currentUser(db, req) || fail('Faça login para continuar', 401);
      if (match.permission !== 'auth' && !user.permissions.includes(match.permission)) fail('Você não tem permissão para fazer isso', 403);
    }
    const ctx = {
      req, res, user, query: Object.fromEntries(url.searchParams), params: match.regex.exec(url.pathname).groups || {}, body: {},
      log: (action, area, detail) => db.insert('activity', { actor: user.display_name, action, area, detail: String(detail).slice(0, 200) }),
      setCookie: (token, maxAge) => res.setHeader('Set-Cookie',
        `bpc_session=${token}; HttpOnly; SameSite=Strict; Path=/${maxAge === null ? '' : `; Max-Age=${maxAge}`}${process.env.SECURE_COOKIE === '1' ? '; Secure' : ''}`),
    };
    if (match.options.binary) ctx.raw = await readBody(req, match.options.binary);
    else if (req.method !== 'GET') {
      const raw = await readBody(req, 4 * 1024 * 1024);
      if (raw.length) { try { ctx.body = JSON.parse(raw); } catch { fail('JSON inválido'); } }
      if (!ctx.body || typeof ctx.body !== 'object') fail('Requisição inválida');
    }
    const result = await match.handler(ctx);
    if (!res.headersSent) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(result));
    }
    if (req.method !== 'GET' && user && !url.pathname.startsWith('/api/notifications')) broadcast(url.pathname.split('/')[2]);
  }

  const server = http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY)) res.setHeader(k, v);
    try {
      const url = new URL(req.url, 'http://local');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      const file = path.join(PUBLIC, path.normalize(url.pathname === '/' ? 'index.html' : url.pathname));
      if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) fail('Não encontrado', 404);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      const status = e.status || 500;
      if (status === 500) console.error(e);
      if (res.headersSent) return res.end();
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: status === 500 ? 'Ocorreu um erro no servidor' : e.message }));
    }
  });
  server.on('close', () => { clearInterval(heartbeat); db.raw.close(); });
  return { server, db };
}

module.exports = { createApp };
