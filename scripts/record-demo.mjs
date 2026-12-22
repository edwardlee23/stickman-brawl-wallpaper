// Records demo.gif, the README's animated demo, from wallpaper/index.html.
//
// The page's clock moves 1/20 s a frame and the fight is seeded with ?seed= (main.js's own
// generator, #619), so every frame is captured and a seed gives the same fight each time. Six fighters, free-for-all,
// 14 seconds at 1280x720, scaled to 640x360 with a 64-colour palette.
//
// Needs Playwright and ffmpeg, which the wallpaper itself does not use:
//
//   npm install --no-save playwright-core
//   node scripts/record-demo.mjs --scan 1-40   # count the move styles each seed shows
//   node scripts/record-demo.mjs --seed <n>    # record a seed that shows all nine to demo.gif
//
// A change to any module of the fight (main.js, fighter.js, ai.js, items.js, rounds.js and
// others) can shift the random sequence, so scan again before each recording: a seed
// that showed every style once may miss some now. Chrome draws the canvas in software (no GPU), so
// with the same Chrome and ffmpeg a seed gives the same GIF.
//
// The browser is the installed Google Chrome; set CHROME to another Chromium's
// executable to use that instead. Set FFMPEG if ffmpeg is not on PATH.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FPS = 20, SECS = 14, WIDTH = 1280, HEIGHT = 720;
const QUERY = '?count=6&mode=ffa&sound=0';

// main.js keeps its fighters to the modules; the recorder serves a copy that also hands them to
// the page, so a scan can see which moves start. The file is not changed. It takes main.js (which
// ends with its exports) or the tests' one script of every module (which ends with })();), and an
// older main.js, a closure, as bench.mjs --main serves.
export function exposeFighters(src) {
  const end = /\nrequestAnimationFrame\(frame\);\s*(\}\)\(\);|export \{[^}]*\};)\s*$/;
  if (!end.test(src)) throw new Error('main.js no longer ends with requestAnimationFrame(frame); and then its exports or })();');
  return src.replace(end, (m, rest) => '\nwindow.__fighters = () => fighters;\nrequestAnimationFrame(frame);\n' + rest + '\n');
}

// Runs before main.js: a clock and requestAnimationFrame that only move when the recorder
// calls __advance(ms). An event's timeStamp reads the same clock, so the click blast's
// cooldown counts game time, not the real time the machine took between two clicks (#595).
export const fixedClock = () => `(() => {
  let now = 1000, queue = [];
  performance.now = () => now;
  // The tests' sandbox for a scan has no Event; a browser always does
  if (typeof Event === 'function') Object.defineProperty(Event.prototype, 'timeStamp', { get: () => now, configurable: true });
  window.requestAnimationFrame = cb => queue.push(cb);
  window.__advance = ms => { now += ms; const q = queue; queue = []; for (const cb of q) cb(now); };
})();`;

// The page's query string: the given one with the seed added, which main.js seeds its fight with
export const pageQuery = (query, seed) => query + (query.includes('?') ? '&' : '?') + 'seed=' + (seed >>> 0);

// query replaces the demo's query string; init is more code run before main.js, after the clock;
// size is the window's { width, height }; source(text, name) changes a module's text as served
// (the benchmark times update and render with it), never the file; file(name) may name another
// file to serve in a module's place. The page comes from a server of its own on 127.0.0.1, as
// Chrome runs no module script from file:// (#620), which stops when the page closes.
export async function openPage(browser, seed, { query = QUERY, init = '', size = { width: WIDTH, height: HEIGHT }, source = s => s, file } = {}) {
  const server = await serve({ file, unref: true, transform: (name, text) => name === 'main.js' ? exposeFighters(source(text, name)) : source(text, name) });
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  page.once('close', () => server.close());
  await page.addInitScript(fixedClock() + init);
  await page.goto(server.url + 'index.html' + pageQuery(query, seed));
  await page.waitForFunction(() => typeof window.__fighters === 'function');
  return page;
}

// Counts the moves started in each style over the recording's length. It runs inside the
// page, so it uses only its arguments: advance(ms) moves the clock, fighters() lists them.
export function countMoveStyles(advance, fighters, frames, fps) {
  const last = new Map(), counts = {};
  for (let i = 0; i < frames; i++) {
    advance(1000 / fps);
    fighters().forEach((f, k) => {
      const m = f.state === 'attack' ? f.move : null;
      if (m && last.get(k) !== m) counts[m.style] = (counts[m.style] || 0) + 1;
      last.set(k, m);
    });
  }
  return counts;
}

