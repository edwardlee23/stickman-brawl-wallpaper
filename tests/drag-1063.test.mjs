// Drag to throw (issue #1063): the pointer takes hold of a fighter, drags it at a limited speed inside the
// walls, over the surfaces and under the top, and throws or drops it. No hold outlives its round, a pause, the
// setting or its time, and no throw takes health.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60, MOST = 1100;
const v = o => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]));
const EXPOSE = 'window.__in = { get hold() { return hold; }, get roundOver() { return roundOver; }, setFreeze, setSlowmoT, startReplay, replay, props, sparks, catchAlt, maxAlt, HAND_MOST, flungHits, get flung() { return flung; }, get S() { return S; }, get worldH() { return worldH; } };';

// Two fighters on the floor well apart, both held off from acting, and a pointer in world units. frame(ms) runs
// the main loop, step() one step of the fight alone
function load({ count = 2, search = '', properties = {}, still = true, ...o } = {}) {
  const listeners = {};
  let next, now = 1000;
  const { game, window } = loadMain({
    search: '?count=' + count + '&mode=ffa' + search, look: false, expose: EXPOSE, properties: v({ dragthrow: true, ...properties }),
    window: { addEventListener(type, fn) { (listeners[type] ??= []).push(fn); } },
    globals: { performance: { now: () => now }, requestAnimationFrame: cb => { next = cb; } }, ...o,
  });
  const fire = (type, e = {}) => { for (const fn of listeners[type] ?? []) fn(e); };
  const point = (type, x, y, e = {}) => fire(type, { clientX: x * window.__in.S, clientY: y * window.__in.S, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, timeStamp: now, ...e });
  const [a, b] = game.fighters;
  if (still) game.fighters.forEach((f, i) => Object.assign(f, { x: 200 + i * 400, z: 60, alt: 0, facing: 1, cool: 99, retarget: 99, dur: 0 }));
  for (const f of game.fighters) f.W = f.joints();
  const chest = f => ({ x: (f.W.sh.x + f.W.hip.x) / 2, y: (f.W.sh.y + f.W.hip.y) / 2 });
  return { game, window, a, b, fire, point, chest, in: window.__in, we: window.wallpaperPropertyListener,
    press: (f, e) => point('pointerdown', chest(f).x, chest(f).y, e),
    step: (n = 1) => { for (let i = 0; i < n; i++) game.update(DT); },
    frame: (ms = 1000 / 60) => next(now += ms) };
}
const snap = f => JSON.stringify([f.state, f.st, f.x, f.z, f.alt, f.vx, f.va, f.hp, f.W]);

test('with the setting off, no pointer event changes a seeded fight (#1063)', () => {
  const run = mouse => {
    const w = load({ count: 6, still: false, properties: { dragthrow: false } }), seen = [];
    for (let i = 0; i < 600; i++) {
      if (mouse) {
        const f = w.game.fighters[i % 6];
        if (f.W) w.point(['pointerdown', 'pointermove', 'pointermove', 'pointerup', 'pointercancel', 'pointerout'][i % 6], f.x, w.chest(f).y);
        if (i % 50 === 0) w.fire('blur');
      }
      w.step();
      seen.push(w.game.fighters.map(snap).join());
    }
    return seen;
  };
  assert.deepEqual(run(true), run(false));
});

test('a press on a fighter or close to it takes the nearest one, and a press on nobody none (#1063)', () => {
  const w = load(), c = w.chest(w.a);
  w.point('pointerdown', c.x + 60, c.y);
  assert.equal(w.in.hold, null, 'too far away');
  const h = w.a.W.head;
  w.point('pointerdown', h.x, h.y - 23);
  assert.equal(w.a.state, 'grabbed');
  w.point('pointerup', h.x, h.y);
  // Two within reach: the nearer, wherever it is in the list
  for (const [i, j] of [[0, 1], [1, 0]]) {
    const q = load(), near = q.game.fighters[i], far = q.game.fighters[j];
    near.x = 300; far.x = 318;
    for (const f of [near, far]) f.W = f.joints();
    q.point('pointerdown', near.W.head.x, near.W.head.y);
    assert.deepEqual([near.state, far.state], ['grabbed', 'idle']);
  }
});

test('a fighter unseen, knocked out, out of health or waiting for its turn is not taken, nor one by another button (#1063)', () => {
  const none = (what, set, e) => { const w = load(); set(w.a, w); w.press(w.a, e); assert.equal(w.in.hold, null, what); };
  none('unseen', f => { f.invis = true; });
  none('out of health', f => { f.hp = 0; });
  none('waiting', f => f.setState('wait'));
  none('the right button', () => {}, { button: 2 });
  none('the setting off', (f, w) => w.we.applyUserProperties(v({ dragthrow: false })));
  // Knocked out, also with health left, as by a ring-out
  for (const hp of [0, 40]) {
    const w = load({ count: 3 });
    w.a.hp = hp; w.a.ko(0, 0);
    w.press(w.a);
    assert.equal(w.in.hold, null, 'knocked out');
  }
  // Before the first step nobody has joints to take hold of
  const w = load(), c = w.chest(w.a);
  w.a.W = null;
  w.point('pointerdown', c.x, c.y);
  assert.equal(w.in.hold, null, 'not placed yet');
  const q = load();
  q.a.hp = 1; q.press(q.a);
  assert.equal(q.a.state, 'grabbed', 'one point of health is enough');
});

