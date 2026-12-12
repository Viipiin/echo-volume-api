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

const { countMisses, signedOut } = require('../queue-logic');

test('three songs in a row that never start stop the queue', () => {
  let m = 0, r;
  for (const reason of ['never-started', 'stale', 'never-started']) ({ misses: m, ...r } = countMisses(m, { act: 'next', reason }));
  assert.equal(m, 3);
  assert.equal(r.stop, true);
});

test('a song that starts sets the count back', () => {
  let { misses } = countMisses(0, { act: 'next', reason: 'never-started' });
  ({ misses } = countMisses(misses, { act: 'next', reason: 'stale' }));
  ({ misses } = countMisses(misses, { act: 'adopt' }));
  const r = countMisses(misses, { act: 'next', reason: 'never-started' });
  assert.deepEqual(r, { misses: 1, stop: false });
});

test('songs that played to the end or were skipped are not misses', () => {
  assert.deepEqual(countMisses(2, { act: 'next', reason: 'ended' }), { misses: 2, stop: false });
  assert.deepEqual(countMisses(2, { act: 'next', reason: 'outside' }), { misses: 2, stop: false });
  assert.deepEqual(countMisses(2, { act: 'playing' }), { misses: 2, stop: false });
});

test('signedOut recognises an expired Amazon sign-in', () => {
  assert.equal(signedOut('401 Unauthorized'), true);
  assert.equal(signedOut(new Error('Unauthorized')), true);
  assert.equal(signedOut('Too many requests'), false);
  assert.equal(signedOut(null), false);
});

// 2026-12-12: server.js passed `podcast && fn`, i.e. false for a song; `false?.()` throws ("podcastMiss is not a
// function", 108 times in 9 minutes), so no song was ever adopted and each was judged never-started at its end
test('a song (no podcast check) is adopted when it starts', () => {
  for (const podcastMiss of [false, null, undefined]) {
    const state = { title: null, prevTitle: null, idle: 0, pos: null };
    const r = judgeCheck(state, { state: 'PLAYING', infoText: { title: 'Kasoor' }, progress: { mediaProgress: 2, mediaLength: 197 } },
      { since: 12000, now: NOW, title: 'Kasoor', podcastMiss });
    assert.equal(r.act, 'adopt');
    assert.equal(state.title, 'Kasoor');
  }
});

const { titleBefore, longTrackDue } = require('../queue-logic');

test('the song before counts when it was paused, not only playing, and only while the read is fresh', () => {
  const read = (state, at) => ({ at, info: { state, infoText: { title: 'Na Tum Jano Na Hum' } } });
  assert.equal(titleBefore(read('PLAYING', NOW - 5000), NOW), 'Na Tum Jano Na Hum');
  assert.equal(titleBefore(read('PAUSED', NOW - 5000), NOW), 'Na Tum Jano Na Hum');
  assert.equal(titleBefore(read('IDLE', NOW - 5000), NOW), null);
  assert.equal(titleBefore(read('PAUSED', NOW - 40000), NOW), null);
  assert.equal(titleBefore(undefined, NOW), null);
});

test('a song that never started while the Echo shows the paused song before moves on', () => {
  const state = { title: null, prevTitle: 'Na Tum Jano Na Hum', idle: 0, pos: null };
  const paused = { state: 'PAUSED', infoText: { title: 'Na Tum Jano Na Hum' }, progress: { mediaProgress: 147, mediaLength: 383 } };
  const acts = [1, 2, 3].map(() => judgeCheck(state, paused, { since: 20000, now: NOW }).act);
  assert.deepEqual(acts, ['wait', 'wait', 'next']);
});

// A mood phrase's turn ends after its tracks; a long-form track (White Noise 90 Minutes, an 8-hour ambient track) never
// changes title, which held Study on one phrase for 8.8 hours
test('a long-form track ends a mood phrase once its time is up; songs and an untimed phrase never do', () => {
  const MIN = 60000;
  const item = { sentAt: NOW - 21 * MIN, maxMs: 20 * MIN };
  const long = { state: 'PLAYING', progress: { mediaProgress: 1200, mediaLength: 5415 } };
  const song = { state: 'PLAYING', progress: { mediaProgress: 200, mediaLength: 240 } };
  assert.equal(longTrackDue(item, long, NOW), true);
  assert.equal(longTrackDue(item, song, NOW), false);
  assert.equal(longTrackDue({ ...item, sentAt: NOW - 5 * MIN }, long, NOW), false);
  assert.equal(longTrackDue({ sentAt: NOW - 600 * MIN, maxMs: null }, long, NOW), false);
  assert.equal(longTrackDue({ sentAt: null, maxMs: 20 * MIN }, long, NOW), false);
});
