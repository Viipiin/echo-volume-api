# Device Diagnostics (5.5.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record everything the Echos do into daily NDJSON files, flag known failure patterns as findings while it runs, give Claude a report that works with the app closed, then ship it as the 5.5.0 Windows installer.

**Architecture:** Three pure modules with no Alexa calls: `diagnostics.js` (recorder: buffered, append-only, per-day files), `diagnostics-checks.js` (detectors fed every event, emitting `finding` events) and `diagnostics-report.js` (read and summarise, shared by an API route and a CLI script). The queue's check decision is extracted into a pure `queue-logic.js`, so the real 2026-12-11 failure can be replayed as a test. `server.js` and `alexa-features.js` only call `diag.record(...)` at existing points; the only new Amazon request is one alert-list read 15 s after a Stop, and after a Cancel made in the last 30 s.

**Tech Stack:** Node 22 (CommonJS, like the rest of the repo), Express, alexa-remote2, `node:test` and `node:assert/strict` (built in), electron-builder.

**Spec:** `docs/superpowers/specs/2026-12-11-device-diagnostics-design.md`

## Global Constraints

- No new npm dependencies. Tests use `node --test`; add `"test": "node --test test/"` to `package.json` scripts.
- No extra Amazon requests in normal running. The only exception: one alert-list read 15 s after each Stop press, and one after each Cancel made within 30 s of the alert's end.
- Files: `DATA_DIR/diagnostics/YYYY-MM-DD.ndjson` (local date), one JSON event per line, kept **14 days**.
- Recording must never throw into the app and never block it: buffered, `fs.appendFile`, errors logged once per minute at most.
- No secrets in the files: pass every payload through `activity-log.js` `clean()`.
- Thresholds (exported constants in `diagnostics-checks.js`): `CUT_SHORT_FRACTION = 0.8`, `SLOW_START_MS = 20000`, `UNVERIFIED_MS = 60000`, `HELD_MS = 10000`, `ALERT_READBACK_MS = 15000`, `RETRY_MS = 15000`, `PUSH_DOWN_MS = 120000`, `REPEAT_ERRORS = 3` within `REPEAT_WINDOW_MS = 600000`.
- Branch `release/5.5.0` from `release/5.4.1`. Version **5.5.0** in `package.json`, `package-lock.json` and the first `release-notes.js` entry.
- Code style: match the repo (2-space indent, single quotes, short comments that explain why).

## Event shape (used by every task)

`{ id, t, kind, device, src, ref, data }`
- `id`: `<process start in base36>-<n>`; `t`: ms since epoch; `device`: Echo serial or null; `src`: where it was recorded (`push`, `queue`, `route`, `gate`, `check`…); `ref`: activity entry id or null.
- `kind` and `data`:
  - `system`: `{ what: 'start' | 'ready', version, devices: { [serial]: name } }`
  - `push`: `{ name, ...cleaned payload }` (alexa-remote2 event name, e.g. `ws-audio-player-state-change`)
  - `player`: `{ state, title, artist, pos, len, provider, via }`, recorded only when state or title changed, or the position moved more than 15 s off the expected position
  - `command`: `{ id, title, status, source, ms, waitedMax, error }` when an activity entry finishes
  - `reply`: `{ id, title, heard, said, bad }` when an entry gets Alexa's reply (`bad` = `BAD_REPLY.test(said)`)
  - `gate`: `{ what: 'throttled' | 'held' | 'recovered', waited, gapMs, path }`
  - `music`: `{ what: 'sent', cmd: 'play' | 'next' | 'previous', query }`
  - `queue`: `{ what: 'requested' | 'sent' | 'adopted' | 'moved' | 'stopped', idx, want, title, reason, started, pos, len, station }`
  - `alert`: `{ what: 'stop' | 'cancel' | 'toggle' | 'readback', alertId, type, at, ringing, listed }`
  - `error`: `{ where, message }`
  - `finding`: `{ code, severity: 'problem' | 'warning' | 'info', text, evidence: [eventId…] }`