test('the chest of a fighter held by it comes to the pointer and stays there, at no more than the limit (#1063)', () => {
  const w = load();
  w.press(w.a); w.step();
  w.point('pointermove', 600, 150);
  let x = w.chest(w.a).x;
  for (let i = 0; i < 90; i++) {
    w.step();
    assert.ok(Math.hypot(w.a.vx, w.a.va) <= MOST + 1e-6, 'dragged at ' + Math.hypot(w.a.vx, w.a.va));
    assert.ok(w.chest(w.a).x - x < MOST * DT + 12, 'moved ' + (w.chest(w.a).x - x) + ' in a step');
    x = w.chest(w.a).x;
    if (i === 5) assert.ok(w.a.vx > MOST * 0.7 && w.a.rot > 0.1, 'it goes at full speed, its legs trailing');
  }
  const c = w.chest(w.a);
  assert.ok(Math.hypot(c.x - 600, c.y - 150) < 3, 'the chest is at ' + c.x + ', ' + c.y);
  assert.ok(Math.abs(w.a.rot) < 0.05, 'it hangs upright');
});

test('a held fighter stays inside the walls, above the floor and under the top (#1063)', () => {
  const w = load({ height: 1080, width: 1920 });
  w.press(w.a);
  for (const [x, y] of [[0, 300], [0, 0], [w.game.worldW, 0], [w.game.worldW, w.in.worldH], [0, w.in.worldH]]) {
    w.point('pointermove', x, y);
    w.in.hold.left = 9;
    for (let i = 0; i < 80; i++) {
      w.step();
      for (const [k, j] of Object.entries(w.a.W)) {
        const r = k === 'head' ? w.game.L.head : 0;
        if (k === 'head' || k === 'hip') assert.ok(j.x >= -0.01 && j.x <= w.game.worldW + 0.01, k + ' at x ' + j.x);
        assert.ok(j.y + r <= w.game.groundY(60) + 0.01, k + ' under the floor');
        if (k === 'head') assert.ok(j.y >= r, 'head over the top');
      }
    }
    assert.equal(w.a.state, 'grabbed');
  }
  // Pressed to the floor it stands still, and rises with the pointer at once
  assert.ok(Math.abs(w.a.va) < 1e-6, 'it is still, at ' + w.a.va);
  const y = w.chest(w.a).y;
  w.point('pointermove', 100, y - 30);
  w.step(3);
  assert.ok(w.chest(w.a).y < y - 3, 'it rose ' + (y - w.chest(w.a).y));
});

test('nobody can hit or goes for a held fighter, and the king is no exception (#1063)', () => {
  for (const rules of ['normal', 'king', 'ladder']) {
    const w = load({ count: rules === 'normal' ? 2 : 3, properties: { roundrules: rules } });
    const a = w.game.fighters.find(f => (rules === 'king' ? f.king : f.state !== 'wait')), rest = w.game.fighters.filter(f => f !== a);
    for (const f of rest) f.target = a;
    w.press(a);
    assert.equal(a.hittable, false);
    w.step(3);
    for (const f of rest) if (f.state !== 'wait') assert.notEqual(f.target, a, rules);
    if (rules === 'ladder') assert.equal(w.game.pickTarget(rest.find(f => f.state !== 'wait')), null);
    w.fire('blur');
    assert.equal(w.game.pickTarget(rest.find(f => f.state !== 'wait')) === a, true, rules + ': let go, it is a target again');
  }
});

test('let go in a flick it flies at the speed it was dragged at, in every direction no faster than the limit, unhurt (#1063)', () => {
  const w = load(), hp = w.a.hp;
  w.press(w.a);
  w.point('pointermove', 330, 200);
  w.step(4);
  const { vx, va } = w.a;
  w.point('pointerup', 330, 200);
  assert.deepEqual([w.a.state, w.a.vx, w.a.va], ['launched', vx, va]);
  assert.ok(vx > 300 && va > 100 && Math.hypot(vx, va) <= MOST + 1e-6, vx + ', ' + va);
  // Up again it may act in the same step (#1066)
  const lying = ['launched', 'splat', 'fall', 'down', 'getup'];
  for (let i = 0; i < 600 && lying.includes(w.a.state); i++) { Object.assign(w.b, { x: 30, cool: 9 }); w.step(); }   // The other one kept away: it would strike the body in the air
  assert.ok(!lying.includes(w.a.state), 'it is back on its feet, not ' + w.a.state);
  assert.deepEqual([w.a.hp, w.a.hurtBy], [hp, null]);
  assert.ok(w.a.hittable);
});

