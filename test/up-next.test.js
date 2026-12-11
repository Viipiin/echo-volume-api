const test = require('node:test');
const assert = require('node:assert/strict');
const { upNext, sameTitle } = require('../up-next');

const song = (title, artist) => ({ type: 'song', title, subtitle: artist, query: `${title} by ${artist}`.toLowerCase() });

test('the 2026 "Qismat" search: other songs called Qismat are left out', () => {
  const played = song('Qismat', 'Ammy Virk');
  const results = [song('Qismat', 'B Praak'), song('Qismat (From "Qismat")', 'Ammy Virk'), song('Qismat 2', 'B Praak'), song('Qismat - Lofi', 'Ammy Virk'), song('Pind', 'Ammy Virk')];
  assert.deepEqual(upNext({ played, results }).map((x) => x.title), ['Pind']);
});

test("the artist's popular songs come first, taking turns with the other results", () => {
  const played = song('Kesariya', 'Arijit Singh');
  const artistSongs = [song('Tum Hi Ho', 'Arijit Singh'), song('Kesariya', 'Arijit Singh'), song('Channa Mereya', 'Arijit Singh')];
  const results = [song('Kesariya Rangu', 'Shreya Ghoshal'), song('Apna Bana Le', 'Arijit Singh')];
  // ("Kesariya Rangu" is another song: only the same title, or it with a number, counts as the same)
  assert.deepEqual(upNext({ played, results, artistSongs }).map((x) => x.title), ['Tum Hi Ho', 'Kesariya Rangu', 'Channa Mereya', 'Apna Bana Le']);
});

test('no song twice, never the one playing, at most `max`', () => {
  const played = song('A', 'X');
  const artistSongs = Array.from({ length: 40 }, (_, i) => song(`S${i}`, 'X'));
  const results = [song('S1', 'X'), ...Array.from({ length: 40 }, (_, i) => song(`R${i}`, 'Y'))];
  const out = upNext({ played, results, artistSongs, max: 50 });
  assert.equal(out.length, 50);
  assert.equal(new Set(out.map((x) => x.query)).size, 50);
  assert.ok(!out.some((x) => x.title === 'A'));
});

test('sameTitle ignores brackets, version tags and case', () => {
  assert.equal(sameTitle('Tujhko', 'TUJHKO (Reprise)'), true);
  assert.equal(sameTitle('Sad Songs', 'Sad Songs - Slowed'), true);
  assert.equal(sameTitle('Tujhko', 'Tujhse Naraz'), false);
});
