// My Mix (backlog #6): an endless queue of what's been liked here. Each song a queue moves on from is counted as
// played to the end or skipped (server.js, playlistStep) in store.taste; a mix is the favourites, the songs played to the
// end and the recent plays, minus the songs skipped more than played, taking turns with popular songs by the artists
// liked most (new to the mix). server.js plays it like a Surprise mix, topping it up near its end.
//
//   outcome({ reason, pos, len }) → 'ended' | 'skipped' | null    why the queue moved on (diagnostics 'moved' reasons)
//   recordPlay(taste, item, outcome, at, max)                      counts it, keeping the `max` most recent songs
//   scoreSongs({ taste, favorites, recent }) → [{ item, score }]   liked songs, best first; skipped ones left out
//   topArtists(scored, n) → names                                  main artists of the best-liked songs
//   buildMix({ liked, discover, avoid, n, rand }) → items          two liked songs, then one new, and so on

const SKIP_BEFORE = 0.5; // moved on before half the song: skipped
const END_AFTER = 0.9; // or after 90% of it: as good as played to the end
const mainArtist = (s) => (s || '').split(/,|&| feat\.? | x /i)[0].trim();

function outcome({ reason, pos = null, len = null }) {
  if (reason === 'ended' || reason === 'crossfade') return 'ended';
  if (reason !== 'user-next' && reason !== 'outside') return null; // never started, a mood moving on, Previous...
  if (!(len > 0) || pos == null) return 'skipped';
  const f = pos / len;
  return f >= END_AFTER ? 'ended' : f < SKIP_BEFORE ? 'skipped' : null;
}

// The query comes from the page: a key like "__proto__" would hand back Object.prototype and write onto every object
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function recordPlay(taste, item, result, at = Date.now(), max = 400) {
  if (typeof item?.query !== 'string' || !item.query || UNSAFE_KEYS.has(item.query) || !result) return;
  if (!Object.hasOwn(taste, item.query)) taste[item.query] = { item: null, ends: 0, skips: 0, at: 0 };
  const t = taste[item.query];
  t.item = { type: 'song', title: item.title, subtitle: item.subtitle, artwork: item.artwork || null, query: item.query, id: item.id ?? null };
  if (result === 'ended') t.ends++; else t.skips++;
  t.at = at;
  const all = Object.entries(taste);
  if (all.length > max) all.sort((a, b) => a[1].at - b[1].at).slice(0, all.length - max).forEach(([q]) => delete taste[q]);
}

const disliked = (t) => t && t.skips >= 2 && t.skips > t.ends;
function scoreSongs({ taste = {}, favorites = [], recent = [] }) {
  const by = new Map();
  const add = (item, pts) => {
    if (!item?.query || item.type !== 'song') return;
    const e = by.get(item.query) || { item, score: 0 };
    e.score += pts;
    by.set(item.query, e);
  };
  for (const t of Object.values(taste)) add(t.item, 2 * t.ends - t.skips);
  favorites.forEach((x) => add(x, 3));
  recent.forEach((x, i) => add(x, i < 10 ? 1 : 0.5));
  return [...by.values()].filter((e) => e.score > 0 && !disliked(taste[e.item.query])).sort((a, b) => b.score - a.score);
}

function topArtists(scored, n = 4) {
  const pts = new Map();
  for (const { item, score } of scored) { const a = mainArtist(item.subtitle); if (a) pts.set(a, (pts.get(a) || 0) + score); }
  return [...pts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([a]) => a);
}

// Liked songs keep roughly their order (best first) with some shuffling, so each mix starts differently
function buildMix({ liked = [], discover = [], avoid = new Set(), n = 30, rand = Math.random }) {
  const seen = new Set(avoid), out = [];
  const take = (x) => x && x.query && !seen.has(x.query) && seen.add(x.query);
  const jitter = (list) => list.map((x, i) => ({ x, k: i + rand() * 6 })).sort((a, b) => a.k - b.k).map((e) => e.x);
  const a = jitter(liked).filter(take), b = jitter(discover).filter(take);
  while ((a.length || b.length) && out.length < n) {
    for (let i = 0; i < 2 && a.length && out.length < n; i++) out.push(a.shift());
    if (b.length && out.length < n) out.push(b.shift());
    if (!a.length) while (b.length && out.length < n) out.push(b.shift());
  }
  return out;
}

module.exports = { outcome, recordPlay, scoreSongs, topArtists, buildMix, disliked, mainArtist };
