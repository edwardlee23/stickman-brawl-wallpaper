// #1109: two leaping kicks thrown at each other passed through one another, both kicking at nothing. No answer to
// a strike is picked that would only do so (warn()), and two who leap at each other of their own accord clash
// where they meet (bumps()).
// #1110: the counter to a parried strike whose thrower falls lying lands before it lies, or none is thrown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const v = value => ({ value });
const SIDES = [50, 100, 200].flatMap(scale => [1, -1].map(dir => ({ scale, dir })));

// Two fighters neither of whom acts of its own; roll is what every random draw gives. face() stands them dist apart,
// a facing the way dir points, and only(id) leaves one move in the list while run() is under way
function ring(scale) {
  const roll = { is: 0.5 };
  const { game } = loadMain({ random: () => roll.is, look: false, search: '?count=2&mode=ffa', properties: { figurescale: v(scale) } });
  const [a, e] = game.fighters, all = game.MOVES.slice(), struck = [];
  for (const f of [a, e]) {
    const { takeHit } = f;
    f.takeHit = function (att, m, ...rest) { struck.push({ who: f, m }); return takeHit.call(this, att, m, ...rest); };
  }
  return {
    game, a, e, roll, struck, strikes: all.filter(m => !m.grab),
    face(dist, dir) {
      for (const f of [a, e]) {
        f.setState('idle'); f.clearMove();
        Object.assign(f, { hp: 100, vx: 0, vz: 0, va: 0, alt: 0, z: 60, rot: 0, evade: 0, dash: 0, subFrom: null, nextMove: null, chain: null, standoff: 0, ease: null, juggle: 0 });
      }
      Object.assign(a, { x: game.worldW / 2 - dir * dist / 2, facing: dir, target: e });
      Object.assign(e, { x: game.worldW / 2 + dir * dist / 2, facing: -dir, target: a });
      for (const f of [a, e]) f.W = f.joints();
      struck.length = 0; roll.is = 0.5;
    },
    step() { for (const f of [a, e]) f.cool = f.retarget = 99; game.update(DT); },
    only(id, run) {
      game.MOVES.splice(0, Infinity, ...all.filter(m => m.id === id));
      try { run(); } finally { game.MOVES.splice(0, Infinity, ...all); }
    },
  };
}

test('#1109 no strike is answered with one that carries the two past each other before either is out', () => {
  for (const scale of [50, 100, 200]) {
    const r = ring(scale), { a, e, game } = r;
    const met = {};   // How many distances each answer is given at
    for (const dir of [1, -1]) for (const m of r.strikes) for (const n of r.strikes) {
      if (!(m.hop || n.hop) || m.hit[0] !== n.hit[0]) continue;
      for (let d = Math.ceil(n.range[0]); d <= m.range[1]; d += 4) {   // A strike warns whoever is nearer, too
        r.face(d, dir);
        a.startMove(m); r.roll.is = 0.7;   // Within MEET_CHANCE: e answers when it has an answer
        r.only(n.id, () => r.step());
        r.roll.is = 0.5;
        if (e.state !== 'attack') continue;
        const pair = m.id + ' ' + n.id;
        met[pair] = (met[pair] || 0) + 1;
        while (a.state === 'attack' && e.state === 'attack' && a.st < m.wind && e.st < n.wind) r.step();
        assert.ok((e.x - a.x) * dir > 0, pair + ' passed each other from ' + d + ' at ' + scale + '%');
      }
    }
    for (const pair of ['flyingside flyingside', 'flyingside dolgae', 'flyingside shiko']) assert.equal(met[pair], undefined, pair);
    // Those that do meet are still thrown
    for (const pair of ['narae narae', 'dolgae dolgae', 'dropkick dropkick', 'sidekick narae']) assert.ok(met[pair], pair + ' is never thrown');
    // No answer is left out for longer than it takes: a dropkick answers a dropkick from where the two just do
    // not pass (the first step has run 2.5 of the way as the warning comes), and two who run at each other on
    // their feet, as in a lariat, cannot pass at all
    const answered = [['dropkick', 76], ['dropkick', 77.5], ['lariat', 80]].map(([id, d]) => {
      r.face(d, 1); a.startMove(game.MOVE_BY[id]); r.roll.is = 0.7;
      r.only(id, () => r.step());
      return e.state === 'attack';
    });
    assert.deepEqual(answered, [false, true, true]);
  }
});

