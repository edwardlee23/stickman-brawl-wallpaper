// The health bar sits above the King's crown and the topknot's bun, so it covers no part of
// either (issue #544), and its top still stays on screen at the jump ceiling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// Loads with a context that logs each call with the fill style it was made under
function load(search) {
  const calls = [], state = {};
  const ctx = new Proxy(state, {
    get: (s, k) => (k in s ? s[k] : (...a) => { calls.push([k, s.fillStyle, ...a]); return { addColorStop() {} }; }),
    set: (s, k, v) => { s[k] = v; return true; },
  });
  const l = loadMain({ ctx, search, stiff: true });
  return { ...l, calls };
}
// Every fighter idle on the floor, apart from each other, drawn once
function render(l) {
  l.game.fighters.forEach((f, i) => Object.assign(f, { state: 'idle', x: 150 + i * 250, z: 50, alt: 0, va: 0 }));
  for (const f of l.game.fighters) f.W = f.joints();
  l.calls.length = 0;
  l.game.render();
}
// The health bar of f, as its [top, bottom, left, right]
function bar(l, f) {
  const r = l.calls.find(c => c[0] === 'fillRect' && c[5] === 2.5 && Math.abs(c[2] - (f.W.head.x - 13)) < 0.5);
  assert.ok(r, 'no health bar');
  return [r[3], r[3] + 2.5, r[2], r[2] + 26];
}

test('the health bar covers no part of the King\'s crown (#544)', () => {
  const l = load('?count=2&mode=ffa');
  const f = l.game.fighters[0];
  f.king = true;
  render(l);
  const [, bottom, left, right] = bar(l, f);
  // The crown: the lines drawn under its gold fill, 1 wide, so half a unit past each point
  const pts = l.calls.filter(c => c[0] === 'lineTo' && c[1] === '#ffd43b' && Math.abs(c[2] - f.W.head.x) < 10);
  assert.equal(pts.length, 7, 'no crown drawn');
  const top = Math.min(...pts.map(c => c[3])) - 0.5;
  assert.ok(pts.every(c => c[2] > left && c[2] < right), 'the crown is not under the bar\'s width, so the test shows nothing');
  assert.ok(top >= bottom, 'the crown reaches y ' + top.toFixed(1) + ', under the bar down to ' + bottom.toFixed(1));
});

test('the health bar covers no part of the topknot\'s bun (#544)', () => {
  const l = load('?count=4&mode=ffa');
  l.window.wallpaperPropertyListener.applyUserProperties({ headgear: { value: true } });
  const f = l.game.fighters[3];
  assert.equal(l.game.gearOf(f), 'topknot');
  render(l);
  const [, bottom] = bar(l, f);
  const bun = l.calls.find(c => c[0] === 'arc' && Math.abs(c[2] - f.W.head.x) < 6 && c[3] < f.W.head.y - 8 && c[4] < 4);
  assert.ok(bun, 'no bun drawn');
  const top = bun[3] - bun[4] - 1;   // Its line is 2 wide
  assert.ok(top >= bottom, 'the bun reaches y ' + top.toFixed(1) + ', under the bar down to ' + bottom.toFixed(1));
});

test('at the jump ceiling the health bar still starts on screen (#544)', () => {
  const l = load('?count=2&mode=ffa');
  const f = l.game.fighters[0];
  render(l);
  Object.assign(f, { state: 'air', alt: l.game.groundY(f.z) - 110 });   // maxAlt(z): feet at FIG_TOP
  for (const g of l.game.fighters) g.W = g.joints();
  l.calls.length = 0;
  l.game.render();
  const [top] = bar(l, f);
  assert.ok(top >= 0, 'the bar starts at y ' + top.toFixed(2) + ', off the top of the screen');
});
