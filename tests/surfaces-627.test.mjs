// One surface model for the floor and the ledges (issue #627). Every rule about standing,
// landing and placing goes through the Surfaces section of main.js, so no code outside it reads
// the list of ledges, a ledge's ends or height, or the wall margin. Then every kind of thing the
// fight places (a fighter, each special's placement, an item, a ragdoll, a debris chip, a crack, a
// puff, a shadow) is placed near each ledge end and each wall, at figure sizes 50%, 100% and 200%,
// on a landscape and a portrait screen, and checked to be on a surface or falling toward one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32, source, stubContext } from './load-main.mjs';

const DT = 1 / 60;

test('no code outside the Surfaces section reads the ledges, their ends or height, or the wall margin (#627)', () => {
  const a = source.indexOf('// ---------- Surfaces ----------');
  const b = source.indexOf('// ---------- ', a + 10);
  assert.ok(a > 0 && b > a, 'main.js has a Surfaces section');
  const section = source.slice(a, b);
  for (const name of ['WALL', 'FLOOR', 'surfaceUnder', 'surfaceOf', 'ledgeOf', 'placeOn', 'fits', 'firstHitDown', 'span', 'topY']) {
    assert.match(section, new RegExp('(const|function) ' + name + '\\b'), name + ' is in the Surfaces section');
  }
  // Comments are left out: they may name a ledge's ends
  const outside = (source.slice(0, a) + source.slice(b)).split('\n').map((l, i) => [i, l.replace(/(^|\s)\/\/.*$/, '')]);
  const rules = [
    ['the list of ledges', /(?<![.\w'])platforms\b(?!\s*:)/],
    ["a ledge's ends", /\.x[01]\b/],
    ["a ledge's height", /\b(ledge|mine|theirs)\.y\b/],
    ['the wall margin 14', /\b14\s*,\s*worldW\b|worldW\s*-\s*14\b|\bx\s*[<>]=?\s*14\b/],
  ];
  for (const [what, re] of rules) {
    const hits = outside.filter(([, l]) => re.test(l)).map(([, l]) => l.trim());
    assert.deepEqual(hits, [], 'code outside the Surfaces section reads ' + what);
  }
});

const EXPOSE = 'window.__s627 = { items, fx, spawnItem, updateItems, debris, makeRag, stepRag, RAG_H, L, DEBRIS_G, WALL, SMOKE_OUT,' +
  ' get worldW() { return worldW; } };';

// A recording 2D context: the ellipses drawn, for the shadows
function recorder() {
  const ellipses = [];
  const base = stubContext();
  const ctx = new Proxy({}, { get: (t, k) => (k === 'ellipse' ? (...a) => ellipses.push(a) : base[k]), set: () => true });
  return { ctx, ellipses };
}

function load([width, height], scale, seed) {
  const rec = recorder();
  const { game, window } = loadMain({
    width, height, ctx: rec.ctx, random: mulberry32(seed), expose: EXPOSE, look: false,
    properties: { platforms: { value: true }, items: { value: true }, figurescale: { value: scale } },
  });
  return { game, S: window.__s627, rec };
}

// The surface truth, from the ledges as the debug hook lists them
function world(game, S) {
  const P = game.platforms, W = S.worldW;
  const ledgeAt = x => P.find(p => x >= p.x0 && x <= p.x1) || null;
  // Whether a point at x, depth z, with its bottom at the screen height y, rests on a top
  const onSurface = (x, z, y, tol) => x >= 0 && x <= W &&
    (Math.abs(y - game.groundY(z)) <= tol || P.some(p => x >= p.x0 && x <= p.x1 && Math.abs(y - p.y) <= tol));
  // The top a point at x with its bottom at y comes down on: the highest at or below it
  const below = (x, z, y) => {
    const q = P.filter(p => x >= p.x0 && x <= p.x1 && p.y >= y - 0.5).sort((a, b) => a.y - b.y)[0];
    return q ? q.y : game.groundY(z);
  };
  const feet = f => game.groundY(f.z) - f.alt;
  // Standing: its feet on a top under its x, inside the walls
  const stands = f => f.x >= S.WALL - 1e-9 && f.x <= W - S.WALL + 1e-9 && onSurface(f.x, f.z, feet(f), 0.5) && !f.aloft();
  const on = f => (f.alt > 0 ? P.find(p => f.x >= p.x0 && f.x <= p.x1 && Math.abs(p.y - feet(f)) <= 0.5) || null : null);
  // Spots near each ledge end and each wall
  const spots = [];
  for (const p of P) for (const e of [p.x0, p.x1]) for (const d of [-12, -3, 3, 12]) spots.push(e + d);
  for (const d of [0, 6]) spots.push(S.WALL + d, W - S.WALL - d);
  return { P, W, ledgeAt, onSurface, below, feet, stands, on, spots };
}

const CONFIGS = [];
for (const scale of [50, 100, 200]) for (const [shape, size] of [['landscape', [1280, 720]], ['portrait', [720, 1280]]]) CONFIGS.push({ scale, shape, size });

for (const { scale, shape, size } of CONFIGS) {
  test('everything placed near a ledge end or a wall is on a surface or falling toward one, at ' + scale + '% ' + shape + ' (#627)', () => {
    const z = 50;
    const probe = load(size, scale, 627);
    const { spots } = world(probe.game, probe.S);
    assert.ok(probe.game.platforms.length >= 2, 'the ledges are there');
    for (const x0 of spots) {
      const { game, S, rec } = load(size, scale, 627);
      const w = world(game, S);
      const [a, e] = game.fighters;
      const top = x => { const p = w.ledgeAt(x); return p ? p.y : game.groundY(z); };
      const altAt = x => game.groundY(z) - top(x);
      const put = (f, x, o = {}) => {
        f.clearMove(); f.rag = null; f.setState('hit');
        Object.assign(f, { x, z, alt: altAt(x), va: 0, vx: 0, vz: 0, dur: 99, cool: 99, invis: false, hover: false, alpha: 1, rot: 0, subFrom: null, hp: 100, th: null }, o);
        f.W = f.joints();
      };
      const hold = (...fs) => { for (const f of fs) { f.st = 0; f.cool = 99; } };
      const far = x => (x < w.W / 2 ? w.W - 30 : 30);
      const at = 'at x ' + x0.toFixed(1);
      // Every effect added from a mark on, including those that ran out since
      const added = [];
      S.fx.push = function (...o) { added.push(...o); return Array.prototype.push.apply(this, o); };
      const newFx = (n, type) => added.slice(n).filter(o => o.type === type);

      // A fighter sliding toward and past the spot's ends: on a surface each step, or falling
      for (const dir of [-1, 1]) {
        put(a, x0, { vx: dir * 160 }); put(e, far(x0));
        let alt = a.alt;
        for (let i = 0; i < 90; i++) {
          hold(a, e); game.update(DT);
          assert.ok(a.x >= S.WALL && a.x <= w.W - S.WALL, 'fighter ' + at + ' in a wall: ' + a.x);
          if (a.aloft()) assert.ok(a.alt <= alt + 1e-9, 'fighter ' + at + ' rose off its surface');
          alt = a.alt;
        }
        assert.ok(w.stands(a), 'fighter ' + at + ' sliding ' + dir + ' ends at x ' + a.x + ', alt ' + a.alt + ', not on a surface');
      }

      // The teleport appears behind its target, on the target's surface
      for (const facing of [-1, 1]) {
        put(e, x0, { facing }); put(a, far(x0));
        a.appearBehind(e);
        assert.equal(w.on(a), w.on(e), 'teleport behind a target ' + at + ' facing ' + facing + ' left its surface: x ' + a.x);
        assert.ok(w.stands(a), 'teleport behind a target ' + at + ' facing ' + facing + ': x ' + a.x + ', alt ' + a.alt);
      }

      // A substitution leaves its log at its feet and appears behind the attacker, on its surface
      for (const facing of [-1, 1]) {
        put(a, x0, { facing }); put(e, far(x0), { facing: -facing });
        e.subFrom = a; e.subT = 1;
        const n = added.length;
        assert.equal(e.takeHit(a, game.MOVES.find(m => m.id === 'jab'), 'head', e.bodyPoint()), 'sub');
        for (const o of newFx(n, 'log')) assert.ok(w.onSurface(o.x, z, o.y, 0.5), 'substitution log not on a surface');
        assert.equal(w.on(e), w.on(a), 'substitution behind an attacker ' + at + ' left its surface: x ' + e.x);
        assert.ok(w.stands(e), 'substitution behind an attacker ' + at + ': x ' + e.x + ', alt ' + e.alt);
      }

      // A smoke escape reappears on the surface it vanished from, its puffs on it
      for (const side of [-1, 1]) {
        put(a, x0); put(e, far(x0));
        const was = w.on(a), n = S.fx.length;
        a.startMove(game.MOVE_BY.smoke, true);
        a.md.from = x0 + side * 40; a.md.hold = S.SMOKE_OUT;
        for (let i = 0; i < 120 && a.move && a.move.type === 'smoke'; i++) { hold(e); game.update(DT); }
        assert.equal(w.on(a), was, 'smoke escape ' + at + ' left its surface: x ' + a.x);
        assert.ok(w.stands(a), 'smoke escape ' + at + ': x ' + a.x + ', alt ' + a.alt);
        for (const o of newFx(n, 'puff')) assert.ok(w.onSurface(o.x, z, o.y + 40, 0.5), 'smoke puff ' + at + ' at x ' + o.x + ' not over a surface');
      }

      // The shadow clones keep to the caster's surface; their puffs are on it
      for (const side of [-1, 1]) {
        put(a, x0, { facing: side }); put(e, Math.min(w.W - 30, Math.max(30, x0 + side * 120)), { alt: 0 });
        a.target = e;
        const n = added.length;
        a.startMove(game.MOVE_BY.clones, true);
        for (let i = 0; i < 60 && a.move && a.move.type === 'clones' && a.md.ph !== 'strike'; i++) {
          hold(e); game.update(DT);
          if (!a.md || !a.md.clones) continue;
          const p = w.on(a), lo = p ? Math.max(S.WALL, p.x0) : S.WALL, hi = p ? Math.min(w.W - S.WALL, p.x1) : w.W - S.WALL;
          for (const c of a.md.clones) assert.ok(c.x >= lo - 1e-9 && c.x <= hi + 1e-9, 'clone of a caster ' + at + ' at x ' + c.x + ', past ' + lo + '..' + hi);
        }
        for (const o of newFx(n, 'puff')) assert.ok(w.onSurface(o.x, z, o.y + 40, 0.5), 'clone puff ' + at + ' at x ' + o.x + ' not over a surface');
      }

      // An item dropped over the spot comes to rest on the surface under it
      {
        S.items.length = 0;
        put(a, far(x0)); put(e, far(x0));
        const it = S.spawnItem('heart', x0, z, altAt(x0) + 60);
        for (let i = 0; i < 300 && !it.rest; i++) S.updateItems(DT);
        assert.ok(it.rest, 'item ' + at + ' still falling');
        assert.ok(w.onSurface(it.x, z, game.groundY(z) - it.alt, 0.5), 'item ' + at + ' rests at x ' + it.x + ', alt ' + it.alt + ', not on a surface');
        S.items.length = 0;
      }

      // A ragdoll falling onto the spot from just above it comes to rest on a surface. (One made
      // from a body standing on a ledge starts with its feet on the top, under the line a point
      // lands on, and a foot can hang through the ledge: a bug of its own, left as it is here.)
      for (const dir of [-1, 1]) {
        put(a, x0, { alt: altAt(x0) + 3 });
        const r = S.makeRag(a.joints(), dir * 80, -40);
        // As the fight steps it: for 5 s, and on for up to 15 s while it still moves
        for (let age = 0; age < 5 || (age < 15 && r.v > 5); age += S.RAG_H) S.stepRag(r, game.groundY(z));
        const pts = Object.entries(r.pts);
        // Some point rests on a top (a body over a ledge's end may hang its legs past the end)
        const rests = pts.filter(([k, o]) => w.onSurface(o.x, z, o.y + (k === 'head' ? S.L.head : 1.5), 3));
        assert.ok(rests.length > 0, 'ragdoll ' + at + ' thrown ' + dir + ' rests on no surface: ' + pts.map(([k, o]) => k + ' ' + o.x.toFixed(0) + ',' + o.y.toFixed(0)).join(' '));
        for (const [j, q] of pts) {
          const sunk = w.P.find(p => q.x > p.x0 + 1 && q.x < p.x1 - 1 && q.y > p.y + 8 && q.y < p.y + 20 && pts.some(([, u]) => u.x > p.x0 && u.x < p.x1 && u.y <= p.y));
          assert.ok(!sunk, 'ragdoll ' + at + ': its ' + j + ' hangs through a ledge it lies on');
        }
      }

      // Debris chips flung from the spot's surface land on a surface
      for (const dir of [0, -1, 1]) {
        const n = added.length, y = top(x0) - 2;
        S.debris(x0, y, 12, dir, game.groundY(z));
        for (const d of newFx(n, 'debris')) for (const b of d.bits) {
          const px = Math.min(w.W, Math.max(0, d.x + b.vx * b.tl)), py = d.y + b.vy * b.tl + S.DEBRIS_G * b.tl * b.tl;
          assert.ok(w.onSurface(px, z, py, 1), 'chip from ' + at + ' lands at x ' + px.toFixed(1) + ', y ' + py.toFixed(1) + ', on no surface');
        }
      }

      // A body launched down onto the spot cracks the surface it lands on
      for (const dir of [-1, 1]) {
        put(a, x0, { alt: altAt(x0) + 30 }); put(e, far(x0));
        a.launch(dir * 120, -10, true); a.va = -700;
        const n = added.length;
        for (let i = 0; i < 120 && a.state === 'launched'; i++) { hold(e); game.update(DT); }
        const cracks = newFx(n, 'crack').filter(o => o.kind === 'ground');
        assert.ok(cracks.length > 0, 'a landing ' + at + ' cracks nothing');
        for (const o of cracks) assert.ok(w.onSurface(o.x, z, o.y, 1), 'crack from a landing ' + at + ' at x ' + o.x + ', y ' + o.y + ', on no surface');
      }

      // A shadow falls on the surface under the fighter, standing or in the air over the spot
      for (const up of [0, 50]) {
        put(a, x0, { alt: altAt(x0) + up }); put(e, far(x0));
        a.W = a.joints();
        rec.ellipses.length = 0;
        game.render();
        const sh = rec.ellipses.filter(([x, , rx, ry]) => Math.abs(x - a.x) < 1e-9 && Math.abs(rx / ry - 14 / 2.5) < 1e-6);
        assert.equal(sh.length, 1, 'one shadow under the fighter ' + at);
        const want = w.below(a.x, z, w.feet(a));
        assert.ok(Math.abs(sh[0][1] - want) < 1e-6, 'shadow of a fighter ' + up + ' above ' + at + ' at y ' + sh[0][1] + ', not on the surface under it at ' + want);
      }
    }
  });
}
