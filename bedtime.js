// Bedtime fade (backlog #8): the sleep timer used to cut the music off at full volume. Over its last 10-12 minutes the
// volume now steps down to 1 (Alexa's 10), then the music pauses and the volume goes back to where it was, so it isn't
// silent next time. Steps of 10 (Alexa's scale), at most MAX_STEPS of them: Amazon throttles commands sent often.
//
//   fadeLength(minutes) → ms of fade before a sleep timer of that many minutes ends (0: too short to fade)
//   fadePlan(volume, fadeMs) → [{ atMs (from the start of the fade), v }]

const MAX_STEPS = 6;
const fadeLength = (minutes) => (minutes >= 15 ? Math.min(12, Math.floor(minutes / 1.5)) * 60000 : 0);

function fadePlan(volume, fadeMs) {
  if (!(volume > 10) || !(fadeMs > 0)) return [];
  const levels = [];
  for (let v = Math.round(volume / 10) * 10 - 10; v >= 10; v -= 10) levels.push(v);
  // Too many steps: keep MAX_STEPS of them spread out, always ending at 10
  const pick = levels.length <= MAX_STEPS ? levels
    : Array.from({ length: MAX_STEPS }, (_, i) => levels[Math.round(((i + 1) * levels.length) / MAX_STEPS) - 1]);
  const gap = fadeMs / pick.length;
  return pick.map((v, i) => ({ atMs: Math.round(i * gap), v }));
}

module.exports = { fadeLength, fadePlan, MAX_STEPS };
