// Run with: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cla-srv-'));
process.env.DATA_FILE = path.join(dir, 'academy.xlsx');
const { server } = require('../server.js');

function emptyState(name) {
  return { version: 1, settings: { academyName: name, currency: 'Rs', teacherShare: 70, payoutBasis: 'collected', billingStart: '2026-01' }, counters: { student: 0, receipt: 0 }, teachers: [{ id: 't1', name: 'T', phone: '', sharePct: '', notes: '' }], subjects: [], students: [], invoices: [], payouts: [] };
}

test('server API: load, save, conflict, download, static files', async (t) => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (body) => fetch(base + '/api/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  let r = await (await fetch(base + '/api/data')).json();
  assert.equal(r.state, null);
  assert.equal(r.version, 'none');

  let res = await post({ version: 'none', state: emptyState('First') });
  assert.equal(res.status, 200);
  const v1 = (await res.json()).version;
  assert.ok(fs.existsSync(process.env.DATA_FILE));

  r = await (await fetch(base + '/api/data')).json();
  assert.equal(r.state.settings.academyName, 'First');
  assert.equal(r.version, v1);

  res = await post({ version: v1, state: emptyState('Second') });
  assert.equal(res.status, 200);

  // A stale client (still on v1) must not overwrite newer data.
  res = await post({ version: v1, state: emptyState('Stale') });
  assert.equal(res.status, 409);
  r = await (await fetch(base + '/api/data')).json();
  assert.equal(r.state.settings.academyName, 'Second');

  res = await fetch(base + '/api/excel');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /spreadsheetml/);
  const xlsx = Buffer.from(await res.arrayBuffer());

  res = await fetch(base + '/api/import-excel', { method: 'POST', body: xlsx });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).subjects, 0);

  res = await fetch(base + '/api/import-excel', { method: 'POST', body: Buffer.from('not excel') });
  assert.equal(res.status, 400);

  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/js/calc.js')).status, 200);
  assert.equal((await fetch(base + '/server.js')).status, 404);
  assert.equal((await fetch(base + '/data/academy.xlsx')).status, 404);
  assert.equal((await fetch(base + '/js/..%2fserver.js')).status, 404);
});
