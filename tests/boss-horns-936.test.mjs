// The boss of a Boss round is told by its horns and its heavier lines (issue #936): drawn for a
// boss that stands, on top of its head as the head is turned, clear of its health bar, faded with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const RED = '#ff5a4d', near = (a, b) => Math.abs(a - b) < 0.01;
// Two fighters apart on the floor, the first a boss, drawn once; returns what was drawn, each call
// with the fill, the line width and the alpha it was made under
function draw(change = () => {}) {
  const calls = [], state = {};
  const ctx = new Proxy(state, {
    get: (s, k) => (k in s ? s[k] : (...a) => { calls.push({ k, a, fill: s.fillStyle, line: s.lineWidth, stroke: s.strokeStyle, alpha: s.globalAlpha }); return { addColorStop() {} }; }),
    set: (s, k, v) => { s[k] = v; return true; },
  });
  const { game } = loadMain({ ctx, search: '?count=2&mode=ffa', stiff: true });
  game.fighters.forEach((f, i) => Object.assign(f, { state: 'idle', x: 150 + i * 250, z: 50, alt: 0, va: 0 }));
  const [f, g] = game.fighters;
  f.boss = true;
  for (const o of game.fighters) o.W = o.joints();
  change(f);
  calls.length = 0;
  game.render();
  // The horns are filled; lines drawn after them are made under the same fill
  const last = calls.findLastIndex(c => c.k === 'fill' && c.fill === RED);
  return { game, f, g, calls, horns: calls.slice(0, last + 2).filter(c => c.fill === RED) };
}

test('a boss has two horns, one on each side of its head, under its health bar (#936)', () => {
  const { f, g, calls, horns } = draw(), { x, y } = f.W.head;
  const curves = horns.filter(c => c.k === 'quadraticCurveTo');
  assert.deepEqual(horns.map(c => c.k), ['beginPath', 'moveTo', 'quadraticCurveTo', 'quadraticCurveTo', 'closePath', 'fill', 'stroke',
    'beginPath', 'moveTo', 'quadraticCurveTo', 'quadraticCurveTo', 'closePath', 'fill', 'stroke']);
  const tips = [curves[0], curves[2]].map(c => c.a.slice(2));
  assert.ok(tips[0][0] < x - 5 && tips[1][0] > x + 5, 'tips at x ' + tips.map(t => t[0].toFixed(1)) + ', the head at ' + x.toFixed(1));
  const bar = calls.find(c => c.k === 'fillRect' && c.a[3] === 2.5 && Math.abs(c.a[0] - (x - 13)) < 0.5);
  for (const t of tips) {
    assert.ok(t[1] < y - 10, 'a tip only ' + (y - t[1]).toFixed(1) + ' above the middle of the head');
    assert.ok(t[1] - 0.5 >= bar.a[1] + 2.5, 'a horn reaches ' + (bar.a[1] + 3 - t[1]).toFixed(1) + ' into the health bar');
  }
  assert.ok(horns.every(c => c.line === 1 && c.stroke !== RED));
  assert.ok(horns.every(c => c.k === 'closePath' || !c.a.length || c.a.every((v, i) => i % 2 || Math.abs(v - g.W.head.x) > 100)), 'the other has horns');
});

test('a boss is drawn in heavier lines than the others (#936)', () => {
  const { f, g, calls } = draw();
  // The head's ring, the one circle round the drawn head
  const ring = o => Math.max(...calls.filter(c => c.k === 'arc' && near(c.a[0], o.W.head.x) && near(c.a[1], o.W.head.y)).map(c => c.line));
  assert.ok(ring(f) > ring(g) * 1.5, ring(f) + ' and ' + ring(g));
});

test('the horns turn with the head, fade with the body, and go with a knockout (#936)', () => {
  // Upside down: the head under the shoulders, the horns under the head
  const over = draw(f => { f.W.sh = { x: f.W.head.x, y: f.W.head.y - 12 }; });
  for (const c of over.horns.filter(c => c.k === 'quadraticCurveTo')) assert.ok(c.a[3] > over.f.W.head.y, 'a horn over the neck');
  const faded = draw(f => { f.alpha = 0.4; });
  assert.ok(faded.horns.length > 0 && faded.horns.every(c => c.alpha === 0.4));
  // A head on its own shoulders has no direction to put them in, and still draws
  const flat = draw(f => { f.W.sh = { ...f.W.head }; });
  assert.ok(flat.horns.every(c => c.a.every(v => Number.isFinite(v))));
  assert.equal(draw(f => { f.state = 'ko'; }).horns.length, 0);
});
