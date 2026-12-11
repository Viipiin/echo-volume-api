// Diagnostics record: what the Echos actually did, next to what Echo Volume asked for, so problems can be found later
// (scripts/diag-report.js reads it, even with the app closed). Pure bookkeeping, no Alexa calls: server.js and
// alexa-features.js call record() at points they already pass through (push updates, player reads, commands, queue
// moves, alarms, errors), and diagnostics-checks.js turns known failure patterns into "finding" events.
//
// One JSON event per line, one file per local day: <dir>/YYYY-MM-DD.ndjson, kept `days` days. Event:
//   { id, t, kind, device, src, ref, data }
// Never throws into the app: a folder that can't be written leaves the record in memory (recent()) and says so once
// a minute at most. Each flush is one append of whole lines per file, so two copies of the app (the desktop app and
// `npm start`) writing at once never split a line.
const fs = require('fs');
const path = require('path');
const { clean } = require('./activity-log');

const KEEP_IN_MEMORY = 2000;
const day = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function createDiagnostics({ dir, days = 14, flushMs = 1000, onEvent = () => {}, log = console.log, now = Date.now } = {}) {
  const prefix = now().toString(36);
  let n = 0, buffer = [], timer = null, writing = Promise.resolve(), toldAt = 0;
  const mem = [];
  const tell = (m) => { if (now() - toldAt > 60000) { toldAt = now(); log(m); } };

  function prune() {
    try {
      const oldest = day(now() - days * 86400000);
      for (const f of fs.readdirSync(dir)) {
        if (/^\d{4}-\d{2}-\d{2}\.ndjson$/.test(f) && f.slice(0, 10) < oldest) fs.unlinkSync(path.join(dir, f));
      }
    } catch {}
  }
  prune();
  setInterval(prune, 86400000).unref?.();

  function record(kind, data = {}, { device = null, src = null, ref = null } = {}) {
    const ev = { id: `${prefix}-${++n}`, t: now(), kind, device, src, ref, data: clean(data) };
    mem.push(ev);
    if (mem.length > KEEP_IN_MEMORY) mem.splice(0, mem.length - KEEP_IN_MEMORY);
    try { onEvent(ev); } catch (e) { tell(`Diagnostics check failed: ${e.message}`); }
    buffer.push(ev);
    timer ||= setTimeout(() => { timer = null; flush(); }, flushMs);
    timer.unref?.();
    return ev;
  }
  // Lines grouped by file (an event goes in the file for its own local date)
  function take() {
    const byFile = new Map();
    for (const ev of buffer) {
      const f = path.join(dir, `${day(ev.t)}.ndjson`);
      byFile.set(f, (byFile.get(f) || '') + JSON.stringify(ev) + '\n');
    }
    buffer = [];
    return byFile;
  }
  function flush() {
    clearTimeout(timer); timer = null;
    const byFile = take();
    if (!byFile.size) return writing;
    writing = writing.then(async () => {
      try {
        await fs.promises.mkdir(dir, { recursive: true });
        for (const [f, text] of byFile) await fs.promises.appendFile(f, text);
      } catch (e) { tell(`Saving the diagnostics record failed: ${e.message}`); }
    });
    return writing;
  }
  function flushSync() {
    try {
      const byFile = take();
      if (!byFile.size) return;
      fs.mkdirSync(dir, { recursive: true });
      for (const [f, text] of byFile) fs.appendFileSync(f, text);
    } catch {}
  }
  const recent = ({ device = null, ms = null } = {}) => {
    const from = ms ? now() - ms : -Infinity;
    return mem.filter((e) => e.t >= from && (!device || e.device === device));
  };

  return { record, flush, flushSync, recent, dir };
}

module.exports = { createDiagnostics, day };
