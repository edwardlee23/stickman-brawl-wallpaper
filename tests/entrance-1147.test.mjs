// The entrance fighters make as a round starts (#1147): drawn only, so a seed gives the fight it gave
// without one; no drawn body jumps in it, as it ends or as it is cut short; and nothing of it stays.
// entrance-soak-1147.test.mjs looks for jumps in stressed fights, as the soak test does in every case.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext } from './load-main.mjs';

const DT = 1 / 60;
const v = (value) => ({ value });
const KINDS = ['drop', 'run', 'cartwheel', 'streaks', 'column', 'smoke'];   // By a fighter's number
const STYLE_KIND = { boxing: 'drop', wrestling: 'drop', judo: 'drop', sumo: 'stomp', taekwondo: 'run', muaythai: 'run', capoeira: 'cartwheel', super: 'streaks', magic: 'column', ninjutsu: 'smoke' };
// Loads the wallpaper with the entrances on, Reduce motion off, and the real frame loop on a clock of its own
function start({ search = '?count=6&mode=ffa', properties = {}, ...more } = {}) {
  let next = null, t = 0;
  const listeners = {};
  const loaded = loadMain({
    search, entrance: true, properties: { reducemotion: v(false), ...properties },
    globals: { performance: { now: () => t }, requestAnimationFrame: (cb) => { next = cb; } },
    window: { addEventListener: (type, f) => (listeners[type] ||= []).push(f) },
    expose: 'window.__in = { wayOf, SECS, recordReplay, replay, get S() { return S; }, bgHash, lineInk, get worldH() { return worldH; }, get floorTop() { return floorTop; } };', ...more,
  });
  const fire = (type, e = {}) => { for (const f of listeners[type] || []) f({ button: 0, buttons: 1, pointerId: 1, timeStamp: t, ...e }); };
  return { ...loaded, IN: loaded.window.__in, fire, frame: (ms = 1000 / 60) => next(t += ms), set: (p) => loaded.window.wallpaperPropertyListener.applyUserProperties(p) };
}
// Steps the fight with everyone standing where the round put them, so that only the entrance moves them
function still(game, n = 1, each = () => {}) {
  for (let i = 0; i < n; i++) {
    for (const f of game.fighters) Object.assign(f, { cool: 9, retarget: 9, target: null, vx: 0, vz: 0 });
    game.update(DT);
    each(i);
  }
}
// The same fight with nobody choosing anything: each fighter's step does no more than let its time pass
const STAND = (src) => {
  const from = "case 'idle': this.updIdle(dt); break;";
  assert.ok(src.includes(from));
  return src.replace(from, () => "case 'idle': break;");
};
const off = (f) => Math.hypot(f.V.hip.x - f.W.hip.x, f.V.hip.y - f.W.hip.y);

for (const [name, search, properties, frames] of [
  ['six fighters, drawn frame by frame', '?count=6&mode=ffa', {}, true],
  ['main styles on ledges, with items', '?count=10&mode=ffa', { signaturestyles: v(true), platforms: v(true), items: v(true), movingplatforms: v(true) }, false],
  ['a ladder', '?count=5&mode=ffa', { roundrules: v('ladder') }, false],
  ['teams, with Reduce motion on', '?count=8&mode=teams', { reducemotion: v(true) }, false],
]) {
  test('a seed gives the same fight, step for step, with and without the entrance: ' + name, () => {
    const run = (entrance) => {
      const { game, context, frame } = start({ search: search + '&seed=7', properties, entrance, seed: 7 }), out = [];
      for (let i = 0; i < 1500; i++) {
        if (i % 300 === 299) game.newRound();
        if (frames) frame(); else game.update(DT);
        out.push(JSON.stringify([context.__seed, game.roundOver, game.stats,
          game.fighters.map((f) => [f.state, f.st, f.move?.id, f.x, f.z, f.alt, f.vx, f.va, f.rot, f.hp, f.facing, f.cool, f.pose, f.W]),
          game.shots.map((s) => [s.x, s.y]), game.items.map((it) => [it.kind, it.x, it.alt]), game.fx.length]));
      }
      return out;
    };
    const on = run(true), without = run(false);
    assert.equal(on.findIndex((s, i) => s !== without[i]), -1, 'the fights part');
  });
}

test('a fighter comes on as its main style does, and without one by its number', () => {
  const { game, set } = start({ search: '?count=12&mode=ffa', patch: STAND });
  game.update(DT);
  // One with no room to drop runs in, and none is that near to the top of this screen
  assert.deepEqual(Array.from(game.fighters, (f) => f.entrance.kind), [...KINDS, ...KINDS]);
  set({ signaturestyles: v(true), fightercount: v(10) });
  game.update(DT);
  for (const f of game.fighters) assert.equal(f.entrance.kind, STYLE_KIND[f.main], f.main);
  assert.equal(new Set(game.fighters.map((f) => f.main)).size, 10);
});

