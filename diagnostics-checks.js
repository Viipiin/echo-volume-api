// Built-in checks over the diagnostics record (diagnostics.js): every event goes through onEvent(), and a known
// failure pattern raises a finding through emit(code, severity, text, evidenceIds, device), which the server records
// as a "finding" event next to the events that prove it. tick(now) (every few seconds) handles the time-outs:
// a start never seen, the push connection staying down. Event times (ev.t) are the clock, so tests can replay.
const { BAD_REPLY } = require('./activity-log');
const { words } = require('./queue-logic');

const CUT_SHORT_FRACTION = 0.8;
const SLOW_START_MS = 20000;
const UNVERIFIED_MS = 60000;
const HELD_MS = 10000;
const ALERT_READBACK_MS = 15000;
const RETRY_MS = 15000;
const PUSH_DOWN_MS = 120000;
const REPEAT_ERRORS = 3;
const REPEAT_WINDOW_MS = 600000;
const STOP_THEN_DELETE_MS = 30000;

const CODES = ['SONG_CUT_SHORT', 'SONG_NEVER_STARTED', 'QUEUE_OUT_OF_STEP', 'SLOW_START', 'UNVERIFIED_START', 'COMMAND_HELD',
  'ALERT_NOT_STOPPED', 'ALEXA_BAD_REPLY', 'USER_RETRY', 'PUSH_DOWN', 'REPEATED_ERROR'];
const APP_MOVED = ['ended', 'never-started', 'stale']; // the queue's own decisions (not a skip on the Echo or in the app)
const NOT_A_RETRY = /^(Next track|Previous track|Volume\b|TV volume|Mood: next)/; // pressed again on purpose: skip two songs, step the volume
const USER_SOURCES = ['pc', 'phone', 'desktop', 'api']; // a person pressed it (not a scene, schedule, mood or queue)
const secs = (ms) => Math.round(ms / 1000);
// The song asked for and the one playing share a word; titles with no usable (Latin, 3+ letter) words, like
// Hindi in Devanagari or "Yo", are compared as whole strings instead
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
function sameSong(want, title) {
  const a = words(want), b = words(title);
  if (a.length && b.length) return a.some((w) => b.includes(w));
  const x = norm(want), y = norm(title);
  return x.includes(y) || y.includes(x);
}

// Is this alert (from the alarms & timers list) ringing now? true / false, or null when the list can't tell: a
// repeating alarm's time moves on to its next ring as soon as it rings, and it stays ON whether stopped or not
function alertRinging(a, now = Date.now()) {
  if (!a || a.status !== 'ON') return false;
  if (a.type === 'alarm' && a.repeating) return null;
  return !!a.at && a.at <= now;
}

