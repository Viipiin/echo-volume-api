const test = require('node:test');
const assert = require('node:assert/strict');
const { createLimiter } = require('../amazon-limiter');

test('idle() settles only after every queued command finished', async () => {
  const limiter = createLimiter({ baseGap: 5 });
  const done = [];
  limiter.write(() => new Promise((r) => setTimeout(() => { done.push(1); r(); }, 20)));
  limiter.write(async () => { done.push(2); });
  await limiter.idle();
  assert.deepEqual(done, [1, 2]);
});

test('idle() waits for a command queued while it waited', async () => {
  const limiter = createLimiter({ baseGap: 5 });
  const done = [];
  limiter.write(() => new Promise((r) => setTimeout(() => { done.push(1); limiter.write(async () => { done.push(2); }); r(); }, 10)));
  await limiter.idle();
  assert.deepEqual(done, [1, 2]);
});

test('idle() with nothing queued settles at once', async () => {
  await createLimiter().idle();
});

test('status().etaMs: the throttle hold left plus the commands queued ahead', () => {
  let t = 100000;
  const limiter = createLimiter({ baseGap: 1500, now: () => t });
  assert.equal(limiter.status().etaMs, 0);
  limiter.throttled(40000); // gap doubles to 3 s
  const s = limiter.status();
  assert.equal(s.gapMs, 3000);
  assert.ok(s.etaMs > 30000 && s.etaMs <= 40000 + 3000, `eta ${s.etaMs}`);
});

test('onChange fires when a command is queued and when it leaves the queue', async () => {
  let n = 0;
  const limiter = createLimiter({ baseGap: 1, onChange: () => n++ });
  await limiter.write(async () => {});
  assert.equal(n, 2);
});
