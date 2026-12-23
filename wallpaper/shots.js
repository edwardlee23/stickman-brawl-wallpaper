// Shots: projectiles in flight (fireballs, ice shards, blasts, shuriken, the thrown boomerang) and their drawing (issue #620)
import { sgn, fxRand, rand } from './util.js';
import { ELEMENT } from './moves.js';
import { ctx, worldW, groundY, isEnemy, fighters, shots } from './world.js';
import { firstHitDown } from './platforms.js';
import { spawnSparks, addFx, crack } from './fx.js';
import { hitTest, SHOT_MOVE, REACH } from './reach.js';
import { steerBoomerang, boomerangPath } from './items.js';
import { props, hitProp, propOnPath } from './props.js';
import { weather, RAIN_FIRE, RAIN_GLOW } from './weather.js';
import { glowBlur, glowCore } from './render.js';

// A shot's life: 3 s, or as long as it takes to cross the world when that is longer, as at a
// small Figure size, where the world is wider and a far target would be out of its reach (#537).
// It bursts on leaving the world anyway
const shotLife = vx => Math.max(3, (worldW + 40) / Math.max(1, Math.abs(vx)));

function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    if (s.kind === 'boomerang') steerBoomerang(s, dt);
    const P0 = { x: s.x, y: s.y };   // Sweep from the last position so a fast blast can't skip a body
    s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
    let boom = s.life <= 0 || s.x < -20 || s.x > worldW + 20 || s.y < -20;
    // A shot coming down onto a platform top bursts there, as on the floor (issue #217)
    const lh = boom ? null : firstHitDown(P0, s, 0, true);
    if (lh) { s.x = lh.x; s.y = lh.y; }
    if (!boom && (lh || s.y >= groundY(s.z))) {
      const gy = lh ? lh.y : groundY(s.z);
      boom = true; crack(s.x, gy, 'ground', 25);
      if (s.kind === 'fire') addFx({ type: 'flame', x: s.x, y: gy, dur: 0.7 });
    }
    // A prop in the way stops the shot; a fireball or an energy blast breaks it (#625)
    const ph = boom || !props.length ? null : propOnPath(P0, s, s.z);
    if (ph) { s.x = ph.x; s.y = ph.y; boom = true; hitProp(ph.p, !s.kind || s.kind === 'fire' ? 2 : 1, sgn(s.vx)); }
    // The trail's chance is per second, not per step, so it is as dense at any step (#593)
    if (s.kind === 'fire' && fxRand(0, 1) < (weather === 'rain' ? 0.3 : 0.6) * dt * 60) spawnSparks(s.x, s.y, ELEMENT.fire, 1, true, 0.5);
    if (!boom) {
      for (const e of fighters) {
        const R = REACH[SHOT_MOVE[s.kind] || 'blast'];
        if (!isEnemy(s.owner, e) || !e.hittable || Math.abs(e.z - s.z) > R.depth || !e.W) continue;
        const zone = hitTest(P0, s, e.W, R.pad);
        if (zone) {
          // Rain dims a fireball (#625)
          const dir = sgn(s.vx), dmg = (s.dmg ?? 4) * (s.kind === 'fire' && weather === 'rain' ? RAIN_FIRE : 1);
          let o;
          if (s.kind === 'fire') o = { dmg, launch: { vx: dir * 420, va: 300 }, big: true };
          else if (s.kind === 'ice') o = { dmg, freeze: 1.1 };
          else o = e.aloft() || rand(0, 1) < 0.25 ? { dmg, launch: { vx: dir * 280, va: 200 } } : { dmg, hold: true };
          if (s.fan) o.fan = s.fan;
          e.takeHit({ facing: dir, owner: s.owner }, s.m, zone, { x: s.x, y: s.y }, o);
          if (s.kind === 'fire') addFx({ type: 'flame', x: s.x, y: s.y + 10, dur: 0.5 });
          boom = true;
          break;
        }
      }
    }
    if (boom) { burst(s); shots.splice(i, 1); }
  }
}
// Whether more shots of fan are still coming at f: one still being fired, or one in flight towards it.
// f itself is left out: a shield the fan broke keeps the fan in its own md.fan.
function fanComing(fan, f) {
  if (!fan) return false;
  if (fighters.some(x => x !== f && x.state === 'attack' && x.md && x.md.fan === fan)) return true;
  return shots.some(s => s.fan === fan && sgn(f.x - s.x) === sgn(s.vx));
}
// The small ring and sparks of a shot that ends
function burst(s) {
  addFx({ type: 'ring', x: s.x, y: s.y, r0: 3, r1: 22, dur: 0.2, w: 2, col: s.col });
  spawnSparks(s.x, s.y, s.col, 6);
}
// A shot in flight, with its glow; render() sets the compositing mode and clips it
function drawShot(s) {
  ctx.shadowColor = s.col; ctx.shadowBlur = glowBlur(14);
  if (s.kind === 'ice') {
    // A thin diamond pointing where it flies
    const a = Math.atan2(s.vy, s.vx), c = Math.cos(a), sn = Math.sin(a);
    const pt = (f, w) => ({ x: s.x + c * f - sn * w, y: s.y + sn * f + c * w });
    ctx.fillStyle = s.col; ctx.globalAlpha = 0.9;
    ctx.beginPath();
    for (const p of [pt(9, 0), pt(-2, 3), pt(-12, 0), pt(-2, -3)]) ctx.lineTo(p.x, p.y);
    ctx.closePath(); ctx.fill();
    return;
  }
  if (s.kind === 'boomerang') { ctx.globalAlpha = 1; ctx.strokeStyle = s.col; ctx.lineWidth = 3; ctx.lineCap = 'round'; boomerangPath(s.x, s.y, s.age * 20, 8); return; }
  if (s.kind === 'star') {
    // A spinning four-pointed star
    const a0 = s.life * 25;
    ctx.fillStyle = s.col; ctx.globalAlpha = 0.95; ctx.shadowBlur = glowBlur(6);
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
