// What changed in each version, in words for the people using the app. Shown in the app ("What's new" opens once
// after an update; Settings → About and the menu link show it any time), served at /api/release-notes, and used
// for the desktop app's "Updated" notification. Newest first. The first entry's version must match package.json.
//
// type: 'new' (something you couldn't do before) | 'improved' | 'fixed'
// where (optional): the screen it's on, so people can find it
const RELEASES = [
  {
    version: '5.6.1', date: '2026-12-12',
    headline: 'Queues play through again, moods keep moving, and a new Dance mood',
    items: [
      { type: 'new', where: 'Moods', text: 'Dance: Apple Music\'s Spatial Audio playlists (Dance, Pop, Bollywood and Punjabi), shuffled, eight songs from each before the next. Big, polished modern mixes; the Echo plays them in stereo, as Alexa doesn\'t pass Dolby Atmos through.' },
      { type: 'fixed', where: 'Playlists, Up next, Surprise, My Mix', text: '5.6.0 checked each song wrongly once it had started: songs that played to the end were counted as "never started", crossfade didn\'t happen, and a queue could stop by itself after 3 songs. Queues play through again.' },
      { type: 'fixed', where: 'Playlists, Up next, Moods', text: 'A song or mood that Alexa never starts while the Echo still shows a paused track is now noticed and skipped, instead of waiting forever.' },
      { type: 'improved', where: 'Moods', text: 'A phrase Alexa answers "I couldn\'t find…" for is left out of that mood for 30 days at once, instead of after the second miss. 11 built-in phrases Apple Music didn\'t have are replaced by artist names.' },
      { type: 'improved', where: 'Moods', text: 'A very long track (90 minutes of white noise, an 8-hour ambient mix) no longer holds a mood on one phrase for hours: after 20 minutes (8 for a healing frequency) the mood moves to its next phrase. Meditate and Sleep keep long tracks.' },
      { type: 'improved', where: 'Moods', text: 'Instrumental now also plays the chosen language\'s own instrumentals (flute, sitar, piano…), and the play sheet says what Instrumental does.' },
      { type: 'fixed', where: 'Moods, Tray, Scenes', text: 'The language you pick on the Moods screen is remembered for the tray menu, the Ctrl+Alt+M hotkey and scenes, so "Language from the Moods screen" now does what it says.' },
      { type: 'fixed', where: 'Moods', text: 'Mix takes turns between Hindi, English and Punjabi again after a few hours of listening, instead of getting stuck on one language.' },
    ],
  },
  {
    version: '5.6.0', date: '2026-12-11',
    headline: 'My Mix, smoother volume, one-tap timers and a bedtime fade',
    items: [
      { type: 'new', where: 'Home, music', text: 'My Mix: a third button next to the Surprise buttons. It plays your favourites, the songs you listen to the end and your recent plays, mixed with popular songs by the artists you like most, non-stop. Songs you keep skipping are left out, and it learns as you listen.' },
      { type: 'improved', where: 'Home, music', text: 'After you play a song from search results, what comes next is more by that artist, plus results that are other songs, instead of other songs with the same title ("Qismat" no longer queues fifteen other "Qismat"s).' },
      { type: 'improved', where: 'Volume', text: 'Volume no longer stalls Play and Next. Dragging a slider sends one change when you let go, clicks in a row send only the last one, and a change made right after Play waits a moment so Amazon doesn\'t throttle the two together.' },
      { type: 'new', where: 'Home, music', text: 'While Amazon is busy and holds a command, the player says so and counts down ("Starting… Amazon is busy, ~40 s"), so a slow start doesn\'t look like nothing happened.' },
      { type: 'new', where: 'Alarms & timers', text: 'One-tap timers: set the same named timer twice ("Geyser", 45 min) and it becomes a button under the form. ✕ removes one.' },
      { type: 'improved', where: 'Alarms & timers, countdown card', text: 'Stop on a ringing timer also takes it off the list, so there\'s no Cancel to tap afterwards.' },
      { type: 'new', where: 'Home, music', text: 'Bedtime fade: a sleep timer of 15 minutes or more turns the volume down step by step over its last 10-12 minutes, then pauses, and sets the volume back to where it was for next time. Change the volume yourself and the fade leaves it there.' },
      { type: 'improved', where: 'Playlists, Up next, Surprise', text: 'A queue now stops after 3 songs in a row that don\'t start, and at once when the Amazon sign-in has expired, instead of running through its songs.' },
      { type: 'improved', where: 'Moods', text: 'A phrase that doesn\'t play twice in a row is left out of the mood\'s mix for 30 days, then gets another chance.' },
      { type: 'new', where: 'Settings', text: 'Once a week, a note on how Echo Volume did: the problems its diagnostics record found, or that there were none. Switch it off in Settings → Notifications.' },
      { type: 'improved', where: 'Desktop app', text: 'The title bar no longer repeats the name and the page: the logo is in the menu, the page has its heading. The bar beside the page you\'re on no longer gets cut off at the window edge.' },
    ],
  },
  {
    version: '5.5.0', date: '2026-12-11',
    headline: 'A diagnostics record, so problems can be found and fixed',
    items: [
      { type: 'new', where: 'Behind the scenes', text: 'Echo Volume now keeps a 14-day record of what your Echos actually do: songs starting, skipping and ending, how long Amazon held each command, and alarms rung and stopped. It flags known problems as they happen, such as a song cut short, a slow start or a Stop that didn\'t stop, so they can be found and fixed. Nothing extra is sent to Amazon.' },
    ],
  },
  {
    version: '5.4.1', date: '2026-12-11',
    headline: 'Queues play every song to the end, and Stop silences a ringing timer',
    items: [
      { type: 'fixed', where: 'Playlists, Up next', text: 'After a song ended, the next one was sometimes skipped before it started (the Echo was still showing the song before), and the queue then ran one song out of step, cutting songs short. The same happened when Amazon held a play command for a while. Each song is now judged only once its own play command has gone out and it has started.' },
      { type: 'fixed', where: 'Countdown card', text: 'Stop on the countdown card didn\'t silence a ringing timer, alarm or reminder: Amazon said OK and the Echo rang on. Stop now does what "Alexa, stop" does.' },
    ],
  },
  {
    version: '5.4.0', date: '2026-11-04',
    headline: 'A countdown card for the last seconds of a timer, alarm or reminder',
    items: [
      { type: 'new', where: 'Every screen', text: 'In the last 20 seconds before a timer, alarm or reminder ends, a card in the bottom-right corner counts down with a ring that drains, turning orange and then red. It stays put while you scroll. Cancel it from the card before it ends (a timer, or an alarm or reminder that doesn\'t repeat). Once it rings, Stop silences that Echo.' },
      { type: 'new', where: 'Desktop app', text: 'While the app is in the tray, minimized or behind other windows, the countdown card shows in the corner of your screen, over other windows, without taking the focus.' },
      { type: 'new', where: 'Settings', text: 'Choose how early the countdown card shows (10, 20 or 30 seconds, or 1 minute), or turn it off: Settings → Notifications.' },
    ],
  },
  {
    version: '5.2.1', date: '2026-11-01',
    headline: 'Moods move on when Apple Music can\'t find a phrase',
    items: [
      { type: 'fixed', where: 'Moods', text: 'When Alexa answered "I couldn\'t find…", the track from before kept playing and the mood took that as its phrase working (and sometimes learned to like it). Now the mood notices, plays the next phrase, and picks that phrase rarely from then on.' },
      { type: 'fixed', where: 'Moods', text: 'A phrase is no longer marked "Nothing started" while Amazon was still holding the play command.' },
      { type: 'improved', where: 'Moods', text: 'Phrases Apple Music couldn\'t find (hindi ghazals, hindi club songs, hindi morning songs, morning bhajans…) are replaced by artists it does find (Jagjit Singh, Badshah, Lucky Ali, Anuradha Paudwal…).' },
      { type: 'fixed', where: 'Search', text: 'Remixes and live versions ("Sufi (Venky Remix)") now play: the version in brackets is left out of what Alexa is asked, which made it miss the song.' },
      { type: 'fixed', where: 'Activity', text: 'Alexa\'s reply is now found for healing-frequency phrases like "40 Hz gamma waves".' },
    ],
  },
  {
    version: '5.2.0', date: '2026-11-01',
    headline: 'Activity log, a Hindi-English-Punjabi mix for moods, and far fewer Amazon delays',
    items: [
      { type: 'new', where: 'Activity', text: 'See everything Echo Volume did: each command, where it came from, what Alexa heard and what Alexa said back. It opens on Problems, so anything that didn\'t work (for example "I couldn\'t find… on Apple Music", or music that never started) is easy to spot and fix. Scenes show each step; moods show each phrase. Kept for 30 days, with search and export.' },
      { type: 'new', where: 'Moods, Scenes', text: 'Mix: Hindi, English and Punjabi taking turns at random, never the same language twice in a row. Pick it when you play a mood, or for a mood step in a scene.' },
      { type: 'improved', where: 'Moods', text: 'Morning Energizer now plays artists Apple Music can find (Diljit Dosanjh, Vishal-Shekhar, Dua Lipa…) instead of descriptions Alexa answered with "I couldn\'t find…".' },
      { type: 'improved', text: 'Far fewer long "Amazon is busy" waits. Requests to Amazon are spaced out, and they slow down by themselves when Amazon pushes back. A burst now costs a few seconds instead of a 30–60 second stall.' },
      { type: 'improved', where: 'Moods', text: 'When a mood can\'t start, the message names the phrases Alexa couldn\'t find and says how to fix them. The phrase editor explains that artist, song, album or playlist names work best.' },
      { type: 'fixed', where: 'Home', text: 'The TV card no longer says "Checking…" for half a minute when Alexa isn\'t signed in.' },
    ],
  },
  {
    version: '5.1.0', date: '2026-10-31',
    headline: 'A new look, Moods, and 120 fresh songs on every Top songs refresh',
    items: [
      { type: 'new', where: 'Moods', text: 'Moods: pick how you feel or what you\'re doing (Study, Deep Work, Morning Energizer, Sleep…) and matching Apple Music plays on any Echo without end, with optional healing frequencies. It learns from what you skip.' },
      { type: 'new', where: 'Tray', text: 'A Moods menu in the tray, a hotkey (Ctrl+Alt+M) and notifications when a mood starts.' },
      { type: 'new', where: 'Scenes', text: 'Scenes can play or stop a mood, with ready-made mood examples.' },
      { type: 'improved', text: 'A new look: new logo, icons instead of emoji, a custom title bar, a flat graphite Dark theme, and Auto that follows Windows.' },
      { type: 'improved', where: 'Home', text: 'Top songs: 120 per refresh from 250 artists in 18 styles, and a refresh comes back almost at once.' },
    ],
  },
  {
    version: '5.0.0', date: '2026-10-31',
    headline: 'A proper installer, and start with Windows',
    items: [
      { type: 'new', text: 'A new Setup app: choose just you or everyone on the PC, see real progress, and it undoes everything if cancelled. It upgrades older installs and keeps your settings.' },
      { type: 'new', where: 'Tray', text: '"Start with Windows" in the tray menu (starts quietly in the tray), and a notification after an update.' },
      { type: 'new', text: 'Uninstall from inside the app; it asks before deleting your data.' },
    ],
  },
  {
    version: '3.0.0', date: '2026-10-22',
    headline: 'A redesigned app with a sidebar, a phone tab bar and the Midnight theme',
    items: [
      { type: 'improved', text: 'Redesigned: a collapsible sidebar on the PC, a tab bar on phones, and the Midnight theme.' },
      { type: 'improved', where: 'Smart home', text: 'Smart home shows real on/off states, leaves out room groups, and tells two TVs with the same name apart.' },
      { type: 'fixed', where: 'Settings', text: 'Turning off an Echo Show screen works reliably.' },
      { type: 'fixed', text: 'Routines and Stop all also end a playlist or Surprise mix.' },
    ],
  },
];

// Releases after `since` (exclusive), newest first; all of them without `since`
const newer = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
};
const since = (version) => (version ? RELEASES.filter((r) => newer(r.version, version)) : RELEASES);

module.exports = { RELEASES, since, newer };
