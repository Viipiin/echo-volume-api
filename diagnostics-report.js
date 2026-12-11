// Reads the diagnostics record (diagnostics.js) and sums it up: findings by code (problems first) with the events
// around each example, how hard Amazon held commands back, and the errors seen most. Used by
// GET /api/diagnostics/report and by scripts/diag-report.js, which works with the app closed.
const fs = require('fs');
const path = require('path');
const { day } = require('./diagnostics');

const SEVERITY = { problem: 0, warning: 1, info: 2 };
const BEFORE_MS = 60000, AFTER_MS = 30000, AROUND_MAX = 40, EXAMPLES = 2;

// "24h", "7d", "90m" or a date → ms since epoch (default: a day back)
function parseSince(s, now = Date.now()) {
  const m = /^(\d+)\s*([mhd])$/i.exec(String(s ?? '24h').trim());
  if (m) return now - Number(m[1]) * { m: 60000, h: 3600000, d: 86400000 }[m[2].toLowerCase()];
  const t = new Date(s).getTime();
  if (Number.isNaN(t)) throw new Error(`Can't read "${s}" as a time: use 24h, 7d, 90m or a date`);
  return t;
}

// Events from `since` to `until`, oldest first. A line that doesn't parse (the app stopped mid-write) is skipped.
// `device`: a serial, or an Echo's name as the latest "system" event names it; events for no one Echo (Amazon
// throttling, the push connection) are kept too.
function readEvents(dir, { since = Date.now() - 86400000, until = Date.now(), device = null } = {}) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.ndjson$/.test(f)); } catch { return []; }
  const from = day(since), to = day(until);
  const out = [];
  for (const f of files.sort()) {
    const d = f.slice(0, 10);
    if (d < from || d > to) continue;
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line);
        if (e && typeof e.t === 'number' && e.t >= since && e.t <= until) out.push(e);
      } catch {}
    }
  }
  out.sort((a, b) => a.t - b.t);
  if (!device) return out;
  const serials = resolveDevice(dir, device) || new Set([device]);
  return out.filter((e) => !e.device || serials.has(e.device));
}

// Serial → name, from the latest "system" events
function deviceNames(events) {
  const names = {};
  for (const e of events) if (e.kind === 'system' && e.data?.devices) Object.assign(names, e.data.devices);
  return names;
}
// The same from every file kept: Echo names are recorded at sign-in, which for an app left running for days is
// often before the period asked about
function deviceNamesIn(dir) {
  const sys = [];
  try {
    for (const f of fs.readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}\.ndjson$/.test(x)).sort()) {
      for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
        if (!line.includes('"kind":"system"')) continue;
        try { sys.push(JSON.parse(line)); } catch {}
      }
    }
  } catch {}
  return deviceNames(sys);
}
// An Echo's serials from its name or serial (any case); null when nothing recorded matches
function resolveDevice(dir, device) {
  const want = String(device).toLowerCase();
  const serials = Object.entries(deviceNamesIn(dir)).filter(([s, nm]) => s.toLowerCase() === want || String(nm).toLowerCase() === want).map(([s]) => s);
  return serials.length ? new Set(serials) : null;
}

