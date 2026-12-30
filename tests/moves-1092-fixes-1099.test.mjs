// Three faults of the moves of #1092: a strike stopped in the air stood its fighter up there (#1099), one on its back
// after a throw of its own was struck as if it stood (#1100), and the arms jumped as a body slam lifts (#1101).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const v = value => ({ value });

// Fighters with no will of their own: a facing the way dir points, e dist in front of it
function pair({ dir = 1, dist = 20, x, scale = 100, ledge = false, count = 2 } = {}) {
  const { game, window } = loadMain({ search: '?mode=ffa&count=' + count, random: () => 0.5, expose: 'window.__in = { clash, pickTarget };', properties: { figurescale: v(scale), platforms: v(ledge) } });
  const [a, e] = game.fighters, z = 60;
  const p = ledge ? game.platforms.reduce((m, q) => (q.x1 - q.x0 > m.x1 - m.x0 ? q : m)) : null;
  x ??= (p ? (p.x0 + p.x1) / 2 : game.worldW / 2) - dir * dist / 2;
  const alt = p ? game.groundY(z) - p.y : 0;
  game.fighters.forEach((f, i) => Object.assign(f, { x: i ? x + dir * dist * i : x, z, alt, facing: i ? -dir : dir, target: i ? a : e, state: 'idle', vx: 0, vz: 0, va: 0, hp: 100 }));
  const step = () => {
    for (const f of game.fighters) { f.cool = 99; f.retarget = 99; f.nextMove = null; f.standoff = 0; if (f.state === 'idle') f.vx = f.vz = 0; }
    game.update(DT);
  };
  const run = (seconds, done = () => false) => {
    for (let t = 0; t < seconds; t += DT) { step(); if (done()) return true; }
    return false;
  };
  run(0.1);
  return { game, a, e, alt, step, run, ...window.__in };
}
const up = (game, f, k) => game.groundY(f.z) - f.alt - f.V[k].y;   // Joint k over f's feet, as drawn
const over = (game, f, k) => game.groundY(f.z) - f.V[k].y;         // and over the floor

// ---------- #1099 ----------
// The two ways a strike is stopped; e's own part in it is over at once
const STOPS = {
  clash: ({ clash, a, e }) => { clash(a, e, a.W[a.move.hit], a.W[a.move.hit]); e.setState('idle'); },
  parry: ({ a, e }) => { e.parry(a, a.W[a.move.hit]); e.setState('idle'); },
};
for (const [how, stop] of Object.entries(STOPS)) {
  test('a strike that leaves the floor, stopped by a ' + how + ', comes down from where it is, on its feet or on its back', () => {
    // Every strike of them, both kicks of a double one too
    const strikes = pair().game.MOVES.filter(m => m.hop).flatMap(m => (m.again ? [[m.id, false], [m.id, true]] : [[m.id, false]])), lands = {};
    assert.ok(strikes.length >= 5);
    for (const [id, again] of strikes) for (const scale of [50, 100, 200]) for (const [dir, ledge] of [[1, false], [-1, false], [1, true]]) for (const part of [0, 0.3, 0.6, 0.84]) {
      if (ledge && scale === 200) continue;   // Its ledges are at the top of the screen, with no room to jump
      const w = pair({ dir, scale, ledge, dist: 80 }), { game, a, e, run } = w, at = [id, again ? 'again' : 'first', scale, dir, ledge, part].join(' ');
      a.startMove(game.MOVE_BY[id], true);
      e.checkHit = () => null; a.checkHit = () => null;   // Nothing lands before it is stopped
      const m = again ? a.move.again : a.move;
      assert.ok(run(1, () => a.move === m && a.st >= m.wind + m.act * part), at + ': not struck');
      if (!a.aloft()) { assert.ok(again && part > 0.6, at + ': not in the air'); continue; }
      const was = { head: over(game, a, 'head'), hip: over(game, a, 'hip') }, J = a.joints(), lies = Math.abs(a.pose.t) > Math.PI / 4;
      stop(w);
      assert.ok(a.va <= 0, at + ': it still rises');
      assert.equal(a.vx * dir, how === 'clash' ? -220 : -90, at);   // Driven back
      assert.equal(a.state, lies ? 'launched' : 'hit', at);
      const K = a.joints();
      assert.ok(Math.abs(K.hip.y - J.hip.y) < 1e-6, at + ': its hip jumped');
      if (lies) {
        assert.equal(a.rotV, 0, at + ': it turns');
        // Held as it was, before any ease: no joint is elsewhere about the hip
        for (const k in J) assert.ok(Math.hypot(K[k].x - K.hip.x - J[k].x + J.hip.x, K[k].y - K.hip.y - J[k].y + J.hip.y) < 1e-6, at + ': its ' + k + ' jumped');
      }
      let last = was.hip;
      assert.ok(run(1, () => {
        const down = lies ? a.state === 'down' : !a.aloft();
        for (const k of down ? [] : ['head', 'hip']) assert.ok(over(game, a, k) < was[k] + 5, at + ': the ' + k + ' rose ' + (over(game, a, k) - was[k]).toFixed(1));
        assert.ok(Math.abs(over(game, a, 'hip') - last) < 13, at + ': the hip jumped ' + (over(game, a, 'hip') - last).toFixed(1));
        last = over(game, a, 'hip');
        return down;
      }), at + ': it is in ' + a.state);
      if (lies) assert.equal(a.fallSign, -1, at + ': it lies on its front');
      assert.ok(Math.abs(a.alt - w.alt) < 0.5, at + ': it is ' + a.alt.toFixed(0) + ' up, from ' + w.alt.toFixed(0));
      assert.ok(run(3, () => a.state === 'idle'), at + ': it never got up');
      (lands[id] ??= new Set()).add(lies);
    }
    assert.deepEqual(Object.entries(lands).map(([id, s]) => id + ' ' + [...s].sort().join(' ')).sort(), ['dolgae false', 'dropkick true', 'flyingknee false', 'flyingside false true', 'narae false']);
  });

  test('a body stopped by a ' + how + ' in the air lands on its feet when it stood, and on its front when it leaned far forward', () => {
    for (const [lean, state] of [[0.12, 'hit'], [0.7, 'hit'], [-0.7, 'hit'], [0.9, 'launched'], [-0.9, 'launched']]) {
      const w = pair({ dist: 80 }), { game, a, run } = w;
      a.startMove(game.MOVE_BY.jab, true); a.alt = 60; a.pose.t = lean; a.W = a.joints();
      stop(w);
      assert.equal(a.state, state, 'leaning ' + lean);
      if (state === 'hit') { assert.equal(a.dur, how === 'clash' ? 0.3 : 0.4); continue; }
      assert.ok(run(1, () => a.state === 'down'));
      assert.equal(a.fallSign, Math.sign(lean));
    }
    // On its feet a strike that leans far, as a kick does, still only reels
    const w = pair({ dist: 80 });
    w.a.startMove(w.game.MOVE_BY.sidekick, true); w.a.pose.t = -1;
    stop(w);
    assert.equal(w.a.state, 'hit');
    assert.equal(w.a.vx, how === 'clash' ? -220 : -90);
  });
}

