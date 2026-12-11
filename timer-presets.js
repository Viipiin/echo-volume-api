// Timer presets (backlog #7): the same named timer ("Geyser 45 min") was set by hand again and again. Once a named
// timer of one length has been set twice it becomes a preset, a one-tap button on the Alarms & timers screen; ✕
// removes it (and it takes two more of that timer to come back). State, in store.timerPresets: { list, seen }.
//
//   noteTimer(state, { label, minutes }) → true when this made it a preset
//   removePreset(state, { label, minutes })

const MAX_PRESETS = 8;
const key = (p) => `${String(p.label || '').trim().toLowerCase()}|${Number(p.minutes)}`;
const same = (a, b) => key(a) === key(b);

function noteTimer(state, { label, minutes }) {
  label = String(label || '').replace(/\s+/g, ' ').trim();
  if (!label || !(minutes > 0)) return false;
  const p = { label, minutes: Number(minutes) };
  if (state.list.some((x) => same(x, p))) return false;
  const k = key(p);
  const s = (state.seen[k] ||= { n: 0, label }); // the name as first typed
  if (++s.n < 2) return false;
  delete state.seen[k];
  state.list.unshift({ label: s.label, minutes: p.minutes });
  state.list.length = Math.min(state.list.length, MAX_PRESETS);
  return true;
}

function removePreset(state, p) {
  state.list = state.list.filter((x) => !same(x, p));
  delete state.seen[key(p)];
}

module.exports = { noteTimer, removePreset, MAX_PRESETS };