## Review Focus

1. **The app is killed mid-write** (half a line at the end of a file): the report skips unparseable lines and still reports the rest. Test in Task 4.
2. **Recording when the folder can't be written** (deleted, read-only): `record()` keeps working in memory, the app keeps running, one console line. Test in Task 2.
3. **Midnight rollover:** events land in the file for their own local date, and `--since 24h` reads across both files. Test in Task 2 (file per date) and Task 4 (range across files).
4. **An outside skip** (screen tap or "Alexa, next" on the Echo) must not produce `SONG_CUT_SHORT`. Test in Task 3.
5. **Desktop app and dev server both running** (two writers to the same file): each flush is one `appendFile` of complete lines, so lines never interleave mid-line. Covered by design; noted in a code comment.

---

### Task 1: Pure queue check decision, with the 2026-12-11 failure replayed

**Files:**
- Create: `queue-logic.js`
- Create: `test/fixtures/queue-stale-transition.ndjson` (moved from `docs/superpowers/specs/2026-12-11-queue-stale-transition.ndjson` with `git mv`)
- Create: `test/queue-logic.test.js`
- Modify: `server.js` `playlistCheck()` (the song path after `playerInfo`, now around lines 781–830), `package.json` (`scripts.test`, `build.files`)

**Interfaces:**
- Produces: `judgeCheck(state, info, { since, now }) → { act, reason?, title? }`, where `state = { title, prevTitle, idle, pos }` is mutated (`idle`, `title`, `pos`) exactly as `playlistCheck` mutates `run` today.
  - `act`: `'wait' | 'adopt' | 'playing' | 'paused' | 'next' | 'stop'`
  - `reason` for `next`: `'stale' | 'never-started' | 'ended' | 'outside'`; for `stop`: `'stopped-on-echo'`
- Also `words(s) → string[]`: move the existing helper from `server.js:1144` here unchanged and re-import it in `server.js`.

