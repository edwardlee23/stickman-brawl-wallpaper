// Sound: the synthesized sound effects (issue #620)
import { cfg } from './config.js';
import { clamp, sndRand } from './util.js';
import { worldW, stats } from './world.js';

// ---------- Sound ----------
// Every sound is synthesized from noise and oscillators, so nothing is loaded.
// The AudioContext is created on the first sound played while sound is on.
const MAX_VOICES = 6, SFX_GAP = 0.04;      // sounds at once; seconds between two of one kind
// Knockout and win sounds have priority (issue #473): they skip the gap, and at the cap
// they take the voice of the oldest minor sound, so no knockout or round end is silent.
const SFX_MAJOR = { ko: true, win: true };
const snd = { ac: null, master: null, noise: null, voices: [], last: {} };
function soundContext() {
  if (snd.ac) return snd.ac;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { snd.ac = new AC(); } catch (e) { return null; }
  snd.master = snd.ac.createGain();
  snd.master.gain.value = cfg.volume;
  // A limiter after the master, so several loud sounds at once do not clip
  const lim = snd.ac.createDynamicsCompressor();
  lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12;
  lim.attack.value = 0.002; lim.release.value = 0.2;
  snd.master.connect(lim);
  lim.connect(snd.ac.destination);
  const n = Math.floor(snd.ac.sampleRate * 0.5);
  snd.noise = snd.ac.createBuffer(1, n, snd.ac.sampleRate);
  const d = snd.noise.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = sndRand(-1, 1);
  return snd.ac;
}
// A gain that rises to peak in 5 ms and decays to silence by t + dur.
function envGain(ac, out, t, peak, dur) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(out);
  return g;
}
// An oscillator gliding from f0 to f1 Hz.
function tone(ac, out, t, type, f0, f1, dur, peak) {
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  o.connect(envGain(ac, out, t, peak, dur));
  o.start(t); o.stop(t + dur + 0.02);
}
// White noise through a filter whose frequency glides from f0 to f1 Hz.
function noise(ac, out, t, filter, f0, f1, dur, peak, q = 1) {
  const s = ac.createBufferSource();
  s.buffer = snd.noise;
  const f = ac.createBiquadFilter();
  f.type = filter; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  s.connect(f); f.connect(envGain(ac, out, t, peak, dur));
  s.start(t, sndRand(0, 0.2)); s.stop(t + dur + 0.02);
}
// Each recipe plays one sound at time t and returns how long it lasts.
// s scales loudness (0.3 to 1.6); v is a small random detune, so repeats differ.
const SFX = {
  hit: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 1800 * v, 1500 * v, 0.06, 0.4 * s, 1.2); tone(ac, o, t, 'sine', 160 * v, 70 * v, 0.09, 0.5 * s); return 0.1; },
  hitBig: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 1200 * v, 800 * v, 0.12, 0.55 * s, 1); tone(ac, o, t, 'sine', 120 * v, 45 * v, 0.18, 0.7 * s); return 0.2; },
  block: (ac, o, t, s, v) => { noise(ac, o, t, 'highpass', 2500 * v, 2500 * v, 0.04, 0.25 * s); tone(ac, o, t, 'triangle', 900 * v, 700 * v, 0.03, 0.2 * s); return 0.05; },
  whiff: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 600 * v, 2000 * v, 0.15, 0.12 * s, 2); return 0.16; },
  boom: (ac, o, t, s, v) => { tone(ac, o, t, 'sine', 90 * v, 35 * v, 0.4, 0.6 * s); noise(ac, o, t, 'lowpass', 400 * v, 150 * v, 0.35, 0.4 * s); return 0.4; },
  wall: (ac, o, t, s, v) => { noise(ac, o, t, 'lowpass', 1500 * v, 400 * v, 0.3, 0.5 * s); tone(ac, o, t, 'square', 70 * v, 50 * v, 0.2, 0.1 * s); return 0.3; },
  ko: (ac, o, t, s, v) => { tone(ac, o, t, 'sine', 110 * v, 30 * v, 0.45, 0.75 * s); noise(ac, o, t, 'lowpass', 600 * v, 200 * v, 0.2, 0.25 * s); return 0.45; },
  charge: (ac, o, t, s, v) => { tone(ac, o, t, 'triangle', 200 * v, 800 * v, 0.5, 0.1 * s); return 0.5; },
  fire: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 3000 * v, 500 * v, 0.25, 0.35 * s); tone(ac, o, t, 'sine', 300 * v, 80 * v, 0.2, 0.4 * s); return 0.25; },
  step: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 900 * v, 900 * v, 0.025, 0.1 * s, 1.5); return 0.03; },
  zap: (ac, o, t, s, v) => { noise(ac, o, t, 'highpass', 5000 * v, 1200 * v, 0.35, 0.5 * s); tone(ac, o, t, 'square', 1400 * v, 90 * v, 0.2, 0.12 * s); return 0.35; },
  freeze: (ac, o, t, s, v) => { tone(ac, o, t, 'triangle', 2600 * v, 1700 * v, 0.14, 0.18 * s); noise(ac, o, t, 'highpass', 6000 * v, 4000 * v, 0.12, 0.2 * s); return 0.14; },
  gust: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 350 * v, 1100 * v, 0.5, 0.3 * s, 1.5); return 0.5; },
  toss: (ac, o, t, s, v) => { noise(ac, o, t, 'bandpass', 4500 * v, 2500 * v, 0.09, 0.2 * s, 3); return 0.1; },
  poof: (ac, o, t, s, v) => { noise(ac, o, t, 'lowpass', 1400 * v, 250 * v, 0.3, 0.45 * s); return 0.3; },
  shield: (ac, o, t, s, v) => { tone(ac, o, t, 'sine', 520 * v, 880 * v, 0.22, 0.25 * s); tone(ac, o, t, 'triangle', 1040 * v, 1760 * v, 0.18, 0.08 * s); return 0.22; },
  win: (ac, o, t, s) => { [523, 659, 784].forEach((f, i) => tone(ac, o, t + i * 0.13, 'triangle', f, f, 0.12, 0.2 * s)); return 0.4; },
};
// Plays a sound of the given kind, panned to world x; false if it did not start.
function sfx(kind, x, strength = 1) {
  if (!cfg.sound || !SFX[kind]) return false;
  const ac = soundContext();
  // A suspended context (a browser before the first click) has its clock stopped: a sound
  // scheduled now would wait and play with every other one at once when it resumes.
  if (!ac || ac.state !== 'running') return false;
  const t = ac.currentTime;
  const major = SFX_MAJOR[kind];
  if (!major && t - (snd.last[kind] ?? -1) < SFX_GAP) return false;
  snd.voices = snd.voices.filter(v => v.end > t);
  if (snd.voices.length >= MAX_VOICES) {
    if (!major) return false;
    // Cuts the oldest minor sound off; with none, plays over the cap (the limiter holds it)
    const i = snd.voices.findIndex(v => !SFX_MAJOR[v.kind]);
    if (i >= 0) snd.voices.splice(i, 1)[0].out.disconnect();
  }
  // Each sound plays through a node of its own, so a major sound can cut it off
  let out;
  if (ac.createStereoPanner) {
    out = ac.createStereoPanner();
    out.pan.value = x === undefined || !worldW ? 0 : clamp(x / worldW * 2 - 1, -1, 1) * 0.6;
  } else out = ac.createGain();
  out.connect(snd.master);
  const dur = SFX[kind](ac, out, t, clamp(strength, 0.3, 1.6), sndRand(0.94, 1.06));
  snd.last[kind] = t; snd.voices.push({ end: t + dur, kind, out });
  stats.sfx[kind] = (stats.sfx[kind] || 0) + 1;
  return true;
}
function soundSetVolume() { if (snd.master) snd.master.gain.value = cfg.volume; }
// Suspends the context while the wallpaper is paused or sound is off, so it does not
// keep processing silence for hours; resumes it otherwise.
function soundSetPaused(v) {
  if (!snd.ac) return;
  const p = v || !cfg.sound ? snd.ac.suspend() : snd.ac.resume();
  if (p && p.catch) p.catch(() => {});
}

export { snd, sfx, soundSetVolume, soundSetPaused };
