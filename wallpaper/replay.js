// Knockout replay: the last seconds of a round that ends on a knockout, played again (issue #620)
import { cfg } from './config.js';
import { clamp, ease } from './util.js';
import {
  ctx, SW, SH, S, worldW, groundY, fighters, setFighters, sparks, fx, shots, shake, setShake,
  lastKO, slowmoZoom, setSlowmoT
} from './world.js';
import { ledgeSnap, ledgePut } from './platforms.js';
import { Fighter } from './fighter.js';
import { fitFont } from './rounds.js';
import { items } from './items.js';
import { props } from './props.js';
import { weatherT, setWeatherT } from './weather.js';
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
// phase: null, 'tail' (the steps after the knockout) or 'play'; pos: the step drawn, from 0;
// at: the world point the view zooms toward, where the body knocked out lay as the round ended
const replay = { buf: [], phase: null, tail: 0, pos: 0, at: null };
function replayClear() { replay.buf.length = 0; replay.phase = null; replay.tail = 0; replay.pos = 0; replay.at = null; }
// Called by checkRound() as a round ends: a replay follows if one is on and there was a knockout
function startReplay() {
  if (!cfg.koReplay || !lastKO || !replay.buf.length) return;
  const f = lastKO, p = f.rag ? f.rag.pts.hip : { x: f.x, y: groundY(f.z) - f.alt };
  replay.at = { x: p.x, y: p.y }; replay.phase = 'tail'; replay.tail = REPLAY_TAIL;
}
// The fields of a fighter that drawing reads as they are; the rest are copied below
const SNAP_KEYS = ['id', 'team', 'hue', 'x', 'z', 'alt', 'state', 'invis', 'alpha', 'dash', 'vx', 'time', 'aura', 'move',
  'flash', 'king', 'facing', 'spin', 'st', 'ghost', 'hp', 'maxHp'];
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
function recordReplay() {
  replay.buf.push({ fighters: fighters.map(snapFighter), shots: shots.map(s => ({ ...s })), sparks: sparks.map(s => ({ ...s })),
    fx: fx.map(o => ({ ...o })), items: items.map(it => ({ ...it })), props: props.map(p => ({ ...p })), shake, wt: weatherT,
    // Where the ledges were, once one has drifted (#625)
    ledges: ledgeSnap() });
  if (replay.buf.length > REPLAY_STEPS) replay.buf.shift();
  // The slow-motion finish ends as the replay starts: its clock runs on real time, which the replay
  // does not hand it, so at 200-300% Speed, where the tail ends before the slow motion does, the
  // rest of it came back after the replay, zoom and all (#678). The replay ends on the plain view.
  if (replay.phase === 'tail' && --replay.tail <= 0) { replay.phase = 'play'; replay.pos = 0; setSlowmoT(-1); }
}
// Moves the replay on by real seconds; false once it has ended. A frame that passes the last
// step draws it, so the replay ends on the step the fight goes on from.
function replayRun(real) {
  const last = replay.buf.length - 1;
  if (replay.pos < last) { replay.pos = Math.min(replay.pos + real * REPLAY_RATE / STEP, last); return true; }
  replayClear();
  return false;
}
// The replay's zoom: in over the first 30% of it, out again over the last 15%, so it ends on the
// view the fight goes on with; null with Reduce motion on
function replayZoom() {
  if (cfg.reduceMotion || !replay.at) return null;
  const u = replay.pos / Math.max(1, replay.buf.length - 1);
  const z = 1 + REPLAY_ZOOM * ease(clamp(u / 0.3, 0, 1)) * (1 - ease(clamp((u - 0.85) / 0.15, 0, 1)));
  return { z, cx: clamp(replay.at.x * S, 0, SW), cy: clamp(replay.at.y * S, 0, SH) };
}
// This frame's zoom: the replay's while it plays, else the slow-motion finish's
const viewZoom = () => (replay.phase === 'play' ? replayZoom() : slowmoZoom());
// A body u of the way from its record a to its record b, as renderBetween() draws between steps
function lerpSnap(a, b, u) {
  if (!b || b.id !== a.id || !a.V || !b.V || Math.hypot(b.V.hip.x - a.V.hip.x, b.V.hip.y - a.V.hip.y) > LERP_JUMP) return a;
  const s = Object.assign(Object.create(Fighter.prototype), a), V = {};
  for (const k in a.V) V[k] = b.V[k] ? { x: a.V[k].x + (b.V[k].x - a.V[k].x) * u, y: a.V[k].y + (b.V[k].y - a.V[k].y) * u } : a.V[k];
  s.V = s.W = V;
  if (a.rag) s.rag = { pts: V };
  if (Math.abs(b.x - a.x) <= LERP_JUMP) s.x = a.x + (b.x - a.x) * u;
  return s;
}
// Draws the replay's frame: the recorded fight put in place of the live one for drawScene()
function renderReplay() {
  const n = replay.buf.length, i = clamp(Math.floor(replay.pos), 0, n - 1), u = replay.pos - i;
  const A = replay.buf[i], B = replay.buf[Math.min(i + 1, n - 1)];
  const bodies = u > 1e-9 && B !== A ? A.fighters.map((f, k) => lerpSnap(f, B.fighters[k], u)) : A.fighters;
  const lists = [[shots, A.shots], [sparks, A.sparks], [fx, A.fx], [items, A.items], [props, A.props]].map(([live, rec]) => [live, live.splice(0, live.length, ...rec)]);
  const liveFighters = fighters, liveShake = shake, liveWT = weatherT;
  setFighters(bodies); setShake(A.shake); setWeatherT(A.wt);   // The rain falls again with the replay
  const ledgesNow = ledgePut(A.ledges);
  try { drawScene(); }
  finally {
    ledgePut(ledgesNow);
    setFighters(liveFighters); setShake(liveShake); setWeatherT(liveWT);
    for (const [live, keep] of lists) live.splice(0, live.length, ...keep);
  }
}
// "REPLAY" with a red dot, in the top right corner, unzoomed
const REPLAY_TEXT = 'REPLAY';
// Sets ctx.font to the tag's and returns the tag's width without its dot
function replayTagWidth() {
  fitFont('900', 16, REPLAY_TEXT, worldW / 3);
  const m = ctx.measureText(REPLAY_TEXT).width;
  return typeof m === 'number' ? m : 0;   // A test's stub canvas may give no number
}
// Where the tag starts, its dot included, in world units: the score line keeps left of it (#728).
// Sets ctx.font.
const replayTagLeft = () => worldW - 12 - replayTagWidth() - 13;
function drawReplayTag() {
  const x = worldW - 12, y = 26;
  ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  const w = replayTagWidth();
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = '#000000'; ctx.strokeText(REPLAY_TEXT, x, y);
  ctx.fillStyle = '#ffffff'; ctx.fillText(REPLAY_TEXT, x, y);
  ctx.fillStyle = '#ff4d4d'; ctx.beginPath(); ctx.arc(x - w - 9, y - 6, 4, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

export {
  replay, replayClear, startReplay, recordReplay, replayRun, viewZoom, renderReplay, drawReplayTag, replayTagLeft
};
