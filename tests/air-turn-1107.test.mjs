// Whatever launches or throws a body in the air takes it on from the way it is turned (#1107): a dropkicker hit in
// mid-air, level, stood up in 5 steps as it flew back, and a tumbling body reaped there stood up before it fell
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

// A world of two fighters with no will of their own, and place(), which puts them fresh in the middle of it, a facing dir
function world({ scale = 100, dir = 1 } = {}) {
  const { game } = loadMain({ random: 0.5, properties: { figurescale: { value: scale } } });
  const w = { game, dir };
  w.step = () => {
    for (const f of game.fighters) { f.cool = 99; f.retarget = 99; f.nextMove = null; f.standoff = 0; if (f.state === 'idle') f.vx = f.vz = 0; }
    game.update(DT);
  };
  w.run = (seconds, done) => {
    for (let t = 0; t < seconds; t += DT) { w.step(); if (done()) return true; }
    return false;
  };
  w.place = () => {
    game.newRound();
    const [a, e] = game.fighters;
    [a, e].forEach((f, i) => Object.assign(f, { x: game.worldW / 2 + (i ? 80 * dir : 0), z: 60, alt: 0, facing: i ? -dir : dir, target: i ? a : e, state: 'idle', vx: 0, vz: 0, va: 0, hp: 1000, ease: null, drawn: null }));
    a.checkHit = e.checkHit = () => null;   // Only what a test lands, lands
    Object.assign(w, { a, e });
    for (let i = 0; i < 6; i++) w.step();
    return w;
  };
  return w.place();
}

// How a comes to be in the air: in each strike that leaves the floor, halfway through its active time, or tumbling at a turn
const leap = (id, again) => w => {
  const { a, game } = w;
  a.startMove(game.MOVE_BY[id], true);
  const m = again ? a.move.again : a.move;
  assert.ok(w.run(1, () => a.move === m && a.st >= m.wind + m.act * 0.3));
};
const tumble = rot => w => {
  const { a } = w;
  a.alt = 90; a.launch(-w.dir * 100, 150); a.rotV = 0;
  for (let i = 0; i < 12; i++) w.step();
  Object.assign(a, { rot: rot - a.pose.t, va: 60, ease: null, drawn: null });
  w.step();
};
const STARTS = Object.fromEntries([
  ...world().game.MOVES.filter(m => m.hop).flatMap(m => [[m.id, leap(m.id)], ...(m.again ? [[m.id + ' again', leap(m.id, true)]] : [])]),
  ...[-2.4, -1.2, 1.2, 2.4].map(rot => ['tumbling at ' + rot, tumble(rot)]),
]);

// What gets it there: each kind of hit, from in front and from behind, a blast, ice and what breaks it, and each throw
const hit = (id, o, side = -1) => ({ game, a, e, dir }) => a.takeHit({ facing: side * dir, owner: e }, game.MOVE_BY[id], 'body', a.bodyPoint(), o);
const grab = (id, side = 1) => ({ game, a, e, dir }) => {
  e.x = a.x + 22 * dir * side; e.facing = -dir * side; e.startMove(game.MOVE_BY[id], true);
  e.st = e.move.wind + e.move.act * 0.35; e.W = e.joints(); e.hitDone = true;
  e.applyGrab(a);
};
const iced = then => w => { hit('ice', { freeze: 1 })(w); w.step(); assert.equal(w.a.state, 'frozen'); then(w); };
const ENDS = {
  'a hit': hit('cross'), 'a hit from behind': hit('cross', {}, 1), 'an uppercut': hit('uppercut'), 'a sweep': hit('deashibarai'), 'a lariat': hit('lariat'),
  'a held hit': hit('jab', { hold: true, dmg: 1 }), 'a blast': ({ a, dir }) => a.blow(-200 * dir, 200), 'a blast from behind': ({ a, dir }) => a.blow(200 * dir, 200),
  'ice that thaws': hit('ice', { freeze: 0.05 }), 'a hit in the ice': iced(hit('cross')), 'a held hit in the ice': iced(hit('jab', { hold: true, dmg: 1 })), 'a throw in the ice': iced(grab('osotogari')),
  'a parry': ({ a }) => a.stagger(0.4, 90),
  ...Object.fromEntries(['osotogari', 'doubleleg', 'seoinage', 'haraigoshi', 'tomoenage', 'uwatenage', 'bodyslam'].map(id => [id, grab(id)])),
  ...Object.fromEntries(['osotogari', 'seoinage', 'haraigoshi', 'tomoenage', 'bodyslam'].map(id => [id + ' from behind', grab(id, -1)])),
  'a lift that is let go of': w => { grab('bodyslam')(w); w.step(); w.step(); w.e.setState('idle'); },
};

