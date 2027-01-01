// Shots: projectiles in flight (fireballs, ice shards, blasts, shuriken, the thrown boomerang) and their drawing (issue #620)
import { sgn, clamp, fxRand, rand } from './util.js';
import { ELEMENT } from './moves.js';
import { ctx, worldW, groundY, isEnemy, fighters, shots } from './world.js';
import { firstHitDown } from './platforms.js';
import { spawnSparks, addFx, crack } from './fx.js';
import { hitOnPath, SHOT_MOVE, REACH } from './reach.js';
import { steerBoomerang, boomerangPath } from './items.js';
import { props, hitProp, propOnPath } from './props.js';
import { weather, RAIN_FIRE, RAIN_GLOW } from './weather.js';
import { glowBlur, glowCore, ink } from './render.js';

// A shot's life: 3 s, or as long as it takes to cross the world when that is longer, as at a
// small Figure size, where the world is wider and a far target would be out of its reach (#537).
// It bursts on leaving the world anyway
const shotLife = vx => Math.max(3, (worldW + 40) / Math.max(1, Math.abs(vx)));

// How far from its thrower a shot is clear of whoever was behind as it left the hand, one that dashes past the thrower
// just then included: from there on it hits them too, or it would fly through one that has got ahead of it, and a
// boomerang through them all on its way back (#1149)
const CLEAR = 90;

