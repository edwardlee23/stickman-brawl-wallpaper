// The display turned to portrait in the middle of a round (issue #755): the props keep their place
// along the floor, which on a far narrower world put crates and barrels inside each other, and
// left items lying inside a crate. Props that would overlap move apart, and an item in a prop
// moves out of it in depth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const EXPOSE = 'window.__m = { props, items, spawnItem, addProp, clearOfProps, ledgeOf, span, FLOOR, PROP_D, DEPTH, setDrift, driftLedges, updateItems };';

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

// On a far narrower world a ledge is far shorter, so a prop's place along it can be nearer its end
// than half the prop's width (#792)
for (const [w, h] of [[1920, 1080], [3440, 1440], [3840, 1080]]) {
  test(`${w}x${h} turned to portrait: each prop stands inside the ends of its surface, over 100 seeds (#792)`, () => {
    const bad = [];
    let onLedge = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const { game, M, resize } = load(seed, [w, h], { platforms: { value: true } });
      const past = when => {
        for (const p of M.props) {
          const [a, b] = M.span(p.s), out = Math.max(a - (p.x - p.w / 2), p.x + p.w / 2 - b);
          if (out > 1e-9) bad.push('seed ' + seed + ', ' + when + ': a ' + p.kind + ' ' + out.toFixed(1) + ' past an end');
        }
      };
      past('before');
      const was = new Map(Array.from(M.props, p => [p, p.x]));
      resize(h, w); past('turned');
      // One whose ledge is still there, and long enough for it, is kept (#805)
      for (const p of was.keys()) {
        const s = p.li >= 0 && game.platforms[p.li];
        if (s && M.span(s)[1] - M.span(s)[0] >= p.w && !M.props.includes(p)) bad.push('seed ' + seed + ', turned: a ' + p.kind + ' went from ledge ' + p.li);
      }
      onLedge += M.props.filter(p => p.li >= 0).length;
      resize(w, h); past('turned back');
      for (const p of M.props) if (Math.abs(p.x - was.get(p)) > 1e-9) bad.push('seed ' + seed + ': a prop did not come back');
    }
    assert.deepEqual(bad, []);
    assert.ok(onLedge > 50, 'only ' + onLedge + ' props on ledges after the turn');
  });
}

test('a prop on a ledge that a resize leaves shorter than the prop goes (#792)', () => {
  const { game, M, resize } = load(1, [1280, 720], { platforms: { value: true } });
  M.props.length = 0;
  const s = game.platforms[0];
  M.addProp('crate', s, 0, (s.x0 + s.x1) / 2, 60);
  resize(293, 1280);   // About the narrowest world with side ledges (#1038)
  const [a, b] = M.span(game.platforms[0]);
  assert.ok(b - a < 30, 'the ledge is ' + (b - a) + ' long, room for the crate');
  assert.equal(M.props.length, 0);
});

test('an item that falls where a moving ledge carries a prop is moved clear, on the ledge (#792)', () => {
  for (const kind of ['crate', 'barrel']) for (const z of [30, 52, 60, 68, 90]) {
    const { game, M } = load(1, [1280, 720], { platforms: { value: true }, items: { value: true } });
    for (const f of game.fighters) f.x = game.worldW - 20;   // Nobody near to pick it up
    M.props.length = 0; M.items.length = 0;
    const s = game.platforms[0], x = (s.x0 + s.x1) / 2;
    M.addProp(kind, s, 0, x, 60);
    M.setDrift(s, 'x', 0, -1);   // To the left, where this ledge has the more room
    const p = M.props[0], it = M.spawnItem('heart', x - p.w / 2 - 9, z, game.groundY(z) + 200);   // Long enough a fall to be carried under
    const from = it.x;
    assert.equal(from, x - p.w / 2 - 9, 'the drop starts clear of the prop');
    for (let i = 0; i < 240 && !it.rest; i++) { M.driftLedges(1 / 60); M.updateItems(1 / 60); }
    const what = kind + ', dropped at depth ' + z;
    assert.ok(it.rest, what + ': it never landed');
    assert.ok(Math.abs(from - p.x) < p.w / 2, what + ': the ledge did not carry the prop under it');
    assert.ok(!inside(M, it, p), what + ': it lies in the prop, at depth ' + it.z);
    assert.equal(M.ledgeOf(it), s, what + ': it left the ledge');
    // Along the ledge, as a move in depth would leave it drawn behind the prop (#805)
    assert.ok(Math.abs(it.x - p.x) > p.w / 2 + 8.9, what + ': it is drawn in the prop');
    assert.equal(it.z, z, what + ': its depth changed');
  }
});
