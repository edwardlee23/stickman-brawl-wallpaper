// Measures what a frame of the wallpaper costs: fixed seeds at 1080p and 4K, with 2, 8 and 16
// fighters and every heavy setting on (Floating platforms, Moving platforms, Items, Props, React
// to music fed a bass beat, Day and night at night, health bars, names, headgear, the score, the
// slow-motion finish, Knockout replay, and flashes and screen shake), as issue #621 asked; the
// settings added since (#625, #684) too. Weather is off unless --weather turns it on, and --theme draws another
// Background than Day and night.
//
// The page runs on the recorders' clock (scripts/record-demo.mjs): each frame moves it 1/60 s,
// as a 60 Hz screen would, so a seed gives the same fight every run and two builds of main.js
// can be compared frame for frame. The time each frame takes is read from the real clock, and
// update() and render() are timed apart, so the table shows what share of a frame each takes.
//
//   npm install --no-save playwright-core
//   node scripts/bench.mjs                        # the whole matrix, seed 1, 10 s a case
//   node scripts/bench.mjs --res 4k --count 16    # one case
//   node scripts/bench.mjs --seeds 1-3 --seconds 20
//   node scripts/bench.mjs --gpu                  # GPU canvas instead of software
//   node scripts/bench.mjs --profile --res 4k --count 16   # also the functions that cost most
//   node scripts/bench.mjs --json out.json        # also write every case's numbers
//   node scripts/bench.mjs --main old/main.js     # time a single-file main.js from before the modules
//   node scripts/bench.mjs --main old/wallpaper   # time another copy of the wallpaper folder
//   node scripts/bench.mjs --weather rain         # with Weather on too: rain, snow or random (#625)
//   node scripts/bench.mjs --theme arena          # another Background: plain, dojo, rooftop, comic, arena (#954), picture (#988) or random (#1031)
//
// Chrome records what a canvas draws and paints it later, so each frame reads one pixel back to
// have it painted inside the frame's time. By default the canvas is drawn in software, as the
// recorders draw it, so the numbers are the CPU cost of a frame; with --gpu it is accelerated,
// and the read back waits for the GPU's work too. Numbers depend on the machine: compare runs from one machine only.
// CHROME works as for scripts/record-demo.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openPage, launchOptions } from './record-demo.mjs';
import { fixedDate, musicHook, musicFrame, pictureHook } from './record-settings.mjs';

export const RES = { '1080p': { width: 1920, height: 1080 }, '4k': { width: 3840, height: 2160 } };
export const COUNTS = [2, 8, 16];
const FPS = 60, WARM = 2;
const v = x => ({ value: x });
const NAMES = 'Ann, Bo, Cy, Dee, Eve, Fay, Gus, Hal, Ivy, Jo, Kai, Lu, Max, Ned, Oz, Pia';
// Every setting that adds work, as the settings panel passes them
export const HEAVY = {
  platforms: v(true), items: v(true), audioreactive: v(true), audiostrength: v(100),
  backgroundtheme: v('daynight'), showhealth: v(true), fighternames: v(NAMES), headgear: v(true),
  showscore: v(true), slowmofinish: v(true), reducemotion: v(false), colorful: v(true),
  movingplatforms: v(true), props: v(true), knockoutreplay: v(true),
};

// main.js with update() and render() timed: each is renamed and called from a wrapper that adds
// its real time to window.__bench. What they do is not changed. With partial, a module that has
// only one of them, or neither, is served with what it has wrapped (the modules, #620); runCase
// checks that both were timed.
export function instrument(src, { partial = false } = {}) {
  const wrap = (s, head, name, params) => {
    if (!s.includes(head)) {
      if (partial) return s;
      throw new Error('main.js no longer has ' + head);
    }
    return s.replace(head, `function ${name}(${params}) { const t0 = __benchNow(); try { return ${name}__(${params}); } finally { __bench.${name} += __benchNow() - t0; } }
` + head.replace(name + '(', name + '__('));
  };
  return wrap(wrap(src, 'function update(dt, real = dt) {', 'update', 'dt, real'), 'function render() {', 'render', '');
}

