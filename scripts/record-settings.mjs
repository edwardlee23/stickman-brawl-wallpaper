// Records the pictures of the settings shown in README.md, README.zh-TW.md,
// README.zh-CN.md and README.ja.md into docs/images/, from the list in scripts/settings-shots.mjs. Like
// demo.gif, each is drawn on a clock that moves 1/20 s a frame, with the fight seeded by
// ?seed=, so a picture comes out the same each time.
//
// Needs Playwright and ffmpeg, which the wallpaper itself does not use:
//
//   npm install --no-save playwright-core
//   node scripts/record-settings.mjs                 # every picture
//   node scripts/record-settings.mjs items platforms # only these
//   node scripts/record-settings.mjs --check         # replay each GIF, check what it shows
//   node scripts/record-settings.mjs --check items   # only these
//
// --check records nothing: it replays each GIF shot as a recording would and fails when an
// event its shows field names (from the caption in README.md) does not happen in the clip.
// A clip with no shows prints skip, and a still's name is an error, since a still has no clip.
//
// After a change to any module of the fight (main.js, fighter.js, ai.js, items.js, rounds.js and
// others), record them again and look at each: a seed that showed a knockout or an item
// drop may not any more, and the list's seed or skip then needs changing.
// CHROME and FFMPEG work as for scripts/record-demo.mjs.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FPS, openPage, launchOptions, gifArgs } from './record-demo.mjs';
import { SHOTS } from './settings-shots.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT_DIR = path.join(ROOT, 'docs', 'images');
// What a shot's shows field can name, for --check: move ids started, fx types drawn, an item
// kind that drops and is picked up, fighters launched by the clicks or the drag, a knockout, a knockout
// replay that starts to play, times a fighter goes from one ledge to another, axes a ledge drifts on
// with a fighter on it
export const SHOWS = ['moves', 'fx', 'item', 'launched', 'ko', 'replay', 'hops', 'drift'];
export const fileOf = shot => shot.name + (shot.secs ? '.gif' : '.png');

// Run before main.js: the local clock stopped at that hour, for the Day and night background
export const fixedDate = hour => `(() => {
  const RealDate = Date, at = new RealDate(2026, 5, 15, ${hour}, 0, 0).getTime();
  window.Date = class extends RealDate {
    constructor(...a) { super(...(a.length ? a : [at])); }
    static now() { return at; }
  };
})();`;

// Run before main.js: Wallpaper Engine's audio listener, fed by __advance through __music
export const musicHook = 'window.wallpaperRegisterAudioListener = cb => { window.__music = cb; };';