test('two dropkicks begun at each other fall back from where they meet', () => {
  const { game, a, e, run } = pair({ dist: 104 });
  a.startMove(game.MOVE_BY.dropkick, true); e.startMove(game.MOVE_BY.dropkick, true);
  assert.ok(run(1, () => game.stats.clashes === 1));
  const head = [a, e].map(f => over(game, f, 'head'));
  assert.ok(run(1, () => {
    [a, e].forEach((f, i) => assert.ok(over(game, f, 'head') < head[i] + 4));
    return a.state === 'down' && e.state === 'down';
  }), a.state + ', ' + e.state);
  assert.ok(a.hp === 100 && e.hp === 100);
});

// ---------- #1100 ----------
test('a thrower on its back cannot be struck, thrown or frozen until it is up again; before that it can', () => {
  for (const scale of [100, 200]) {
    const { game, a, run } = pair({ dist: 200, scale });
    a.startMove(game.MOVE_BY.tomoenage, true);
    let from = 0;
    assert.ok(run(3, () => {
      if (a.state === 'idle') return true;
      const lies = up(game, a, 'sh') < 25;
      if (a.state === 'attack' && a.st < 0.29) assert.ok(a.hittable, 'not to be struck at ' + a.st.toFixed(2));
      if (lies && !from) from = a.st;
      if (from) assert.ok(!a.hittable, 'struck in ' + a.state + ' at ' + a.st.toFixed(2));
      return false;
    }));
    assert.ok(from > 0.29 && from < 0.35, 'on its back from ' + from);
    assert.ok(a.hittable, 'up again');
  }
});

test('strikes, throws and shots pass a thrower on its back, and find it before that', () => {
  const tries = {
    strike: ({ game, e }) => e.startMove(game.MOVE_BY.lowkick, true),
    throw: ({ game, e }) => e.startMove(game.MOVE_BY.osotogari, true),
    ice: ({ game, a, e }) => { e.move = game.MOVE_BY.ice; e.castShot(a.bodyPoint(), 'ice', 1, 0); e.move = null; },
  };
  for (const [name, go] of Object.entries(tries)) for (const laid of [true, false]) {
    const w = pair({ dist: 60 }), { a, e, game, run } = w;
    a.startMove(game.MOVE_BY.tomoenage, true);
    if (laid) assert.ok(run(1, () => a.st > 0.5));
    else a.update = () => { a.W = a.joints(); };   // Held as it begins
    e.x = a.x + (name === 'strike' ? 40 : 18);
    go(w); run(0.35);
    assert.equal(a.hp < 100, !laid, name + (laid ? ' on its back' : ' on its feet') + ': health ' + a.hp.toFixed(0));
  }
});

