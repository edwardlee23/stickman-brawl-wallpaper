// A thrown body stays where it lands and as it lies, and a lift goes no higher than there is room (#1123).
// The drawn body (f.V) is read for a while after a landing, not only in its first step: the ease of a
// landing (#846) still holds the old pose there, whatever the body's own joints have become.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const LIES = 0.3;        // Seconds a landed body is watched: twice as long as the ease into a landing
const v = value => ({ value });
const load = (scale = 100, ledges = false) => loadMain({
  random: () => 0.5, expose: 'window.__in = { THROWS, L };', properties: { figurescale: v(scale), platforms: v(ledges) },
});

// Has a use move id on e, dist in front of it the way dir points, both at x and alt up, neither with a will
// of its own. Returns step(), which runs one step
function stage(game, id, { x = game.worldW / 2, z = 60, alt = 0, dir, dist = 20 }) {
  const [a, e] = game.fighters;
  Object.assign(a, { x, facing: dir, target: e });
  Object.assign(e, { x: x + dir * dist, facing: -dir, target: a });
  for (const f of [a, e]) { Object.assign(f, { z, alt, state: 'idle', vx: 0, vz: 0, va: 0, hp: 100 }); f.W = f.joints(); }
  a.startMove(game.MOVE_BY[id], true);
  return () => {
    for (const f of [a, e]) { f.cool = 99; f.retarget = 99; f.nextMove = null; f.standoff = 0; if (f.state === 'idle') f.vx = f.vz = 0; }
    game.update(DT);
  };
}

// f, once it comes to lie, neither slides nor turns over
function staysAsItLands(f, step, at) {
  for (let t = 0; f.state !== 'down'; t += DT) {
    assert.ok(t < 3, at + ': it never came to lie, but is in ' + f.state);
    step();
  }
  const x = f.V.hip.x, side = Math.sign(f.V.head.x - f.V.hip.x);
  for (let t = 0; t < LIES; t += DT) {
    step();
    assert.equal(f.state, 'down', at);
    const slid = f.V.hip.x - x, head = (f.V.head.x - f.V.hip.x) * side;
    assert.ok(Math.abs(slid) < 2, at + ': its hip slid ' + slid.toFixed(1));
    assert.ok(head > 20, at + ': its head, ' + head.toFixed(0) + ' from its hip, left the side it landed on');
  }
}

test('a body that is thrown, or lands on its back by its own move, lies where and as it landed', () => {
  const { game, window } = load(), { THROWS } = window.__in;
  const thrown = game.MOVES.filter(m => THROWS[m.grab]), lying = game.MOVES.filter(m => m.lies);
  assert.deepEqual([...new Set(thrown.map(m => m.grab))].sort(), Object.keys(THROWS).sort(), 'a kind of throw no move uses');
  assert.ok(lying.length, 'no move lands on its back');
  for (const [moves, who] of [[thrown, 1], [lying, 0]]) for (const m of moves) for (const dir of [1, -1]) {
    const { game: g } = load();
    const step = stage(g, m.id, { dir, dist: m.grab ? 20 : m.near + 8 });
    staysAsItLands(g.fighters[who], step, m.id + (who ? '' : "'s own fighter") + ', facing ' + dir);
  }
});

// Runs a bodyslam until its body lies; each sees every step in which the body is held up or slammed down
function slam(game, o, each) {
  const step = stage(game, 'bodyslam', o), e = game.fighters[1];
  let held = 0;
  for (let t = 0; e.state !== 'down'; t += DT) {
    assert.ok(t < 3, 'the body never came down, but is in ' + e.state);
    step();
    if (e.state !== 'thrown') continue;
    if (e.th.by) held++;
    each(e);
  }
  assert.ok(held * DT > 0.35, 'held up ' + (held * DT).toFixed(2) + ' s');
}

test('a lift at the back of the floor under a side ledge never takes the hip past the top of the ledge', () => {
  // Not at 200%: the ledge there is lower than a standing hip, which is past its top before any lift
  for (const scale of [50, 100, 150]) for (const i of [0, 1]) for (const dir of [1, -1]) {
    const { game } = load(scale, true), p = game.platforms[i];
    let top = Infinity;
    slam(game, { x: (p.x0 + p.x1) / 2, z: 0, dir }, e => { top = Math.min(top, e.V.hip.y); });
    assert.ok(top > p.y, scale + '%, ledge ' + i + ', facing ' + dir + ': the hip rose to ' + top.toFixed(1) + ', the ledge is at ' + p.y.toFixed(1));
    assert.equal(game.fighters[1].alt, 0, 'it came down on the ledge');
  }
});

test('a lift on a side ledge at 200% keeps the whole body on the screen', () => {
  for (const i of [0, 1]) for (const dir of [1, -1]) {
    const { game, window } = load(200, true), { L } = window.__in, p = game.platforms[i], z = 60;
    slam(game, { x: (p.x0 + p.x1) / 2, z, alt: game.groundY(z) - p.y, dir }, e => {
      for (const [k, j] of Object.entries(e.V)) {
        const top = j.y - (k === 'head' ? L.head : 0), at = 'ledge ' + i + ', facing ' + dir + ': ' + k;
        assert.ok(top >= 0, at + ' ' + (-top).toFixed(1) + ' above the screen');
        assert.ok(j.x >= 0 && j.x <= game.worldW, at + ' at ' + j.x.toFixed(1) + ' of ' + game.worldW);
      }
    });
  }
});
