// Boxing's hook to the body and overhand, and Muay Thai's clinch, flying knee and spinning elbow (#1117).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, lcg } from './load-main.mjs';

const DT = 1 / 60;
const v = value => ({ value });

// Two fighters: a ready to strike the way dir points, e standing dist in front of it, neither with a will of its own.
// roll is what every random draw gives, which a test may change on the way
function pair({ dir = 1, dist = 30, x, scale = 100, ledges = false } = {}) {
  const roll = { is: 0.9 };
  const { game, window } = loadMain({ search: '?count=3&mode=ffa', random: () => roll.is, look: true,
    expose: 'window.__in = { inReach, COMBO_NEXT, REACH, reachOf, takeHold, set shatter(f) { shatterIce = f; }, set round(is) { roundOver = is; } };', properties: { figurescale: v(scale), platforms: v(ledges), dragthrow: v(true) } });
  const [a, e, far] = game.fighters;
  x ??= game.worldW / 2 - dir * dist / 2;
  Object.assign(a, { x, z: 60, facing: dir, target: e });
  Object.assign(e, { x: x + dir * dist, z: 60, facing: -dir, target: a });
  Object.assign(far, { x: x < game.worldW / 2 ? game.worldW - 40 : 40, z: 0 });
  for (const f of [a, e, far]) { f.state = 'idle'; f.vx = f.vz = f.va = 0; f.hp = 100; f.W = f.joints(); f.cool = 99; }
  const struck = [], land = e.takeHit;
  e.takeHit = function (att, m, zone, H, o) { struck.push({ t: a.time, id: m.id, hit: m.hit, zone, alt: a.alt }); return land.call(this, att, m, zone, H, o); };
  // Runs until done says so, or seconds are over; each sees every step
  const run = (seconds, done = () => false, each = () => {}) => {
    for (let t = 0; t < seconds; t += DT) {
      for (const f of [a, e, far]) { f.cool = 99; f.retarget = 99; f.nextMove = null; f.standoff = 0; if (f.state === 'idle') f.vx = f.vz = 0; }
      game.update(DT); each();
      if (done()) return true;
    }
    return false;
  };
  return { game, a, e, far, roll, struck, run, inn: window.__in, start: id => a.startMove(game.MOVE_BY[id], true) };
}
const SIDES = [100, 200].flatMap(scale => [1, -1].map(dir => ({ scale, dir })));
const over = a => () => a.state !== 'attack';

test('Boxing has six moves and Muay Thai eight, which weigh as much together as they did', () => {
  const { MOVES } = pair().game;
  for (const [style, ids] of [['boxing', 'bodyhook cross hook jab overhand uppercut'], ['muaythai', 'clinch elbow flyingknee knee lowkick roundhouse spinelbow teep']]) {
    const own = MOVES.filter(m => m.style === style);
    assert.equal(own.map(m => m.id).sort().join(' '), ids);
    assert.ok(Math.abs(own.reduce((s, m) => s + m.w, 0) - 12) < 1e-9);
  }
});

// ---------- The clinch ----------
// A clinch under way: a holds e, secs after it took hold
function clinched(o, secs = 0.1) {
  const w = pair({ dist: 36, ...o });
  w.start('clinch');
  assert.ok(w.run(0.5, () => w.a.md?.clasp), 'it took no hold');
  w.run(secs);
  assert.ok(w.a.md.clasp && w.e.state === 'hit', 'the hold did not last');
  return w;
}

