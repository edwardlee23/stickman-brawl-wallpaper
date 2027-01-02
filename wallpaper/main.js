// Stickman Brawl: a comic-style web wallpaper for Wallpaper Engine.
// Skeleton poses interpolate between keyframes; fighters run on walls, fire energy blasts and knock each other into walls; a KO switches to a verlet ragdoll.
// The entry module (issue #620): the fight's step (update), the main loop, the knockout replay's
// hook-up, Wallpaper Engine's settings, the click blast and the debug hook, then the start. It
// imports every other module in a fixed order, which is the order they run in.
import { cfg, SEED } from './config.js';
import { clamp, sgn } from './util.js';
import { L, JOINTS, GUARD, VICTORIES, TAUNTS, fk, WALK, walkPose } from './skeleton.js';
import { MOVES, SUPER, MAGIC, NINJA, FOLLOW, MOVE_BY } from './moves.js';
import {
  worldW, floorTop, DEPTH, groundY, redraw, setRedraw, resize, SOLID, LYING, isEnemy, fighters,
  sparks, fx, shots, shake, freeze, freezeGap, setShake, setFreeze, setFreezeGap, victoryOf,
  setSlowmoT, worldAt, slowmoRate, stats
} from './world.js';
import {
  layoutPlatforms, relandThrows, settleFx, ledgeOf, span, firstHitDown, ragPlatform, ragCorners, ledges, driftSetting,
  driftKeep, driftLedges
} from './platforms.js';
import { crack, impact, blastThrow } from './fx.js';
import { snd, sfx, soundSetVolume, soundSetPaused } from './sound.js';
import { pushRag, ragView } from './ragdoll.js';
import { hitTest } from './reach.js';
import { pickTarget, pickMove } from './ai.js';
import { music, musicReset } from './music.js';
import { COMBO_NEXT, COMBO_MAX } from './hits.js';
import { LOOK, LAG } from './motion.js';
import {
  roundOver, roundTime, setRoundTime, score, newRound, winnerText, checkRound, tourney, bracketBox,
  roundRulesStep, dealStyles
} from './rounds.js';
import { takeJoints } from './ease.js';
import { shaken } from './contact.js';
import { paceCut } from './entrance.js';
import { updateShots } from './shots.js';
import {
  items, spawnItem, clearItems, STAFF_STRIKES, STAFF_MOVE, staffTip, withStaff, steerBoomerang,
  updateItems
} from './items.js';
import {
  props, propsLaid, layoutProps, placeProps, breakProp, standClear, bodiesBreakProps
} from './props.js';
import { weather, weatherT, setWeatherT, weatherPicked, pickWeather } from './weather.js';
import { parseNames, nameOf, gearOf, colorOf, stepTag, render } from './render.js';
import { bg, loadPicture, repaint, crowd, crowdStep, stepScene, shownTheme } from './background.js';
import { replay, replayClear, recordReplay, replayRun, between, charging, CLONE_KEYS, GLIDE_KEYS } from './replay.js';
import { newLeapSteps, LATE, keepChains } from './specials.js';
import { takeHold, dragTo, endDrag, letGo, stepHold, flungHits } from './drag.js';

