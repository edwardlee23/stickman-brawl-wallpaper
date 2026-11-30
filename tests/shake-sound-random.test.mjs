// Drawing and sound never advance Math.random, so a seed's fight does not depend on how many
// frames were drawn or on whether sound is on (issue #546). Issue #501 moved the drawing's
// flicker off Math.random, but the screen shake still drew its offset from it twice a frame,
// and sound took its noise, its noise start and its detune from it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

// An audio node or param that takes every call and property
const anyNode = () => new Proxy(function () {}, {
  get: (o, k) => (k === 'value' ? 0 : k === Symbol.toPrimitive ? () => 0 : anyNode()),
  set: () => true,
  apply: () => anyNode(),
});
class FakeAudioContext {
  constructor() { this.currentTime = 0; this.state = 'running'; this.sampleRate = 48000; this.destination = anyNode(); }
  createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  createGain() { return anyNode(); }
  createDynamicsCompressor() { return anyNode(); }
  createOscillator() { return anyNode(); }
  createBufferSource() { return anyNode(); }
  createBiquadFilter() { return anyNode(); }
  createStereoPanner() { return anyNode(); }
  suspend() { return Promise.resolve(); }
  resume() { return Promise.resolve(); }
}

function load(search) {
  const w = { calls: 0, counting: false };
  const seeded = lcg(1);
  const { game, window } = loadMain({
    search,
    random: () => { if (w.counting) w.calls++; return seeded(); },
    window: { AudioContext: FakeAudioContext },
    globals: { performance: { now: () => 0 } },
    expose: 'window.__setShake = v => { shake = v; };',
  });
  w.game = game;
  w.setShake = window.__setShake;
  w.count = fn => { w.calls = 0; w.counting = true; try { fn(); } finally { w.counting = false; } return w.calls; };
  return w;
}

test('a running render with the screen shaking makes no Math.random calls (#546)', () => {
  const w = load('?count=2&reducemotion=0');
  w.game.update(1 / 60);
  assert.equal(w.count(() => w.game.render()), 0, 'a render without shake');
  const shaken = w.count(() => { w.setShake(9); w.game.render(); });
  assert.equal(shaken, 0, 'a render with shake 9 made ' + shaken + ' Math.random calls');
});

test('sound makes no Math.random calls: creating the context and playing sounds (#546)', () => {
  const w = load('?count=2&sound=1');
  const calls = w.count(() => {
    for (const kind of ['hit', 'whiff', 'boom', 'ko']) assert.equal(w.game.sfx(kind, 100), true, kind + ' did not play');
  });
  assert.equal(calls, 0, 'four sounds made ' + calls + ' Math.random calls');
});