test('clinch holds its target bent, both hands behind its neck, knees it twice in the body and shoves it away', () => {
  for (const o of SIDES) {
    const { game, a, e, run, struck } = clinched(o), z = e.z;
    let hands = 0, gap = 0, bent = Infinity;
    assert.ok(run(2, over(a), () => {
      if (!a.md?.clasp || !a.move.again) return;
      hands = Math.max(hands, ...['hF', 'hB'].map(k => Math.hypot(a.W[k].x - e.W.sh.x, a.W[k].y - e.W.sh.y)));
      gap = Math.max(gap, Math.abs(Math.abs(e.x - a.x) - 42)); bent = Math.min(bent, e.pose.t);
    }));
    assert.ok(hands < 12, 'a hand ' + hands.toFixed(1) + ' from the neck');
    assert.ok(gap < 1, 'they stood ' + gap.toFixed(1) + ' too near or too far');
    assert.ok(bent > 0.9, 'it straightened up to ' + bent.toFixed(2));
    assert.equal(struck.map(s => s.hit + ' ' + s.zone).join(', '), 'kB body, kB body, hF body');
    assert.ok(struck[2].t - struck[0].t > 0.5 && struck[2].t - struck[0].t < 0.9);
    assert.ok((e.x - a.x) * o.dir > 45, 'it was shoved only ' + ((e.x - a.x) * o.dir).toFixed(0) + ' away');
    assert.ok(e.hp > 80 && e.hp < 90, 'health ' + e.hp);
    assert.deepEqual([game.stats.att.clinch, game.stats.hits.clinch, a.state, e.z], [1, 3, 'idle', z]);
  }
});

test('clinch that closes on nobody ends after its reach', () => {
  const { game, a, run, start, struck } = pair({ dist: 200 }), { wind, act, rec } = game.MOVE_BY.clinch;
  start('clinch');
  run(wind + act + rec + 2 * DT);
  assert.equal(a.state, 'idle'); assert.equal(struck.length, 0);
});

test('clinch takes hold only of one standing on its own surface, and shatters the ice round it', () => {
  const caught = (set, o) => {
    const w = pair({ dist: 36, ...o });
    set(w); w.e.update = () => { w.e.W = w.e.joints(); }; w.e.W = w.e.joints();
    const reach = w.inn.inReach(w.a, w.game.MOVE_BY.clinch, w.e);
    w.start('clinch');
    const got = w.run(0.4, () => !!w.a.md?.clasp);
    assert.equal(reach, got, 'its reach says ' + reach);
    return got;
  };
  assert.equal(caught(() => {}), true);
  assert.equal(caught(({ e }) => { e.setState('block'); e.dur = 9; }), true);
  assert.equal(caught(({ e }) => { e.alt = 20; e.hover = true; e.setState('air'); }), false);
  assert.equal(caught(({ e }) => { e.launch(0, 0); e.alt = 0; }), false);
  assert.equal(caught(({ e }) => { e.setState('splat'); e.splatSide = 1; }), false);
  assert.equal(caught(({ e }) => { e.setState('frozen'); e.dur = 9; e.iceHip = false; }), true);
  assert.equal(caught(({ e }) => { e.setState('frozen'); e.dur = 9; e.iceHip = true; }), false);
  // One on a ledge no higher than a throw reaches, and the other on the floor beside it
  const step = ({ game, a, e }) => { const p = game.platforms[1]; p.y = game.groundY(60) - 20; e.x = p.x0 + 10; a.x = e.x - 36; e.alt = 20; };
  assert.equal(caught(step, { ledges: true }), false);
});

test('clinch turns its target to face it, draws it to its own depth, and brings its hands up without a jump', () => {
  for (const o of SIDES) {
    const w = pair({ dist: 36, ...o }), { a, e, far, run, start, inn } = w;
    let ice = 0, was = null, most = 0;
    inn.shatter = () => ice++;
    e.facing = o.dir; e.target = far; e.z = 68;   // Its back turned, to go for another
    // How far a hand goes in a step, as the shoulder it hangs from sees it
    const reached = () => {
      const at = ['hF', 'hB'].map(k => [a.W[k].x - a.W.sh.x, a.W[k].y - a.W.sh.y]);
      if (was && a.md?.clasp) at.forEach((p, i) => { most = Math.max(most, Math.hypot(p[0] - was[i][0], p[1] - was[i][1])); });
      was = at;
    };
    start('clinch');
    assert.ok(run(0.5, () => a.md?.clasp, reached));
    run(0.15, () => false, reached);
    assert.equal(e.facing, -o.dir); assert.ok(Math.abs(e.z - a.z) < 1, (e.z - a.z).toFixed(1) + ' deeper');
    assert.ok(most < 12, 'a hand jumped ' + most.toFixed(1));
    assert.equal(ice, 0, 'ice broke round one not frozen');
  }
  const w = pair({ dist: 36 });
  let ice = 0;
  w.inn.shatter = () => ice++;
  w.e.setState('frozen'); w.e.dur = 9;
  w.start('clinch');
  assert.ok(w.run(0.5, () => w.a.md?.clasp));
  assert.equal(ice, 1);
});

