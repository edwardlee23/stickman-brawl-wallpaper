// Weather: rain or snow over the backdrop (issue #625, issue #620)
import { cfg } from './config.js';
import { rand } from './util.js';
import { ctx, S, worldW, worldH, floorTop, DEPTH } from './world.js';
import { clearer } from './render.js';
import { bgHash, dojoPanes, shownScenes } from './background.js';

// This round's weather ('' clear, 'rain' or 'snow'; see Weather below) and the game seconds it has
// fallen for, which move the drops and flakes
let weather = '', weatherT = 0;
function setWeatherT(v) { weatherT = v; }

// ---------- Weather (issue #625) ----------
// Optional rain or snow (the Weather setting, off by default; Random picks one of the two for each
// round from the round's own fightRand, and with any other value nothing draws a random number),
// drawn over the backdrop and behind the fight, with small effects on it: rain dims a fireball
// (RAIN_FIRE of its damage, RAIN_GLOW of its glow, half its trail) and snow slows a slide
// (SNOW_SLIDE). Each drop and flake is placed from its index (bgHash) and weatherT, the game
// seconds the weather has fallen for, so there is no state to keep: the weather stops with a pause
// and slows with the slow-motion finish, a paused redraw draws the same picture, and a replay
// draws the rain of its own moment. It flashes nothing, and it moves with the screen shake only
// as the world does, so Reduce flashing and screen shake keeps it steady. The dojo is a room, so
// there it falls only behind the paper windows, clipped to them; its effects stay the same on
// every background (issue #730).
const RAIN_FIRE = 0.7, RAIN_GLOW = 0.55;
const RAIN_AREA = 3500, SNOW_AREA = 5000, WEATHER_MAX = 400;   // World area per drop and per flake, and the most drawn
const RAIN_SLANT = 0.2;   // How far a drop drifts across for each unit it falls
let weatherPicked = 'off';   // The setting this round's weather was picked under
function pickWeather() {
  weatherPicked = cfg.weather;
  weather = cfg.weather === 'random' ? (rand(0, 1) < 0.5 ? 'rain' : 'snow') : cfg.weather === 'rain' || cfg.weather === 'snow' ? cfg.weather : '';
}
// A drop falls from above the screen to the floor at a depth of its own, and a flake does too,
// swaying; light on a dark backdrop (every theme, Day and night included) and dark on a light
// Background color, whichever stands out more, so it reads on either and on a medium one (#745).
// Each is one path, stroked or filled once.
function drawFall() {
  const t = weatherT, wide = worldW + 60;
  const wrap = x => ((x % wide) + wide) % wide - 30;
  ctx.beginPath();
  if (weather === 'rain') {
    const n = Math.min(WEATHER_MAX, Math.round(worldW * worldH / RAIN_AREA));
    for (let i = 0; i < n; i++) {
      const v = 560 + bgHash(i) * 240, len = 9 + bgHash(i + 7000) * 9;
      const span = floorTop + bgHash(i + 3000) * DEPTH + len;
      const p = (bgHash(i + 1000) * span + v * t) % span;   // How far it has fallen, from len above the top
      const x = wrap(bgHash(i + 2000) * wide - RAIN_SLANT * p), y = p - len;
      ctx.moveTo(x + RAIN_SLANT * len, y); ctx.lineTo(x, y + len);
    }
    ctx.strokeStyle = clearer('rgba(170,190,225,0.45)', 'rgba(60,80,110,0.5)'); ctx.lineWidth = 0.8;
    ctx.stroke();
  } else {
    const n = Math.min(WEATHER_MAX, Math.round(worldW * worldH / SNOW_AREA));
    for (let i = 0; i < n; i++) {
      const v = 28 + bgHash(i) * 36, r = 1.1 + bgHash(i + 7000) * 1.3;
      const span = floorTop + bgHash(i + 3000) * DEPTH + r * 2;
      const p = (bgHash(i + 1000) * span + v * t) % span;
      const x = wrap(bgHash(i + 2000) * wide + 8 * t + Math.sin(t * 0.9 + i * 1.7) * 10), y = p - r;
      ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = clearer('rgba(235,240,248,0.8)', 'rgba(105,120,148,0.7)');
    ctx.fill();
  }
}
// Draws the weather clipped to the dojo's panes, or to all the screen but them, at alpha
function drawFallBy(panes, alpha) {
  // The panes are in screen pixels, a world unit being S of them, as the backdrop is drawn
  ctx.save(); ctx.beginPath();
  for (const p of dojoPanes()) ctx.rect(p.x / S, p.y / S, p.w / S, p.h / S);
  if (panes) ctx.clip();
  else { ctx.rect(-worldW, -worldH, 3 * worldW, 3 * worldH); ctx.clip('evenodd'); }
  ctx.globalAlpha = alpha;
  drawFall();
  ctx.restore();
}
// In a fade of the Random background from or to the dojo (#1031) it falls behind the windows, as in
// both scenes, and over the rest as far as the other scene shows
function drawWeather() {
  const indoors = shownScenes().find(s => s.theme === 'dojo')?.share ?? 0;
  if (indoors === 0) { drawFall(); return; }
  drawFallBy(true, 1);
  if (indoors < 1) drawFallBy(false, 1 - indoors);
}

export {
  weather, weatherT, setWeatherT, RAIN_FIRE, RAIN_GLOW, weatherPicked, pickWeather, drawWeather
};