test('#1109 two who leap at each other in the same few steps clash where they meet, alike', () => {
  for (const { scale, dir } of SIDES) {
    const r = ring(scale), { a, e, game } = r;
    for (const [id, dists, lates] of [['flyingside', [110, 118, 126, 134, 140], [0, 1, 3, 5]], ['dropkick', [66, 80], [0, 1]], ['dolgae', [48, 52, 60], [0]]]) {
      for (const d of dists) for (const late of lates) {
        const told = id + ' from ' + d + ', ' + late + ' steps apart, at ' + scale + '%';
        r.face(d, dir);
        const { clashes } = game.stats, mid = game.worldW / 2;
        a.startMove(game.MOVE_BY[id], true);
        for (let i = 0; i < late; i++) r.step();
        e.startMove(game.MOVE_BY[id], true);
        for (let i = 0; i < 40 && game.stats.clashes === clashes; i++) r.step();
        if (id === 'flyingside' && d === 140 && late === 5) continue;   // The first leg is out by then
        assert.equal(game.stats.clashes, clashes + 1, 'no clash: ' + told);
        assert.equal(r.struck.length, 0, 'one was hit: ' + told);
        assert.ok((e.x - a.x) * dir >= 0, 'they had passed: ' + told);
        if (!late) assert.ok(Math.abs(a.x + e.x - 2 * mid) < 1e-6 && Math.abs(a.st - e.st) < 1e-9 && a.state === e.state, 'not alike: ' + told);
        for (let i = 0; i < 40; i++) r.step();
        if (id === 'flyingside') assert.ok((e.x - a.x) * dir > 40, 'not driven apart: ' + told);
        assert.equal(game.stats.clashes, clashes + 1);
      }
    }
  }
});

test('#1109 in the air only two who leap at each other, and can hit each other, clash before a leg is out', () => {
  const r = ring(100), { a, e, game } = r, { flyingside, sidekick } = game.MOVE_BY;
  // Whether a, off the floor in its wind-up, bumps into e; change makes the case
  const bumps = (change = () => {}) => {
    r.face(12, 1);
    for (const f of [a, e]) { f.startMove(flyingside, true); f.st = 0.3; f.alt = 30; f.va = 100; f.W = f.joints(); }
    change();
    return a.bumps();
  };
  assert.equal(bumps(), e);
  assert.equal(bumps(() => { e.x = a.x; }), e);
  assert.equal(bumps(() => { e.x = a.x + 16; }), e);
  assert.equal(bumps(() => { e.z += 16; }), e);
  for (const [why, change] of Object.entries({
    'too far': () => { e.x = a.x + 17; },
    'behind it': () => { e.x = a.x - 5; },
    'another depth': () => { e.z += 17; },
    'far over it': () => { e.alt += 36; },
    'facing away': () => { e.facing = 1; },
    'its leg out': () => { e.st = flyingside.wind; },
    'on its feet': () => { e.alt = 0; e.va = 0; },
    'a kick from the floor': () => { e.move = sidekick; e.st = 0.1; },
    'reeling': () => { e.setState('hit'); },
    'a clash behind it': () => { e.hitDone = true; },
    'itself on its feet': () => { a.alt = 0; a.va = 0; },
    'its own kick no leap': () => { a.move = sidekick; },
  })) assert.equal(bumps(change), null, why);
  const { mode } = game.cfg;
  game.cfg.mode = 'teams';
  assert.equal(bumps(() => { e.team = a.team; }), null, 'on its side');
  game.cfg.mode = mode;
});

test('#1110 at least nine of ten counters land, whatever strike was parried', () => {
  for (const { scale, dir } of SIDES) {
    const r = ring(scale), { a, e, roll } = r;
    // Every strike once; those that leave their thrower falling at each size and side
    const parried = scale === 100 && dir === 1 ? r.strikes : r.strikes.filter(m => m.id === 'dropkick' || m.id === 'flyingside');
    const { parry } = e;
    for (const m of parried) {
      let thrown = 0, landed = 0, turnedDown = 0, wouldLand = 0;
      const missed = [], lost = [];
      for (const n of r.strikes) for (let k = 0; k < 6; k++) {
        r.face(m.range[0] + (m.range[1] - m.range[0]) * k / 6, dir);
        e.setState('block'); e.dur = 9;
        let fell = null;
        e.parry = function (...q) { r.only(n.id, () => parry.apply(this, q)); fell = a.state === 'launched'; roll.is = 0.5; r.struck.length = 0; };
        a.startMove(m, true); roll.is = 0.1;   // Under PARRY_CHANCE
        for (let i = 0; i < 60 && fell === null; i++) r.step();
        delete e.parry;
        if (fell === null) continue;   // Out of its reach
        const counters = e.state === 'attack';
        if (!counters) {
          assert.ok(e.state === 'idle' && e.cool > 0.1 && e.cool < 1.1, 'it stands idle for ' + e.cool);
          if (!fell) continue;
          e.startMove(n, true);   // Whether it would have landed after all
        }
        while (e.state === 'attack' && !r.struck.length) r.step();
        const lands = r.struck.some(s => s.who === a);
        if (counters) { thrown++; if (lands) landed++; else missed.push(n.id + ' ' + k); }
        else { turnedDown++; if (lands) { wouldLand++; lost.push(n.id + ' ' + k); } }
      }
      assert.ok(thrown > 10, m.id + ' is countered ' + thrown + ' times');
      assert.ok(landed >= 0.9 * thrown, landed + ' of ' + thrown + ' counters to ' + m.id + ' landed at ' + scale + '%; missed: ' + missed.join(', '));
      assert.ok(wouldLand <= 0.1 * turnedDown, wouldLand + ' of ' + turnedDown + ' counters turned down after ' + m.id + ' would land at ' + scale + '%: ' + lost.join(', '));
    }
  }
});
