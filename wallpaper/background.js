// Background themes: the dojo, rooftop, comic, day-and-night and arena backdrops, the arena's
// crowd, which answers the fight, the owner's own picture, and Random, which changes the scene every
// few rounds (issue #620)
import { cfg, SEED } from './config.js';
import { mulberry } from './util.js';
import { ctx, SW, SH, dpr, S, floorTop, fighters, setRedraw, SHAKE_MOST, view } from './world.js';
import { viewZoom } from './replay.js';

// ---------- Background themes ----------
// Drawn in code with a few dark, low-contrast shapes, so the figures stay readable. A theme
// is painted once into an offscreen canvas and copied each frame; the copy is repainted only
// when the size, the device pixel ratio, the figure size, the theme or (for Day and night)
// the time-of-day phase changes. Plain is the flat background color, as before, and makes
// no canvas.
const bg = {
  // The color each theme is painted over
  BASE: { dojo: '#17120c', rooftop: '#0c0d12', comic: '#16141d', daynight: '#0c0d12', arena: '#0c0d12', picture: '#000000' },
  now: () => new Date(),   // Replaced in tests to set the clock
  builds: 0,               // Times a cache was painted, for tests
  // The painted themes by name, as { canvas, key, tiles }: the one that shows, and in a fade of Random's
  // the one it takes over from too; none under Plain. tiles: see drawTile()
  caches: new Map(),
  get canvas() { return bg.caches.get(shownTheme())?.canvas ?? null; },   // For tests
  crowd: [],               // The arena's crowd, one canvas a group, back to front; empty under any other theme
  picture: null,           // The Image chosen last for Picture, loaded or not; null under any other theme
  // What a white pixel of a picture is darkened to, and so the lightest any picture gets. As light
  // as leaves the faintest fighter's color and a crate's wood 3:1 over it, the floor's band included
  LIGHTEST: '#2a2a2a',
  WALL: '#1a1510',   // The dojo's
  // Sky gradient, top to bottom, for each time of day
  SKY: {
    night: ['#04060d', '#0b1020', '#121830'],
    dawn: ['#141a33', '#2a2440', '#4a3040'],
    day: ['#18283e', '#22364e', '#2e4458'],
    dusk: ['#1a1430', '#3a2034', '#4c2a26'],
  },
  // The arena's rows of heads, back to front, and the dark between them. Each row is about 1.5:1 or
  // more over that dark, so a head shows at a glance, and dark enough for the fighters' lines
  ROWS: ['#2c3654', '#2b3552', '#2a3450', '#29324e', '#28314c', '#27304a'],
  STAND: '#05070d',
  skyPhase(d) {
    const h = d.getHours() + d.getMinutes() / 60;
    return h < 5 || h >= 20.5 ? 'night' : h < 7.5 ? 'dawn' : h < 18 ? 'day' : 'dusk';
  },
};
// A fixed pseudo-random value in [0, 1) for an index, so the drawing never touches
// fightRand and looks the same every time it is repainted
const bgHash = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// A number from a to b that bgHash picks for the key s: effects drawn each frame take their
// flicker from it, never from fightRand, so a paused redraw draws the same picture and
// drawing never shifts the fight's random sequence (issue #501)
const drawRand = (s, a, b) => a + bgHash(s) * (b - a);
// The scenery's unit: one CSS pixel of a 720-high screen. Every size in a theme is a multiple
// of it, so the same aspect ratio gives the same picture at 720p, 1080p, 1440p and 4K
// (issue #726). It follows the screen's height, as the world does, but not the Figure size.
const bgUnit = () => SH / 720;
function bgSky(c, top, bottom, colors) {
  const g = c.createLinearGradient(0, top, 0, bottom);
  colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col));
  c.fillStyle = g; c.fillRect(0, 0, SW, bottom);
}
// The skyline's buildings, left to right, as { i, x, w, h } in screen pixels
function* bgBuildings(floorY) {
  const u = bgUnit();
  for (let x = -10 * u, i = 0; x < SW; i++) {
    const w = (40 + bgHash(i) * 90) * u, h = floorY * (0.18 + bgHash(i + 50) * 0.32);
    yield { i, x, w, h };
    x += w + (4 + bgHash(i + 99) * 14) * u;
  }
}
function bgSkyline(c, floorY, lit) {
  const u = bgUnit();
  for (const { i, x, w, h } of bgBuildings(floorY)) {
    c.fillStyle = '#0a0c14'; c.fillRect(x, floorY - h, w + u, h);
    c.fillStyle = '#3a3420';
    // A window is lit by its building, row and column, so it is lit at every screen size
    for (let r = 0, wy = floorY - h + 10 * u; wy < floorY - 12 * u; wy = floorY - h + (10 + 16 * ++r) * u)
      for (let j = 0, wx = x + 7 * u; wx < x + w - 10 * u; wx = x + (7 + 13 * ++j) * u)
        if (bgHash(i * 131 + r * 112 + j) < lit) c.fillRect(wx, wy, 5 * u, 7 * u);
  }
}
// The dojo's paper windows, left to right, as { x, y, w, h } in screen pixels. bgPaint paints
// them, and the weather falls only behind them (issue #730)
function dojoPanes() {
  const floorY = floorTop * S, u = bgUnit(), out = [];
  const pw = Math.max(80 * u, SW / 7), top = SH * 0.08, bottom = floorY - SH * 0.05;
  // As many windows (0.8 of a bay wide, 0.2 apart) as fit with a margin, the row centered on
  // the wall so both ends keep the same gap (issue #725)
  const n = Math.max(1, Math.floor((SW + pw * 0.2) / pw + 1e-9)), x0 = (SW - (n * pw - pw * 0.2)) / 2;
  for (let k = 0; k < n; k++) out.push({ x: x0 + k * pw, y: top, w: pw * 0.8, h: bottom - top });
  return out;
}
// What each theme is painted on: its own floor, or Comic's one color. The floor starts at a fraction
// of a pixel, so the sky or the wall and the floor each cover part of that row, and what lies under
// both shows there: the Background color did, as a thin line across the screen (issue #824)
function bgPaint(c, theme, date) {
  const floorY = floorTop * S, u = bgUnit();
  c.fillStyle = bg.BASE[theme]; c.fillRect(0, 0, SW, SH);
  if (theme === 'dojo') {
    c.fillStyle = bg.WALL; c.fillRect(0, 0, SW, floorY);
    for (const { x, y: top, w, h } of dojoPanes()) {
      c.fillStyle = '#29231a'; c.fillRect(x, top, w, h);
      c.fillStyle = bg.WALL;
      for (let m = 1; m < 3; m++) c.fillRect(x + w * m / 3 - u, top, 2 * u, h);
      for (let m = 1; m < 4; m++) c.fillRect(x, top + h * m / 4 - u, w, 2 * u);
    }
    c.fillStyle = '#120e0a'; c.fillRect(0, floorY - 6 * u, SW, 6 * u);
    c.fillStyle = bg.BASE.dojo; c.fillRect(0, floorY, SW, SH - floorY);
    c.fillStyle = '#100c08';
    const bh = Math.max(14 * u, (SH - floorY) / 8);
    for (let r = 0, y = floorY; y < SH; y = floorY + ++r * bh) {
      c.fillRect(0, y, SW, 1.5 * u);
      for (let k = 0, x = (r % 2) * 90 * u; x < SW; x = ((r % 2) * 90 + ++k * 180) * u) c.fillRect(x, y, 1.5 * u, bh);
    }
  } else if (theme === 'rooftop') {
    bgSky(c, 0, floorY, bg.SKY.night);
    c.fillStyle = '#353a4c'; c.beginPath(); c.arc(SW * 0.8, SH * 0.16, SH * 0.055, 0, Math.PI * 2); c.fill();
    bgSkyline(c, floorY, 0.22);
    c.fillStyle = bg.BASE.rooftop; c.fillRect(0, floorY, SW, SH - floorY);
    c.fillStyle = '#16171e'; c.fillRect(0, floorY, SW, 3 * u);
  } else if (theme === 'comic') {
    const cx = SW / 2, cy = SH / 2, r = Math.hypot(SW, SH);
    c.fillStyle = '#1c1a25';
    for (let i = 0; i < 48; i += 2) {
      const a = i / 48 * Math.PI * 2, b = (i + 1) / 48 * Math.PI * 2;
      c.beginPath(); c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); c.lineTo(cx + Math.cos(b) * r, cy + Math.sin(b) * r);
      c.fill();
    }
    c.fillStyle = '#24212f';
    for (let row = 0, y = 7 * u; y < SH; y = (7 + 14 * ++row) * u) for (let k = 0, x = (7 + row % 2 * 7) * u; x < SW; x = (7 + row % 2 * 7 + 14 * ++k) * u) {
      const d = Math.hypot(x - cx, y - cy) / (r / 2);
      if (d > 0.35) { c.beginPath(); c.arc(x, y, Math.min(4, d * 3.2) * u, 0, Math.PI * 2); c.fill(); }
    }
  } else if (theme === 'daynight') {
    const phase = bg.skyPhase(date);
    bgSky(c, 0, floorY, bg.SKY[phase]);
    if (phase === 'night') {
      c.fillStyle = '#5a6078';
      for (let i = 0; i < 90; i++) c.fillRect(bgHash(i) * SW, bgHash(i + 300) * floorY * 0.7, 1.5 * u, 1.5 * u);
    }
    bgSkyline(c, floorY, phase === 'day' ? 0 : phase === 'night' ? 0.22 : 0.1);
    c.fillStyle = bg.BASE.daynight; c.fillRect(0, floorY, SW, SH - floorY);
  } else if (theme === 'arena') {
    bgSky(c, 0, floorY, bg.SKY.night);
    for (const x of [SW * 0.1, SW * 0.9]) floodlight(c, x, SH * 0.1, floorY);
    // The stands, with a rail at each tier's foot
    for (let i = 0; i < TIERS; i++) {
      const y = tierTop(i);
      c.fillStyle = bg.STAND; c.fillRect(0, y, SW, TIER * u);
      c.fillStyle = '#16171e'; c.fillRect(0, y + (TIER - 2) * u, SW, 2 * u);
    }
    // The boards between the front tier and the floor
    c.fillStyle = '#0a0c14'; c.fillRect(0, floorY - BOARDS * u, SW, BOARDS * u);
    c.fillStyle = '#16171e'; c.fillRect(0, floorY - BOARDS * u, SW, 2 * u);
    for (let x = 60 * u, k = 0; x < SW; x = (60 + 120 * ++k) * u) c.fillRect(x, floorY - BOARDS * u, 1.5 * u, BOARDS * u);
    c.fillStyle = bg.BASE.arena; c.fillRect(0, floorY, SW, SH - floorY);
    c.fillStyle = '#16171e'; c.fillRect(0, floorY, SW, 3 * u);
    c.strokeStyle = '#16171e'; c.lineWidth = 2 * u;
    c.beginPath(); c.ellipse(SW / 2, (floorY + SH) / 2, 300 * u, 60 * u, 0, 0, Math.PI * 2); c.stroke();
  }
}
// A mast from the stands up to a panel of lamps around (x, y), with a dim glow about it
function floodlight(c, x, y, foot) {
  const u = bgUnit(), g = c.createRadialGradient(x, y, 0, x, y, 110 * u);
  g.addColorStop(0, 'rgba(53,58,76,0.6)'); g.addColorStop(1, 'rgba(53,58,76,0)');
  c.fillStyle = g; c.fillRect(x - 110 * u, y - 110 * u, 220 * u, 220 * u);
  c.fillStyle = '#0a0c14'; c.fillRect(x - 2 * u, y, 4 * u, foot - y); c.fillRect(x - 30 * u, y - 16 * u, 60 * u, 32 * u);
  c.fillStyle = '#353a4c'; c.beginPath();
  for (let k = 0; k < 8; k++) {
    const lx = x + (k % 4 - 1.5) * 14 * u, ly = y + (k < 4 ? -7 : 7) * u;
    c.moveTo(lx + 5 * u, ly); c.arc(lx, ly, 5 * u, 0, Math.PI * 2);
  }
  c.fill();
}

