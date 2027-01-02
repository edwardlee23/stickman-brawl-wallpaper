// The canvas and the world's size, the resize, and the fight's shared state: the fighters,
// screen shake, hit stops, slow motion and stats (issue #620). Other modules change this state
// through its setters, as an imported binding cannot be assigned.
import { cfg } from './config.js';
import { clamp, ease } from './util.js';
import { VICTORIES } from './skeleton.js';
import { FLOOR, ledges, layoutPlatforms, relandThrows, settleFx, placeOn } from './platforms.js';
import { ragView } from './ragdoll.js';
import { newRound, ladderQueue, layoutWaiting, onSides } from './rounds.js';
import { items } from './items.js';
import { placeProps } from './props.js';
import { bgHash } from './background.js';
import { replayClear, viewZoom } from './replay.js';
import { headTop } from './render.js';

// ---------- Canvas and world ----------
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let SW = 0, SH = 0, dpr = 1, S = 1, worldW = 0, worldH = 0, floorTop = 0;
const DEPTH = 120;           // Front-to-back depth, so a crowd doesn't stand on one line
const G = 1400;              // Comic gravity: jump high, fall fast
const groundY = z => floorTop + z;
// A standing figure's health bar tops out about 110 above its feet; the highest altitude
// keeps it on screen, which matters at large figure sizes, where the screen is short
const FIG_TOP = 110;
const maxAlt = z => groundY(z) - FIG_TOP;

