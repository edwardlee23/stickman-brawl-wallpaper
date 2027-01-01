// The entrances (#1147) under the soak test's stressor, a new round every 50 steps: no drawn body jumps, drops
// through a ledge, goes over the top of the screen or stays out past a side wall. And cut short by each move in turn
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matrix, soak, describe } from './soak.mjs';

// Rounds that start one after another, so that the stressor's hits, grabs, ice and launches and the pointer's
// holds fall into the entrances. Nobody may jump, come down through a ledge or go over the top of the screen
for (const pick of [
  { count: 8, signature: true }, { count: 16, platforms: false, items: false }, { count: 8, drag: true }, { scale: 200, size: 'portrait', platforms: true },
  { scale: 50, size: 'landscape', platforms: true }, { count: 8, platforms: true, items: true, moving: true, styles: 'all', scale: 100, signature: false, drag: false, props: false },
]) {
  const c = matrix().find((o) => Object.entries(pick).every(([k, val]) => o[k] === val) && !o.change && o.rules === 'normal' && o.mode === 'ffa');
  test('round after round, no drawn body jumps or goes where none may: ' + c.name, () => {
    const out = [], past = new WeakMap(), cuts = new Set();
    const trace = ({ game, S, fighters }, i) => {
      for (const f of fighters) {
        const e = f.entrance;
        if (!e || !f.V || f.rag) continue;
        if (e.cut) cuts.add(f.state);
        const top = f.V.head.y - game.L.head;
        if (!e.cut && top < 0) out.push('#' + f.id + ' ' + e.kind + ' over the top by ' + -top);
        const feet = Math.max(f.V.fF.y, f.V.fB.y);
        if (e.kind === 'drop' || e.kind === 'stomp') for (const p of game.platforms) {
          if (!e.cut && f.alt === 0 && f.V.hip.x > p.x0 && f.V.hip.x < p.x1 && feet < p.y && feet < game.groundY(f.z) - 60) out.push('#' + f.id + ' drops from over a ledge');
        }
        const n = f.V.hip.x < 0 || f.V.hip.x > game.worldW ? (past.get(f) || 0) + 1 : 0;
        past.set(f, n);
        if (n > 28) out.push('#' + f.id + ' ' + e.kind + ' past the wall for ' + n + ' steps');
      }
      if (i % 50 === 0) game.newRound();
    };
    for (const seed of [1, 2, 3]) out.push(...soak(c, { seed, seconds: 40, stressRate: 8, only: ['drawn-snap', 'finite'], trace }).map((f) => describe(c, seed, f)));
    assert.deepEqual(out.slice(0, 8), []);
    assert.ok(cuts.size > 2, 'the entrances were cut short only by ' + [...cuts]);
  });
}

// One cut short by a strike (#1156): the glide to where the game has the body and the strike's own quick part never add
// up to a jump of the drawn body
const AFTER = 32;   // Steps a round goes on after the strikes start: a glide takes 16, or a few more where it waits
// Nobody chooses anything, so every strike starts when the test says
const STAND = (src) => {
  const from = "case 'idle': this.updIdle(dt); break;";
  assert.ok(src.includes(from));
  return src.replace(from, () => "case 'idle': break;");
};
// Ten fighters, one of each main style, and so each kind of entrance
const c = { ...matrix().find((o) => o.signature && !o.change), count: 10, platforms: false, items: false, name: 'ten main styles' };

