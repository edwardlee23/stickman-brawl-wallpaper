// An item that comes down on a ledge at a crate or barrel (issue #805). A ledge's top is at one
// screen height at every depth, so an item moved out of the prop in depth alone was drawn where it
// was, behind the prop. It is moved along the ledge instead, to lie beside the prop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const EXPOSE = 'window.__m = { props, items, spawnItem, addProp, surfaceOf, FLOOR, span, updateItems, setDrift, driftLedges, propBase, ITEM_KINDS };';
const v = value => ({ value });

function load(seed, moving, [width, height] = [1920, 1080]) {
  const listeners = {};
  const l = loadMain({
    seed, width, height, look: false, expose: EXPOSE,
    properties: { platforms: v(true), props: v(true), items: v(true), movingplatforms: v(moving) },
    window: { addEventListener: (k, f) => { listeners[k] = f; } },
  });
  for (const f of l.game.fighters) f.invis = true;   // Nobody picks an item up
  const resize = (w, h) => { l.window.innerWidth = w; l.window.innerHeight = h; listeners.resize(); };
  return { game: l.game, M: l.window.__m, resize };
}
// The share of an item's drawn box that lies in prop p's
function covered(game, M, it, p) {
  const y = game.groundY(it.z) - it.alt - 6, base = M.propBase(p);
  const [half, up, down] = { staff: [18, 3, 3], hammer: [17, 9, 7] }[it.kind] ?? [9, 9, 7];
  const w = Math.min(it.x + half, p.x + p.w / 2) - Math.max(it.x - half, p.x - p.w / 2);
  const h = Math.min(y + down, base) - Math.max(y - up, base - p.h);
  return w > 0 && h > 0 ? w * h / (2 * half * (up + down)) : 0;
}
function fall(M, it, each = () => {}) {
  for (let i = 0; i < 600 && !it.rest; i++) { M.driftLedges(1 / 60); M.updateItems(1 / 60); each(); }
}

for (const moving of [false, true]) {
  test('no item at rest on a ledge is drawn in a prop, over 150 seeds' + (moving ? ', with moving ledges' : '') + ' (#805)', () => {
    const bad = [];
    let onLedge = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const { game, M } = load(seed, moving);
      for (let k = 0; k < 10; k++) {
        M.items.length = 0;
        const it = M.spawnItem(M.ITEM_KINDS[k % M.ITEM_KINDS.length], 40 + (game.worldW - 80) * ((k * 0.618 + seed * 0.382) % 1));
        fall(M, it);
        assert.ok(it.rest, 'seed ' + seed + ': an item never landed');
        if (M.surfaceOf(it) === M.FLOOR) continue;
        onLedge++;
        const c = Math.max(0, ...M.props.map(p => covered(game, M, it, p)));
        if (c > 0.01) bad.push('seed ' + seed + ', drop ' + k + ': ' + Math.round(c * 100) + '% of a ' + it.kind);
      }
    }
    assert.deepEqual(bad, []);
    assert.ok(onLedge > 500, 'only ' + onLedge + ' items landed on ledges');
  });
}

test('an item over a prop on a ledge is beside it from the start, and falls straight down (#805)', () => {
  for (const kind of ['staff', 'boomerang', 'heart', 'bomb', 'hammer']) for (const dx of [-14, -3, 3, 14]) {
    const { game, M } = load(1, false);
    M.props.length = 0;
    const s = game.platforms[0], x = (s.x0 + s.x1) / 2;
    M.addProp('crate', s, 0, x, 52);
    const it = M.spawnItem(kind, x + dx, 100), at = it.x;
    assert.equal(Math.sign(at - x), Math.sign(dx), 'it went to the far side');
    fall(M, it, () => assert.equal(it.x, at, 'it moved sideways in its fall'));
    assert.equal(M.surfaceOf(it), s);
    assert.equal(it.z, 100, 'its depth changed');
    assert.equal(covered(game, M, it, M.props[0]), 0);
  }
});

test('a prop that a moving ledge carries under a falling item pushes it along, with no jump (#805)', () => {
  const { game, M } = load(1, false);
  M.props.length = 0;
  const s = game.platforms[0], x = (s.x0 + s.x1) / 2;
  M.addProp('crate', s, 0, x, 60);
  M.setDrift(s, 'x', 0, -1);
  const p = M.props[0], it = M.spawnItem('heart', x - p.w / 2 - 9, 60), from = it.x;
  let was = it.x;
  fall(M, it, () => { assert.ok(Math.abs(it.x - was) < 0.5, 'it jumped ' + (it.x - was)); was = it.x; });
  assert.ok(it.x < from - 5, 'the ledge did not carry the prop at it');
  assert.equal(M.surfaceOf(it), s);
  assert.ok(covered(game, M, it, p) < 0.01);
});

test('at a prop near the end of a ledge an item goes to the side with room, or to an end (#805)', () => {
  const { game, M } = load(1, false);
  const s = game.platforms[0], [a, b] = M.span(s);
  M.props.length = 0;
  M.addProp('crate', s, 0, a + 15, 52);
  let it = M.spawnItem('heart', a + 10, 100);
  fall(M, it);
  assert.equal(M.surfaceOf(it), s, 'it left the ledge');
  assert.equal(covered(game, M, it, M.props[0]), 0);
  // No room on either side: it lies at the end, half of it past the prop
  M.props.length = 0;
  s.x1 = a + 40;
  M.addProp('crate', s, 0, a + 18, 52);
  it = M.spawnItem('heart', a + 20, 100);
  fall(M, it);
  assert.equal(it.x, s.x1);
  assert.ok(covered(game, M, it, M.props[0]) <= 0.5);
});

test('an item on a ledge is beside the prop there after the display turns (#805)', () => {
  let onLedge = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { game, M, resize } = load(seed, false);
    M.items.length = 0;
    for (const p of M.props.slice()) if (p.li >= 0) for (const d of [-40, 40]) fall(M, M.spawnItem('heart', p.x + d));
    resize(1080, 1920);
    for (const it of M.items) {
      fall(M, it);
      if (M.surfaceOf(it) === M.FLOOR) continue;
      onLedge++;
      for (const p of M.props) assert.ok(covered(game, M, it, p) <= 0.5, 'seed ' + seed + ': an item in a prop');
    }
  }
  assert.ok(onLedge > 20, 'only ' + onLedge + ' items on ledges after the turn');
});
