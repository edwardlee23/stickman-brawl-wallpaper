// The grid behind tests/reach-grid-*.test.mjs (issue #626): for every move, an attacker and a
// target placed over a grid of surfaces, heights, distances, depths, figure sizes, with platforms
// on and off and with and without a staff. In each cell the attacker's reach model (inReach in
// main.js) is asked whether the move hits from there; then the move is run for real against a
// target held still in its guard (its update only places its joints, and its state is hit, so it
// does not react to a warning), and the grid notes whether it landed: a hit or a throw changes its
// health, its state or the time in its state. Math.random is seeded, so each run is the same.
import { loadMain } from './load-main.mjs';

const DT = 1 / 60;
const EXPOSE = 'window.__in = { inReach, reachable, STAFF_MOVE, BOOMERANG, maxAlt, GUARD, clonePose };';
// Depths of the target from the attacker's: in reach of every move, of the beam only (19 is past
// 16, within its 22) and of none but the slam's 50 and the homing moves
export const DEPTHS = [0, 12, 19, 25];
// Distances, as shares of the way from the near end of a move's range to its far end (at most
// 500 away). Not the ends themselves: a strike queued a step too far walks in, so its range runs
// a little past where it lands (see updIdle and the reachT wait)
export const SHARES = [0.25, 0.75];

// The moves the grid runs, by group: every martial-arts move, each staff strike, every special a
// fighter attacks with, and the boomerang
export function movesOf(game, inn, group) {
  if (group === 'strikes') return game.MOVES.filter(m => !m.grab);
  if (group === 'grabs') return game.MOVES.filter(m => m.grab);
  if (group === 'staff') return Object.values(inn.STAFF_MOVE);
  return [...game.SUPER, ...game.MAGIC, ...game.NINJA, inn.BOOMERANG].filter(m => !m.reactive && (group === 'specials' || m.id === group));
}

// Runs the grid for one group of moves; returns { [move id]: [{ at, pred, hit }] }
export function runGrid(group) {
  const out = {};
  for (const size of [100, 200]) for (const plat of [false, true]) {
    const { game, window } = loadMain({ seed: 1, look: false, expose: EXPOSE,
      properties: { platforms: { value: plat }, figurescale: { value: size } } });
    const inn = window.__in, Wd = game.worldW, gy = game.groundY;
    const surfaces = [{ name: 'floor', y: null }, ...game.platforms.map((p, i) => ({ name: 'ledge' + i, y: p.y, x0: p.x0, x1: p.x1 }))];
    const targets = [...surfaces, { name: 'air 60', air: 60 }, { name: 'air 150', air: 150 }];
    let n = 0;
    for (const m of movesOf(game, inn, group)) {
      const cells = out[m.id] ??= [];
      const r0 = m.range[0], r1 = Math.min(m.range[1], 500);
      for (const sa of surfaces) for (const st of targets) for (const dz of DEPTHS) for (const k of SHARES) {
        const dir = n++ % 2 ? -1 : 1, dist = r0 + (r1 - r0) * k, z = 40;
        // The attacker: in the middle of its surface, or for the wall run near the wall it runs to
        let ax = sa.y === null ? Wd / 2 - dir * dist / 2 : (sa.x0 + sa.x1) / 2;
        if (m.needWall) { if (sa.y !== null) continue; ax = dir > 0 ? 150 : Wd - 150; }
        const ex = ax + dir * dist;
        if (ex < 20 || ex > Wd - 20) continue;
        let ealt;
        // In the air, no higher than a fighter can be
        if (st.air) { if (st.air > inn.maxAlt(z + dz)) continue; ealt = st.air; }
        else if (st.y === null) ealt = 0;
        else if (ex < st.x0 + 6 || ex > st.x1 - 6) continue;
        else ealt = gy(z + dz) - st.y;
        const [a, e] = game.fighters;
        game.shots.length = 0; game.items.length = 0;
        a.setState('idle'); e.setState('idle');
        Object.assign(a, { x: ax, z, alt: sa.y === null ? 0 : gy(z) - sa.y, va: 0, vx: 0, vz: 0, facing: dir, hp: 1000,
          cool: 99, retarget: 99, target: e, hover: false, invis: false, alpha: 1, held: null, evade: 0, dash: 0, subFrom: null });
        Object.assign(e, { x: ex, z: z + dz, alt: ealt, va: 0, vx: 0, vz: 0, facing: -dir, hp: 1000,
          cool: 99, retarget: 99, target: a, hover: !!st.air, invis: false, alpha: 1, held: null, evade: 0, dash: 0, subFrom: null });
        e.setState('hit'); e.dur = 99; e.st = 1; e.pose = inn.clonePose(inn.GUARD);
        e.update = () => { e.W = e.joints(); };
        if (m.staff) a.held = { kind: 'staff', n: 3 };
        for (const f of game.fighters) f.W = f.joints();
        const pred = inn.inReach(a, m, e);
        a.startMove(m);
        let hit = false;
        for (let t = 0; t < 4; t += DT) {
          // No real time passes, so the grid's many cells never run the round out of time (150 s),
          // which would start a new round with new fighters in the middle of a cell
          game.update(DT, 0);
          if (e.hp < 1000 || e.state !== 'hit' || e.st < 1) { hit = true; break; }
          // Once the move is over the attacker stands still, so only this move can land
          if (a.state !== 'attack') { if (!game.shots.length) break; if (a.state !== 'hit') { a.setState('hit'); a.dur = 99; } }
        }
        delete e.update;
        cells.push({ at: `size ${size}% ${plat ? 'ledges' : 'flat'}, ${sa.name} at ${st.name}, ${Math.round(dist)} away, depth ${dz}`, pred, hit });
      }
    }
  }
  return out;
}

