const test = require('node:test');
const assert = require('node:assert/strict');
const { notePhrase, isRetired, migrate, RETIRE_DAYS } = require('../moods');

const DAY = 86400000;

test('a phrase that fails twice in a row is retired; one that plays starts over', () => {
  const s = { retired: {} };
  assert.equal(notePhrase(s, 'calm|alpha wave relaxation music', false, 0), null);
  assert.equal(isRetired(s, 'calm|alpha wave relaxation music', 0), false);
  assert.equal(notePhrase(s, 'calm|alpha wave relaxation music', false, 1), 'retired');
  assert.equal(isRetired(s, 'calm|alpha wave relaxation music', 2), true);
  notePhrase(s, 'calm|lofi', false, 0);
  notePhrase(s, 'calm|lofi', true, 1);
  notePhrase(s, 'calm|lofi', false, 2);
  assert.equal(isRetired(s, 'calm|lofi', 3), false);
});

test(`a retired phrase gets another chance after ${RETIRE_DAYS} days, and is retired again at its next miss`, () => {
  const s = { retired: {} };
  notePhrase(s, 'k', false, 0); notePhrase(s, 'k', false, 0);
  assert.equal(isRetired(s, 'k', (RETIRE_DAYS + 1) * DAY), false);
  assert.equal(notePhrase(s, 'k', false, (RETIRE_DAYS + 1) * DAY), 'retired');
  assert.equal(isRetired(s, 'k', (RETIRE_DAYS + 2) * DAY), true);
});

test('migrate keeps retired phrases of known moods, drops junk and long-expired ones', () => {
  const now = Date.now();
  const s = migrate({ retired: { 'study|x': { n: 2, at: now - DAY }, 'nope|y': { n: 2, at: now }, 'study|z': { n: 'bad' }, 'study|old': { n: 2, at: now - 400 * DAY } } });
  assert.deepEqual(Object.keys(s.retired), ['study|x']);
});
