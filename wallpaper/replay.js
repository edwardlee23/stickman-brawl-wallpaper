// Knockout replay: the last seconds of a round that ends on a knockout, played again (issue #620)
import { cfg } from './config.js';
import { clamp, ease } from './util.js';
import {
  ctx, SW, SH, S, worldW, worldH, groundY, fighters, setFighters, sparks, fx, shots, shake, setShake,
  lastKO, headRoom, slowmoZoom, setSlowmoT
} from './world.js';
import { ledgeSnap, ledgePut } from './platforms.js';
import { Fighter } from './fighter.js';
import { drawTitle, titleWidth } from './letters.js';
import { winSound } from './rounds.js';
import { items } from './items.js';
import { props } from './props.js';
import { weatherT, setWeatherT } from './weather.js';
import { crowd } from './background.js';
import { drawScene } from './render.js';
import { STEP, copyJoints, LERP_JUMP } from './main.js';

// ---------- Knockout replay ----------
// Knockout replay (optional, issue #624). While it is on, each step frame() takes records what
// render() draws (the bodies' drawn joints and what is drawn with them, shots, sparks, effects,
// items, the screen shake) into a buffer of the last REPLAY_STEPS steps, 2.5 s of game time.
// When a round ends on a knockout, the fight runs on for REPLAY_TAIL more steps, recorded too,
// with the win banner held back; then the buffer plays again through render() at REPLAY_RATE of
// real time (5 s for a full buffer, at any Speed), zooming toward the knockout and marked REPLAY,
// and the fight goes on from where it stood, under the win banner. No step runs during the
// replay, so the fight's random sequence, and the fight a seed gives, are those without it.
// A pause holds it; a resize or a settings change ends it at once and drops the buffer. With
// "Reduce flashing and screen shake" on it has no zoom and no shake, and drawFx() leaves out the
// flashes as it always does.
// Memory: a step's record holds a copy of each body's drawn joints and of the fields drawFighter()
// reads, and shallow copies of the shots, sparks, effects and items, whose point lists it shares.
// Nothing is kept with the setting off. At 16 fighters the full buffer (150 steps of 16 bodies)
// measured about 10 MB of heap in Node, the most it holds at any fighter count.
const REPLAY_STEPS = 150, REPLAY_TAIL = 45, REPLAY_RATE = 0.5, REPLAY_ZOOM = 0.3;
// The zoom keeps the hip of the body knocked out this far inside the picture, in world units before
// the zoom, and its center moves at most REPLAY_PAN a step to do so (issue #806)
const REPLAY_MARGIN = 60, REPLAY_PAN = 40;
// What the heads leave room for changes the zoom by at most this a step, a little less than the
// zoom's own way out does (#1036)
const REPLAY_ZOOM_PACE = 0.025;
// phase: null, 'tail' (the steps after the knockout) or 'play'; pos: the step drawn, from 0;
// at: where the body knocked out lay as the round ended, and id: its number; way: at each step the
// world point the view zooms toward, and the most it can zoom in there
const replay = { buf: [], phase: null, tail: 0, pos: 0, at: null, id: null, way: null };
// Every end of a replay comes through here, its last step or a cut, so the round it held back is announced here
function replayClear() {
  if (replay.phase) winSound();
  replay.buf.length = 0; replay.phase = null;   // A replay sets the rest as it starts
}
// Called by checkRound() as a round ends: a replay follows if one is on and there was a knockout
function startReplay() {
  if (!cfg.koReplay || !lastKO || !replay.buf.length) return;
  const f = lastKO, p = f.rag ? f.rag.pts.hip : { x: f.x, y: groundY(f.z) - f.alt };
  replay.at = { x: p.x, y: p.y }; replay.id = f.id; replay.phase = 'tail'; replay.tail = REPLAY_TAIL;
}
// The fields of a fighter that drawing reads as they are; the rest are copied below
const SNAP_KEYS = ['id', 'main', 'team', 'hue', 'x', 'z', 'alt', 'state', 'invis', 'alpha', 'dash', 'vx', 'time', 'aura', 'move',
  'flash', 'king', 'boss', 'facing', 'spin', 'gear', 'tag', 'st', 'ghost', 'hp', 'maxHp', 'entrance'];
