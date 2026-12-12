// What a queue check (server.js, playlistCheck) makes of what the Echo reports, without the Alexa calls, so it can be
// tested against recorded checks (test/queue-logic.test.js). `state` is the queue's run: title (the song as Alexa named
// it once it started, null before), prevTitle (the song before), idle (checks in a row with nothing playing), pos
// (last known position). It is updated here the way the check always updated it.
//
//   judgeCheck(state, info, { since, now, title, podcastMiss }) → { act, reason? }
//     act: wait | adopt (this song started) | playing | paused | next | stop
//     reason (next): stale | never-started | ended | outside | podcast-miss; (stop): stopped-on-echo
//   podcastMiss(info): for a podcast, true when what started isn't the show (asked once, when it starts)
//   info: Alexa's player info; since: ms since the play command went out; title: the title to go by (a podcast's
//   is its show and episode joined; info.infoText.title otherwise)

const words = (s) => (s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && w !== 'the');

function judgeCheck(state, info, { since = 0, now = Date.now(), title = info?.infoText?.title || null, podcastMiss = null } = {}) {
  const i = info || {};
  // Not started yet: the Echo still reports the song before (a song queued twice in a row is told apart by its
  // position: it's near its start). Counted like a stop, so a song Alexa never starts is still moved on from.
  const stale = !state.title && title && title === state.prevTitle && !(i.progress?.mediaProgress <= since / 1000 + 5);
  if (stale) return ++state.idle < 3 ? { act: 'wait' } : { act: 'next', reason: 'stale' };
  if (i.state === 'PLAYING' && title) {
    state.idle = 0;
    const first = !state.title;
    // A podcast Alexa resolved to something else: on to the next, leaving the run as it was (its title stays the
    // song before's for the next item's stale check)
    // (only a function asks: a song's caller may hand false, and `false?.()` throws)
    if (first && typeof podcastMiss === 'function' && podcastMiss(i)) return { act: 'next', reason: 'podcast-miss' };
    if (first) state.title = title;
    if (title !== state.title) return { act: 'next', reason: 'outside' }; // it moved on to something else
    if (i.progress?.mediaLength > 0) state.pos = { at: now, progress: i.progress.mediaProgress || 0, length: i.progress.mediaLength };
    return { act: first ? 'adopt' : 'playing' };
  }
  if (i.state === 'PAUSED') { state.idle = 0; return { act: 'paused' }; } // paused by someone: wait
  // Stopped: at once when the song played to its end, otherwise after a few checks (a brief hiccup). A song that
  // started and was stopped well before its end ("Alexa, stop") ends the list instead. Only once this song has
  // played: before that, the position reported is the song before's.
  const pr = i.progress || {}, last = state.pos;
  const ended = !!state.title && ((pr.mediaLength > 0 && pr.mediaProgress >= pr.mediaLength - 3)
    || (!!last && last.progress + (now - last.at) / 1000 >= last.length - 10));
  if (++state.idle < (ended ? 1 : 3)) return { act: 'wait' };
  if (state.title && !ended) return { act: 'stop', reason: 'stopped-on-echo' };
  return { act: 'next', reason: ended ? 'ended' : 'never-started' }; // or never started (Alexa didn't find it)
}

// Queue safety (backlog #3): songs in a row that never started. Once MISS_LIMIT of them were moved on from, the queue
// stops instead of running through the list (one signed-out run used up 25 songs in 8 minutes). A song that starts
// sets it back to 0. countMisses(misses, decision) → { misses, stop }
const MISS_LIMIT = 3;
function countMisses(misses, d) {
  if (d.act === 'adopt') return { misses: 0, stop: false };
  if (d.act !== 'next' || !['stale', 'never-started'].includes(d.reason)) return { misses, stop: false };
  return { misses: misses + 1, stop: misses + 1 >= MISS_LIMIT };
}
// What the Echo showed before an item was asked for (server.js keeps the last player read per Echo: { at, info }).
// A paused song counts as well as a playing one: Alexa answering "I couldn't find…" leaves it there, and it must not
// pass for the new item, nor for someone pausing it. Only a read from the last 30 s.
function titleBefore(read, now = Date.now()) {
  const i = read?.info;
  return read && now - read.at < 30000 && ['PLAYING', 'PAUSED'].includes(i?.state) ? i.infoText?.title || null : null;
}
// A Mood phrase's turn ends after its tracks (title changes), but a long-form track (White Noise 90 Minutes, an
// 8-hour ambient mix) never changes title: past the item's maxMs, a track longer than LONG_TRACK_S ends the turn.
// Songs of normal length still play to their end.
const LONG_TRACK_S = 900;
function longTrackDue(item, info, now = Date.now()) {
  if (!item?.maxMs || !item.sentAt || info?.state !== 'PLAYING') return false;
  return (info.progress?.mediaLength || 0) > LONG_TRACK_S && now - item.sentAt > item.maxMs;
}
// Amazon's answer when the sign-in has expired (alexa-remote2: "401 Unauthorized"): no song will start until it's renewed
const signedOut = (error) => /401|unauthori[sz]ed/i.test(String(error || ''));

module.exports = { judgeCheck, words, countMisses, signedOut, MISS_LIMIT, titleBefore, longTrackDue, LONG_TRACK_S };
