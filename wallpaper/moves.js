// Moves: every move's keyframes and numbers, by style (issue #620)
import { P, fk } from './skeleton.js';

// ---------- Moves ----------
// Real martial arts (the strike point sweeps from W to A; F carries the impact on in the
// first FOLLOW of the recovery, before the return to guard)
const MOVES = [
  { id: 'jab', style: 'boxing', hit: 'hF', wind: 0.08, act: 0.1, rec: 0.14, dmg: 4, push: 20, lunge: 8, w: 3,
    W: { aF: 1.15, eF: 1.3, t: 0.15 }, A: { t: 0.25, aF: 1.55, eF: 0.02, aB: 0.5, eB: 2.3, lF: 0.45, kF: -0.25 },
    F: { t: 0.34, aF: 1.76, eF: 0, aB: 0.42, eB: 2.35, lF: 0.5, kF: -0.3 } },
  { id: 'cross', style: 'boxing', hit: 'hB', wind: 0.1, act: 0.1, rec: 0.18, dmg: 7, push: 35, lunge: 10, kd: 0.05, w: 2.5,
    W: { t: 0.05, aB: 0.55, eB: 2.1 }, A: { t: 0.45, aB: 1.58, eB: 0.02, aF: 0.7, eF: 2.0, lB: -0.55, kB: -0.05 },
    F: { t: 0.62, aB: 1.78, eB: 0, aF: 0.55, eF: 2.1, lB: -0.65, kB: -0.05, lF: 0.5 } },
  { id: 'hook', style: 'boxing', hit: 'hF', wind: 0.12, act: 0.1, rec: 0.2, dmg: 8, push: 30, lunge: 8, kd: 0.12, w: 2,
    W: { t: -0.05, aF: 1.1, eF: 1.9 }, A: { t: 0.4, aF: 1.85, eF: 1.0 },
    F: { t: 0.55, aF: 2.05, eF: 1.35, aB: 0.6, eB: 2.3 } },
  { id: 'uppercut', style: 'boxing', hit: 'hB', wind: 0.14, act: 0.1, rec: 0.22, dmg: 9, push: 25, lunge: 8, kd: 0.2, up: 1, w: 1.5,
    W: { t: 0.4, aB: 0.3, eB: 1.3, lF: 0.7, kF: -1.0, lB: -0.25, kB: -0.9 }, A: { t: -0.05, aB: 1.25, eB: 1.75, lF: 0.25, kF: 0, lB: -0.3, kB: 0 },
    F: { t: -0.2, aB: 1.7, eB: 1.4, aF: 0.7, eF: 2.0, lF: 0.2, kF: 0, lB: -0.25, kB: 0 } },
  // Two more (#1117). The hook to the body dips under the guard and comes up into the ribs: a blow that has whoever
  // it hits in the body double over (folds), its head within reach of the next punch. The overhand loops
  // over the guard and comes down on the head
  { id: 'bodyhook', style: 'boxing', hit: 'hF', folds: true, wind: 0.15, act: 0.1, rec: 0.22, dmg: 7, push: 40, lunge: 10, w: 1.8,
    W: { t: 0.4, aF: 0.05, eF: 1.8, aB: 0.9, eB: 2.0, lF: 1.15, kF: -2.0, lB: -0.3, kB: -1.4 }, A: { t: 0.25, aF: 0.8, eF: 0.95, aB: 0.9, eB: 2.1, lF: 0.8, kF: -1.1, lB: -0.5, kB: -0.6 },
    F: { t: 0.15, aF: 1.1, eF: 1.2, aB: 0.8, eB: 2.2, lF: 0.6, kF: -0.7, lB: -0.5, kB: -0.3 } },
  { id: 'overhand', style: 'boxing', hit: 'hB', near: 50, wind: 0.2, act: 0.12, rec: 0.28, dmg: 11, push: 30, lunge: 20, kd: 0.25, down: 1, w: 1.2,
    W: { t: -0.15, aB: 2.7, eB: 1.0, aF: 1.2, eF: 1.5, lF: 0.45, kF: -0.4, lB: -0.4, kB: -0.4 }, A: { t: 0.6, aB: 2.15, eB: -0.75, aF: 0.5, eF: 2.2, lF: 0.75, kF: -0.8, lB: -0.75, kB: -0.1 },
    F: { t: 0.85, aB: 1.5, eB: -0.6, aF: 0.2, eF: 2.2, lF: 0.85, kF: -0.95, lB: -0.9, kB: -0.1 } },

  { id: 'teep', style: 'muaythai', hit: 'fF', folds: true, wind: 0.14, act: 0.12, rec: 0.2, dmg: 6, push: 70, lunge: 6, kd: 0.12, w: 2.2,
    W: { t: -0.05, lF: 1.8, kF: -2.0 }, A: { t: -0.35, lF: 1.45, kF: 0.05, aF: 1.0, eF: 1.8, aB: 0.3, eB: 2.0 },
    F: { t: -0.5, lF: 1.65, kF: 0, aF: 0.9, eF: 1.9, aB: 0.15, eB: 2.1 } },
  { id: 'roundhouse', style: 'muaythai', hit: 'fB', wind: 0.16, act: 0.12, rec: 0.26, dmg: 11, push: 45, lunge: 10, kd: 0.18, w: 2.2,
    W: { t: -0.1, lB: -0.7, kB: -0.9 }, A: { t: -0.6, lB: 1.9, kB: 0.15, aB: -0.5, eB: 0.4, aF: 1.1, eF: 1.9 },
    F: { t: -0.7, lB: 2.15, kB: -0.3, aB: -0.7, eB: 0.5, aF: 1.2, eF: 2.0 } },
  { id: 'elbow', style: 'muaythai', hit: 'eF', wind: 0.1, act: 0.1, rec: 0.18, dmg: 10, push: 30, lunge: 10, kd: 0.2, w: 1.5,
    W: { aF: 0.9, eF: 2.1, t: 0.1 }, A: { t: 0.4, aF: 2.0, eF: 2.7, aB: 0.6, eB: 2.2 },
    F: { t: 0.55, aF: 2.25, eF: 2.8, aB: 0.45, eB: 2.3 } },
  { id: 'knee', style: 'muaythai', hit: 'kF', folds: true, wind: 0.12, act: 0.12, rec: 0.2, dmg: 9, push: 35, lunge: 12, up: 1, w: 1.5,
    W: { aF: 1.35, eF: 0.9, aB: 1.35, eB: 0.8, t: 0.15 }, A: { t: -0.15, lF: 1.75, kF: -2.2, lB: -0.1, kB: 0, aF: 1.1, eF: 1.2, aB: 1.1, eB: 1.2 },
    F: { t: -0.25, lF: 1.95, kF: -2.3, lB: -0.05, kB: 0, aF: 0.85, eF: 1.4, aB: 0.85, eB: 1.4 } },
  { id: 'lowkick', style: 'muaythai', hit: 'fB', wind: 0.13, act: 0.1, rec: 0.2, dmg: 6, push: 20, lunge: 6, kd: 0.1, w: 1.6,
    W: { t: -0.05, lB: -0.5, kB: -0.6 }, A: { t: -0.35, lB: 1.25, kB: 0.2, aB: -0.3, eB: 0.5 },
    F: { t: -0.45, lB: 1.5, kB: -0.15, aB: -0.5, eB: 0.6 } },
  // Three more (#1117). The clinch takes hold of its target, which stays on its feet (holds): the parts that take over,
  // two knees and a shove, follow only while it does (clasp() in hits.js). The flying knee strides (U) into a leap and
  // lands in the crouch V. The spinning elbow turns its back, and the elbow of the far arm comes round
  { id: 'clinch', style: 'muaythai', grab: 'clinch', holds: true, reach: 38, wind: 0.14, act: 0.16, rec: 0.25, dmg: 5, push: 0, lunge: 14, w: 1,
    W: { t: 0.2, aF: 1.3, eF: 0.6, aB: 1.2, eB: 0.7, lF: 0.5, kF: -0.5 }, A: { t: 0.25, aF: 1.8, eF: 0.2, aB: 1.7, eB: 0.3, lF: 0.5, kF: -0.5, lB: -0.5, kB: -0.2 },
    F: { t: 0.3, aF: 1.6, eF: 0.7, aB: 1.5, eB: 0.8, lF: 0.5, kF: -0.5, lB: -0.5, kB: -0.2 },
    again: { grab: null, hit: 'kB', folds: true, wind: 0.2, act: 0.12, lunge: 0,
      W: { t: 0.2, aF: 1.5, eF: 0.6, aB: 1.4, eB: 0.7, lF: 0.35, kF: -0.35, lB: -0.75, kB: -0.9 }, A: { t: -0.2, aF: 1.6, eF: 0.8, aB: 1.5, eB: 0.9, lF: -0.05, kF: -0.05, lB: 2.0, kB: -2.4 },
      F: { t: -0.1, aF: 1.5, eF: 0.8, aB: 1.4, eB: 0.9, lF: 0, kF: -0.1, lB: 1.3, kB: -1.9 },
      again: { wind: 0.26,
        again: { hit: 'hF', limb: ['hF', 'hB'], folds: false, wind: 0.16, act: 0.1, rec: 0.3, push: 100, kd: 0.2,
          W: { t: 0.1, aF: -0.2, eF: 1.8, aB: -0.4, eB: 2.0, lF: 0.4, kF: -0.6, lB: -0.4, kB: -0.6 }, A: { t: 0.45, aF: 1.2, eF: 0.05, aB: 1.1, eB: 0.1, lF: 0.75, kF: -0.7, lB: -0.7, kB: -0.1 },
          F: { t: 0.55, aF: 1.4, eF: 0, aB: 1.3, eB: 0.05, lF: 0.8, kF: -0.75, lB: -0.8, kB: -0.05 } } } } },
  { id: 'flyingknee', style: 'muaythai', hit: 'kF', hop: 340, near: 68, far: 92, wind: 0.3, act: 0.14, rec: 0.36, dmg: 12, push: 60, lunge: 56, kd: 0.35, up: 1, w: 1,
    U: { t: 0.35, lF: -0.5, kF: -0.4, lB: 0.8, kB: -0.6, aF: 0.9, eF: 1.4, aB: -0.4, eB: 1.2 },
    V: { t: 0.35, lF: 0.8, kF: -1.3, lB: -0.2, kB: -1.1, aF: 1.1, eF: 1.2, aB: -0.3, eB: 1.0 },
    W: { t: 0.1, lF: 1.6, kF: -2.3, lB: -0.4, kB: -0.5, aF: 1.6, eF: 0.8, aB: 1.5, eB: 0.8 }, A: { t: -0.25, lF: 1.95, kF: -2.4, lB: -0.35, kB: -0.5, aF: 0.6, eF: 1.5, aB: -0.6, eB: 0.8 },
    F: { t: -0.35, lF: 2.05, kF: -2.4, lB: -0.3, kB: -0.8, aF: 0.4, eF: 1.5, aB: -0.8, eB: 0.7 } },
  { id: 'spinelbow', style: 'muaythai', hit: 'eB', spin: true, wind: 0.2, act: 0.12, rec: 0.26, dmg: 12, push: 45, lunge: 16, kd: 0.3, w: 1,
    W: { t: 0, aB: -2.0, eB: 2.5, aF: 0.8, eF: 1.9, lF: 0.4, kF: -0.5, lB: -0.3, kB: -0.4 }, A: { t: -0.35, aB: -2.35, eB: 2.6, aF: 0.6, eF: 2.1, lF: 0.45, kF: -0.4, lB: -0.35, kB: -0.3 },
    F: { t: -0.4, aB: -2.6, eB: 2.6, aF: 0.4, eF: 2.1, lF: 0.45, kF: -0.4, lB: -0.4, kB: -0.3 } },

  { id: 'sidekick', style: 'taekwondo', hit: 'fF', wind: 0.16, act: 0.12, rec: 0.26, dmg: 10, push: 80, lunge: 14, kd: 0.25, w: 1.2,
    W: { t: -0.4, lF: 1.95, kF: -2.3, aF: 1.0, eF: 2.0 }, A: { t: -1.0, lF: 1.65, kF: 0.05, aF: 0.6, eF: 1.0, aB: -0.4, eB: 0.5 },
    F: { t: -1.2, lF: 1.85, kF: 0, aF: 0.5, eF: 1.1, aB: -0.5, eB: 0.6 } },
  { id: 'backkick', style: 'taekwondo', hit: 'fB', spin: true, wind: 0.2, act: 0.12, rec: 0.28, dmg: 13, push: 90, lunge: 10, kd: 0.35, w: 1,
    W: { t: 0.3, lB: -0.5, kB: -1.4, aF: 0.8, eF: 1.6 }, A: { t: 0.85, lB: -1.65, kB: 0.05, aF: -0.6, eF: 0.6, aB: 0.3, eB: 1.2, lF: 0.15, kF: -0.2 },
    F: { t: 1.05, lB: -1.88, kB: 0, aF: -0.75, eF: 0.7, aB: 0.2, eB: 1.3, lF: 0.15, kF: -0.25 } },
  { id: 'axekick', style: 'taekwondo', hit: 'fF', wind: 0.2, act: 0.1, rec: 0.24, dmg: 11, push: 30, lunge: 8, kd: 0.2, down: 1, w: 0.9,
    W: { t: -0.35, lF: 2.7, kF: 0.05, aF: 0.7, eF: 1.5 }, A: { t: 0.1, lF: 1.0, kF: 0, aF: 0.9, eF: 1.6 },
    F: { t: 0.25, lF: 0.75, kF: -0.15, aF: 0.8, eF: 1.7, lB: -0.45, kB: -0.45 } },
  // Three that leave the floor (#1102; hop, the speed of the jump) and land on their feet, in the crouch V. The double kick
  // (narae) strikes a second time with the other leg: again takes over once the first has struck. The
  // tornado kick (dolgae) turns all the way round as it jumps (whirl). The flying side kick runs a stride (U) into
  // its leap, and lands in miss instead of V, a stumble, when it hit nobody
  { id: 'narae', style: 'taekwondo', hit: 'fF', hop: 270, near: 40, far: 62, wind: 0.13, act: 0.1, rec: 0.26, dmg: 5, push: 8, lunge: 8, w: 1.2,
    W: { t: -0.15, lF: 1.6, kF: -2.2, lB: -0.1, kB: -0.6, aF: 0.9, eF: 1.7 }, A: { t: -0.5, lF: 1.55, kF: 0, lB: -0.1, kB: -0.6, aF: 0.5, eF: 1.3, aB: 0.6, eB: 1.9 },
    F: { t: -0.6, lB: 1.7, kB: -0.1, lF: -0.05, kF: -0.3, aF: 1.1, eF: 1.7, aB: -0.6, eB: 0.8 },
    again: { hit: 'fB', wind: 0.12, lunge: 0,
      W: { t: -0.2, lF: 0.5, kF: -1.1, lB: 1.7, kB: -2.2, aF: 0.9, eF: 1.6, aB: 0.1, eB: 1.5 }, A: { t: -0.55, lB: 1.6, kB: 0, lF: -0.1, kF: -0.4, aF: 1.1, eF: 1.6, aB: -0.5, eB: 0.7 } } },
  { id: 'dolgae', style: 'taekwondo', hit: 'fF', whirl: true, hop: 330, near: 48, far: 68, wind: 0.36, act: 0.12, rec: 0.34, dmg: 12, push: 60, lunge: 18, kd: 0.3, w: 0.8,
    U: { t: 0.1, lB: 1.3, kB: -1.8, lF: -0.05, kF: -0.35, aF: 1.5, eF: 0.3, aB: -1.3, eB: 0.3 },
    V: { t: 0.35, lF: 0.8, kF: -1.3, lB: -0.2, kB: -1.1, aF: 1.1, eF: 1.2, aB: -0.3, eB: 1.0 },
    W: { t: -0.4, lF: 2.75, kF: -1.55, lB: 0.4, kB: -1.2, aF: 0.9, eF: 0.8, aB: -0.8, eB: 0.6 }, A: { t: -0.75, lF: 2.0, kF: 0, lB: 0.1, kB: -1.2, aF: 0.3, eF: 0.5, aB: -1.2, eB: 0.3 },
    F: { t: -0.75, lF: 1.6, kF: -0.4, lB: 0, kB: -0.9, aF: 0.4, eF: 0.8, aB: -1.2, eB: 0.4 } },
  { id: 'flyingside', style: 'taekwondo', hit: 'fB', limb: ['fB', 'kB'], hop: 380, near: 110, far: 140, wind: 0.34, act: 0.14, rec: 0.4, dmg: 13, push: 110, lunge: 70, kd: 0.35, w: 0.9,
    U: { t: 0.4, lF: -0.5, kF: -0.1, lB: 1.2, kB: -1.8, aF: -0.5, eF: 1.2, aB: 1.2, eB: 1.3 },
    V: { t: 0.4, lF: 0.8, kF: -1.3, lB: -0.2, kB: -1.2, aF: 1.1, eF: 0.8, aB: -0.6, eB: 0.6 },
    miss: { t: 0.85, lF: 1.1, kF: -0.9, lB: -0.7, kB: -0.6, aF: 2.3, eF: 0.3, aB: -1.6, eB: 0.2 },
    W: { t: -0.4, lB: 1.8, kB: -2.2, lF: 1.0, kF: -2.3, aF: 0.9, eF: 1.4, aB: 0.6, eB: 1.8 }, A: { t: -0.95, lB: 1.6, kB: 0, lF: 0.75, kF: -2.4, aF: 0.5, eF: 0.9, aB: 1.2, eB: 0.4 },
    F: { t: -1.12, lB: 1.65, kB: 0, lF: 0.8, kF: -2.45, aF: 0.4, eF: 0.9, aB: 1.2, eB: 0.5 } },

  { id: 'seoinage', style: 'judo', grab: 'over', spin: true, reach: 26, wind: 0.16, act: 0.25, rec: 0.35, dmg: 14, lunge: 10, w: 0.7,
    W: { t: 0.25, aF: 1.5, eF: 0.4, aB: 1.55, eB: 0.3, lF: 0.4, kF: -0.5 }, A: { t: 1.1, lF: 0.5, kF: -1.1, lB: -0.15, kB: -1.1, aF: 2.5, eF: 0.9, aB: 2.7, eB: 0.8 },
    F: { t: 1.25, lF: 0.55, kF: -1.0, lB: -0.1, kB: -1.0, aF: 2.1, eF: 1.0, aB: 2.3, eB: 0.9 } },
  { id: 'osotogari', style: 'judo', grab: 'reap', reach: 24, wind: 0.14, act: 0.14, rec: 0.25, dmg: 10, lunge: 12, w: 0.7,
    W: { t: 0.2, aF: 1.5, eF: 0.4, aB: 1.4, eB: 0.5, lB: 1.3, kB: -0.3 }, A: { t: 0.75, lB: -1.3, kB: 0.1, lF: 0.3, kF: -0.4, aF: 1.7, eF: 0.3, aB: 1.6, eB: 0.3 },
    F: { t: 0.9, lB: -1.5, kB: 0.05, lF: 0.35, kF: -0.5, aF: 1.5, eF: 0.35, aB: 1.4, eB: 0.35 } },
  // Three more (#1092). The foot sweep (deashibarai) takes the leading leg from under its target, which falls
  // where it stands (trip), or reels into a throw. For the hip throw (haraigoshi) the thrower turns its back in
  // and stays turned (turns), so the body wheeled over its hip lands in front of it. For the sacrifice
  // throw (tomoenage) it drops onto its own back, and lies there a moment (lies, in seconds), hit or miss
  { id: 'deashibarai', style: 'judo', hit: 'fF', trip: true, wind: 0.12, act: 0.12, rec: 0.2, dmg: 4, push: 15, lunge: 8, kd: 0.25, w: 1.1,
    W: { t: 0.05, aF: 1.4, eF: 0.5, aB: 1.2, eB: 0.8, lF: -0.35, kF: -0.7, lB: -0.05, kB: -0.25 }, A: { t: -0.15, aF: 1.35, eF: 0.35, aB: 1.15, eB: 0.6, lF: 0.8, kF: 0, lB: 0.3, kB: -0.75 },
    F: { t: -0.2, aF: 1.1, eF: 0.6, aB: 0.9, eB: 0.8, lF: 1.1, kF: 0, lB: 0.3, kB: -0.75 } },
  { id: 'haraigoshi', style: 'judo', grab: 'wheel', turns: true, spin: true, reach: 26, wind: 0.16, act: 0.3, rec: 0.4, dmg: 12, lunge: 10, w: 0.8,
    W: { t: 0.3, aF: 1.5, eF: 0.4, aB: -0.9, eB: -0.3, lF: 0.35, kF: -0.6, lB: -0.2, kB: -0.5 }, A: { t: 1.15, aF: 1.3, eF: 0.4, aB: 0.9, eB: 0.5, lF: 0.1, kF: -0.25, lB: -1.75, kB: 0 },
    F: { t: 1.45, aF: 0.9, eF: 0.3, aB: 0.6, eB: 0.3, lF: 0.1, kF: -0.3, lB: -2.1, kB: 0 } },
  { id: 'tomoenage', style: 'judo', grab: 'sacrifice', lies: 0.5, reach: 28, wind: 0.2, act: 0.3, rec: 0.5, dmg: 13, lunge: 12, w: 0.7,
    W: { t: -0.35, aF: 1.5, eF: 0.2, aB: 1.4, eB: 0.3, lF: 1.7, kF: -1.6, lB: 0.75, kB: -1.7 }, A: { t: -1.35, aF: 2.4, eF: 0.2, aB: 2.2, eB: 0.4, lF: 2.8, kF: 0, lB: 1.9, kB: -1.7 },
    F: { t: -1.45, aF: 3.0, eF: 0.1, aB: 2.8, eB: 0.3, lF: 3.6, kF: 0, lB: 2.0, kB: -1.8 } },

  { id: 'doubleleg', style: 'wrestling', grab: 'takedown', reach: 26, wind: 0.12, act: 0.2, rec: 0.45, dmg: 9, lunge: 34, w: 0.6,
    W: { t: 0.55, lF: 0.9, kF: -1.7, lB: -0.5, kB: -1.3, aF: 1.2, eF: 0.6, aB: 1.0, eB: 0.6 }, A: { t: 1.25, lF: 1.15, kF: -1.9, lB: -1.2, kB: -0.2, aF: 1.5, eF: 0.25, aB: 1.4, eB: 0.35 },
    F: { t: 1.35, lF: 1.2, kF: -1.95, lB: -1.4, kB: -0.15, aF: 1.65, eF: 0.3, aB: 1.55, eB: 0.4 } },
  { id: 'suplex', style: 'wrestling', grab: 'over', reach: 22, wind: 0.16, act: 0.25, rec: 0.4, dmg: 15, lunge: 8, w: 0.6,
    W: { t: 0.3, aF: 1.4, eF: 0.5, aB: 1.4, eB: 0.5, lF: 0.5, kF: -0.8, lB: -0.4, kB: -0.6 }, A: { t: -1.25, aF: 2.6, eF: 0.6, aB: 2.7, eB: 0.5, lF: 0.5, kF: -0.8, lB: -0.4, kB: -0.6 },
    F: { t: -1.4, aF: 2.85, eF: 0.5, aB: 2.95, eB: 0.4, lF: 0.5, kF: -0.8, lB: -0.4, kB: -0.6 } },
  // Three more (#1092). The lariat runs in (U is a stride on the way to W) and turns its target over
  // backward by the neck (flip). The dropkick jumps (hop, its speed) and drives both feet out with the body level, and lands
  // on its back (lies), hit or miss. The bodyslam's target is lifted and slammed by the move under lift,
  // which takes over once the thrower has hold of it
  { id: 'lariat', style: 'wrestling', hit: 'hF', limb: ['hF', 'eF', 'sh'], flip: true, near: 76, far: 104, wind: 0.26, act: 0.14, rec: 0.3, dmg: 10, push: 10, lunge: 46, kd: 0.5, w: 0.9,
    U: { t: 0.35, aF: -0.7, eF: 0.4, aB: 0.9, eB: 1.5, lF: -0.7, kF: -0.7, lB: 0.8, kB: -0.6 },
    W: { t: 0.3, aF: 1.35, eF: 0.1, aB: 0.3, eB: 1.6, lF: 0.8, kF: -0.6, lB: -0.7, kB: -0.6 }, A: { t: 0.15, aF: 1.82, eF: 0, aB: -0.7, eB: 0.8, lF: 0.2, kF: -0.5, lB: -0.3, kB: -0.8 },
    F: { t: 0.4, aF: 2.05, eF: 0.1, aB: -0.9, eB: 0.8, lF: 0.8, kF: -0.6, lB: -1.0, kB: -0.05 } },
  { id: 'dropkick', style: 'wrestling', hit: 'fF', limb: ['fF', 'kF'], hop: 325, lies: 0.35, near: 66, far: 94, wind: 0.24, act: 0.16, rec: 0.3, dmg: 11, push: 90, lunge: 42, kd: 0.45, w: 0.8,
    U: { t: 0.1, aF: 1.0, eF: 0.8, aB: -0.5, eB: 0.6, lF: 1.3, kF: -1.8, lB: 1.1, kB: -1.8 }, W: { t: -1.0, aF: 0.8, eF: 0.4, aB: -0.3, eB: 0.4, lF: 1.9, kF: -0.9, lB: 1.75, kB: -0.9 }, A: { t: -1.3, aF: 0.5, eF: 0.2, aB: -0.2, eB: 0.2, lF: 1.95, kF: 0, lB: 1.8, kB: 0 },
    F: { t: -1.4, aF: 0.1, eF: 0.4, aB: -0.5, eB: 0.4, lF: 1.9, kF: 0, lB: 1.75, kB: 0 } },
  { id: 'bodyslam', style: 'wrestling', grab: 'slam', reach: 24, wind: 0.16, act: 0.2, rec: 0.35, dmg: 14, lunge: 10, w: 0.6,
    W: { t: 0.55, aF: 1.2, eF: 0.4, aB: 0.8, eB: 0.5, lF: 0.6, kF: -1.1, lB: -0.4, kB: -0.8 }, A: { t: 0.75, aF: 1.3, eF: 0.5, aB: 0.9, eB: 0.6, lF: 0.7, kF: -1.3, lB: -0.4, kB: -1.0 },
    F: { t: 0.5, aF: 1.2, eF: 0.8, aB: 0.8, eB: 0.9, lF: 0.6, kF: -1.0, lB: -0.4, kB: -0.8 },
    lift: { wind: 0.65, act: 0.3, rec: 0.35, lunge: 0,
      U: { t: -0.05, aF: 2.9, eF: 0.3, aB: 3.1, eB: 0.2, lF: 0.35, kF: -0.1, lB: -0.35, kB: -0.05 }, W: { t: -0.15, aF: 3.0, eF: 0.3, aB: 3.2, eB: 0.2, lF: 0.35, kF: -0.1, lB: -0.35, kB: -0.05 },
      A: { t: 1.0, aF: 1.1, eF: 0.1, aB: 0.9, eB: 0.2, lF: 0.8, kF: -1.3, lB: -0.6, kB: -0.6 }, F: { t: 1.1, aF: 0.9, eF: 0.1, aB: 0.7, eB: 0.2, lF: 0.85, kF: -1.4, lB: -0.6, kB: -0.7 } } },
  // Sumo (#622): heavy and low. Open-hand thrusts and slaps (tsuppari, harite) chain into slap
  // barrages; the two-handed shove (oshidashi) and the charge (tachiai) drive a body knocked off
  // its feet out flat toward the wall or off its ledge (ring, a ring-out); the stomp (shiko)
  // shakes the floor; the belt throw (uwatenage) swings the body out the way the thrower faces
  { id: 'tsuppari', style: 'sumo', hit: 'hF', wind: 0.07, act: 0.08, rec: 0.12, dmg: 4, push: 45, lunge: 10, w: 4,
    W: { t: 0.3, aF: 1.0, eF: 1.9, aB: 0.9, eB: 1.8, lF: 0.6, kF: -0.9, lB: -0.6, kB: -0.7 }, A: { t: 0.45, aF: 1.5, eF: 0.05, aB: 0.9, eB: 2.0, lF: 0.65, kF: -0.8, lB: -0.7, kB: -0.5 },
    F: { t: 0.6, aF: 1.75, eF: 0, aB: 0.75, eB: 2.2, lF: 0.75, kF: -0.7, lB: -0.85, kB: -0.35 } },
  { id: 'harite', style: 'sumo', hit: 'hB', wind: 0.09, act: 0.09, rec: 0.16, dmg: 6, push: 40, lunge: 10, kd: 0.05, w: 3,
    W: { t: 0.15, aB: 0.6, eB: 1.6, aF: 1.1, eF: 1.8, lF: 0.6, kF: -0.9, lB: -0.6, kB: -0.7 }, A: { t: 0.5, aB: 1.6, eB: 0.1, aF: 0.9, eF: 2.0, lF: 0.65, kF: -0.8, lB: -0.7, kB: -0.5 },
    F: { t: 0.75, aB: 1.95, eB: 0, aF: 0.7, eF: 2.2, lF: 0.75, kF: -0.7, lB: -0.9, kB: -0.3 } },
  { id: 'oshidashi', style: 'sumo', hit: 'hF', wind: 0.14, act: 0.12, rec: 0.26, dmg: 7, push: 110, lunge: 18, kd: 0.35, ring: true, w: 3,
    W: { t: 0.2, aF: 1.0, eF: 2.2, aB: 1.0, eB: 2.2, lF: 0.6, kF: -1.0, lB: -0.6, kB: -0.8 }, A: { t: 0.55, aF: 1.45, eF: 0.1, aB: 1.4, eB: 0.15, lF: 0.6, kF: -0.6, lB: -0.9, kB: -0.2 },
    F: { t: 0.75, aF: 1.65, eF: 0, aB: 1.6, eB: 0.05, lF: 0.6, kF: -0.45, lB: -1.1, kB: -0.05 } },
  { id: 'tachiai', style: 'sumo', hit: 'eF', wind: 0.2, act: 0.16, rec: 0.3, dmg: 11, push: 120, lunge: 42, kd: 0.3, ring: true, w: 2,
    W: { t: 0.8, aF: 0.2, eF: 1.6, aB: 0.4, eB: 1.6, lF: 1.0, kF: -1.9, lB: -0.4, kB: -1.4 }, A: { t: 0.7, aF: 1.6, eF: 2.0, aB: 1.2, eB: 1.9, lF: 0.5, kF: -0.4, lB: -1.0, kB: -0.1 },
    F: { t: 0.6, aF: 1.9, eF: 2.0, aB: 1.4, eB: 1.9, lF: 0.45, kF: -0.3, lB: -1.2, kB: -0.1 } },
  { id: 'shiko', style: 'sumo', hit: 'fF', wind: 0.24, act: 0.1, rec: 0.3, dmg: 9, push: 30, lunge: 6, kd: 0.3, down: 1, stomp: true, w: 1.5,
    W: { t: -0.25, lF: 2.0, kF: -0.4, lB: -0.2, kB: -0.3, aF: 1.3, eF: 0.3, aB: 0.4, eB: 1.0 }, A: { t: 0.35, lF: 0.85, kF: -0.4, lB: -0.6, kB: -0.8, aF: 0.9, eF: 0.8, aB: 0.5, eB: 1.2 },
    F: { t: 0.55, lF: 0.8, kF: -0.7, lB: -0.7, kB: -1.0, aF: 0.7, eF: 1.1, aB: 0.35, eB: 1.3 } },
  { id: 'uwatenage', style: 'sumo', grab: 'belt', reach: 24, wind: 0.16, act: 0.25, rec: 0.35, dmg: 13, lunge: 10, w: 2,
    W: { t: 0.35, aF: 1.4, eF: 0.6, aB: 1.3, eB: 0.7, lF: 0.6, kF: -1.0, lB: -0.6, kB: -0.8 }, A: { t: 0.2, aF: 0.4, eF: 1.0, aB: 2.0, eB: 0.8, lF: 0.9, kF: -1.3, lB: -0.9, kB: -0.6 },
    F: { t: 0.1, aF: 0.2, eF: 1.1, aB: 2.2, eB: 0.7, lF: 1.0, kF: -1.4, lB: -1.0, kB: -0.6 } },
  // Capoeira (#877): kicks that turn the body over. The headbutt (cabecada) and the sweep of the
  // legs from a crouch (rasteira) come in low; the armada spins upright; the others put a hand on the
  // floor: the heel swung round behind a body bent double (meia lua de compasso), the kick out of a
  // cartwheel (au batido) and both feet out of a handstand (bananeira). A body going over turns
  // forward, so its torso's angle grows toward half a turn as its legs' angles fall. It goes over and
  // comes back through V, its hands planted before its feet leave the floor
  { id: 'cabecada', style: 'capoeira', hit: 'head', wind: 0.14, act: 0.1, rec: 0.24, dmg: 7, push: 60, lunge: 22, kd: 0.12, w: 2.5,
    W: { t: 0.35, aF: -0.3, eF: 1.0, aB: -0.6, eB: 0.8, lF: 0.8, kF: -1.3, lB: -0.4, kB: -0.9 }, A: { t: 1.15, aF: -0.7, eF: 0.4, aB: -1.0, eB: 0.4, lF: 0.8, kF: -0.7, lB: -0.95, kB: -0.1 },
    F: { t: 1.3, aF: -0.9, eF: 0.3, aB: -1.2, eB: 0.3, lF: 0.85, kF: -0.65, lB: -1.05, kB: -0.05 } },
  { id: 'rasteira', style: 'capoeira', hit: 'fF', wind: 0.16, act: 0.12, rec: 0.28, dmg: 7, push: 25, lunge: 10, kd: 0.45, w: 3,
    W: { t: 0.8, aF: 0.9, eF: 0.9, aB: 0.1, eB: 0.2, lF: 0.2, kF: -1.5, lB: 0.8, kB: -2.2 }, A: { t: 1.1, aF: 1.0, eF: 0.8, aB: 0, eB: 0, lF: 1.2, kF: 0, lB: 0.9, kB: -2.3 },
    F: { t: 1.0, aF: 0.8, eF: 1.0, aB: 0.1, eB: 0, lF: 1.35, kF: 0, lB: 0.9, kB: -2.35 } },
  { id: 'armada', style: 'capoeira', hit: 'fB', spin: true, wind: 0.18, act: 0.12, rec: 0.28, dmg: 11, push: 60, lunge: 10, kd: 0.25, w: 2,
    W: { t: 0.2, aF: 1.4, eF: 0.4, aB: -1.3, eB: 0.3, lB: -0.5, kB: -1.0 }, A: { t: 0.75, aF: 1.5, eF: 0.2, aB: -1.5, eB: 0.2, lB: -2.05, kB: 0.05, lF: 0.1, kF: -0.15 },
    F: { t: 0.85, aF: 1.3, eF: 0.4, aB: -1.7, eB: 0.3, lB: -2.3, kB: -0.1, lF: 0.1, kF: -0.2 } },
  { id: 'meialua', style: 'capoeira', hit: 'fB', spin: true, wind: 0.2, act: 0.12, rec: 0.32, dmg: 13, push: 80, lunge: 8, kd: 0.4, w: 2,
    W: { t: 1.2, aF: 0.3, eF: 0.2, aB: 0.6, eB: 0.6, lB: -0.5, kB: -0.9, lF: 0.35, kF: -0.5 }, A: { t: 1.95, aF: 0, eF: 0, aB: 0.5, eB: 0.3, lB: -1.85, kB: 0, lF: 0.1, kF: -0.2 },
    F: { t: 2.0, aF: 0.05, eF: 0, aB: 0.6, eB: 0.4, lB: -2.15, kB: 0, lF: 0.1, kF: -0.2 } },
  { id: 'aubatido', style: 'capoeira', hit: 'fF', near: 34, wind: 0.2, act: 0.12, rec: 0.36, dmg: 12, push: 60, lunge: 12, kd: 0.3, w: 1.8,
    V: { t: 1.9, aF: 0.15, eF: 0, aB: -0.1, eB: 0, lF: 0.35, kF: -0.35, lB: -0.4, kB: -0.25 },
    W: { t: 2.3, aF: 0.1, eF: 0, aB: 0.3, eB: 0.1, lF: -2.9, kF: 0.9, lB: -2.0, kB: -0.4 }, A: { t: 2.5, aF: 0, eF: 0, aB: -1.3, eB: 0.4, lF: -4.75, kF: 0, lB: -2.2, kB: -0.5 },
    F: { t: 2.55, aF: 0, eF: 0, aB: -1.5, eB: 0.5, lF: -4.95, kF: 0, lB: -2.1, kB: -0.7 } },
  { id: 'bananeira', style: 'capoeira', hit: 'fF', near: 38, wind: 0.24, act: 0.12, rec: 0.4, dmg: 14, push: 100, lunge: 14, kd: 0.5, w: 1.2,
    V: { t: 1.9, aF: 0.15, eF: 0, aB: -0.1, eB: 0, lF: 0.35, kF: -0.35, lB: -0.4, kB: -0.25 },
    W: { t: 2.85, aF: 0.15, eF: 0, aB: -0.1, eB: 0, lF: -2.7, kF: -1.2, lB: -2.6, kB: -1.2 }, A: { t: 2.75, aF: 0.05, eF: 0, aB: -0.15, eB: 0, lF: -4.95, kF: 0, lB: -4.8, kB: 0 },
    F: { t: 2.75, aF: 0.05, eF: 0, aB: -0.15, eB: 0, lF: -5.1, kF: 0, lB: -5.0, kB: 0 } },
];
// Comic specials (each has its own update function)
const SUPER = [
  { id: 'beam', type: 'beam', range: [90, 9999], w: 3, air: true, dmg: 22, antiAir: true },
  { id: 'blast', type: 'blast', range: [100, 9999], w: 2.5, air: true, dmg: 4, antiAir: true, speed: 540 },
  { id: 'barrage', type: 'barrage', range: [14, 40], w: 3, dmg: 1.4, finDmg: 9 },   // dmg per punch, finDmg for the finisher
  { id: 'rising', type: 'rising', range: [8, 42], w: 3, dmg: 10, antiAir: true },
  { id: 'dive', type: 'dive', range: [60, 480], w: 3, air: true, dmg: 12, antiAir: true },
  { id: 'slam', type: 'slam', range: [30, 240], w: 2, air: true, dmg: 12 },
  { id: 'teleport', type: 'teleport', range: [110, 9999], w: 2 },
  { id: 'wallrun', type: 'wallrun', range: [0, 9999], w: 2.5, dmg: 12, needWall: true },
];
// Elemental spells. The shield is never picked as an attack: a fighter raises it when warned of a hit.
const MAGIC = [
  { id: 'fireball', type: 'fireball', range: [90, 9999], w: 1.8, air: true, dmg: 10, speed: 430 },
  { id: 'lightning', type: 'lightning', range: [120, 9999], w: 1.4, dmg: 14 },
  { id: 'ice', type: 'ice', range: [80, 9999], w: 1.8, air: true, dmg: 5, speed: 720 },
  { id: 'whirlwind', type: 'whirlwind', range: [70, 400], w: 1, dmg: 9, speed: 380 },
  { id: 'spikes', type: 'spikes', range: [60, 340], w: 1, dmg: 11 },
  { id: 'shield', type: 'shield', range: [0, 9999], w: 0, reactive: true },
];
// Ninja techniques. Smoke escape and substitution are reactions to a warned attack, never picked as attacks.
const NINJA = [
  { id: 'shuriken', type: 'shuriken', range: [80, 9999], w: 1.5, air: true, dmg: 3, speed: 620 },
  { id: 'clones', type: 'clones', range: [40, 220], w: 1.2, dmg: 5 },
  { id: 'chain', type: 'chain', range: [80, 290], w: 1, dmg: 3, speed: 760, kick: 9 },   // dmg as it catches; kick, the kick that ends it
  { id: 'flash', type: 'flash', range: [50, 260], w: 0.8, dmg: 10, speed: 1100 },
  { id: 'smoke', type: 'smoke', range: [0, 9999], w: 0, reactive: true },
  { id: 'substitute', type: 'substitute', range: [0, 9999], w: 0, reactive: true },
];
const SPECIALS = [...SUPER, ...MAGIC, ...NINJA];
const SHIELD_UP = 1.1;       // Seconds a shield stays up, longer against a far projectile
const SMOKE_OUT = 0.3;       // Seconds hidden in a smoke escape, longer against a far projectile
const BEAM_FIRE = 0.65;      // Seconds an energy beam fires and can hit
const BEAM_WARN = 0.3;       // Seconds before it fires that an energy beam warns those along it (#416)
const BLAST_SHOTS = 6, BLAST_GAP = 0.13;   // Shots of an energy blast, and seconds between them
const CLONES_RUSH = 0.35;    // Seconds the shadow clones rush in, from their warning to their strike
const FOLLOW = 1 / 3;   // Share of a move's recovery spent carrying the impact on to its pose F
const MOVE_BY = {};
// Completes the poses of move m and of its parts. The part that takes over from it (lift, again) is the move itself but
// for what it changes, and has none after it but its own
function readyMove(m) {
  for (const k of ['U', 'V', 'W', 'A', 'F', 'miss']) if (Object.hasOwn(m, k)) m[k] = P(m[k]);
  for (const k of ['lift', 'again']) if (m[k]) readyMove(m[k] = Object.assign(Object.create(m), { [k]: null }, m[k]));
}
for (const m of MOVES) {
  MOVE_BY[m.id] = m;
  readyMove(m);
  if (m.grab) {
    m.range = [2, m.reach + m.lunge * 0.6];
  } else {
    // Compute this move's reach automatically: the strike point sweeps from W to A, plus the distance covered while attacking.
    const s = m.spin ? -1 : 1;
    const ra = fk(m.A)[m.hit].x * s, rw = fk(m.W)[m.hit].x * s;
    const go = m.lunge * 0.7;
    // A kick that comes down from over the target passes above one closer than near. A move that runs or jumps
    // in covers more of its lunge by the time it lands: it has both ends given, near and far (#1092)
    m.range = [m.near || Math.max(4, Math.min(ra, rw) + go - 4), m.far || Math.max(ra, rw) + go + 8];
  }
}
for (const m of SUPER) { m.style = 'super'; MOVE_BY[m.id] = m; }
for (const m of MAGIC) { m.style = 'magic'; MOVE_BY[m.id] = m; }
for (const m of NINJA) { m.style = 'ninjutsu'; MOVE_BY[m.id] = m; }
const ELEMENT = { fire: '#ff8a3d', ice: '#9fe8ff', bolt: '#fff3a0', star: '#d8dde6', wind: '#bff0e0', stone: '#a89a8c', chain: '#c3c9d4' };
const SMOKE = 'rgba(190,190,200,0.55)', WOOD = '#a0703f';

export {
  MOVES, SUPER, MAGIC, NINJA, SPECIALS, SHIELD_UP, SMOKE_OUT, BEAM_FIRE, BEAM_WARN, BLAST_SHOTS,
  BLAST_GAP, CLONES_RUSH, FOLLOW, MOVE_BY, ELEMENT, SMOKE, WOOD
};