// A copy of what drawing a fighter reads, as a Fighter, so its methods and getters still work
function snapFighter(f) {
  const s = Object.create(Fighter.prototype);
  for (const k of SNAP_KEYS) s[k] = f[k];
  const J = f.V || f.W;
  s.V = s.W = J ? copyJoints(J) : null;
  s.rag = f.rag && s.V ? { pts: s.V } : null;
  s.th = f.th ? { hx: f.th.hx, hy: f.th.hy } : null;
  s.held = f.held ? { kind: f.held.kind } : null;
  s.trail = f.trail.map(t => ({ p: t.p, life: t.life }));   // A trail's joints are never changed
  s.smear = f.smear.slice();                                 // Nor a smear's points
  const md = f.md, pt = o => o && { x: o.x, y: o.y };
  s.md = md && { ph: md.ph, w: md.w, O: pt(md.O), E: pt(md.E), clones: md.clones && md.clones.map(c => ({ x: c.x, alt: c.alt, fac: c.fac, a: c.a })) };
  return s;
}
// Copies of the things in a list; of is the live one, which tells it from the others in the next record (#825)
const snapList = list => list.map(o => ({ ...o, of: o }));
function recordReplay() {
  replay.buf.push({ fighters: fighters.map(snapFighter), shots: snapList(shots), sparks: snapList(sparks),
    fx: snapList(fx), items: snapList(items), props: snapList(props), shake, wt: weatherT, crowd: { ...crowd },
    // Where the ledges were, once one has drifted (#625)
    ledges: ledgeSnap() });
  if (replay.buf.length > REPLAY_STEPS) replay.buf.shift();
  // The slow-motion finish ends as the replay starts: its clock runs on real time, which the replay
  // does not hand it, so at 200-300% Speed, where the tail ends before the slow motion does, the
  // rest of it came back after the replay, zoom and all (#678). The replay ends on the plain view.
  if (replay.phase === 'tail' && --replay.tail <= 0) { replay.phase = 'play'; replay.pos = 0; replay.way = replayWay(); setSlowmoT(-1); }
}
// Moves the replay on by real seconds; false once it has ended. A frame that passes the last
// step draws it, so the replay ends on the step the fight goes on from.
function replayRun(real) {
  const last = replay.buf.length - 1;
  if (replay.pos < last) { replay.pos = Math.min(replay.pos + real * REPLAY_RATE / STEP, last); return true; }
  replayClear();
  return false;
}
// Where the view zooms toward at each step: where the body lay as the round ended, moved only as
// far as it takes to keep the body in the picture, before the knockout and as it flies on after it
// (issue #806). It is worked out at the full zoom: a point in the picture there and without the zoom
// is in it at every zoom between.
function replayWay() {
  const hips = replay.buf.map(r => r.fighters.find(f => f.id === replay.id)?.V?.hip || replay.at);
  const xs = keepIn(hips.map(p => p.x), replay.at.x, worldW), ys = keepIn(hips.map(p => p.y), replay.at.y, worldH);
  // Every head stays in at the top too, the zoom giving way before one goes up and coming back after it (#1036)
  const zs = replay.buf.map((r, i) => headRoom(ys[i], r.fighters)), n = zs.length;
  for (let i = 1; i < n; i++) zs[i] = Math.min(zs[i], zs[i - 1] + REPLAY_ZOOM_PACE);
  for (let i = n - 2; i >= 0; i--) zs[i] = Math.min(zs[i], zs[i + 1] + REPLAY_ZOOM_PACE);
  return xs.map((x, i) => ({ x, y: ys[i], z: zs[i] }));
}
// One axis of it: the center nearest to at, at each step, that keeps v in a picture size long. The
// center stays between 0 and size, so the view never shows past the picture's edge. Each step's
// limits reach the steps around it, looser by REPLAY_PAN a step, so the view starts early for a fast
// body or a teleport instead of jumping; where that leaves no room it takes the middle.
function keepIn(vs, at, size) {
  const z = 1 + REPLAY_ZOOM, m = Math.min(REPLAY_MARGIN * z, size / 2), n = vs.length;
  const lo = vs.map(v => clamp((v * z - size + m) / REPLAY_ZOOM, 0, size));
  const hi = vs.map(v => clamp((v * z - m) / REPLAY_ZOOM, 0, size));
  const reach = (i, j) => { lo[i] = Math.max(lo[i], lo[j] - REPLAY_PAN); hi[i] = Math.min(hi[i], hi[j] + REPLAY_PAN); };
  for (let i = 1; i < n; i++) reach(i, i - 1);
  for (let i = n - 2; i >= 0; i--) reach(i, i + 1);
  return lo.map((l, i) => (l > hi[i] ? (l + hi[i]) / 2 : clamp(at, l, hi[i])));
}
// The replay's zoom: in over the first 30% of it, out again over the last 15%, so it ends on the
// view the fight goes on with; null with Reduce motion on
function replayZoom() {
  if (cfg.reduceMotion || !replay.way) return null;
  const u = replay.pos / Math.max(1, replay.buf.length - 1);
  const full = 1 + REPLAY_ZOOM * ease(clamp(u / 0.3, 0, 1)) * (1 - ease(clamp((u - 0.85) / 0.15, 0, 1)));
  const i = Math.floor(replay.pos), a = replay.way[i], b = replay.way[Math.min(i + 1, replay.way.length - 1)], k = replay.pos - i;
  // (Not between two steps with room to spare: from Infinity there is no way to Infinity)
  const room = a.z === b.z ? a.z : a.z + (b.z - a.z) * k;
  return { z: Math.min(full, room), cx: clamp((a.x + (b.x - a.x) * k) * S, 0, SW), cy: clamp((a.y + (b.y - a.y) * k) * S, 0, SH) };
}
// This frame's zoom: the replay's while it plays, else the slow-motion finish's
const viewZoom = () => (replay.phase === 'play' ? replayZoom() : slowmoZoom());
// What moves of a shadow clone, in the replay and in the live fight (#851)
const CLONE_KEYS = ['x', 'alt', 'a', 'fac'];
// Whether f gathers a fireball or a beam between its hands
const charging = f => f.md?.ph === 'charge';
// A body u of the way from its record a to its record b, as renderBetween() draws between steps
function lerpSnap(a, b, u) {
  if (!b || b.id !== a.id || !a.V || !b.V || Math.hypot(b.V.hip.x - a.V.hip.x, b.V.hip.y - a.V.hip.y) > LERP_JUMP) return a;
  const s = Object.assign(Object.create(Fighter.prototype), a), V = {};
  for (const k in a.V) V[k] = b.V[k] ? { x: a.V[k].x + (b.V[k].x - a.V[k].x) * u, y: a.V[k].y + (b.V[k].y - a.V[k].y) * u } : a.V[k];
  s.V = s.W = V;
  if (a.rag) s.rag = { pts: V };
  for (const k of ['x', 'z', 'alt', 'gear', 'tag', 'entrance']) s[k] = between(a[k], b[k], u);
  s.th = between(a.th, b.th, u);   // The path of a throw, which its shadow follows (#851)
  if (charging(a) && charging(b)) for (const k of ['st', 'time']) s[k] = between(a[k], b[k], u);   // (#900)
  if (a.md && b.md) {
    // A beam's ends and width, and the shadow clones (#851)
    const A = a.md, B = b.md, way = (p, q, ks) => { const o = { ...p }; for (const k of ks) o[k] = between(p[k], q[k], u); return o; };
    s.md = way(A, B, ['O', 'E', 'w']);
    if (A.clones && B.clones) s.md.clones = A.clones.map((c, i) => way(c, B.clones[i], CLONE_KEYS));
  }
  return s;
}
// What moves of a shot, spark, effect, item or prop: its place and speed, the clocks that turn or
// fade it, and the lines of a crack and the chips a drifting ledge carries (#825). The live fight
// goes by the same list between two steps (takeBefore), so neither can miss what the other glides (#866)
const GLIDE_KEYS = ['x', 'y', 'z', 'alt', 'vx', 'vy', 't', 'age', 'life', 'lines', 'bits'];
// The value u of the way from a to b, and so for each value in a list or an object; a itself where
// it jumped or is no number
function between(a, b, u) {
  if (typeof a === 'number') return Math.abs(b - a) <= LERP_JUMP ? a + (b - a) * u : a;
  if (a === b || !a || !b || typeof a !== 'object') return a;
  const o = Array.isArray(a) ? [] : {};
  for (const k in a) o[k] = between(a[k], b[k], u);
  return o;
}
// The things of list A u of the way to where list B, the next record's, has them. One that is not in
// B ends between the two, and is drawn as it is (#825)
function lerpList(A, B, u) {
  const next = new Map(B.map(o => [o.of, o]));
  return A.map(a => {
    const b = next.get(a.of), o = { ...a };
    if (b) for (const k of GLIDE_KEYS) if (k in a) o[k] = between(a[k], b[k], u);
    return o;
  });
}
// Draws the replay's frame: the recorded fight put in place of the live one for drawScene()
function renderReplay() {
  const n = replay.buf.length, i = clamp(Math.floor(replay.pos), 0, n - 1), u = replay.pos - i;
  const A = replay.buf[i], B = replay.buf[Math.min(i + 1, n - 1)];
  const mid = u > 1e-9 && B !== A;   // Between two records: all that moves is drawn on the way (#825)
  const bodies = mid ? A.fighters.map((f, k) => lerpSnap(f, B.fighters[k], u)) : A.fighters;
  const lists = Object.entries({ shots, sparks, fx, items, props }).map(([k, live]) => [live, live.splice(0, live.length, ...(mid ? lerpList(A[k], B[k], u) : A[k]))]);
  const liveFighters = fighters, liveShake = shake, liveWT = weatherT, liveCrowd = { ...crowd };
  setFighters(bodies); setShake(A.shake); setWeatherT(between(A.wt, B.wt, u));   // The rain falls again with the replay
  Object.assign(crowd, between(A.crowd, B.crowd, u));   // And the arena's crowd jumps up as it did (#954)
  const ledgesNow = ledgePut(between(A.ledges, B.ledges, u));
  try { drawScene(); }
  finally {
    ledgePut(ledgesNow);
    setFighters(liveFighters); setShake(liveShake); setWeatherT(liveWT);
    Object.assign(crowd, liveCrowd);
    for (const [live, keep] of lists) live.splice(0, live.length, ...keep);
  }
}
// "REPLAY" with a red dot, in the top right corner, unzoomed, lettered in drawn strokes (#731)
const REPLAY_TEXT = 'REPLAY', REPLAY_PX = 16;
// The tag's width without its dot, as drawTitle letters it, shrunk to a third of the screen
const replayTagWidth = () => titleWidth(REPLAY_TEXT, REPLAY_PX, worldW / 3);
// Where the tag starts, its dot included (centred 7 left of the letters, radius 4), in world
// units: the score line keeps left of it (#728)
const replayTagLeft = () => worldW - 12 - replayTagWidth() - 11;
function drawReplayTag() {
  const x = worldW - 12, y = 26;
  const { x0 } = drawTitle(REPLAY_TEXT, x, y, REPLAY_PX, worldW / 3, 'right', '#ffffff', 4, 0.9);
  ctx.globalAlpha = 0.9; ctx.fillStyle = '#ff4d4d'; ctx.beginPath(); ctx.arc(x0 - 7, y - 6, 4, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

export {
  replay, replayClear, startReplay, recordReplay, replayRun, viewZoom, renderReplay, drawReplayTag, replayTagLeft,
  between, charging, CLONE_KEYS, GLIDE_KEYS
};