// The scan's page-side call: the move styles over the recording's length, frame by frame
export const scanScript = () => `(${countMoveStyles})(window.__advance, window.__fighters, ${FPS * SECS}, ${FPS})`;

async function scan(browser, seed) {
  const page = await openPage(browser, seed);
  const counts = await page.evaluate(scanScript());
  await page.close();
  return counts;
}

// ffmpeg's arguments for a looping GIF of size (as 640:360) from the numbered PNGs in dir,
// with a 64-colour palette; settings GIFs use it too
export function gifArgs(dir, size, out) {
  return ['-framerate', String(FPS), '-i', path.join(dir, '%04d.png'),
    '-vf', 'scale=' + size + ':flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    '-loop', '0', out];
}

async function record(browser, seed, out) {
  const page = await openPage(browser, seed);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stickman-demo-'));
  try {
    for (let i = 0; i < FPS * SECS; i++) {
      const png = await page.evaluate(FPS => {
        window.__advance(1000 / FPS);
        return document.querySelector('canvas').toDataURL('image/png');
      }, FPS);
      fs.writeFileSync(path.join(dir, String(i).padStart(4, '0') + '.png'), Buffer.from(png.split(',')[1], 'base64'));
    }
    execFileSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', ...gifArgs(dir, '640:360', out)], { stdio: 'inherit' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function parseArgs(argv) {
  const opt = { seed: null, scan: null, out: path.join(ROOT, 'demo.gif') };
  const given = new Set();
  for (let i = 0; i < argv.length; i += 2) {
    const a = argv[i], v = argv[i + 1];
    if (!['--seed', '--scan', '--out'].includes(a)) throw new Error('Unknown argument: ' + a);
    if (v === undefined) throw new Error(a + ' needs a value');
    // A second value would silently replace the first (#469).
    if (given.has(a)) throw new Error(a + ' is given twice');
    given.add(a);
    if (a === '--seed') {
      opt.seed = Number(v);
      // main.js takes a 32-bit seed; a larger one would not be read as given.
      if (!/^\d+$/.test(v) || opt.seed > 0xFFFFFFFF) throw new Error('--seed takes a whole number from 0 to 4294967295');
    } else if (a === '--scan') {
      const m = /^(\d+)(?:-(\d+))?$/.exec(v);
      const lo = m && Number(m[1]), hi = m && Number(m[2] ?? m[1]);
      // The same 32-bit limit as --seed: a larger seed would scan another seed's fight.
      if (!m || lo > hi || hi > 0xFFFFFFFF) throw new Error('--scan takes a seed or a range such as 1-12, from 0 to 4294967295');
      // The two ends only: listing every seed of a range such as 0-4294967295 would not fit.
      opt.scan = { from: lo, to: hi };
    } else opt.out = path.resolve(v);
  }
  if (opt.scan && opt.seed !== null) throw new Error('--seed and --scan cannot be used together: scan first, then record one seed');
  // A scan records nothing, so it would ignore --out (#469).
  if (opt.scan && given.has('--out')) throw new Error('--out and --scan cannot be used together: a scan writes no GIF');
  if (!opt.scan && opt.seed === null) throw new Error('--seed is needed: run --scan first and pick a seed that shows all nine move styles');
  return opt;
}

// The canvas is drawn in software: on the GPU, a few frames can differ by one in a colour
// value from one run of the same seed to the next.
export function launchOptions(env) {
  const args = ['--disable-accelerated-2d-canvas', '--disable-gpu'];
  return env.CHROME ? { executablePath: env.CHROME, args } : { channel: 'chrome', args };
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  let chromium;
  try { ({ chromium } = await import('playwright-core')); }
  catch { throw new Error('playwright-core is missing: run npm install --no-save playwright-core'); }
  const browser = await chromium.launch(launchOptions(process.env));
  try {
    if (opt.scan) {
      for (let seed = opt.scan.from; seed <= opt.scan.to; seed++) console.log(seed, JSON.stringify(await scan(browser, seed)));
    } else {
      await record(browser, opt.seed, opt.out);
      console.log('Wrote ' + path.relative(process.cwd(), opt.out) + ' (seed ' + opt.seed + ', ' + (fs.statSync(opt.out).size / 1048576).toFixed(1) + ' MB)');
    }
  } finally {
    await browser.close();
  }
}

// import.meta.url is the real path, links resolved; argv[1] is the path as typed (#594)
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
