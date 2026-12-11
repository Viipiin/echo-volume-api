# Echo Volume: notes for Claude

## Checking for problems

When asked to check whether the app has problems:

1. Run `node scripts/diag-report.js --since 7d` (add `--device Sonu` when it's about one Echo). It reads
   `%APPDATA%\Echo Volume\diagnostics` and works with the app closed.
2. Read the findings, problems first. Each one lists the events around it (60 s before, 30 s after).
3. For more context, use `--json`, or `GET /api/diagnostics/timeline?from=<time>&to=<time>&device=<name>` while the app
   runs. `GET /api/activity` has the commands and Alexa's replies.
4. Fix each real problem with superpowers:systematic-debugging: reproduce it, find the root cause, then fix it with a
   test in `test/`. Recorded events make good fixtures (see `test/fixtures/queue-stale-transition.ndjson`).
5. A finding that turns out to be a false alarm means a check in `diagnostics-checks.js` is wrong. Fix the check, with a
   test.

README → Diagnostics lists what each code means.

## Testing live on the Echo

- The installed desktop app serves port 5005 from `%APPDATA%\Echo Volume`. Ask the user to close it before running
  `node server.js`, which then uses the same data and Amazon sign-in. Never stop the desktop app yourself.
- Use short songs (60–100 s, e.g. "Intezaar Interlude" by Music Mushrooms, "Bollywood Interlude" by Karboyyy,
  "Mo Money (Interlude)" by J. Cole) and 1-minute timers, so tests finish fast. The test Echo is "Sonu".
- Amazon throttles bursts: space live commands out, and check the gate in the report afterwards.

## Tests and builds

- `npm test` (Node's built-in runner; files in `test/`). New modules go in `package.json` `build.files`.
- Installer: `npm run build:all` → `dist-installer/Echo-Volume-Setup-<version>.exe`. Bump the version in `package.json` and
  the first entry of `release-notes.js` together.
- `EBUSY` on `dist-installer\win-unpacked.tmp`: VS Code often holds a file there, and `npm run unlock` would close VS
  Code. Don't run it from inside VS Code; build the Setup into a fresh folder instead:
  `npx electron-builder --win portable --config installer/electron-builder.json -c.directories.output=dist-installer-<version>`.
  In PowerShell, quote the override (`"-c.directories.output=dist-installer-<version>"`): unquoted, PowerShell splits it
  at the first dot into `-c` and `.directories.output=…`, and electron-builder fails with ENOENT opening that as a config file.
- Running the built app from a terminal inside VS Code: unset `ELECTRON_RUN_AS_NODE` first (VS Code sets it), or the
  app runs as plain Node and exits at once with code 0.