// At every third step of the longest entrance, which takes 45, each fighter makes each move, all ten at once
test('no strike that cuts an entrance short makes the drawn body jump (#1156)', () => {
  const ATS = Array.from({ length: 15 }, (_, i) => 1 + 3 * i), MOVES = 55, pairs = new Set();
  let round = 0, step = 0, longest = 0;
  const at = () => ATS[Math.floor(round / MOVES)];
  const trace = ({ game }) => {
    const all = [...game.MOVES, ...game.SUPER, ...game.MAGIC, ...game.NINJA].filter((m) => !m.air);
    assert.equal(all.length, MOVES);
    if (step === at()) game.fighters.forEach((f, k) => {
      if (f.state !== 'idle') return;   // Hit, by one that struck before it
      const m = all[(k * 7 + round) % MOVES];
      if (f.entrance) pairs.add(f.entrance.kind + ' ' + m.id);
      f.target = game.fighters[(k + 1) % 10];
      f.startMove(m, true);
    });
    if (step > at()) for (const f of game.fighters) if (f.entrance?.cut) longest = Math.max(longest, step - at());
    if (step++ < at() + AFTER) return;
    game.newRound();
    step = 0; round++;
  };
  const steps = ATS.reduce((n, a) => n + (a + AFTER + 1) * MOVES, 0);
  const fails = soak(c, { seed: 1, seconds: (steps - 1) / 60, stressRate: 0, only: ['drawn-snap', 'finite'], trace, patch: STAND });
  assert.deepEqual(fails.map((f) => describe(c, 1, f)), []);
  assert.equal(pairs.size, 7 * MOVES, 'each of the seven kinds by each move');
  assert.ok(longest >= 14 && longest <= 24, 'the longest glide took ' + longest + ' steps');
});

// By every throw, strike, launch and freeze of another (#1156): the game's body is laid, held or tumbles another way at
// once, which its ease carries the drawn one through
test('no throw, hit, launch or ice that cuts an entrance short makes the drawn body jump (#1156)', () => {
  const kinds = new Set(), states = new Set(), at = (round) => 1 + (round * 7) % 44;
  let round = -1, step = Infinity;
  const trace = ({ game }) => {
    const all = [...game.MOVES, ...game.SUPER, ...game.MAGIC, ...game.NINJA], hit = (m, o) => (a, e) => e.takeHit({ facing: Math.sign(e.x - a.x), owner: a }, m, 'body', e.bodyPoint(), o);
    const causes = [
      ...all.filter((m) => m.grab).map((m) => (a, e) => { a.startMove(m, true); a.hitDone = true; a.applyGrab(e); }),
      ...all.filter((m) => !m.grab && m.dmg > 0).map((m) => hit(m)),
      ...[{ big: true }, { freeze: 0.7 }, { launch: { vx: 500, va: 400 } }, { launch: { vx: -900, va: 100 } }, { launch: { vx: 60, va: -200 } }, { launch: { vx: -60, va: -200 } }].map((o) => hit(game.MOVES[0], o)),
      (a, e) => { e.clearMove(); e.launch(-400, 500); }, (a, e) => e.knockDown(1, 0.3), (a, e) => e.knockDown(-1, 0.3),
    ];
    if (step > at(round) + AFTER) {   // The next round, in pairs
      game.newRound();
      game.fighters.forEach((f, k) => { f.x = 130 + Math.floor(k / 2) * 250 + (k % 2) * 30; f.z = 60; });
      step = 0; round++;
      return;
    }
    if (++step === at(round)) for (let k = 0; k < 10; k += 2) {
      const one = (round + (round / causes.length | 0)) % 2, a = game.fighters[k + one], e = game.fighters[k + 1 - one];
      if (a.state !== 'idle' || e.state !== 'idle') continue;
      a.facing = Math.sign(e.x - a.x);
      if (e.entrance) kinds.add(e.entrance.kind);
      causes[(round + k * 7) % causes.length](a, e);
      states.add(e.state);
    }
  };
  const fails = soak(c, { seed: 1, seconds: 450, stressRate: 0, only: ['drawn-snap', 'finite'], trace, patch: STAND });
  assert.deepEqual(fails.map((f) => describe(c, 1, f)), []);
  assert.equal(kinds.size, 7);
  for (const s of ['hit', 'launched', 'thrown', 'fall', 'frozen']) assert.ok(states.has(s), 'nobody was ' + s + ': ' + [...states]);
});
