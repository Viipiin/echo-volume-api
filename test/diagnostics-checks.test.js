const test = require('node:test');
const assert = require('node:assert/strict');
const { createChecks, SLOW_START_MS, UNVERIFIED_MS, PUSH_DOWN_MS } = require('../diagnostics-checks');

// A checker fed hand-made events; returns the findings it raised
function setup() {
  const found = [];
  const checks = createChecks({ emit: (code, severity, text, evidence, device) => found.push({ code, severity, text, evidence, device }) });
  let n = 0;
  const T0 = Date.parse('2026-12-11T19:00:00');
  const ev = (t, kind, data, device = 'S1') => { const e = { id: `e${++n}`, t: T0 + t, kind, device, src: null, ref: null, data }; checks.onEvent(e); return e; };
  return { found, checks, ev, T0, codes: () => found.map((f) => f.code) };
}

test('SONG_CUT_SHORT: the app moved on before 80% of a song that started', () => {
  const { found, ev } = setup();
  const e = ev(0, 'queue', { what: 'moved', reason: 'ended', started: true, pos: 60, len: 200, station: false });
  assert.equal(found.length, 1);
  assert.equal(found[0].code, 'SONG_CUT_SHORT');
  assert.equal(found[0].severity, 'problem');
  assert.deepEqual(found[0].evidence, [e.id]);
  assert.equal(found[0].device, 'S1');
});

test('outside skip is not cut short', () => {
  const { codes, ev } = setup();
  ev(0, 'queue', { what: 'moved', reason: 'outside', started: true, pos: 60, len: 200 });
  ev(1, 'queue', { what: 'moved', reason: 'user-next', started: true, pos: 30, len: 200 });
  ev(2, 'queue', { what: 'moved', reason: 'ended', started: true, pos: 190, len: 200 });
  assert.deepEqual(codes(), []);
});

test('SONG_NEVER_STARTED: moved on from a song that never played', () => {
  const { found, ev } = setup();
  ev(0, 'queue', { what: 'moved', reason: 'stale', started: false });
  assert.deepEqual(found.map((f) => [f.code, f.severity]), [['SONG_NEVER_STARTED', 'warning']]);
});

test('the 5.4.0 sequence is out of step', () => {
  const { found, ev } = setup();
  ev(0, 'queue', { what: 'adopted', want: 'Mere Dholna (Arijit Version)', title: 'Chal Tere Ishq Mein - Neeti Mohan & Vishal Mishra Vocals Only' });
  assert.deepEqual(found.map((f) => [f.code, f.severity]), [['QUEUE_OUT_OF_STEP', 'problem']]);
});

test('queued twice is not out of step', () => {
  const { codes, ev } = setup();
  ev(0, 'queue', { what: 'adopted', want: 'Tujhko by Pritam', title: 'Tujhko' });
  assert.deepEqual(codes(), []);
});

test('SLOW_START: the new song showed up more than 20 s after the command went out', () => {
  const { found, ev } = setup();
  ev(0, 'player', { state: 'PLAYING', title: 'Old' });
  const sent = ev(1000, 'music', { what: 'sent', cmd: 'play', query: 'New by X' });
  ev(1000 + SLOW_START_MS + 5000, 'player', { state: 'PLAYING', title: 'New' });
  assert.deepEqual(found.map((f) => [f.code, f.severity]), [['SLOW_START', 'warning']]);
  assert.equal(found[0].evidence[0], sent.id);
});

test('song started quickly is not slow', () => {
  const { codes, ev, checks, T0 } = setup();
  ev(0, 'player', { state: 'PLAYING', title: 'Old' });
  ev(1000, 'music', { what: 'sent', cmd: 'play', query: 'New' });
  ev(7000, 'player', { state: 'PLAYING', title: 'New' });
  checks.tick(T0 + 120000);
  assert.deepEqual(codes(), []);
});

