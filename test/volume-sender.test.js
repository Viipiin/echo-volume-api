const test = require('node:test');
const assert = require('node:assert/strict');
const { createVolumeSender, playTarget } = require('../volume-sender');

// A fake clock and gate: sleep() moves time on; the gate is busy until `gateFreeAt`
function rig({ gateFreeAt = 0, plays = {} } = {}) {
  let t = 0;
  const sent = [];
  const sender = createVolumeSender({
    send: async (serial, step) => { sent.push({ serial, step, at: t }); },
    gateIdle: async () => { if (t < gateFreeAt) t = gateFreeAt; },
    lastPlayAt: (serial) => plays[serial] ?? -Infinity,
    quietMs: 6000,
    now: () => t,
    sleep: async (ms) => { t += ms; },
  });
  return { sender, sent, plays, time: () => t };
}

test('values set while the gate is busy collapse into the last one', async () => {
  const { sender, sent } = rig({ gateFreeAt: 40000 });
  await Promise.all([sender.set('A', 3), sender.set('A', 4), sender.set('A', 6)]);
  assert.deepEqual(sent.map((s) => s.step), [6]);
  assert.equal(sent[0].at, 40000);
});

test('every caller is answered once the value that replaced theirs went out', async () => {
  const { sender, sent } = rig({ gateFreeAt: 1000 });
  const done = [];
  await Promise.all([3, 5].map((v) => sender.set('A', v).then(() => done.push(v))));
  assert.deepEqual(done.sort(), [3, 5]);
  assert.equal(sent.length, 1);
});

test('a volume change asked for right after Play waits until the play command has had its quiet time', async () => {
  const { sender, sent } = rig({ plays: { A: 0 } });
  await sender.set('A', 5, { afterPlay: true });
  assert.equal(sent[0].at, 6000);
});

test('automation (crossfade, bedtime fade) does not wait for the quiet time', async () => {
  const { sender, sent } = rig({ plays: { A: 0 } });
  await sender.set('A', 2);
  assert.equal(sent[0].at, 0);
});

test('Echos do not hold each other up', async () => {
  const { sender, sent } = rig({ plays: { A: 0 } });
  await Promise.all([sender.set('A', 5, { afterPlay: true }), sender.set('B', 2, { afterPlay: true })]);
  assert.deepEqual(sent.map((s) => s.serial), ['B', 'A']); // B (nothing played there) goes while A waits
});

test('a failed send rejects its callers and the next value still goes', async () => {
  let fail = true;
  const sent = [];
  const sender = createVolumeSender({
    send: async (_s, step) => { if (fail) { fail = false; throw new Error('throttled'); } sent.push(step); },
    gateIdle: async () => {}, lastPlayAt: () => -Infinity, now: () => 0, sleep: async () => {},
  });
  await assert.rejects(sender.set('A', 3), /throttled/);
  await sender.set('A', 4);
  assert.deepEqual(sent, [4]);
});

test('playTarget: which Echo a command starts or changes playback on', () => {
  const np = (type) => ({ path: '/api/np/command?deviceSerialNumber=G0X1&deviceType=A4Z', body: JSON.stringify({ type }) });
  assert.equal(playTarget(np('PlayCommand').path, np('PlayCommand').body), 'G0X1');
  assert.equal(playTarget(np('NextCommand').path, np('NextCommand').body), 'G0X1');
  assert.equal(playTarget(np('PauseCommand').path, np('PauseCommand').body), null);
  const seq = (op) => JSON.stringify({ sequenceJson: JSON.stringify({ startNode: { type: op.type, operationPayload: JSON.stringify(op.payload) } }) });
  assert.equal(playTarget('/api/behaviors/preview', seq({ type: 'Alexa.Music.PlaySearchPhrase', payload: { deviceSerialNumber: 'S1', searchPhrase: 'qismat' } })), 'S1');
  assert.equal(playTarget('/api/behaviors/preview', seq({ type: 'Alexa.TextCommand', payload: { deviceSerialNumber: 'S2', text: 'play qismat on apple music' } })), 'S2');
  assert.equal(playTarget('/api/behaviors/preview', seq({ type: 'Alexa.TextCommand', payload: { deviceSerialNumber: 'S2', text: 'set volume to 4' } })), null);
});