// A smear frame: through a strike's active time, the band its lead limb sweeps over the last
// SMEAR_AGE seconds is drawn as a faded fill (drawFighter), so a fast kick reads as a blur of motion
const SMEAR_AGE = 0.07;   // Seconds of the sweep a smear covers
const SMEAR_ROOT = { hF: 'eF', hB: 'eB', eF: 'sh', eB: 'sh', fF: 'kF', fB: 'kB', kF: 'hip', kB: 'hip' };
function updSmear(f, landed) {
  const m = f.move, D = f.V || f.W;
  const on = f.state === 'attack' && m && !m.type && SMEAR_ROOT[m.hit] && !f.rag && D &&
    f.st >= m.wind && f.st < m.wind + m.act;
  if (!on) { f.smear.length = 0; return; }
  const e = D[m.hit], r = D[SMEAR_ROOT[m.hit]];
  // A step that took no time adds nothing, so the list only ever holds SMEAR_AGE seconds. A strike that has landed
  // is drawn farther on in the same step (#1164), and its smear goes on to there
  if (!landed && f.smear.length && f.time <= f.smear[f.smear.length - 1].t) return;
  f.smear.push({ t: f.time, ex: e.x, ey: e.y, rx: r.x, ry: r.y });
  while (f.time - f.smear[0].t > SMEAR_AGE) f.smear.shift();
}
// Moves f's depth by dz in the spread below. One standing on a ledge keeps its feet on the top,
// as a step in depth of its own does (platformBase, #588): its altitude is the top's at the new
// depth, or the one moved to the front stood below the top, in mid-air, and dropped through the
// ledge in whatever move it made (#719)
function spreadDepth(f, dz) {
  const z = clamp(f.z + dz, 0, DEPTH);
  if (ledgeOf(f) && !f.aloft()) f.alt += groundY(z) - groundY(f.z);
  f.z = z;
}
// Keeps apart the fighters that stand closer than APART. Each one steps to the middle between the
// nearest bodies it touches on its left and right, a side with none counting as APART away, so two
// alone end APART from each other in one step. Every step is worked out before any body moves, so
// neither of two goes past the middle between them: they never swap sides, and a crowd's pushes
// never add up into a jump (#964). News of the crowd's edge travels one body inward a pass:
// PASSES of them open a crowd at least as fast as adding the pushes up did (two leave teammates
// slower), and what a body moves in all of them together stays within PUSH_MAX, the most that one
// other body pushes it. That limit keeps the order too, as it is the same for every body.
const APART = 16, PUSH_MAX = APART / 2, PASSES = 4;
function keepApart() {
  // A wall runner on its way to the wall runs past whoever stands in the way: pushed back by a
  // target between it and the wall, it ran in place until the move timed out (#530). So does one that
  // dashes through its target (#1131)
  const passing = f => f.state === 'attack' && f.move && (f.move.type === 'wallrun' && f.md.ph === 'run' || f.move.type === 'flash' && f.md.ph === 'dash');
  // Height above the floor or ledge it stands on, so fighters on one ledge are pushed apart too.
  // One standing on a ledge is pushed no further than its end: 1-2 px past it, each step it turned
  // to air, its walk brought it back to land and the push moved it off again (#503)
  const crowd = fighters.filter(f => SOLID.has(f.state) && f.alt - f.surfaceAlt() <= 20 && !passing(f))
    .map(f => ({ f, x0: f.x, ends: span(ledgeOf(f)) }));
  for (let pass = 0; pass < PASSES; pass++) {
    for (const c of crowd) c.left = c.right = APART;   // The room on each side
    for (let i = 0; i < crowd.length; i++) {
      const a = crowd[i].f;
      for (let j = i + 1; j < crowd.length; j++) {
        const b = crowd[j].f, dx = b.x - a.x, gap = Math.abs(dx), dz = b.z - a.z, adz = Math.abs(dz);
        if (gap >= APART || adz > 10 || Math.abs(b.alt - a.alt) > 20) continue;
        const [l, r] = (dx !== 0 ? dx > 0 : a.id < b.id) ? [crowd[i], crowd[j]] : [crowd[j], crowd[i]];
        l.right = Math.min(l.right, gap);
        r.left = Math.min(r.left, gap);
        // Teammates bunched together also spread front to back
        if (pass === 0 && !isEnemy(a, b)) {
          const sz = dz !== 0 ? sgn(dz) : (a.id < b.id ? 1 : -1), pz = (10 - adz) * 0.08;
          spreadDepth(a, -sz * pz); spreadDepth(b, sz * pz);
        }
      }
    }
    for (const { f, x0, ends, left, right } of crowd) {
      if (left !== right) f.x = clamp(clamp(f.x + (right - left) / 2, x0 - PUSH_MAX, x0 + PUSH_MAX), ends[0], ends[1]);
    }
  }
}
function update(dt, real = dt) {
  newLeapSteps();
  for (const f of fighters) f.jolt = 0;
  if (weather) setWeatherT(weatherT + dt);
  driftLedges(dt);   // Moving platforms (#625): nothing drifts with the setting off
  roundRulesStep();
  // Whoever is free to choose what to do does so once all the others have taken the step, and none of the
  // free moves on until all of them have chosen. One after another in the list, the later of two saw the
  // earlier one step into its reach or get up a step before it was seen itself, struck first, and won
  // more rounds (#982)
  const free = fighters.filter(f => f.state === 'idle' || f.state === 'air');
  // Those in a special that goes by the others come between the two, by the same rule: each finds whom it
  // hits before any of them moves. The hits land at the end of the step, with the strikes (#993)
  const late = fighters.filter(f => f.state === 'attack' && LATE.has(f.move.type));
  for (const f of fighters) if (!free.includes(f) && !late.includes(f)) f.update(dt);
  for (const f of late.filter(l => l.update(dt, true))) f.travel(dt);
  const moving = free.filter(f => f.update(dt, true));
  for (const f of moving) f.travel(dt);
  for (const f of fighters) f.warnStrike();   // A strike begun just now, once all have moved (#965)
  keepApart();
  if (props.length) standClear(dt);
  for (const f of fighters) {
    // Here, once for every way into these states (a fall, a landing from a launch or a throw),
    // and before the joints are taken, so a ragdoll made from them starts where the body lay
    if (LYING.has(f.state)) f.inWalls();
    else if (!f.rag && f.state !== 'splat' && f.state !== 'wait') f.headInWalls();
    f.W = f.rag ? f.rag.pts : takeJoints(f);
    f.stepLook(dt);   // After the joints: the drawn body's facing follows an ease that starts
    paceCut(f, dt);
    f.V = f.rag ? ragView(f.rag) : f.viewJoints();
    stepTag(f, dt);
    updSmear(f);
    if (f.koPending) { f.koPending = false; f.ko(0, -40); f.W = f.rag.pts; }
    // Afterimages
    if (f.trailOn && !f.invis) {
      f.trailT -= dt;
      if (f.trailT <= 0) {
        f.trailT = 0.03;
        const snap = {};
        const D = f.V || f.W;
        for (const k of JOINTS) snap[k] = { x: D[k].x, y: D[k].y };
        f.trail.push({ p: snap, life: 1 });
        if (f.trail.length > 10) f.trail.shift();
      }
    }
    for (let i = f.trail.length - 1; i >= 0; i--) {
      f.trail[i].life -= dt * 3.5;
      if (f.trail[i].life <= 0) f.trail.splice(i, 1);
    }
  }
  if (props.length) bodiesBreakProps();
  flungHits();
  const met = fighters.flatMap(f => [...f.struck.splice(0), f.checkHit()].map(h => ({ f, h })))
    .filter(o => o.h).sort((a, b) => a.h.order - b.h.order);
  for (const { f, h } of met) f.landHit(h, met.some(o => o.h.e === f));
  for (const { f, h } of met) {
    f.showContact(h);
    // The smear goes on to where the limb is drawn now
    if (f.contact?.left === 1) { f.V = f.viewJoints(); updSmear(f, true); }
  }
  updateShots(dt);
  keepChains();
  updateItems(dt);
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 300 * dt; s.life -= dt * 2.5;
    if (s.life <= 0) sparks.splice(i, 1);
  }
  for (let i = fx.length - 1; i >= 0; i--) {
    fx[i].t += dt;
    if (fx[i].t >= fx[i].dur) fx.splice(i, 1);
  }
  checkRound(dt, real);
  stepHold(real);   // Once the round is judged: one that ends or starts ends a hold (#1063)
  crowdStep(dt, roundOver);
  stepScene(dt);
}

