# Device diagnostics: a flight recorder for the Echos, with built-in problem checks

Date: 2026-12-11 · Status: approved approach (B), design awaiting approval

## Intent and the why

Vipin notices problems by ear: songs that start late or get cut off, actions that take long, a Stop that didn't stop.
The activity log records what Echo Volume *asked* Amazon to do and whether Amazon accepted it. It does not record what
the Echo *then did*. Both bugs fixed in 5.4.1 lived in that gap: Amazon answered 200 while the alert kept ringing, and
a queue skipped songs because it read stale player state.

He wants a recorder that keeps capturing everything the Echos do, so that later, when he says "check if we have any
problem with the application", Claude can read one report, find every problem with evidence, and fix it. Success:
Claude can name each problem (what happened, when, how often, on which Echo) and point to the code, without having to
reproduce it first.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| A | Recorder only: a raw device timeline; Claude analyses it on each request | Simple; every check is slow, and Claude must rediscover each failure pattern and can miss them |
| **B (picked)** | Recorder **plus built-in checks**: the app flags known failure patterns as they happen, with links to the raw events | More code; each check is fast and consistent, and known regressions show up at once |
| C | Ask Amazon more often (poll the Echo continuously) | Rejected: more requests mean more throttling, which is itself the biggest cause of slowness |

Vipin picked B.

## Goals

1. **Device timeline.** Record what every Echo does (Sonu first, but all Echos, since it costs nothing extra), next to
   what the app asked for. Sources (all already arriving, so no new Amazon calls):
   - Amazon push events, already subscribed in `alexa-features.js` `hookPush()`: volume, media and player state,
     queue changes, notification (alarm/timer/reminder) changes, device activity (what was heard and said), push
     connect/disconnect.
   - Every `playerInfo()` result the app already fetches (queue checks, Now Playing), stored as a snapshot: state,
     title, position, length, provider.
   - App commands: each activity entry's start and finish (id, title, device, status, Amazon calls with `waited`).
   - Request gate (`amazon-limiter.js`): throttled, held N s, retry, gap changes, recovered.
   - Queue and mood decisions: item requested, command sent, started (adopted title), moved on and **why** (ended,
     changed track, never started, stale), stopped and why. This replaces the temporary `PL_TRACE` line.
   - Alert operations: stop, cancel, toggle, and the list state read back afterwards.
   - Errors: failed checks ("Playlist check failed: Timeout"), unhandled rejections, sign-in loss.
2. **Built-in checks (detectors)** that run as events arrive and write a *finding*: a code, severity, device, a
   one-line text, and the ids of the events that prove it. First set:
   | Code | Fires when |
   |---|---|
   | `SONG_CUT_SHORT` | a queue/playlist song is replaced before 80% of its length without a user Next/Previous |
   | `SONG_NEVER_STARTED` | a requested song never shows as playing |
   | `QUEUE_OUT_OF_STEP` | the title playing doesn't match the item the queue thinks is playing |
   | `SLOW_START` | more than 15 s from a Play/Next press to the Echo showing the new song |
   | `COMMAND_HELD` | an Amazon command waited more than 10 s in the gate, or was throttled |
   | `ALERT_NOT_STOPPED` | the alert is still ringing (listed ON with 0 left) 15 s after Stop |
   | `ALEXA_BAD_REPLY` | Alexa's reply matches `BAD_REPLY` ("I couldn't find…") |
   | `USER_RETRY` | the same action is repeated within 15 s, or Stop followed by Delete: the user saw it not work |
   | `PUSH_DOWN` | the push connection is down for more than 2 minutes |
   | `REPEATED_ERROR` | the same error text 3+ times in 10 minutes |
3. **Readable by Claude when the app is closed.** A report script reads the files directly:
   `node scripts/diag-report.js [--since 24h] [--device Sonu]`. It prints findings grouped by code (count,
   first/last seen, two examples with their event timelines), then gate health, then the busiest error texts.
   The same report is served at `GET /api/diagnostics/report` and the raw timeline at
   `GET /api/diagnostics/timeline?from&to&device`.
4. **Claude knows the routine.** Add a short "Checking for problems" section to the repo's `CLAUDE.md`: run the report,
   read the findings, open the timeline around each example, then fix through the systematic-debugging process.

## Non-goals

