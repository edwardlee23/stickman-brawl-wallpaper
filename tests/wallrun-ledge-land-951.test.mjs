// A wall run's leap kicks its target instead of landing on a side ledge first (issue #951). A leap ends on
// the first surface it comes down on, and with Floating platforms that was a ledge without a kick in three
// cases: beside a target on the floor near the wall, in portrait, 5:4 and 4:3 windows; the runner's own, with
// its target below it or in the air, in portrait; and the ledge both stand on, a little under the jump
// ceiling at a figure size of about 145%, before the foot had come round from the wall. The leap is now
// tried ahead of time from heights up the wall, and one that kicks nothing is not made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;

function load(seed, width, height, scale, count) {
  return loadMain({ search: '?mode=ffa&count=' + count, seed, width, height, look: false,
    properties: { figurescale: { value: scale }, platforms: { value: true } } }).game;
}
// Whether a wall run at a target held standing kicks it. place(game) gives how far runner and target are
// from the wall on side, and the height of both
function hits(seed, [width, height, scale], side, place) {
  const game = load(seed, width, height, scale, 2);
  const [a, b] = game.fighters, z = 60, [from, to, alt] = place(game);
  const stand = (f, d) => {
    Object.assign(f, { x: side ? game.worldW - d : d, z, alt, vx: 0, va: 0, evade: 0, cool: 9, nextMove: null });
    f.setState('idle');
  };
  game.update(DT);
  stand(a, from); stand(b, to);
  a.target = b; b.target = a;
  const hp = b.hp;
  a.startMove(game.MOVE_BY.wallrun);
  for (let i = 0; i < 300 && a.move && a.move.type === 'wallrun' && b.hp === hp; i++) {
    stand(b, to);
    game.update(DT);
  }
  return b.hp < hp;
}
// How many of the wall runs with each of places, off both walls, miss
function misses(size, places) {
  let n = 0;
  for (const place of places) for (const side of [0, 1]) for (const seed of [1, 2]) if (!hits(seed, size, side, place)) n++;
  return n;
}

for (const size of [[1280, 1024, 125], [1024, 768, 125], [1080, 1920, 75]]) {
  test('a wall run kicks a target on the floor beside a side ledge, near the wall, at ' + size.join(' x ') + '% (#951)', () => {
    const n = misses(size, [16, 25, 35, 45].map(to => () => [150, to, 0]));
    assert.ok(n <= 1, n + ' of 16 missed');
  });
}

for (const size of [[1920, 1080, 145], [1920, 1200, 145], [1280, 1024, 145], [1280, 1024, 150]]) {
  test('a wall run kicks a target near the wall end of the ledge both stand on, at ' + size.join(' x ') + '% (#951)', () => {
    const n = misses(size, [0.03, 0.08, 0.15, 0.22].map(u => game => {
      const p = game.platforms[0], to = p.x0 + u * (p.x1 - p.x0);
      return [to + 70, to, game.groundY(60) - p.y];
    }));
    assert.ok(n <= 1, n + ' of 16 missed');
  });
}

test('in portrait at 175% no wall run leaps off the wall just to land on a ledge (#951)', () => {
  let leaps = 0, landed = 0;
  // A minute has 6 leaps or so: on until 20 are seen, 12 minutes at most. One in 70 lands so
  for (let seed = 4; seed < 16 && leaps < 20; seed++) {
    const game = load(seed, 1080, 1920, 175, 5), since = new Map();
    for (let i = 0; i < 60 * 60; i++) {
      const kicks = game.stats.hits.wallrun || 0;
      game.update(DT);
      for (const f of game.fighters) {
        if (f.move && f.move.type === 'wallrun' && f.md.ph === 'leap') {
          if (!since.has(f)) { since.set(f, i); leaps++; }
        } else if (since.has(f)) {
          if (f.state === 'idle' && f.alt > 0 && (game.stats.hits.wallrun || 0) === kicks) landed++;
          since.delete(f);
        }
      }
    }
  }
  assert.ok(leaps >= 20, 'only ' + leaps + ' leaps in 12 minutes');
  assert.ok(landed <= 2, landed + ' of ' + leaps + ' leaps landed on a ledge without a kick');
});

test('looking for the height to leap from takes few steps of a tried leap in any step of the fight (#951)', () => {
  // Each step a stand-in flies takes its joints, as a fighter's own does. Of 8 fighters' updates that is
  // under a fourteenth. Over 24 seeds it is 0.42 a step, but 0.23 to 0.75 in two minutes of one: more fights,
  // six at most, tell a high one from a rise
  let most = 0, all = 0, steps = 0;
  for (let seed = 8; seed < 14 && (!steps || all / steps >= 0.6); seed++) {
    const { game, window } = loadMain({ search: '?mode=ffa&count=8', seed, width: 1080, height: 1920, look: false,
      properties: { figurescale: { value: 50 }, platforms: { value: true } },
      expose: 'window.__n = 0; const take = takeJoints; takeJoints = f => { if (!fighters.includes(f)) window.__n++; return take(f); };' });
    for (let i = 0; i < 60 * 120; i++, steps++) {
      window.__n = 0;
      game.update(DT);
      most = Math.max(most, window.__n); all += window.__n;
    }
  }
  assert.ok(all > 0, 'no leap was tried');
  assert.ok(most <= 60, most + ' steps in one');
  assert.ok(all / steps < 0.6, (all / steps).toFixed(2) + ' a step');
});
