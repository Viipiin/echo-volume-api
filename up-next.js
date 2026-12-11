// Up next after a search (backlog #5). Playing a song from search results used to queue the rest of the results, and
// a search for one title finds mostly other songs of that title ("Qismat" queued 15 unrelated "Qismat"s). Now what
// follows is the artist's own popular songs, taking turns with the results that are other songs.
//
//   upNext({ played, results, artistSongs, max }) → song tiles to play after `played`
//   sameTitle(a, b): the same title once brackets, a " - Lofi" style tag and case are left out ("Qismat 2" too)

const norm = (t) => String(t || '').toLowerCase()
  .replace(/\s*[([][^)\]]*[)\]]/g, ' ') // (From "…"), (Reprise), [Live]
  .replace(/\s+[-–]\s+.*$/, '') // " - Lofi", " - Slowed"
  .replace(/[^a-z0-9ऀ-ॿ ]/g, ' ').replace(/\s+/g, ' ').trim();
function sameTitle(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return long === short || new RegExp(`^${short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\d+$`).test(long);
}

function upNext({ played, results = [], artistSongs = [], max = 50 }) {
  const seen = new Set([played?.query]);
  const keep = (x) => x && x.type === 'song' && !seen.has(x.query) && !sameTitle(x.title, played?.title) && seen.add(x.query);
  const a = artistSongs.filter(keep), r = results.filter(keep), out = [];
  while ((a.length || r.length) && out.length < max) {
    if (a.length) out.push(a.shift());
    if (r.length && out.length < max) out.push(r.shift());
  }
  return out;
}

module.exports = { upNext, sameTitle };