- [ ] **Step 1: Write the failing tests** in `test/queue-logic.test.js`:
  - `replays the 2026-12-11 transition without skipping`: build checks from the fixture lines (`state` from `runTitle`/`idle`; `info = { state, infoText: { title }, progress: { mediaProgress: prog, mediaLength: len } }`; `since = sinceSent * 1000`). For the 19:20:32 line (idx 1, Echo still `IDLE` showing song #0 at 349/350, `prevTitle` = song #0's title, `title: null`), assert `act !== 'next'` on the first check, and `act === 'next'` with `reason === 'stale'` only on the third identical check.
  - `a song queued twice in a row is not stale`: `prevTitle === title`, `PLAYING`, `mediaProgress 3`, `since 8000`. Assert `act === 'adopt'`.
  - `ended only after the song itself played`: `state.title = null`, `IDLE`, progress 349/350, not stale (title differs from `prevTitle`). Assert `act === 'wait'` with `idle === 1` (not `next`).
  - `title change while playing is an outside move`: `state.title = 'A'`, `PLAYING`, title `'B'`. Assert `{ act: 'next', reason: 'outside' }`.
  - `stopped early ends the list`: `state.title = 'A'`, `state.pos` = 30 s into 200, then `IDLE` 3 times with progress 35/200. Assert the third result is `{ act: 'stop', reason: 'stopped-on-echo' }`.
- [ ] **Step 2: Run** `node --test test/` and confirm it fails: `Cannot find module '../queue-logic'`.
- [ ] **Step 3: Implement `judgeCheck`** in `queue-logic.js` by moving the decision part of today's `playlistCheck` song path, unchanged: the stale test, the `PLAYING` branch (adopt, or progress with `state.pos = { at: now, progress, length }`, or `outside`), `PAUSED` (`idle = 0`), and the stopped branch (`ended` only when `state.title`, idle thresholds 1 or 3). Podcast checks (`podMisses`) and `scheduleCrossfade` stay in `server.js`: `playlistCheck` calls `judgeCheck(run, i, { since, now: Date.now() })` and acts on the result (`playlistStep(1)` after setting `run.why = reason`, `stopPlaylist(null, 'stopped')`, `scheduleCrossfade` on `playing`).
- [ ] **Step 4: Run** `node --test test/`: PASS. Run `node --check server.js`: no output.
- [ ] **Step 5: Commit**: `git add queue-logic.js test/ server.js package.json docs/superpowers/specs` then `git commit -m "Queue: pure check decision (queue-logic.js), with the 2026-12-11 skip replayed as a test"`.

### Task 2: Recorder (`diagnostics.js`)

**Files:**
- Create: `diagnostics.js`, `test/diagnostics.test.js`
- Modify: `package.json` `build.files` (add `diagnostics.js`)

**Interfaces:**
- Produces: `createDiagnostics({ dir, days = 14, flushMs = 1000, onEvent = () => {}, log = console.log, now = Date.now }) → { record(kind, data, { device = null, src = null, ref = null } = {}) → event, flush() → Promise<void>, flushSync(), recent({ device, ms }) → event[], dir }`
  - `record` assigns `id` and `t`, runs `clean()` on `data`, keeps the last 2000 events in memory (for `recent` and the API), calls `onEvent(ev)` synchronously (a throw from `onEvent` is caught and logged), buffers the line, and schedules a flush.
  - Files are named by the event's local date. Pruning removes `*.ndjson` files older than `days` on creation, then once a day.

- [ ] **Step 1: Write the failing tests** in `test/diagnostics.test.js` (temporary dir from `fs.mkdtempSync(os.tmpdir())`):
  - `writes one line per event to the file for its local date`: record 3 events with `now` fixed at 2026-12-11 23:59:59 local, then 1 at 2026-12-12 00:00:01. After `await flush()`, assert 3 lines in `2026-12-11.ndjson` and 1 in `2026-12-12.ndjson`, each `JSON.parse`-able, with `kind`, `t`, `id`.
  - `drops secrets`: `record('push', { cookie: 'x', csrf: 'y', title: 't' })`. The written line has `cookie: '•••'` and keeps `title`.
  - `keeps running when the folder can't be written`: `dir` is a path under a regular file (impossible). `record()` returns events, `await flush()` resolves, and `recent()` still returns them.
  - `prunes files older than 14 days`: create `2026-11-20.ndjson` and `2026-12-10.ndjson`. With `now` = 2026-12-11, after creation only `2026-12-10.ndjson` remains.
  - `onEvent sees every event and its throw doesn't break recording`.
- [ ] **Step 2: Run** `node --test test/`: the new tests FAIL (module not found).
- [ ] **Step 3: Implement** `diagnostics.js` to the interface above. Lines are joined and written with one `fs.promises.appendFile` per file per flush, which keeps lines whole when two copies of the app write; say so in a comment. `flushSync()` (for `process.on('exit')`) uses `fs.appendFileSync`.
- [ ] **Step 4: Run** `node --test test/`: PASS.
- [ ] **Step 5: Commit**: `git commit -m "Diagnostics: recorder writing daily NDJSON files (diagnostics.js)"`.

### Task 3: Built-in checks (`diagnostics-checks.js`)

**Files:**
- Create: `diagnostics-checks.js`, `test/diagnostics-checks.test.js`
- Modify: `package.json` `build.files`

**Interfaces:**
- Consumes: the event shape, and `BAD_REPLY` from `activity-log.js`; `words()` from `queue-logic.js`.
- Produces: `createChecks({ emit }) → { onEvent(ev), tick(now) }`, where `emit(code, severity, text, evidenceIds, device)` is wired by the server to `diag.record('finding', …, { device, src: 'check' })`. Also exports the threshold constants and `CODES`.
- Rules (the event `t` is the clock; `tick(now)` handles time-outs):

| Code | Severity | Raised when |
|---|---|---|
| `SONG_CUT_SHORT` | problem | `queue moved` with `started: true`, `reason` in `ended / never-started / stale`, `!station`, and `pos/len < 0.8` |
| `SONG_NEVER_STARTED` | warning | `queue moved` with `started: false` and `reason` in `never-started / stale` |
| `QUEUE_OUT_OF_STEP` | problem | `queue adopted` where `words(title)` and `words(want)` share no word |
| `SLOW_START` | warning | `music sent` (or `queue sent`), then no `player` event with a different title and no `push ws-audio-player-state-change` with `PLAYING` on that device within `SLOW_START_MS`. If nothing arrives within `UNVERIFIED_MS`, record an `info` finding `UNVERIFIED_START` |
| `COMMAND_HELD` | warning | `gate` with `what: 'throttled'`, or `what: 'held'` and `waited > HELD_MS` |
| `ALERT_NOT_STOPPED` | problem | `alert readback` after a `stop` with `ringing: true` |
| `ALEXA_BAD_REPLY` | warning | `reply` with `bad: true` |
| `USER_RETRY` | warning | two `command` events with the same `title` and device within `RETRY_MS`, or `POST /alerts/stop` followed by `POST /alerts/delete` within 30 s |
| `PUSH_DOWN` | problem | `push ws-disconnect` with no `ws-connect` within `PUSH_DOWN_MS` |
| `REPEATED_ERROR` | problem | the same `error.message` `REPEAT_ERRORS` times within `REPEAT_WINDOW_MS`, raised once per window |

- `queue moved` with `reason: 'outside'` raises nothing (Review Focus 4).

- [ ] **Step 1: Write the failing tests**: one test per code that fires, with the minimal event sequence and an assertion on `code`, `severity` and `evidence` ids. Plus these that must not fire:
  - `outside skip is not cut short` (`reason: 'outside'`, `pos/len 0.3`)
  - `song started quickly is not slow` (`player` with a new title 6 s after `music sent`)
  - `queued twice is not out of step` (`want: 'Tujhko by Pritam'`, `title: 'Tujhko'`)
  - `the 5.4.0 sequence is out of step`: `queue adopted` `want: 'Mere Dholna (Arijit Version)'`, `title: 'Chal Tere Ishq Mein - Neeti Mohan & Vishal Mishra Vocals Only'` raises `QUEUE_OUT_OF_STEP`
- [ ] **Step 2: Run** `node --test test/`: FAIL (module not found).
- [ ] **Step 3: Implement** `diagnostics-checks.js`, with per-device short state (the pending start, the last command per title, error counts) pruned in `tick`.
- [ ] **Step 4: Run** `node --test test/`: PASS.
- [ ] **Step 5: Commit**: `git commit -m "Diagnostics: built-in problem checks (diagnostics-checks.js)"`.

### Task 4: Report (`diagnostics-report.js`, CLI)

**Files:**
- Create: `diagnostics-report.js`, `scripts/diag-report.js`, `test/diagnostics-report.test.js`
- Modify: `package.json` `build.files` (add `diagnostics-report.js`; `scripts/` isn't shipped)

**Interfaces:**
- Produces:
  - `readEvents(dir, { since, until = Date.now(), device = null }) → event[]`: reads only the files whose date overlaps the range, skips unparseable lines, filters by `t` and by device (serial, or a name resolved through the latest `system` event's `devices`).
  - `summarize(events) → { from, to, devices, counts: { [kind]: n }, findings: [{ code, severity, count, first, last, examples: [{ finding, around: event[] }] }], gate: { throttles, held, heldMax }, errors: [{ message, count }] }`. Findings are sorted problem → warning → info, then by count. Each code gets two examples (the latest ones); `around` = that device's events from 60 s before to 30 s after.
  - `formatText(summary) → string`: a plain-text report, findings first.
  - `parseSince('24h' | '7d' | '90m' | ISO) → ms`.
- CLI: `node scripts/diag-report.js [--since 24h] [--device Sonu] [--dir <path>] [--json]`. The default dir is `%APPDATA%/Echo Volume/diagnostics`, else `./diagnostics`.

- [ ] **Step 1: Write the failing tests**:
  - `skips a half-written last line` (Review Focus 1)
  - `reads across midnight` (two daily files, `since` = 24 h) (Review Focus 3)
  - `filters by device name using the latest system event`
  - `summarize groups findings by code, sorted problem first, with around-events`
  - `parseSince` for `24h`, `7d`, `90m` and an ISO date
- [ ] **Step 2: Run** `node --test test/`: FAIL.
- [ ] **Step 3: Implement** `diagnostics-report.js` and the CLI, which prints `formatText(summarize(readEvents(...)))` (or JSON with `--json`). Exit code 0.
- [ ] **Step 4: Run** `node --test test/`: PASS. Run `node scripts/diag-report.js --dir test/fixtures --since 3650d`: prints a report and exits 0.
- [ ] **Step 5: Commit**: `git commit -m "Diagnostics: report module and CLI (diag-report.js)"`.

### Task 5: Wire the recorder into the app

**Files:**
- Modify: `server.js`, `alexa-features.js`

**Interfaces:**
- Consumes: `createDiagnostics`, `createChecks`, `readEvents` / `summarize`.
- Produces: `diag` (passed to `alexa-features.js` in its options, next to `activity`). Routes:
  - `GET /api/diagnostics/report?since=24h&device=` returns `summarize(...)` JSON, after `await diag.flush()`.
  - `GET /api/diagnostics/timeline?from&to&device&kind` returns at most 2000 events.

Record points (each is one `diag.record(...)` call):

| Where | Records |
|---|---|
| `server.js` after `createActivityLog` | create `diag` (`dir: DATA_DIR/diagnostics`) and `checks` (`emit` → `record('finding')`); `setInterval(() => checks.tick(Date.now()), 5000).unref()`; `process.on('exit', diag.flushSync)`; `system start` |
| Alexa `init` callback (ready) | `system ready` with `version` and `devices` (serial → `accountName`) |
| `activity` `onChange` | `command` once when an entry leaves `running`; `reply` once when `e.alexa` first appears (keep a `Set` of ids already recorded) |
| `startAlexa` logger and limiter `log` | `gate throttled` (with `waited`), `gate recovered` |
| `onCall` in `amazonGate.attach` | `gate held` when `info.waited > HELD_MS` |
| `playerInfo()` and `songCheck` | `player` (change-only: keep the last snapshot per serial) |
| `playlistPlayItem` | `queue requested`; `queue sent` in `start().then`; `music sent` (`cmd: 'play'`) |
| `playlistCheck` on `adopt` | `queue adopted` |
| `playlistStep` | `queue moved` with `reason = run.why \|\| (dir > 0 ? 'user-next' : 'user-previous')`, `started: !!run.title`, `pos`/`len` from `run.pos` (projected to now), `station`; then clear `run.why`. `stationCheck` sets `run.why = 'mood-phrase-done'` or `'mood-mix-ended'`; the crossfade handoff sets `'crossfade'` |
| `stopPlaylist` | `queue stopped` with `reason` |
| `/api/music/:cmd` (next, previous) on the Alexa path | `music sent` |
| `/api/music/play` single play (not a queue) | `music sent` (`cmd: 'play'`) after the play resolves |
| `hookPush` in `alexa-features.js` | `push` for every handled event (`name` + payload) |
| `/alerts/stop` | `alert stop`; `setTimeout(15000)` → `getNotifications`, then `alert readback` with `ringing` (that alert listed `ON` with 0 left). `.unref()`, errors → `error` |
| `/alerts/delete`, `/alerts/toggle` | `alert cancel` / `alert toggle`. If the alert's `at` is within 30 s, a 15 s readback with `listed` |
| catch sites: `Playlist check failed`, `Push update … failed`, `Alarms & timers refresh failed`, `Queue item hook failed` | `error` with `where` and `message` |

- [ ] **Step 1: Wire** the table above. `node --check server.js alexa-features.js`.
- [ ] **Step 2: Run** `node --test test/`: still PASS.
- [ ] **Step 3: Smoke test without Amazon calls**: start `node server.js`, `curl -s localhost:5005/api/diagnostics/report` returns JSON with `counts.system >= 1`, and today's file exists in `%APPDATA%/Echo Volume/diagnostics/`.
- [ ] **Step 4: Commit**: `git commit -m "Diagnostics: record pushes, player states, commands, queue moves, alerts and errors"`.

### Task 6: Live verification on Sonu (short songs only)

**Files:** none (this task records results in the PR / commit message)

- [ ] **Step 1:** With the desktop app closed, run `node server.js` and play a 3-song queue of short tracks (60–100 s; for example "Intezaar Interlude" by Music Mushrooms, "Bollywood Interlude" by Karboyyy, "Mo Money (Interlude)" by J. Cole) on Sonu. During song 2, press Next once in the app.
- [ ] **Step 2:** Set a 1-minute timer from the app, let it ring, and press Stop through `POST /api/alerts/stop`.
- [ ] **Step 3:** Run `node scripts/diag-report.js --since 30m --device Sonu`. Expected:
  - the timeline shows `queue requested → sent → adopted` for each song;
  - `moved reason: 'user-next'` for the Next press;
  - `alert stop` then `readback ringing: false`;
  - **no** `SONG_CUT_SHORT`, `QUEUE_OUT_OF_STEP` or `ALERT_NOT_STOPPED`.
  - Any finding that does appear is investigated (systematic debugging), not hidden.
- [ ] **Step 4: Check the Amazon cost**: compare `/api/activity/reads` counts per hour with and without the recorder. They should be the same apart from the alert readback.

### Task 7: Release 5.5.0 and build the installer

**Files:**
- Create: `CLAUDE.md` (repo root)
- Modify: `README.md` (a "Diagnostics" section after "Activity log"), `release-notes.js`, `package.json`, `package-lock.json`

- [ ] **Step 1: Docs.** In `CLAUDE.md`, add a "Checking for problems" section:
  1. run `node scripts/diag-report.js --since 7d` (plus `--device Sonu` if relevant);
  2. read the findings, problems first;
  3. open the timeline around each example (`--json`, or `/api/diagnostics/timeline`);
  4. fix through superpowers:systematic-debugging, and add a test to `test/` for each fixed failure.
  It also notes the live-testing rules: the desktop app must be closed before `node server.js`; use short songs and 1-minute timers.
  Add a README section describing the files, the 14-day retention, the codes table and the CLI.
- [ ] **Step 2: Release notes.** Add a 5.5.0 entry dated 2026-12-11. Headline: `A diagnostics record, so problems can be found and fixed`. One `new` item (`where: 'Behind the scenes'`): Echo Volume keeps a 14-day record of what your Echos do (songs starting, skipping and ending, how long Amazon held each command, alarms rung and stopped) and flags known problems, such as a song cut short, a slow start or a Stop that didn't stop, so they can be found and fixed. Nothing extra is sent to Amazon. Then `npm version 5.5.0 --no-git-tag-version`, and check that the first release-notes entry and `package.json` both say 5.5.0.
- [ ] **Step 3: Full test run** `node --test test/`: PASS. `node --check` on every changed `.js` file.
- [ ] **Step 4: Commit**: `git commit -m "5.5.0: diagnostics record with built-in problem checks"`.
- [ ] **Step 5: Build the installer**: `npm run build:all` (app → payload → Setup installer). Expected: electron-builder finishes without error, and `dist-installer/Echo-Volume-Setup-5.5.0.exe` exists with today's timestamp. Report its full path and size.
- [ ] **Step 6: Smoke test the built app** (not the installer): run `dist-app/win-unpacked/Echo Volume.exe`, wait for port 5005, then `curl localhost:5005/api/diagnostics/report` returns JSON and `/api/release-notes` reports `version: "5.5.0"`. Close it.
