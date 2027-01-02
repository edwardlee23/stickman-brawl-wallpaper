// Skeleton: the joints, the poses and forward kinematics (issue #620)
import { clamp, wrap } from './util.js';

// ---------- Skeleton ----------
const L = { torso: 34, neck: 5, head: 8, uarm: 17, farm: 17, thigh: 22, shin: 22 };
// The farthest a head or a shoulder reaches from the point a body is held by (issue #632)
const LEAN_REACH = L.torso + L.neck + L.head + L.thigh + L.shin;
// Angles are in local coordinates facing right: arms and legs are 0 pointing down, positive rotates forward; the torso is 0 pointing up, positive leans forward.
// Elbows and knees bend relative to the previous segment. B = back hand/foot, F = front hand/foot.
const KEYS = ['t', 'aB', 'eB', 'aF', 'eF', 'lB', 'kB', 'lF', 'kF'];
const JOINTS = ['hip', 'sh', 'head', 'eB', 'hB', 'eF', 'hF', 'kB', 'fB', 'kF', 'fF'];
const GUARD = { t: 0.12, aB: 0.45, eB: 2.25, aF: 0.95, eF: 1.6, lB: -0.38, kB: -0.22, lF: 0.35, kF: -0.3 };
const P = o => Object.assign({}, GUARD, o);
const clonePose = p => Object.assign({}, p);
function lerpPose(a, b, u, out) {
  for (const k of KEYS) out[k] = a[k] + (b[k] - a[k]) * u;
  return out;
}