test('those who go for a thrower on its back read it as lying, and give it the time to act once it is up', () => {
  const { game, a, e, run, pickTarget } = pair({ dist: 100, count: 3 }), o = game.fighters[2];
  o.x = a.x - 140; o.target = null;
  e.target = null;
  a.startMove(game.MOVE_BY.tomoenage, true);
  run(0.1);
  assert.equal(pickTarget(e), a);
  assert.ok(!(e.target = a, e.taunting()));
  assert.ok(run(1, () => a.st > 0.4 && a.state === 'attack'));
  assert.ok(e.taunting(), 'it does not taunt one that lies');
  e.target = null; o.x = e.x + 120;
  assert.equal(pickTarget(e), o, 'it goes for the one on its back');
  e.target = a;
  // As late up as the move, the moment it lies there and the getup take, and #1066's half second is e's
  let t = a.st;
  while (a.state !== 'idle' && t < 4) { e.cool = 0; o.cool = 99; e.nextMove = null; game.update(DT); t += DT; }
  assert.ok(Math.abs(t - 1.95) < 0.08, 'up after ' + t.toFixed(2));
  assert.ok(e.cool >= 0.45, 'its wait is ' + e.cool.toFixed(2));
});

test('no move but one that lies takes its fighter out of reach as one on its back', () => {
  const { game } = pair(), lie = [];
  for (const m of game.MOVES) {
    const { a, run } = pair({ dist: 500 });
    a.startMove(m, true);
    run(2, () => { if (a.laid && lie.at(-1) !== m.id) lie.push(m.id); return a.state !== 'attack'; });
  }
  assert.deepEqual(lie.sort(), ['dropkick', 'tomoenage']);
});

test('a dropkick can be struck in the air and as it lands, until its back is down', () => {
  const { game, a, run } = pair({ dist: 300 });
  a.startMove(game.MOVE_BY.dropkick, true);
  assert.ok(run(1, () => { if (a.aloft()) assert.ok(a.hittable); return a.alt === 0 && a.st > 0.4; }));
  assert.ok(a.hittable, 'its back is not down yet');
  run(0.07);
  assert.ok(a.state === 'attack' && !a.hittable);
  // One whose ledge has drifted away falls on in the pose it lands in, with nothing under its back yet
  const w = pair({ dist: 300 });
  w.a.startMove(game.MOVE_BY.dropkick, true);
  w.run(0.4); w.a.alt = 300;
  assert.ok(w.run(1, () => w.a.st > 0.72));
  assert.ok(w.a.aloft() && w.a.hittable);
});

// ---------- #1101 ----------
test('the arms of a body slam swing to the body it lifts, and are on it from then on', () => {
  for (const scale of [50, 100, 200]) for (const dir of [1, -1]) for (const [dist, x, out] of [[10], [16], [22], [18, 22], [18, 45], [18, 22, true], [18, 400, true]]) {
    // x: near the left wall, where a body slammed by a thrower that faces it lands under or behind that thrower
    const { game, a, e, step } = pair({ scale, dir, dist, x });
    if (out) e.hp = 1;   // Knocked out as it lands
    a.startMove(game.MOVE_BY.bodyslam, true);
    let was = null, most = 0, lifted = 0;
    const from = () => Object.fromEntries(['hF', 'hB'].map(h => [h, { x: a.V[h].x - a.V.sh.x, y: a.V[h].y - a.V.sh.y }]));
    while (a.state === 'attack') {
      step();
      if (a.state !== 'attack') break;
      const now = from();
      if (was) for (const h of ['hF', 'hB']) most = Math.max(most, Math.hypot(now[h].x - was[h].x, now[h].y - was[h].y));
      was = now;
      if (!e.th?.by || a.st < 0.12) continue;
      lifted++;
      // As near to its place beside the hip as an arm, 34 long, reaches
      for (const [h, off] of [['hF', 9], ['hB', -9]]) {
        const to = { x: e.th.hx + off * a.drawFacing(), y: e.th.hy + 2 }, far = Math.hypot(to.x - a.W.sh.x, to.y - a.W.sh.y);
        const gap = Math.hypot(to.x - a.W[h].x, to.y - a.W[h].y) - Math.max(0, far - 34);
        assert.ok(gap < 1, 'a hand ' + gap.toFixed(1) + ' off the body at ' + a.st.toFixed(2));
      }
    }
    assert.ok(lifted > 25);
    assert.ok(most <= 28, 'a hand moved ' + most.toFixed(1) + ' in a step');
  }
});