// ---------- Main loop ----------
// The fight runs in steps of exactly STEP s of game time (issue #619). Each frame adds its share
// of game time to acc, as the real time since the last frame times Speed and the slow-motion
// rate, and the steps (and hit stops) spend it; what is left carries over to the next frame,
// so the steps, and with them the fight a seed gives, are the same at any refresh rate and
// Speed. A step is taken as soon as acc is above 0, so acc is never more than a step below 0
// after the steps: the fight runs up to one step ahead of the frame, and render() draws the
// bodies, shots, sparks, items and effects that share of a step back between the last two steps.
// real is capped at 0.2 s, so 300% needs at most 36 steps.
const STEP = 1 / 60;
let paused = false, last = performance.now(), next = 0, acc = 0;
let stop = 0;   // The seconds of hit stop the last step left, of which freeze is what is still to go
// The fight is held (paused) while Wallpaper Engine pauses the wallpaper (setPaused) or while
// the page is hidden, as a browser tab in the background is: nothing is stepped or drawn and
// sound is suspended. Chrome also stops a hidden page's frames, but not every browser does
// (issue #621).
let wePaused = false, hidden = document.visibilityState === 'hidden';
paused = hidden;   // A page opened in a background tab starts held
function holdFight() { paused = wePaused || hidden; if (paused) letGo(); soundSetPaused(paused); }
if (typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => { hidden = document.visibilityState === 'hidden'; holdFight(); });
}
// Where the things drawn between steps stood before the last step: [object, key, value, ...]
const before = [];
let beforeOf = null;   // The fighters then: a new round has new ones, and its ledges back in their places (#884)
// The weather's clock before the last step: it is a module's own number, not a field, so it is
// kept apart from before (#676)
let weatherBefore = 0;
const copyJoints = J => { const o = {}; for (const k in J) o[k] = { x: J[k].x, y: J[k].y }; return o; };
function takeBefore() {
  before.length = 0; beforeOf = fighters;
  const keep = (o, ...keys) => { for (const k of keys) before.push(o, k, o[k]); };
  for (const f of fighters) {
    // gear: the head gear turns with the body (#879); tag: its name tag's place (#990); entrance: its fade and effects (#1147)
    keep(f, 'x', 'z', 'alt', 'gear', 'tag', 'entrance');
    // The path of a throw, which its shadow follows, a beam's ends and width, and the clones (#851)
    if (f.th) keep(f.th, 'hx', 'hy');
    if (f.md) keep(f.md, 'O', 'E', 'w');
    if (charging(f)) keep(f, 'st', 'time');   // What the ball between its hands grows and pulses by (#900)
    for (const c of f.md?.clones ?? []) keep(c, ...CLONE_KEYS);
    // From the joints the last step ended with, or those something else set since (a resize)
    // A frame drawn between steps leaves its own there: put back, so a knockout in the step starts from them (#962)
    if (f.V === f.Vd) f.V = f.V1;
    f.V0 = f.V ? copyJoints(f.V) : null;
  }
  // What moves, turns or fades a shot, a spark, an item or an effect (#866). One made during the
  // step is not here, so it is drawn as it is (#851)
  for (const list of [shots, sparks, items, fx]) for (const o of list) keep(o, ...GLIDE_KEYS.filter(k => k in o));
  keep(crowd, 'heat', 't');   // The arena's crowd sways and jumps on the way too (#954)
  driftKeep(keep);   // A drifting ledge, and a prop on it, are drawn on the way too (#625)
  weatherBefore = weatherT;
}
// A thing that moved farther than this in one step jumped (a teleport, a substitution, a new
// round): it is drawn where it is, not on the way
const LERP_JUMP = 60;
// Draws the frame u of the way from the last step's start to its end (1: where it ended)
function renderBetween(u) {
  const now = [];
  for (const f of fighters) {
    // Something other than a step (a resize, a knockout between frames) set the drawn joints
    if (f.V !== f.V1 && f.V !== f.Vd) { f.V1 = f.V; f.V0 = null; }
    const A = f.V0, B = f.V1;
    let D = B;
    if (!(u >= 1 - 1e-9 || !A || !B || !A.hip || Math.hypot(B.hip.x - A.hip.x, B.hip.y - A.hip.y) > LERP_JUMP)) {
      D = {};
      for (const k in B) D[k] = A[k] ? { x: A[k].x + (B[k].x - A[k].x) * u, y: A[k].y + (B[k].y - A[k].y) * u } : B[k];
    }
    // Whoever was hit shakes (#1165). A click can lengthen a stop, which is then the full shake again, never more
    if (D && f.jolt && freeze > 0 && stop > 0) D = shaken(f, D, Math.min(1, freeze / stop), Math.max(0, stop - freeze));
    f.V = D;
    if (D !== B) f.Vd = D;
  }
  // Rain and snow fall on the way too, so they do not jump a whole step at a time (#676)
  const wtNow = weatherT;
  if (beforeOf !== fighters) before.length = 0;   // Nothing of the round before is on its way into this one
  if (u < 1 - 1e-9) {
    if (weatherT - weatherBefore <= STEP + 1e-9) setWeatherT(weatherBefore + (weatherT - weatherBefore) * u);
    for (let i = 0; i < before.length; i += 3) {
      const o = before[i], k = before[i + 1], c = o[k];
      // Back from where it is now, so what jumped, or was not there before the step, stays there
      const d = between(c, before[i + 2], 1 - u);
      if (d === c) continue;
      now.push(o, k, c);
      o[k] = d;
    }
  }
  try { render(); }
  finally {
    for (let i = now.length - 3; i >= 0; i -= 3) now[i][now[i + 1]] = now[i + 2];
    setWeatherT(wtNow);
  }
}
function frame(now) {
  requestAnimationFrame(frame);
  // A round started since the last step (a setting, the first frame, a banner that ran out
  // between steps) has fighters no step has posed yet: take their joints, as update() would, so
  // they are drawn standing (issue #351)
  const pose = () => { for (const f of fighters) if (!f.W) { f.W = f.joints(); f.V = f.viewJoints(); f.V1 = f.V; f.V0 = null; } };
  // A frame that runs no step still draws when a resize has cleared the canvas or a setting has
  // changed: while paused (issues #256 and #307), and between the frames an FPS limit allows (#821)
  const redrawn = () => { if (redraw) { pose(); render(); } };
  if (paused) {
    last = now; next = 0;
    for (const f of fighters) if (!f.W) f.entrance = null;   // No step is there to bring them on (#1147)
    redrawn();
    return;
  }
  if (cfg.fps > 0) {
    // Draw on the first refresh at or after the due time, then move the due time on by one
    // interval rather than from now, so the time a refresh lands late is not lost each frame
    // and the rate averages out at the limit. 2 ms of slack absorbs timer jitter, so a limit
    // equal to the display rate does not drop a refresh that comes slightly early.
    const interval = 1000 / cfg.fps;
    if (now < next - 2) { redrawn(); return; }
    next += interval;
    if (next < now) next = now + interval;   // Fell behind (first frame, a stall): start over
  }
  // Real time per frame follows the actual frame interval, so game time keeps up with real
  // time at any frame rate, slow machines included. Only a stall (or a page coming back from a
  // hidden tab) is capped, at 0.2 s, so it does not jump the fight ahead. A step is never
  // negative: in Chrome the first frame's timestamp can be a few ms earlier than the
  // performance.now() read at load, which would run every timer backwards (issue #255).
  const real = clamp((now - last) / 1000, 0, 0.2);
  last = now;
  // A knockout replay draws what was recorded and runs no step until it ends (#624)
  if (replay.phase === 'play' && replayRun(real)) { render(); return; }
  setShake(shake > 0.3 ? shake * Math.pow(0.0015, real) : 0);
  const sim = real * cfg.speed * slowmoRate(real);
  // The round time-out counts real time, like the win banner (issue #533)
  if (!roundOver) setRoundTime(roundTime + real);
  stepHold(real);   // So does the longest hold (#1063)
  acc += sim;
  while (acc > 1e-9 && replay.phase !== 'play') {
    // Hit stop is counted in game time, so it is shortened by Speed, and it spends exactly the
    // game time asked: the fight pauses at the hit, then the steps run on within the same frame
    if (freeze > 0) {
      const f = Math.min(freeze, acc);
      setFreeze(freeze - f); acc -= f;
      continue;
    }
    takeBefore();
    const dt = STEP;
    update(dt, 0);
    stop = freeze;
    setFreezeGap(freezeGap - dt);
    acc -= dt;
    pose();   // A round that timed out started the next one in this step: a replay records it standing (#823)
    for (const f of fighters) f.V1 = f.V;
    if (cfg.koReplay && (!roundOver || replay.phase === 'tail')) recordReplay();
  }
  // The win banner counts real time, so it shows for 4.5 s at any Speed; a paused wallpaper
  // returns above, which holds it (issue #472). It starts once a knockout replay has ended (#624).
  if (roundOver && !replay.phase) checkRound(0, real);
  pose();
  renderBetween(clamp(1 + acc / STEP, 0, 1));
}

