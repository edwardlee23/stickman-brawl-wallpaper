// scripts/record-settings.mjs starts a clip at an event (#466) and, with --check, replays each
// GIF and lists what its shows field names that did not happen. The browser side runs in the
// recorder; these checks cover the parts that decide what to wait for and what is missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { exposeFighters, fixedClock, pageQuery, FPS } from '../scripts/record-demo.mjs';
import { startEvent, firstEvent, startFrameAt, setUpPage, watchClip, shortfall, parseArgs } from '../scripts/record-settings.mjs';
import { SHOTS } from '../scripts/settings-shots.mjs';

// A stand-in for the page: each step drops the next of drops (an item kind, or null for none)
// and runs the fighters' updates
function page(drops, fighters = []) {
  const items = [], fx = [];
  return { __stickmanBrawl: { items, fx }, __fighters: () => fighters,
    __step() { const k = drops.shift(); if (k) items.push({ kind: k }); } };
}
const frameOf = (ev, drops) => firstEvent([ev, 10], page(drops));

test('an item shot that names a kind waits for that kind, not for the first drop (#466)', () => {
  const ev = startEvent({ item: { kind: 'boomerang', lead: 0.3 } });
  assert.deepEqual(ev, { name: 'boomerang item', lead: 0.3, kind: 'boomerang' });
  assert.equal(frameOf(ev, [null, 'staff', null, 'boomerang']), 3);
  assert.equal(frameOf(ev, ['staff', 'heart']), -1);
});

test('an item shot given in seconds still waits for the first drop of any kind', () => {
  const ev = startEvent({ item: 0.5 });
  assert.deepEqual(ev, { name: 'item', lead: 0.5 });
  assert.equal(frameOf(ev, [null, 'heart', 'boomerang']), 1);
  assert.equal(frameOf(ev, []), -1);
  assert.equal(startEvent({ skip: 2 }), null);
  const ko = startEvent({ ko: 1 });
  assert.deepEqual(ko, { name: 'ko', lead: 1, ko: true });
  const f = { alive: true };
  const win = page([]);
  win.__fighters = () => [f];
  const step = win.__step; let n = 0;
  win.__step = () => { step(); if (++n === 4) f.alive = false; };
  assert.equal(firstEvent([ko, 10], win), 3);
});

test('the check lists each event a clip names that did not happen (#466)', () => {
  const seen = { moves: ['fireball', 'ice'], fx: ['focus'], drops: ['staff'], pickups: ['staff'], launched: 0, ko: false };
  assert.deepEqual(shortfall({ moves: ['fireball', 'lightning', 'ice', 'shield'], fx: ['bolt'] }, seen),
    ['no lightning move', 'no shield move', 'no bolt fx']);
  assert.deepEqual(shortfall({ item: 'boomerang' }, seen), ['no boomerang drops', 'no boomerang picked up']);
  assert.deepEqual(shortfall({ launched: 1 }, seen), ['0 fighters launched by the pointer, not at least 1']);
  assert.deepEqual(shortfall({ ko: true }, seen), ['no knockout']);
  assert.deepEqual(shortfall({ replay: true }, seen), ['no replay']);
  assert.deepEqual(shortfall({ hops: 2 }, { hops: 1 }), ['1 hops from ledge to ledge, not at least 2']);
  assert.deepEqual(shortfall({ hops: 2 }, { hops: 2 }), []);
  assert.deepEqual(shortfall({ drift: ['x', 'y'] }, { drift: ['y'] }), ['no ledge drifts on x with a fighter on it']);
  assert.deepEqual(shortfall({ drift: ['x', 'y'] }, { drift: ['y', 'x'] }), []);
  assert.deepEqual(shortfall({ moves: ['ice'], fx: ['focus'], item: 'staff' }, seen), []);
  assert.deepEqual(shortfall(undefined, seen), []);
});

test('the clip watcher notes what starts in the clip, not what was there before it', () => {
  const f = { alive: true, state: 'attack', move: { id: 'jab' }, held: null };
  const win = page([null, 'boomerang']);
  const step = win.__step; let n = 0;
  win.__step = () => {
    step(); n++;
    if (n === 1) { f.move = { id: 'fireball' }; win.__stickmanBrawl.fx.push({ type: 'flash' }); }
    if (n === 2) f.held = { kind: 'boomerang' };
  };
  win.__fighters = () => [f];
  win.__stickmanBrawl.fx.push({ type: 'focus' });
  assert.deepEqual(watchClip([3, []], win),
    { moves: ['fireball'], fx: ['flash'], drops: ['boomerang'], pickups: ['boomerang'], launched: 0, ko: false, replay: false, hops: 0, drift: [] });
});

test('the clip watcher leaves out a move under way, an item held and one lying there since before the clip (#969)', () => {
  const f = { alive: true, state: 'attack', move: { id: 'jab' }, held: { kind: 'staff' } };
  const win = page([], [f]);
  win.__stickmanBrawl.items.push({ kind: 'heart' });
  const seen = watchClip([3, []], win);
  assert.deepEqual([seen.moves, seen.pickups, seen.drops], [[], [], []]);
});