test('no clinch is had by one in the air, nor of one that reels there', () => {
  const { a, e } = pair({ dist: 36 });
  e.setState('hit');
  assert.equal(a.mayClasp(e), true);
  e.alt = 10; assert.equal(a.mayClasp(e), false);
  e.alt = 0; a.alt = 10; assert.equal(a.mayClasp(e), false);
});

test('the parts of a clinch have the times and the force they were given', () => {
  const { again: one } = pair().game.MOVE_BY.clinch, two = one.again, shove = two.again;
  assert.deepEqual([one, two, shove].map(m => [m.wind, m.act, m.rec, m.dmg, m.push, m.lunge, m.kd ?? 0].join(' ')),
    ['0.2 0.12 0.25 5 0 0 0', '0.26 0.12 0.25 5 0 0 0', '0.16 0.1 0.3 5 100 0 0.2']);
  assert.equal(shove.again, null);
});

// Whatever breaks a hold: [what, does it to the holder or the held, what the other one is in then]
const BREAKS = {
  'the holder is hit': ({ game, a, far }) => a.takeHit(far, game.MOVE_BY.jab, 'body', a.bodyPoint()),
  'the held one is hit by another': ({ game, e, far }) => e.takeHit({ facing: 1, owner: far }, game.MOVE_BY.jab, 'body', e.bodyPoint()),
  'the holder freezes': ({ game, a, far }) => a.takeHit({ facing: 1, owner: far }, game.MOVE_BY.ice, 'body', a.bodyPoint(), { freeze: 1 }),
  'the held one freezes': ({ game, e, far }) => e.takeHit({ facing: 1, owner: far }, game.MOVE_BY.ice, 'body', e.bodyPoint(), { freeze: 1 }),
  'the holder is knocked out': ({ game, a, far }) => { a.hp = 1; a.takeHit(far, game.MOVE_BY.jab, 'body', a.bodyPoint()); },
  'the held one is knocked out': ({ game, e, far }) => { e.hp = 1; e.takeHit({ facing: 1, owner: far }, game.MOVE_BY.jab, 'body', e.bodyPoint()); },
  'the held one is thrown': ({ game, e, far }) => { far.startMove(game.MOVE_BY.seoinage, true); far.applyGrab(e); },
  'the holder is launched': ({ a }) => a.blow(300, 300),
  'the held one is blown away': ({ e }) => e.blow(300, 300),
  'the pointer takes the holder': w => press(w, w.a),
  'the pointer takes the held one': w => press(w, w.e),
  'a push tears them apart': ({ a, e }) => { e.x += a.facing * 40; },
};
const press = ({ game, inn }, f) => {
  const k = 1280 / game.worldW, j = f.state === 'hit' ? f.V.fB : f.V.fF;   // A foot, far from the other's
  assert.ok(inn.takeHold({ clientX: j.x * k, clientY: j.y * k, pointerId: 1, buttons: 1 }));
  assert.equal(f.state, 'grabbed');
};
for (const [what, act] of Object.entries(BREAKS)) {
  test('a clinch ends when ' + what + ': no knee follows, and neither is left bent or held', () => {
    for (const secs of [0.05, 0.5]) for (const dir of [1, -1]) {
      const w = clinched({ dir }, secs), { a, e, run, struck } = w, n = struck.length;
      act(w);
      const { hip } = e.joints(), was = struck.length;
      run(DT);
      assert.ok(!a.md?.clasp, 'it still holds');
      if (e.state === 'hit') assert.ok(Math.hypot(e.joints().hip.x - hip.x, e.joints().hip.y - hip.y) < 8, 'it jumped');
      assert.ok(was - n <= 1);
      if (what !== 'a push tears them apart') run(0.5, () => false, () => assert.equal(a.move?.again === null && a.move.id === 'clinch' && a.move.hit === 'hF', false, 'the shove came'));
      run(0.5);
      assert.ok(!['hit', 'attack'].includes(a.state) && e.state !== 'hit', 'they end in ' + a.state + ' and ' + e.state);
    }
  });
}

