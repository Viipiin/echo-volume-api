// Echo volume changes without stalls (backlog #1). Amazon takes one command at a time (amazon-limiter.js) and throttles
// bursts, and a throttle holds every command queued behind it, Play and Next included. So per Echo only the newest
// value waits here, outside Amazon's queue, until that queue is empty; values set meanwhile replace it, and dragging a
// slider or clicking + five times sends one command. A change asked for by someone (afterPlay) also waits until a
// Play / Next / Previous sent to that Echo is `quietMs` old: a volume command right behind a play command is the
// burst Amazon throttles. Automation (crossfade, bedtime fade) passes no afterPlay: its timing matters more.
//
//   createVolumeSender({ send(serial, step), gateIdle(), lastPlayAt(serial), quietMs, now, sleep })
//     .set(serial, step, { afterPlay }) → Promise, settled once the value that replaced this one was sent
//   playTarget(path, body) → the serial a command starts or changes playback on, else null

const { parseCommand } = require('./activity-log');

function createVolumeSender({ send, gateIdle = async () => {}, lastPlayAt = () => -Infinity, quietMs = 6000, now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const queues = {}; // serial -> { busy, next: { step, afterPlay, waiters } }

  function set(serial, step, { afterPlay = false } = {}) {
    const q = (queues[serial] ??= { busy: false, next: null });
    return new Promise((resolve, reject) => {
      if (q.next) Object.assign(q.next, { step, afterPlay }).waiters.push({ resolve, reject });
      else q.next = { step, afterPlay, waiters: [{ resolve, reject }] };
      if (!q.busy) drain(serial, q);
    });
  }

  async function drain(serial, q) {
    q.busy = true;
    try {
      while (q.next) {
        await gateIdle();
        const quiet = q.next.afterPlay ? lastPlayAt(serial) + quietMs - now() : 0;
        if (quiet > 0) { await sleep(quiet); continue; } // and look again: another play command may have gone meanwhile
        const job = q.next;
        q.next = null;
        try { await send(serial, job.step); job.waiters.forEach((w) => w.resolve()); } catch (e) { job.waiters.forEach((w) => w.reject(e)); }
      }
    } finally { q.busy = false; }
  }

  return { set };
}

const NP_PLAY = /"type":"(Play|Next|Previous|Jump)Command"/;
function playTarget(path, body) {
  if (/^\/api\/np\/command/.test(path || '')) return NP_PLAY.test(body || '') ? (path.match(/deviceSerialNumber=([^&]+)/)?.[1] || null) : null;
  if (!/^\/api\/behaviors\/preview/.test(path || '')) return null;
  const cmd = parseCommand(body);
  if (!cmd.serial) return null;
  return /PlaySearchPhrase/.test(body || '') || /^play\b/i.test(cmd.text || '') ? cmd.serial : null;
}

module.exports = { createVolumeSender, playTarget };