// Run before main.js: an Image that has "loaded" as soon as it is made, whatever its file, and shows
// a landscape drawn here: hills and a lake by day, light and colorful, as a photo would be. A page
// served over http may not load a file:/// picture, and one drawn here is nobody else's. It is a
// canvas, which drawImage takes as well, so no recording waits for a decoder.
export const pictureHook = `window.Image = function () {
  const c = document.createElement('canvas'), W = c.width = 1920, H = c.height = 1080, x = c.getContext('2d');
  const wash = (top, bottom, stops) => { const g = x.createLinearGradient(0, top, 0, bottom); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  x.fillStyle = wash(0, 700, ['#3f8fe0', '#9fd0f5', '#fdeecb']); x.fillRect(0, 0, W, H);
  x.fillStyle = '#fff6d0'; x.beginPath(); x.arc(1440, 250, 80, 0, 7); x.fill();
  x.fillStyle = 'rgba(255,255,255,0.85)';
  for (const [cx, cy, s] of [[380, 210, 1], [900, 130, 0.7], [1700, 420, 0.8]]) for (const [dx, dy, r] of [[-90, 10, 45], [-30, -15, 65], [45, -5, 55], [105, 15, 38]]) { x.beginPath(); x.arc(cx + dx * s, cy + dy * s, r * s, 0, 7); x.fill(); }
  const ridge = (base, high, wide, phase, fill) => {
    x.fillStyle = fill; x.beginPath(); x.moveTo(0, H);
    for (let i = 0; i <= W; i += 8) x.lineTo(i, base - high * (0.5 + 0.32 * Math.sin(i / wide + phase) + 0.18 * Math.sin(i / wide * 2.7 + phase * 3)));
    x.lineTo(W, H); x.fill();
  };
  ridge(700, 380, 190, 0.6, '#8aa6c8'); ridge(730, 260, 150, 2.4, '#5f8fa0'); ridge(760, 150, 230, 4, '#4f9a5a');
  x.fillStyle = wash(740, H, ['#bfe3f2', '#3d86b8']); x.fillRect(0, 740, W, H - 740);
  x.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 40; i++) x.fillRect((i * 397) % W, 760 + (i * 53) % 300, 60 + (i * 31) % 120, 3);
  for (let i = 0; i < 26; i++) {
    const tx = (i * 211) % W, s = 0.7 + (i * 7 % 10) / 14;
    x.fillStyle = '#6b4a2f'; x.fillRect(tx - 5 * s, 730, 10 * s, 30 * s);
    x.fillStyle = i % 3 ? '#2f7a45' : '#d98a3a';
    for (const [y, r] of [[735, 46], [695, 36], [660, 24]]) { x.beginPath(); x.moveTo(tx - r * s, y); x.lineTo(tx + r * s, y); x.lineTo(tx, y - 62 * s); x.fill(); }
  }
  return Object.assign(c, { complete: true, naturalWidth: W, naturalHeight: H });
};`;

// 128 levels as Wallpaper Engine hands them (64 left, 64 right, low to high): a bass beat on
// every tenth frame, twice a second at 20 frames a second, over a steady quieter level
export function musicFrame(frame) {
  const beat = frame % 10 === 0;
  return Array.from({ length: 128 }, (_, i) => (i % 64 < 6 ? (beat ? 0.9 : 0.05) : 0.2));
}

// --check, then picture names as for a recording; --check replays clips only, so it takes no
// still's name, and with no names checks every GIF
export function parseArgs(argv) {
  const check = argv[0] === '--check';
  const shots = parseNames(check ? argv.slice(1) : argv);
  if (!check) return { check, shots };
  for (const s of shots) if (!s.secs && argv.includes(s.name)) throw new Error(s.name + ' is a still: --check replays GIFs only');
  return { check, shots: shots.filter(s => s.secs) };
}

export function parseNames(argv) {
  const names = SHOTS.map(s => s.name);
  for (const a of argv) if (!names.includes(a)) throw new Error('No picture named ' + a + '; the list has ' + names.join(', '));
  return argv.length ? SHOTS.filter(s => argv.includes(s.name)) : SHOTS;
}

// The code run before main.js for a shot: the clock stopped at its hour, the music hook, the picture
export const initScript = shot => (shot.hour !== undefined ? fixedDate(shot.hour) : '') + (shot.music ? musicHook : '') + (shot.picture ? pictureHook : '');

// Runs inside the page, passed to page.evaluate with [props, music, fps]: applies the shot's
// settings and defines __step, one step of the fight; with music, the frame of levels Wallpaper
// Engine would hand over first. It uses only its argument and win.
export function setUpPage([props, music, fps], win = window) {
  win.wallpaperPropertyListener.applyUserProperties(props);
  win.__frame = 0;
  win.__step = () => {
    if (music && win.__music) win.__music(win.__musicFrame(win.__frame));
    win.__advance(1000 / fps); win.__frame++;
  };
}

// A page for one picture, with its settings applied and its fight run up to the picture
async function prepare(browser, shot, startFrame) {
  const page = await openPage(browser, shot.seed, { query: shot.query + '&sound=0', init: initScript(shot) });
  if (shot.music) await page.evaluate(`window.__musicFrame = ${musicFrame}`);
  await page.evaluate(setUpPage, [shot.props || {}, !!shot.music, FPS]);
  await page.evaluate(n => { for (let i = 0; i < n; i++) window.__step(); }, startFrame);
  return page;
}