test('let go when it hardly moves it drops onto its feet, or stands where it was set down (#1063)', () => {
  const w = load();
  w.press(w.a); w.point('pointermove', 300, 200); w.step(60);
  const c = w.chest(w.a);
  w.point('pointerup', 300, 200);
  assert.equal(w.a.state, 'air');
  assert.ok(Math.hypot(w.chest(w.a).x - c.x, w.chest(w.a).y - c.y) < 12, 'it does not jump');
  for (let i = 0; i < 90 && w.a.state !== 'idle'; i++) { w.step(); assert.ok(['air', 'idle'].includes(w.a.state), w.a.state); }
  assert.deepEqual([w.a.state, w.a.alt], ['idle', 0]);
  w.press(w.a); w.point('pointermove', w.a.x, w.in.worldH); w.step(30);
  w.point('pointerup', w.a.x, w.in.worldH);
  assert.ok(w.a.alt < 3, 'let go ' + w.a.alt + ' above the floor');
  w.step(5);
  assert.deepEqual([w.a.state, w.a.alt], ['idle', 0]);
});

test('thrown at a wall it splats against it, and thrown through a crate it breaks it (#1063)', () => {
  const w = load({ properties: { props: true } });
  w.in.props.length = 0;
  w.press(w.a); w.point('pointermove', w.a.x + 400, 200); w.step(12);
  w.point('pointerup', 0, 0);
  w.a.vx = 1000; w.b.z = 0; w.b.x = 100;
  let splat = false;
  for (let i = 0; i < 90; i++) { w.step(); splat ||= w.a.state === 'splat'; }
  assert.ok(splat, 'no splat');
  const q = load({ properties: { props: true } });
  const p = q.in.props[0];
  q.in.props.length = 1;
  Object.assign(q.a, { x: p.x - 60, z: p.z }); q.b.x = p.x < 480 ? 800 : 100; q.a.W = q.a.joints();
  q.press(q.a); q.point('pointermove', p.x + 200, q.chest(q.a).y); q.step(3); q.point('pointerup', 0, 0);
  assert.equal(q.a.state, 'launched');
  q.step(20);
  assert.equal(q.in.props.length, 0, 'the crate stands');
});

test('a fighter the thrown body flies into is knocked back once, and nobody is hurt (#1063)', () => {
  const w = load({ count: 3 }), [a, b, c] = w.game.fighters;
  Object.assign(b, { x: 330 }); Object.assign(c, { x: 330, z: 100 });   // c stands farther than 30 in front of the way
  for (const f of [b, c]) f.W = f.joints();
  const hp = w.game.fighters.map(f => f.hp);
  w.press(a); w.point('pointermove', 700, w.chest(a).y - 20); w.step(3);
  w.point('pointerup', 700, w.chest(a).y - 20);
  assert.equal(b.state, 'idle');
  const { vx } = a;
  let blows = 0;
  const blow = b.blow;
  b.blow = function (x, y) { blows++; assert.ok(x > 0 && y > 0 && x < vx); blow.call(this, x, y); };
  for (let i = 0; i < 20; i++) { w.step(); c.x = a.x; }
  assert.equal(blows, 1);
  assert.notEqual(c.state, 'launched');
  assert.ok(a.vx < vx, 'the blow takes some of the flight');
  assert.deepEqual([...w.game.fighters].map(f => f.hp), [...hp]);
  assert.deepEqual([...w.game.fighters].map(f => f.hurtBy), [null, null, null]);
});

test('a held body passes by the others, and one that tumbles for another reason knocks nobody over (#1063)', () => {
  const w = load();
  w.press(w.a); w.point('pointermove', w.b.x, w.chest(w.b).y); w.step(40);
  assert.equal(w.b.state, 'idle');
  const q = load();
  q.b.x = 260;
  q.a.launch(900, 60); q.step(12);
  assert.ok(q.a.x > 280);
  assert.equal(q.b.state, 'idle');
});

// Every end of a hold: what it does, given the fixture with a held high up and still
const ENDS = {
  'a release': w => w.point('pointerup', 300, 200),
  'a cancelled pointer': w => w.point('pointercancel', 300, 200),
  'the pointer going out of the window': w => w.point('pointerout', 300, 200, { relatedTarget: null }),
  'a mouse dragged past the left edge': w => w.point('pointermove', -1, 200),
  'a mouse dragged past the right edge': w => w.point('pointermove', w.game.worldW + 1, 200),
  'a mouse dragged past the top': w => w.point('pointermove', 300, -1),
  'a mouse dragged past the bottom': w => w.point('pointermove', 300, w.in.worldH + 1),
  'a move with no button down': w => w.point('pointermove', 300, 200, { buttons: 0 }),
  'the window losing the focus': w => w.fire('blur'),
  'five seconds': w => { for (let i = 0; i < 300 - 61; i++) { assert.equal(w.a.state, 'grabbed', 'after ' + i); w.step(); } w.step(2); },
  'a pause': w => { w.we.setPaused(true); assert.equal(w.in.hold, null, 'held on in the pause'); w.we.setPaused(false); },
  'the setting turned off': w => w.we.applyUserProperties(v({ dragthrow: false })),
  'the end of the round': w => { w.b.hp = 0; w.b.ko(0, 0); w.step(); assert.ok(w.in.roundOver); },
};
for (const [what, end] of Object.entries(ENDS)) {
  test('a hold ends with ' + what + ', and the fighter lands and can be hit (#1063)', () => {
    const w = load();
    w.press(w.a); w.point('pointermove', 300, 200); w.step(60);
    assert.equal(w.a.state, 'grabbed');
    end(w);
    assert.equal(w.in.hold, null);
    assert.equal(w.a.state, 'air');
    assert.ok(w.a.hittable);
    for (let i = 0; i < 90 && w.a.state !== 'idle'; i++) w.step();
    assert.equal(w.a.state, 'idle');
    w.point('pointermove', 500, 100); w.point('pointerup', 500, 100);
    assert.equal(w.a.state, 'idle', 'what the pointer does after it changes nothing');
  });
}