const TIPPED = Math.PI / 4;
const tilt = V => Math.atan2(V.head.x - V.hip.x, V.hip.y - V.head.y);   // Of the drawn body, 0 upright
for (const [start, go] of Object.entries(STARTS)) {
  test('a body ' + start + ' in the air goes on from the way it is turned, whatever hits, throws or drops it', () => {
    for (const scale of [50, 100, 200]) for (const dir of [1, -1]) {
      const w = world({ scale, dir });
      for (const [end, cut] of Object.entries(ENDS)) {
        go(w.place());
        const { a, game } = w, at = [start, end, scale, dir].join(', ');
        assert.ok(a.aloft(), at + ': not in the air');
        const over = () => a.V.hip.y - a.V.head.y, was = over(), from = tilt(a.V), tipped = Math.abs(from) > TIPPED;
        const { hip, head } = a.V, { drawn } = a;
        cut(w);
        if (a.state === 'thrown') {
          assert.ok(a.drawn !== drawn, at + ': its joints are still those from before');
          assert.ok(a.flash > 0, at + ': it does not flash');
          if (tipped) assert.ok(Math.hypot(a.V.head.x - a.V.hip.x - head.x + hip.x, a.V.head.y - a.V.hip.y - head.y + hip.y) < 12, at + ': its head went to its other side');
        }
        if (!/ice|let go/.test(end)) assert.ok(Math.hypot(a.V.hip.x - hip.x, a.V.hip.y - hip.y) < 2, at + ': its hip jumped as it was struck');
        if (tipped) assert.ok(!['hit', 'air', 'fall'].includes(a.state), at + ': it is in ' + a.state);
        let y = a.V.hip.y, va = a.va, turned = 0, last = tilt(a.V);
        for (let i = 0; i < 20; i++) {
          w.step();
          if (!a.V || ['down', 'getup', 'idle', 'splat'].includes(a.state)) break;
          // The hip rises at its speed; a throw takes it along an arc of its own, and a surface lifts what would sink into it
          const low = game.groundY(a.z) - Math.max(...Object.values(a.V).map(p => p.y)) < 8;
          if (a.state !== 'thrown' && !low) assert.ok(y - a.V.hip.y <= Math.max(va, a.va, 0) * DT + 6, at + ': its hip rose ' + (y - a.V.hip.y).toFixed(1) + ' in step ' + i);
          y = a.V.hip.y; va = a.va;
          const now = tilt(a.V);
          turned += Math.atan2(Math.sin(now - last), Math.cos(now - last)); last = now;
          // Tipped over, its head comes up over its hip no higher than it was, or than level, until it has gone round under it
          if (tipped && Math.abs(from + turned) < Math.PI) assert.ok(over() < Math.max(was, 0) + 10, at + ': its head came up ' + (over() - was).toFixed(1) + ' in step ' + i);
        }
        if (scale === 100 && dir > 0) assert.ok(w.run(4, () => a.state === 'idle'), at + ': it never got up, in ' + a.state);
      }
    }
  });
}

test('a body turned over to face the other way for a throw is seen as it was, an ease under way included', () => {
  const { game, window } = loadMain({ random: 0.5, expose: 'window.__ease = { eased, turnOver };' });
  const { eased, turnOver } = window.__ease, [f] = game.fighters;
  Object.assign(f, { alt: 150, facing: 1 });
  f.launch(100, 0);
  Object.assign(f, { rot: 1.1, face: 0.6 });
  f.ease = { t: 0.05, secs: 0.2, ahead: 0.3, x: 6, y: -4, a: 0.7, fac: 0.5, pose: { ...f.pose, t: 0.9, aF: 1.2, lB: -0.8 }, over: false, lift: 0, dx: 0 };
  f.drawn = { a: 1.8, fac: 0.5, facing: 1, pose: { ...f.pose } };
  const S = eased(f, f.joints(), f.pose), drawn = { ...f.drawn, pose: { ...f.drawn.pose } }, ahead = f.ease.ahead;
  turnOver(f);
  const N = eased(f, f.joints(), f.pose);
  for (const k in S) assert.ok(Math.hypot(S[k].x - N[k].x, S[k].y - N[k].y) < 1e-6, k + ' moved');
  assert.deepEqual([f.facing, f.face, f.ease.ahead], [-1, -0.6, -ahead]);
  assert.deepEqual([f.drawn.a, f.drawn.fac, f.drawn.facing, f.drawn.pose.t], [-drawn.a, -drawn.fac, -drawn.facing, -drawn.pose.t]);
});