function updateShots(dt) {
  // The chains still in a hand before any shot moves, and those that hit in it. Two that hit each other's throwers in one step
  // both land, whichever is first in the list, and as both throwers are hit, neither holds the other (#1140)
  const inHand = new Set(fighters.map(f => f.md?.shot)), landed = [];
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    // A chain is only as long as it is, and flies on for no one once its thrower has let go (#1131)
    if (s.kind === 'chain' && (s.life <= dt || !inHand.has(s))) { shots.splice(i, 1); continue; }
    if (s.kind === 'boomerang') steerBoomerang(s, dt);
    const P0 = { x: s.x, y: s.y };   // Sweep from the last position so a fast blast can't skip a body
    s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
    const boom = s.life <= 0 || s.x < -20 || s.x > worldW + 20 || s.y < -20;
    // Whatever it reaches first stops it, s being cut short there each time: a surface it comes down onto,
    // a ledge's top (issue #217) or the floor, then a prop before that (#625), then a body before both. The
    // first fighter in the list, or a prop behind it, took the hit before (#927)
    let gy = null, ph = null, hit = null;
    if (!boom) {
      const lh = firstHitDown(P0, s, 0, true), fy = groundY(s.z);
      if (lh) { s.x = lh.x; s.y = gy = lh.y; }
      else if (s.y >= fy) {
        const u = s.y > P0.y ? clamp((fy - P0.y) / (s.y - P0.y), 0, 1) : 0;
        s.x = P0.x + (s.x - P0.x) * u; s.y = gy = fy;
      }
      if (props.length && (ph = propOnPath(P0, s, s.z))) { s.x = ph.x; s.y = ph.y; }
      hit = firstBody(s, P0, ph || gy !== null);
      if (Math.abs(s.x - s.owner.x) > CLEAR) s.behind = null;
    }
    // The trail's chance is per second, not per step, so it is as dense at any step (#593)
    if (s.kind === 'fire' && fxRand(0, 1) < (weather === 'rain' ? 0.3 : 0.6) * dt * 60) spawnSparks(s.x, s.y, ELEMENT.fire, 1, true, 0.5);
    if (hit) { hitBody(s, hit); if (s.kind === 'chain') landed.push({ s, e: hit.e }); }
    else if (ph) hitProp(ph.p, !s.kind || s.kind === 'fire' ? 2 : 1, sgn(s.vx));   // A fireball or an energy blast breaks it
    else if (gy !== null) {
      crack(s.x, gy, 'ground', 25);
      if (s.kind === 'fire') addFx({ type: 'flame', x: s.x, y: gy, dur: 0.7 });
    }
    if (boom || hit || ph || gy !== null) { burst(s); shots.splice(i, 1); }
  }
  // One that two reach in the same step is held by neither
  for (const { s, e } of landed) {
    if (s.owner.move === s.m && !landed.some(o => o.s !== s && o.e === e)) s.owner.hookOn(e);
  }
}
// The enemy the shot s reaches first on its way from P0, as { e, zone, u }, or null; stopped, whether
// something else stops it where it is now, which a body touched only there is behind
function firstBody(s, P0, stopped) {
  const R = REACH[SHOT_MOVE[s.kind] || 'blast'];
  let best = null;
  for (const e of fighters) {
    if (!isEnemy(s.owner, e) || !e.hittable || Math.abs(e.z - s.z) > R.depth || !e.W || s.behind?.includes(e)) continue;
    const h = hitOnPath(P0, s, e.W, R.pad);
    if (h && !(stopped && h.u === 1) && (!best || h.u < best.u)) best = { e, ...h };
  }
  return best;
}
function hitBody(s, { e, zone }) {
  // Rain dims a fireball (#625)
  const dir = sgn(s.vx), dmg = (s.dmg ?? 4) * (s.kind === 'fire' && weather === 'rain' ? RAIN_FIRE : 1);
  let o;
  if (s.kind === 'fire') o = { dmg, launch: { vx: dir * 420, va: 300 }, big: true };
  else if (s.kind === 'ice') o = { dmg, freeze: 1.1 };
  else if (s.kind === 'chain') o = { dmg, hold: true };
  else o = e.aloft() || rand(0, 1) < 0.25 ? { dmg, launch: { vx: dir * 280, va: 200 } } : { dmg, hold: true };
  if (s.fan) o.fan = s.fan;
  e.takeHit({ facing: dir, owner: s.owner }, s.m, zone, { x: s.x, y: s.y }, o);
  if (s.kind === 'fire') addFx({ type: 'flame', x: s.x, y: s.y + 10, dur: 0.5 });
}
// Whether more shots of fan are still coming at f: one still being fired, or one in flight towards it.
// f itself is left out: a shield the fan broke keeps the fan in its own md.fan. So is every other
// shield the fan broke, or two of them would each wait for the other (#940).
function fanComing(fan, f) {
  if (!fan) return false;
  if (fighters.some(x => x.state === 'attack' && x.move.type !== 'shield' && x.md && x.md.fan === fan)) return true;
  return shots.some(s => s.fan === fan && sgn(f.x - s.x) === sgn(s.vx));
}
// The small ring and sparks of a shot that ends
function burst(s) {
  addFx({ type: 'ring', x: s.x, y: s.y, r0: 3, r1: 22, dur: 0.2, w: 2, col: s.col });
  spawnSparks(s.x, s.y, s.col, 6);
}
// Sets the paint and the halo of a shot with a solid body, drawn at alpha. Its color is pale, so where it
// does not stand 3:1 against a Plain Background color, inking it into the backdrop as a glow would
// leave it as pale as that: there it is painted over it instead, in a color that stands out (#992, #1021)
function solidShot(s, alpha) {
  const col = ink(s.col, alpha);
  if (col !== s.col) ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = ctx.strokeStyle = ctx.shadowColor = col; ctx.globalAlpha = alpha;
}
// A shot in flight, with its glow; render() sets the compositing mode and clips it
function drawShot(s) {
  ctx.shadowColor = s.col; ctx.shadowBlur = glowBlur(14);
  if (s.kind === 'ice') {
    // A thin diamond pointing where it flies
    const a = Math.atan2(s.vy, s.vx), c = Math.cos(a), sn = Math.sin(a);
    const pt = (f, w) => ({ x: s.x + c * f - sn * w, y: s.y + sn * f + c * w });
    solidShot(s, 0.9);
    ctx.beginPath();
    for (const p of [pt(9, 0), pt(-2, 3), pt(-12, 0), pt(-2, -3)]) ctx.lineTo(p.x, p.y);
    ctx.closePath(); ctx.fill();
    return;
  }
  if (s.kind === 'boomerang') { solidShot(s, 1); ctx.lineWidth = 3; ctx.lineCap = 'round'; boomerangPath(s.x, s.y, s.age * 20, 8); return; }
  if (s.kind === 'chain') {
    // The weight at the chain's end; the chain itself is an effect (fx_chain)
    solidShot(s, 1); ctx.shadowBlur = glowBlur(4);
    ctx.beginPath(); ctx.arc(s.x, s.y, 4.5, 0, Math.PI * 2); ctx.fill();
    return;
  }
  if (s.kind === 'star') {
    // A spinning four-pointed star
    const a0 = s.life * 25;
    solidShot(s, 0.95); ctx.shadowBlur = glowBlur(6);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = a0 + i * Math.PI / 4, r = i % 2 ? 2 : 6.5;
      ctx.lineTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill();
    return;
  }
  const r = s.kind === 'fire' ? 11 + Math.sin(s.life * 40) * 1.5 : 7;
  const dim = s.kind === 'fire' && weather === 'rain' ? RAIN_GLOW : 1;   // A fireball burns paler in rain (#625)
  ctx.fillStyle = s.col; ctx.globalAlpha = 0.6 * dim;
  ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = s.kind === 'fire' ? '#ffe28a' : glowCore(s.col); ctx.globalAlpha = dim;
  ctx.beginPath(); ctx.arc(s.x, s.y, r / 2, 0, Math.PI * 2); ctx.fill();
}

export { shotLife, updateShots, fanComing, burst, drawShot };