function summarize(events, names = null) {
  const counts = {};
  for (const e of events) counts[e.kind] = (counts[e.kind] || 0) + 1;
  const byCode = new Map();
  for (const e of events) {
    if (e.kind !== 'finding' || !e.data?.code) continue;
    const g = byCode.get(e.data.code) || { code: e.data.code, severity: e.data.severity || 'info', count: 0, first: e.t, last: e.t, list: [] };
    g.count++; g.last = e.t; g.list.push(e);
    if ((SEVERITY[e.data.severity] ?? 2) < (SEVERITY[g.severity] ?? 2)) g.severity = e.data.severity;
    byCode.set(e.data.code, g);
  }
  const around = (f) => events.filter((e) => e !== f && e.t >= f.t - BEFORE_MS && e.t <= f.t + AFTER_MS
    && (!f.device || !e.device || e.device === f.device)).slice(-AROUND_MAX);
  const findings = [...byCode.values()]
    .sort((a, b) => (SEVERITY[a.severity] ?? 2) - (SEVERITY[b.severity] ?? 2) || b.count - a.count)
    .map(({ list, ...g }) => ({ ...g, examples: list.slice(-EXAMPLES).reverse().map((f) => ({ finding: f, around: around(f) })) }));
  const gates = events.filter((e) => e.kind === 'gate');
  const held = gates.filter((e) => e.data?.what === 'held');
  const errs = new Map();
  for (const e of events) if (e.kind === 'error') errs.set(e.data?.message, (errs.get(e.data?.message) || 0) + 1);
  return {
    from: events[0]?.t ?? null,
    to: events.at(-1)?.t ?? null,
    devices: { ...(names || {}), ...deviceNames(events) },
    counts,
    findings,
    gate: {
      throttles: gates.filter((e) => e.data?.what === 'throttled').length,
      held: held.length,
      heldMax: Math.max(0, ...gates.map((e) => Number(e.data?.waited) || 0)),
    },
    errors: [...errs].map(([message, count]) => ({ message, count })).sort((a, b) => b.count - a.count),
  };
}

const when = (t) => new Date(t).toLocaleString('en-GB', { hour12: false });
const line = (e, names) => {
  const d = e.data || {};
  const what = d.what || d.name || d.code || d.state || d.title || '';
  const rest = Object.entries(d).filter(([k]) => !['what', 'name', 'code'].includes(k)).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' ');
  return `    ${new Date(e.t).toTimeString().slice(0, 8)} ${(names[e.device] || e.device || '-').padEnd(14).slice(0, 14)} ${e.kind.padEnd(8)} ${what} ${rest}`.slice(0, 220);
};

function formatText(s) {
  if (!s.from) return 'No events recorded in this period.\n';
  const out = [`Diagnostics ${when(s.from)} → ${when(s.to)}`,
    `Events: ${Object.entries(s.counts).map(([k, v]) => `${k} ${v}`).join(', ')}`, ''];
  if (!s.findings.length) out.push('No findings: nothing matched a known problem.', '');
  for (const f of s.findings) {
    out.push(`[${f.severity.toUpperCase()}] ${f.code} × ${f.count}  (first ${when(f.first)}, last ${when(f.last)})`);
    for (const x of f.examples) {
      out.push(`  ${when(x.finding.t)} ${s.devices[x.finding.device] || x.finding.device || ''}: ${x.finding.data.text}`);
      for (const e of x.around) out.push(line(e, s.devices));
    }
    out.push('');
  }
  out.push(`Amazon gate: ${s.gate.throttles} throttles, ${s.gate.held} commands held >10s, longest wait ${Math.round(s.gate.heldMax / 1000)}s`);
  if (s.errors.length) out.push('Errors:', ...s.errors.slice(0, 10).map((e) => `  ${e.count} × ${e.message}`));
  return out.join('\n') + '\n';
}

// The weekly health note (backlog #9): a summary's findings as one notification, so problems are known without asking.
// problems: how many findings were problems (warnings are listed, not counted)
function healthNote(s) {
  const sev = (f) => SEVERITY[f.severity] ?? 2;
  const list = [...(s.findings || [])].sort((a, b) => sev(a) - sev(b) || b.count - a.count);
  const problems = list.filter((f) => f.severity === 'problem').reduce((n, f) => n + f.count, 0);
  const named = list.slice(0, 3).map((f) => `${f.code.toLowerCase().replace(/_/g, ' ')} ×${f.count}`);
  const throttles = s.gate?.throttles || 0;
  const parts = [named.join(', '), throttles ? `Amazon throttled ${throttles} time${throttles === 1 ? '' : 's'}` : ''].filter(Boolean);
  return {
    problems,
    title: `Echo Volume this week: ${problems ? `${problems} problem${problems === 1 ? '' : 's'}` : 'no problems'}`,
    body: parts.length ? `${parts.join('. ')}.` : 'Everything worked as it should.',
  };
}

module.exports = { readEvents, summarize, formatText, parseSince, deviceNames, deviceNamesIn, resolveDevice, healthNote };
