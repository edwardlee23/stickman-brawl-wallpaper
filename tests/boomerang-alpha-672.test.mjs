// A boomerang in flight is drawn at the same opacity whatever shot is drawn before it (issue #672)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32 } from './load-main.mjs';

const DT = 1 / 120;
const MARK = '#d99b57';   // The boomerang's color, so its stroke can be told from every other; it stands out on the dark default, so it is drawn as it is (#1021)

// A 2D context that keeps globalAlpha (with save and restore) and logs the alpha of each
// stroke drawn in the boomerang's color
function recorder(alphas) {
  let st = { alpha: 1, stroke: '#000' };
  const stack = [];
  return new Proxy({}, {
    get: (_, k) => {
      if (k === 'globalAlpha') return st.alpha;
      if (k === 'save') return () => stack.push({ ...st });
      if (k === 'restore') return () => { st = stack.pop() || st; };
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 40 });
      if (k === 'stroke') return () => { if (st.stroke === MARK) alphas.push(st.alpha); };
      return () => {};
    },
    set: (_, k, v) => {
      if (k === 'globalAlpha') st.alpha = v;
      else if (k === 'strokeStyle') st.stroke = v;
      return true;
    },
  });
}

// The boomerang's alpha in a frame where the shot given (or none) is drawn just before it
function boomerangAlpha(before, weather) {
  const alphas = [];
  const { game } = loadMain({
    search: '?count=2', random: mulberry32(1), stiff: true,
    canvas: { getContext: () => recorder(alphas), style: {}, width: 0, height: 0 },
    globals: { performance: { now: () => 0 } },
    ...(weather && { properties: { weather: { value: weather } } }),
  });
  for (let i = 0; i < 4; i++) game.update(DT);
  game.fx.length = 0; game.shots.length = 0;
  for (const f of game.fighters) f.invis = true;
  const f = game.fighters[0];
  if (before) game.shots.push({ kind: before.kind, x: 300, y: 300, vx: 300, vy: 0, z: 0, col: before.col, life: 1, age: 0, owner: f });
  game.shots.push({ kind: 'boomerang', x: 500, y: 300, vx: 300, vy: 0, z: 0, col: MARK, life: 1, age: 0.3, owner: f });
  alphas.length = 0;
  game.render();
  assert.ok(alphas.length > 0, 'no boomerang drawn');
  return alphas;
}

test('a boomerang keeps its opacity whatever shot is drawn before it (#672)', () => {
  const alone = boomerangAlpha(null);
  for (const [name, before, weather] of [
    ['a fireball', { kind: 'fire', col: '#ff8a3d' }],
    ['a fireball in rain', { kind: 'fire', col: '#ff8a3d' }, 'rain'],
    ['an ice shard', { kind: 'ice', col: '#9fe8ff' }],
    ['a shuriken', { kind: 'star', col: '#cccccc' }],
    ['an energy blast', { kind: undefined, col: '#eeeeee' }],
  ]) {
    assert.deepEqual(boomerangAlpha(before, weather), alone, 'after ' + name);
  }
});
