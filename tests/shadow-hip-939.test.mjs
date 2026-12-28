// A fighter's shadow is drawn under its body as it is drawn (issue #939): it took the feet of the
// lying pose in the step a launched or thrown body landed, about 45 to the side of a body that was
// eased there, and stayed beside it. Runs the modules in a sandbox and draws seeded fights.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const SECONDS = 25;

// What each frame of a fight draws: every fighter in sight with its drawn joints and its shadow's x.
// The joints are copied: in the step it is knocked out a body is drawn from its ragdoll's own points,
// which move on in place
function* frames(seed, hz) {
  let ellipses = [], next, now = 1000;
  const { window } = loadMain({
    random: null, search: '?seed=' + seed,
    properties: { fightercount: { value: 6 }, items: { value: true }, platforms: { value: seed % 2 === 0 } },
    globals: { requestAnimationFrame: f => { next = f; }, performance: { now: () => now } },
    ctx: new Proxy({}, { get: (o, k) => o[k] ?? (k === 'ellipse' ? (...e) => ellipses.push(e) : k === 'measureText' ? () => ({ width: 10 }) : /Gradient/.test(k) ? () => ({ addColorStop() {} }) : () => {}) }),
    // In the order the shadows are drawn in, and as the fight stands between two steps
    expose: `const drawAll = drawScene;
      drawScene = () => {
        window.__drawn = fighters.slice().sort((a, b) => (a.alive - b.alive) || (a.z - b.z)).filter(f => !f.invis).map(f => ({ f, state: f.state, st: f.st, J: Object.fromEntries(Object.entries(f.V || f.W).map(([k, p]) => [k, { x: p.x, y: p.y }])) }));
        drawAll();
      };`,
  });
  for (let i = 0; i < SECONDS * hz; i++) {
    now += 1000 / hz; ellipses = [];
    next(now);
    // A shadow is 14 by 2.5 at its widest
    const shadows = ellipses.filter(e => Math.abs(e[3] / e[2] - 2.5 / 14) < 1e-9);
    assert.equal(shadows.length, window.__drawn.length, 'seed ' + seed + ', frame ' + i + ': a shadow for each fighter');
    yield window.__drawn.map((d, j) => ({ ...d, x: shadows[j][0], at: 'seed ' + seed + ', ' + hz + ' Hz, frame ' + i + ', fighter ' + d.f.id + ' in ' + d.state }));
  }
}

// At 144 Hz most frames are drawn on the way between two steps
for (const [seed, hz] of [[11, 60], [2, 60], [3, 144]]) test('a shadow moves no farther than its body and lies under the middle of a lying one, seed ' + seed + ' at ' + hz + ' Hz (#939)', () => {
  let landings = 0, lying = 0, was = new Map();
  for (const drawn of frames(seed, hz)) {
    for (const { f, state, st, J, x, at } of drawn) {
      const w = was.get(f);
      if (w) {
        const moved = Math.abs(x - w.x), body = Math.max(...Object.keys(J).map(k => Math.abs(J[k].x - w.J[k].x)));
        assert.ok(moved <= body + 0.01, at + ': the shadow moved ' + moved.toFixed(1) + ', the body ' + body.toFixed(1));
        if (state === 'down' && (w.state === 'launched' || w.state === 'thrown')) landings++;
      }
      // Once it is at rest, past the ease out of its landing
      if (state === 'down' && st > 0.4) {
        const xs = Object.values(J).map(o => o.x), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
        assert.ok(Math.abs(x - mid) < 5, at + ': the shadow is ' + Math.abs(x - mid).toFixed(1) + ' from the middle of the body');
        lying++;
      }
    }
    was = new Map(drawn.map(d => [d.f, d]));
  }
  assert.ok(landings >= 5 && lying > 100, 'only ' + landings + ' landings and ' + lying + ' frames lying');
});