test('a move with no button down ends a hold only where the pointer has told of one before (#1085)', () => {
  const none = { buttons: 0 };
  const held = (...events) => { const w = load(); w.press(w.a, events[0]); for (const e of events.slice(1)) w.point('pointermove', 300, 200, e); return w; };
  // A host that passes the buttons on: the release went elsewhere, whether the press or only a move told of one
  assert.equal(held({}, none).in.hold, null);
  assert.equal(held(none, {}, none).in.hold, null);
  // One that does not: the body is dragged and thrown all the same, with buttons 0 or none at all
  for (const e of [none, { buttons: undefined }]) {
    const w = held(e, e, e);
    w.step(4);
    assert.equal(w.a.state, 'grabbed');
    w.point('pointerup', 300, 200, e);
    assert.deepEqual([w.a.state, w.in.hold], ['launched', null]);
  }
  for (const end of ['a cancelled pointer', 'the pointer going out of the window', 'the window losing the focus', 'five seconds']) {
    const w = held(none, none);
    w.step(60); ENDS[end](w);
    assert.equal(w.in.hold, null, end);
  }
  const out = held(none);
  out.point('pointermove', -1, 200, none);
  assert.equal(out.in.hold, null, 'past the edge');
});

test('the page leaves touch gestures to the wallpaper, so a drag by touch is not cancelled for a scroll (#1085)', () => {
  const html = readFileSync(new URL('../wallpaper/index.html', import.meta.url), 'utf8');
  assert.match(html, /html, body \{[^}]*touch-action: none;/);
});

test('a press and release with no movement between never throws, whatever is pressed, for how long and at any Speed (#1087)', () => {
  const from = {
    stand: () => {}, turned: f => { f.facing = -1; }, wall: f => { f.x = 12; }, 'far wall': (f, w) => { f.x = w.game.worldW - 12; },
    tumble: f => { f.alt = 60; f.launch(300, 100); f.rot = 3; }, 'tumble low': f => { f.launch(-300, 100); f.rot = 2.5; },
    lie: f => f.knockDown(1, 0.1), high: f => { f.alt = 900; f.setState('air'); },
  };
  // Each start, joint and Speed together, and each of them held for every number of frames
  const HELD = [1, 2, 3, 6, 12, 30];
  let n = 0;
  for (const speed of [25, 50, 100, 300]) for (const [what, set] of Object.entries(from)) for (const joint of ['head', 'hF', 'hip', 'fB']) {
    const frames = HELD[(n + Math.floor(n / 6)) % 6]; n++;
    const w = load({ properties: { gamespeed: speed } }), { a } = w;
    w.frame(); set(a, w); w.frame(); w.frame();
    const j = a.W[joint];
    w.point('pointerdown', j.x, j.y);
    const name = [what, joint, frames, speed + '%'].join(' ');
    assert.equal(a.state, 'grabbed', name);
    for (let i = 0; i < frames; i++) w.frame();
    w.point('pointerup', j.x, j.y);
    assert.equal(a.state, 'air', name);
  }
  const w = load(), { a } = w, { head } = a.W;
  w.point('pointerdown', head.x, head.y); w.step(3); w.point('pointerup', head.x, head.y);
  for (let i = 0; i < 90 && a.state !== 'idle'; i++) { w.step(); assert.ok(['air', 'idle'].includes(a.state), a.state); }
  assert.deepEqual([a.state, a.alt], ['idle', 0], 'it drops onto its feet');
});