test('the other tests load a fight whose fighters make none', () => {
  const { game } = loadMain();
  assert.ok(game.fighters.every((f) => f.entrance === null));
});

test('each entrance starts out of sight, takes 0.5 to 0.8 s and ends where the fighter stands', () => {
  const { game, IN } = start({ patch: STAND });
  const seconds = {};
  for (const f of game.fighters) assert.equal(f.shown, 0, 'nobody is there before the first step');
  for (let i = 1; i <= 60; i++) {
    const before = game.fighters.map((f) => f.entrance);
    game.update(DT);
    game.fighters.forEach((f, k) => {
      if (i === 1) assert.ok(f.shown < 0.2, f.entrance.kind + ' is in sight at once: ' + f.shown);
      if (before[k] && !f.entrance) {
        seconds[before[k].kind] = i * DT;
        const last = IN.wayOf(before[k]);
        assert.ok(Math.hypot(last.x, last.y) < 2 && Math.abs(last.turn) < 0.05 && last.w < 0.05 && last.alpha > 0.9, before[k].kind + ' ends short of its place: ' + JSON.stringify(last));
      }
    });
  }
  assert.deepEqual(Object.keys(seconds).sort(), [...KINDS].sort());
  for (const [kind, s] of Object.entries(seconds)) assert.ok(s >= 0.5 && s <= 0.8, kind + ' takes ' + s + ' s');
  for (const f of game.fighters) { assert.equal(f.shown, 1); assert.ok(off(f) < 1); }
});

test('each comes the way its kind says: down, in from the nearer side, over once, or in its place', () => {
  const { game, IN } = start({ patch: STAND });
  const ways = game.fighters.map(() => []);
  for (let i = 0; i < 20; i++) { game.update(DT); game.fighters.forEach((f, k) => ways[k].push(IN.wayOf(f.entrance))); }
  const [drop, run, wheel, streaks, column, smoke] = ways, side = (f) => (f.x < game.worldW / 2 ? -1 : 1);
  assert.ok(drop[0].y < -200 && drop.every((w) => w.x === 0 && w.turn === 0));
  assert.ok(drop.every((w, i) => !i || w.y > drop[i - 1].y) && drop.at(-1).y - drop.at(-2).y > drop[1].y - drop[0].y, 'it falls faster and faster');
  for (const [w, f] of [[run, game.fighters[1]], [wheel, game.fighters[2]]]) {
    assert.ok(w[0].x * side(f) > 50, 'from the nearer side');
    assert.ok(w.every((o, i) => !i || Math.abs(o.x) < Math.abs(w[i - 1].x)));
    assert.equal(f.face, -side(f), 'it is seen to face the way it goes');
  }
  assert.ok(Math.abs(wheel[0].turn) > 6 && run.every((w) => w.turn === 0));
  for (const w of [streaks, column]) assert.ok(w.every((o) => o.x === 0 && o.y === 0 && o.turn === 0));
  assert.ok(smoke.every((w) => Math.abs(w.x) <= 26 && w.y === 0));
});

test('a body turned over goes round on its hands and feet, not through the floor or above it', () => {
  const { game } = start({ patch: STAND });
  for (let i = 0; i < 44; i++) {
    game.update(DT);
    const f = game.fighters[2], low = Math.max(...Object.entries(f.V).map(([k, p]) => p.y + (k === 'head' ? game.L.head : 0)));
    assert.ok(Math.abs(low - game.groundY(f.z)) < 1, 'step ' + i + ': its lowest point is ' + (low - game.groundY(f.z)).toFixed(1) + ' under the floor');
  }
});

test('with Reduce motion on bodies fade in where they stand', () => {
  const { game } = start({ patch: STAND, properties: { reducemotion: v(true) } });
  let last = 0;
  for (let i = 0; i < 29; i++) {
    game.update(DT);
    for (const f of game.fighters) { assert.equal(f.entrance.kind, 'fade'); assert.ok(off(f) < 3, 'it moves ' + off(f)); }
    assert.ok(game.fighters[0].shown > last && game.fighters[0].shown < 1);
    last = game.fighters[0].shown;
  }
});

