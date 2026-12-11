const test = require('node:test');
const assert = require('node:assert/strict');
const { noteTimer, removePreset, MAX_PRESETS } = require('../timer-presets');

test('a named timer set a second time becomes a preset', () => {
  const s = { list: [], seen: {} };
  assert.equal(noteTimer(s, { label: 'Geyser', minutes: 45 }), false);
  assert.deepEqual(s.list, []);
  assert.equal(noteTimer(s, { label: 'geyser ', minutes: 45 }), true);
  assert.deepEqual(s.list, [{ label: 'Geyser', minutes: 45 }]);
  assert.equal(noteTimer(s, { label: 'Geyser', minutes: 45 }), false); // already one
});

test('timers without a name, or another length, are their own', () => {
  const s = { list: [], seen: {} };
  noteTimer(s, { label: '', minutes: 10 }); noteTimer(s, { label: '', minutes: 10 });
  noteTimer(s, { label: 'Tea', minutes: 3 }); noteTimer(s, { label: 'Tea', minutes: 4 });
  assert.deepEqual(s.list, []);
});

test('the newest presets are kept, and a removed one does not come back at once', () => {
  const s = { list: [], seen: {} };
  for (let i = 0; i < MAX_PRESETS + 2; i++) { noteTimer(s, { label: `T${i}`, minutes: 5 }); noteTimer(s, { label: `T${i}`, minutes: 5 }); }
  assert.equal(s.list.length, MAX_PRESETS);
  assert.equal(s.list[0].label, `T${MAX_PRESETS + 1}`);
  removePreset(s, { label: 'T9', minutes: 5 });
  assert.ok(!s.list.some((p) => p.label === 'T9'));
  assert.equal(noteTimer(s, { label: 'T9', minutes: 5 }), false);
  assert.equal(noteTimer(s, { label: 'T9', minutes: 5 }), true);
});
