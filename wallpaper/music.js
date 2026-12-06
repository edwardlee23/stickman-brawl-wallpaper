// Music: React to music, through Wallpaper Engine's audio listener (issue #620)
import { cfg } from './config.js';

// ---------- Music ----------
// "React to music": Wallpaper Engine hands the listener about 30 frames a second of 128 levels
// (64 left, 64 right, low to high frequency). A smoothed level and bass beats (low bins well
// above their running average) shorten the wait between moves and favor specials for a moment;
// they never change game speed. Silence, or no frames for 3 s, brings everything back to normal.
const music = { level: 0, avg: 0, beat: 0, hold: 0, t: 0, glow: musicGlow };
function musicReset() { music.level = 0; music.avg = 0; music.beat = 0; music.hold = 0; }
function musicListener(a) {
  if (!cfg.audio || !a || !a.length) return;
  let bass = 0, all = 0;
  const half = a.length >> 1;
  for (let i = 0; i < a.length; i++) { const v = Math.min(1, +a[i] || 0); all += v; if (i % half < 6) bass += v; }
  bass /= 12; all /= a.length;
  music.level += (Math.min(1, all * 2) - music.level) * 0.1;
  music.beat *= 0.88; music.hold--;
  if (bass > 0.15 && bass > music.avg * 1.5 + 0.05 && music.hold <= 0) { music.beat = 1; music.hold = 6; }
  music.avg += (bass - music.avg) * 0.05;
  if (music.level < 0.002) music.level = 0;
  if (music.beat < 0.01) music.beat = 0;
  if (music.avg < 0.002) music.avg = 0;
  music.t = performance.now();
}
// How strongly the music drives the fight now, 0 to 1 (0 when the setting is off)
function musicDrive(beatOnly) {
  if (!cfg.audio || !cfg.audioStrength) return 0;
  if (performance.now() - music.t > 3000) musicReset();
  return cfg.audioStrength * Math.min(1, music.beat + (beatOnly ? 0 : music.level * 1.5));
}
const musicDelay = () => 1 / (1 + 2 * musicDrive());          // Scales the wait after a move
const musicTempo = () => 1 + 2 * musicDrive();                // How fast that wait runs out
const musicSpecial = () => 1 + 2 * musicDrive();              // Extra weight for specials
function musicGlow() { return cfg.reduceMotion ? 0 : musicDrive(true); }
if (typeof window.wallpaperRegisterAudioListener === 'function') window.wallpaperRegisterAudioListener(musicListener);

export { music, musicReset, musicDelay, musicTempo, musicSpecial, musicGlow };