test('one cut short at any time is where the game has it within 17 steps, in full', () => {
  for (const cause of ['hit', 'frozen', 'block', 'attack']) for (let at = 1; at < 36; at += 5) {
    const { game } = start({ patch: STAND });
    for (let i = 0; i < at; i++) game.update(DT);
    for (const f of game.fighters) {
      if (cause === 'attack') f.startMove(game.MOVES.find((m) => m.id === 'jab') ?? game.MOVES[0]);
      else { f.setState(cause); f.dur = 1; }
    }
    for (let i = 0; i < 17; i++) game.update(DT);
    for (const f of game.fighters) {
      assert.equal(f.entrance, null, cause + ' at step ' + at + ': ' + f.entrance?.kind);
      assert.equal(f.shown, 1);
    }
  }
});

test('a resize or other ledges in the middle of it end it, and a new round starts it again', () => {
  for (const change of [(w) => { w.window.innerWidth = 900; w.fire('resize'); }, (w) => w.set({ platforms: v(true) })]) {
    const w = start({ patch: STAND });
    for (let i = 0; i < 12; i++) w.game.update(DT);
    assert.ok(w.game.fighters.every((f) => f.entrance) && off(w.game.fighters[0]) > 50);
    change(w);
    for (const f of w.game.fighters) { assert.equal(f.entrance, null); assert.equal(f.shown, 1); assert.ok(off(f) < 4, 'drawn ' + off(f) + ' off'); }
    w.set({ fightercount: v(4) });
    w.game.update(DT);
    assert.ok(w.game.fighters.every((f) => f.entrance?.kind));
  }
});

test('ledges that come with the settings before the first step leave the entrance to be made', () => {
  const { game } = start({ patch: STAND, properties: { platforms: v(true) } });
  game.update(DT);
  assert.ok(game.fighters.every((f) => f.entrance?.kind));
});

test('under a ledge, or near the top of the screen, one that would drop runs in', () => {
  const { game } = start({ patch: STAND, search: '?count=7&mode=ffa', properties: { platforms: v(true) } });
  const [under, , , , , , clear] = game.fighters, [l, r] = [game.platforms[0], game.platforms[1]];
  Object.assign(under, { x: l.x0 - 20, z: 60 }); Object.assign(clear, { x: (l.x1 + r.x0) / 2, z: 60 });
  game.platforms.splice(2);   // The middle one
  game.update(DT);
  assert.equal(under.entrance.kind, 'run');
  assert.equal(clear.entrance.kind, 'drop');
  const small = start({ patch: STAND, width: 720, height: 1280, properties: { figurescale: v(200) } }).game;
  small.fighters[0].z = 10;
  small.update(DT);
  assert.equal(small.fighters[0].entrance.kind, 'run');
});

test('one that walks under a ledge as it drops comes down in front of it, not through it', () => {
  const { game } = start({ patch: STAND, properties: { platforms: v(true) } });
  const f = game.fighters[0], [ledge] = game.platforms;
  game.platforms.splice(1);
  Object.assign(f, { x: ledge.x1 + 130, z: 0 });
  for (let i = 0; i < 24; i++) {
    f.x -= 8;
    game.update(DT);
    const up = f.W.hip.y - f.V.hip.y, feet = Math.max(f.V.fF.y, f.V.fB.y);
    assert.equal(f.entrance.kind, 'drop');
    assert.ok(up > -25, 'step ' + i + ': sunk ' + -up);   // It is bent at the knees at most
    if (f.x < ledge.x1) assert.ok(feet > ledge.y + 50, 'step ' + i + ': over the ledge, its feet at ' + (feet - ledge.y));
  }
});

test('out of sight, a fighter has nothing of its entrance drawn either', () => {
  const { ctx, calls } = painter();
  const { game } = start({ patch: STAND, ctx, search: '?count=5&mode=ffa' });
  for (let i = 0; i < 12; i++) game.update(DT);
  const n = () => { calls.length = 0; game.render(); return calls.length; }, seen = n(), f = game.fighters[4];
  f.invis = true;
  const hidden = n();
  f.entrance = null;
  assert.equal(n(), hidden);
  assert.ok(seen > hidden + 10);
});