// Run before main.js, after the recorders' clock: the real clock (the clock replaces only
// performance's own now, not Performance.prototype's), the night hour, the music hook, and
// the recorders' landscape for the Picture background
export const benchInit = () => `window.__benchNow = Performance.prototype.now.bind(performance);
window.__bench = { update: 0, render: 0 };
` + fixedDate(21) + musicHook + pictureHook;

// Runs inside the page: frames of 1/60 s, the first warm of them untimed; returns
// [frame ms, update ms, render ms, paint ms] for each timed frame. It uses only its argument and window.
export function runFrames([frames, warm]) {
  const music = window.__musicFrame, b = window.__bench, now = window.__benchNow;
  const ctx = document.querySelector('canvas').getContext('2d');
  const out = [];
  for (let i = 0; i < warm + frames; i++) {
    // The music's frames are at 20 a second, as the recorders feed them
    if (window.__music) window.__music(music(Math.floor(i / 3)));
    const u0 = b.update, r0 = b.render, t0 = now();
    window.__advance(1000 / 60);
    const t1 = now();
    // Chrome records a canvas's drawing and paints it later: reading a pixel back paints it now
    ctx.getImageData(0, 0, 1, 1);
    const t = now() - t0;
    if (i >= warm) out.push([t, b.update - u0, b.render - r0, now() - t1]);
  }
  return out;
}

const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
export function summarize(rows) {
  const sum = i => rows.reduce((t, r) => t + r[i], 0);
  const frame = sum(0);
  return {
    frames: rows.length,
    median: quantile(rows.map(r => r[0]), 0.5), p95: quantile(rows.map(r => r[0]), 0.95),
    update: sum(1) / frame, render: sum(2) / frame, paint: sum(3) / frame,
  };
}

export function parseArgs(argv) {
  const opt = { res: Object.keys(RES), count: COUNTS, seeds: [1], seconds: 10, gpu: false, profile: false, json: null, main: null, weather: null, theme: null };
  const list = (v, ok) => v.split(',').map(x => { if (!ok(x)) throw new Error('Bad value: ' + x); return x; });
  const given = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // A second value would silently replace the first (#757)
    if (given.has(a)) throw new Error(a + ' is given twice');
    given.add(a);
    if (a === '--gpu') { opt.gpu = true; continue; }
    if (a === '--profile') { opt.profile = true; continue; }
    const v = argv[++i];
    if (v === undefined) throw new Error(a + ' needs a value');
    if (a === '--res') opt.res = list(v, x => Object.hasOwn(RES, x));
    else if (a === '--count') opt.count = list(v, x => /^\d+$/.test(x) && +x >= 2 && +x <= 16).map(Number);
    else if (a === '--seeds') {
      const m = /^(\d+)(?:-(\d+))?$/.exec(v);
      // main.js takes a 32-bit seed: a larger one would run another seed's fight under its label
      if (!m || +(m[2] ?? m[1]) < +m[1] || +(m[2] ?? m[1]) > 0xFFFFFFFF) throw new Error('--seeds takes a seed or a range such as 1-3, from 0 to 4294967295');
      opt.seeds = [];
      for (let s = +m[1]; s <= +(m[2] ?? m[1]); s++) opt.seeds.push(s);
    } else if (a === '--seconds') {
      opt.seconds = Number(v);
      if (!Number.isFinite(opt.seconds) || Math.round(opt.seconds * FPS) < 1) throw new Error('--seconds takes a number long enough for one frame (1/' + FPS + ' s), not ' + v);
    } else if (a === '--json') opt.json = path.resolve(v);
    else if (a === '--main') opt.main = path.resolve(v);
    else if (a === '--weather') {
      if (!['off', 'rain', 'snow', 'random'].includes(v)) throw new Error('--weather takes off, rain, snow or random');
      opt.weather = v;
    }
    else if (a === '--theme') {
      if (!['plain', 'dojo', 'rooftop', 'comic', 'daynight', 'arena', 'picture', 'random'].includes(v)) throw new Error('--theme takes plain, dojo, rooftop, comic, daynight, arena, picture or random');
      opt.theme = v;
    }
    else throw new Error('Unknown argument: ' + a);
  }
  return opt;
}