// ---------- Wallpaper Engine settings ----------
const weColor = v => 'rgb(' + v.split(' ').map(c => Math.round(clamp(+c, 0, 1) * 255)).join(',') + ')';
// index.html puts a stand-in listener in place before this module runs, which keeps what
// Wallpaper Engine hands over until then (early). The methods go onto that same object, in case
// Wallpaper Engine holds on to it, and what it kept is applied at the start below.
const early = window.wallpaperPropertyListener?.early ?? [];
window.wallpaperPropertyListener = Object.assign(window.wallpaperPropertyListener ?? {}, {
  applyUserProperties(p) {
    let reset = false;
    if (p.fightercount) { cfg.count = p.fightercount.value; reset = true; }
    if (p.gamemode) { cfg.mode = p.gamemode.value; reset = true; }
    if (p.roundrules) { cfg.rules = p.roundrules.value; reset = true; }
    if (p.signaturestyles) cfg.signature = p.signaturestyles.value;
    if (p.gamespeed) cfg.speed = p.gamespeed.value / 100;
    if (p.platforms) { cfg.platforms = p.platforms.value; layoutPlatforms(); relandThrows(); placeProps(); settleFx(); }
    if (p.movingplatforms) { cfg.moving = p.movingplatforms.value; driftSetting(); }
    // Turned on mid-round, the props are laid out at once; sent again unchanged, the broken ones stay broken
    if (p.props) { cfg.props = p.props.value; if (cfg.props !== propsLaid) layoutProps(); }
    // Changed mid-round, the weather changes at once; sent again unchanged, Random keeps this round's pick
    if (p.weather) { cfg.weather = p.weather.value; if (cfg.weather !== weatherPicked) pickWeather(); }
    if (p.figurescale) { cfg.scale = p.figurescale.value / 100; resize(); reset = true; }
    if (p.showhealth) cfg.showHP = p.showhealth.value;
    if (p.colorful) cfg.colorful = p.colorful.value;
    if (p.showscore) cfg.showScore = p.showscore.value;
    if (p.backgroundcolor) { cfg.bg = weColor(p.backgroundcolor.value); document.body.style.background = cfg.bg; }
    if (p.linecolor) cfg.line = weColor(p.linecolor.value);
    if (p.backgroundtheme) cfg.bgTheme = p.backgroundtheme.value;
    if (p.picturefile) cfg.picture = p.picturefile.value;
    if (p.backgroundtheme || p.picturefile) loadPicture();
    if (p.picturebrightness) cfg.pictureLight = p.picturebrightness.value / 100;
    if (p.reducemotion) cfg.reduceMotion = p.reducemotion.value;
    if (p.soundeffects) { cfg.sound = p.soundeffects.value; soundSetPaused(paused); }
    if (p.fighternames) cfg.names = parseNames(p.fighternames.value);
    if (p.headgear) cfg.headgear = p.headgear.value;
    if (p.soundvolume) { cfg.volume = p.soundvolume.value / 100; soundSetVolume(); }
    if (p.slowmofinish) { cfg.slowmo = p.slowmofinish.value; if (!cfg.slowmo) setSlowmoT(-1); }
    if (p.knockoutreplay) cfg.koReplay = p.knockoutreplay.value;
    if (p.audioreactive) { cfg.audio = p.audioreactive.value; musicReset(); }
    if (p.audiostrength) cfg.audioStrength = p.audiostrength.value / 100;
    if (p.clickblast) cfg.clickBlast = p.clickblast.value;
    if (p.dragthrow) { cfg.dragThrow = p.dragthrow.value; if (!cfg.dragThrow) letGo(); }
    if (p.items) { cfg.items = p.items.value; if (!cfg.items) clearItems(true); }
    let styles = false;
    for (const s of Object.keys(cfg.styles)) if (p['style' + s]) { cfg.styles[s] = p['style' + s].value; styles = true; }
    // Drop moves queued from a style just turned off, so nobody starts one; a move in progress finishes
    if (styles) for (const f of fighters) if (f.nextMove && !cfg.styles[f.nextMove.style]) f.nextMove = null;
    // A readied substitution is unseen until the hit, so it goes too
    if (styles && !cfg.styles.ninjutsu) for (const f of fighters) f.subFrom = null;
    if (styles || p.signaturestyles) dealStyles();
    if (reset) newRound();
    // A settings change ends a knockout replay at once, and what was recorded goes (#624)
    replayClear();
    setRedraw(true);   // The next frame draws, paused or not, to show the change (issue #307)
  },
  // A new FPS limit starts on the next refresh: the due time was set from the old one, so a limit
  // raised from 10 or 1 held the fight for up to a frame of the old limit, then ran a burst (#679)
  applyGeneralProperties(p) { if (p.fps !== undefined && p.fps !== cfg.fps) { cfg.fps = p.fps; next = 0; } },
  setPaused(v) { wePaused = v; holdFight(); },
});
// ---------- Debug hook ----------
// What the tests, the recorders and the soak test read of the fight, set up once every module has run
window.__stickmanBrawl = { seed: SEED, stats, cfg, MOVES, SUPER, MAGIC, NINJA, shots, fx, sfx, soundSetVolume, soundSetPaused, checkRound, update, pickMove, pickTarget,
  render: () => render(),
  get fighters() { return fighters; } };
