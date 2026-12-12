const test = require('node:test');
const assert = require('node:assert/strict');
const { notePhrase, isRetired, phrasePool, BUILT_IN, builtInMood } = require('../moods');

// Alexa's "I couldn't find any … on Apple Music" is a definite answer, not a hiccup: retired at the first one
test('a phrase Alexa said it could not find is retired at once; one that only did not start gets a second try', () => {
  const s = { retired: {} };
  assert.equal(notePhrase(s, 'reading|quiet jazz piano', false, 1000, { definite: true }), 'retired');
  assert.equal(isRetired(s, 'reading|quiet jazz piano', 1001), true);
  assert.equal(notePhrase(s, 'reading|ambient piano', false, 1000), null);
  assert.equal(isRetired(s, 'reading|ambient piano', 1001), false);
});

// Each of these got "I couldn't find any … on Apple Music" on the Echo (diagnostics and phrase scores, December 2026)
const NOT_FOUND = {
  gratitude: ['sufi devotional', 'spiritual songs'], sunday: ['acoustic guitar morning'], reading: ['quiet jazz piano'],
  study: ['hindi lofi songs', 'soft hindi instrumental', 'mellow acoustic songs'], creative: ['neo soul instrumental'],
  feelgood: ['hindi upbeat songs', 'hindi happy hits', 'bollywood happy songs'],
};
test('built-in moods no longer carry phrases Apple Music did not have', () => {
  for (const [id, gone] of Object.entries(NOT_FOUND)) {
    const all = Object.values(builtInMood(id).phrases).flat().map((p) => p.split('|')[0]);
    for (const g of gone) assert.ok(!all.includes(g), `${id} still has "${g}"`);
  }
});

test('every built-in mood plays something for every language and vocals choice', () => {
  const langs = ['mix', 'instrumental', 'hindi', 'english', 'punjabi', 'sufiGhazal'];
  for (const m of BUILT_IN) for (const language of langs) for (const vocals of ['instrumental', 'light', 'any']) {
    assert.ok(phrasePool(m, { language, vocals }).length > 0, `${m.id}/${language}/${vocals}`);
  }
});

// Dance: Apple Music's Spatial Audio playlists, the names that played on the Echo (2026-12-12). "Hits in Spatial Audio"
// didn't: Alexa took "in spatial audio" for a speaker name. Asked with "shuffle", as a playlist asked by name starts at
// its first song every time.
test('Dance plays the Spatial Audio playlists, shuffled, for longer turns', () => {
  const d = builtInMood('dance');
  assert.equal(d.group, 'energy');
  assert.deepEqual(d.phrases, {
    english: ['shuffle dance in spatial audio', 'shuffle pop in spatial audio'],
    hindi: ['shuffle bollywood in spatial audio'],
    punjabi: ['shuffle punjabi in spatial audio'],
  });
  assert.equal(d.tracksPerPhrase, 8);
  assert.equal(BUILT_IN.filter((m) => m.tracksPerPhrase).length, 1);
});

// Reading with Hindi chosen played "quiet jazz piano": instrumental vocals ignored the language altogether
test('instrumental vocals take the chosen language\'s own instrumentals too', () => {
  const reading = builtInMood('reading');
  const pool = phrasePool(reading, { vocals: 'instrumental', language: 'hindi' });
  assert.ok(pool.some((x) => x.text === 'bollywood piano instrumental' && x.lang === 'hindi'));
  assert.ok(!pool.some((x) => x.text === 'soft hindi songs'));
  assert.ok(pool.some((x) => x.lang === 'instrumental'));
  const sufi = phrasePool(builtInMood('sunday'), { vocals: 'instrumental', language: 'sufiGhazal' });
  assert.ok(sufi.every((x) => x.lang === 'instrumental'), 'a language with no instrumentals of its own: instrumental only');
});

test('light and any vocals are as before', () => {
  const m = builtInMood('creative');
  const light = phrasePool(m, { vocals: 'light', language: 'hindi' });
  assert.deepEqual([...new Set(light.map((x) => x.lang))].sort(), ['hindi', 'instrumental']);
  const any = phrasePool(m, { vocals: 'any', language: 'mix' });
  assert.deepEqual([...new Set(any.map((x) => x.lang))].sort(), ['english', 'hindi', 'punjabi']);
  assert.ok(any.every((x) => x.energy >= 1));
});