test('a PLAYING push counts as the start when no player read comes', () => {
  const { codes, ev, checks, T0 } = setup();
  ev(1000, 'music', { what: 'sent', cmd: 'next' });
  ev(5000, 'push', { name: 'ws-audio-player-state-change', audioPlayerState: 'PLAYING' });
  checks.tick(T0 + 120000);
  assert.deepEqual(codes(), []);
});

test('UNVERIFIED_START: nothing seen within 60 s is info, not a problem', () => {
  const { found, ev, checks, T0 } = setup();
  ev(0, 'music', { what: 'sent', cmd: 'play' });
  checks.tick(T0 + UNVERIFIED_MS - 1000);
  assert.equal(found.length, 0);
  checks.tick(T0 + UNVERIFIED_MS + 1000);
  assert.deepEqual(found.map((f) => [f.code, f.severity]), [['UNVERIFIED_START', 'info']]);
});

test('COMMAND_HELD: throttled, or held more than 10 s', () => {
  const { codes, ev } = setup();
  ev(0, 'gate', { what: 'held', waited: 9000 });
  ev(1, 'gate', { what: 'held', waited: 41000, path: '/api/behaviors/preview' });
  ev(2, 'gate', { what: 'throttled', waited: 45000 });
  ev(3, 'gate', { what: 'recovered' });
  assert.deepEqual(codes(), ['COMMAND_HELD', 'COMMAND_HELD']);
});

test('ALERT_NOT_STOPPED: still ringing when read back after Stop', () => {
  const { found, ev } = setup();
  ev(0, 'alert', { what: 'readback', after: 'stop', alertId: 'a1', ringing: false });
  ev(1, 'alert', { what: 'readback', after: 'cancel', alertId: 'a2', ringing: true, listed: true });
  ev(2, 'alert', { what: 'readback', after: 'stop', alertId: 'a3', ringing: true });
  assert.deepEqual(found.map((f) => [f.code, f.severity]), [['ALERT_NOT_STOPPED', 'problem']]);
});

test('ALEXA_BAD_REPLY', () => {
  const { found, ev } = setup();
  ev(0, 'reply', { id: 'x', title: 'Play', heard: 'play foo', said: "I couldn't find foo on Apple Music", bad: true });
  ev(1, 'reply', { id: 'y', title: 'Play', heard: 'play bar', said: '', bad: false });
  assert.deepEqual(found.map((f) => [f.code, f.severity]), [['ALEXA_BAD_REPLY', 'warning']]);
});

test('USER_RETRY: the same action again within 15 s, or Stop then Delete', () => {
  const { codes, ev } = setup();
  ev(0, 'command', { title: 'Pause music', status: 'ok' });
  ev(9000, 'command', { title: 'Pause music', status: 'ok' });
  ev(60000, 'command', { title: 'Next track', status: 'ok' });
  ev(62000, 'command', { title: 'Next track', status: 'ok' }); // skipping two songs is not a retry
  ev(70000, 'command', { title: 'Volume 40', status: 'ok' });
  ev(71000, 'command', { title: 'Volume 40', status: 'ok' });
  ev(100000, 'command', { title: 'POST /alerts/stop', status: 'ok' });
  ev(111000, 'command', { title: 'POST /alerts/delete', status: 'ok' });
  assert.deepEqual(codes(), ['USER_RETRY', 'USER_RETRY']);
});

test('PUSH_DOWN: disconnected for more than 2 minutes', () => {
  const { codes, ev, checks, T0 } = setup();
  ev(0, 'push', { name: 'ws-disconnect' }, null);
  ev(30000, 'push', { name: 'ws-connect' }, null);
  checks.tick(T0 + PUSH_DOWN_MS + 60000);
  assert.deepEqual(codes(), []);
  ev(200000, 'push', { name: 'ws-disconnect' }, null);
  checks.tick(T0 + 200000 + PUSH_DOWN_MS + 1000);
  checks.tick(T0 + 200000 + PUSH_DOWN_MS + 6000);
  assert.deepEqual(codes(), ['PUSH_DOWN']);
});

