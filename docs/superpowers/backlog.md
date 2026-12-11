# Backlog: enhancements parked for the release after 5.5.0 (diagnostics)

From the 30-day activity log (2026-11-11 → 2026-12-11): 98% of actions are from the PC, 82% on Sonu; top actions are
Play 156, volume 85, pause 70, next 39, resume 20. Scenes, moods and phone access are barely used.

Suggested order: 1, 2, 3, then 5, 6. Measure each with the diagnostics report (before/after).

| # | Idea | Evidence | Size |
|---|---|---|---|
| 1 | Volume without stalls: send only the slider's final value; no volume command right after Play | Volume p90 52.8 s, max 64 s held; most of 25 throttles follow volume clicks, and a throttle holds the Play/Next behind it | Small |
| 2 | Keyboard media keys (Play/Pause, Next, Previous) control Sonu from anywhere (Electron globalShortcut `MediaPlayPause`, `MediaNextTrack`, `MediaPreviousTrack`) | Pause+Next+Resume = 129 of 472 actions | Small |
| 3 | Queue safety: stop after 3 songs in a row that never start; stop at once on Amazon sign-out | One run burned 25 songs in 8 min after the sign-in expired (songs have no miss limit; podcasts stop after 3) | Small |
| 4 | Show the wait: "Starting… Amazon is busy, ~40 s" in the player while the gate holds a command | "Action takes time" with no feedback | Small |
| 5 | Better "Up next" after a search: same artist / similar songs, not same-title results | "Qismat" queued 15 unrelated "Qismat"s; "Sad Songs" 38 | Medium |
| 6 | My Mix: endless queue from songs played to the end, favourites and recent plays, minus skipped ones | 156 hand-picked plays form a taste profile | Medium |
| 7 | Timer presets ("Geyser 45 min") and one-tap Stop & remove | Same labelled timer set by hand; Stop is always followed by Delete | Small |
| 8 | Bedtime fade: volume steps down over 10–15 min, then pause | Use until 22–23 h; sleep timer just cuts off | Small |
| 9 | Weekly health note from diagnostics ("3 problems this week") | Know without asking | Small (needs 5.5.0) |

Also from the log: mood phrases that never work (alpha wave relaxation music ×4, Feel-Good ended after 3 unfound phrases)
should be retired automatically.