test('the clip watcher notes a knockout in the clip, not one before it (#508)', () => {
  // Down before the clip and still down: no knockout in the clip
  const down = { alive: false, state: 'down', move: null, held: null };
  const before = page([]);
  before.__fighters = () => [down];
  assert.equal(watchClip([3, []], before).ko, false);
  // Standing when the clip starts, knocked out in it
  const f = { alive: true, state: 'idle', move: null, held: null };
  const during = page([]);
  const step = during.__step; let n = 0;
  during.__step = () => { step(); if (++n === 2) f.alive = false; };
  during.__fighters = () => [down, f];
  assert.equal(watchClip([3, []], during).ko, true);
});

test('the clip watcher counts the times a fighter goes from one ledge to another, not to the floor or up from it (#857)', () => {
  // Heights over the floor and places along it: two ledges, 100 and 200 up; null is in the air
  const A = [100, 50], B = [200, 250], FLOOR = [0, 150];
  const hops = path => {
    const f = { alive: true, state: 'idle', z: 0, aloft: () => air }, win = page([], [f]);
    let air = false;
    const go = at => { air = !at; if (at) [f.alt, f.x] = at; };
    Object.assign(win.__stickmanBrawl, { groundY: () => 500, platforms: [{ x0: 0, x1: 100, y: 400 }, { x0: 200, x1: 300, y: 300 }] });
    go(path.shift());
    win.__step = () => go(path.shift());
    return watchClip([path.length, []], win).hops;
  };
  assert.equal(hops([A, null, null, B, B, null, A]), 2);
  assert.equal(hops([FLOOR, null, A, null, FLOOR, null, B]), 0);
  assert.equal(hops([A, null, A]), 0);
});

test('the clip watcher notes the axes a ledge drifts on far enough to see with a fighter on it (#1148)', () => {
  // One ledge, moved by step on its axis each frame, and a fighter that rides it in the frames rides(i) says
  const axes = (axis, step, rides = () => true, each = () => {}) => {
    const p = { x0: 100, x1: 300, y: 400, ox: 0, oy: 0, drift: { axis } };
    const f = { alive: true, state: 'idle', z: 0, aloft: () => false }, win = page([], [f]);
    Object.assign(win.__stickmanBrawl, { groundY: () => 500, platforms: [p] });
    const place = i => { f.x = p.x0 + 50; f.alt = rides(i) ? 500 - p.y : 0; };
    let n = 0;
    place(0);
    win.__step = () => {
      n++;
      if (axis === 'x') { p.x0 += step; p.x1 += step; p.ox += step; } else { p.y += step; p.oy += step; }
      each(n, p);
      place(n);
    };
    return watchClip([40, []], win).drift;
  };
  assert.deepEqual(axes('x', 0.9), ['x']);
  assert.deepEqual(axes('x', -0.9), ['x']);
  assert.deepEqual(axes('y', -0.9), ['y']);
  assert.deepEqual(axes('y', 0.1), [], 'too little to see');
  assert.deepEqual(axes('x', 0.9, () => false), [], 'nobody on it');
  assert.deepEqual(axes('x', 0.9, i => i < 10), [], 'its rider left before it had gone far');
  // A new round puts the ledge back where it is laid out and deals it a new drift: that jump is no drift
  assert.deepEqual(axes('x', 0.5, undefined, (i, p) => { if (i === 30) { p.x0 -= 100; p.x1 -= 100; p.ox -= 100; p.drift = { axis: 'x' }; } }), []);
});

test('--check reports the moving-platforms picture with a seed whose ledges go only up and down (#1148)', () => {
  const shot = SHOTS.find(s => s.name === 'moving-platforms');
  const missing = seed => {
    const { window } = loadMain({
      search: pageQuery(shot.query + '&sound=0', seed), random: null,
      prelude: fixedClock() + '\nglobalThis.requestAnimationFrame = cb => window.requestAnimationFrame(cb);',
      globals: { performance: { now: () => 0 } }, patch: exposeFighters,
    });
    setUpPage([shot.props, false, FPS], window);
    for (let i = 0, n = startFrameAt(shot, null); i < n; i++) window.__step();
    return shortfall(shot.shows, watchClip([shot.secs * FPS, []], window));
  };
  assert.deepEqual(missing(shot.seed), []);
  assert.ok(missing(5).includes('no ledge drifts on x with a fighter on it'));
});

test('--check takes the same picture names as a recording', () => {
  assert.deepEqual(parseArgs(['--check', 'items']).check, true);
  assert.deepEqual(parseArgs(['--check', 'items']).shots.map(s => s.name), ['items']);
  assert.deepEqual(parseArgs(['items']).check, false);
  assert.throws(() => parseArgs(['--check', 'nothing']), /No picture named nothing/);
});
