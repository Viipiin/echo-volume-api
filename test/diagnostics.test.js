const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDiagnostics } = require('../diagnostics');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'diag-'));
const lines = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const at = (s) => new Date(s).getTime(); // local time, like the file names

test('writes one line per event to the file for its local date', async () => {
  const dir = tmp();
  let now = at('2026-12-11T23:59:59');
  const diag = createDiagnostics({ dir, now: () => now, log: () => {} });
  diag.record('player', { state: 'PLAYING' }, { device: 'S1' });
  diag.record('player', { state: 'IDLE' }, { device: 'S1' });
  diag.record('queue', { what: 'moved' }, { device: 'S1', src: 'queue', ref: 'e1' });
  now = at('2026-12-12T00:00:01');
  diag.record('player', { state: 'PLAYING' }, { device: 'S1' });
  await diag.flush();
  const a = lines(path.join(dir, '2026-12-11.ndjson')), b = lines(path.join(dir, '2026-12-12.ndjson'));
  assert.equal(a.length, 3);
  assert.equal(b.length, 1);
  for (const e of [...a, ...b]) { assert.ok(e.kind); assert.equal(typeof e.t, 'number'); assert.ok(e.id); }
  assert.equal(a[2].ref, 'e1');
  assert.equal(a[2].src, 'queue');
  assert.equal(new Set([...a, ...b].map((e) => e.id)).size, 4);
});

test('drops secrets', async () => {
  const dir = tmp();
  const diag = createDiagnostics({ dir, log: () => {} });
  diag.record('push', { cookie: 'x', csrf: 'y', title: 't' });
  await diag.flush();
  const [e] = lines(path.join(dir, fs.readdirSync(dir)[0]));
  assert.equal(e.data.cookie, '•••');
  assert.equal(e.data.csrf, '•••');
  assert.equal(e.data.title, 't');
});

test('keeps running when the folder cannot be written', async () => {
  const file = path.join(tmp(), 'a-file');
  fs.writeFileSync(file, 'x');
  const said = [];
  const diag = createDiagnostics({ dir: path.join(file, 'diagnostics'), log: (m) => said.push(m) });
  const e = diag.record('error', { where: 'test', message: 'boom' });
  assert.equal(e.kind, 'error');
  await diag.flush();
  diag.record('error', { where: 'test', message: 'again' });
  await diag.flush();
  assert.equal(diag.recent().length, 2);
  assert.equal(said.length, 1); // told once, not on every flush
});

test('prunes files older than 14 days', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, '2026-11-20.ndjson'), '');
  fs.writeFileSync(path.join(dir, '2026-12-10.ndjson'), '');
  fs.writeFileSync(path.join(dir, 'notes.txt'), '');
  createDiagnostics({ dir, now: () => at('2026-12-11T12:00:00'), log: () => {} });
  assert.deepEqual(fs.readdirSync(dir).sort(), ['2026-12-10.ndjson', 'notes.txt']);
});

test('onEvent sees every event and its throw does not break recording', async () => {
  const dir = tmp();
  const seen = [];
  const diag = createDiagnostics({ dir, log: () => {}, onEvent: (e) => { seen.push(e.kind); if (e.kind === 'error') throw new Error('checker bug'); } });
  diag.record('player', {});
  diag.record('error', { message: 'x' });
  diag.record('push', {});
  await diag.flush();
  assert.deepEqual(seen, ['player', 'error', 'push']);
  assert.equal(lines(path.join(dir, fs.readdirSync(dir)[0])).length, 3);
});

test('recent filters by device and age', () => {
  let now = at('2026-12-11T10:00:00');
  const diag = createDiagnostics({ dir: tmp(), now: () => now, log: () => {} });
  diag.record('player', {}, { device: 'A' });
  now += 120000;
  diag.record('player', {}, { device: 'A' });
  diag.record('player', {}, { device: 'B' });
  assert.equal(diag.recent({ device: 'A' }).length, 2);
  assert.equal(diag.recent({ device: 'A', ms: 60000 }).length, 1);
});
