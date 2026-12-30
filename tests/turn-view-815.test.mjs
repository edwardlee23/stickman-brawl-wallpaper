// Runs the modules in a sandbox and checks that a fighter that turns round is drawn turning over
// about 0.1 s, through edge on, instead of being mirrored in one step (issue #815), that the fight
// itself does not see it, and that a strike is still drawn where it hits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, modules, lcg } from './load-main.mjs';

const DT = 1 / 60;
const load = (o) => loadMain({ random: 0.5, ...o }).game;
// Fighter a standing still at x 600, its target far off to its right, and both held from acting
function stand(o = {}) {
  const game = load();
  game.update(DT);
  const [a, e] = game.fighters;
  Object.assign(a, { x: 600, z: 50, facing: 1, vx: 0, cool: 99, retarget: 99, target: e, ...o });
  Object.assign(e, { x: 1200, z: 50, facing: -1, vx: 0, cool: 99, retarget: 99, target: a });
  for (let i = 0; i < 20; i++) a.stepLook(DT);
  return { game, a, e };
}
// How far each side of x the front hand is drawn, in the units of how far the game has it: 1 to -1
const side = (a) => (a.viewJoints().hF.x - a.x) / Math.abs(a.joints().hF.x - a.x);

test('#815: a fighter that turns round is drawn turning over 0.1 s, evenly and through edge on', () => {
  const { a } = stand();
  assert.ok(Math.abs(side(a) - 1) < 0.05, 'drawn at ' + side(a) + ' before the turn');
  a.facing = -1;
  const seen = [];
  for (let i = 0; i < 6; i++) { a.stepLook(DT); seen.push(side(a)); }
  // A sixth of the way in each step
  seen.forEach((s, i) => assert.ok(Math.abs(s - (1 - (i + 1) / 3)) < 0.07, 'step ' + (i + 1) + ' drawn at ' + s.toFixed(2)));
  assert.ok(Math.abs(a.viewFacing() + 1) < 1e-9);
  a.facing = 1; a.stepLook(DT); a.facing = -1; a.stepLook(DT); a.stepLook(DT);
  assert.ok(Math.abs(a.viewFacing() + 1) < 1e-9, 'a turn taken back goes on from where it is');
});

test('#815: in a fight no drawn hand, foot or head jumps to the other side as its fighter turns', () => {
  const game = load({ random: lcg(3), search: '?count=4&mode=ffa' });
  const prev = new Map();
  let turns = 0, eased = 0;
  for (let i = 0; i < 60 * 60; i++) {
    game.update(DT);
    for (const f of game.fighters) {
      const p = prev.get(f), fac = f.drawFacing();
      if (p && !f.rag && p.fac !== fac) {
        turns++;
        // Not in a strike before it is over, which it hurries for, nor in one begun and cut short by a hit in this
        // same step (two states on), nor out of sight or in a turn of its own
        const m = f.state === 'attack' ? f.move : null, free = f.starts - p.starts < 2 && !f.invis && !p.invis && !f.ease?.over && f.alpha === 1 && !(m && !m.type && f.st < m.wind + m.act);
        if (free) eased++;
        if (free) assert.ok(Math.abs(f.viewFacing() - p.view) <= 0.34, 'fighter ' + f.id + ' in ' + f.state + ' turned by ' + Math.abs(f.viewFacing() - p.view).toFixed(2) + ' of 2 in step ' + i);
      }
      if (f.V) prev.set(f, { fac, view: f.viewFacing(), invis: f.invis, starts: f.starts });
    }
  }
  assert.ok(eased > 20, 'only ' + eased + ' of ' + turns + ' turns were eased');
});

test('#815: a strike started as its fighter turns is drawn where it hits, however short its wind-up', () => {
  const { MOVES } = load();
  for (const m of MOVES.filter((o) => o.hit)) {
    const { game, a, e } = stand({ facing: -1 });
    a.facing = 1; e.x = 2000;
    a.startMove(m);
    let steps = 0;
    while (a.move === m && a.st < m.wind + m.act - DT) {
      a.cool = e.cool = 99;
      game.update(DT);
      if (a.move === m && a.st >= m.wind) { steps++; assert.equal(a.viewFacing(), a.drawFacing(), m.id + ' drawn turning at ' + a.st.toFixed(3) + ', active from ' + m.wind); }
    }
    assert.ok(steps, m.id + ' was never active');
  }
});

test('#897: a spinning move is drawn turning into its strike, not mirrored', () => {
  const ids = [];
  for (const m of load().MOVES.filter((o) => o.spin)) {
    const { game, a, e } = stand();
    e.x = 2000;
    a.startMove(m);
    let was = a.viewFacing(), most = 0;
    while (a.move === m && a.st < m.wind + m.act - DT) {
      e.cool = 99; game.update(DT);
      most = Math.max(most, Math.abs(a.viewFacing() - was)); was = a.viewFacing();
    }
    assert.equal(was, -a.facing, m.id + ' does not strike turned round');
    assert.ok(most < 0.45, m.id + ' turned by ' + most.toFixed(2) + ' of 2 in one step');
    ids.push(m.id);
  }
  assert.ok(ids.length >= 4, String(ids));
});

