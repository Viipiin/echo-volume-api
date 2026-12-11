const test = require('node:test');
const assert = require('node:assert/strict');
const { outcome, recordPlay, scoreSongs, topArtists, buildMix } = require('../my-mix');

const song = (title, artist = 'Arijit Singh') => ({ type: 'song', title, subtitle: artist, query: `${title} by ${artist}`.toLowerCase() });

test('outcome: played to the end, skipped early, or neither', () => {
  assert.equal(outcome({ reason: 'ended' }), 'ended');
  assert.equal(outcome({ reason: 'crossfade' }), 'ended');
  assert.equal(outcome({ reason: 'user-next', pos: 20, len: 240 }), 'skipped');
  assert.equal(outcome({ reason: 'outside', pos: 30, len: 240 }), 'skipped');
  assert.equal(outcome({ reason: 'user-next', pos: 230, len: 240 }), 'ended'); // Next in the last seconds
  assert.equal(outcome({ reason: 'user-next', pos: 150, len: 240 }), null);
  assert.equal(outcome({ reason: 'never-started' }), null);
  assert.equal(outcome({ reason: 'user-next', pos: null, len: null }), 'skipped');
});

test('recordPlay counts per song and keeps the newest `max`', () => {
  const taste = {};
  recordPlay(taste, song('A'), 'ended', 1);
  recordPlay(taste, song('A'), 'skipped', 2);
  recordPlay(taste, song('B'), 'ended', 3);
  assert.deepEqual([taste['a by arijit singh'].ends, taste['a by arijit singh'].skips], [1, 1]);
  recordPlay(taste, song('C'), 'ended', 4, 2);
  assert.deepEqual(Object.keys(taste).sort(), ['b by arijit singh', 'c by arijit singh']);
});

test('scoreSongs: favourites and songs played to the end rank first, skipped songs are left out', () => {
  const fav = song('Fav'), done = song('Done'), skipped = song('Skipped'), recent = song('Recent');
  const taste = {
    [done.query]: { item: done, ends: 3, skips: 0, at: 1 },
    [skipped.query]: { item: skipped, ends: 0, skips: 2, at: 2 },
    [fav.query]: { item: fav, ends: 0, skips: 0, at: 3 },
  };
  const out = scoreSongs({ taste, favorites: [fav, skipped], recent: [recent, skipped] });
  assert.deepEqual(out.map((x) => x.item.title), ['Done', 'Fav', 'Recent']);
});

test('topArtists: the main artists of the best-liked songs', () => {
  const scored = [{ item: song('A', 'Pritam, Arijit Singh'), score: 6 }, { item: song('B', 'KK'), score: 2 }, { item: song('C', 'Pritam'), score: 1 }];
  assert.deepEqual(topArtists(scored, 2), ['Pritam', 'KK']);
});

test('buildMix: liked songs take turns with new songs by those artists, nothing skipped or twice', () => {
  const liked = [song('L1'), song('L2'), song('L3')];
  const theirs = [song('L1'), song('N1'), song('Skipped'), song('N2')];
  const out = buildMix({ liked, discover: theirs, avoid: new Set([song('Skipped').query]), n: 10, rand: () => 0.5 });
  assert.equal(new Set(out.map((x) => x.query)).size, out.length);
  assert.ok(!out.some((x) => x.title === 'Skipped'));
  assert.deepEqual(out.map((x) => x.title).filter((t) => t.startsWith('N')).length, 2);
  assert.equal(out.length, 5);
  assert.ok(out[0].title.startsWith('L'));
});

test('recordPlay ignores keys that would reach Object.prototype', () => {
  const taste = {};
  for (const query of ['__proto__', 'constructor', 'prototype']) recordPlay(taste, { title: 'x', query }, 'ended', 1);
  assert.equal(({}).ends, undefined);
  assert.equal(({}).item, undefined);
  assert.deepEqual(Object.keys(taste), []);
});