test('a held body hangs from where it was taken: its chest keeps its distance from the pointer (#1087)', () => {
  for (const joint of ['head', 'hF', 'hip', 'fB']) {
    const w = load(), { a } = w, j = { ...a.W[joint] }, c = w.chest(a), hip = { ...a.W.hip };
    w.point('pointerdown', j.x, j.y);
    w.step(30);
    assert.ok(Math.abs(a.W.hip.x - hip.x) < 1e-6 && a.W.hip.y - hip.y < 1e-6 && hip.y - a.W.hip.y < 6, joint + ': pulled with the pointer still');   // Up by what its hanging legs need
    assert.deepEqual([a.vx, a.va], [0, 0], joint);
    w.point('pointermove', j.x + 150, j.y - 150);
    w.step(90);
    const d = w.chest(a);
    assert.ok(Math.hypot(d.x - c.x - 150, d.y - c.y + 150) < 6, joint + ': the chest is off by ' + (d.x - c.x - 150) + ', ' + (d.y - c.y + 150));
  }
  // At a wall and on the floor it stays inside them, whatever it is held by
  const w = load(), { a } = w, { head } = a.W;
  w.point('pointerdown', head.x, head.y);
  for (const x of [0, w.game.worldW]) {
    w.point('pointermove', x, w.in.worldH); w.in.hold.left = 9; w.step(200);
    for (const [k, j] of Object.entries(a.W)) assert.ok(j.x >= 0 && j.x <= w.game.worldW && j.y <= w.game.groundY(a.z) + 0.01, k + ' at ' + j.x + ', ' + j.y);
    assert.deepEqual([Math.abs(a.vx) < 1, Math.abs(a.va) < 1], [true, true], 'it is at rest');
  }
});

// On a portrait screen the side ledges are shorter than a lying body at these sizes, and catch no held one
test('held still anywhere in portrait at a large figure size, a body is at the pointer and at rest (#1086)', () => {
  // A third of the columns at each size and every other row, other ones from size to size and column to column
  for (const [i, scale] of [150, 160, 175, 185, 200].entries()) for (let gx = 1 + i % 3; gx < 16; gx += 3) {
    const w = load({ width: 1080, height: 1920, properties: { platforms: true, figurescale: scale } }), { a, b, game } = w;
    a.x = b.x = game.worldW / 2; a.W = a.joints();
    const top = game.groundY(a.z) - w.in.maxAlt(a.z) - 14;   // The highest its hip goes
    w.press(a);
    for (let gy = 1 + (gx + i) % 2 * 2; gy < 28; gy += 4) {
      const X = game.worldW * gx / 16, Y = w.in.worldH * gy / 28, at = [scale, X.toFixed(0), Y.toFixed(0)].join(' ');
      // Up the middle and down onto the place, as a hand would bring it there
      for (const [x, y] of [[game.worldW / 2, 20], [X, 20], [X, Y]]) { w.point('pointermove', x, y); w.in.hold.left = 9; w.step(x === X && y === Y ? 120 : 25); }
      const y = a.W.hip.y, c = w.chest(a);
      let least = y, most = y;
      for (let i = 0; i < 30; i++) { w.step(); least = Math.min(least, a.W.hip.y); most = Math.max(most, a.W.hip.y); }
      assert.ok(most - least < 0.5 && Math.hypot(a.vx, a.va) < 5, at + ': it moves by ' + (most - least));
      // Its nearest place: clear of the walls, under the top, and standing on what is under it
      const x = Math.min(Math.max(X, game.L.torso), game.worldW - game.L.torso), feet = Math.max(a.W.fF.y, a.W.fB.y);
      const under = game.groundY(a.z) - w.in.catchAlt(a.x, a.z, game.groundY(a.z) - a.alt);
      assert.ok(Math.abs(c.x - x) < 6, at + ': the chest is at x ' + c.x);
      assert.ok(Math.abs(c.y - Y) < 6 || (c.y > Y && Math.abs(y - top) < 1) || (c.y < Y && under - feet < 6), at + ': the chest is at y ' + c.y);
    }
  }
});

test('a hold ends as a new round starts, and nobody can be taken while the banner shows (#1063)', () => {
  const w = load();
  w.press(w.a); w.step(2);
  w.game.newRound(); w.step();
  assert.equal(w.in.hold, null);
  assert.ok(w.game.fighters.every(f => f.state !== 'grabbed'));
  const [a, b] = w.game.fighters;
  b.hp = 0; b.ko(0, 0); w.step();
  w.press(a);
  assert.equal(w.in.hold, null);
  assert.equal(a.alive, true);
});

test('a hold is over before a knockout replay starts, and none starts in it (#1063)', () => {
  const w = load({ properties: { knockoutreplay: true } });
  w.frame(); w.press(w.a); w.point('pointermove', 300, 200);
  for (let i = 0; i < 30; i++) w.frame();
  w.b.hp = 0; w.b.ko(0, 0);
  w.frame(); w.frame();
  assert.deepEqual([w.in.replay.phase, w.in.hold], ['tail', null]);
  for (let i = 0; i < 60 && w.in.replay.phase !== 'play'; i++) w.frame();
  assert.equal(w.in.replay.phase, 'play');
  w.press(w.a);
  assert.equal(w.in.hold, null);
});

test('the events of another pointer leave a hold alone (#1063)', () => {
  const w = load();
  w.press(w.a); w.point('pointermove', 300, 200, { pointerId: 2 }); w.point('pointerup', 300, 200, { pointerId: 2 });
  w.point('pointerout', 300, 200, { relatedTarget: {} });   // From one thing in the window to another
  assert.equal(w.a.state, 'grabbed');
  assert.notEqual(w.in.hold.at.x, 300);
  w.press(w.b, { pointerId: 2 });
  assert.equal(w.b.state, 'idle', 'one at a time');
});