test('how far off each starts: no farther than the wall it is near, or the ledge over it, lets it', () => {
  // A fighter of each kind at x, z, and from how far it comes
  const from = (kind, x, z, properties = {}) => {
    const { game } = start({ patch: STAND, properties });
    const f = game.fighters[Math.max(0, KINDS.indexOf(kind))];
    if (kind === 'stomp') f.main = 'sumo';
    Object.assign(f, { x: x < 0 ? game.worldW + x : x, z });
    game.platforms.splice(1);
    game.update(DT);
    return [f.entrance.kind, f.entrance.dir, Math.round(f.entrance.far * 10) / 10];
  };
  assert.deepEqual(from('run', 50, 60), ['run', 1, 66]);
  assert.deepEqual(from('cartwheel', -60, 60), ['cartwheel', -1, 76]);
  assert.deepEqual(from('run', 400, 60), ['run', 1, 260]);
  assert.deepEqual(from('cartwheel', -400, 60), ['cartwheel', -1, 190]);
  // The left ledge ends at 307.2, 60 over the back of the floor. Only a drop minds it
  const ledges = { platforms: v(true) };
  assert.deepEqual(from('smoke', 200, 60, ledges).slice(0, 1), ['smoke']);
  assert.deepEqual(from('drop', 200, 60, { ...ledges, reducemotion: v(true) }).slice(0, 1), ['fade']);
  for (const kind of ['drop', 'stomp']) {
    assert.deepEqual(from(kind, 200, 115, ledges), [kind, 1, 70]);
    assert.deepEqual(from(kind, 200, 104, ledges), ['run', 1, 216]);
    assert.deepEqual(from(kind, 372.2, 60, ledges), ['run', 1, 260]);   // 20 farther off than counts in full, for 40 more
    assert.deepEqual(from(kind, 392.2, 60, ledges), [kind, 1, 95]);
  }
});

test('between two steps the fade is drawn on the way', () => {
  const { ctx, calls } = painter();
  const { frame } = start({ patch: STAND, ctx, properties: { reducemotion: v(true), fighternames: v('Ann') } });
  const seen = [];
  frame();
  for (let i = 0; i < 30; i++) { calls.length = 0; frame(1000 / 120); seen.push(calls.find((c) => c.k === 'fillText').alpha); }
  for (let i = 3; i < 30; i++) assert.ok(seen[i] > seen[i - 1] + 0.005 && seen[i] < seen[i - 1] + 0.03, 'frame ' + i + ': ' + seen[i - 1] + ' then ' + seen[i]);
});

test('a body knocked out in its entrance stays its ragdoll as the ledges change', () => {
  const { game, set } = start({ patch: STAND });
  for (let i = 0; i < 10; i++) game.update(DT);
  const f = game.fighters[0];
  f.ko(0, 0); game.update(DT);
  assert.ok(f.entrance);
  const drawn = f.V;
  set({ platforms: v(true) });
  assert.equal(f.V, drawn);
  assert.equal(f.entrance, null);
});

test('those who wait at the sides make none, then or as they step in', () => {
  for (const rules of ['ladder', 'tournament']) {
    const { game } = start({ patch: STAND, properties: { roundrules: v(rules) } });
    game.update(DT);
    for (const f of game.fighters) {
      assert.equal(!!f.entrance, f.state !== 'wait', rules + ' #' + f.id + ' ' + f.state);
      assert.equal(f.state === 'wait' ? f.shown : 1, 1);
    }
    assert.equal(game.fighters.filter((f) => f.entrance).length, 2);
    if (rules === 'ladder') {
      game.fighters.find((f) => f.state === 'idle').ko(0, 0);
      still(game, 2);
      assert.equal(game.fighters.filter((f) => f.alive && f.state !== 'wait').length, 2);
      assert.ok(game.fighters.filter((f) => f.state === 'idle').filter((f) => f.entrance).length <= 1, 'the one who steps in makes one');
    }
  }
});

test('a round started while paused stands there in full, as no step brings it on (#351)', () => {
  const w = start({ patch: STAND });
  w.frame(); w.window.wallpaperPropertyListener.setPaused(true);
  w.set({ fightercount: v(4) });
  w.frame();
  for (const f of w.game.fighters) { assert.equal(f.shown, 1); assert.ok(off(f) < 3); }
  w.window.wallpaperPropertyListener.setPaused(false);
  w.set({ fightercount: v(5) });
  w.frame(); w.frame();
  assert.ok(w.game.fighters.every((f) => f.entrance?.kind));
});

test('a knockout replay keeps the entrance of the steps it recorded, and a new round drops it', () => {
  const { game, IN } = start({ patch: STAND });
  game.update(DT); IN.recordReplay();
  const then = game.fighters[0].entrance;
  still(game, 50);
  assert.equal(game.fighters[0].entrance, null);
  const shot = IN.replay.buf[0].fighters[0];
  assert.deepEqual(shot.entrance, then);
  assert.ok(shot.shown < 0.2 && shot.V.hip.y < shot.W.hip.y + 1);
  game.newRound();
  assert.equal(IN.replay.buf.length, 0);
});

