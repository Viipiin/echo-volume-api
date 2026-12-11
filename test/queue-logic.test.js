const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { judgeCheck } = require('../queue-logic');

// One queue check from a recorded [PLTRACE] line (test/fixtures/queue-stale-transition.ndjson)
const lines = fs.readFileSync(path.join(__dirname, 'fixtures', 'queue-stale-transition.ndjson'), 'utf8')
  .split('\n').filter(Boolean).map((l) => JSON.parse(l));
const info = (l) => ({ state: l.state, infoText: { title: l.title }, progress: { mediaProgress: l.prog, mediaLength: l.len } });
const NOW = Date.parse('2026-12-11T19:20:32');

test('replays the 2026-12-11 transition without skipping', () => {
  const song0 = lines.find((l) => l.idx === 0 && l.runTitle).runTitle;
  const check = lines.find((l) => l.t === '19:20:32'); // #1 asked for; the Echo still shows #0 stopped at 349/350
  assert.equal(check.idx, 1);
  assert.equal(check.title, song0);
  const state = { title: null, prevTitle: song0, idle: 0, pos: null };
  const opts = { since: check.sinceSent * 1000, now: NOW };
  assert.notEqual(judgeCheck(state, info(check), opts).act, 'next');
  assert.notEqual(judgeCheck(state, info(check), opts).act, 'next');
  assert.deepEqual(judgeCheck(state, info(check), opts), { act: 'next', reason: 'stale' });
});

test('a song queued twice in a row is not stale', () => {
  const state = { title: null, prevTitle: 'Tujhko', idle: 0, pos: null };
  const r = judgeCheck(state, { state: 'PLAYING', infoText: { title: 'Tujhko' }, progress: { mediaProgress: 3, mediaLength: 200 } }, { since: 8000, now: NOW });
  assert.equal(r.act, 'adopt');
  assert.equal(state.title, 'Tujhko');
});

test('ended only after the song itself played', () => {
  const state = { title: null, prevTitle: 'Song before', idle: 0, pos: null };
  const r = judgeCheck(state, { state: 'IDLE', infoText: { title: 'Something else' }, progress: { mediaProgress: 349, mediaLength: 350 } }, { since: 12000, now: NOW });
  assert.equal(r.act, 'wait');
  assert.equal(state.idle, 1);
});

test('title change while playing is an outside move', () => {
  const state = { title: 'A', prevTitle: null, idle: 0, pos: null };
  assert.deepEqual(judgeCheck(state, { state: 'PLAYING', infoText: { title: 'B' }, progress: {} }, { since: 60000, now: NOW }), { act: 'next', reason: 'outside' });
});

test('stopped early ends the list', () => {
  const state = { title: 'A', prevTitle: null, idle: 0, pos: { at: NOW, progress: 30, length: 200 } };
  const idle = { state: 'IDLE', infoText: { title: 'A' }, progress: { mediaProgress: 35, mediaLength: 200 } };
  const opts = { since: 60000, now: NOW + 5000 };
  assert.equal(judgeCheck(state, idle, opts).act, 'wait');
  assert.equal(judgeCheck(state, idle, opts).act, 'wait');
  assert.deepEqual(judgeCheck(state, idle, opts), { act: 'stop', reason: 'stopped-on-echo' });
});

test('a song that played to its end moves on at once', () => {
  const state = { title: 'A', prevTitle: null, idle: 0, pos: { at: NOW, progress: 195, length: 200 } };
  assert.deepEqual(judgeCheck(state, { state: 'IDLE', infoText: { title: 'A' }, progress: { mediaProgress: 199, mediaLength: 200 } }, { since: 200000, now: NOW + 5000 }), { act: 'next', reason: 'ended' });
});

test('a podcast miss leaves the run as it was and moves on (M1, I2b)', () => {
  const state = { title: null, prevTitle: 'Song before', idle: 2, pos: null };
  const r = judgeCheck(state, { state: 'PLAYING', infoText: { title: 'Empire' }, progress: { mediaProgress: 4, mediaLength: 200 } },
    { since: 25000, now: NOW, title: 'Empire · Some Band', podcastMiss: () => true });
  assert.deepEqual(r, { act: 'next', reason: 'podcast-miss' });
  assert.equal(state.title, null);
  assert.equal(state.pos, null);
});

test('a podcast that did start is adopted (M1)', () => {
  const state = { title: null, prevTitle: null, idle: 0, pos: null };
  const r = judgeCheck(state, { state: 'PLAYING', infoText: { title: 'The a16z Show' }, progress: { mediaProgress: 4, mediaLength: 3000 } },
    { since: 25000, now: NOW, title: 'The a16z Show · Ep 1', podcastMiss: () => false });
  assert.equal(r.act, 'adopt');
  assert.equal(state.title, 'The a16z Show · Ep 1');
});
