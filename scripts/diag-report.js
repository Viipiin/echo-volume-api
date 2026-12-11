#!/usr/bin/env node
// What went wrong lately, from Echo Volume's diagnostics record (works with the app closed):
//   node scripts/diag-report.js [--since 24h|7d|90m|<date>] [--device Sonu] [--dir <folder>] [--json]
// The record is in <data folder>/diagnostics: %APPDATA%\Echo Volume\diagnostics for the desktop app (and for
// `npm start` once that folder has a .env), else ./diagnostics.
const fs = require('fs');
const path = require('path');
const { readEvents, summarize, formatText, parseSince, deviceNamesIn, resolveDevice } = require('../diagnostics-report');

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const appData = path.join(process.env.APPDATA || path.join(require('os').homedir(), '.config'), 'Echo Volume', 'diagnostics');
const dir = opt('dir') || (fs.existsSync(appData) ? appData : path.join(__dirname, '..', 'diagnostics'));

try {
  const device = opt('device') || null;
  if (device && !resolveDevice(dir, device)) console.error(`Warning: no Echo called "${device}" in the record: showing only events for no one Echo. Names known: ${Object.values(deviceNamesIn(dir)).join(', ') || 'none'}`);
  const events = readEvents(dir, { since: parseSince(opt('since') || '24h'), device });
  const s = summarize(events, deviceNamesIn(dir));
  process.stdout.write(args.includes('--json') ? JSON.stringify({ dir, ...s }, null, 1) + '\n' : `Record: ${dir}\n${formatText(s)}`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