function createChecks({ emit }) {
  const lastTitle = {}; // device → title last seen playing
  const pending = {}; // device → { ev, before }: a play/next sent, its start not seen yet
  const lastCommand = new Map(); // `${device}|${title}` → command event
  let lastStop = null; // the last "POST /alerts/stop" command event
  let pushDown = null; // { ev, told }
  const errors = new Map(); // message → { times: [], toldAt }

  function started(device, ev) {
    const p = pending[device];
    if (!p) return;
    delete pending[device];
    const took = ev.t - p.ev.t;
    if (took > SLOW_START_MS) emit('SLOW_START', 'warning', `Took ${secs(took)}s to start after the command went out`, [p.ev.id, ev.id], device);
  }

  function onEvent(ev) {
    const d = ev.data || {}, device = ev.device;
    switch (ev.kind) {
      case 'player':
        if (d.state === 'PLAYING' && d.title) {
          if (pending[device] && d.title !== pending[device].before) started(device, ev);
          lastTitle[device] = d.title;
        }
        break;
      case 'push':
        if (d.name === 'ws-audio-player-state-change' && d.audioPlayerState === 'PLAYING' && device) started(device, ev);
        if (d.name === 'ws-disconnect') pushDown ||= { ev, told: false };
        if (d.name === 'ws-connect') pushDown = null;
        break;
      case 'music':
        if (d.what === 'sent') pending[device] = { ev, before: lastTitle[device] || null };
        break;
      case 'queue':
        if (d.what === 'sent') pending[device] = { ev, before: lastTitle[device] || null };
        if (d.what === 'moved' && !d.station && APP_MOVED.includes(d.reason)) {
          if (d.started && d.len > 0 && d.pos / d.len < CUT_SHORT_FRACTION) {
            emit('SONG_CUT_SHORT', 'problem', `The queue moved on (${d.reason}) at ${secs(d.pos * 1000)}s of ${secs(d.len * 1000)}s`, [ev.id], device);
          } else if (!d.started) {
            emit('SONG_NEVER_STARTED', 'warning', `"${d.want || 'A song'}" never started (${d.reason})`, [ev.id], device);
          }
        }
        if (d.what === 'adopted' && d.want && d.title && !sameSong(d.want, d.title)) {
          emit('QUEUE_OUT_OF_STEP', 'problem', `The queue expected "${d.want}" but the Echo is playing "${d.title}"`, [ev.id], device);
        }
        break;
      case 'gate':
        if (d.what === 'throttled') emit('COMMAND_HELD', 'warning', `Amazon throttled a request${d.waited ? `: held ${secs(d.waited)}s` : ''}`, [ev.id], device);
        else if (d.what === 'held' && d.waited > HELD_MS) emit('COMMAND_HELD', 'warning', `A command waited ${secs(d.waited)}s to go to Amazon${d.path ? ` (${d.path})` : ''}`, [ev.id], device);
        break;
      case 'alert':
        if (d.what === 'readback' && d.after === 'stop' && d.ringing === true) {
          emit('ALERT_NOT_STOPPED', 'problem', `Still ringing ${secs(ALERT_READBACK_MS)}s after Stop`, [ev.id], device);
        }
        break;
      case 'reply':
        if (d.bad || BAD_REPLY.test(d.said || '')) emit('ALEXA_BAD_REPLY', 'warning', `Alexa said: "${d.said}"`, [ev.id], device);
        break;
      case 'command': {
        const title = d.title || '';
        if (title === 'POST /alerts/stop') lastStop = ev;
        if (title === 'POST /alerts/delete' && lastStop && ev.t - lastStop.t <= STOP_THEN_DELETE_MS) {
          emit('USER_RETRY', 'warning', 'Stop was followed by Delete: Stop probably didn\'t silence it', [lastStop.id, ev.id], device);
          lastStop = null;
        }
        if (NOT_A_RETRY.test(title) || (d.source && !USER_SOURCES.includes(d.source))) break;
        const k = `${device}|${title}|${d.target || ''}`, prev = lastCommand.get(k); // target: what it was for (a light, an alarm)
        if (prev && ev.t - prev.t <= RETRY_MS) emit('USER_RETRY', 'warning', `"${title}" pressed again after ${secs(ev.t - prev.t)}s`, [prev.id, ev.id], device);
        lastCommand.set(k, ev);
        break;
      }
      case 'error': {
        const m = String(d.message || ''), e = errors.get(m) || { times: [], toldAt: -Infinity };
        e.times = [...e.times.filter((t) => ev.t - t <= REPEAT_WINDOW_MS), ev.t];
        if (e.times.length >= REPEAT_ERRORS && ev.t - e.toldAt > REPEAT_WINDOW_MS) {
          e.toldAt = ev.t;
          emit('REPEATED_ERROR', 'problem', `"${m}" ${e.times.length} times in ${secs(ev.t - e.times[0]) / 60 | 0} min (${d.where || 'unknown'})`, [ev.id], device);
        }
        errors.set(m, e);
        break;
      }
      default:
    }
  }

  function tick(now) {
    for (const [device, p] of Object.entries(pending)) {
      if (now - p.ev.t <= UNVERIFIED_MS) continue;
      delete pending[device];
      emit('UNVERIFIED_START', 'info', `No sign of it starting within ${secs(UNVERIFIED_MS)}s (nothing read the player)`, [p.ev.id], device);
    }
    if (pushDown && !pushDown.told && now - pushDown.ev.t > PUSH_DOWN_MS) {
      pushDown.told = true;
      emit('PUSH_DOWN', 'problem', `Amazon's push connection has been down for over ${secs(PUSH_DOWN_MS) / 60} min`, [pushDown.ev.id], null);
    }
    for (const [k, ev] of lastCommand) if (now - ev.t > RETRY_MS) lastCommand.delete(k);
    for (const [m, e] of errors) if (!e.times.some((t) => now - t <= REPEAT_WINDOW_MS) && now - e.toldAt > REPEAT_WINDOW_MS) errors.delete(m);
  }

  return { onEvent, tick };
}

module.exports = {
  createChecks, alertRinging, CODES, CUT_SHORT_FRACTION, SLOW_START_MS, UNVERIFIED_MS, HELD_MS, ALERT_READBACK_MS, RETRY_MS, PUSH_DOWN_MS,
  REPEAT_ERRORS, REPEAT_WINDOW_MS,
};