test('REPEATED_ERROR: the same error 3 times in 10 minutes, raised once', () => {
  const { codes, ev } = setup();
  ev(0, 'error', { where: 'playlistCheck', message: 'Timeout' });
  ev(60000, 'error', { where: 'playlistCheck', message: 'Timeout' });
  ev(70000, 'error', { where: 'push', message: 'Other' });
  ev(120000, 'error', { where: 'playlistCheck', message: 'Timeout' });
  ev(130000, 'error', { where: 'playlistCheck', message: 'Timeout' });
  assert.deepEqual(codes(), ['REPEATED_ERROR']);
});

test('a title with no Latin words that matches is not out of step (I2)', () => {
  const { codes, ev } = setup();
  ev(0, 'queue', { what: 'adopted', want: 'तुम ही हो', title: 'तुम ही हो' });
  ev(1, 'queue', { what: 'adopted', want: 'Yo', title: 'Yo' });
  ev(2, 'queue', { what: 'adopted', want: 'तुम ही हो by Arijit Singh', title: 'तुम ही हो' });
  assert.deepEqual(codes(), []);
});

test('a title with no Latin words that differs is out of step (I2)', () => {
  const { codes, ev } = setup();
  ev(0, 'queue', { what: 'adopted', want: 'तुम ही हो', title: 'Chal Tere Ishq Mein' });
  assert.deepEqual(codes(), ['QUEUE_OUT_OF_STEP']);
});

test('automation and different targets are not retries (I3)', () => {
  const { codes, ev } = setup();
  ev(0, 'command', { title: 'Smart home: turnOff', source: 'scene', target: '{"id":"light-1"}' }, null);
  ev(1000, 'command', { title: 'Smart home: turnOff', source: 'scene', target: '{"id":"light-1"}' }, null);
  ev(20000, 'command', { title: 'Smart home: turnOff', source: 'pc', target: '{"id":"light-1"}' }, null);
  ev(21000, 'command', { title: 'Smart home: turnOff', source: 'pc', target: '{"id":"light-2"}' }, null);
  ev(40000, 'command', { title: 'Mood: next phrase', source: 'pc' });
  ev(42000, 'command', { title: 'Mood: next phrase', source: 'pc' });
  ev(60000, 'command', { title: 'Queue: “A”', source: 'queue' });
  ev(61000, 'command', { title: 'Queue: “A”', source: 'queue' });
  assert.deepEqual(codes(), []);
});

test('the same user action on the same target is still a retry (I3)', () => {
  const { codes, ev } = setup();
  ev(0, 'command', { title: 'Smart home: turnOff', source: 'pc', target: '{"id":"light-1"}' }, null);
  ev(5000, 'command', { title: 'Smart home: turnOff', source: 'phone', target: '{"id":"light-1"}' }, null);
  assert.deepEqual(codes(), ['USER_RETRY']);
});

test('alertRinging: a repeating alarm is unknown, not stopped (I5)', () => {
  const { alertRinging } = require('../diagnostics-checks');
  const now = Date.parse('2026-12-11T07:30:20');
  assert.equal(alertRinging({ type: 'alarm', status: 'ON', repeating: true, at: now + 86400000 }, now), null);
  assert.equal(alertRinging({ type: 'alarm', status: 'ON', repeating: false, at: now - 20000 }, now), true);
  assert.equal(alertRinging({ type: 'timer', status: 'ON', at: now - 1000 }, now), true);
  assert.equal(alertRinging({ type: 'timer', status: 'OFF', at: null }, now), false);
  assert.equal(alertRinging({ type: 'timer', status: 'ON', at: now + 30000 }, now), false);
  assert.equal(alertRinging(null, now), false);
});

test('an unknown ringing state raises nothing (I5)', () => {
  const { codes, ev } = setup();
  ev(0, 'alert', { what: 'readback', after: 'stop', alertId: 'a1', ringing: null });
  assert.deepEqual(codes(), []);
});
