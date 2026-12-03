// Pins #583: the counter a parry throws lands on the staggered attacker even from the farthest
// distance parry allows it from. The attacker slides back as it reels, so a counter picked to
// reach only where it stood at the parry fell short.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext } from './load-main.mjs';

// a, at 400, throws a cross that b, d to its right, parries with id as the only move it knows.
// Returns null when parry throws no counter from d, else whether the counter hurt a
function counter(id, d) {
  const { game } = loadMain({ search: '?count=2&mode=ffa', ctx: stubContext(), random: () => 0.5, look: false });
  for (const k in game.cfg.styles) game.cfg.styles[k] = true;
  const [a, b] = game.fighters;
  for (const f of [a, b]) Object.assign(f, { state: 'idle', alt: 0, vx: 0, vz: 0, z: 50, cool: 99, retarget: 99, hp: 100, dash: 0, evade: 0 });
  Object.assign(a, { x: 400, facing: 1, target: b });
  Object.assign(b, { x: 400 + d, facing: -1, target: a });
  game.update(1 / 120);
  a.startMove(game.MOVES.find(m => m.id === 'cross'), true); a.W = a.joints();
  // parry picks from MOVES: for the parry, the list holds only the counter under test
  const all = game.MOVES.slice();
  game.MOVES.length = 0; game.MOVES.push(all.find(m => m.id === id));
  b.parry(a, a.W.hB);
  game.MOVES.length = 0; game.MOVES.push(...all);
  if (b.state !== 'attack') return null;
  assert.equal(b.move.id, id);
  for (let i = 0; i < 240 && b.state === 'attack'; i++) game.update(1 / 120);
  return a.hp < 100;
}

test('#583 every martial-arts counter lands when thrown from the farthest distance parry allows', () => {
  const { game } = loadMain({ random: () => 0.5, look: false });
  const ids = game.MOVES.filter(m => !m.type && !m.grab && m.style).map(m => m.id);
  assert.ok(ids.length >= 10, ids.length + ' martial-arts strikes');
  for (const id of ids) {
    const m = game.MOVES.find(n => n.id === id);
    // The farthest distance, to a quarter pixel, from which parry throws this counter
    let d = m.range[1];
    while (d > m.range[0] && counter(id, d) === null) d -= 0.25;
    assert.ok(d > m.range[0], id + ' is never thrown as a counter');
    assert.equal(counter(id, d), true, id + ' thrown from ' + d.toFixed(2) + ' missed');
  }
});