const FLINCH = P({ t: -0.35, aF: 1.3, eF: 1.9, aB: 0.9, eB: 2.3, lF: 0.5, kF: -0.2, lB: -0.2, kB: -0.3 });
const DOUBLED = P({ t: 0.95, aF: 0.35, eF: 1.7, aB: 0.2, eB: 1.8, lF: 0.45, kF: -0.7, lB: -0.35, kB: -0.4 });   // Doubled over a blow to the body
const BLOCK = P({ t: 0.05, aF: 1.5, eF: 2.3, aB: 1.2, eB: 2.5 });
const DOWN = P({ t: 0, aF: 0.25, eF: 0.2, aB: -0.25, eB: 0.2, lF: 0.08, kF: -0.05, lB: -0.08, kB: -0.05 });
const SWEPT = P({ t: -0.1, aF: 2.0, eF: 0.5, aB: -1.1, eB: 0.4, lF: 1.4, kF: -0.2, lB: 0.35, kB: -0.3 });   // Falling with a foot swept away
const CROUCH = P({ t: 0.6, aF: 0.6, eF: 0.8, aB: 0.2, eB: 0.6, lF: 1.2, kF: -2.2, lB: -0.2, kB: -1.6 });
const VICTORY = P({ t: -0.05, aF: 2.9, eF: 0.2, aB: 3.0, eB: -0.2, lF: 0.25, kF: 0, lB: -0.25, kB: 0 });
// A round's winners strike one of these, chosen by the round and the fighter (victoryOf), each
// with its own motion at time t: both arms waving overhead, a fist pumped with the other hand
// on the hip, or arms folded with a slow nod of the shoulders
const FIST_PUMP = P({ t: -0.1, aF: 2.5, eF: 1.3, aB: -0.6, eB: 2.0, lF: 0.25, kF: 0, lB: -0.25, kB: 0 });
const ARMS_FOLDED = P({ t: -0.12, aF: 0.3, eF: 1.45, aB: 0.35, eB: 1.4, lF: 0.2, kF: 0, lB: -0.2, kB: 0 });
const VICTORIES = [
  (p, t) => { Object.assign(p, VICTORY); p.aF += Math.sin(t * 6) * 0.25; p.aB += Math.sin(t * 6 + 1) * 0.25; },
  (p, t) => { Object.assign(p, FIST_PUMP); const s = Math.max(0, Math.sin(t * 8)); p.aF += s * 0.35; p.eF -= s * 0.9; },
  (p, t) => { Object.assign(p, ARMS_FOLDED); p.t += Math.sin(t * 3) * 0.05; },
];
// Taunts, drawn over a fighter that stands waiting for its target to get up (Fighter.flair):
// beckoning with the front hand, a shrug, or a loose bounce on the knees
const BECKON = P({ t: -0.05, aF: 1.35, eF: 1.0, aB: 0.4, eB: 1.9 });
const SHRUG = P({ t: -0.1, aF: 0.55, eF: 1.9, aB: 0.5, eB: 1.9, lF: 0.2, kF: 0, lB: -0.2, kB: 0 });
const TAUNTS = [
  (p, t) => { Object.assign(p, BECKON); p.eF += Math.max(0, Math.sin(t * 9)) * 0.9; },
  (p, t) => { Object.assign(p, SHRUG); const s = Math.max(0, Math.sin(t * 4)); p.eF -= s * 0.4; p.eB -= s * 0.4; },
  (p, t) => { Object.assign(p, GUARD); const s = Math.abs(Math.sin(t * 7)); p.kF -= s * 0.35; p.kB -= s * 0.35; p.lF += s * 0.15; p.lB += s * 0.15; p.aF -= 0.3; p.aB -= 0.2; },
];
const FLAIR = {};   // Scratch pose for a taunt
const AIR = P({ t: 0.2, aF: 1.2, eF: 1.5, aB: 0.6, eB: 2.0, lF: 1.2, kF: -1.6, lB: 0.4, kB: -1.4 });
const TUMBLE = P({ t: 0.5, aF: 2.2, eF: 1.0, aB: -0.8, eB: 0.8, lF: 1.6, kF: -1.0, lB: 0.9, kB: -1.6 });
const SPLAT = P({ t: 0, aF: 2.3, eF: 0.1, aB: -2.3, eB: -0.1, lF: 0.5, kF: 0, lB: -0.5, kB: 0 });
// The pose in which a body turned by a (rot) is seen as one in pose p with no turn of its own
function turnedPose(p, a) {
  return { ...p, t: p.t - a, aF: p.aF + a, aB: p.aB + a, lF: p.lF + a, lB: p.lB + a };
}
// DOWN as a body on its back has it with no turn of its own (rot): what a move that drops its fighter ends in
const LAID = turnedPose(DOWN, Math.PI / 2);
const HANG = P({ t: 0.05, aF: 0.4, eF: 0.3, aB: -0.35, eB: 0.35, lF: 0.3, kF: -0.5, lB: -0.15, kB: -0.4 });   // Dangling from the pointer
const CHARGE = P({ t: 0.15, aF: -0.7, eF: 1.9, aB: -0.6, eB: 2.0, lF: 0.7, kF: -0.6, lB: -0.7, kB: -0.3 });
const FIRE = P({ t: 0.2, aF: 1.57, eF: 0, aB: 1.52, eB: 0.05, lF: 0.7, kF: -0.35, lB: -0.7, kB: -0.1 });
const RISE = P({ t: -0.1, aF: 2.5, eF: 0.2, aB: 0.6, eB: 1.8, lF: 1.4, kF: -1.9, lB: -0.2, kB: -0.1 });
const DIVE = P({ t: -0.35, lF: 1.0, kF: 0, lB: -0.4, kB: -1.6, aF: -0.5, eF: 0.5, aB: -0.9, eB: 0.5 });
const SLAM_UP = P({ t: 0.1, aF: 2.8, eF: 0.3, aB: 2.9, eB: 0.3, lF: 0.9, kF: -1.8, lB: -0.2, kB: -1.5 });
const SLAM_DN = P({ t: 0.7, aF: 1.0, eF: 0, aB: 1.1, eB: 0, lF: 0.9, kF: -1.8, lB: -0.2, kB: -1.5 });
const FLYKICK = P({ t: -0.9, lF: 1.65, kF: 0.05, lB: 0.3, kB: -1.8, aF: 0.6, eF: 1.0, aB: -0.4, eB: 0.5 });
const RUN = P({ t: 0.35, lF: 0.6, kF: -0.8, lB: -0.5, kB: -0.6, aF: 0.9, eF: 1.3, aB: -0.6, eB: 1.0 });
const CALL = P({ t: -0.1, aF: 2.95, eF: 0.1, aB: 0.9, eB: 1.6 });              // Front arm raised to call down lightning
const FLING = P({ t: -0.15, aF: -0.3, eF: 1.2, aB: 0.6, eB: 1.8, lF: 0.6, kF: -0.4 });  // Front hand drawn back to throw
const SEAL = P({ t: 0.05, aF: 1.0, eF: 2.4, aB: 1.1, eB: 2.3 });              // Hands together in a seal
const HAUL = P({ t: -0.4, aF: 1.5, eF: 0.5, aB: 1.2, eB: 1.3, lF: 0.85, kF: -0.35, lB: -0.35, kB: -0.7 });   // Leaning back on a chain it pulls in
const DRAGGED = P({ t: 0.6, aF: -0.5, eF: 0.5, aB: -0.9, eB: 0.4, lF: 0.1, kF: -0.5, lB: -0.6, kB: -0.7 });   // Pulled by the chest, arms and legs behind
const POUND = P({ t: 1.15, aF: 0.3, eF: 0, aB: -1.1, eB: 0.6, lF: 1.35, kF: -2.0, lB: 0, kB: -1.7 });   // A fist on the ground
const SPRING = P({ t: 0.95, aF: -0.9, eF: 0.3, aB: -1.2, eB: 0.3, lF: 1.3, kF: -1.8, lB: -0.5, kB: -1.0 });   // Low, about to dash through an enemy
const DASH = P({ t: 1.1, aF: -0.9, eF: 0.1, aB: -1.3, eB: 0.1, lF: 1.2, kF: -1.2, lB: -0.9, kB: -0.3 });
const CUT = P({ t: 0.7, aF: 1.75, eF: 0, aB: -1.3, eB: 0.2, lF: 1.15, kF: -1.3, lB: -0.95, kB: -0.1 });   // Past it, the hand that struck held out
const WARD = P({ t: 0.05, aF: 1.6, eF: 0.25, aB: 1.3, eB: 2.4, lF: 0.5, kF: -0.4 });  // Open palm held out for a shield