// Every call that paints, with the alpha it paints at, between two fighters: what the body, its shadow, its name,
// its bar and its head gear are drawn at
function painter() {
  const calls = [], state = { globalAlpha: 1, fillStyle: '', strokeStyle: '' };
  const ctx = new Proxy(state, {
    get: (o, k) => (k in o ? o[k] : (...a) => { if (['fill', 'stroke', 'fillRect', 'fillText', 'ellipse', 'arc', 'drawImage'].includes(k)) calls.push({ k, a, alpha: o.globalAlpha, fill: o.fillStyle, stroke: o.strokeStyle }); return { addColorStop() {}, width: 30 }; }),
    set: (o, k, val) => { o[k] = val; return true; },
  });
  return { ctx, calls };
}
test('name, health bar, shadow and body fade in and move with the entrance', () => {
  const { ctx, calls } = painter();
  const { game } = start({ patch: STAND, search: '?count=2&mode=ffa', ctx, properties: { fighternames: v('Ann, Bo'), headgear: v(true) } });
  const look = () => { calls.length = 0; game.render(); return { name: calls.find((c) => c.k === 'fillText' && c.a[0] === 'Ann'), shadow: calls.find((c) => c.k === 'ellipse' && Math.abs(c.a[2] / c.a[3] - 5.6) < 0.01) }; };
  game.update(DT);
  const first = look();
  for (let i = 0; i < 9; i++) game.update(DT);
  const falling = look(), up = game.fighters[0].W.head.y - game.fighters[0].V.head.y;
  for (let i = 0; i < 50; i++) game.update(DT);
  const there = look();
  assert.ok(up > 100);
  assert.ok(first.name.alpha < 0.2 && falling.name.alpha > 0.8 && there.name.alpha > 0.84);
  assert.ok(there.name.a[2] - falling.name.a[2] > up - 12, 'the name comes down with the head');
  assert.ok(falling.shadow.a[2] < there.shadow.a[2] * 0.7, 'the shadow is small while it is high up');
  assert.ok(first.shadow.alpha < there.shadow.alpha * 0.4);
});

test('the speed lines of a dash and the smear of a strike fade in with the body', () => {
  const { ctx, calls } = painter();
  const { game, IN } = start({ patch: STAND, search: '?count=2&mode=ffa', ctx, properties: { showhealth: v(false) } });
  const f = game.fighters[0], near = (got, want) => got.forEach((a, i) => assert.ok(Math.abs(a - want[i]) < 1e-9, a + ' for ' + want[i]));
  game.fighters[1].invis = true;
  for (let i = 0; i < 4; i++) game.update(DT);
  Object.assign(f, { dash: 1, vx: 500, smear: [{ ex: 0, ey: 0, rx: 0, ry: 9 }, { ex: 30, ey: 0, rx: 30, ry: 9 }] });
  const look = () => {
    calls.length = 0; game.render();
    const k = Math.floor(f.time * 30), lines = Array.from({ length: 5 }, (_, i) => (0.2 + IN.bgHash(f.id * 97 + k * 7 + i) * 0.25) * f.shown);
    const at = calls.findIndex((c) => c.k === 'stroke' && Math.abs(c.alpha - lines[0]) < 1e-9);
    assert.ok(at >= 0, 'no speed line at ' + lines[0]);
    near(calls.slice(at, at + 5).map((c) => c.alpha), lines);
    assert.equal(calls[at + 5].k, 'fill');
    near([calls[at + 5].alpha], [0.35 * f.shown]);
  };
  assert.ok(f.shown > 0.2 && f.shown < 0.8);
  look();
  f.entrance = null;
  assert.equal(f.shown, 1);
  look();
});

test('the health bar lies full over the rest of its length, over the head, and fades in with the body', () => {
  const { ctx, calls } = painter();
  const { game } = start({ patch: STAND, search: '?count=2&mode=ffa', ctx, properties: { backgroundcolor: v('0.94 0.92 0.86') } });
  const f = game.fighters[0];
  game.fighters[1].invis = true;
  for (let i = 0; i < 4; i++) game.update(DT);
  const bar = (share) => {
    f.hp = f.maxHp * share; calls.length = 0; game.render();
    const rects = calls.filter((c) => c.k === 'fillRect' && c.a[3] === 2.5), [rest, full] = rects;
    assert.equal(rects.length, 2);
    assert.deepEqual([rest.a[2], full.a[2]], [26, 26 * Math.min(1, share)]);
    assert.deepEqual(full.a.slice(0, 2), rest.a.slice(0, 2));
    assert.ok(full.a[1] < f.V.head.y - 8 && full.a[1] > f.V.head.y - 40, 'not over the head');
    assert.ok(Math.abs(rest.alpha - 0.25 * f.shown) < 1e-9 && Math.abs(full.alpha - 0.9 * f.shown) < 1e-9);
    assert.notEqual(full.fill, rest.fill);
  };
  assert.ok(f.shown < 0.8);
  bar(0.5);
  bar(2);   // No longer than full
  f.entrance = null;
  bar(0.5);
});

