// Loads the wallpaper's modules in a vm sandbox with a fake window, canvas and document, for the
// tests (issue #432). The modules (issue #620) run as one script, as wallpaper/main.js was before
// them: each in the order a browser runs them (the order main.js imports them in, each after
// what it imports), with its import and export lines taken out, all inside one closure. That
// keeps one scope, as the modules' imports share bindings, so patch and expose below reach any
// module's names. source is that script; a test's line number in a stack trace is a line of it.
// Every option has the default most tests want:
//   search      the query string the wallpaper reads from location ('?count=2&mode=ffa')
//   width, height, dpr   the window's size and devicePixelRatio (1280 x 720 at 1)
//   ctx         the screen's 2D context (a stub that answers every call)
//   canvas      the screen canvas (one that hands out ctx)
//   seed        seeds Math.random with an LCG kept in context.__seed, so a test can reseed it (1)
//   random      a fixed number for Math.random, a function to use as it, or null for the real one;
//               it wins over seed
// The fight draws its random numbers from a generator of its own (fightRand in util.js, issue
// #619), seeded by ?seed= or the clock. Unless random is null, the loader makes util.js's rand()
// read the sandbox's Math.random instead, so seed and random keep choosing the fight as they did;
// with random: null, the fight keeps its own generator, and a test passes ?seed= in search to fix it.
//   window      properties added to the fake window (AudioContext, addEventListener, ...)
//   document    properties added to the fake document (createElement, body, ...)
//   globals     properties added to the sandbox's global object (performance, requestAnimationFrame, ...)
//   prelude     code run in the sandbox after Math.random is set and before the modules
//   patch       a function that changes source (the modules as one script) before it runs
//   expose      code run inside the modules' closure at its end, as in 'window.__in = { hitStop };'
//   properties  settings passed to applyUserProperties after main.js has loaded
//   stiff       draw the game joints f.W as they are, without the spring offset of f.V, for
//               tests that pin drawing against f.W (livelier motion)
//   look        false skips the drawn pose (the spring offset and lag of livelier motion, f.V),
//               which only drawing reads: f.V stays null, so drawing uses f.W, except for a
//               knocked-out body, whose f.V is still its ragdoll's. The fight runs the same, about a
//               third faster; for tests that check the fight, not the picture (#637)
//   entrance    true has the fighters make their entrance as a round starts (#1147). Without it they are
//               drawn where they stand from the first step on, as the many tests that place a fighter in
//               a fresh round and look at how it is drawn mean it. The fight is the same either way, which
//               tests/entrance-1147.test.mjs checks; the soak test runs with it
// Returns the debug hook (game), the window, the sandbox (context), the canvas and ctx.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const DIR = new URL('../wallpaper/', import.meta.url);
const IMPORT = /^import\s+(?:\{[^}]*\}\s+from\s+)?'\.\/([\w-]+\.js)';\n/gm;
const EXPORT = /^export\s+\{[^}]*\};\n/gm;
// The modules in the order a browser runs them: depth first from main.js, each module after the
// ones it imports, in the order it imports them, and once
export function moduleOrder(read = name => readFileSync(new URL(name, DIR), 'utf8')) {
  const order = [], seen = new Set();
  const visit = name => {
    if (seen.has(name)) return;
    seen.add(name);
    const text = read(name);
    for (const m of text.matchAll(IMPORT)) visit(m[1]);
    order.push({ name, text });
  };
  visit('main.js');
  return order;
}
// A module's text without its import and export lines. One script has one scope, so a name
// cannot be renamed on its way in or out: an "as" in an import or export list throws (#667),
// where taking the line out would leave the new name undefined, or another module's.
export function stripModule(name, text) {
  const plain = line => {
    if (/\{[^}]*\bas\b[^}]*\}/.test(line)) throw new Error(name + ': "as" in ' + JSON.stringify(line.trim()) + ', which the tests\' loader cannot rename');
    return '';
  };
  return text.replace(IMPORT, plain).replace(EXPORT, plain);
}
// One change to one module, for scripts/mutate.mjs (#779): STICKMAN_MUTANT holds it as JSON, { file, at,
// old, new }, with at the place of old in the file. It is made here, in memory: the file keeps its
// text, and so does the module's text below. With the variable unset, nothing changes.
const MUTANT = process.env.STICKMAN_MUTANT ? JSON.parse(process.env.STICKMAN_MUTANT) : null;
function mutated(name, text) {
  if (MUTANT?.file !== name) return text;
  if (!text.startsWith(MUTANT.old, MUTANT.at)) throw new Error(name + ' no longer has ' + JSON.stringify(MUTANT.old) + ' at ' + MUTANT.at);
  return text.slice(0, MUTANT.at) + MUTANT.new + text.slice(MUTANT.at + MUTANT.old.length);
}
export const modules = moduleOrder().map(({ name, text }) => ({ name, text, body: stripModule(name, mutated(name, text)) }));
export const source = "(() => {\n'use strict';\n" + modules.map(m => m.body.replace(/\n+$/, '\n')).join('\n') + '})();\n';
const END = 'requestAnimationFrame(frame);\n})();';
// The line of util.js that hands out the fight's random numbers, and the one the loader puts in
// its place to draw them from the sandbox's Math.random
export const RAND = 'const rand = (a, b) => fightRand(a, b);';
const SANDBOX_RAND = 'const rand = (a, b) => a + Math.random() * (b - a);';

