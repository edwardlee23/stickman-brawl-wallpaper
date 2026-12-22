// Runs main.js in a sandbox with floating platforms on and checks that the energy beam is not
// picked from a ledge when its line to the target would end on that same ledge (issue #387).
// A beam coming down stops at the first ledge top it meets, the shooter's own included (#217),
// so from the middle ledge at a target on the floor past the ledge's end it often ended a few
// steps in front of the shooter and could not hit. Math.random is seeded, so each run is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { REACHABLE, picksOf } from './frozen-picks.mjs';

const DT = 1 / 60;

function load(seed) {
  return loadMain({ seed, look: false, expose: REACHABLE, properties: { platforms: { value: true } } });
}
const byId = (game, id) => [...game.MOVES, ...game.SUPER, ...game.MAGIC, ...game.NINJA].find(m => m.id === id);
const middle = game => game.platforms.reduce((q, r) => (r.y < q.y ? r : q));   // The middle ledge is the highest

// a stands on the middle ledge at x, at depth 40, facing e, which flinches on the floor tx
// past the ledge's end on side (1 right, -1 left). Returns how often pickMove chose the beam in
// 400 picks, and, when the beam is fired, whether it ended on a's own ledge all through its firing (after its
// first 0.1 s, while the hands still swing up from the charge) and whether it hit e.
function shot(x, tx, side) {
  const loaded = load(1), { game } = loaded;
  const p = middle(game), z = 40, [a, e] = game.fighters;
  Object.assign(a, { x, z, alt: game.groundY(z) - p.y, va: 0, vx: 0, vz: 0, facing: side, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: side > 0 ? p.x1 + tx : p.x0 - tx, z, alt: 0, va: 0, vx: 0, vz: 0, facing: -side, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, retarget: 99, target: a });
  for (const f of game.fighters) f.W = f.joints();
  const picks = picksOf(loaded, a, e, 'beam');
  a.startMove(byId(game, 'beam'));
  let fired = 0, own = true;
  for (let t = 0; t < 4 && a.state === 'attack'; t += DT) {
    a.update(DT);
    if (!a.rag) a.W = a.joints();
    const md = a.md;
    if (!md || md.ph !== 'fire' || !md.E || a.st - md.t0 < 0.1) continue;
    fired++;
    if (!(Math.abs(md.E.y - p.y) < 0.5 && md.E.x >= p.x0 && md.E.x <= p.x1)) own = false;
  }
  own = own && fired > 0;
  return { picks, own, hit: e.hp < 1000 };
}

// Every case, run once and kept: both tests read the same ones, and every case loads a fight of
// its own, so the order they run in changes nothing (#637)
let kept = null;
function cases(each) {
  if (!kept) {
    const p = middle(load(1).game);
    kept = [];
    for (const side of [1, -1]) for (let x = p.x0 + 10; x <= p.x1 - 10; x += 20) {
      for (let tx = 40; tx <= 684; tx += 40) kept.push([shot(x, tx, side), `side ${side} x ${x.toFixed(0)} target ${tx} out`]);
    }
  }
  for (const [r, at] of kept) each(r, at);
}

test('the beam is not picked from a ledge when its line would end on that ledge (#387)', () => {
  const bad = [];
  let ownCases = 0;
  cases((r, at) => {
    if (r.own) ownCases++;
    if (r.own && r.picks) bad.push(`${at}: ${r.picks} beam picks`);
  });
  assert.ok(ownCases > 0, 'no beam ended on its own ledge');
  assert.deepEqual(bad, []);
});

test('from the ledge the beam is still picked at every floor target it hits (#387)', () => {
  const dropped = [];
  let hits = 0;
  cases((r, at) => {
    if (!r.hit) return;
    hits++;
    if (!r.picks) dropped.push(at);
  });
  assert.ok(hits >= 10, `only ${hits} beams hit`);
  assert.deepEqual(dropped, [], 'beams that hit but are no longer picked');
});