Object.defineProperty(window.__stickmanBrawl, 'platforms', { get: () => ledges() });
window.__stickmanBrawl.groundY = groundY;
window.__stickmanBrawl.score = score;
window.__stickmanBrawl.music = music;
window.__stickmanBrawl.COMBO_NEXT = COMBO_NEXT; window.__stickmanBrawl.COMBO_MAX = COMBO_MAX;
Object.assign(window.__stickmanBrawl, { newRound, pickTarget });
Object.assign(window.__stickmanBrawl, { items, spawnItem, withStaff, newRound });
// For the tests that pin the rules inside these (issue #355)
Object.assign(window.__stickmanBrawl, { L, fk, MOVE_BY, STAFF_MOVE, STAFF_STRIKES, staffTip, hitTest, ledgeHit: firstHitDown, ragPlatform,
  ragCorners, updateShots, updateItems, steerBoomerang, LOOK, GUARD, WALK, walkPose, FOLLOW, LAG, VICTORIES, victoryOf, TAUNTS });
Object.defineProperty(window.__stickmanBrawl, 'worldW', { get: () => worldW });
Object.assign(window.__stickmanBrawl, { props, breakProp, layoutProps });
Object.assign(window.__stickmanBrawl, { nameOf, gearOf, colorOf, newRound, render });
Object.defineProperty(window.__stickmanBrawl, 'winnerText', { get: winnerText });
Object.defineProperty(window.__stickmanBrawl, 'tournament', { get: () => tourney });
Object.defineProperty(window.__stickmanBrawl, 'roundOver', { get: () => roundOver });
window.__stickmanBrawl.bracketBox = bracketBox;
window.__stickmanBrawl.bg = bg;
Object.defineProperty(window.__stickmanBrawl, 'replay', { get: () => ({ phase: replay.phase, pos: replay.pos, frames: replay.buf.length }) });

