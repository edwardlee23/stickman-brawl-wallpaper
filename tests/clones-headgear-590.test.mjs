// With Head gear on, shadow clones wear their caster's gear, faded as the clone is (issue #590):
// each clone draws it once, on its own head, mirrored with a clone that faces the other way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// Loads with a context that logs each call with the alpha and line width it was made under
function load() {
  const calls = [], state = {};
  const ctx = new Proxy(state, {
    get: (s, k) => (k in s ? s[k] : (...a) => { calls.push([k, s.globalAlpha, s.lineWidth, ...a]); return { addColorStop() {} }; }),
    set: (s, k, v) => { s[k] = v; return true; },
  });
  const l = loadMain({ ctx, search: '?count=4&mode=ffa', seed: 590, properties: { headgear: { value: true } } });
  return { ...l, calls };
}

test('shadow clones draw their caster\'s head gear, once each and faded with them (#590)', () => {
  const l = load(), { game } = l;
  const [e, , , a] = game.fighters;
  assert.equal(game.gearOf(a), 'topknot');
  Object.assign(a, { x: 300, z: 50, alt: 0, facing: 1, state: 'idle', cool: 99, target: e });
  Object.assign(e, { x: 700, z: 50, alt: 0, facing: -1, state: 'hit', st: 0, dur: 99, hp: 1000, cool: 99, target: a });
  game.fighters.forEach((f, i) => { if (f !== a && f !== e) Object.assign(f, { x: 1000 + i * 100, z: 50, alt: 0, state: 'hit', st: 0, dur: 99, cool: 99 }); });
  for (const f of game.fighters) f.W = f.joints();
  a.startMove(game.NINJA.find(m => m.id === 'clones'));
  for (let i = 0; i < 90 && !(a.md && a.md.clones && a.md.clones.every(c => c.a > 0.5)); i++) {
    for (const f of game.fighters) f.W = f.joints();
    a.update(1 / 60);
  }
  const clones = a.md && a.md.clones;
  assert.ok(clones && clones.length === 2, 'no two clones to look at');
  clones[1].fac = -1;   // Turned the other way, as a clone is once it flanks the target
  for (const f of game.fighters) f.W = f.joints();
  l.calls.length = 0;
  game.render();
  // The buns: circles under 4 in radius, their line 2 wide, just above a head of a
  const J = a.V || a.W;
  const buns = l.calls.filter(c => c[0] === 'arc' && c[2] === 2 && c[5] < 4 && c[4] < J.head.y - 8 && c[4] > J.head.y - 40 - Math.max(...clones.map(c => c.alt)));
  assert.equal(buns.length, 3, 'buns drawn for the body and its 2 clones');
  const body = buns.find(b => Math.abs(b[3] - J.head.x) < 8 && Math.abs(b[4] - J.head.y) < 20);
  assert.ok(body, 'no bun on the body');
  for (const c of clones) {
    // Where the clone's bun belongs: the body's, moved and mirrored as the clone's joints are
    const x = c.x + (body[3] - a.x) * c.fac, y = body[4] - c.alt;
    const bun = buns.find(b => b !== body && Math.abs(b[3] - x) < 0.01 && Math.abs(b[4] - y) < 0.01);
    assert.ok(bun, 'no bun on the clone at x ' + c.x.toFixed(1) + ' (fac ' + c.fac + ')');
    assert.ok(Math.abs(bun[1] - 0.5 * c.a) < 1e-9, 'the clone\'s bun is drawn at alpha ' + bun[1] + ', not the clone\'s ' + 0.5 * c.a);
  }
});
