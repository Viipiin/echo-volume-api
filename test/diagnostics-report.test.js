const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readEvents, summarize, formatText, parseSince } = require('../diagnostics-report');

const at = (s) => new Date(s).getTime();
let n = 0;
const ev = (t, kind, data, device = 'S1') => ({ id: `e${++n}`, t: at(t), kind, device, src: null, ref: null, data });
function dirWith(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diagr-'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}
const nd = (...events) => events.map((e) => JSON.stringify(e)).join('\n') + '\n';

test('skips a half-written last line', () => {
  const dir = dirWith({ '2026-12-11.ndjson': nd(ev('2026-12-11T10:00:00', 'player', {}), ev('2026-12-11T10:00:05', 'player', {})) + '{"id":"x","t":17' });
  assert.equal(readEvents(dir, { since: at('2026-12-11T00:00:00'), until: at('2026-12-11T23:00:00') }).length, 2);
});

test('reads across midnight', () => {
  const dir = dirWith({
    '2026-12-10.ndjson': nd(ev('2026-12-10T20:00:00', 'player', {})),
    '2026-12-11.ndjson': nd(ev('2026-12-11T23:30:00', 'player', {})),
    '2026-12-12.ndjson': nd(ev('2026-12-12T00:10:00', 'player', {})),
  });
  const r = readEvents(dir, { since: parseSince('24h', at('2026-12-12T01:00:00')), until: at('2026-12-12T01:00:00') });
  assert.deepEqual(r.map((e) => new Date(e.t).getDate()), [11, 12]);
});

test('filters by device name using the latest system event, keeping events for every Echo', () => {
  const dir = dirWith({
    '2026-12-11.ndjson': nd(
      ev('2026-12-11T09:00:00', 'system', { what: 'ready', devices: { S1: 'Old name' } }, null),
      ev('2026-12-11T09:30:00', 'system', { what: 'ready', devices: { S1: 'Sonu', S2: 'Show 8 Hallway' } }, null),
      ev('2026-12-11T10:00:00', 'player', {}, 'S1'),
      ev('2026-12-11T10:00:01', 'player', {}, 'S2'),
      ev('2026-12-11T10:00:02', 'gate', { what: 'throttled' }, null),
    ),
  });
  const r = readEvents(dir, { since: at('2026-12-11T00:00:00'), until: at('2026-12-11T23:00:00'), device: 'sonu' });
  assert.deepEqual(r.filter((e) => e.kind !== 'system').map((e) => e.device), ['S1', null]);
});

test('summarize groups findings by code, problems first, with the events around each example', () => {
  const events = [
    ev('2026-12-11T10:00:00', 'system', { what: 'ready', devices: { S1: 'Sonu' } }, null),
    ev('2026-12-11T10:00:00', 'queue', { what: 'sent' }),
    ev('2026-12-11T10:00:30', 'finding', { code: 'SLOW_START', severity: 'warning', text: 'Took 30s' }),
    ev('2026-12-11T10:05:00', 'queue', { what: 'moved', reason: 'ended' }),
    ev('2026-12-11T10:05:00', 'finding', { code: 'SONG_CUT_SHORT', severity: 'problem', text: 'a' }),
    ev('2026-12-11T10:09:00', 'finding', { code: 'SONG_CUT_SHORT', severity: 'problem', text: 'b' }),
    ev('2026-12-11T10:20:00', 'finding', { code: 'SONG_CUT_SHORT', severity: 'problem', text: 'c' }),
    ev('2026-12-11T10:21:00', 'gate', { what: 'throttled', waited: 40000 }, null),
    ev('2026-12-11T10:22:00', 'gate', { what: 'held', waited: 12000 }, null),
    ev('2026-12-11T10:23:00', 'error', { where: 'x', message: 'Timeout' }),
    ev('2026-12-11T10:24:00', 'error', { where: 'x', message: 'Timeout' }),
  ];
  const s = summarize(events);
  assert.deepEqual(s.findings.map((f) => [f.code, f.count]), [['SONG_CUT_SHORT', 3], ['SLOW_START', 1]]);
  const cut = s.findings[0];
  assert.deepEqual(cut.examples.map((x) => x.finding.data.text), ['c', 'b']); // latest first
  assert.equal(cut.first, at('2026-12-11T10:05:00'));
  assert.equal(cut.last, at('2026-12-11T10:20:00'));
  const slow = s.findings[1].examples[0].around.map((e) => e.kind);
  assert.ok(slow.includes('queue')); // 30 s before the finding
  assert.equal(s.gate.throttles, 1);
  assert.equal(s.gate.held, 1);
  assert.equal(s.gate.heldMax, 40000);
  assert.deepEqual(s.errors, [{ message: 'Timeout', count: 2 }]);
  assert.equal(s.devices.S1, 'Sonu');
  assert.equal(s.counts.finding, 4);
  const text = formatText(s);
  assert.ok(text.indexOf('SONG_CUT_SHORT') < text.indexOf('SLOW_START'));
});

test('summarize of nothing says so', () => {
  const s = summarize([]);
  assert.deepEqual(s.findings, []);
  assert.match(formatText(s), /No events/);
});

test('parseSince', () => {
  const now = at('2026-12-11T12:00:00');
  assert.equal(parseSince('24h', now), now - 24 * 3600000);
  assert.equal(parseSince('7d', now), now - 7 * 86400000);
  assert.equal(parseSince('90m', now), now - 90 * 60000);
  assert.equal(parseSince('2026-12-10T08:00:00', now), at('2026-12-10T08:00:00'));
  assert.equal(parseSince(undefined, now), now - 24 * 3600000);
});

test('resolves a device name from a system event outside the window (I1)', () => {
  const dir = dirWith({
    '2026-12-09.ndjson': nd(ev('2026-12-09T08:00:00', 'system', { what: 'ready', devices: { S1: 'Sonu', S2: 'Show 8 Hallway' } }, null)),
    '2026-12-11.ndjson': nd(
      ev('2026-12-11T10:00:00', 'player', {}, 'S1'),
      ev('2026-12-11T10:00:01', 'player', {}, 'S2'),
      ev('2026-12-11T10:00:02', 'finding', { code: 'SONG_CUT_SHORT', severity: 'problem', text: 'x' }, 'S1'),
    ),
  });
  const r = readEvents(dir, { since: at('2026-12-11T09:00:00'), until: at('2026-12-11T23:00:00'), device: 'Sonu' });
  assert.deepEqual(r.map((e) => e.device), ['S1', 'S1']);
  const { deviceNamesIn } = require('../diagnostics-report');
  assert.equal(summarize(r, deviceNamesIn(dir)).findings.length, 1);
  assert.equal(summarize(r, deviceNamesIn(dir)).devices.S1, 'Sonu');
});

test('resolveDevice says when a name is unknown (I1)', () => {
  const { resolveDevice } = require('../diagnostics-report');
  const dir = dirWith({ '2026-12-09.ndjson': nd(ev('2026-12-09T08:00:00', 'system', { what: 'ready', devices: { S1: 'Sonu' } }, null)) });
  assert.deepEqual([...resolveDevice(dir, 'sonu')], ['S1']);
  assert.deepEqual([...resolveDevice(dir, 'S1')], ['S1']);
  assert.equal(resolveDevice(dir, 'Kitchen'), null);
});

const { healthNote } = require('../diagnostics-report');

test('healthNote: problems counted for the week, the worst first, in plain words', () => {
  const s = { findings: [
    { code: 'SONG_CUT_SHORT', severity: 'problem', count: 2 },
    { code: 'COMMAND_HELD', severity: 'warning', count: 5 },
    { code: 'ALEXA_BAD_REPLY', severity: 'problem', count: 1 },
  ], gate: { throttles: 4 } };
  const n = healthNote(s);
  assert.equal(n.problems, 3);
  assert.equal(n.title, 'Echo Volume this week: 3 problems');
  assert.match(n.body, /^song cut short ×2, alexa bad reply ×1, command held ×5/);
  assert.match(n.body, /Amazon throttled 4 times/);
});

test('healthNote: a quiet week says so', () => {
  const n = healthNote({ findings: [], gate: { throttles: 0 } });
  assert.equal(n.problems, 0);
  assert.equal(n.title, 'Echo Volume this week: no problems');
});