test('a clinch ends when the held one slips out of a knee by a substitution', () => {
  const { a, e, run, struck } = clinched();
  e.subFrom = a; e.subT = 9;
  assert.ok(run(1, () => struck.length > 0));
  assert.equal(e.move?.type, 'substitute');
  run(2 * DT);
  assert.ok(!a.md?.clasp, 'it holds one that is gone');
  assert.equal(struck.length, 1);
});

test('a clinch ends as the round does, and as the ledge under it goes', () => {
  let { a, e, run, inn } = clinched();
  inn.round = true;
  run(DT);
  assert.ok(!a.md?.clasp, 'it holds on after the round');
  const w = pair({ dist: 36, ledges: true }), p = w.game.platforms[1];
  ({ a, e, run } = w);
  a.x = (p.x0 + p.x1) / 2 - 18; e.x = a.x + 36;
  for (const f of [a, e]) { f.alt = w.game.groundY(f.z) - p.y; f.W = f.joints(); }
  w.start('clinch');
  assert.ok(run(0.5, () => a.md?.clasp));
  run(0.1);
  w.game.platforms.length = 0;
  run(2 * DT);
  assert.ok(!a.md?.clasp, 'it holds on in the air');
  assert.ok(run(2, () => a.state === 'idle' && e.state === 'idle' && a.alt === 0 && e.alt === 0), 'they end in ' + a.state + ' and ' + e.state);
});

test('a clinch at a ledge\'s end or a wall moves the holder back where the held one has no room', () => {
  for (const dir of [1, -1]) {
    const { game, a, e, run, start, struck } = pair({ dir, dist: 20, ledges: true }), p = game.platforms[1];
    e.x = dir > 0 ? p.x1 - 2 : p.x0 + 2; a.x = e.x - dir * 20;
    for (const f of [a, e]) { f.alt = game.groundY(f.z) - p.y; f.W = f.joints(); }
    start('clinch');
    let held = 0;
    run(2, () => struck.length === 2, () => { if (a.md?.clasp) { held++; for (const f of [a, e]) assert.ok(f.x >= p.x0 && f.x <= p.x1 && !f.aloft(), 'off the ledge'); } });
    assert.ok(held > 30 && struck.length === 2, struck.length + ' knees');
    assert.ok(Math.abs(Math.abs(e.x - a.x) - 42) < 1, Math.abs(e.x - a.x).toFixed(1) + ' apart');
    const w = pair({ dir, dist: 20 });
    w.e.x = dir > 0 ? w.game.worldW - 17 : 17; w.a.x = w.e.x - dir * 20;
    w.start('clinch');
    let out = 0;
    w.run(1.4, () => false, () => { for (const f of [w.a, w.e]) for (const k of ['head', 'sh', 'hip']) out = Math.max(out, -f.W[k].x, f.W[k].x - w.game.worldW); });
    assert.equal(w.struck.slice(0, 2).map(s => s.hit).join(' '), 'kB kB'); assert.ok(out <= 0, out + ' past the wall');
  }
});

// ---------- The strikes ----------
test('a blow to the body from below or straight in doubles its target over, and any other bends it back', () => {
  const bend = (id, zone) => {
    const { game, a, e, run } = pair();
    e.takeHit(a, Object.assign(Object.create(game.MOVE_BY[id]), { kd: 0, dmg: 1 }), zone, e.bodyPoint());
    assert.equal(e.state, 'hit'); run(DT);
    return e.pose.t;
  };
  for (const id of ['bodyhook', 'knee', 'teep']) { assert.ok(bend(id, 'body') > 0.8, id); assert.ok(bend(id, 'head') < 0, id + ' at the head'); }
  for (const id of ['cross', 'roundhouse', 'elbow', 'overhand', 'sidekick']) assert.ok(bend(id, 'body') < 0, id);
  // The next blow does not keep the pose of the one before
  const { game, a, e, run } = pair();
  for (const [id, zone] of [['bodyhook', 'body'], ['jab', 'head']]) e.takeHit(a, Object.assign(Object.create(game.MOVE_BY[id]), { kd: 0, dmg: 1 }), zone, e.bodyPoint());
  run(DT); assert.ok(e.pose.t < 0);
});