function limb(J, n1, n2, o, a, b, l1, l2) {
  const m = { x: o.x + Math.sin(a) * l1, y: o.y + Math.cos(a) * l1 };
  J[n1] = m;
  J[n2] = { x: m.x + Math.sin(a + b) * l2, y: m.y + Math.cos(a + b) * l2 };
}
// Bends the arm k ('F' or 'B') of pose p so that its hand is at x, y from the shoulder, or as near to it as it reaches
function armTo(p, k, x, y) {
  const bend = 2 * Math.acos(Math.min(1, Math.hypot(x, y) / (L.uarm + L.farm)));   // Both halves are as long
  p['e' + k] = bend; p['a' + k] = Math.atan2(x, y) - bend / 2;
}
// Bends the limb of pose p with the keys a and b, an arm or a leg, the way it is bent already (an arm or a leg held
// straight: as an elbow or a knee does), so that its end is at x, y from where it hangs, or as near as it reaches.
// It gets there the short way round, as the angles of an inverted body may be past half a turn (#1187)
function limbTo(p, a, b, x, y) {
  const arm = a[0] === 'a', way = Math.abs(p[b]) > 0.2 ? Math.sign(p[b]) : arm ? 1 : -1;
  const bend = way * 2 * Math.acos(Math.min(1, Math.hypot(x, y) / (arm ? L.uarm + L.farm : L.thigh + L.shin)));
  p[b] = bend; p[a] += wrap(Math.atan2(x, y) - bend / 2 - p[a]);
}
// Forward kinematics: returns joints in local coordinates, with the lowest of the feet, knees, hands and hip on
// the ground (y = 0). Only an inverted body or one bent to the floor has a hand lowest (Capoeira, #877), and
// only one that sits or lies has its hip lowest (#1092).
function fk(p) {
  const J = {};
  const tx = Math.sin(p.t), ty = -Math.cos(p.t);
  J.hip = { x: 0, y: 0 };
  J.sh = { x: tx * L.torso, y: ty * L.torso };
  J.head = { x: J.sh.x + tx * (L.neck + L.head), y: J.sh.y + ty * (L.neck + L.head) };
  limb(J, 'eB', 'hB', J.sh, p.aB, p.eB, L.uarm, L.farm);
  limb(J, 'eF', 'hF', J.sh, p.aF, p.eF, L.uarm, L.farm);
  limb(J, 'kB', 'fB', J.hip, p.lB, p.kB, L.thigh, L.shin);
  limb(J, 'kF', 'fF', J.hip, p.lF, p.kF, L.thigh, L.shin);
  const g = Math.max(J.fB.y, J.fF.y, J.kB.y, J.kF.y, J.hB.y, J.hF.y, J.hip.y);
  for (const k in J) J[k].y -= g;
  return J;
}

// The walk cycle (livelier motion, layer 2), added to pose p at stride phase `phase` and forward
// speed sp in px/s (negative walking backward). The thighs swing; the knee of the leg swinging
// forward bends, lifting its foot; the arms swing against the legs; and the torso leans in from
// 150 px/s, smoothly, to 0.4 at 450 px/s. Everything grows with speed up to 60 px/s.
// Walking backward the phase runs backward, which plays the same stride in reverse, so the knee
// lift is not flipped for it: flipping it bent the leg on the floor, which skated (#542)
const WALK = { thigh: 0.32, knee: 0.55, arm: 0.22 };
function walkPose(p, phase, sp) {
  const s = Math.min(1, Math.abs(sp) / 60), sw = Math.sin(phase), fw = Math.cos(phase);
  p.lF += sw * WALK.thigh * s; p.lB -= sw * WALK.thigh * s;
  p.kF -= Math.max(0, fw) * WALK.knee * s; p.kB -= Math.max(0, -fw) * WALK.knee * s;
  p.aF -= sw * WALK.arm * s; p.aB += sw * WALK.arm * s;
  const u = clamp((Math.abs(sp) - 150) / 300, 0, 1);
  p.t += 0.4 * u * u * (3 - 2 * u);
  return p;
}

export {
  L, LEAN_REACH, KEYS, JOINTS, GUARD, P, clonePose, lerpPose, FLINCH, DOUBLED, BLOCK, DOWN, SWEPT, CROUCH, VICTORY,
  VICTORIES, TAUNTS, FLAIR, AIR, TUMBLE, SPLAT, turnedPose, LAID, HANG, CHARGE, FIRE, RISE, DIVE, SLAM_UP, SLAM_DN, FLYKICK,
  RUN, CALL, FLING, SEAL, HAUL, DRAGGED, POUND, SPRING, DASH, CUT, WARD, armTo, limbTo, fk, WALK, walkPose
};
