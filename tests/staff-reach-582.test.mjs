// Runs main.js in a sandbox with a stubbed canvas and window, then checks that a staff strike
// hits with the whole staff, not with its tip alone (#582): in the hook the forearm points up and
// the tip passed over the target's head, so the staff hook never landed and the other staff
// strikes missed in the near part of their range. A teleport or a substitution puts the fighter
// 28 px from its target, inside that dead zone, so its follow-up nearly always missed with a staff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 120;

// A strikes from x 400, facing +1, at a target held at 400 + d; whether the strike landed
function lands(id, d) {
  const { game } = loadMain({ random: 0.99 });
  game.cfg.items = true;
  const [a, e] = game.fighters;
  Object.assign(a, { x: 400, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: e });
  Object.assign(e, { x: 400 + d, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: a });
  for (const f of game.fighters) f.W = f.joints();
  a.held = { kind: 'staff', n: 3 };
  a.startMove(game.STAFF_MOVE[id], true);
  for (let t = 0; t < 0.8; t += DT) {
    game.update(DT); e.x = 400 + d;
    if (e.hp < 1000) return true;
  }
  return false;
}

const { game: G } = loadMain();
for (const id of G.STAFF_STRIKES) {
  test('the staff ' + id + ' lands from the near end of its range to its middle (#582)', () => {
    const [r0, r1] = G.STAFF_MOVE[id].range;
    const miss = [];
    for (let d = Math.ceil(r0); d <= (r0 + r1) / 2; d += 2) if (!lands(id, d)) miss.push(d);
    assert.deepEqual(miss, [], `range [${r0.toFixed(1)}, ${r1.toFixed(1)}]: misses at d ${miss.join(', ')}`);
    // No band just past range[0] where it still misses: from 3 px under range[0] it lands
    assert.ok(lands(id, Math.floor(r0) + 3), 'misses 3 px inside range[0] ' + r0.toFixed(1));
  });
}

test('no body stands between two of the points a staff hits with, from its butt end to its tip (#970)', () => {
  const { game, window } = loadMain({ expose: 'window.__in = { hitTest };' }), a = game.fighters[0];
  // Held level, the hand at x 100: the staff runs from 91 to 126
  a.W = { eF: { x: 90, y: 0 }, hF: { x: 100, y: 0 } };
  const pts = a.hitPoints({ staff: true, hit: 'hF' });
  for (let x = 91; x <= 126; x++) {
    const up = y => ({ x, y }), J = { head: up(-60), sh: up(-20), hip: up(20), kF: up(50), kB: up(50), fF: up(80), fB: up(80) };
    assert.ok(pts.some(p => window.__in.hitTest(p, p, J) === 'body'), 'a body at x ' + x + ' stands between them');
  }
});

// The follow-up forced to id: the source makes it in place of a move picked from TELEPORT_FOLLOW
const FOLLOW_UP = 'pick(favored(f, moves))';
const force = id => src => {
  assert.ok(src.includes(FOLLOW_UP), 'followUp changed; update FOLLOW_UP');
  return src.replace(FOLLOW_UP, `MOVE_BY['${id}']`);
};
function setUp(seed, id, staff = true) {
  const { game } = loadMain({ seed, patch: force(id) });
  game.cfg.items = true;
  const [a, e] = game.fighters;
  Object.assign(a, { x: 200, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: 1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: e });
  // After someone else: the target does not turn and lean in at the fighter as it appears
  Object.assign(e, { x: 500, z: 50, alt: 0, va: 0, vx: 0, vz: 0, facing: -1, state: 'idle', hp: 1000, cool: 99, retarget: 99, target: null });
  for (const f of game.fighters) f.W = f.joints();
  if (staff) a.held = { kind: 'staff', n: 3 };
  return { game, a, e };
}
// Steps the fight until e is hurt, with e held where it stands; whether a staff strike hurt it
function struck(game, a, e) {
  const x = e.x;
  for (let t = 0; t < 2; t += DT) {
    game.update(DT); e.x = x;
    if (e.hp < 1000) return !a.held || !!(a.move && a.move.staff) || a.held.n < 3;
  }
  return false;
}

// Over 24 seeds a staff follow-up lands about as often as the bare one (about 19 to 24 times
// each). A target that turns at the fighter appearing behind it can lean its head in past the
// staff hand, so a seed or two may miss; before #582 a staff follow-up landed 7 to 15 times.
const HOW = {
  teleport: (game, a) => a.startMove(game.MOVE_BY.teleport, true),
  substitution: (game, a, e) => a.substitute(e),
};
for (const id of ['hook', 'roundhouse', 'uppercut', 'elbow']) {
  for (const [how, go] of Object.entries(HOW)) {
    test('with a staff, a ' + how + ' follow-up ' + id + ' lands from where the fighter appears (#582)', () => {
      const count = staff => {
        let n = 0;
        for (let seed = 1; seed <= 24; seed++) {
          const s = setUp(seed, id, staff);
          go(s.game, s.a, s.e);
          if (struck(s.game, s.a, s.e)) n++;
        }
        return n;
      };
      const bare = count(false), staffed = count(true);
      assert.ok(bare >= 18, `the bare ${id} landed ${bare} times of 24`);
      assert.ok(staffed >= 18 && staffed >= bare - 3, `with a staff ${staffed} times of 24, bare ${bare}`);
    });
  }
}
