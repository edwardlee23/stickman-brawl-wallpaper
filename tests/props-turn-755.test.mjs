// The display turned to portrait in the middle of a round (issue #755): the props keep their place
// along the floor, which on a far narrower world put crates and barrels inside each other, and
// left items lying inside a crate. Props that would overlap move apart, and an item in a prop
// moves out of it in depth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const EXPOSE = 'window.__m = { props, items, spawnItem, addProp, clearOfProps, ledgeOf, span, FLOOR, PROP_D, DEPTH };';

function load(seed, [width, height], extra = {}) {
  const listeners = {};
  const l = loadMain({
    width, height, seed, expose: EXPOSE, look: false, properties: { props: { value: true }, ...extra },
    window: { addEventListener: (k, f) => { listeners[k] = f; } },
  });
  const resize = (w, h) => { l.window.innerWidth = w; l.window.innerHeight = h; listeners.resize(); };
  return { ...l, M: l.window.__m, resize };
}
const overlap = (p, q) => p.s === q.s && Math.abs(p.x - q.x) < (p.w + q.w) / 2;
const inside = (M, it, p) => Math.abs(it.x - p.x) < p.w / 2 && Math.abs(it.z - p.z) < M.PROP_D;

for (const [w, h] of [[1280, 720], [1920, 1080]]) {
  test(`${w}x${h} turned to portrait: no two props overlap and no item lies in one, over 300 seeds (#755)`, () => {
    const bad = [];
    let had = 0, kept = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const { game, M, resize } = load(seed, [w, h]);
      M.spawnItem('heart', game.worldW * 0.3, undefined, 0);
      M.spawnItem('heart', game.worldW * 0.7, undefined, 0);
      had += M.props.length;
      resize(h, w);
      kept += M.props.length;
      M.props.forEach((p, i) => {
        if (M.props.some((q, j) => j > i && overlap(p, q))) bad.push('seed ' + seed + ': props overlap');
        if (p.x - p.w / 2 < 0 || p.x + p.w / 2 > game.worldW) bad.push('seed ' + seed + ': a prop off screen');
        for (const it of M.items) if (inside(M, it, p)) bad.push('seed ' + seed + ': an item in a prop');
      });
      for (const it of M.items) if (it.alt !== 0 || it.z < 0 || it.z > M.DEPTH) bad.push('seed ' + seed + ': an item off the floor');
    }
    assert.deepEqual(bad, []);
    assert.equal(kept, had, 'props went, with room for them all');
  });
}

test('a resize that leaves room keeps each prop at its place along the floor, and turning back restores them (#755)', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { M, resize } = load(seed, [1280, 720]);
    const was = Array.from(M.props, p => p.x);
    const atPlace = what => {
      const [a, b] = M.span(M.FLOOR);
      for (const p of M.props) assert.equal(p.x, a + p.u * (b - a), 'seed ' + seed + ', ' + what);
    };
    resize(1000, 720); atPlace('narrower');
    resize(1600, 720); atPlace('wider');
    resize(720, 1280); resize(1280, 720);
    assert.equal(M.props.length, was.length);
    M.props.forEach((p, i) => assert.ok(Math.abs(p.x - was[i]) < 1e-9, 'seed ' + seed + ': a prop did not come back'));
  }
});

test('an item between two props close together ends in neither (#755)', () => {
  const { M } = load(1, [1280, 720]);
  for (const [z0, z1] of [[50, 66], [16.1, 30.7], [33.33, 47.9], [61.7, 88.2], [103.9, 95.3]]) {
    M.props.length = 0;
    M.addProp('crate', M.FLOOR, -1, 300, z0);
    M.addProp('crate', M.FLOOR, -1, 332, z1);
    for (let x = 280; x <= 352; x += 2) for (let z = 0; z <= M.DEPTH; z += 2.1) {
      const it = { x, z, alt: 0, rest: true };
      M.clearOfProps(it);
      for (const p of M.props) if (Math.abs(x - p.x) < p.w / 2 + 8) {
        assert.ok(Math.abs(it.z - p.z) > M.PROP_D + 3.99, 'dropped at ' + x + ', ' + z + ' it lies in or at a prop, at depth ' + it.z);
      }
      assert.ok(it.z >= 0 && it.z <= M.DEPTH);
    }
  }
});

test('an item on a ledge moved out of a prop there stays at the ledge top (#755)', () => {
  const { game, M, resize } = load(1, [1280, 720], { platforms: { value: true } });
  M.props.length = 0;
  const s = game.platforms[0], x = (s.x0 + s.x1) / 2;
  M.addProp('crate', s, 0, x, 60);
  const it = M.spawnItem('heart', x, 60, game.groundY(60) - s.y);
  Object.assign(it, { z: 58, alt: game.groundY(58) - s.y, rest: true });
  resize(1280, 720);
  assert.ok(!inside(M, it, M.props[0]), 'the item lies in the prop');
  assert.equal(M.ledgeOf(it), game.platforms[0], 'the item left the ledge');
});
