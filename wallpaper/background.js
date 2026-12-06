// Background themes: the dojo, rooftop, comic and day-and-night backdrops (issue #620)
import { cfg } from './config.js';
import { clamp } from './util.js';
import { ctx, SW, SH, dpr, S, floorTop } from './world.js';
import { viewZoom } from './replay.js';

// ---------- Background themes ----------
// Drawn in code with a few dark, low-contrast shapes, so the figures stay readable. A theme
// is painted once into an offscreen canvas and copied each frame; the copy is repainted only
// when the size, the device pixel ratio, the figure size, the theme or (for Day and night)
// the time-of-day phase changes. Plain is the flat background color, as before, and makes
// no canvas.
const bg = {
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
      if (px < b.x + b.w + 1 && py >= floorY - b.h) return '#0a0c14';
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
function bgSky(c, top, bottom, colors) {
  const g = c.createLinearGradient(0, top, 0, bottom);
  colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col));
  c.fillStyle = g; c.fillRect(0, 0, SW, bottom);
}
// The skyline's buildings, left to right, as { i, x, w, h } in screen pixels
function* bgBuildings(floorY) {
  for (let x = -10, i = 0; x < SW; i++) {
    const w = 40 + bgHash(i) * 90, h = floorY * (0.18 + bgHash(i + 50) * 0.32);
    yield { i, x, w, h };
    x += w + 4 + bgHash(i + 99) * 14;
  }
}
function bgSkyline(c, floorY, lit) {
  for (const { i, x, w, h } of bgBuildings(floorY)) {
    c.fillStyle = '#0a0c14'; c.fillRect(x, floorY - h, w + 1, h);
    c.fillStyle = '#3a3420';
    for (let wy = floorY - h + 10; wy < floorY - 12; wy += 16)
      for (let wx = x + 7, j = 0; wx < x + w - 10; wx += 13, j++)
        if (bgHash(i * 131 + wy * 7 + j) < lit) c.fillRect(wx, wy, 5, 7);
  }
}
function bgPaint(c, theme, date) {
  const floorY = floorTop * S;
  c.fillStyle = cfg.bg; c.fillRect(0, 0, SW, SH);
  if (theme === 'dojo') {
    c.fillStyle = '#1a1510'; c.fillRect(0, 0, SW, floorY);
    const pw = Math.max(80, SW / 7), top = SH * 0.08, bottom = floorY - SH * 0.05;
    for (let x = pw * 0.2; x + pw * 0.8 < SW; x += pw) {
      c.fillStyle = '#29231a'; c.fillRect(x, top, pw * 0.8, bottom - top);
      c.fillStyle = '#1a1510';
      for (let k = 1; k < 3; k++) c.fillRect(x + pw * 0.8 * k / 3 - 1, top, 2, bottom - top);
      for (let y = top + (bottom - top) / 4; y < bottom - 4; y += (bottom - top) / 4) c.fillRect(x, y - 1, pw * 0.8, 2);
    }
    c.fillStyle = '#120e0a'; c.fillRect(0, floorY - 6, SW, 6);
    c.fillStyle = '#17120c'; c.fillRect(0, floorY, SW, SH - floorY);
    c.fillStyle = '#100c08';
    const bh = Math.max(14, (SH - floorY) / 8);
    for (let y = floorY, r = 0; y < SH; y += bh, r++) {
      c.fillRect(0, y, SW, 1.5);
      for (let x = (r % 2) * 90; x < SW; x += 180) c.fillRect(x, y, 1.5, bh);
    }
  } else if (theme === 'rooftop') {
    bgSky(c, 0, floorY, bg.SKY.night);
    c.fillStyle = '#353a4c'; c.beginPath(); c.arc(SW * 0.8, SH * 0.16, SH * 0.055, 0, Math.PI * 2); c.fill();
    bgSkyline(c, floorY, 0.22);
    c.fillStyle = '#0c0d12'; c.fillRect(0, floorY, SW, SH - floorY);
    c.fillStyle = '#16171e'; c.fillRect(0, floorY, SW, 3);
  } else if (theme === 'comic') {
    c.fillStyle = '#16141d'; c.fillRect(0, 0, SW, SH);
    const cx = SW / 2, cy = SH / 2, r = Math.hypot(SW, SH);
    c.fillStyle = '#1c1a25';
    for (let i = 0; i < 48; i += 2) {
      const a = i / 48 * Math.PI * 2, b = (i + 1) / 48 * Math.PI * 2;
      c.beginPath(); c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); c.lineTo(cx + Math.cos(b) * r, cy + Math.sin(b) * r);
      c.fill();
    }
    c.fillStyle = '#24212f';
    for (let y = 7; y < SH; y += 14) for (let x = 7 + ((y - 7) / 14) % 2 * 7; x < SW; x += 14) {
      const d = Math.hypot(x - cx, y - cy) / (r / 2);
      if (d > 0.35) { c.beginPath(); c.arc(x, y, Math.min(4, d * 3.2), 0, Math.PI * 2); c.fill(); }
    }
  } else if (theme === 'daynight') {
    const phase = bg.skyPhase(date);
    bgSky(c, 0, floorY, bg.SKY[phase]);
    if (phase === 'night') {
      c.fillStyle = '#5a6078';
      for (let i = 0; i < 90; i++) c.fillRect(bgHash(i) * SW, bgHash(i + 300) * floorY * 0.7, 1.5, 1.5);
    }
    bgSkyline(c, floorY, phase === 'day' ? 0 : phase === 'night' ? 0.22 : 0.1);
    c.fillStyle = '#0c0d12'; c.fillRect(0, floorY, SW, SH - floorY);
  }
}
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
  if (!bg.canvas && typeof document.createElement === 'function') bg.canvas = document.createElement('canvas');
  // The slow-motion finish zooms the backdrop with the world, about the same point, so its
  // painted floor line stays on the world floor (issue #219). Zoomed in about a point on the
  // screen, the backdrop drawn larger still covers the whole screen. Screen shake offsets it
  // as it does the world, so the painted floor does not slide under the fighters (issue #254);
  // for the few frames a shake lasts, it can uncover a strip as wide as the shake at an edge.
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

export { bg, bgHash, drawRand, drawBackground };
