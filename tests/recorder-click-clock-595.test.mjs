// The click blast's cooldown reads the event's timeStamp. The recorders' fixed clock stopped
// performance.now but not Event.timeStamp, so whether a second click in a clip blasted
// depended on how much real time the machine took between the two (#595).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fixedClock } from '../scripts/record-demo.mjs';

// The recorder's page: the fixed clock, then main.js with Click to blast on. Event stands in
// for the browser's, whose timeStamp runs on the real clock; here the real clock never moves,
// as on a machine fast enough that no real time passes between two clicks.
function page() {
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx };
  const listeners = {};
  const context = vm.createContext({
    console, URLSearchParams,
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    performance: { now: () => 5000 },
    location: { search: '?count=6&mode=ffa&sound=0&seed=1' },
    document: { getElementById: () => canvas, querySelector: () => canvas, body: { style: {} } },
  });
  context.window = context;
  vm.runInContext('globalThis.Event = class Event {}; Object.defineProperty(Event.prototype, "timeStamp", { get: () => 5000, configurable: true });', context);
  vm.runInContext(fixedClock(), context);
  vm.runInContext(readFileSync(new URL('../wallpaper/main.js', import.meta.url), 'utf8'), context, { filename: 'wallpaper/main.js' });
  context.wallpaperPropertyListener.applyUserProperties({ clickblast: { value: true } });
  const game = context.__stickmanBrawl;
  // The fx one click adds: a blast makes an impact, and an ignored click makes none
  const click = () => {
    const e = Object.assign(new context.Event(), { clientX: 100, clientY: 100, button: 0 });
    const before = game.fx.length;
    for (const fn of listeners.pointerdown ?? []) fn(e);
    return game.fx.length - before;
  };
  const steps = n => { for (let i = 0; i < n; i++) context.__advance(50); };
  return { click, steps };
}

test('under the fixed clock, two clicks 1.0 s apart in game time both blast (#595)', () => {
  const { click, steps } = page();
  steps(5);
  assert.ok(click() > 0, 'the first click blasts');
  steps(20);
  assert.ok(click() > 0, 'a click 1.0 s later blasts, past BLAST_COOL, whatever the real delay');
});

test('under the fixed clock, two clicks 0.25 s apart in game time give one blast (#595)', () => {
  const { click, steps } = page();
  steps(5);
  assert.ok(click() > 0, 'the first click blasts');
  steps(5);
  assert.equal(click(), 0, 'a click 0.25 s later is within BLAST_COOL');
});