// Code to pass as expose: each title drawTitle draws (the win banner and REPLAY, lettered in
// strokes since #731, not drawn with fillText) is marked by a call ctx.__title(text, x, y, color,
// box) right after it, so a test whose recording context logs every method call finds the banner
// in its log. box: the drawn box's left and right x (x0, x1) and the size it was drawn at (px).
export const TITLES = 'const __drawTitle = drawTitle; drawTitle = (...a) => { const r = __drawTitle(...a); ctx.__title(a[0], a[1], a[2], a[6], r); return r; };';
// A 2D context that takes every call and every property; a gradient it returns takes colour stops
export const stubContext = () => new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });

// Canvas c, whose 2D context refuses what a browser's does or passes over in silence: a negative radius throws there, and
// an alpha outside 0 to 1 is ignored, so that the last one stays (#1157). A rounding error past them is let through: tests draw
// effects at the very end of their time, where the fight has taken them out
function strict(c) {
  const own = c?.getContext;
  if (typeof own !== 'function') return c;
  const check = { arc: (x, y, r) => r >= 0, ellipse: (x, y, rx, ry) => rx >= 0 && ry >= 0 };
  c.getContext = (...a) => {
    const ctx = own.apply(c, a);
    return ctx && new Proxy(ctx, {
      get(o, k) {
        const fn = Reflect.get(o, k);
        return !(k in check) || typeof fn !== 'function' ? fn : (...n) => {
          if (!check[k](...n)) throw new Error('a negative radius: ' + k + '(' + n.join(', ') + ')');
          return fn.apply(o, n);
        };
      },
      set(o, k, v) {
        if (k === 'globalAlpha' && !(v >= -1e-9 && v <= 1 + 1e-9)) throw new Error('globalAlpha = ' + v);
        return Reflect.set(o, k, v);
      },
    });
  };
  return c;
}

// The LCG the tests seed Math.random with (issue #161), as a function outside the sandbox
export function lcg(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// A mulberry32 generator, the other seeded Math.random some tests use
export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function loadMain({
  search = '?count=2&mode=ffa', width = 1280, height = 720, dpr = 1,
  ctx = stubContext(), canvas = { width: 0, height: 0, style: {}, getContext: () => ctx },
  seed = 1, random, window: win = {}, document = {}, globals = {}, prelude, patch, expose, properties, stiff, look = true, entrance = false,
} = {}) {
  const window = { innerWidth: width, innerHeight: height, devicePixelRatio: dpr, addEventListener() {}, ...win };
  strict(canvas);
  const make = document.createElement;
  if (make) document = { ...document, createElement: (...a) => strict(make.apply(document, a)) };
  const context = vm.createContext({
    window, console, performance, URLSearchParams,
    location: { search },
    document: { getElementById: () => canvas, body: { style: {} }, ...document },
    requestAnimationFrame() {},
    ...globals,
  });
  // Seeding the real Math would change Math.random for the whole test process
  if (globals.Math === Math && random !== null) throw new Error('pass random: null with the real Math');
  if (typeof random === 'number') vm.runInContext('Math.random = () => ' + random + ';', context);
  else if (typeof random === 'function') vm.runInContext('Math', context).random = random;
  else if (random !== null) {
    context.__seed = seed >>> 0;
    vm.runInContext('Math.random = () => (__seed = (Math.imul(__seed, 1664525) + 1013904223) >>> 0) / 4294967296', context);
  }
  if (prelude) vm.runInContext(prelude, context);
  let code = patch ? patch(source) : source;
  if (random !== null) {
    if (!code.includes(RAND)) throw new Error('util.js no longer has ' + RAND);
    code = code.replace(RAND, () => SANDBOX_RAND);
  }
  if (stiff) {
    for (const VIEW of ['f.V = f.rag ? ragView(f.rag) : f.viewJoints();', 'f.V = f.viewJoints();']) {
      if (!code.includes(VIEW)) throw new Error('main.js and world.js no longer set ' + VIEW);
      code = code.replaceAll(VIEW, 'f.V = null;');
    }
  }
  if (!entrance) {
    // Not an error where it is missing, as in the small modules tests/mutate.test.mjs loads: entrance-1147.test.mjs looks
    // that no fighter has one
    code = code.replace('this.entrance = {};', () => 'this.entrance = null;');
  }
  if (!look) {
    for (const [from, to] of [['  stepLook(dt) {\n', '  stepLook(dt) { return;\n'], ['  viewJoints() {\n', '  viewJoints() { return null;\n']]) {
      if (!code.includes(from)) throw new Error('motion.js no longer has ' + JSON.stringify(from));
      code = code.replace(from, () => to);
    }
  }
  if (expose !== undefined) {
    if (!code.includes(END)) throw new Error('main.js no longer ends with ' + JSON.stringify(END));
    code = code.replace(END, () => 'requestAnimationFrame(frame);\n' + expose + '\n})();');
  }
  vm.runInContext(code, context, { filename: 'wallpaper/main.js' });
  if (properties) window.wallpaperPropertyListener.applyUserProperties(properties);
  return { game: window.__stickmanBrawl, window, context, canvas, ctx };
}