test('five seconds of a hold are real seconds, at any Speed and in slow motion (#1063)', () => {
  for (const speed of [25, 300]) for (const slow of [false, true]) {
    const w = load({ properties: { gamespeed: speed } });
    w.frame(); w.press(w.a); w.point('pointermove', 300, 200);
    let n = 0;
    while (w.in.hold && n < 1000) { if (slow) w.in.setSlowmoT(0); w.frame(); n++; }
    assert.ok(Math.abs(n - 300) <= 1, n + ' frames at ' + speed + '%');
  }
});

test('the limits are the same in a hit stop, in slow motion and at 300% Speed (#1063)', () => {
  const far = { x: 900, y: 150 };
  const fastest = (properties, each = () => {}) => {
    const w = load({ properties });
    w.frame(); w.press(w.a); w.point('pointermove', far.x, far.y);
    let most = 0;
    for (let i = 0; i < 40; i++) {
      each(w); const x = w.a.x, t = w.a.time;
      w.frame();
      most = Math.max(most, Math.hypot(w.a.vx, w.a.va));
      assert.ok(w.a.x - x <= MOST * (w.a.time - t) + 1e-6, 'moved ' + (w.a.x - x) + ' in ' + (w.a.time - t));
    }
    w.point('pointerup', far.x, far.y);
    return most;
  };
  for (const most of [fastest({}), fastest({ gamespeed: 300 }), fastest({ gamespeed: 25 }), fastest({}, w => w.in.setSlowmoT(0))]) assert.ok(Math.abs(most - MOST) < 1, 'fastest ' + most);
  // The pointer goes far away in a hit stop: the body stays, and then follows at the same pace
  const w = load();
  w.frame(); w.press(w.a); w.frame();
  w.in.setFreeze(0.2);
  const x = w.a.x;
  w.point('pointermove', far.x, far.y);
  for (let i = 0; i < 10; i++) w.frame();
  assert.equal(w.a.x, x);
  for (let i = 0; i < 5; i++) w.frame();
  assert.ok(w.a.x > x && w.a.x - x <= 5 * MOST * DT + 1);
});

test('with Click to blast on, a press on a body grabs and any other blasts, but not the one held (#1063)', () => {
  const w = load({ properties: { clickblast: true } });
  w.press(w.a);
  assert.deepEqual([w.a.state, w.game.fx.length], ['grabbed', 0]);
  const c = w.chest(w.a);
  w.point('pointerdown', c.x + 50, c.y, { pointerId: 2 });
  assert.equal(w.a.state, 'grabbed');
  assert.ok(w.game.fx.length > 0, 'the other press blasts');
  const q = load({ properties: { clickblast: true } }), d = q.chest(q.a);
  q.point('pointerdown', d.x + 50, d.y);
  assert.equal(q.a.state, 'launched');
  // A body knocked out lies where it is, whichever the press is
  const r = load({ count: 3, properties: { clickblast: true } });
  r.a.ko(0, 0);
  r.press(r.a);
  assert.deepEqual([r.a.state, r.in.hold], ['ko', null]);
  assert.ok(r.game.fx.length > 0, 'the press blasts');
});

test('taken from a tumble, a fall, a lie, the ice, a wall, a dash or a throw, the body does not jump (#1063)', () => {
  const from = {
    tumble: f => { f.alt = 100; f.launch(300, 300); }, fall: f => f.knockDown(1, 0.3),
    lie: f => { f.knockDown(1, 0.1); }, ice: f => { f.setState('frozen'); f.dur = 2; },
    dash: f => { Object.assign(f, { dash: 0.3, trailOn: true, evade: 0.2, aura: 1, vx: 500, vz: 40 }); },
    throw: (f, w) => { Object.assign(w.b, { x: f.x + 20, move: w.game.MOVE_BY.hipthrow ?? w.game.MOVES.find(m => m.grab === 'over') }); w.b.applyGrab(f); w.b.move = null; w.b.x = 900; },
  };
  for (const [what, set] of Object.entries(from)) {
    const w = load(), { a } = w;
    w.step(); set(a, w); w.step(what === 'lie' ? 20 : 8);
    const hp = a.hp, { rot } = a, J = Object.fromEntries(Object.entries(a.W).map(([k, j]) => [k, { ...j }]));
    w.press(a);
    assert.equal(a.state, 'grabbed', what);
    for (const k of ['hip', 'sh', 'head']) assert.ok(Math.hypot(a.W[k].x - J[k].x, a.W[k].y - J[k].y) < (what === 'lie' ? 9 : 2), what + ': ' + k + ' jumped');   // One lying flat is lifted by as much as the floor's hold of a hung hip
    const own = a.joints().hip;
    if (what !== 'lie') assert.ok(Math.hypot(own.x - J.hip.x, own.y - J.hip.y) < 2, what + ': it is held elsewhere');   // From the floor it is eased up
    assert.ok(Math.abs(Math.sin((a.rot - rot) / 2)) < 1e-9 && Math.abs(a.rot) <= Math.PI, what + ': turned from ' + rot + ' to ' + a.rot);
    assert.deepEqual([a.dash, a.trailOn, a.evade, a.aura, a.th, a.juggle, a.hp], [0, false, 0, 0, null, 0, hp], what);
    assert.deepEqual([a.vx, a.va, a.vz], [0, 0, 0], what);
    w.point('pointermove', 400, 200); w.step(60);
    assert.ok(Math.abs(a.rot) < 0.1, what + ': it hangs at ' + a.rot);
  }
});