test('a shadow is in the Line color, and as small as a thrown body is high', () => {
  const { ctx, calls } = painter();
  const { game, IN, set } = start({ patch: STAND, search: '?count=2&mode=ffa', ctx, properties: { showhealth: v(false), backgroundcolor: v('0.94 0.92 0.86'), linecolor: v('0.1 0.1 0.12') } });
  const f = game.fighters[0];
  game.fighters[1].invis = true;
  for (let i = 0; i < 60; i++) game.update(DT);
  assert.equal(f.entrance, null);
  const shadow = () => { calls.length = 0; game.render(); const at = calls.findIndex((c) => c.k === 'ellipse' && Math.abs(c.a[2] / c.a[3] - 5.6) < 0.01); return { width: calls[at].a[2], fill: calls[at + 1].fill }; };
  const ground = IN.floorTop + f.z, wide = (h) => 14 * (1 - h / 300);
  const thrown = (up, alt) => { Object.assign(f, { state: 'thrown', alt, th: { hx: f.x, hy: ground - 14 - up } }); return shadow(); };
  assert.ok(Math.abs(thrown(90, 0).width - wide(90)) < 1e-6);
  assert.ok(Math.abs(thrown(30, 0).width - wide(30)) < 1e-6);
  assert.ok(Math.abs(thrown(-10, 40).width - wide(40)) < 1e-6, 'lower than where it lands');
  set({ backgroundtheme: v('daynight') });
  assert.equal(shadow().fill, IN.lineInk(0.12));
});

test('what goes with each entrance is drawn with it, fades when it is cut short, and is gone with it', () => {
  const draw = (id, steps, cut, properties = {}) => {
    const { ctx, calls } = painter();
    const { game } = start({ patch: STAND, ctx, properties: { showhealth: v(false), ...properties } });
    for (let i = 0; i < steps; i++) game.update(DT);
    const count = () => { calls.length = 0; game.render(); return calls.length; };
    const f = game.fighters[id], all = count(), e = f.entrance;
    f.entrance = e && { ...e, kind: 'fade' };
    const bare = count();
    if (cut) { f.entrance = { ...e, cut: { left: 0.5, secs: 0.1, x: 0, y: 0, turn: 0, alpha: 1, w: 0 } }; const k = count(); return [all - bare, k - bare]; }
    return all - bare;
  };
  for (const [id, steps] of [[0, 30], [1, 15], [3, 15], [4, 15], [5, 15]]) assert.ok(draw(id, steps) > 4, KINDS[id] + ' draws nothing of its own');
  assert.equal(draw(0, 20), 0, 'dust before it has landed');
  for (let id = 0; id < 6; id++) { assert.equal(draw(id, 50), 0, KINDS[id] + ' leaves something'); assert.equal(draw(id, 20, false, { reducemotion: v(true) }), 0); }
});

// Ten fighters, one of each main style, and so each kind of entrance, who choose nothing; and a pointer that takes hold
// of them (#1157)
function startTen({ properties = {}, ...more } = {}) {
  const loaded = start({ search: '?count=10&mode=ffa&seed=7', patch: STAND, properties: { signaturestyles: v(true), dragthrow: v(true), ...properties }, ...more });
  const point = (type, p) => loaded.fire(type, { clientX: p.x * loaded.IN.S, clientY: p.y * loaded.IN.S });
  return { ...loaded, point, step: (n = 1) => { for (let i = 0; i < n; i++) loaded.game.update(DT); } };
}
test('one knocked onto the floor at any step of its entrance stays where it is drawn in that step (#1156)', () => {
  // Beside a ledge too, which leaves less room over the place it lies at
  const { game, step } = startTen({ properties: { platforms: v(true) } }), [ledge] = game.platforms;
  for (let at = 1; at <= 44; at++) for (const dir of [-1, 1]) {
    game.newRound();
    if (dir < 0) game.fighters.forEach((f, k) => { f.x = ledge.x1 + 46 + 5 * (k % 5); f.z = 60; });
    step(at);
    const was = game.fighters.map(drawn), coming = game.fighters.map((f) => !!f.entrance);
    for (const f of game.fighters) f.launch(dir * 320, -400);
    step();
    game.fighters.forEach((f, k) => {
      assert.equal(f.state, 'down');
      const d = farthest(was[k], drawn(f));
      if (coming[k]) assert.ok(d < 40, '#' + k + ' at step ' + at + ': its drawn body moves ' + d.toFixed(1));
    });
  }
});