test('bodyhook dips and lands in the body, and a hook follows on at the head brought down', () => {
  for (const o of SIDES) {
    const { a, e, run, start, struck, roll } = pair({ ...o, dist: 46 });
    let low = Infinity;
    const tall = a.W.sh.y;
    start('bodyhook');
    assert.ok(run(0.5, () => struck.length > 0, () => { low = Math.min(low, tall - a.W.sh.y); }));
    assert.equal(struck[0].zone, 'body'); assert.ok(low < -15, 'its shoulders dipped by ' + (-low).toFixed(0));
    roll.is = 0.1;
    a.chain = e;
    assert.ok(run(0.8, () => struck.length > 1), 'nothing followed');
    assert.deepEqual([struck[1].id, struck[1].zone], ['hook', 'head']);
  }
});

test('overhand goes up over the guard and comes down on the head', () => {
  for (const o of SIDES) {
    const { a, run, start, struck } = pair({ ...o, dist: 60 });
    let top = Infinity;
    start('overhand');
    assert.ok(run(0.5, () => struck.length > 0, () => { if (!struck.length) top = Math.min(top, a.W.hB.y - a.W.head.y); }));
    assert.ok(top < -8, 'the fist rose to ' + (-top).toFixed(0) + ' over its head');
    assert.equal(struck[0].zone, 'head');
    const at = a.W.hB.y; run(0.12); assert.ok(a.W.hB.y > at + 5, 'it does not come down');
    assert.ok(run(1, over(a)) && a.state === 'idle');
  }
});

test('flyingknee strides and leaps in from afar, its knee over the hip of its target, and lands on its feet', () => {
  for (const o of SIDES) for (const dist of [70, 90]) {
    const { a, e, run, start, struck } = pair({ ...o, dist }), x = a.x, belt = e.W.hip.y;
    let knee = null;
    start('flyingknee');
    assert.ok(run(1.2, over(a), () => { if (struck.length) knee ??= a.W.kF.y; }));
    assert.equal(struck.length, 1); assert.ok(struck[0].alt > 15, 'from ' + struck[0].alt.toFixed(0) + ' up');
    assert.ok(knee < belt - 8, 'the knee is ' + (belt - knee).toFixed(0) + ' over the belt');
    assert.ok((a.x - x) * o.dir > 50); assert.equal(a.state, 'idle'); assert.equal(a.alt, 0);
  }
  // Over its ledge it stays over it
  for (const dir of [1, -1]) {
    const { game, a, e, run, start } = pair({ dir, ledges: true }), p = game.platforms[1];
    a.x = dir > 0 ? p.x1 - 30 : p.x0 + 30; a.alt = game.groundY(a.z) - p.y; a.W = a.joints(); e.x = game.worldW / 2 - dir * 300;
    start('flyingknee');
    run(1.5, over(a), () => assert.ok(a.x >= p.x0 && a.x <= p.x1, 'past the end'));
    assert.ok(Math.abs(game.groundY(a.z) - a.alt - p.y) < 0.01);
  }
});

test('spinelbow turns its back on the spot, and the far elbow lands on the head', () => {
  for (const o of SIDES) {
    const { a, e, run, start, struck } = pair({ ...o, dist: 36 }), x = a.x;
    start('spinelbow');
    assert.ok(run(0.5, () => struck.length > 0));
    assert.deepEqual([struck[0].zone, struck[0].hit, a.drawFacing()], ['head', 'eB', -o.dir]);
    assert.ok((a.W.eB.x - a.W.sh.x) * o.dir > 8, 'the elbow is not out');
    assert.ok(Math.abs(a.x - x) < 25); assert.ok(e.hp < 95);
    assert.ok(run(1, over(a)) && a.state === 'idle' && a.drawFacing() === o.dir);
  }
});

test('the new strikes chain on from the ones that set them up', () => {
  const { COMBO_NEXT } = pair().inn;
  for (const [from, to] of [['jab', 'bodyhook'], ['cross', 'bodyhook'], ['cross', 'overhand'], ['hook', 'bodyhook'], ['elbow', 'spinelbow'], ['knee', 'clinch']]) assert.ok(COMBO_NEXT[from].includes(to), from + ' to ' + to);
  assert.equal(COMBO_NEXT.bodyhook.join(' '), 'hook uppercut');
  for (const id of ['overhand', 'flyingknee', 'spinelbow', 'clinch']) assert.equal(COMBO_NEXT[id], undefined, id);
});

