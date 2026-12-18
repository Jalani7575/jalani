#!/usr/bin/env node
/*
 * Cerebrox Learning Academy: backend server.
 * Serves the app and stores all data in an Excel file (data/cerebrox-academy.xlsx).
 *
 *   node server.js                    → http://localhost:3000 (this computer only)
 *   HOST=0.0.0.0 node server.js       → also reachable from other computers on the same network
 *   PORT=8080 DATA_FILE=D:\academy.xlsx node server.js
 */
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const excel = require('./server/excel-store');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const DATA_FILE = path.resolve(process.env.DATA_FILE || path.join(ROOT, 'data', 'cerebrox-academy.xlsx'));
const MAX_BODY = 50 * 1024 * 1024;

/* ---------- data access (one write at a time) ---------- */
let cache = { version: null, state: null }; // version = file modification time; changes on every write, including edits made in Excel
let queue = Promise.resolve();
const serialized = (fn) => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };

function fileVersion() {
  try { return String(fs.statSync(DATA_FILE).mtimeMs); } catch (_) { return 'none'; }
}

async function current() {
  const v = fileVersion();
  if (v === 'none') return { version: v, state: null };
  if (cache.version !== v) {
    cache = { version: v, state: await excel.readFile(DATA_FILE) };
  }
  return cache;
}

async function save(state) {
  state.savedAt = new Date().toISOString();
  await excel.writeFile(DATA_FILE, state);
  cache = { version: fileVersion(), state };
  return cache.version;
}

/* ---------- http helpers ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function send(res, code, body, headers) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(code, Object.assign({ 'Content-Type': isBuf || typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store' }, headers || {}));
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Upload too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  const allowed = pathname === '/index.html' || /^\/(css|js)\/[\w.-]+$/.test(pathname);
  if (!allowed) return send(res, 404, 'Not found');
  const file = path.join(ROOT, pathname);
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

function checkState(s) {
  if (!s || typeof s !== 'object') throw Object.assign(new Error('Invalid data'), { status: 400 });
  for (const k of ['teachers', 'subjects', 'students', 'invoices', 'payouts']) {
    if (!Array.isArray(s[k])) throw Object.assign(new Error('Invalid data: "' + k + '" missing'), { status: 400 });
  }
  if (!s.settings || typeof s.settings !== 'object') throw Object.assign(new Error('Invalid data: settings missing'), { status: 400 });
  s.counters = s.counters || { student: 0, receipt: 0 };
  return s;
}

/* ---------- routes ---------- */
async function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');

  if (pathname === '/api/data' && req.method === 'GET') {
    const c = await current();
    return send(res, 200, { version: c.version, state: c.state, file: DATA_FILE });
  }

  if (pathname === '/api/data' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
    const state = checkState(body.state);
    return serialized(async () => {
      const v = fileVersion();
      if (!body.force && body.version !== v) {
        return send(res, 409, { error: 'The data was changed somewhere else (another computer, or the Excel file was edited). Reload to get the latest data.', version: v });
      }
      const version = await save(state);
      send(res, 200, { version, savedAt: state.savedAt });
    });
  }

  if (pathname === '/api/excel' && req.method === 'GET') {
    if (!fs.existsSync(DATA_FILE)) return send(res, 404, 'No data saved yet.');
    const name = 'cerebrox-academy-' + new Date().toISOString().slice(0, 10) + '.xlsx';
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="' + name + '"', 'Cache-Control': 'no-store' });
    return fs.createReadStream(DATA_FILE).pipe(res);
  }

  if (pathname === '/api/import-excel' && req.method === 'POST') {
    const buf = await readBody(req);
    let state;
    try { state = checkState(await excel.readBuffer(buf)); } catch (e) { return send(res, 400, { error: e.message }); }
    return serialized(async () => {
      const version = await save(state);
      send(res, 200, { version, students: state.students.length, subjects: state.subjects.length });
    });
  }

  if (pathname === '/api/status') return send(res, 200, { ok: true, file: DATA_FILE, version: fileVersion() });

  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
  send(res, 405, 'Method not allowed');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    const status = err.code === 'LOCKED' ? 423 : err.status || (err instanceof SyntaxError ? 400 : 500);
    if (status >= 500) console.error(err);
    if (!res.headersSent) send(res, status, { error: err.message });
  });
});

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
}

if (require.main === module) {
  server.listen(PORT, HOST, async () => {
    console.log('\n  Cerebrox Learning Academy is running.');
    console.log('  Open in your browser:  http://localhost:' + PORT);
    if (HOST === '0.0.0.0') for (const ip of lanAddresses()) console.log('  Other computers:       http://' + ip + ':' + PORT);
    console.log('  Excel data file:       ' + DATA_FILE);
    try {
      const c = await current();
      console.log(c.state ? '  Loaded ' + c.state.students.length + ' students, ' + c.state.subjects.length + ' subjects.' : '  No data file yet. It will be created on the first save.');
    } catch (e) {
      console.error('  WARNING: could not read the Excel file: ' + e.message);
    }
    console.log('\n  Keep this window open while using the app. Press Ctrl+C to stop.\n');
  });
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.error('\n  Port ' + PORT + ' is already in use. Is the app already running? Open http://localhost:' + PORT + '\n');
    else console.error(e);
    process.exit(1);
  });
}

module.exports = { server };