// The functions that took the most time of their own in a CPU profile, as [name, ms]
function topFunctions(profile, n = 25) {
  const self = new Map(), dt = profile.timeDeltas, byId = new Map(profile.nodes.map(x => [x.id, x]));
  profile.samples.forEach((id, i) => {
    const f = byId.get(id).callFrame, k = (f.functionName || '(anonymous)') + ' ' + path.basename(f.url || '') + ':' + (f.lineNumber + 1);
    self.set(k, (self.get(k) || 0) + (dt[i] || 0) / 1000);
  });
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, n);
}

async function runCase(browser, opt, res, count, seed) {
  // --main names a single-file main.js from before the modules (#620), served in main.js's place,
  // or a wallpaper folder, whose modules are served instead of these
  const dir = opt.main && fs.statSync(opt.main).isDirectory();
  const page = await openPage(browser, seed, { query: '?count=' + count + '&mode=ffa&sound=0', init: benchInit(), size: RES[res],
    file: name => !opt.main ? null : dir ? path.join(opt.main, name) : name === 'main.js' ? opt.main : null,
    source: (src, name) => instrument(src, { partial: !(opt.main && !dir && name === 'main.js') }) });
  try {
    await page.evaluate(`window.__musicFrame = ${musicFrame}`);
    await page.evaluate(p => window.wallpaperPropertyListener.applyUserProperties(p), { ...HEAVY, ...(opt.weather && { weather: v(opt.weather) }), ...(opt.theme && { backgroundtheme: v(opt.theme) }), ...(opt.theme === 'picture' && { picturefile: v('landscape.png') }) });
    // The fight's first seconds, untimed, so rounds, items and effects have started
    await page.evaluate(runFrames, [0, WARM * FPS]);
    let cdp = null;
    if (opt.profile) { cdp = await page.context().newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
    const rows = await page.evaluate(runFrames, [Math.round(opt.seconds * FPS), 0]);
    const top = cdp ? topFunctions((await cdp.send('Profiler.stop')).profile) : null;
    const timed = await page.evaluate(() => window.__bench);
    if (!(timed.update > 0 && timed.render > 0)) throw new Error('update() and render() were not both timed: ' + JSON.stringify(timed));
    return { res, count, seed, ...summarize(rows), top };
  } finally {
    await page.close();
  }
}

const ms = x => x.toFixed(2).padStart(7);
const pct = x => (x * 100).toFixed(0).padStart(4) + '%';

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  let chromium;
  try { ({ chromium } = await import('playwright-core')); }
  catch { throw new Error('playwright-core is missing: run npm install --no-save playwright-core'); }
  const lo = launchOptions(process.env);
  if (opt.gpu) lo.args = [];
  const browser = await chromium.launch(lo);
  const results = [];
  try {
    console.log((opt.main ? path.relative(process.cwd(), opt.main) : 'wallpaper/main.js') + '; rendering: ' + (opt.gpu ? 'GPU (accelerated canvas, one pixel read back each frame)' : 'software (--disable-gpu)') + '; ' + opt.seconds + ' s a case at 60 frames a second' + (opt.weather ? '; Weather ' + opt.weather : '') + (opt.theme ? '; Background ' + opt.theme : ''));
    console.log('case            seed  frames  median ms   p95 ms  update  render   paint');
    for (const res of opt.res) for (const count of opt.count) for (const seed of opt.seeds) {
      const r = await runCase(browser, opt, res, count, seed);
      results.push(r);
      console.log((res + ' x' + count).padEnd(16) + String(seed).padStart(4) + String(r.frames).padStart(8) + '    ' + ms(r.median) + '  ' + ms(r.p95) + '  ' + pct(r.update) + '  ' + pct(r.render) + '  ' + pct(r.paint));
      if (r.top) for (const [name, t] of r.top) console.log('    ' + t.toFixed(0).padStart(7) + ' ms  ' + name);
    }
  } finally {
    await browser.close();
  }
  if (opt.json) fs.writeFileSync(opt.json, JSON.stringify({ gpu: opt.gpu, seconds: opt.seconds, results }, null, 2) + '\n');
}

// import.meta.url is the real path, links resolved; argv[1] is the path as typed (#594)
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