// The event a shot starts at, lead seconds before it: the first knockout (ko), or the first
// item drop (item: seconds), or the first drop of one kind (item: { kind, lead }); null for skip.
// It is data only: firstEvent checks for it in the page.
export function startEvent(shot) {
  if (shot.ko !== undefined) return { name: 'ko', lead: shot.ko, ko: true };
  if (shot.item === undefined) return null;
  const { kind, lead } = typeof shot.item === 'object' ? shot.item : { lead: shot.item };
  return kind ? { name: kind + ' item', lead, kind } : { name: 'item', lead };
}
// Runs inside the page, passed to page.evaluate as a function with its data as the argument:
// steps the fight until the event ev (from startEvent) happens, up to max frames, and returns
// the frame, or -1. It uses only its argument and win, so no data is spliced into source.
export function firstEvent([ev, max], win = window) {
  const seen = () => ev.ko ? win.__fighters().some(f => !f.alive)
    : ev.kind ? win.__stickmanBrawl.items.some(it => it.kind === ev.kind)
    : win.__stickmanBrawl.items.length > 0;
  for (let i = 0; i < max; i++) { win.__step(); if (seen()) return i; }
  return -1;
}
async function eventFrame(browser, shot, ev) {
  const page = await prepare(browser, shot, 0);
  const f = await page.evaluate(firstEvent, [ev, FPS * 180]);
  await page.close();
  if (f < 0) throw new Error(shot.name + ': no ' + ev.name + ' in 180 s');
  return f;
}
// The frame the picture starts on, given the frame of its start event (null with skip)
export function startFrameAt(shot, at) {
  const ev = startEvent(shot);
  return ev ? Math.max(0, at - Math.round(ev.lead * FPS)) : Math.round((shot.skip || 0) * FPS);
}
async function startFrame(browser, shot) {
  const ev = startEvent(shot);
  return startFrameAt(shot, ev ? await eventFrame(browser, shot, ev) : null);
}

// Runs inside the page, for --check: steps through a clip of n frames as frames() does, pointer
// events included, and returns what happened in it. Like firstEvent it is passed to page.evaluate as a
// function, with [n, events] as its argument, and uses only that and win.
export function watchClip([n, events], win = window) {
  const sb = win.__stickmanBrawl, at = new Map(events);
  const DRIFT_SEEN = 20;   // How far a ledge goes with somebody on it before it counts as drifting: 7 pixels of the GIF
  const moves = new Set(), fx = new Set(), drops = new Set(), pickups = new Set(), drift = new Set();
  const oldFx = new WeakSet(), oldItems = new WeakSet(), move = new WeakMap(), held = new WeakMap(), alive = new WeakMap(), stood = new WeakMap(), ridden = new WeakMap();
  let launched = 0, hops = 0, ko = false, replay = false, playing = false;
  // Notes what changed since the last look; the first look, before the clip, only notes
  const look = clip => {
    for (const f of win.__fighters()) {
      const m = f.state === 'attack' ? f.move : null, h = f.held ? f.held.kind : null;
      if (clip && m && move.get(f) !== m) moves.add(m.id);
      if (clip && h && held.get(f) !== h) pickups.add(h);
      if (clip && !f.alive && alive.get(f)) ko = true;
      move.set(f, m); held.set(f, h); alive.set(f, f.alive);
      if (!sb.platforms || !sb.platforms.length || !f.alive || f.aloft()) continue;
      // The ledge under a fighter that stands, -1 for the floor; a hop is from one ledge to another
      const y = sb.groundY(f.z) - f.alt;
      const on = f.alt > 0 ? sb.platforms.findIndex(p => Math.abs(p.y - y) < 2 && f.x >= p.x0 - 2 && f.x <= p.x1 + 2) : -1;
      if (clip && on >= 0 && stood.get(f) >= 0 && stood.get(f) !== on) hops++;
      stood.set(f, on);
      // How far its ledge has gone with somebody on it. Kept by the drift, which a new round deals
      // anew, so a ledge put back in its place then has not drifted there
      const p = sb.platforms[on];
      if (!clip || !p || !p.drift) continue;
      const { axis } = p.drift, off = axis === 'x' ? p.ox : p.oy, [lo, hi] = ridden.get(p.drift) || [off, off];
      const way = [Math.min(lo, off), Math.max(hi, off)];
      ridden.set(p.drift, way);
      if (way[1] - way[0] >= DRIFT_SEEN) drift.add(axis);
    }
    const play = !!sb.replay && sb.replay.phase === 'play';
    if (clip && play && !playing) replay = true;
    playing = play;
    for (const o of sb.fx) if (!oldFx.has(o)) { oldFx.add(o); if (clip) fx.add(o.type); }
    for (const o of sb.items) if (!oldItems.has(o)) { oldItems.add(o); if (clip) drops.add(o.kind); }
  };
  look(false);
  for (let i = 0; i < n; i++) {
    for (const [type, clientX, clientY] of at.get(i) || []) {
      // Counts the fighters the event itself launches, not those a hit launches
      const fs = win.__fighters();
      for (const f of fs) f.launch = function (...a) { launched++; return Object.getPrototypeOf(this).launch.apply(this, a); };
      win.dispatchEvent(new win.PointerEvent(type, { clientX, clientY, button: 0, isPrimary: true, buttons: type === 'pointerup' ? 0 : 1 }));
      for (const f of fs) delete f.launch;
    }
    win.__step();
    look(true);
  }
  return { moves: [...moves], fx: [...fx], drops: [...drops], pickups: [...pickups], launched, ko, replay, hops, drift: [...drift] };
}

