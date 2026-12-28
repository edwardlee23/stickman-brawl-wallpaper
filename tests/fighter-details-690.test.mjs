// Pins details of fighter.js that could each be dropped with every other test green (issue #690):
// the energy beam breaks the props along it (#625), a fighter that meets a strike with one of its
// own turns on the attacker, the sumo stomp and a body bouncing off the top of the screen shake
// the screen, and the barrage's rapid punches are drawn with ghost fists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
const IN = 'window.__in = { get shake() { return shake; }, set shake(v) { shake = v; } };';
const special = (game, id) => [...game.SUPER, ...game.MAGIC, ...game.NINJA].find(m => m.id === id);
// Holds a fighter in a long flinch at a place, so it neither moves nor attacks
function hold(f, o) {
  Object.assign(f, { alt: 0, va: 0, vx: 0, vz: 0, state: 'hit', st: 0, dur: 999, hp: 1000, cool: 99, hover: false, ...o });
  f.W = f.joints();
}

test('an energy beam fired through a crate breaks it (#625)', () => {
  const { game, window } = loadMain({ search: '?count=2&mode=ffa', seed: 690, look: false, properties: { props: { value: true } }, expose: 'window.__in = { beamLine };' });
  const [a, e] = game.fighters;
  // One crate on the floor; the rest are taken away
  const p = game.props.find(q => q.y === game.groundY(q.z));
  assert.ok(p, 'no prop on the floor');
  for (const q of [...game.props]) if (q !== p) game.breakProp(q, 1);
  Object.assign(p, { kind: 'crate' });
  // From the air, down at a target on the floor, as the beam that cracks the floor
  hold(a, { x: 300, z: p.z, alt: 200, facing: 1 });
  hold(e, { x: 520, z: p.z, facing: -1 });
  a.target = e; e.target = a;
  // The target takes no hit, so nothing but the beam can reach the crate
  e.takeHit = () => false;
  a.state = 'idle';
  a.startMove(special(game, 'beam'));
  // The crate stands where the beam's line passes halfway up it
  const { O, E } = window.__in.beamLine(a, a.beamAim(e)), y = p.y - p.h / 2;
  assert.ok(E.y > y, 'the beam ends above the crate');
  p.x = O.x + (E.x - O.x) * (y - O.y) / (E.y - O.y);
  let fired = false;
  for (let t = 0; t < 1.2 && game.props.includes(p); t += DT) {
    if (e.state === 'idle' || e.state === 'air') hold(e, { x: e.x, z: e.z });
    game.update(DT);
    if (a.md && a.md.ph === 'fire') fired = true;
  }
  assert.ok(fired, 'the beam never fired');
  assert.ok(!game.props.includes(p), 'the crate the beam went through still stands');
});

test('a fighter that meets a strike with one of its own turns on the attacker', () => {
  const rnd = lcg(3), state = { fixed: null };
  const { game } = loadMain({ search: '?count=3&mode=ffa', look: false, random: () => (state.fixed ?? rnd()) });
  for (const k in game.cfg.styles) game.cfg.styles[k] = ['boxing', 'muaythai', 'taekwondo'].includes(k);
  const [a, b, c] = game.fighters;
  for (const f of [a, b, c]) Object.assign(f, { state: 'idle', alt: 0, vx: 0, vz: 0, z: 50, cool: 99, retarget: 99, hp: 100, dash: 0, evade: 0 });
  // b is after c, far off behind it, when a strikes at it
  Object.assign(c, { x: 1100, facing: -1, target: b });
  Object.assign(a, { x: 400, facing: 1, target: b });
  Object.assign(b, { x: 448, facing: 1, target: c });
  game.update(1 / 120);
  b.target = c;
  state.fixed = 0.7;   // In the meeting band, from 0.63 to 0.63 + MEET_CHANCE
  a.startMove(game.MOVES.find(m => m.id === 'roundhouse')); a.warnStrike();
  assert.equal(b.state, 'attack', 'b did not meet the strike');
  assert.equal(b.facing, -1, 'b does not face the attacker');
  assert.equal(b.target, a, 'b meets the strike but stays after another fighter');
});

test('the sumo stomp shakes the screen by at least 5 as its foot comes down', () => {
  const { game, window } = loadMain({ search: '?count=2&mode=ffa', seed: 690, look: false, expose: IN });
  const inn = window.__in;
  const [a, e] = game.fighters;
  hold(e, { x: 1100, z: 60 });
  hold(a, { x: 300, z: 60, facing: 1 });
  Object.assign(a, { state: 'idle', target: e });
  a.startMove(game.MOVES.find(m => m.id === 'shiko'), true);
  inn.shake = 0;
  let stomped = false;
  for (let t = 0; t < 2 && a.state === 'attack' && !stomped; t += DT) {
    a.update(DT); a.W = a.joints();
    stomped = !!(a.md && a.md.stomped);
  }
  assert.ok(stomped, 'the foot never came down');
  assert.ok(inn.shake >= 5, 'shake ' + inn.shake + ' when the foot came down');
});

test('a body knocked into the top of the screen bounces down off it and shakes the screen', () => {
  const { game, window } = loadMain({ search: '?count=2&mode=ffa', seed: 690, look: false, expose: IN });
  const inn = window.__in;
  const [a, e] = game.fighters;
  hold(e, { x: 1100, z: 60 });
  hold(a, { x: 500, z: 60 });
  a.launch(0, 2500);
  inn.shake = 0;
  let top = null;
  for (let t = 0; t < 1 && a.state === 'launched' && top === null; t += DT) {
    const va = a.va;
    a.update(DT); a.W = a.joints();
    if (va > 0 && a.va < 0) top = a.alt;
  }
  assert.ok(top !== null, 'the body never met the top of the screen');
  assert.ok(inn.shake >= 5, 'shake ' + inn.shake + ' when the body met the top');
});

test('the barrage throws its rapid punches with ghost fists, and stops them for the finisher', () => {
  const { game } = loadMain({ search: '?count=2&mode=ffa', random: 0.99, look: false });
  const [a, e] = game.fighters;
  hold(e, { x: 330, z: 50, facing: -1, hp: 1e6 });
  hold(a, { x: 300, z: 50, facing: 1 });
  Object.assign(a, { state: 'idle', target: e });
  a.startMove(special(game, 'barrage'));
  const ghost = [];
  for (let t = 0; t < 2 && a.state === 'attack'; t += DT) { a.update(DT); a.W = a.joints(); ghost.push([a.st, a.ghost]); }
  // Each sample is taken after the step, whose st is already the next one's; the first step
  // only starts the move
  const punching = ghost.filter(([st]) => st > 0 && st < 0.9), after = ghost.filter(([st]) => st >= 1);
  assert.ok(punching.length > 10 && punching.every(([, g]) => g), 'no ghost fists during the rapid punches');
  assert.ok(after.length && after.every(([, g]) => !g), 'ghost fists drawn after the rapid punches');
});