test('#898: head gear turns round over 0.1 s where an ease mirrors the way a body is held', () => {
  let flips = 0;
  // A minute has 3 flips or so, and some have none: on until enough are seen, 20 minutes at most
  for (let seed = 7; seed < 27 && flips <= 3; seed++) for (let i = 0, prev = new Map(), game = load({ random: lcg(seed), search: '?count=4&mode=ffa' }); i < 60 * 60; i++) {
    game.update(DT);
    for (const f of game.fighters) {
      if (!f.W) continue;   // New in a round begun this step, not yet placed
      const p = prev.get(f), now = { gear: f.viewGear(), face: f.viewFacing(), invis: f.invis, x: f.W.hip.x, move: f.move };
      prev.set(f, now);
      if (!p || p.invis || now.invis || Math.abs(now.x - p.x) > 60) continue;   // Out of sight, or teleported
      if (now.move !== p.move && now.move?.type === 'substitute') continue;   // Teleported too, by less than that across a close attacker
      if (Math.abs(now.face - p.face) > 1.5) flips++;
      assert.ok(Math.abs(now.gear - p.gear) < 0.34, 'fighter ' + f.id + ' in ' + f.state + ' turned its gear by ' + (now.gear - p.gear).toFixed(2) + ' in step ' + i);
    }
  }
  assert.ok(flips > 3, 'only ' + flips + ' flips in 20 minutes');
});

test('#815: the end of a spinning strike is drawn turning back, not mirrored', () => {
  const { game, a, e } = stand();
  const m = game.MOVES.find((o) => o.id === 'backkick');
  e.x = 2000;
  a.startMove(m);
  let was = null, end = null;
  for (let i = 0; i < 120 && a.move === m; i++) {
    e.cool = 99; game.update(DT);
    if (was && was.spin && !a.spin && a.st > m.wind + m.act) end = Math.abs(a.viewFacing() - was.view);
    was = { spin: a.spin, view: a.viewFacing() };
  }
  if (was.spin && !a.spin) end = Math.abs(a.viewFacing() - was.view);
  assert.ok(end !== null && end <= 0.34, 'turned back by ' + end);
});

test('#815: a fighter new in a round is drawn facing the way the round sets it, and turns from there', () => {
  const { game } = stand();
  const f = new game.fighters[0].constructor(1, 600, 50, 0, 0);
  f.facing = -1;
  assert.equal(f.viewFacing(), -1);
  f.facing = 1; f.stepLook(DT);
  assert.ok(f.viewFacing() < 0, 'turned at once');
});

test('#815: out of sight, after a teleport and in a turn of its own the body is drawn as it faces', () => {
  for (const o of [{ invis: true }, { ease: { t: 0, over: true, fac: -1, ahead: 0 }, drawn: { fac: -1 } }]) {
    const { a } = stand();
    Object.assign(a, o, { facing: -1 });
    a.stepLook(DT);
    assert.equal(a.viewFacing(), -1, JSON.stringify(o));
  }
  const { a, e } = stand();
  a.facing = -1; a.stepLook(DT);
  assert.ok(Math.abs(a.viewFacing()) < 1);
  e.facing = 1; a.appearBehind(e);
  assert.equal(a.viewFacing(), a.drawFacing(), 'after a teleport');
});

test('#815: the head gear turns with the head, a shadow clone\'s too, and in a knockout replay', () => {
  const read = (p) => readFileSync(new URL('../wallpaper/' + p, import.meta.url), 'utf8');
  assert.match(read('replay.js').match(/SNAP_KEYS = \[[^\]]*\]/)[0], /'gear'/);
  // The brim of a cap: its far end drawn over the head's own middle at edge on
  const pts = [];
  const ctx = new Proxy({}, { get: (_, k) => (k === 'lineTo' ? (x, y) => pts.push({ x, y }) : () => ({ addColorStop() {} })), set: () => true });
  const { game, window } = loadMain({ random: 0.5, ctx, properties: { headgear: { value: true } }, expose: 'window.__h = drawHeadgear;' });
  game.update(DT);
  const f = game.fighters[0];
  f.id = 2; f.facing = 1;
  const reach = (face, fac) => { f.gear = face; pts.length = 0; window.__h(f, f.joints(), '#fff', 1, ...(fac === undefined ? [] : [fac])); return Math.max(...pts.map((p) => Math.abs(p.x - f.joints().head.x))); };
  const full = reach(1), edge = reach(0);
  assert.ok(edge < full * 0.6, 'the brim reaches ' + edge.toFixed(1) + ' at edge on, ' + full.toFixed(1) + ' from the side');
});

test('#815: the drawn body is in motion.js, which fighter.js builds on', () => {
  assert.ok(modules.some((m) => m.name === 'motion.js'));
  assert.match(readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8'), /^\| `wallpaper\/motion\.js` \|/m);
});
