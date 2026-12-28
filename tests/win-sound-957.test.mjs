// The win sound belongs to the win banner (issue #957): a round with a knockout replay to follow is
// announced when the replay ends, however it ends, and any other round at once
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
const node = () => new Proxy({}, { get: (o, k) => (o[k] ??= ['connect', 'disconnect', 'start', 'stop'].includes(k) ? () => {} : param()) });
let panner;   // The last sound's
class FakeAudioContext {
  currentTime = 0; state = 'running'; sampleRate = 48000; destination = node();
  createDynamicsCompressor() { return node(); }
  createGain() { return node(); }
  createOscillator() { return node(); }
  createBufferSource() { return node(); }
  createBiquadFilter() { return node(); }
  createStereoPanner() { return (panner = node()); }
  createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  suspend() {}
  resume() {}
}

// A fight with sound on, a second in, and its last fighter just knocked out. frame() runs a frame,
// wins() counts the win sounds played.
function decided(replay) {
  let next, resize, t = 0;
  const { game, window } = loadMain({
    look: false,
    window: { AudioContext: FakeAudioContext, addEventListener: (type, fn) => { if (type === 'resize') resize = fn; } },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } },
  });
  const we = window.wallpaperPropertyListener;
  we.applyUserProperties({ soundeffects: { value: true }, knockoutreplay: { value: replay } });
  const frame = () => next(t += 1000 / 60);
  for (let i = 0; i < 60; i++) frame();
  const f = game.fighters[1];
  f.hp = 0; f.ko(0, -40);
  for (let i = 0; i < 10 && !game.roundOver; i++) frame();
  assert.ok(game.roundOver, 'the round did not end');
  return { game, we, frame, resize: () => resize(), wins: () => game.stats.sfx.win ?? 0 };
}

test('without a replay the win sound plays as the round ends, once (#957)', () => {
  const w = decided(false);
  assert.equal(w.wins(), 1);
  assert.equal(panner.pan.value, 0, 'not from the middle of the screen');
  for (let i = 0; i < 60; i++) w.frame();
  w.we.applyUserProperties({ showhealth: { value: false } });
  w.resize();
  assert.equal(w.wins(), 1, 'played again');
});

test('with a replay the win sound waits until it ends, and plays once (#957)', () => {
  const w = decided(true);
  let held = 0;
  for (; w.game.replay.phase; held++) {
    assert.equal(w.wins(), 0, 'played ' + held + ' frames after the knockout, in the ' + w.game.replay.phase);
    w.frame();
  }
  assert.ok(held > 120, 'the replay ended after ' + held + ' frames');
  assert.equal(w.wins(), 1);
  for (let i = 0; i < 60; i++) w.frame();
  assert.equal(w.wins(), 1, 'played again under the banner');
});

for (const phase of ['tail', 'play']) {
  for (const [what, cut] of [['a settings change', w => w.we.applyUserProperties({ showhealth: { value: false } })],
    ['a new Fighters count', w => w.we.applyUserProperties({ fightercount: { value: 4 } })], ['a resize', w => w.resize()]]) {
    test(what + ' that cuts a replay short (' + phase + ') plays the win sound then, once (#957)', () => {
      const w = decided(true);
      for (let i = 0; i < 300 && w.game.replay.phase !== phase; i++) w.frame();
      assert.equal(w.game.replay.phase, phase);
      assert.equal(w.wins(), 0);
      cut(w);
      assert.equal(w.wins(), 1);
      for (let i = 0; i < 30; i++) w.frame();
      assert.equal(w.wins(), 1, 'played again');
    });
  }
}