test('cut short, at its very end too, it takes its time back, never from farther off than it was (#1159)', () => {
  const { game, step, IN } = startTen();
  game.fighters.forEach((f, k) => {
    game.newRound();
    const g = game.fighters[k];
    do step(); while (g.entrance.t < IN.SECS[g.entrance.kind] - 1.5 * DT);
    g.setState('hit'); g.dur = 1;
    step(4);   // Of the 0.08 s, 4.8 steps, it takes at least
    assert.ok(g.entrance?.cut, 'of ' + g.main + ' nothing is left after 4 steps');
    step(2);
    assert.equal(g.entrance, null, g.main);
  });
  // Knocked down beside a ledge, over which it has less room, it cannot keep to its way in the step that cuts it short
  const ledges = startTen({ properties: { platforms: v(true) } }), [ledge] = ledges.game.platforms;
  for (let out = 40; out < 90; out += 4) for (let at = 1; at < 24; at += 2) {
    ledges.game.newRound();
    for (const f of ledges.game.fighters) { f.x = ledge.x1 + out; f.z = 60; }
    ledges.step(at);
    for (const f of ledges.game.fighters) f.launch(-320, -400);
    ledges.step();
    for (const f of ledges.game.fighters) assert.ok(!f.entrance || f.entrance.cut.left <= 1, f.main + ' ' + out + ' from the ledge at step ' + at + ': ' + f.entrance?.cut.left + ' of its way is left');
  }
});

test('an entrance cut from where the body is drawn leaves its hip there, in the middle of a way back too (#1159)', () => {
  const { game, step, IN: { cutHere } } = startTen({ expose: 'window.__in = { cutHere };' });
  for (const at of [2, 8, 14, 20, 26, 32]) for (const back of [0, 2]) {
    game.newRound();
    step(at);
    if (back) { for (const f of game.fighters) { f.setState('hit'); f.dur = 1; } step(back); }
    for (const f of game.fighters) {
      if (!f.entrance) continue;
      const was = f.V.hip;
      cutHere(f);
      const { hip } = f.viewJoints();
      assert.ok(Math.hypot(hip.x - was.x, hip.y - was.y) < 1e-6, f.main + ' at step ' + at + ': its hip moves ' + (hip.x - was.x) + ', ' + (hip.y - was.y));
    }
  }
});

test('the way back of a body knocked out, or out of sight, waits for nothing (#1159)', () => {
  for (const [what, go] of [
    ['knocked out', (f, i) => { if (!i) f.ko(600, -500); }],
    ['out of sight', (f, i) => { if (!i) { f.setState('hit'); f.dur = 1; f.invis = true; } f.x += i % 2 ? -200 : 200; }],
  ]) for (const at of [2, 8, 14, 20]) {
    const { game, step } = startTen();
    step(at);
    for (let i = 0; i < 17; i++) { for (const f of game.fighters) go(f, i); step(); }
    for (const f of game.fighters) assert.equal(f.entrance, null, f.main + ' ' + what + ' at step ' + at + ': ' + f.entrance?.cut?.left + ' of its way is left');
  }
});

test('each kind cut short at any step is painted with no negative radius or alpha to its end (#1157)', () => {
  const { game, step } = startTen();
  for (let at = 1; at <= 46; at++) {
    game.newRound();
    step(at);
    for (const f of game.fighters) { f.setState('hit'); f.dur = 1; }
    for (let i = 0; i < 20; i++) { step(); assert.doesNotThrow(() => game.render(), 'cut at step ' + at + ', ' + i + ' steps on'); }
    assert.ok(game.fighters.every((f) => !f.entrance));
  }
});

test('one that acts in the very step its entrance ends is drawn in full, with Reduce motion on too (#1161)', () => {
  for (const reduce of [true, false]) {
    const { game, step, IN } = startTen({ properties: { reducemotion: v(reduce) } });
    game.fighters.forEach((_, k) => {
      game.newRound();
      const f = game.fighters[k];
      step(20);
      const { kind } = f.entrance;
      f.entrance = { ...f.entrance, t: IN.SECS[kind] - 1e-9 };   // As the sum of its steps leaves it at times: one more goes past the end
      f.setState('hit'); f.dur = 1;
      for (let i = 0; i < 8; i++) {
        step();
        assert.ok(Math.abs(f.shown - 1) < 1e-9, kind + ', ' + i + ' steps on: drawn at ' + f.shown);
        assert.doesNotThrow(() => game.render(), kind);
      }
    });
  }
});