// What shows names that the clip did not show (seen, from watchClip), as messages
export function shortfall(shows, seen) {
  if (!shows) return [];
  const out = [];
  for (const id of shows.moves || []) if (!seen.moves.includes(id)) out.push('no ' + id + ' move');
  for (const t of shows.fx || []) if (!seen.fx.includes(t)) out.push('no ' + t + ' fx');
  if (shows.item !== undefined) {
    if (!seen.drops.includes(shows.item)) out.push('no ' + shows.item + ' drops');
    if (!seen.pickups.includes(shows.item)) out.push('no ' + shows.item + ' picked up');
  }
  if (shows.launched !== undefined && seen.launched < shows.launched) out.push(seen.launched + ' fighters launched by the pointer, not at least ' + shows.launched);
  if (shows.ko && !seen.ko) out.push('no knockout');
  if (shows.replay && !seen.replay) out.push('no replay');
  if (shows.hops !== undefined && !(seen.hops >= shows.hops)) out.push(seen.hops + ' hops from ledge to ledge, not at least ' + shows.hops);
  for (const axis of shows.drift || []) if (!seen.drift.includes(axis)) out.push('no ledge drifts on ' + axis + ' with a fighter on it');
  return out;
}

// The pointer events of a shot's clicks and drag, as [frame, [[type, x, y], ...]]. A drag moves the pointer
// every frame between its press and its release
export function pointerEvents({ clicks = [], drag = [] }) {
  const at = new Map(), frame = t => Math.round(t * FPS);
  const add = (i, ...e) => at.set(i, [...(at.get(i) || []), e]);
  for (const [t, x, y] of clicks) add(frame(t), 'pointerdown', x, y);
  drag.forEach(([t, x, y], k) => {
    add(frame(t), k === 0 ? 'pointerdown' : 'pointermove', x, y);
    if (k === drag.length - 1) { add(frame(t), 'pointerup', x, y); return; }
    const [t1, x1, y1] = drag[k + 1], a = frame(t), n = frame(t1) - a;
    for (let i = 1; i < n; i++) add(a + i, 'pointermove', x + (x1 - x) * i / n, y + (y1 - y) * i / n);
  });
  return [...at];
}

