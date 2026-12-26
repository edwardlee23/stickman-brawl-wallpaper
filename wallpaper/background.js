// Background themes: the dojo, rooftop, comic and day-and-night backdrops (issue #620)
import { cfg } from './config.js';
import { clamp } from './util.js';
import { ctx, SW, SH, dpr, S, floorTop, setRedraw } from './world.js';
import { viewZoom } from './replay.js';

// ---------- Background themes ----------
// Drawn in code with a few dark, low-contrast shapes, so the figures stay readable. A theme
// is painted once into an offscreen canvas and copied each frame; the copy is repainted only
// when the size, the device pixel ratio, the figure size, the theme or (for Day and night)
// the time-of-day phase changes. Plain is the flat background color, as before, and makes
// no canvas.
const bg = {
  // The color each theme is painted over
  BASE: { dojo: '#17120c', rooftop: '#0c0d12', comic: '#16141d', daynight: '#0c0d12' },
  now: () => new Date(),   // Replaced in tests to set the clock
  builds: 0,               // Times the cache was painted, for tests
  canvas: null, key: '',
  // Sky gradient, top to bottom, for each time of day
  SKY: {
    night: ['#04060d', '#0b1020', '#121830'],
    dawn: ['#141a33', '#2a2440', '#4a3040'],
    day: ['#18283e', '#22364e', '#2e4458'],
    dusk: ['#1a1430', '#3a2034', '#4c2a26'],
  },
  skyPhase(d) {
    const h = d.getHours() + d.getMinutes() / 60;
    return h < 5 || h >= 20.5 ? 'night' : h < 7.5 ? 'dawn' : h < 18 ? 'day' : 'dusk';
  },
  // The fill inside a head: the backdrop behind the fighters' heads (the wall or the sky), so a
  // head reads as an outline over the theme rather than a dark disc. Day and night has none
  // here: its heads stand over a bright sky, near-black buildings or the floor, so each head
  // takes the color at its own place (dayNightAt, issue #497)
  headFill(theme, date) {
    if (theme === 'dojo') return '#1a1510';
    if (theme === 'rooftop') return bg.SKY.night[1];
    if (theme === 'comic') return '#16141d';
    return cfg.bg;
  },
  // The color bgPaint gives Day and night at the world point (x, y) under the sky stops given:
  // the floor, a skyline building (its lit windows aside) or the sky gradient at that height
  dayNightAt(stops, x, y) {
    const px = x * S, py = y * S, floorY = floorTop * S;
    if (py >= floorY) return '#0c0d12';
    for (const b of bgBuildings(floorY)) {
      if (b.x > px) break;
      if (px < b.x + b.w + bgUnit() && py >= floorY - b.h) return '#0a0c14';
    }
    const t = clamp(py / floorY, 0, 1) * (stops.length - 1), i = Math.min(Math.floor(t), stops.length - 2);
    const c0 = stops[i], c1 = stops[i + 1], k = t - i;
    let out = '#';
    for (let j = 1; j < 7; j += 2) {
      const a = parseInt(c0.slice(j, j + 2), 16), b = parseInt(c1.slice(j, j + 2), 16);
      out += Math.round(a + (b - a) * k).toString(16).padStart(2, '0');
    }
    return out;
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
    c.fillStyle = '#1a1510'; c.fillRect(0, 0, SW, floorY);
    for (const { x, y: top, w, h } of dojoPanes()) {
      c.fillStyle = '#29231a'; c.fillRect(x, top, w, h);
      c.fillStyle = '#1a1510';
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
  }
}
// A browser that loses its graphics process (a driver reset) empties every canvas, then fires
// contextrestored on each: the cache is painted again, and a paused frame draws once (issue #822)
function repaint() { bg.key = ''; setRedraw(true); }
// Called from render() for any theme but Plain, after the flat fill; (ox, oy) is the screen shake
function drawBackground(ox, oy) {
  // Before the window has a real size the cache would be 0 x 0, which drawImage refuses
  if (!(SW > 0 && SH > 0)) return;
  const date = bg.now();
  // Day and night's picture depends only on the phase, so the cache is rebuilt when the phase
  // changes, not each minute (issue #266)
  const phase = cfg.bgTheme === 'daynight' ? bg.skyPhase(date) : '';
  // No cfg.bg: every theme paints over the whole backdrop, so the color never shows in it
  const key = [cfg.bgTheme, SW, SH, dpr, S, phase].join();
  if (!bg.canvas && typeof document.createElement === 'function') {
    bg.canvas = document.createElement('canvas');
    bg.canvas.addEventListener?.('contextrestored', repaint);
  }
  // The slow-motion finish zooms the backdrop with the world, about the same point, so its
  // painted floor line stays on the world floor (issue #219). Zoomed in about a point on the
  // screen, the backdrop drawn larger still covers the whole screen. Screen shake offsets it
  // as it does the world, so the painted floor does not slide under the fighters (issue #254);
  // for the few frames a shake lasts, it can uncover a strip as wide as the shake at an edge,
  // which has the theme's base color (#899).
  const zm = viewZoom(), z = zm ? zm.z : 1;
  const tx = ox * z + (zm ? zm.cx * (1 - z) : 0), ty = oy * z + (zm ? zm.cy * (1 - z) : 0);
  if (zm || tx || ty) ctx.setTransform(dpr * z, 0, 0, dpr * z, tx * dpr, ty * dpr);
  if (!bg.canvas) { bgPaint(ctx, cfg.bgTheme, date); return; }   // No offscreen canvas: paint every frame
  if (key !== bg.key) {
    bg.key = key; bg.builds++;
    bg.canvas.width = Math.round(SW * dpr); bg.canvas.height = Math.round(SH * dpr);
    const c = bg.canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    bgPaint(c, cfg.bgTheme, date);
  }
  ctx.drawImage(bg.canvas, 0, 0, SW, SH);
}

export { bg, bgHash, drawRand, dojoPanes, drawBackground, repaint };