test('the tests\' canvas refuses what a browser\'s does', () => {
  const c = loadMain({ canvas: { width: 0, height: 0, style: {}, getContext: stubContext } }).canvas.getContext('2d');
  c.arc(0, 0, 0, 0, 1); c.ellipse(0, 0, 0, 0, 0, 0, 1); c.globalAlpha = 0; c.globalAlpha = 1;
  assert.throws(() => c.arc(0, 0, -1, 0, 1), /negative radius/);
  assert.throws(() => c.ellipse(0, 0, -1, 1, 0, 0, 1), /negative radius/);
  assert.throws(() => c.ellipse(0, 0, 1, -1, 0, 0, 1), /negative radius/);
  for (const a of [-0.01, 1.01, NaN]) assert.throws(() => { c.globalAlpha = a; }, /globalAlpha/);
});

test('a frame covers the last one in full, whatever alpha that left (#1157)', () => {
  const state = { globalAlpha: 0.02 }, covers = [];
  const ctx = new Proxy(state, {
    get: (o, k) => (k === 'fillRect' ? () => covers.push(o.globalAlpha) : k in o ? o[k] : () => ({ addColorStop() {} })),
    set: (o, k, val) => { o[k] = val; return true; },
  });
  const { game } = startTen({ ctx });
  state.globalAlpha = 0.02; covers.length = 0;
  game.render();
  assert.equal(covers[0], 1);
});

test('streaks and column go with a body that walks, the dust stays where it landed, the smoke where it was (#1157)', () => {
  const { game } = startTen(), at = new Map();
  const first = new Map(game.fighters.map((f) => [f, f.x]));
  for (let i = 1; i <= 40; i++) {
    for (const f of game.fighters) { f.x += f.x < game.worldW / 2 ? 1 : -1; f.z = 60 + i / 4; }
    game.update(DT);
    for (const f of game.fighters) {
      const e = f.entrance;
      if (!e) continue;
      const here = [f.x, game.groundY(f.z)];
      if (e.kind === 'streaks' || e.kind === 'column') assert.deepEqual([e.x, e.y], here, e.kind);
      if (e.kind === 'drop' || e.kind === 'stomp') {
        if (e.t - DT < 0.4) at.set(f, here);
        assert.deepEqual([e.x, e.y], at.get(f), e.kind + ' at ' + e.t);
      }
      if (e.kind === 'smoke') assert.ok(Math.abs(e.x - first.get(f)) < 6, 'the smoke went along');
    }
  }
  assert.equal(at.size, 4);
});

// Where the hip, the head and the shoulders are drawn
const drawn = (f) => ['hip', 'head', 'sh'].map((k) => ({ ...f.V[k] }));
const farthest = (A, B) => Math.max(...A.map((p, i) => Math.hypot(p.x - B[i].x, p.y - B[i].y)));
for (const [name, options] of [['on the floor', {}], ['with ledges', { properties: { platforms: v(true) } }], ['twice the size, in a low window', { properties: { figurescale: v(200) }, height: 540 }]])
  test('a body taken in its entrance hangs from the pointer where it was taken, ' + name + ' (#1157)', () => {
    const w = startTen(options), { game } = w;
    for (const at of [3, 8, 14, 20, 26, 32, 38]) for (let k = 0; k < 10; k++) for (const cut of [false, true]) {
      game.newRound();
      w.step(at);
      const f = game.fighters[k];
      for (const o of game.fighters) if (o !== f) o.hp = 0;   // So that the pointer takes f
      if (cut) { f.setState('hit'); f.dur = 1; w.step(); }
      if (!f.entrance) continue;
      const kind = f.entrance.kind, was = drawn(f), hand = { ...f.V.hip }, why = kind + ' at step ' + at + (cut ? ', cut short' : '');
      w.point('pointerdown', hand);
      assert.equal(f.state, 'grabbed', why);
      assert.equal(f.entrance, null, why);
      const jolt = farthest(was, drawn(f));
      assert.ok(jolt < 40, why + ': it jumps ' + jolt.toFixed(1) + ' as it is taken');
      let last = drawn(f);
      for (let i = 0; i < 60; i++) {
        w.step();
        const now = drawn(f), d = farthest(last, now) - Math.hypot(f.vx, f.va) * DT;
        assert.ok(d < 40, why + ': it jumps ' + d.toFixed(1) + ' in step ' + i);
        for (const k of ['hip', 'head', 'sh']) assert.ok(f.W[k].x > -1 && f.W[k].x < game.worldW + 1 && f.W[k].y > 0, why + ': its ' + k + ' is out of the picture at step ' + i);
        last = now;
      }
      // Near a wall it hangs clear of it by the length of the torso, as any body held there does
      const x = Math.min(Math.max(hand.x, game.L.torso), game.worldW - game.L.torso);
      const near = Math.min(...Object.values(f.V).map((p) => Math.hypot(p.x - x, p.y - hand.y)));
      assert.ok(near < 24, why + ': it hangs ' + near.toFixed(0) + ' from the pointer');
      w.point('pointerup', hand);
    }
  });