- A new screen in the app (findings may join the Activity page later).
- Recording audio, or anything Amazon doesn't already send.
- Automatic fixes. The recorder finds problems; fixing stays a deliberate step.

## Anti-goals (a failure even if it works)

- Any extra Amazon requests in normal running. The only exception is the one read-back after an alert Stop (and,
  where useful, after Cancel), sent at most once per press.
- Slowing the app: writes are append-only and buffered, never a rewrite of a large file.
- Unbounded disk use, or secrets in the files (cookies, tokens, CSRF): reuse `activity-log.js` `clean()`.

## Constraints

- Node/Express server shared by the desktop app (Electron) and the dev server; both write to `DATA_DIR`
  (`%APPDATA%\Echo Volume`), but never at the same time (the desktop app is closed for dev testing).
- No test framework in the repo: detectors get unit tests with Node 22's built-in `node:test` (no new dependency),
  fed recorded event sequences, including the real 19:20 transition captured on 2026-12-11.
- The alexa-remote2 push payloads are undocumented; record them raw (cleaned) so new fields aren't lost.

## Decided (by Claude, can be corrected)

- **Storage:** a new module `diagnostics.js` (pure bookkeeping like `activity-log.js`), writing newline-delimited JSON,
  one file per day: `DATA_DIR/diagnostics/YYYY-MM-DD.ndjson`, kept 14 days. Findings also go to the same stream
  (`kind: "finding"`), so one file tells the whole story in order.
- **Event shape:** `{ t, kind, device, src, data, ref }`. `kind` is `push | player | command | gate | queue | alert | error | finding`,
  `ref` is the activity entry id when there is one.
- **Detectors** are small pure functions over a short in-memory window (per device), so they can be tested without Amazon.
- **Volume:** player snapshots are recorded only when something changed (state, title, or position jumping more than
  expected), not every 5-second check.

## Settled after the builder check (Claude's calls)

- **Alert read-back:** the existing `refreshAlertsSoon(2500)` after Stop stays for the UI. 2.5 s is too early to judge
  (the voice "stop" takes a few seconds), so `ALERT_NOT_STOPPED` gets **one extra list read 15 s after each Stop
  press**, and **one after each Cancel made within 30 s of the alert's end** (it records whether the alert came back or
  rang). These presses are rare (a few a week); this is the only exception to "no extra Amazon requests".
- **Regression fixture:** the real 5.4.0 failure is saved as `2026-12-11-queue-stale-transition.ndjson` (next to this
  file; one `[PLTRACE]` check per line). Expected verdicts: with 5.4.0's logic, the 19:20:32 check skips #1 while the
  Echo still reports #0 at 349/350 (a **stale read, not a real end**), and #2 then adopts #1's track
  (`QUEUE_OUT_OF_STEP`). With 5.4.1's logic, no skip happens. Move it to `test/fixtures/` when building.
- **Scope of `SLOW_START` / `SONG_NEVER_STARTED`:** every Play/Next/Previous the app sends (queues, playlists, moods,
  search plays, the Now Playing buttons). Voice requests are out of scope. Timing starts when the command was **sent**
  (after any wait in the gate, which is `COMMAND_HELD`'s job, so one slow press doesn't yield two findings). It ends at
  the first player snapshot showing a new title, or else the first media push after the send. Snapshots come from reads
  the app already makes (`playlistCheck`, `/api/music/now`, `songCheck` after a media push), so the limit is **20 s**,
  clear of the 10 s + 5 s check grid. Commands with no later snapshot within 60 s are recorded as `unverified`, not as
  a problem.
- **Skips on the Echo itself:** the queue records *why* it moved on. "The Echo moved to another track" (title changed
  while playing) is an outside skip: a screen tap, "Alexa, next", or autoplay. It's recorded at `info` severity, with
  a matching `ws-device-activity` voice command attached if there is one. `SONG_CUT_SHORT` is raised only when the
  **app's own** decision (ended / never started / stale) moved on before 80% of the song. Outside skips aren't problems.
- **Release:** the 5.4.1 fixes ship first, and `PL_TRACE` is removed then. Diagnostics is 5.5.0, on its own branch.

## Left to the builder

Exact thresholds once real data comes in (start with the ones above), file buffering interval, report formatting,
and how the module is wired into `server.js` / `alexa-features.js` / `amazon-limiter.js` (hooks or an event emitter).
