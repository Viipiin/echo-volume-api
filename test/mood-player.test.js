const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const M = require('../moods');

// mood-player.js with a fake Echo: playlistPlay keeps the list it was given, so its items (and more()) can be read
function player() {
  const store = { moods: M.migrate({}), notify: {}, musicDevice: 'S1' };
  const dev = { serialNumber: 'S1', accountName: 'Echo', online: true };
  const seen = { list: null };
  const mp = require('../mood-player')({
    alexa: { sendCommand: (_s, _c, _v, cb) => cb(null) }, p: (fn) => new Promise((res, rej) => fn((e, r) => (e ? rej(e) : res(r)))),
    store, saveStore() {}, events: new EventEmitter(), httpErr: (s, m) => Object.assign(new Error(m), { status: s }), wrap: (f) => f,
    musicDevice: () => dev, getVolume: async () => 30, setVolume: async () => {}, setSleep: () => null,
    playlistPlay: async (_d, list) => { seen.list = list; }, playlistStep: async () => {}, stopPlaylist: () => {}, playerInfo: async () => ({}),
  });
  return { mp, store, seen };
}
const langOf = (m, q) => Object.entries(m.phrases).find(([, ps]) => ps.some((p) => p.split('|')[0] === q))?.[0];

// A mix promises a different language each phrase. Phrases heard in the last 3 days were left out before the language
// was chosen, so once one language's were all heard, only another's were left: Lounge played Punjabi 4 times running.
test('a mix takes turns between languages even when one language\'s phrases were all heard lately', async () => {
  const { mp, store, seen } = player();
  const m = M.builtInMood('lounge');
  for (const l of ['hindi', 'english']) for (const p of m.phrases[l]) store.moods.seen[`lounge|${p.split('|')[0]}`] = Date.now();
  await mp.play({ moodId: 'lounge', language: 'mix', vocals: 'any', frequencyLayer: null });
  const items = [...seen.list.items, ...(await seen.list.more()), ...(await seen.list.more())];
  const langs = items.map((x) => langOf(m, x.query));
  for (let i = 1; i < langs.length; i++) assert.notEqual(langs[i], langs[i - 1], langs.join(','));
  await mp.stop(false);
});

test('the language chosen on the Moods screen is kept for the tray and scenes; one from a scene is not', async () => {
  const { mp, store } = player();
  await mp.play({ moodId: 'chill', language: 'punjabi', remember: true });
  assert.equal(store.moods.prefs.language, 'punjabi');
  await mp.play({ moodId: 'chill', language: 'english' });
  assert.equal(store.moods.prefs.language, 'punjabi');
  await mp.play({ moodId: 'chill' });
  assert.equal(mp.now().opts.language, 'punjabi');
  await mp.stop(false);
});

test('each phrase has a time limit for long-form tracks, except in a mood that is all frequency', async () => {
  const { mp, seen } = player();
  await mp.play({ moodId: 'reading', frequencyLayer: 'hz432' });
  const byLayer = Object.fromEntries(seen.list.items.concat(await seen.list.more()).map((x) => [x.layer, x.maxMs]));
  assert.deepEqual(byLayer, { mood: 20 * 60000, frequency: 8 * 60000 });
  await mp.play({ moodId: 'sleep' });
  assert.ok(seen.list.items.every((x) => x.maxMs === null));
  await mp.stop(false);
});

test("a mood's own tracks per phrase is used (Dance: 8), the default otherwise", async () => {
  const { mp, seen } = player();
  await mp.play({ moodId: 'dance', language: 'mix', vocals: 'any' });
  assert.ok(seen.list.items.every((x) => x.tracks === 8 && x.layer === 'mood'));
  await mp.play({ moodId: 'party', frequencyLayer: null });
  assert.ok(seen.list.items.every((x) => x.tracks === 4));
  await mp.stop(false);
});

// Dance has one playlist for Hindi and one for Punjabi: leaving out the last 3 phrases before choosing the language
// left only English after those two had played (English twice running)
test('a mix takes turns between languages that have only one phrase each', async () => {
  const { mp, seen } = player();
  await mp.play({ moodId: 'dance', language: 'mix', vocals: 'any' });
  const items = [...seen.list.items, ...(await seen.list.more()), ...(await seen.list.more()), ...(await seen.list.more())];
  const langs = items.map((x) => langOf(M.builtInMood('dance'), x.query));
  for (let i = 1; i < langs.length; i++) assert.notEqual(langs[i], langs[i - 1], langs.join(','));
  await mp.stop(false);
});