test('no foot on the floor slides more in a new move than in the strikes there were', () => {
  const { game, a, e, run } = pair(), NEW = ['bodyhook', 'overhand', 'clinch', 'flyingknee', 'spinelbow'];
  // The farthest its foot that stays on the floor moves over it in one step
  const slid = m => {
    for (const f of [a, e]) Object.assign(f, { alt: 0, vx: 0, vz: 0, va: 0, hp: 100, ease: null }).setState('idle');
    a.x = 400; e.x = 400 + (m.grab ? 36 : (m.range[0] + m.range[1]) / 2);
    a.W = a.joints(); a.startMove(m, true);
    let was = null, most = 0;
    run(2, () => a.state !== 'attack', () => {
      const down = ['fF', 'fB'].filter(k => a.W[k].y > game.groundY(a.z) - 1.5);
      const both = was ? down.filter(k => k in was) : [];
      if (both.length) most = Math.max(most, Math.min(...both.map(k => Math.abs(a.W[k].x - was[k]))));
      was = Object.fromEntries(down.map(k => [k, a.W[k].x]));
    });
    return most;
  };
  const strikes = game.MOVES.filter(m => m.hit && !m.type && !NEW.includes(m.id) && m.id !== 'rasteira');   // Its sweep is a slide
  const most = Math.max(...strikes.map(slid));
  for (const id of NEW) assert.ok(slid(game.MOVE_BY[id]) <= most, id + ': ' + slid(game.MOVE_BY[id]).toFixed(1) + ' in a step, the others ' + most.toFixed(1));
});

test('a clinch reaches as its hold does, its knees as strikes, and a special with no reach of its own has none', () => {
  const { game, inn } = pair(), { clinch, seoinage, knee, shield } = game.MOVE_BY;
  assert.equal(inn.reachOf(clinch), inn.REACH.clinch); assert.equal(inn.reachOf(seoinage), inn.REACH.grab);
  assert.equal(inn.reachOf(clinch.again), inn.reachOf(knee));
  assert.deepEqual([inn.REACH.clinch.depth, inn.REACH.clinch.alt], [inn.REACH.grab.depth, inn.REACH.grab.alt]);
  assert.equal(Object.keys(inn.reachOf(shield)).length, 0);
});

// The acceptance of #1117
for (const style of ['boxing', 'muaythai']) for (const [scale, seed] of [[50, 1], [100, 2], [200, 3]]) {
  test('with only ' + style + ' on at ' + scale + '%, five minutes run to knockouts, and each of its moves lands, none more than half the time', () => {
    const { game, window } = loadMain({ search: '?count=4&mode=ffa', random: lcg(seed), look: false });
    const props = { figurescale: v(scale), platforms: v(true) };
    for (const s of Object.keys(game.cfg.styles)) props['style' + s] = v(s === style);
    window.wallpaperPropertyListener.applyUserProperties(props);
    let sunk = 0, out = 0;
    for (let i = 0; i < 5 * 60 * 60; i++) {
      game.update(DT);
      for (const f of game.fighters) if (f.alive && f.W) {
        if (f.state === 'attack' || f.state === 'hit') for (const k in f.W) sunk = Math.max(sunk, f.W[k].y - game.groundY(f.z));
        for (const k of ['head', 'sh', 'hip']) out = Math.max(out, -f.W[k].x, f.W[k].x - game.worldW);
      }
    }
    const ids = game.MOVES.filter(m => m.style === style).map(m => m.id), n = ids.map(id => game.stats.hits[id] || 0);
    const told = ids.map((id, i) => id + ' ' + n[i]).join(', '), all = n.reduce((s, x) => s + x, 0);
    assert.ok(game.stats.ko >= 3, game.stats.ko + ' knockouts');
    assert.ok(n.every(x => x > 0), told); assert.ok(Math.max(...n) <= all / 2, told);
    assert.ok(sunk < 2, 'a joint ' + sunk.toFixed(1) + ' under the floor'); assert.ok(out <= 0, 'a body ' + out.toFixed(1) + ' past a wall');
  });
}