test('a held body comes to rest on a ledge, passes one from below, and does not fall through it when let go (#1063)', () => {
  const w = load({ properties: { platforms: true } }), p = w.game.platforms[0], x = (p.x0 + p.x1) / 2;
  w.b.x = 900;
  w.press(w.a); w.point('pointermove', x, p.y - 80); w.step(60);
  assert.ok(w.chest(w.a).y < p.y, 'it went up through the ledge');
  w.point('pointermove', x, w.in.worldH); w.step(60);
  for (const j of Object.values(w.a.W)) assert.ok(j.y <= p.y + 1, 'through the ledge at ' + j.y);
  w.point('pointerup', x, w.in.worldH);
  w.step(5);
  assert.deepEqual([w.a.state, w.game.groundY(w.a.z) - w.a.alt], ['idle', p.y]);
  // Slammed down onto it, it lands on it
  w.press(w.a); w.point('pointermove', x, p.y - 100); w.step(40);
  w.point('pointermove', x, w.in.worldH); w.step(2);
  w.point('pointerup', x, w.in.worldH);
  assert.equal(w.a.state, 'launched');
  for (let i = 0; i < 40; i++) { w.step(); assert.ok(w.game.groundY(w.a.z) - w.a.alt <= p.y + 0.01, 'it fell through'); }
});

// ---- Numbers a viewer would see change ----
test('the pose, the turn and the pace of a dragged body (#1063)', () => {
  const w = load(), { a } = w;
  const near = (name, want) => {
    const got = [a.x, a.alt, a.vx, a.va, a.rot, ...['t', 'aF', 'eF', 'aB', 'eB', 'lF', 'kF', 'lB', 'kB'].map(k => a.pose[k])];
    got.forEach((n, i) => assert.ok(Math.abs(n - want[i]) < (i < 4 ? 0.5 : 0.008), name + ': ' + i + ' is ' + n + ', not ' + want[i]));
  };
  w.press(a); w.point('pointermove', 420, 180);
  w.step(4);
  near('flying up', [258.02, 64.52, 864.86, 679.72, 0.53, 0.08, 0.16, 0.83, -0.49, 1.13, -0.15, -0.42, -0.71, -0.33]);
  w.step(12);
  near('slowing down', [409.01, 183.19, 268.59, 211.1, 0.39, 0.05, -0.14, 0.34, -0.89, 0.4, -0.26, -0.49, -0.71, -0.39]);
  w.step(28);
  near('hanging still', [417.96, 190.22, 0, 0, 0, 0.05, 0.4, 0.3, -0.35, 0.35, 0.3, -0.5, -0.15, -0.4]);
  w.point('pointermove', 420, 330); w.step(4);
  near('going down', [417.96, 116.89, 0, -1100, 0, 0.05, 1.58, 0.3, -1.53, 0.35, 0.3, -0.5, -0.15, -0.4]);
});

test('a press 24 from a joint takes hold, one farther does not, and 250 is the least speed of a throw (#1063)', () => {
  for (const [d, state] of [[23.9, 'grabbed'], [24.1, 'idle']]) {
    const w = load(), h = w.a.W.head;
    w.point('pointerdown', h.x, h.y - d);
    assert.equal(w.a.state, state, d + ' away');
  }
  for (const [vx, va, state] of [[250, 0, 'launched'], [0, -250, 'launched'], [180, 180, 'launched'], [249, 0, 'air'], [0, 249, 'air']]) {
    const w = load();
    w.press(w.a); w.point('pointermove', 300, 200); w.step(60);
    Object.assign(w.a, { vx, va });
    w.fire('blur');
    assert.equal(w.a.state, state, vx + ', ' + va);
  }
});