// ---------- Resize ----------
let laidOut = false;         // Whether the world has had a real (non-zero) size yet
// Set when resize() clears the canvas, or when a setting changes; a paused frame, or one an FPS
// limit skips (#821), then draws once, so a resize while Wallpaper Engine has the wallpaper paused
// does not leave the screen blank (issue #256), and a setting changed then shows at once (issue #307)
let redraw = false;
function setRedraw(v) { redraw = v; }
function resize() {
  // A window that is 0 in either dimension (a page opened hidden, a 0-size frame) has no
  // world to lay out: dividing by it would put every fighter at NaN or Infinity. Keep the
  // last layout and wait for a real size.
  if (!(window.innerWidth > 0 && window.innerHeight > 0)) return;
  // A replay drawn from the world as it was laid out before would not fit this one (#624)
  replayClear();
  dpr = window.devicePixelRatio || 1;
  SW = window.innerWidth; SH = window.innerHeight;
  canvas.width = Math.round(SW * dpr); canvas.height = Math.round(SH * dpr);
  redraw = true;
  canvas.style.width = SW + 'px'; canvas.style.height = SH + 'px';
  S = cfg.scale * SH / 540;
  const oldW = worldW;
  worldW = SW / S; worldH = SH / S;
  floorTop = worldH * 0.74 - DEPTH / 2;
  layoutPlatforms();
  // Fighters placed before the first real size stood on a 0-wide floor; spread them over this one
  if (!laidOut) { laidOut = true; if (fighters.length) { newRound(); return; } }
  // Under Ladder rules the bout keeps its place across the screen and the waiting rows are laid
  // out again for the new width, or a narrower screen piles them all at the wall (issue #312)
  const ladder = ladderQueue.some(f => f.state === 'wait');
  for (const f of fighters) {
    // A fighter held to a side wall (splatted on it, running up it) stays against that wall,
    // or a wider screen leaves it hanging in mid-air (issue #388)
    const wall = f.state === 'splat' ? f.splatSide : f.md && f.md.ph === 'climb' ? f.md.dir : 0;
    if (wall > 0 && oldW > 0) f.x += worldW - oldW;
    else if (ladder && oldW > 0 && !wall && f.state !== 'wait' && !f.rag) f.x *= worldW / oldW;
    f.x = placeOn(FLOOR, f.x);
    // A body lying or getting up reaches past its x: brought whole inside the walls, as each
    // step does (update()), so a paused frame does not draw its head past a narrower wall
    if (LYING.has(f.state)) f.inWalls();
    else if (!f.rag && f.state !== 'splat' && f.state !== 'wait') f.headInWalls();
    // A thrown fighter is drawn along the throw's path, so that moves the same way (issue #388)
    if (f.state === 'thrown' && f.th) {
      for (const k of ['hx0', 'hx1', 'hx']) f.th[k] = placeOn(FLOOR, ladder && oldW > 0 ? f.th[k] * worldW / oldW : f.th[k]);
    }
    // A body at rest no longer simulates, so slide it whole back inside a narrower screen
    if (f.rag) {
      const xs = Object.values(f.rag.pts).map(o => o.x);
      const lo = Math.min(...xs), hi = Math.max(...xs);
      const dx = hi > worldW - 4 ? Math.max(worldW - 4 - hi, 4 - lo) : lo < 4 ? 4 - lo : 0;
      if (dx) for (const o of Object.values(f.rag.pts)) { o.x += dx; o.px += dx; }
    }
  }
  relandThrows();
  if (ladder) {
    const wait = ladderQueue.filter(f => f.state === 'wait');
    layoutWaiting(wait.filter(f => f.facing > 0), wait.filter(f => f.facing < 0));
  }
  // The joints drawn are taken once a step; a frame drawn before the next one (paused, or
  // in a hit stop) would show the bodies where they stood before the resize (issue #388)
  // An ease under way (ease.js) is over: its joints are in the world as it was before the resize
  for (const f of fighters) if (f.W) { f.ease = f.drawn = null; f.tag = undefined; f.W = f.rag ? f.rag.pts : f.joints(); f.V = f.rag ? ragView(f.rag) : f.viewJoints(); }
  // Items on the floor too, or one left past the edge could never be picked up. One on a ledge keeps its
  // place across the screen, as the ledges do: left where it was, it could fall onto another's (#1064).
  // layoutPlatforms has it falling, as it has any above the floor
  for (const it of items) it.x = clamp(ledges().length && !it.rest ? it.x * worldW / oldW : it.x, 40, worldW - 40);
  // The props slide along their surfaces once the bodies and the items are where the resize puts
  // them, so one is not slid onto a body lying there (#677) and no item is left inside one (#755)
  placeProps();
  // A lightning mark moves as the fighters do, a whirlwind and spikes too (#1131), and the bolt falls on it, or a narrower screen leaves
  // both past the wall (issue #753)
  for (const o of fx) {
    if (o.type !== 'mark' && o.type !== 'wind' && o.type !== 'spike') continue;
    o.x = placeOn(FLOOR, ladder && oldW > 0 ? o.x * worldW / oldW : o.x);
  }
  // A crack in the right wall moves with that wall, or it floats mid-screen (issue #388), and so
  // do the chips flung off it (issue #500)
  if (oldW > 0 && worldW !== oldW) {
    for (const o of fx) {
      if (o.type === 'debris' && o.x === oldW) { o.x = worldW; continue; }
      if (o.type !== 'crack' || o.kind !== 'wall' || o.x !== oldW) continue;
      const dx = worldW - oldW;
      o.x = worldW;
      for (const pts of o.lines) for (const p of pts) p[0] += dx;
    }
  }
  settleFx();   // Once the marks and the wall's chips are where the resize puts them
}

// Told apart with normal vision and without red or green cones, as drawn on a dark and on a light
// background: the green leans to blue and the yellow is a little deep for that (issue #865)
const TEAM_COLOR = ['#ff6b6b', '#4dabf7', '#ffcc00', '#00e699'];
const TEAM_NAME = ['RED', 'BLUE', 'YELLOW', 'GREEN'];
// The states a strike that got through leaves its target in, rather than blocked or shielded
const LANDED = new Set(['hit', 'fall', 'launched', 'frozen', 'ko']);
const HIT_STATES = new Set(['idle', 'air', 'attack', 'hit', 'block', 'launched', 'splat', 'frozen']);
const SOLID = new Set(['idle', 'attack', 'hit', 'block', 'frozen']);
// States in which a fighter lies or turns between lying and standing, kept inside the walls (issue #244)
const LYING = new Set(['fall', 'down', 'getup']);
const SUB_STATES = new Set(['idle', 'air', 'attack', 'hit', 'block']);   // States a substitution can be made from
const isEnemy = (a, b) => a !== b && (!onSides() || a.team !== b.team);

