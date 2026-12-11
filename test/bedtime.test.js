const test = require('node:test');
const assert = require('node:assert/strict');
const { fadeLength, fadePlan } = require('../bedtime');

test('fadeLength: the last 10-12 minutes of a sleep timer of 15 minutes or more', () => {
  assert.equal(fadeLength(10), 0);
  assert.equal(fadeLength(15), 10 * 60000);
  assert.equal(fadeLength(30), 12 * 60000);
  assert.equal(fadeLength(120), 12 * 60000);
});

test('fadePlan steps down in Alexa steps to 10, evenly over the fade', () => {
  const plan = fadePlan(50, 12 * 60000);
  assert.deepEqual(plan.map((s) => s.v), [40, 30, 20, 10]);
  assert.deepEqual(plan.map((s) => s.atMs), [0, 3, 6, 9].map((m) => m * 60000));
});

test('fadePlan: at most 6 steps (Amazon throttles bursts), none from 10 or below', () => {
  const plan = fadePlan(100, 12 * 60000);
  assert.equal(plan.length, 6);
  assert.equal(plan.at(-1).v, 10);
  assert.ok(plan.every((s, i) => i === 0 || s.v < plan[i - 1].v));
  assert.deepEqual(fadePlan(10, 600000), []);
  assert.deepEqual(fadePlan(null, 600000), []);
});
