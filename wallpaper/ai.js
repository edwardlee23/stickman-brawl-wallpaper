// AI: whom a fighter goes for, and which move it picks (issue #620)
import { cfg } from './config.js';
import { rand } from './util.js';
import { MOVES, SPECIALS } from './moves.js';
import { worldW, groundY, isEnemy, fighters } from './world.js';
import { FLOOR, platformAlt, span } from './platforms.js';
import { reachable } from './reach.js';
import { musicSpecial } from './music.js';
import { ruleTarget } from './rounds.js';

// ---------- Signature styles (issue #741) ----------
// With the setting on, each fighter has a main style (f.main), one of those that are on, whose
// moves it picks more often: together they weigh SIGNATURE[style] in pickMove, whether the style has
// two moves or eight. The other styles keep their weights, so a fighter still has a move at any distance.
// One weight a style, tuned so that each wins about as many rounds (#1013; scripts/balance.mjs counts
// them). What a main style crowds out are mostly the specials, the strongest moves (33.6 of all the
// weights of about 117): the more a strike style weighs, the less its fighter wins, and the more
// Specials weigh, the more. Judo, Wrestling, Magic and Ninjutsu win about as much at any weight here.
// Lower still, the strikes would no longer mark their fighter (#741), nor would Specials, which weigh
// less than without the setting: their own fighter still picks them more, 0.35 of its moves to 0.28,
// since every other fighter's main style crowds them out.
const SIGNATURE = { boxing: 60, muaythai: 55, taekwondo: 60, judo: 110, wrestling: 120, sumo: 65, capoeira: 60, super: 26, magic: 60, ninjutsu: 80 };
const signatureK = {};   // By style: how many times its moves' own weights that is
for (const m of MOVES) signatureK[m.style] = (signatureK[m.style] || 0) + m.w;
for (const m of SPECIALS) signatureK[m.style] = (signatureK[m.style] || 0) + m.w * 1.6;
for (const s in signatureK) signatureK[s] = SIGNATURE[s] / signatureK[s];
// Of the moves f may make, those of its main style, or all of them when none is
function favored(f, moves) {
  const own = f.main ? moves.filter(m => m.style === f.main) : [];
  return own.length ? own : moves;
}

// stay: what its present target's score gets on top: a little less, so that it keeps to one it has, or much more
// when it has waited there for too long (#1170)
function pickTarget(me, stay = -20) {
  const forced = ruleTarget(me); if (forced !== undefined) return forced;
  let best = null, bs = Infinity;
  for (const e of fighters) {
    if (!e.alive || !isEnemy(me, e) || e.state === 'grabbed') continue;   // Nobody goes for one the pointer holds (#1063)
    // Opponents already targeted by many fighters score lower, so big crowds split into several fights instead of one pile.
    let crowd = 0;
    for (const o of fighters) if (o !== me && o.alive && o.target === e) crowd++;
    const s = crowd * 30 + Math.abs(e.x - me.x) + Math.abs(e.z - me.z) * 2 + (e.hittable ? 0 : 80) +
      (e === me.target ? stay : 0) + rand(0, 40);
    if (s < bs) { bs = s; best = e; }
  }
  return best;
}
// Those who go for f, just up from the floor, let it act first: they waited for it to stand, so they were
// long ready, and struck in that very step, time after time (#1066). Longer than most of its own waits
// then (0.2 to 0.6 s). Nobody waits for a boss or a king: everyone goes for it, so they would all stop at
// once, and its health is tuned for a crowd that keeps pressing it (#1088)
const RISE_WAIT = 0.5;
function letAct(f) {
  if (f.boss || f.king) return;
  for (const o of fighters) if (o.target === f) o.cool = Math.max(o.cool, RISE_WAIT);
}
// The target's altitude seen from me's depth: its height above the surface it stands on or
// would land on, plus that surface's altitude at me's depth. A ledge top is at one screen height
// at every depth, so two fighters on one ledge are level whatever their depths (#350).
function altSeen(me, t) {
  return platformAlt(t.x, t.z, groundY(t.z) - t.alt) > 0 ? t.alt + me.z - t.z : t.alt;
}
function pickMove(me, t, dist) {
  let items = [];
  // Height is measured from the surface the fighter stands on, so a ledge is not the air
  const tAir = t && altSeen(me, t) - me.surfaceAlt() > 50, meAir = me.aloft();
  for (const m of MOVES) {
    if (!cfg.styles[m.style] || meAir) continue;
    items.push([m, m.w * (tAir ? 0.15 : 1)]);
  }
  for (const m of SPECIALS) {
    if (!cfg.styles[m.style] || m.reactive || (meAir && !m.air) || (t && !reachable(me, m, t))) continue;
    if (m.needWall && Math.min(me.x, worldW - me.x) > 320) continue;
    items.push([m, m.w * 1.6 * (tAir && m.antiAir ? 3 : 1) * musicSpecial()]);
  }
  // Every special of the styles that are on ruled out for this target, as from a ledge over it:
  // still one of those specials rather than a move of a style that is off (#459). On the ground it
  // waits to start until the fighter has moved to where it fits (see updIdle). Not in the air,
  // where it would start at once: the martial-arts moves below are never started there, so the
  // fighter waits instead (#338)
  if (!items.length && !meAir) {
    for (const m of SPECIALS) {
      if (!cfg.styles[m.style] || m.reactive) continue;
      if (m.needWall && Math.min(me.x, worldW - me.x) > 320) continue;
      items.push([m, m.w]);
    }
  }
  // Every style turned off, or no move of those on has room between the walls, as with Magic alone in
  // a very narrow world, where the shortest spell needs more distance than there is (#1039): fight
  // with all the martial-arts moves rather than stand still (see README)
  const [x0, x1] = span(FLOOR), room = m => cfg.styles[m.style] && !m.reactive && m.range[0] <= x1 - x0;
  if (!items.length || !(MOVES.some(room) || SPECIALS.some(room))) items = MOVES.map(m => [m, m.w]);
  if (me.main) for (const it of items) if (it[0].style === me.main) it[1] *= signatureK[me.main];
  // Given a distance, only the moves that reach it, when any of them does
  if (dist !== undefined) {
    const near = items.filter(([m]) => dist >= m.range[0] && dist <= m.range[1]);
    if (near.length) items = near;
  }
  let r = rand(0, items.reduce((s, it) => s + it[1], 0));
  for (const [m, w] of items) { r -= w; if (r <= 0) return m; }
  return items[items.length - 1][0];
}

export { pickTarget, letAct, altSeen, pickMove, favored };
