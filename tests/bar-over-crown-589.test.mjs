// The health bar sits above the King's crown and the topknot's bun in every frame, not only
// when the body is drawn stiff (issue #589): breathing, taunts and the head's lag lift the drawn
// head (f.V) a few pixels above the game head (f.W), and the crown and the bun are drawn on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// A 2D context that logs each call with the fill style and line width it was made under
function recorder(calls) {
  const state = {};
  const self = new Proxy(state, {
    get: (s, k) => (k in s ? s[k] : k === 'measureText' ? t => ({ width: String(t).length * 5 }) :
      (...a) => { calls.push([k, s.fillStyle, s.lineWidth, ...a]); return { addColorStop() {} }; }),
    set: (s, k, v) => { s[k] = v; return true; },
  });
  return self;
}

// Runs the real frame loop of a seeded King fight with six fighters, head gear and health bars
// on, and calls check(game, calls) after each frame with the calls that frame drew
function fight(seed, frames, check) {
  const calls = [];
  const canvas = { getContext: () => recorder(calls), style: {}, width: 0, height: 0 };
  const document = { createElement: () => ({ getContext: () => recorder([]), width: 0, height: 0, style: {} }) };
  let next = null, t = 0;
  const { game } = loadMain({
    search: '?count=6', seed, canvas, document,
    globals: { performance: { now: () => t }, requestAnimationFrame: cb => { next = cb; } },
    properties: { roundrules: { value: 'king' }, headgear: { value: true }, showhealth: { value: true } },
  });
  for (let i = 0; i < frames; i++) {
    calls.length = 0;
    next(t += 1000 / 60);
    check(game, calls);
  }
}

const SHOWN = ['idle', 'attack', 'block', 'hit'];
// The bar drawn for f: the background rect, 26 wide and 2.5 high, centred over one of its heads
const barOf = (calls, f) => calls.find(c => c[0] === 'fillRect' && c[5] === 26 && c[6] === 2.5 &&
  [f.V, f.W].some(J => J && Math.abs(c[3] - Math.min(Math.max(J.head.x - 13, 0), 1e9)) < 0.01));

for (const seed of [1, 2, 3]) {
  test('the health bar covers no part of the crown or the bun in a seeded King fight, seed ' + seed + ' (#589)', () => {
    let kings = 0, buns = 0, worst = null;
    fight(seed, 6000, (game, calls) => {
      for (const f of game.fighters) {
        if (!f.alive || f.invis || f.alpha !== 1 || !SHOWN.includes(f.state) || !f.V) continue;
        const bar = barOf(calls, f);
        if (!bar) continue;
        // Another fighter's bar at the same x (a grab's victim, a fighter passing through) can be
        // taken for this one's: skip the frame rather than guess
        if (game.fighters.some(g => g !== f && g.alive && !g.invis && barOf(calls, g) === bar)) continue;
        const bottom = bar[4] + 2.5;
        const tops = [];
        if (f.king) {
          // The crown: the lines drawn under its gold fill, 1 wide, so half a unit past each point
          const pts = calls.filter(c => c[0] === 'lineTo' && c[1] === '#ffd43b' && Math.hypot(c[3] - f.V.head.x, c[4] - f.V.head.y) < 20);
          if (pts.length === 7) { kings++; tops.push(Math.min(...pts.map(c => c[4])) - 0.5); }
        }
        if (game.gearOf(f) === 'topknot') {
          // The bun: a circle of radius under 4 just above the drawn head, its line 2 wide, its centre
          // 0.35 of a head radius back and 1.65 up from the head's centre, the head radius being its own
          // over 0.35. Not a shadow clone's bun, drawn on a copy of the body moved aside and up, which
          // can come within 20 of the head too (#668)
          const bun = calls.find(c => c[0] === 'arc' && c[2] === 2 && c[5] < 4 && c[4] < f.V.head.y - 8 &&
            Math.abs(Math.hypot(c[3] - f.V.head.x, c[4] - f.V.head.y) - c[5] / 0.35 * Math.hypot(0.35, 1.65)) < 0.01);
          if (bun) { buns++; tops.push(bun[4] - bun[5] - 1); }
        }
        for (const top of tops) {
          const over = bottom - top;
          if (over > 1e-6 && (!worst || over > worst.over)) worst = { over, state: f.state, id: f.id };
        }
      }
    });
    assert.ok(kings > 500 && buns > 500, 'too few frames with a crown (' + kings + ') or a bun (' + buns + ') to show anything');
    assert.equal(worst, null, 'the bar covers ' + (worst && worst.over.toFixed(2)) + ' px of a crown or a bun');
  });
}