// --check over shots, each replayed by check: logs a line per clip and returns how many fail.
// A clip with no shows is skipped, since there is nothing to assert in it.
export async function runCheck(shots, check, log) {
  let failed = 0;
  for (const shot of shots) {
    if (!shot.shows) { log('skip ' + shot.name + ': no shows'); continue; }
    const { seen, missing } = await check(shot);
    if (missing.length) failed++;
    log((missing.length ? 'FAIL ' : 'ok   ') + shot.name + (missing.length ? ': ' + missing.join(', ') + '\n     seen ' + JSON.stringify(seen) : ''));
  }
  return failed;
}

// Replays a GIF shot as recordShot does and returns what happened and what shows misses
export async function checkShot(browser, shot) {
  const page = await prepare(browser, shot, await startFrame(browser, shot));
  const seen = await page.evaluate(watchClip, [shot.secs * FPS, pointerEvents(shot)]);
  await page.close();
  return { seen, missing: shortfall(shot.shows, seen) };
}

async function frames(page, n, events = []) {
  const at = new Map(events);
  const out = [];
  for (let i = 0; i < n; i++) {
    const png = await page.evaluate(events => {
      for (const [type, clientX, clientY] of events) window.dispatchEvent(new PointerEvent(type, { clientX, clientY, button: 0, isPrimary: true, buttons: type === 'pointerup' ? 0 : 1 }));
      window.__step();
      return document.querySelector('canvas').toDataURL('image/png');
    }, at.get(i) || []);
    out.push(Buffer.from(png.split(',')[1], 'base64'));
  }
  return out;
}

const ffmpeg = args => execFileSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });

// Each picture of a still: the shot itself, or each tile with its fields over the shot's
export const tilePictures = shot => (shot.tiles || [{}]).map(t => ({ ...shot, ...t, props: { ...(shot.props || {}), ...(t.props || {}) } }));

async function recordShot(browser, shot, dir) {
  const out = path.join(OUT_DIR, fileOf(shot));
  const start = await startFrame(browser, shot);
  if (shot.secs) {
    const page = await prepare(browser, shot, start);
    (await frames(page, shot.secs * FPS, pointerEvents(shot))).forEach((b, i) => fs.writeFileSync(path.join(dir, String(i).padStart(4, '0') + '.png'), b));
    await page.close();
    ffmpeg(gifArgs(dir, '480:270', out));
    return out;
  }
  const tiles = tilePictures(shot);
  const inputs = [];
  for (const [k, one] of tiles.entries()) {
    const page = await prepare(browser, one, start);
    const [png] = await frames(page, 1);
    await page.close();
    const f = path.join(dir, 'tile' + k + '.png');
    fs.writeFileSync(f, png);
    inputs.push('-i', f);
  }
  const scale = tiles.map((_, k) => `[${k}:v]scale=640:360:flags=lanczos[t${k}]`).join(';');
  const join = tiles.length === 1 ? '[t0]null'
    : tiles.length === 2 ? '[t0][t1]hstack=inputs=2'
    : '[t0][t1][t2][t3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0';
  ffmpeg([...inputs, '-filter_complex', scale + ';' + join, '-frames:v', '1', out]);
  return out;
}

async function main() {
  const { check, shots } = parseArgs(process.argv.slice(2));
  let chromium;
  try { ({ chromium } = await import('playwright-core')); }
  catch { throw new Error('playwright-core is missing: run npm install --no-save playwright-core'); }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch(launchOptions(process.env));
  try {
    if (check) {
      const failed = await runCheck(shots, shot => checkShot(browser, shot), console.log);
      if (failed) throw new Error(failed + ' of the clips do not show what their shows field names');
      return;
    }
    for (const shot of shots) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stickman-shot-'));
      try {
        const out = await recordShot(browser, shot, dir);
        console.log('Wrote ' + path.relative(process.cwd(), out) + ' (' + (fs.statSync(out).size / 1024).toFixed(0) + ' KB)');
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  } finally {
    await browser.close();
  }
}

// import.meta.url is the real path, links resolved; argv[1] is the path as typed (#594)
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