// ---------- The arena's crowd (issue #954) ----------
// Three tiers of two rows of heads and shoulders. Every other column of a tier is one group, painted
// once into a canvas of its own and copied each frame with an offset, so neighbors jump out of step
// and the crowd costs a frame six more copies and no more paths. heat is the excitement, 0 to 1,
// and t the game seconds the groups move by. crowdStep() alone changes them,
// from what it sees of the fight, and it draws no random number, so a seed gives the same fight
// with any theme on. The drawing only reads them, so a paused redraw draws the same picture; a
// knockout replay draws the crowd of its own moment, as it does the weather, and runs no step.
const crowd = { heat: 0, t: 0 };
// A sight excites the crowd for CROWD_SEES seconds, long enough to rise all the way at CROWD_RISE
// seconds from 0 to 1, so it jumps up without a jump in the picture; it calms down in CROWD_CALM
const CROWD_SEES = 0.15, CROWD_RISE = 0.12, CROWD_CALM = 2;
const CROWD_HIT = 0.5, CROWD_WIN = 0.6;   // What a launch or a wall slam, and the win banner, raise it to
// Called at the end of each step of the fight; won: whether the round is over, the win banner up
function crowdStep(dt, won) {
  let want = won ? CROWD_WIN : 0;
  for (const f of fighters) {
    if (f.rag && f.rag.age < CROWD_SEES) want = 1;
    else if ((f.state === 'launched' || f.state === 'splat') && f.st < CROWD_SEES) want = Math.max(want, CROWD_HIT);
  }
  crowd.t += dt;
  crowd.heat = want > crowd.heat ? Math.min(want, crowd.heat + dt / CROWD_RISE) : Math.max(want, crowd.heat - dt / CROWD_CALM);
}
// Sizes in the scenery's unit: a tier's height and a row's, the boards under the front tier, from one
// column of heads to the next, the dark rim around each, and how far a group sways to each side
const TIERS = 3, ROW = 32, TIER = 2 * ROW, BOARDS = 26, COLUMN = 24, RIM = 1.5, SWAY = 1;
// How high a group jumps at full excitement and how fast, in radians a second. Reduce flashing and
// screen shake is about flashes and the shaking screen, so with it on the crowd jumps too, but low and slow
const CHEER = { high: 12, rate: 6.5 }, SOFT_CHEER = { high: 4.8, rate: 3.25 };
const tierTop = i => floorTop * S - (BOARDS + (TIERS - i) * TIER) * bgUnit();
// A group is wider than the screen by its sway on both sides, and by a little for the rounding in drawCrowd()
const groupWidth = () => SW + (2 * SWAY + 2) * bgUnit();
// Group g, from its tier's top left corner at (0, 0). A head stands right in front of one of its own
// group, so a jump never takes it behind the other group's shoulders; the rim keeps it apart from
// whatever it jumps in front of
function paintGroup(c, g) {
  const u = bgUnit(), tier = g >> 1, columns = Math.ceil(groupWidth() / (COLUMN * u));
  for (const row of [2 * tier, 2 * tier + 1]) for (const rim of [RIM * u, 0]) {
    c.fillStyle = rim ? bg.STAND : bg.ROWS[row]; c.beginPath();
    for (let k = g % 2; k <= columns; k += 2) {
      const s = row * 1000 + k, r = (6 + bgHash(s) * 1.5) * u;
      const hx = ((k + tier / 2) * COLUMN + (bgHash(s + 300) - 0.5) * 5) * u, hy = (10 + ROW * (row % 2) + bgHash(s + 600) * 3) * u, sy = hy + 2.2 * r;
      c.moveTo(hx + r + rim, hy); c.arc(hx, hy, r + rim, 0, Math.PI * 2);
      c.moveTo(hx - 1.7 * r - rim, sy); c.ellipse(hx, sy, 1.7 * r + rim, 1.3 * r + rim, 0, Math.PI, Math.PI * 2);
    }
    c.fill();
  }
}
// Each group is placed on a whole pixel: between two, a copy is blended from its neighbors, which
// cost five times as much at 4K with the canvas drawn in software
function drawCrowd(g) {
  const u = bgUnit(), jump = cfg.reduceMotion ? SOFT_CHEER : CHEER, whole = v => Math.round(v * dpr) / dpr;
  for (let i = 0; i < 2 * TIERS; i++) {
    const x = whole((Math.sin(crowd.t * 0.9 + i * 2.1) - 1) * SWAY * u), group = bg.crowd[i];
    const y = whole(tierTop(i >> 1) - crowd.heat * jump.high * Math.abs(Math.sin(crowd.t * jump.rate + i * 1.3)) * u);
    if (group) { g.drawImage(group, x, y, group.width / dpr, group.height / dpr); continue; }
    g.translate(x, y); paintGroup(g, i); g.translate(-x, -y);   // No offscreen canvas
  }
}