test('whom a thrown body knocks over: within 30 in depth, touched, at 250 or faster, and how hard (#1063)', () => {
  const thrown = (set = {}, speed = 800) => {
    const w = load(), { a, b } = w;
    w.press(a); w.point('pointermove', 300, 250); w.step(60);
    Object.assign(a, { x: 300, vx: 800, va: 0 }); w.fire('blur');
    Object.assign(b, { x: 300, alt: 120, ...set });
    a.W = a.joints(); b.W = b.joints();
    a.vx = speed; a.va = 0;
    w.game.fx.length = 0;
    w.in.flungHits();
    return { ...w, hit: b.state === 'launched' };
  };
  const { a, b, hit, game } = thrown();
  assert.ok(hit);
  assert.deepEqual([a.vx, b.vx, b.va].map(Math.round), [480, 560, 180]);
  assert.ok(game.fx.length > 0, 'nothing shows the blow');
  for (const [set, want] of [[{ z: 90 }, true], [{ z: 91 }, false], [{ z: 30 }, true], [{ z: 29 }, false], [{ x: 380 }, false], [{ invis: true }, false]]) assert.equal(thrown(set).hit, want, JSON.stringify(set));
  // How near: a hair more than the body's own thickness away from the thrown one's
  const w = thrown({ x: 800 }), reach = [];
  for (let x = 300; x < 360; x++) if (thrown({ x }).hit) reach.push(x);
  assert.deepEqual([w.hit, reach.at(-1)], [false, 325]);
  assert.deepEqual([thrown({}, 250).hit, thrown({}, 249).hit], [true, false]);
});

test('a throw ends as the body lands, and it knocks nobody over in a tumble of another cause after it (#1063)', () => {
  const w = load();
  w.press(w.a); w.point('pointermove', 330, 200); w.step(4); w.point('pointerup', 330, 200);
  assert.equal(w.in.flung.length, 1);
  for (let i = 0; i < 600 && w.a.state !== 'idle'; i++) w.step();
  assert.equal(w.in.flung.length, 0);
});

test('one taken from the ice breaks it, and those after it look for another at once (#1063)', () => {
  const w = load({ count: 3 }), [a, b, c] = w.game.fighters;
  a.setState('frozen'); a.dur = 2; b.target = a; c.target = b;
  const n = w.in.sparks.length;
  w.press(a);
  assert.equal(w.in.sparks.length, n + 12);
  w.step();
  assert.equal(b.target, c, 'the one after it looks for another');
  assert.equal(c.target, b, 'the other one keeps its target');
  const q = load();
  q.press(q.a);
  assert.equal(q.in.sparks.length, 0, 'no ice, no splinters');
});

// A shot of the held one that lands after the press makes a substitution go for it, for up to 3 s
test('one that gets the held fighter as its target after the press chooses again at once (#1114)', () => {
  for (const alt of [0, 120]) {
    const w = load({ count: 3 }), [a, b, c] = w.game.fighters;
    w.press(a);
    b.setState(alt ? 'air' : 'idle'); b.alt = alt; b.target = a; b.retarget = 2;
    w.step();
    assert.equal(b.state, alt ? 'air' : 'idle');
    assert.equal(b.target, c, 'at altitude ' + alt);
  }
});

test('in a Tournament too nobody goes for the one held (#1063)', () => {
  const w = load({ count: 4, properties: { roundrules: 'tournament' } });
  const [a, b] = w.game.fighters.filter(f => f.state !== 'wait');
  assert.equal(w.game.pickTarget(b), a);
  a.W = a.joints(); w.press(a);
  assert.equal(w.game.pickTarget(b), null);
});

test('taken with its hip in a wall, over the top or under the floor, it hangs inside them (#1063)', () => {
  const at = hip => { const w = load(); Object.assign(w.a.W.hip, hip); w.point('pointerdown', w.a.W.head.x, w.a.W.head.y); return w.a; };
  assert.ok(at({ x: 1 }).x > 10);
  assert.ok(at({ y: -200 }).alt < 400);
  assert.equal(at({ y: 2000 }).alt, 0);
  // Let go at once, one taken as it lies stands up: its feet are on the floor, not under it
  const w = load(), { a } = w;
  a.knockDown(1, 0.1); w.step(20);
  w.press(a); w.point('pointerup', 0, 0);
  assert.deepEqual([a.state, a.alt], ['air', 0]);
  for (const [k, j] of Object.entries(a.W)) assert.ok(j.y <= w.game.groundY(a.z) + 0.01, k + ' at ' + j.y);
});

test('a hold ends on the step its time is up, and a throw is over with its round (#1063)', () => {
  const w = load();
  w.press(w.a); w.in.hold.left = DT; w.step();
  assert.equal(w.in.hold, null);
  const q = load();
  q.press(q.a); q.point('pointermove', 330, 200); q.step(4); q.point('pointerup', 330, 200);
  const old = q.a.W;
  q.game.newRound();
  const [n] = q.game.fighters;
  Object.assign(n, { x: old.hip.x, z: q.a.z, alt: q.a.alt, W: old });
  q.in.flungHits();
  assert.notEqual(n.state, 'launched');
  assert.equal(q.in.flung.length, 0);
});

test('a ledge shorter than a lying body catches no body held by its hip, and a longer one does (#1063)', () => {
  const w = load({ properties: { platforms: true } }), p = w.game.platforms[0], up = w.game.groundY(60) - p.y;
  const at = () => w.in.catchAlt(p.x0 + 5, 60, p.y - 10);
  assert.equal(at(), up);
  p.x1 = p.x0 + 20;
  assert.equal(at(), 0);
  assert.equal(w.in.catchAlt(p.x0 - 50, 60, p.y - 10), 0, 'beside it is the floor');
});