// The cells of a move where the model and the hit disagree
export const misses = cells => cells.filter(c => c.pred !== c.hit);

// Depths of the target for an attacker in the air: in reach of every move, at the edge of a shot's
// 16 (#670: 18 and 19 are past it, within the 20 the air once took), of the beam's 22, and past it
export const AIR_DEPTHS = [0, 12, 16, 18, 19, 25];
// The grid with the attacker in the air (#670): every special a fighter starts in the air, the
// attacker 80 above the floor, its target standing on the floor at each depth and distance. In
// each cell, started notes whether updAir starts the move (pickMove made to pick it), pred what
// inReach says, and hit whether the move, run for real, lands. Returns { [move id]: [{ at, pred, started, hit }] }
export function runAirGrid() {
  const out = {};
  const { game, window } = loadMain({ seed: 1, look: false, expose: EXPOSE, properties: { platforms: { value: false } },
    patch: src => {
      const at = 'const m = pickMove(this, t);';
      if (!src.includes(at)) throw new Error('updAir no longer has ' + at);
      return src.replace(at, () => 'const m = window.__force || pickMove(this, t);');
    } });
  const inn = window.__in, Wd = game.worldW;
  let n = 0;
  for (const m of movesOf(game, inn, 'specials').filter(m => m.air)) {
    const cells = out[m.id] ??= [];
    const r0 = m.range[0], r1 = Math.min(m.range[1], 500);
    for (const dz of AIR_DEPTHS) for (const k of SHARES) {
      const dir = n++ % 2 ? -1 : 1, dist = r0 + (r1 - r0) * k, z = 40, ax = Wd / 2 - dir * dist / 2, ex = ax + dir * dist;
      const [a, e] = game.fighters;
      game.shots.length = 0; game.items.length = 0;
      a.setState('idle'); e.setState('idle');
      Object.assign(a, { x: ax, z, alt: 80, va: 0, vx: 0, vz: 0, facing: dir, hp: 1000, cool: 0, retarget: 99, target: e,
        hover: false, invis: false, alpha: 1, held: null, evade: 0, dash: 0, dashed: true, dj: true, subFrom: null });
      Object.assign(e, { x: ex, z: z + dz, alt: 0, va: 0, vx: 0, vz: 0, facing: -dir, hp: 1000,
        cool: 99, retarget: 99, target: a, hover: false, invis: false, alpha: 1, held: null, evade: 0, dash: 0, subFrom: null });
      a.setState('air'); a.dashed = true; a.dj = true; a.cool = 0;
      e.setState('hit'); e.dur = 99; e.st = 1; e.pose = inn.clonePose(inn.GUARD);
      e.update = () => { e.W = e.joints(); };
      for (const f of game.fighters) f.W = f.joints();
      const pred = inn.inReach(a, m, e);
      window.__force = m;
      a.updAir(DT);
      window.__force = null;
      const started = a.state === 'attack' && a.move === m;
      if (!started) { a.setState('air'); a.startMove(m); }
      let hit = false;
      for (let t = 0; t < 4; t += DT) {
        game.update(DT, 0);
        if (e.hp < 1000 || e.state !== 'hit' || e.st < 1) { hit = true; break; }
        if (a.state !== 'attack') { if (!game.shots.length) break; if (a.state !== 'hit') { a.setState('hit'); a.dur = 99; } }
      }
      delete e.update;
      cells.push({ at: `in the air at the floor, ${Math.round(dist)} away, depth ${dz}`, pred, started, hit });
    }
  }
  return out;
}
