// Pins #689: with a staff held, a strike met by a strike of its own, and a parry's counter, are
// thrown with the staff swing's own reach and wind-up. #582 gave the teleport and substitution
// follow-ups a swing that reaches; the meet and the parry chose from the bare moves' numbers and
// then turned the choice into a staff swing, out of reach or slower than the rule allows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext, lcg } from './load-main.mjs';

// Math.random: the next call returns once when set, the rest come from a seeded generator
let once = null;
function load(seed) {
  const base = lcg(seed);
  const random = () => { if (once !== null) { const r = once; once = null; return r; } return base(); };
  const { game } = loadMain({ search: '?count=2&mode=ffa', ctx: stubContext(), random, look: false });
  for (const k in game.cfg.styles) game.cfg.styles[k] = true;
  return game;
}

// a, at 400, throws strike m at b, d to its right, idle and holding a staff (staff) or not; the
// reaction roll is forced to 0.7, a meet. Returns b's move when it meets the strike, else null.
function meet(seed, m, d, staff) {
  const game = load(seed);
  const [a, b] = game.fighters;
  for (const f of [a, b]) Object.assign(f, { state: 'idle', alt: 0, vx: 0, vz: 0, z: 50, cool: 99, retarget: 99, hp: 100, dash: 0, evade: 0, held: null });
  Object.assign(a, { x: 400, facing: 1, target: b });
  Object.assign(b, { x: 400 + d, facing: -1, target: a });
  if (staff) b.held = { kind: 'staff', n: 3 };
  for (const f of [a, b]) f.W = f.joints();
  once = 0.7;
  a.startMove(m); a.warnStrike();
  once = null;
  return b.state === 'attack' ? b.move : null;
}

for (const staff of [false, true]) {
  test(`#689 a strike met by a strike${staff ? ' with a staff held' : ''} is met by one that reaches across the gap, as quick and with the same limb`, () => {
    const pickRand = lcg(689);
    const strikes = load(1).MOVES.filter(m => !m.type && !m.grab && m.style);
    let met = 0;
    const bad = [];
    for (let seed = 1; seed <= 150; seed++) {
      const m = strikes[Math.floor(pickRand() * strikes.length)];
      const d = m.range[0] + pickRand() * (m.range[1] + 15 - m.range[0]);
      const n = meet(seed, m, d, staff);
      if (!n) continue;
      met++;
      if (staff && !n.staff) bad.push(`seed ${seed}: ${m.id} at ${d.toFixed(1)} met by a bare ${n.id} with a staff held`);
      if (n.hit[0] !== m.hit[0]) bad.push(`seed ${seed}: ${m.id} (${m.hit}) met by ${n.id} (${n.hit}), another limb`);
      if (n.wind > m.wind + 0.02 + 1e-9) bad.push(`seed ${seed}: ${m.id} (wind ${m.wind}) met by ${n.id} (wind ${n.wind})`);
      if (d < n.range[0] || d > n.range[1] + 20) bad.push(`seed ${seed}: ${m.id} at ${d.toFixed(1)} met by ${n.id} with range [${n.range[0].toFixed(1)}, ${n.range[1].toFixed(1)}]`);
    }
    assert.ok(met >= 20, met + ' strikes met');
    assert.deepEqual(bad, []);
  });
}

// a, at 400, throws a cross that b, d to its right and holding a staff, parries with a counter
// from the bare move id and the staff swings it can become. Returns null when parry throws no
// counter from d, else the counter's id and whether it hurt a
function counter(id, d, seed) {
  const game = load(seed);
  const [a, b] = game.fighters;
  for (const f of [a, b]) Object.assign(f, { state: 'idle', alt: 0, vx: 0, vz: 0, z: 50, cool: 99, retarget: 99, hp: 100, dash: 0, evade: 0, held: null });
  Object.assign(a, { x: 400, facing: 1, target: b });
  Object.assign(b, { x: 400 + d, facing: -1, target: a, held: { kind: 'staff', n: 3 } });
  game.update(1 / 120);
  a.startMove(game.MOVES.find(m => m.id === 'cross'), true); a.W = a.joints();
  const all = game.MOVES.slice();
  game.MOVES.length = 0; game.MOVES.push(all.find(m => m.id === id));
  b.parry(a, a.W.hB);
  game.MOVES.length = 0; game.MOVES.push(...all);
  if (b.state !== 'attack') return null;
  assert.ok(b.move.staff, id + ' countered bare with a staff held');
  const n = b.move.id;
  for (let i = 0; i < 240 && b.state === 'attack'; i++) game.update(1 / 120);
  return { n, hit: a.hp < 100 };
}

// Each punch becomes its own staff strike, and a kick, knee, elbow or sumo strike one of the
// four: the punches cover every staff swing a pixel apart, the rest which swing each becomes
test('#689 with a staff held, every counter a parry throws lands (#583 repeated)', () => {
  const missed = [];
  let thrown = 0;
  const punches = ['jab', 'cross', 'hook', 'uppercut'];
  const rest = load(1).MOVES.filter(m => !m.type && !m.grab && m.style && !punches.includes(m.id)).map(m => m.id);
  const runs = [...punches.map(id => [id, 1, [1]]), ...rest.map(id => [id, 3, [1, 2, 3]])];
  for (const [id, step, seeds] of runs) for (let d = 2; d <= 90; d += step) for (const seed of seeds) {
    const r = counter(id, d, seed);
    if (!r) continue;
    thrown++;
    if (!r.hit) missed.push(`seed ${seed}: ${id} as a staff ${r.n} from ${d}`);
  }
  assert.ok(thrown >= 20, thrown + ' counters thrown');
  assert.deepEqual(missed, []);
});