// ---------- Your own picture (issue #988) ----------
// It is drawn once into the cache under a black veil of one strength for every picture, so that a
// white one gets no lighter than bg.LIGHTEST: the colors of the fight stand out from that tone, and
// from all that is darker. A picture is not measured (one may be light and dark at once, and a
// canvas holding a file:/// image cannot be read back). Picture brightness only makes the veil stronger.
// The lightest a picture gets at the brightness chosen, 0 to 255
const pictureLight = () => parseInt(bg.LIGHTEST.slice(1, 3), 16) * cfg.pictureLight;
// Called when the theme or the file is set. Only the Image asked for last is kept, so one that
// arrives after another was chosen is drawn nowhere; and none is held under another theme
function loadPicture() {
  bg.picture = null;
  if (cfg.bgTheme !== 'picture' || !cfg.picture) return;
  bg.picture = new Image();
  bg.picture.onload = repaint;
  bg.picture.src = 'file:///' + cfg.picture;   // Wallpaper Engine gives an absolute path, URL-encoded
}
// The picture over w x h, as CSS cover does: its own shape, centered, what does not fit cut off.
// Behind a see-through one is bg.BASE.picture, which drawScene() fills the screen with
function paintPicture(c, w, h) {
  const { naturalWidth: iw, naturalHeight: ih } = bg.picture, k = Math.max(w / iw, h / ih);
  c.imageSmoothingQuality = 'high';   // A photo is often far larger than the screen
  c.drawImage(bg.picture, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
  c.fillStyle = `rgba(0,0,0,${1 - pictureLight() / 255})`; c.fillRect(0, 0, w, h);
}
// How far the backdrop reaches past the screen on every side. A drawn theme does not: the strip a
// shake uncovers has its base color. A picture's edge has no one color, so it reaches as far as the
// strongest shake goes, in whole device pixels, so that the copy is not blended
const overhang = theme => (theme === 'picture' ? Math.ceil(SHAKE_MOST * SH / 1080 * dpr) / dpr : 0);

// ---------- Random (issue #1031) ----------
// One of the drawn scenes, another every SCENE_ROUNDS rounds, which fades in over the first SCENE_FADE
// game seconds of its round. The scene is worked out from the round's number and the seed alone, so it
// draws none of the fight's random numbers: a seed gives the same fight on any background.
const SCENES = ['dojo', 'rooftop', 'comic', 'daynight', 'arena'], SCENE_ROUNDS = 3, SCENE_FADE = 0.5;
// The scenes come in laps of all five, each lap in an order of its own
function sceneLap(lap) {
  const draw = mulberry((SEED ^ Math.imul(lap + 1, 0x85EBCA6B)) >>> 0);
  return SCENES.map(s => [draw(0, 1), s]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
}
function sceneOf(round) {
  const n = Math.floor((round - 1) / SCENE_ROUNDS), lap = Math.floor(n / SCENES.length), order = sceneLap(lap);
  // A lap that would begin with the scene the last one ended on swaps its first two; its own end stays
  if (lap > 0 && order[0] === sceneLap(lap - 1).at(-1)) order.unshift(...order.splice(1, 1));
  return order[n % SCENES.length];
}
// This round's scene, the one it took over from and the game seconds since. It is kept up under every
// setting, so choosing Random shows this round's scene at once. Only a step moves t, as it does the
// crowd's, so a pause holds the fade and a paused redraw draws the same picture.
const scene = { theme: '', old: '', t: 0 };
// Called as a round begins
function pickScene(round) {
  const theme = sceneOf(round);
  if (theme !== scene.theme) Object.assign(scene, { theme, old: scene.theme, t: 0 });
}
function stepScene(dt) { scene.t += dt; }
const fading = () => cfg.bgTheme === 'random' && scene.old !== '' && scene.t < SCENE_FADE;

// ---------- What shows ----------
// The theme on the screen, which every color drawn over it goes by: in a fade, the one of the two that
// covers more. Picture is Plain while its file loads, and when none is chosen or it cannot be read
// (an Image that failed is complete too, with no width)
function shownTheme() {
  if (cfg.bgTheme === 'random') return fading() && scene.t < SCENE_FADE / 2 ? scene.old : scene.theme;
  return cfg.bgTheme === 'picture' && !(bg.picture?.complete && bg.picture.naturalWidth > 0) ? 'plain' : cfg.bgTheme;
}
// All that shows, as { theme, share } with shares that add up to 1: one theme, or the two of a fade.
// The first is drawn opaque and the second over it at its share. The arena goes first: its crowd is
// drawn head over head, which would show through one another in a see-through one.
function shownScenes() {
  if (!fading()) return [{ theme: shownTheme(), share: 1 }];
  const u = scene.t / SCENE_FADE, two = [{ theme: scene.old, share: 1 - u }, { theme: scene.theme, share: u }];
  return scene.theme === 'arena' ? two.reverse() : two;
}

// ---------- The cache ----------
// A browser that loses its graphics process (a driver reset) empties every canvas, then fires
// contextrestored on each: the cache is painted again, and a paused frame draws once (issue #822)
function repaint() { for (const c of bg.caches.values()) c.key = ''; setRedraw(true); }
// Canvas, or a new one where there is none yet, made w x h CSS pixels large and painted by paint
function bgLayer(canvas, w, h, paint) {
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.addEventListener?.('contextrestored', repaint);
  }
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  paint(c);
  return canvas;
}
// Frees a canvas's pixels (about 33 MB for the backdrop at 4K) instead of holding them
const freeLayer = canvas => { canvas.width = canvas.height = 0; };
// Lets go of every cache but those of the scenes given
function dropBackground(scenes = []) {
  for (const [theme, { canvas, tiles }] of bg.caches) {
    if (scenes.some(s => s.theme === theme)) continue;
    freeLayer(canvas); tiles.forEach(freeLayer);
    if (theme === 'arena') bg.crowd.splice(0).forEach(freeLayer);
    bg.caches.delete(theme);
  }
}
// The theme's cache, its canvas w x h, painted by paint when it is new or its key has changed; undefined
// where no offscreen canvas can be made
function cached(theme, key, w, h, paint) {
  if (typeof document.createElement !== 'function') return undefined;
  const held = bg.caches.get(theme);
  if (held?.key === key) return held;
  bg.builds++;
  held?.tiles.forEach(freeLayer);
  const made = { canvas: bgLayer(held?.canvas, w, h, paint), key, tiles: new Map() };
  bg.caches.set(theme, made);
  if (theme === 'arena') for (let g = 0; g < 2 * TIERS; g++) bg.crowd[g] = bgLayer(bg.crowd[g], groupWidth(), TIER * bgUnit(), c => paintGroup(c, g));
  return made;
}
// Draws the part of a cache's canvas around head on g, where the whole canvas would lie from
// (-over, -over), pixel for pixel. Drawn through a clip, a canvas costs the graphics card by its own size, not by what
// shows of it: 16 heads took a frame of the arena at 4K 38% longer (issue #1151). So a head is drawn from a
// small copy of the part it is in, made when the first head comes there and kept as long as the cache. A
// tile starts every TILE pixels and reaches one head farther, so one always holds the whole head. At
// most the tiles cover the canvas once, with their overlaps about 1.6 times its pixels at 4K.
const TILE = 256;
function drawTile(g, { canvas, tiles }, head, over) {
  // The head's box in the canvas's pixels, with what smoothing reads around it in a shake
  const r = head.r * dpr + 2, box = Math.ceil(2 * r);
  const from = at => Math.max(0, Math.floor(((at + over) * dpr - r) / TILE)) * TILE;
  const x = from(head.x), y = from(head.y), key = x + ',' + y;
  const tw = Math.min(TILE + box, canvas.width - x), th = Math.min(TILE + box, canvas.height - y);
  if (tw <= 0 || th <= 0) return;   // Past the right or the bottom edge
  let tile = tiles.get(key);
  if (!tile) {
    tile = document.createElement('canvas'); tile.width = tw; tile.height = th;
    tile.getContext('2d').drawImage(canvas, -x, -y);
    tiles.set(key, tile);
  }
  g.drawImage(tile, x / dpr - over, y / dpr - over, tw / dpr, th / dpr);
}
// Whether a pixel of a cache's canvas, drawn w x h, is as large as one of the screen. One drawn larger or
// smaller (the zoom of a knockout, a screen of a fraction of a pixel) is smoothed, and a tile of it comes out a
// shade off the whole here and there, so a head then draws the whole: that lasts a moment, or is a rare size
const pixelSized = ({ canvas }, w, h) => view.z === 1 && Math.abs(canvas.width - w * dpr) < 1e-6 && Math.abs(canvas.height - h * dpr) < 1e-6;
// Called from render() for any theme but Plain, after the flat fill; (ox, oy) is the screen shake
function drawBackground(ox, oy) {
  dropBackground(shownScenes());   // Before the new one is painted, so a change of setting never holds two
  // The slow-motion finish zooms the backdrop with the world, about the same point, so its
  // painted floor line stays on the world floor (issue #219). Zoomed in about a point on the
  // screen, the backdrop drawn larger still covers the whole screen. Screen shake offsets it
  // as it does the world, so the painted floor does not slide under the fighters (issue #254);
  // for the few frames a shake lasts, it can uncover a strip as wide as the shake at an edge,
  // which has the theme's base color (#899), or a picture's own overhang (#988).
  const zm = viewZoom(), z = zm ? zm.z : 1;
  const tx = ox * z + (zm ? zm.cx * (1 - z) : 0), ty = oy * z + (zm ? zm.cy * (1 - z) : 0);
  if (zm || tx || ty) ctx.setTransform(dpr * z, 0, 0, dpr * z, tx * dpr, ty * dpr);
  layScenes(ctx);
}
// Lays the scenes that show on g, whose units are the screen's CSS pixels: all of them, or what is around
// head, a circle { x, y, r } that g is clipped to
function layScenes(g, head) {
  // Before the window has a real size (resize() sets both) the cache would be 0 x 0, which drawImage refuses
  if (!SW) return;
  const date = bg.now();
  shownScenes().forEach(({ theme, share }, i) => {
    // Day and night's picture depends only on the phase, so the cache is rebuilt when the phase
    // changes, not each minute (issue #266)
    const look = theme === 'daynight' ? bg.skyPhase(date) : theme === 'picture' ? cfg.pictureLight : '';
    // No cfg.bg: every theme paints over the whole backdrop, so the color never shows in it
    const key = [SW, SH, dpr, S, look].join();
    const over = overhang(theme), w = SW + 2 * over, h = SH + 2 * over;
    const paint = c => (theme === 'picture' ? paintPicture(c, w, h) : bgPaint(c, theme, date));
    const cache = cached(theme, key, w, h, paint);
    g.globalAlpha = i > 0 ? share : 1;
    if (cache && head && pixelSized(cache, w, h)) drawTile(g, cache, head, over);
    else if (cache) g.drawImage(cache.canvas, 0 - over, 0 - over, w, h);
    else { g.translate(-over, -over); paint(g); }   // No offscreen canvas: paint every frame
    if (theme === 'arena') drawCrowd(g);
  });
  g.globalAlpha = 1;
}
// Lays the backdrop over what is inside the path on g, the circle r around at, pixel for pixel as drawBackground() drew it there:
// a head hides the body behind it and shows what the fight stands before, of however many colors that is
// (issue #1133). g has the world transform, on the screen or on a canvas moved by whole pixels (asOne).
// No shadow: the glow of the music would be worked out for the whole picture. The path may be gone after.
function backdropInside(g, at, r) {
  const { e, f } = g.getTransform(), k = dpr * view.z;
  g.save();
  g.clip(); g.shadowBlur = 0; g.setTransform(k, 0, 0, k, e, f);
  layScenes(g, { x: at.x * S, y: at.y * S, r: r * S });
  g.restore();
}

export {
  bg, bgHash, drawRand, dojoPanes, loadPicture, pickScene, stepScene, shownTheme, shownScenes, drawBackground, backdropInside,
  dropBackground, repaint, crowd, crowdStep
};
