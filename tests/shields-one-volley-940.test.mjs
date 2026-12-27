// Two shields broken by the shots of one energy blast each took the other for the fighter still firing it,
// so both stood in the recovery until somebody hit one of them (issue #940). Runs the modules in a
// sandbox, Math.random stubbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const shielding = (f) => f.state === 'attack' && f.move.type === 'shield';
// A caster on the left that does nothing, and two fighters on the right with their shields up against it
function load() {
  const { game } = loadMain({ search: '?count=3&mode=ffa', random: 0.5 });
  const [a, b, c] = game.fighters;
  for (const [f, x] of [[a, 300], [b, 600], [c, 640]]) Object.assign(f, { x, z: 50, alt: 0, vx: 0, vz: 0, facing: f === a ? 1 : -1, hp: 1000, cool: 99, retarget: 99, target: f === a ? b : a });
  a.setState('hit'); a.dur = 99;
  for (const f of [b, c]) { f.startMove(game.MOVE_BY.shield, true); f.md.from = a; }
  for (let i = 0; i < 6; i++) game.update(DT);
  const breakBoth = (fan) => {
    for (const f of [b, c]) {
      f.takeHit({ facing: 1, owner: a }, game.MOVE_BY.blast, 'body', f.bodyPoint(), { dmg: 3, fan });
      assert.ok(shielding(f) && f.md.ph === 'rec' && f.md.fan === fan, 'the shield did not break');
    }
  };
  return { game, a, b, c, breakBoth };
}

test('two shields broken by one volley that is over are lowered after the recovery (#940)', () => {
  const { game, b, c, breakBoth } = load();
  breakBoth({});
  let n = 0;
  for (; n < 120 && (shielding(b) || shielding(c)); n++) game.update(DT);
  assert.ok(n >= 12 && n <= 14, 'both lowered after ' + n + ' steps, 0.2 s is 12');
});

test('two shields broken by one volley wait for the rest of it, then are lowered (#940)', () => {
  const { game, a, b, c, breakBoth } = load();
  // Close enough that a shot lands before the next is fired: only the caster itself says more are coming
  a.x = 540; a.setState('idle'); a.startMove(game.MOVE_BY.blast, true);
  for (let i = 0; i < 60 && !a.md.fan; i++) game.update(DT);
  const { fan } = a.md;
  assert.ok(fan, 'the blast never fired');
  breakBoth(fan);
  let waited = 0, late = 0;
  for (let i = 0; i < 300 && (shielding(b) || shielding(c)); i++) {
    const firing = a.state === 'attack' && a.md.fan === fan;
    if (firing) { assert.ok(shielding(b) && shielding(c), 'a shield lowered while the blast is fired, after ' + i + ' steps'); waited++; }
    else {
      if (a.state !== 'hit') { a.setState('hit'); a.dur = 99; }
      if (!game.shots.some(s => s.fan === fan)) late++;
    }
    game.update(DT);
  }
  assert.ok(waited > 14, 'the blast was fired for only ' + waited + ' steps after the shields broke');
  assert.ok(late <= 2, 'the shields stayed ' + late + ' steps after the volley was over');
});