let fighters = [];
function setFighters(v) { fighters = v; }
const sparks = [], fx = [], shots = [];
let shake = 0, freeze = 0, freezeGap = 0;
// The strongest shake there is, in px at 1080p: the Picture background is painted that much larger
// than the screen on every side (issue #988)
const SHAKE_MOST = 13;
function setShake(v) { shake = Math.min(v, SHAKE_MOST); }
function setFreeze(v) { freeze = v; }
function setFreezeGap(v) { freezeGap = v; }
// Hit stop: the whole fight pauses for t seconds of game time at a hit. After one ends, the
// fight runs at least FREEZE_GAP times as long before a new one can start, so with many
// fighters hit stops take at most a small share of the time and Speed is still honored.
// A hit inside a hit stop (a knockout on the same blow, say) may still lengthen it.
// A knockout, the biggest moment of a fight, does not wait for the gap of a plain hit (issue #1163),
// only for KO_GAP s of fight after the stop of another knockout: the gap that one left says how long ago it was.
const FREEZE_GAP = 12, KO_STOP = 0.16, KO_GAP = 0.5;
function hitStop(t) {
  if (freeze <= 0 && freezeGap > (t < KO_STOP ? 0 : KO_STOP * FREEZE_GAP - KO_GAP)) return;
  freeze = Math.max(freeze, t);
  freezeGap = Math.max(freezeGap, freeze * FREEZE_GAP);
}
// The victory pose a winner strikes: one of VICTORIES, by the round and the fighter, so each
// round's winners vary without drawing from fightRand
const victoryOf = f => Math.floor(bgHash(stats.rounds * 37.3 + f.id * 5.7 + 0.5) * VICTORIES.length);
const BREATH = 2.4;   // Radians a second of a standing fighter's breath, about one breath in 2.6 s
// Slow-motion finish (optional, issue #90): the knockout that ends a round runs game time at a
// quarter for SLOWMO_HOLD s of real time, then eases back to full speed over SLOWMO_EASE s.
// Unless motion is reduced, the view also zooms in up to 1 + SLOWMO_ZOOM times toward the
// fighter knocked out, and back out as the slow motion ends.
const SLOWMO_HOLD = 0.8, SLOWMO_EASE = 0.4, SLOWMO_ZOOM = 0.4, SLOWMO_ZOOM_IN = 0.2;
const HEAD_GAP = 2;          // Kept between a head and the top of the screen by a zoom, in world units before it
let slowmoT = -1, slowmoOn = null, lastKO = null;   // slowmoT: real time since it began, -1 when off
// The most this frame's zoom may be: as a head comes down or is gone at once, the zoom goes back in no
// faster than at its fastest on the way in, a frame at a time from what the last one drew (#1036)
const SLOWMO_ZOOM_PACE = 2 * SLOWMO_ZOOM / SLOWMO_ZOOM_IN;
let slowmoMost = Infinity;
function setSlowmoT(v) { slowmoT = v; }
function setSlowmoOn(v) { slowmoOn = v; }
function setLastKO(v) { lastKO = v; }
// The world transform render() last drew with, in CSS pixels: screen = world * S * z + (x, y).
// A click is turned back into world units with it, zoom and screen shake included.
let view = { z: 1, x: 0, y: 0 };
function setView(v) { view = v; }
// Where in the world the pointer event e is, as render() last drew it
const worldAt = e => ({ x: (e.clientX - view.x) / (S * view.z), y: (e.clientY - view.y) / (S * view.z) });
// The slow motion takes the place of the knockout's hit stop: a hit stop counted in game time
// would last four times as long under it and hold the body still for most of it (issue #495)
function startSlowmo() { if (cfg.slowmo) { slowmoT = 0; slowmoMost = Infinity; slowmoOn = lastKO; freeze = 0; } }
// 1 while time is slow, easing to 0 as full speed comes back
function slowmoLevel() {
  if (slowmoT < 0) return 0;
  return slowmoT < SLOWMO_HOLD ? 1 : 1 - ease(clamp((slowmoT - SLOWMO_HOLD) / SLOWMO_EASE, 0, 1));
}
// The share of real time this frame runs as game time; moves the slow motion on by real seconds
function slowmoRate(real) {
  if (slowmoT < 0) return 1;
  const k = slowmoLevel(), zm = slowmoZoom();   // The bodies are still as the last frame drew them, so its zoom
  slowmoMost = zm ? zm.z + SLOWMO_ZOOM_PACE * real : Infinity;
  slowmoT += real;
  if (slowmoT >= SLOWMO_HOLD + SLOWMO_EASE) slowmoT = -1;
  return 1 - 0.75 * k;
}
// The most the view can zoom in about the world height y with the heads of the bodies in list, as
// they are drawn and with what they wear (headTop, #1068), still under the top of the screen: 200%
// Figure size leaves little over them (#1036). Infinity where none is above y; a head out of the
// picture as it is holds it at 1.
function headRoom(y, list) {
  let z = Infinity;
  for (const f of list) {
    if (!f.V || f.invis) continue;
    const top = Math.max(0, headTop(f) - HEAD_GAP);
    if (top < y) z = Math.min(z, y / (y - top));
  }
  return z;
}
// This frame's slow-motion zoom: the scale z and the screen point (cx, cy) it zooms about,
// which stays where it is on screen; null when there is none
function slowmoZoom() {
  if (slowmoT < 0 || cfg.reduceMotion) return null;
  const full = 1 + SLOWMO_ZOOM * ease(clamp(slowmoT / SLOWMO_ZOOM_IN, 0, 1)) * slowmoLevel();
  // The hip as it is drawn, between two steps: at a quarter of the speed a step comes every fourth frame (#879)
  const f = slowmoOn, p = !f ? { x: worldW / 2, y: worldH / 2 } : f.rag ? (f.V ?? f.rag.pts).hip : { x: f.x, y: groundY(f.z) };
  const y = clamp(p.y, 0, worldH);
  return { z: Math.min(full, headRoom(y, fighters), slowmoMost), cx: clamp(p.x * S, 0, SW), cy: y * S };
}
// Replaces the world transform with one zoomed in about the knocked-out fighter, which stays
// where it is on screen; (ox, oy) is the screen shake
function slowmoView(ox, oy) {
  const zm = viewZoom();
  if (!zm) return;
  const { z, cx, cy } = zm;
  view = { z, x: ox * z + cx * (1 - z), y: oy * z + cy * (1 - z) };
  ctx.setTransform(dpr * S * z, 0, 0, dpr * S * z, view.x * dpr, view.y * dpr);
}
const stats = { att: {}, hits: {}, whiff: 0, blocked: 0, shielded: 0, subs: 0, ko: 0, rounds: 0, throws: 0, launches: 0, combos: 0, splats: 0, clashes: 0, parries: 0, counters: 0, standoffs: 0, sfx: {} };

export {
  ctx, SW, SH, dpr, S, worldW, worldH, floorTop, DEPTH, G, groundY, FIG_TOP, maxAlt, redraw,
  setRedraw, resize, TEAM_COLOR, TEAM_NAME, LANDED, HIT_STATES, SOLID, LYING,
  SUB_STATES, isEnemy, fighters, setFighters, sparks, fx, shots, shake, freeze, freezeGap, SHAKE_MOST, setShake, setFreeze,
  setFreezeGap, KO_STOP, hitStop, victoryOf, BREATH, lastKO, setSlowmoT, setSlowmoOn, setLastKO, view,
  setView, worldAt, startSlowmo, slowmoRate, headRoom, slowmoZoom, slowmoView, stats
};