window.addEventListener('resize', resize);
document.getElementById('c').addEventListener?.('contextrestored', repaint);   // The screen's canvas (#822)
// A plain browser keeps audio suspended until the page is clicked; Wallpaper Engine does not.
window.addEventListener('pointerdown', () => { if (!paused && cfg.sound && snd.ac && snd.ac.state === 'suspended') soundSetPaused(false); });
// Click to blast: a click makes an impact and a crack where it lands and launches the fighters
// within BLAST_R of it away from it, harder the closer they are; knocked-out bodies are pushed
// too. It deals no damage. After one, clicks are ignored for BLAST_COOL seconds, so a stream of
// clicks cannot juggle everyone forever. impact() already obeys "Reduce flashing and screen shake".
const BLAST_R = 150, BLAST_COOL = 0.5;
let blastAt = -Infinity;
function clickBlast(e) {
  if (!cfg.clickBlast) return;
  const now = (e.timeStamp ?? performance.now()) / 1000;
  if (now - blastAt < BLAST_COOL) return;
  blastAt = now;
  const { x, y } = worldAt(e);
  impact(x, y, true);
  // The dojo, rooftop, day-and-night and arena themes paint floor from the floor's back edge to the
  // bottom of the screen, so there a click anywhere below that edge cracks the floor (issue #257)
  const paintedFloor = ['dojo', 'rooftop', 'daynight', 'arena'].includes(shownTheme());
  const onFloor = y >= floorTop - 6 && (paintedFloor || y <= floorTop + DEPTH + 6);
  // A click a little above the back edge counts as on it, so the crack starts there (#989)
  if (onFloor) crack(x, Math.max(y, floorTop), 'ground', 60); else crack(x, y, 'wall', 60);
  for (const f of fighters) {
    if (f.rag) { pushRag(f.rag, x, y, BLAST_R); continue; }
    if (!f.alive || f.invis || f.state === 'thrown' || f.state === 'grabbed' || f.state === 'wait') continue;
    const c = f.bodyPoint(), dx = c.x - x, dy = c.y - y, d = Math.hypot(dx, dy);
    if (d >= BLAST_R) continue;
    const { vx, va } = blastThrow(dx, dy, d, BLAST_R);
    f.blow(vx, va);
  }
}
// A press on a fighter takes hold of it with Drag to throw on (drag.js, #1063); any other press may blast
window.addEventListener('pointerdown', e => {
  if (paused || replay.phase === 'play' || e.button > 0) return;
  if (!takeHold(e)) clickBlast(e);
});
window.addEventListener('pointermove', dragTo);
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, endDrag);
window.addEventListener('pointerout', e => { if (!e.relatedTarget) endDrag(e); });   // Out of the window, onto nothing in it
window.addEventListener('blur', letGo);
resize();
newRound();
// Settings that came before this module ran, applied as if they had come just after it
for (const [k, v] of early) window.wallpaperPropertyListener[k](v);
requestAnimationFrame(frame);

export { STEP, paused, copyJoints, LERP_JUMP };
