// 3D animation rules for the GOALKEEPER. Loaded by stadium3d.js through ./index.js.
// Hooks: clipForAct(p, a, ctx) -> [clip, dur, fallback, fallbackDur, contact] | null | undefined (default)
//        locomotion(p, m, ctx)  -> true when this module played the animation for this frame
//
// V23: rewritten around ONE body. Before, the keeper was drawn on the engine's decimetre positions and each save added a
// glide of its own on top: his gait flickered with the rounding of the positions, his gloves passed 0.7 m (2 ft 4 in)
// from the ball, and a cross claimed 5 m away was a slide in a crouch. Now this module owns where he is drawn (s.pos):
//  - path(): the engine's track smoothed over a few ticks on both sides (the frames are ~2 s ahead of the picture), so
//    he sets off, slows and turns like a body; the engine's one-tick steps (it puts him on the ball for a save, a claim)
//    are taken out of the track and become part of the move that explains them;
//  - s.off: how far he is from that track (a dive took him there, he stepped forward with the ball); he makes it up on
//    foot, at a walk or a jog;
//  - s.job: the ball he is about to play (save, gather, claim, punch, a goal he cannot stop, a goal kick), known ~2 s
//    before. It says where his body must be for the gloves to be ON the ball (hand positions measured on the bones, see
//    HANDS), when he sets off, with which clip, and how he lands;
//  - a cross dropping near him is taken with a run and a jump at full stretch; when the engine has it away again at once
//    it is a punch. The picture keeps the ball up for it (the engine plays it near the ground);
//  - with the ball in his hands he breathes, walks out a few steps and looks for the pass (arms round the ball laid over
//    the legs of the walk), then rolls, throws or drop-kicks it;
//  - before a shot he sets his feet; between shots he side-steps, backpedals, or turns and runs, one gait at a time.
// Test hooks: window.__rfGkOff = true turns the module off (the stadium defaults play);
//             window.__rfGkDbg = [] logs the jobs (kind, clip, distances, how late they started).

import { turnStep, look } from './outfield.js?v=my0kvggp';
import { strideRate } from './legs.js?v=my0kvggp';

const IDX0 = 8;                                                                          // first position in a frame
const TURN = 9;                                                                          // rad/s: the fastest a body turns
const SHOT_KINDS = new Set(['shot', 'header', 'volley', 'pen']);
const KICK_KINDS = new Set(['pass', 'long', 'through', 'cross', 'clear', 'throw', 'shot', 'header', 'volley', 'pen']);
const actTime = a => a[0] - 1 + (a[1] || 0);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

// ---- measured on the bones every 0.1 s
// where the gloves are at the clip seconds in which they can meet the ball: [second, to the side (of the dive, else to his
// right), up, forward], metres from the hips of a 1.8 m (5 ft 11 in) keeper
const HANDS = {
  GK_Dive: [[0.85, 0.63, 1.02, 0.73], [1.0, 0.71, 0.91, 0.74], [1.1, 0.64, 0.69, 0.72], [1.2, 0.47, 0.34, 0.58]],
  GK_DiveHi: [[0.85, 0.88, 1.38, 0.47], [1.0, 0.97, 1.23, 0.45], [1.1, 0.92, 0.99, 0.59]],
  GK_BodyBlock: [[1.0, 0.76, 0.31, 0.46]], GK_BodyBlock2: [[1.0, 0.68, 0.27, 0.52]],
  GK_Scoop2: [[0.8, 0, 0.19, 0.72], [0.9, 0, 0.46, 0.84]],
  GK_Catch1: [[0.8, 0.05, 0.49, 0.43], [0.9, 0.06, 0.58, 0.43], [1.0, 0.04, 0.65, 0.47], [1.1, 0.04, 0.75, 0.55], [1.2, 0.06, 0.81, 0.58]],
  GK_Catch2: [[0.2, 0.02, 1.15, 0.51], [0.3, 0.03, 1.35, 0.58], [0.4, 0.04, 1.44, 0.58]],
  GK_Catch4: [[0.5, 0.13, 1.57, 0.6], [0.6, 0.22, 2.02, 0.38], [0.7, 0.22, 2.21, 0.33], [0.8, 0.23, 2.31, 0.34]],
  GK_Catch_Run: [[1.2, -0.09, 1.5, 0.46], [1.3, -0.03, 1.92, 0.45], [1.4, -0.02, 2.21, 0.41], [1.5, -0.03, 2.35, 0.39]],
  GK_Miss: [[0.65, -0.04, 2.17, 0.07]]
};
const PALM = 0.1;                                                                        // the ball's middle, in front of the wrists
// the clip second at which the move is over (he stands again, or holds the ball at his chest)
const END = { GK_Dive_Left: 3.3, GK_Dive_Right: 3.3, GK_DiveHi_Left: 3.1, GK_DiveHi_Right: 3.1, GK_BodyBlock: 2.5, GK_BodyBlock2: 2.35,
  GK_Catch4: 1.75, GK_Catch_Run: 2.4, GK_Catch1: 1.75, GK_Catch2: 0.85, GK_Scoop2: 1.55, GK_Miss: 1.9,
  GK_Overhand: 2.3, GK_Throw2: 2.6, GK_Pass: 2.4, GK_DropKick2: 3.0, Strike: 1.15, Strike_Run: 1.1, Soccer_Pass: 1.2,
  Disappointed: 3.2, Angry: 2.15, FistPump: 2.0, Clapping: 1.15, Arguing: 2.4 };
// [he is on the grass, he starts getting up] (clip seconds)
const GROUND = { GK_Dive_Left: [1.4, 2.4], GK_Dive_Right: [1.4, 2.4], GK_DiveHi_Left: [1.4, 2.1], GK_DiveHi_Right: [1.4, 2.1], GK_BodyBlock: [0.9, 1.8], GK_BodyBlock2: [0.85, 1.7] };
// throws and drop-kicks: the ball leaves the gloves / is dropped onto the foot, the foot or hand sends it (contact), the
// hand that has it (0 left, 1 right) from which clip second, and how much of the start can be left out in a hurry
const RELEASE = {
  GK_Overhand: { rel: 1.5, contact: 1.5, hand: 1, from: 0.35, skip: 0.3 },
  GK_Throw2: { rel: 1.62, contact: 1.62, hand: 1, from: 0.45, skip: 0.4 },
  GK_Pass: { rel: 1.2, contact: 1.2, hand: 1, from: 0.3, skip: 0.25 },
  GK_DropKick2: { rel: 1.62, contact: 2.13, hand: 0, from: 0.9, skip: 1.0 }
};
const FOOT = { Strike: 0.47, Strike_Run: 0.5, Soccer_Pass: 0.43 };
const JUMPS = new Set(['GK_Catch4', 'GK_Catch_Run', 'GK_Miss']);
const REACT = new Set(['Disappointed', 'Angry', 'FistPump', 'Clapping', 'Arguing']);
// moving clips with their stride (m/s at timeScale 1 for a 1.8 m keeper)
const STRIDE = { GK_Side_A: 1.38, GK_Side_B: 1.57, GK_Step_Left: 1.82, GK_Step_Right: 1.82, Jog_Backward: 1.97, Walk2: 1.48,
  Jog_Forward: 2.36, Run: 3.8, Sprint: 5.28, GK_HoldWalk: 1.48, GK_HoldJog: 2.36, GK_ReadyBack: 1.97, GK_ReadyWalk: 1.48 };

let C = null;                                                                            // ctx, kept from the calls
const st = p => (p.gkS ||= { done: new Set(), pos: null, off: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, ov: 0, job: null, move: null, head: null, score: null });
const off = () => typeof window !== 'undefined' && window.__rfGkOff;
const rateTicks = () => Math.max(1, C.st.hz * (C.st.slow || 1));                          // match ticks per real second
const gameRate = () => Math.max(0.3, rateTicks() / 10);
const tsNow = () => C.clamp(gameRate() * 0.55, 1, 2);                                    // the pace of a move
const world = (x, y) => ({ x: C.toX(x / 10), z: C.toZ(y / 10) });                         // engine decimetres -> world
const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
const rightOf = yaw => [-Math.cos(yaw), Math.sin(yaw)];
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const size = p => p.model.scale.y / p.baseScale;
const dbg = (...v) => { if (typeof window !== 'undefined' && window.__rfGkDbg) window.__rfGkDbg.push(v); };

// ------------------------------------------------------------------------------------------------- clips made here
/** A clip seen in a mirror: left and right bones swapped. */
function mirrored(clip, name) {
  const T = C.THREE;
  return new T.AnimationClip(name, clip.duration, clip.tracks.map(t => {
    const n = t.name.replace(/Left|Right/, w => w === 'Left' ? 'Right' : 'Left'), v = t.values.slice();
    if (/quaternion$/.test(n)) for (let i = 0; i < v.length; i += 4) { v[i + 1] *= -1; v[i + 2] *= -1; }
    else if (/position$/.test(n)) for (let i = 0; i < v.length; i += 3) v[i] *= -1;
    return new t.constructor(n, t.times.slice(), v);
  }));
}
/** The clip without its own travel over the grass (this module moves the body). */
function inPlace(clip, name) {
  const c = clip.clone(); c.name = name;
  for (const t of c.tracks) if (/Hips\.position$/.test(t.name)) for (let i = 0; i < t.values.length; i += 3) { t.values[i] = t.values[0]; t.values[i + 2] = t.values[2]; }
  return c;
}
/** The legs of `clip` with the bones that `keep` names held as they are at second `at` of `pose`. */
function posed(clip, pose, at, keep, name) {
  const T = C.THREE, tr = clip.tracks.filter(t => !keep.test(t.name));
  for (const t of pose.tracks) if (keep.test(t.name) && /quaternion$/.test(t.name)) {
    let k = 0; while (k < t.times.length - 1 && t.times[k] < at) k++;
    const v = t.values.slice(k * 4, k * 4 + 4); tr.push(new T.QuaternionKeyframeTrack(t.name, [0, clip.duration], [...v, ...v]));
  }
  return new T.AnimationClip(name, clip.duration, tr);
}
function ensureClips(p) {
  if (p.gkClips || !p.mixer) return; p.gkClips = true;
  const A = p.A, add = (n, c) => { if (!A[n]) A[n] = p.mixer.clipAction(c); };
  if (A.GK_Dive2) { const r = inPlace(A.GK_Dive2.getClip(), 'GK_DiveHi_Right'); add('GK_DiveHi_Right', r); add('GK_DiveHi_Left', mirrored(r, 'GK_DiveHi_Left')); }
  // both gloves on the ball at his chest (the start of a throw); hands out in front, ready (his stance)
  const arms = /(Shoulder|Arm|Hand)/, trunk = /(Spine|Shoulder|Arm|Hand)/;
  for (const [n, legs, pose, at, keep] of [['GK_Hold', 'Breathing_Idle', 'GK_Overhand', 0, arms], ['GK_HoldWalk', 'Walk2', 'GK_Overhand', 0, arms], ['GK_HoldJog', 'Jog_Forward', 'GK_Overhand', 0, arms],
    ['GK_ReadyBack', 'Jog_Backward', 'Goalkeeper_Idle', 1.6, trunk], ['GK_ReadyWalk', 'Walk2', 'Goalkeeper_Idle', 1.6, trunk]]) if (A[legs] && A[pose]) add(n, posed(A[legs].getClip(), A[pose].getClip(), at, keep, n));
}
const strideOf = (p, n) => STRIDE[n] * size(p);

// ------------------------------------------------------------------------------------------------- the engine's track
/** Index of the last frame at or before tick t. */
function frameAt(t) {
  const fs = C.st.frames; let lo = 0, hi = fs.length - 1; if (hi < 0) return -1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fs[mid][0] <= t) lo = mid; else hi = mid - 1; }
  return lo;
}
/** The ticks at which this track breaks near `head`: everybody moved at once or frames are missing (cut), or only he did. */
function breaksNear(p, head, ahead) {
  const fs = C.st.frames, kx = IDX0 + 2 * p.i, out = [];
  for (let k = Math.max(0, frameAt(head - 20)); k < fs.length - 1 && fs[k][0] < head + ahead; k++) {
    const a = fs[k], b = fs[k + 1], d = Math.hypot(b[kx] - a[kx], b[kx + 1] - a[kx + 1]);
    const lost = b[0] - a[0] > 4 || a[kx] <= -90 || b[kx] <= -90;
    if (!lost && d < 11) continue;                                                       // 1.1 m in a tick: no legs do that
    let far = 0; if (!lost) for (let q = IDX0; q < a.length - 1; q += 2) if (a[q] > -90 && b[q] > -90 && Math.hypot(b[q] - a[q], b[q + 1] - a[q + 1]) > 30) far++;
    const whole = lost || far >= 8 || d > 90;                                              // (over 9 m: another keeper has come on)
    // (at half-time the new positions come under the same tick as the old ones)
    out.push({ k, from: a[0], to: b[0], cut: whole, at: b[0] === a[0] ? a[0] : whole ? a[0] + 0.5 : (a[0] + b[0]) / 2 });
  }
  return out;
}
/** The stretch of track that tick t belongs to: [first, last] frame index. A step of his own ends at the moment of the action that made it. */
function stretch(s, t) {
  let i0 = 0, i1 = C.st.frames.length - 1;
  for (const b of s.brk) { const at = s.job?.a?.[0] === b.to && !b.cut ? s.job.T0 : b.at; if (t >= at) i0 = b.k + 1; else { i1 = b.k; break; } }
  return [i0, i1];
}
/** Where the engine has him at tick t, smoothed over the frames i0..i1 (nothing on the other side of a break counts). */
function path(p, t, i0, i1) {
  const fs = C.st.frames, kx = IDX0 + 2 * p.i, S = C.clamp(rateTicks() * 0.2, 2.2, 7); if (!fs[i0] || !fs[i1]) return null;
  const lo = fs[i0][0], hi = fs[i1][0], h = Math.max(1, Math.round(S / 3)); t = C.clamp(t, lo, hi);
  let x = 0, y = 0, w = 0, k = C.clamp(frameAt(Math.max(lo, t - 2.4 * S)), i0, i1);
  for (let u = -2.4 * S; u <= 2.4 * S + 1e-6; u += h) {
    const q = C.clamp(t + u, lo, hi);
    while (k < i1 && fs[k + 1][0] <= q) k++;
    const a = fs[k], b = fs[Math.min(i1, k + 1)], f = b[0] === a[0] ? 0 : C.clamp((q - a[0]) / (b[0] - a[0]), 0, 1), g = Math.exp(-u * u / (2 * S * S));
    x += g * (a[kx] + (b[kx] - a[kx]) * f); y += g * (a[kx + 1] + (b[kx + 1] - a[kx + 1]) * f); w += g;
  }
  return world(x / w, y / w);
}

// ------------------------------------------------------------------------------------------------- reading the actions
/** The action that sent the ball to this one (the shot, cross or pass before it). */
function originAct(a) {
  const acts = C.st.acts, i = acts.indexOf(a);
  for (let k = i - 1; k >= 0 && k > i - 12; k--) { const b = acts[k]; if (b[3] !== a[3] && (KICK_KINDS.has(b[2]) || b[2] === 'block' || b[2] === 'save')) return b; }
  return null;
}
/** He has the ball again right after his own save (the engine notes a claimed cross twice; a parry he falls on). */
function ownRebound(p, b) {
  const acts = C.st.acts, q = acts[acts.indexOf(b) - 1];
  return !!q && q[3] === p.i && q[2] === 'save' && actTime(b) - actTime(q) < 6;
}
/** Did the keeper's last action at or before tick t leave the ball in his hands? */
function handsAt(p, t) {
  const acts = C.st.acts;
  for (let k = acts.length - 1; k >= 0; k--) {
    const b = acts[k], bt = actTime(b); if (bt > t) continue; if (bt < t - 600) break;
    if (b[3] !== p.i) { if (KICK_KINDS.has(b[2]) || b[2] === 'ctrl' || b[2] === 'int' || b[2] === 'tackle') return false; continue; }
    if (b[2] === 'ctrl') return ownRebound(p, b);
    return (b[2] === 'save' && /^(catch|claim)/.test(b[12] || '')) || (b[2] === 'int' && b[12] === 'gk');
  }
  return false;
}
/** His next kick or throw after tick t, within `ahead` ticks. */
const nextKick = (p, t, ahead) => C.actsBetween(t, t + ahead).find(a => a[3] === p.i && KICK_KINDS.has(a[2]) && a[2] !== 'header') || null;

// ------------------------------------------------------------------------------------------------- the next ball
/** Clip second and glove position for a ball whose middle is y metres up: [second, side, up, forward]. */
function gloves(p, name, y) {
  const T = HANDS[name.replace(/_(Left|Right)$/, '')] || [[0.5, 0, y, 0.4]], k = size(p); let r = T[0];
  if (T.length > 1) {
    const s = Math.sign(T[1][2] - T[0][2]);
    for (let i = 0; i < T.length - 1; i++) { const a = T[i], b = T[i + 1], u = C.clamp((y / k - a[2]) / ((b[2] - a[2]) || 1), 0, 1); if ((y / k - a[2]) * s >= 0) r = a.map((v, q) => v + (b[q] - v) * u); }
  }
  return [r[0], r[1] * k, r[2] * k, r[3] * k + PALM];
}
/** Which save: by how far to his side the ball passes (lat, + = right), its height y and the time he has. */
function saveClip(lat, y, secs) {
  const L = Math.abs(lat), side = lat > 0 ? 'Right' : 'Left', stepOk = L < 0.8 || (L < 1.25 && secs > L / 2.6);
  if (y >= 1.5 && L < 1.1) return 'GK_Catch4';
  if (y < 0.5) return L < 0.7 ? 'GK_Scoop2' : L < 2 ? (lat > 0 ? 'GK_BodyBlock2' : 'GK_BodyBlock') : 'GK_Dive_' + side;
  if (stepOk) return y < 0.98 ? 'GK_Catch1' : 'GK_Catch2';
  return (y >= 1.12 ? 'GK_DiveHi_' : 'GK_Dive_') + side;
}
const diving = n => /Dive|BodyBlock/.test(n);
const sideOf = n => /Right|BodyBlock2/.test(n) ? 1 : /Left|BodyBlock/.test(n) ? -1 : 0;

/** Finds the next ball he plays. */
function findJob(p, s, head) {
  const rt = rateTicks(), till = s.brk.find(b => b.cut && b.at > head)?.at ?? Infinity;       // nothing on the far side of a cut
  for (const a of C.actsBetween(head - rt * 0.12, Math.min(till, head + rt * 2.1))) {
    const key = a[0] + ':' + a[2]; if (s.done.has(key)) continue;
    if (a[3] === p.i) {
      if (a[2] === 'save') {
        let how = String(a[12] || '').split('.')[0];
        // away again within a second: a claimed cross is punched (at the moment the ball leaves him), a shot is palmed on
        // to where the engine sends it
        const nx = C.actsBetween(actTime(a) + 0.01, actTime(a) + 9).find(b => b[3] === p.i && KICK_KINDS.has(b[2]));
        const own = how === 'parry' && !nx && C.actsBetween(actTime(a), actTime(a) + 6).find(b => b !== a);
        if (own && own[3] === p.i && own[2] === 'ctrl') how = 'catch';                       // it never leaves him: a catch
        return { a, key, kind: how, T0: actTime(a), T: how === 'claim' && nx ? actTime(nx) : actTime(a), quick: nx || null };
      }
      if (a[2] === 'int' && a[12] === 'gk') return { a, key, kind: 'gather', T0: actTime(a), T: actTime(a) };
      if (KICK_KINDS.has(a[2]) && (a[13] === 'gk' || a[13] === 'fk')) return { a, key, kind: 'kick', T0: actTime(a), T: actTime(a) };
    } else if (SHOT_KINDS.has(a[2]) && a[12] === 'goal' && a[4] !== p.side) {
      const j = beatenBy(p, s, a, key, head); if (j) return j;
    }
  }
  // a goal he is still to be beaten by may have been struck a while ago
  for (const a of C.actsBetween(head - rt * 2.5, head - rt * 0.12)) if (SHOT_KINDS.has(a[2]) && a[12] === 'goal' && a[4] !== p.side && !s.done.has(a[0] + ':' + a[2])) { const j = beatenBy(p, s, a, a[0] + ':' + a[2], head); if (j) return j; }
  // a step of the engine that no action explains: he runs there
  for (const b of s.brk) if (!b.cut && b.from >= head && b.from < Math.min(till, head + rt * 1.3) && !s.done.has('d' + b.to) && !C.st.acts.some(a => a[0] === b.to && a[3] === p.i && (a[2] === 'save' || a[2] === 'int'))) return { key: 'd' + b.to, a: [b.to], kind: 'dash', T0: b.at, T: b.at };
  return null;
}
/** A goal: when and where the ball goes past him (not over the line behind him: he would dive at a ball in the net). */
function beatenBy(p, s, a, key, head) {
  const fs = C.st.frames, me = s.pos || p.pos, g = Math.sign(me.x) || 1; let hit = null;
  for (let i = frameAt(a[0] - 1); i >= 0 && i < fs.length - 1; i++) {
    const b0 = world(fs[i][2], fs[i][3]), b1 = world(fs[i + 1][2], fs[i + 1][3]);
    if (Math.abs(b0.x - me.x) > 60) break;
    if ((b1.x - me.x) * g >= 0 && b1.x !== b0.x) { const u = C.clamp((me.x - b0.x) / (b1.x - b0.x), 0, 1); hit = { x: me.x, z: b0.z + (b1.z - b0.z) * u, y: (fs[i][4] + (fs[i + 1][4] - fs[i][4]) * u) / 10 + 0.11, t: fs[i][0] + u * (fs[i + 1][0] - fs[i][0]) }; break; }
    if (fs[i][0] > a[0] + 60) break;
  }
  if (!hit) return null;                                                                 // not in the frames yet
  if (hit.t < head - 1 || Math.abs(hit.z) > 12) { s.done.add(key); return null; }
  return { a, key, kind: 'beaten', T0: hit.t, T: hit.t + rateTicks() * 0.08, hit };        // a touch late: the ball is already past the gloves
}

/** Works a job out from where he stands: clip, contact second, where his body has to be, when he sets off. */
function plan(p, s, j, head) {
  const a = j.a, rt = rateTicks(), ts = tsNow(), me = s.pos, gr = gameRate();
  if (j.kind === 'dash') {
    j.H = path(p, a[0], frameAt(a[0]), s.brk.find(b => b.from >= a[0])?.k ?? C.st.frames.length - 1) || me; j.clip = null; j.run = true; j.tS = j.T - (dist(me, j.H) / 5.2 + 0.3) * 10; return;
  }
  const o = j.kind === 'beaten' ? a : originAct(a), shot = o && SHOT_KINDS.has(o[2]) ? o : null;
  const from = o ? world(o[5], o[6]) : C.ballPos();
  const struck = o ? actTime(o) + (o[2] === 'pen' ? -0.1 : 0.04) * rt : -Infinity;          // he goes when the ball is struck (a penalty: with the kick)
  let ball, y, face = yawTo(me, from), lat, tc, h, name, left = Math.max(0, (j.T - Math.max(head, struck)) / rt);
  if (j.kind === 'beaten') {
    const [rx, rz] = rightOf(face); y = j.hit.y; lat = (j.hit.x - me.x) * rx + (j.hit.z - me.z) * rz;
    if (a[2] === 'pen' && a[0] % 3 === 0) lat = -Math.sign(lat || 1) * 2.2;                 // sent the wrong way
    const L = Math.abs(lat), side = Math.sign(lat || 1);
    if (L > 4.6 && y > 2 || L > 8) { s.done.add(j.key); s.job = null; return; }           // the far top corner: he can only watch it
    name = L < 0.8 && y > 1.6 ? 'GK_Miss' : y < 0.5 && L < 1.7 || L < 0.8 ? (side > 0 ? 'GK_BodyBlock2' : 'GK_BodyBlock') : (y > 1.2 ? 'GK_DiveHi_' : 'GK_Dive_') + (side > 0 ? 'Right' : 'Left');
    h = gloves(p, name, Math.min(y, 1.35)); tc = h[0];
    const go = C.clamp(L - h[1] - 0.4, 0, 2.3) * side;                                      // at full stretch, a forearm short
    j.H = { x: me.x + rx * go, z: me.z + rz * go }; j.lift = diving(name) ? C.clamp(y - h[2], 0, 0.45) : 0;
  } else {
    ball = world(a[5], a[6]); y = 0.11 + Math.max(0, (a[9] || 0) / 10);
    // the engine has the ball level with his body; the gloves are an arm in front of it: they meet it that much sooner on
    // its way (he used to be pulled back 0.7 m to make room for his arms)
    const v0 = o ? (o[10] || 0) / 10 : 0, D0 = dist(from, ball);
    if (j.kind !== 'claim' && v0 > 6 && D0 > 3) { ball.x += (from.x - ball.x) / D0 * 0.65; ball.z += (from.z - ball.z) / D0 * 0.65; j.T = j.T0 - 6.5 / v0; }
    const D = dist(me, ball);
    if (j.kind === 'claim') {
      face = yawTo(ball, from); j.run = D > 1.3; name = j.run ? 'GK_Catch_Run' : 'GK_Catch4';
      if (j.run) { const go = yawTo(me, ball), d = wrap(go - face); face = wrap(face + C.clamp(d, -1.2, 1.2) * 0.5); }   // half towards where he runs, half towards the ball
      j.up = y < 1.6 ? 2.2 : y; y = j.up;
    } else if (j.kind === 'gather') {
      j.run = D > 1.6;
      const go = yawTo(me, ball), turn = wrap(go - face); if (!o || dist(from, ball) < 2 || (j.run && Math.abs(turn) > 1)) face = j.run && o && Math.abs(turn) < 1.6 ? wrap(face + turn * 0.6) : go;
      const v = Math.hypot(s.vel.x, s.vel.z) / gr, foe = C.players().some(q => q.side !== p.side && q.holder.visible && dist(q.pos, ball) < 2.6);
      const [rx, rz] = rightOf(face); lat = (ball.x - me.x) * rx + (ball.z - me.z) * rz;
      // at the feet of a forward he goes down on it; a ball he meets alone he picks up
      name = y < 0.5 ? (foe && v > 2.2 ? (lat > 0 ? 'GK_BodyBlock2' : 'GK_BodyBlock') : 'GK_Scoop2') : y < 0.98 ? 'GK_Catch1' : y < 1.5 ? 'GK_Catch2' : 'GK_Catch4';
    } else {
      const [rx, rz] = rightOf(face); lat = (ball.x - me.x) * rx + (ball.z - me.z) * rz;
      name = saveClip(lat, y, left);
    }
    h = gloves(p, name, y); tc = h[0];
    const [rx, rz] = rightOf(face), sd = h[1] * (diving(name) ? sideOf(name) : 1);
    j.H = { x: ball.x - rx * sd - Math.sin(face) * h[3], z: ball.z - rz * sd - Math.cos(face) * h[3] };
    j.lift = diving(name) || JUMPS.has(name) ? C.clamp(y - h[2], name.includes('BodyBlock') ? 0 : -0.1, 0.75) : 0;
    j.ball = { x: ball.x, y, z: ball.z };
  }
  j.clip = name; j.tc = tc; j.face = face;
  const d = dist(me, j.H);
  // when the clip starts: with its whole wind-up, or what fits between the strike and the touch (never less than 0.3 s)
  const lead = Math.min(tc, j.run ? (name === 'GK_Catch_Run' ? 0.78 : 0.45) : diving(name) ? tc - 0.2 : tc);
  j.tC = Math.max(j.T - lead / ts * rt, Math.min(struck, j.T - 0.3 / ts * rt));
  // when the body sets off: pushing off for a dive, a step for a catch, a run for a cross or a loose ball
  if (j.run) j.tS = Math.max(j.T - (d / 5.2 + 0.35) * 10, Math.min(struck + 0.1 * rt, j.T - d / 7.5 * 10));
  else if (diving(name)) j.tS = Math.min(Math.max(j.tC, j.T - (tc - 0.4) / ts * rt), j.T - d * 2.2);   // (no faster than ~5 m/s: struck from close by, he reads it)
  else j.tS = Math.max(Math.min(struck, j.T - 0.25 * rt), j.T - Math.max(0.35, d / 2.6) * rt);
  // where he ends up: a dive carries on past the ball until he lands, a run a step further
  const fwd = j.run ? yawTo(me, j.H) : 0, [rx, rz] = rightOf(face);
  if (diving(name)) { const c = C.clamp(d * 0.45, 0.15, 0.75) * sideOf(name); j.F = { x: rx * c, z: rz * c }; j.fd = Math.max(0.35, GROUND[name][0] - tc + 0.15); }
  else if (j.run) { const c = Math.min(0.5, d * 0.15); j.F = { x: Math.sin(fwd) * c, z: Math.cos(fwd) * c }; j.fd = 0.5; }
  else j.F = null;
  // (not through the post)
  if (j.F && Math.abs(j.H.x) > 50.5 && Math.abs(j.H.z) < 3.4) j.F.z = C.clamp(j.H.z + j.F.z, -3.3, 3.3) - j.H.z;
}

// a run: gathers speed, holds it, brakes a little at the end (0 -> 1)
function runEase(x, end = 0.7) {                                                          // end: his speed at the ball, of the run's
  const A = 0.35, B = end > 0.5 ? 0.15 : 0.3, V = 1 / (1 - A / 2 - B * (1 - end) / 2), u = x - 1 + B;
  return x <= 0 ? 0 : x >= 1 ? 1 : x < A ? V * x * x / (2 * A) : V * (x - A / 2 - (u > 0 ? (1 - end) * u * u / (2 * B) : 0));
}

// ------------------------------------------------------------------------------------------------- per frame
function clipForAct(p, a, ctx) {
  C = ctx; if (off()) return undefined;
  const kind = a[2], rs = a[13] || '';
  // this module starts these itself (drive), so that the body and the clip are planned together
  if (kind === 'save' || (kind === 'int' && a[12] === 'gk')) return null;
  if (KICK_KINDS.has(kind) && C.actsBetween(actTime(a) - 9, actTime(a) - 0.01).some(b => b[3] === p.i && b[2] === 'save')) return null;   // part of that save
  if (KICK_KINDS.has(kind) && kind !== 'header' && (rs === 'gk' || rs === 'fk' || C.inHands(a) || handsAt(p, actTime(a) - 0.01))) return null;
  return undefined;                                                                       // the ball at his feet: the shared kicks
}

function locomotion(p, m, ctx) {
  C = ctx;
  if (off() || !C.st.hasActs || C.st.playhead == null) return undefined;
  const s = st(p);
  if (!m.faceTo) { s.pos = s.job = s.move = null; return undefined; }                       // sent off: he walks to the touchline (stadium3d.js)
  ensureClips(p);
  // the old moment-based reaction (keeperReact) gives way to this module
  for (const mo of C.st.moments) if ((mo.res === 'save' || mo.res === 'goal') && Math.abs(mo.tick - C.st.playhead) < 70) C.st.dived.add(mo.tick);
  try { return drive(p, m, s, C.st.playhead); }
  catch (e) { if (!s.warned) { s.warned = true; console.warn('gk anim', e); } return undefined; }
}

/** A cut in the picture (a replay, the second half): he is where he should be, facing the ball, with nothing left over. */
function cut(p, s) {
  s.pos = null; s.off.x = s.off.z = 0; s.vel.x = s.vel.z = 0; s.ov = 0; s.job = null; s.move = null; s.pend = null; s.rel = null; s.heldAt = null;
  s.react = null; s.mode = null; s.carry = null; s.kick = null; s.done.clear(); p.busy = 0; p.lock = null;
  p.yaw = yawTo(p.pos, C.ballPos()); s.fresh = true;
}

function drive(p, m, s, head) {
  const { dt } = m, A = p.A, rt = rateTicks(), gr = gameRate(); s.dt = dt;
  const jumped = s.head != null && (head < s.head - 0.5 || head > s.head + rt * dt * 3 + 4);
  s.brk = breaksNear(p, head, rt * 2.1);
  if (jumped || (s.head != null && s.brk.some(b => b.cut && s.head < b.at && head >= b.at))) cut(p, s);
  const before = s.head ?? head; s.head = head;
  scoreWatch(p, s, head, before);

  // ---- the ball he plays next
  if (s.job && s.job.over) s.job = null;
  if (!s.job) { const j = findJob(p, s, head); if (j) s.job = j; }
  const [lo, hi] = stretch(s, head), base = path(p, head, lo, hi) || { x: p.pos.x, z: p.pos.z };
  const soon = path(p, head + rt * 0.25, lo, hi) || base, now1 = path(p, head + rt * 0.1, lo, hi) || base;
  s.fv = { x: (soon.x - now1.x) / 0.15, z: (soon.z - now1.z) / 0.15 };                       // the track a moment from now: he turns and picks his gait for it
  if (!s.pos) { s.pos = { ...base }; s.vel = { ...s.fv }; }
  if (dist(s.pos, base) > 13) { s.pos = { ...base }; s.move = null; }
  const j = s.job, was = { x: s.pos.x, z: s.pos.z };
  if (j && !j.on && j.kind !== 'kick') {
    plan(p, s, j, head);
    if (s.job && head >= j.tS) { j.on = true; j.S0 = { ...s.pos }; j.v0 = { ...s.vel }; j.t0 = head; s.done.add(j.key); dbg('go', j.kind, j.clip, +dist(j.S0, j.H).toFixed(2), +((j.T - head) / rt).toFixed(2), Math.round(head)); }
  }

  // ---- where he is drawn
  let lift = 0;
  const held = ((handsAt(p, head) && (p.owner || !handsAt(p, head - 1.5))) || (!!j?.ball && j.kind !== 'parry' && head >= j.T)) && !j?.quick && !s.move?.job?.quick, mv = s.move;
  if (j && j.on && head < j.T) {
    const x = C.clamp((head - j.t0) / Math.max(0.5, j.T - j.t0), 0, 1), secs = (j.T - j.t0) / rt;
    const e = j.run ? runEase(x, JUMPS.has(j.clip) ? 0.7 : 0.3) : j.clip && diving(j.clip) ? x ** 1.6 : smooth(x), k = x * (1 - x) * (1 - x) * secs * (j.run ? 0.5 : 1);
    s.pos.x = j.S0.x + (j.H.x - j.S0.x) * e + j.v0.x * k; s.pos.z = j.S0.z + (j.H.z - j.S0.z) * e + j.v0.z * k;
    if (j.lift && mv?.job === j) lift = j.lift * smooth(1 - (j.tc - A[mv.name].time) / 0.4);
  } else if (j && j.on && mv?.job === j) {
    const u = A[mv.name].time - j.tc, y = j.F ? C.clamp(u / j.fd, 0, 1) : 1, e = 1 - (1 - y) * (1 - y);
    s.pos.x = j.H.x + (j.F ? j.F.x * e : 0); s.pos.z = j.H.z + (j.F ? j.F.z * e : 0);
    if (j.lift) lift = j.lift * Math.max(0, 1 - (u / 0.42) ** 2);
  } else if (j && j.kind === 'kick') kickRoutine(p, s, j, head, base, dt);
  else if (!mv || mv.free) roam(p, s, head, base, held, dt);
  if (j && j.on && !j.clip && head >= j.T) { s.job = null; }                                // a run without a ball: over when he is there
  s.off.x = s.pos.x - base.x; s.off.z = s.pos.z - base.z;
  const k = Math.min(1, dt * 14);
  if (dt > 0) { s.vel.x += ((s.pos.x - was.x) / dt - s.vel.x) * k; s.vel.z += ((s.pos.z - was.z) / dt - s.vel.z) * k; }
  p.holder.position.set(s.pos.x, Math.max(0, lift), s.pos.z);
  p.vel.set(s.vel.x, 0, s.vel.z);                                                          // (the lean of the body follows what is drawn)

  // ---- what he does there
  startMoves(p, s, head, held);
  let r;
  if (s.move) r = moveStep(p, s, head, held, dt);
  else if (p.busy > 0) { if (s.kick) turnStep(p, s.kick, 9, dt, TURN); p.holder.rotation.y = p.yaw; r = undefined; }
  else if (p.owner && !held && !s.job?.on) { s.mode = null; r = undefined; }                              // the ball at his feet: the shared dribble
  else { gait(p, s, head, held, dt); r = true; }
  if (r === true) p.lastReal = Math.hypot(s.vel.x, s.vel.z) / gr;
  look(p, C, dt);
  ballInPlay(p, s, head, held, dt);
  return r;
}

/** Free: he follows the track; what a move left between him and it is made up on foot. */
function roam(p, s, head, base, held, dt) {
  const rt = rateTicks(), gr = gameRate(), [lo, hi] = stretch(s, head), ahead = path(p, head + 0.5, lo, hi) || base, back = path(p, head - 0.5, lo, hi) || base;
  const bx = (ahead.x - back.x) * rt, bz = (ahead.z - back.z) * rt, bv = Math.hypot(bx, bz) / gr;      // the track's own speed
  // set for a shot: from just before the strike his feet are down (the track may still drift)
  const shot = C.actsBetween(head - rt * 0.9, head + rt * 0.45).find(a => SHOT_KINDS.has(a[2]) && a[4] !== p.side && Math.abs(C.toX(a[7] / 10) - s.pos.x) < 14);
  s.set = C.clamp((s.set || 0) + (shot ? dt / 0.22 : -dt / 0.4), 0, 1);
  let ox = s.off.x - bx * dt * smooth(s.set), oz = s.off.z - bz * dt * smooth(s.set);
  // with the ball in his hands and time to spare he walks out a few steps; he plants his feet for the throw
  let wx = 0, wz = 0;
  if (held) {
    const nx = nextKick(p, head, rt * 2.1), room = 14 - Math.abs(Math.abs(s.pos.x) - 52.5), go = !nx || (actTime(nx) - head) / rt > 2.05;
    if (!s.carry) s.carry = { x: s.off.x, z: s.off.z, d: C.clamp(room, 0, 2.6), t: 0 };
    s.carry.t += dt;
    if (go && s.carry.t > 0.7 / gr) { wx = s.carry.x - Math.sign(s.pos.x) * s.carry.d; wz = s.carry.z * 0.8; } else { wx = ox; wz = oz; }
  } else s.carry = null;
  const dx = wx - ox, dz = wz - oz, d = Math.hypot(dx, dz);
  if (!held) { if (d > 0.7) s.back = true; else if (d < 0.05) s.back = false; }
  // (a short way he makes up while he is moving anyway; a long one he jogs)
  let v = held ? Math.min(1.35, d * 3) : s.set > 0.5 ? 0 : s.back ? C.clamp(d * 1.2, 0.9, 5) : 0;
  if (!held && !s.set) v = Math.max(v, Math.min(bv * 0.45, d * 2));
  s.ov += (v - s.ov) * Math.min(1, dt * 5);
  const step = d > 1e-4 ? Math.min(d, s.ov * gr * dt) / d : 0;
  s.pos.x = base.x + ox + dx * step; s.pos.z = base.z + oz + dz * step;
}

/** A goal kick or a free kick: to a spot behind the ball, a look, the run-up and the kick. */
function kickRoutine(p, s, j, head, base, dt) {
  const a = j.a, rt = rateTicks(), gr = gameRate(), ts = tsNow();
  if (!j.S) {
    const B = world(a[5], a[6]), T = world(a[7], a[8]), dir = yawTo(B, T), D = dist(B, T), long = D > 28 || a[2] === 'long' || a[2] === 'clear', k = size(p);
    j.B = B; j.face = dir; j.clip = long ? 'Strike' : 'Soccer_Pass'; j.tc = FOOT[j.clip];
    // where he stands for the right foot to meet the ball (measured on the bones), and the run-up behind it
    const [l, f] = long ? [0.27, 0.35] : [0.29, 0.15], [rx, rz] = rightOf(dir), run = long ? 2.6 : 1.3, da = dir - 0.35;
    j.H = { x: B.x - (rx * l + Math.sin(dir) * f) * k, z: B.z - (rz * l + Math.cos(dir) * f) * k };
    j.S = { x: j.H.x - Math.sin(da) * run, z: j.H.z - Math.cos(da) * run };
    if (Math.abs(j.S.x) > 52.2 && Math.abs(j.S.z) < 4.2) j.S.x = Math.sign(j.S.x) * 52.2;
    j.lead = j.tc / ts; j.pos0 = { ...s.pos };
  }
  if (head >= j.T || s.move?.job === j) { if (!s.move) { s.done.add(j.key); s.job = null; roam(p, s, head, base, false, dt); } return; }
  const left = (j.T - head) / rt - j.lead, dH = dist(s.pos, j.H), dS = dist(s.pos, j.S), L = dist(j.S, j.H), RUN = 3.4 * gr;
  let to = j.S, v;
  if (j.go || left <= Math.min(dH, L) / RUN || dS / (6 * gr) + L / RUN > left) { j.go = true; to = j.H; v = left > 0.02 ? Math.min(8 * gr, dH / left) : 8 * gr; }
  else v = Math.min(C.clamp(dS / Math.max(0.15, left - L / RUN - 0.4) / gr, 1.5, 6), 0.5 + dS * 2.5) * gr;
  s.ov += (v / gr - s.ov) * Math.min(1, dt * (j.go ? 14 : 6));
  const d = dist(s.pos, to), q = d > 1e-4 ? Math.min(d, (j.go ? v : Math.min(v, s.ov * gr)) * dt) / d : 0;
  s.pos.x += (to.x - s.pos.x) * q; s.pos.z += (to.z - s.pos.z) * q;
}

// ------------------------------------------------------------------------------------------------- moves (one clip, start to end)
function begin(p, s, name, time, fade, move) {
  const A = p.A[name]; if (!A) return false;
  if (p.cur === name) { A.reset(); A.setEffectiveWeight(1); A.play(); } else C.play(p, name, fade);
  A.time = Math.max(0, time); A.paused = false; A.timeScale = tsNow();
  p.lock = null; p.sync = null; s.mode = null; s.move = { name, ...move };
  return true;
}
/** Which throw (or drop-kick) for this pass from the hands. */
function throwFor(a) {
  const d = Math.hypot(a[7] - a[5], a[8] - a[6]) / 10, apex = (a[9] || 0) / 10;
  return a[2] === 'long' || a[2] === 'clear' || d > 42 || apex > 4 ? 'GK_DropKick2' : d < (a[0] % 2 ? 17 : 11) && apex < 1 ? 'GK_Pass' : d < 28 ? 'GK_Throw2' : 'GK_Overhand';
}
function startMoves(p, s, head, held) {
  const rt = rateTicks(), ts = tsNow(), j = s.job, A = p.A;
  // the clip of the ball he plays now
  if (j && j.clip && !j.started && (j.kind === 'kick' ? j.S && (j.T - head) / rt <= j.lead : j.on && head >= j.tC)) {
    j.started = true;
    if (head > j.T + 0.25 * rt) { s.done.add(j.key); j.over = true; dbg('late', j.kind, j.clip); return; }
    if (j.kind === 'kick') s.done.add(j.key);
    const time = j.tc - Math.max(0, (j.T - head) / rt) * ts;
    begin(p, s, j.clip, Math.max(0, time), diving(j.clip) ? 0.12 : 0.15, { job: j, T: j.T, tc: j.tc, face: j.face });
    return;
  }
  // the throw: once he stands with the ball; when time is short, part of the wind-up is left out
  if (s.job && !s.job.over && s.job !== s.move?.job && s.job.on) return;
  const a = nextKick(p, head - 0.2 * rt, rt * 2.4); if (!a || s.done.has('r' + a[0]) || a[13] === 'gk' || a[13] === 'fk' || !handsAt(p, actTime(a) - 0.01)) return;
  if (!held) return;
  const name = throwFor(a), R = RELEASE[name], left = (actTime(a) - head) / rt; if (!A[name]) return;
  if (left * ts > R.contact) return;
  const mv = s.move, g = mv && GROUND[mv.name], t = mv ? A[mv.name].time : 9;
  const free = !mv || (g ? t > END[mv.name] - 0.45 : t > Math.min(END[mv.name] - 0.3, (mv.tc ?? 0) + 0.45)), last = left * ts <= R.contact - R.skip;
  if (!free && !(last && left < 0.45 / ts)) return;                                         // the catch, the get-up first
  if (!mv && !last && Math.hypot(s.vel.x, s.vel.z) / gameRate() > 0.5) return;              // he stops walking first
  if (s.job) s.job.over = true;
  s.done.add('r' + a[0]);
  dbg('throw', name, +left.toFixed(2), mv?.name || p.cur);
  begin(p, s, name, R.contact - left * ts, 0.22, { a, T: actTime(a), tc: R.contact, face: yawTo(s.pos, world(a[7], a[8])), throwing: true });
}
function moveStep(p, s, head, held, dt) {
  const mv = s.move, A = p.A[mv.name], rt = rateTicks(), ts = tsNow(), gr = gameRate(), g = GROUND[mv.name];
  if (p.cur !== mv.name) { s.move = null; if (mv.job) mv.job.over = true; return undefined; }   // somebody else's clip took over
  let t = A.time, end = END[mv.name];
  if (mv.face != null) turnStep(p, mv.face, 12, dt, TURN + 2);
  p.holder.rotation.y = p.yaw;
  C.trotBlend(p, 0, dt * 3);
  if (mv.T != null && head < mv.T) {                                                       // the gloves (the foot) on time, whatever the pace of the picture
    A.timeScale = C.clamp((mv.tc - t) / Math.max(0.02, (mv.T - head) / rt), 0.3, 3); p.busy = 1; return true;
  }
  if (mv.T != null && !mv.met) { mv.met = true; if (t < mv.tc) A.time = t = mv.tc; }
  const j = mv.job, parry = j && (j.kind === 'parry' || j.quick), next = held ? nextKick(p, head, rt * 2.2) : null;
  // how soon the match needs him: a long way to where the engine has him, or a throw that is due
  const gap = Math.hypot(s.off.x, s.off.z), hurry = next ? C.clamp(2.6 - (actTime(next) - head) / rt, 0, 1.4) : j?.kind === 'beaten' ? 0 : C.clamp((gap - 1.2) * 0.5, 0, 1);
  let pace = ts;
  if (g && t > mv.tc) pace = t < g[0] ? ts : t < g[1] ? ts * (held ? 1.15 + hurry : j?.kind === 'beaten' ? 0.8 : 1.6 + hurry) : ts * (1.05 + Math.min(0.5, hurry * 0.5));
  A.timeScale = pace;
  // standing moves whose ball has gone end with it: no cradling a ball that is not there
  if (!g && parry) end = Math.min(end, mv.name === 'GK_Catch_Run' ? 2.05 : mv.name === 'GK_Catch4' ? 1.45 : mv.tc + 0.3);
  if (mv.throwing) end = Math.min(end, mv.tc + 0.75);
  if (REACT.has(mv.name)) { if (mv.stay ? gap > 11 : gap > 0.8 || s.job?.on) end = Math.min(end, t); }
  if (FOOT[mv.name] && t > mv.tc + 0.35 && gap > 0.6) end = Math.min(end, mv.tc + 0.45);
  p.busy = Math.max(0.01, (end - t) / Math.max(0.01, A.timeScale));
  if (t >= end || (mv.last != null && t < mv.last - 0.5)) {
    if (j) j.over = true; s.move = null; p.busy = 0; s.ov = 0; s.back = gap > 0.7;
    gait(p, s, head, held, dt, g || held ? 0.3 : 0.25);
    return true;
  }
  mv.last = t;
  // the next save does not wait for this move (a rebound); a standing clip gives way at once, he gets up from the grass first
  if (s.job && s.job !== j && s.job.on && !g) { s.move = null; p.busy = 0; }
  return true;
}

// ------------------------------------------------------------------------------------------------- standing and moving
function idleFor(p) {
  // ready stance when the ball is within 50 m (164 ft) of his goal, relaxed when it is far away
  const d = Math.abs(C.ballPos().x - Math.sign(p.pos.x || 1) * 52.5);
  return d < (p.cur === 'Breathing_Idle' ? 46 : 53) || !p.A.Breathing_Idle ? 'Goalkeeper_Idle' : 'Breathing_Idle';
}
const IDLES = new Set(['Breathing_Idle', 'Goalkeeper_Idle']);
const TWIN = { Walk2: 'GK_ReadyWalk', GK_ReadyWalk: 'Walk2', Jog_Backward: 'GK_ReadyBack', GK_ReadyBack: 'Jog_Backward' };
const FWD = [['Walk2', 0, 1.8], ['Jog_Forward', 1.8, 3.2], ['Run', 3.2, 5], ['Sprint', 5, 99]];
/** Forward gait for speed v; the one he is in is left only when the speed is clearly out of its range. */
function fwdGait(cur, v) {
  const c = FWD.find(g => g[0] === cur); if (c && v > c[1] - 0.3 && v < c[2] + 0.3) return cur;
  return FWD.find(g => v < g[2])[0];
}
function gait(p, s, head, held, dt, fade = 0.22) {
  const A = p.A, gr = gameRate(), sp = Math.hypot(s.vel.x, s.vel.z), v = sp / gr, B = C.ballPos();
  const kick = s.job?.kind === 'kick' ? s.job : null, run = s.job?.on && s.job.run ? s.job : null;
  let yb = kick ? (kick.go || dist(s.pos, kick.B) < 0.9 ? kick.face : yawTo(s.pos, kick.B)) : dist(s.pos, B) > 0.8 ? yawTo(s.pos, B) : p.yaw;
  if (held) { const nx = nextKick(p, head, rateTicks() * 1.6); yb = nx ? yawTo(s.pos, world(nx[7], nx[8])) : yawTo(s.pos, { x: 0, z: s.pos.z * 0.6 }); }
  // the choice is made for the track a moment from now (he knows where he is going), the legs' pace follows the body
  const home = s.back && !held && !kick && !s.job?.on && !(s.set > 0.5);                       // on his way back to where the engine has him
  const planned = !(s.job?.on || kick || held || home), fv = planned ? s.set > 0.5 ? 0 : Math.hypot(s.fv.x, s.fv.z) / gr : home ? Math.max(v, 1) : v, was = s.mode;
  const mv = Math.atan2(s.vel.x, s.vel.z), dir = planned && fv > 0.35 ? Math.atan2(s.fv.x, s.fv.z) : home && v < 0.6 ? Math.atan2(-s.off.x, -s.off.z) : mv, rel = wrap(dir - yb), a = Math.abs(rel), top = Math.max(v, fv);
  if (s.fresh) { s.fresh = false; fade = 0; }
  // one way of moving at a time: it changes when the direction or the speed is clearly another, and not at once
  let want;
  if (v < (was && was !== 'idle' ? 0.22 : 0.3) && fv < 0.38) want = 'idle';
  else if (held || run) want = 'fwd';
  else if (s.turned && s.slowT < 0.5 || top > 3.2) want = 'fwd';                            // too fast to shuffle or backpedal: he turns and runs, until he has slowed down
  else { const f = was === 'fwd' ? 0.2 : was === 'side' || was === 'back' ? -0.15 : 0, b = was === 'back' ? -0.2 : was === 'side' ? 0.2 : 0; want = a < 0.9 + f ? 'fwd' : a < 2.2 + b ? 'side' : 'back'; }
  s.clipT = p.cur === s.clip ? (s.clipT || 0) + dt : 0; s.clip = p.cur;
  s.modeT = Math.min((s.modeT || 0) + dt, STRIDE[p.cur] ? s.clipT + 0.05 : 9); s.slowT = v < 1.3 ? (s.slowT || 0) + dt : 0;
  if (want !== was) { if (was && s.modeT < (want === 'idle' ? 0.2 : was === 'idle' ? 0.1 : 0.4) && top < 3.6) want = was; else s.modeT = 0; }
  s.mode = want; s.turned = want === 'fwd' && (s.turned || (a > 0.9 && top > 3.2));
  if (want === 'idle') {
    const n = held && A.GK_Hold ? 'GK_Hold' : kick ? 'Breathing_Idle' : idleFor(p), d = wrap(yb - p.yaw);
    turnStep(p, yb, 5, dt, 5); p.holder.rotation.y = p.yaw;
    s.pivot = Math.abs(d) > (s.pivot ? 0.12 : 0.5);
    if (s.pivot && !held && A.GK_Side_A) {                                         // turning where he stands: small steps, not a turntable
      const c = d > 0 ? 'GK_Side_A' : 'GK_Side_B'; C.play(p, c, fade && 0.15); A[c].timeScale = 1.1 * Math.max(1, gr * 0.7); C.trotBlend(p, 0.6, dt); return;
    }
    if (p.cur !== n && !(IDLES.has(p.cur) && s.clipT < 1 && s.set < 0.3)) { C.play(p, n, fade && (s.set > 0.3 ? 0.15 : Math.max(fade, 0.3))); if (n === 'Goalkeeper_Idle') A[n].time = 1 + (p.i + head) % 1; }   // (from where the stance is low)
    C.trotBlend(p, 0, dt); maybeReact(p, s, head, held, v);
    return;
  }
  let name, face;
  const near = Math.abs(B.x - s.pos.x), close = !kick && !s.react && near < (s.close ? 38 : 32); s.close = close;    // the ball is near his box: hands ready
  if (want === 'fwd') { const g = fwdGait(p.cur === 'GK_HoldWalk' || p.cur === 'GK_ReadyWalk' ? 'Walk2' : p.cur === 'GK_HoldJog' ? 'Jog_Forward' : p.cur, top); name = held ? (g === 'Walk2' ? 'GK_HoldWalk' : 'GK_HoldJog') : g === 'Walk2' && close ? 'GK_ReadyWalk' : g; face = mv; }
  else if (want === 'side') {
    // the side-step moves exactly sideways: his chest is square to where he goes, near enough to the ball
    const right = rel < 0, quick = top > (/Step/.test(p.cur) ? 1.35 : 1.75);
    name = quick ? (right ? 'GK_Step_Right' : 'GK_Step_Left') : right ? 'GK_Side_B' : 'GK_Side_A'; face = mv + (right ? Math.PI / 2 : -Math.PI / 2);
  } else { name = close ? 'GK_ReadyBack' : 'Jog_Backward'; face = mv + Math.PI; }
  if (!A[name]) name = 'Jog_Forward';
  if (TWIN[name] === p.cur && s.clipT < 1) name = p.cur;                                     // hands up or down: not a new choice every moment
  // the same way of moving at another pace: not twice in a third of a second, unless it is far off
  if (name !== p.cur && s.modeT > 0 && s.clipT < 0.35 && STRIDE[p.cur] && Math.abs(v - STRIDE[p.cur]) < 1.6 && (want !== 'side' || /Side|Step/.test(p.cur))) { if (want === 'side' && /Right|_B/.test(p.cur) !== /Right|_B/.test(name)) face += Math.PI; name = p.cur; }
  turnStep(p, face, want === 'fwd' && v > 3 ? 9 : 7, dt, TURN); p.holder.rotation.y = p.yaw;
  C.play(p, name, fade);
  // short strides below the clip's own pace (blended with the still stance), never slow-motion legs
  const w = held ? 1 : C.clamp(v / (STRIDE[name] * 0.85), 0.55, 1);
  const D = A[name].getClip().duration;                          // V24: in fast-forward longer steps, not a flicker (legs.js: strideRate, plantKeeper)
  A[name].timeScale = C.clamp(strideRate(sp / (strideOf(p, name) * w) / D) * D, 0.3, 8); C.trotBlend(p, (1 - w) / w, dt);
}

// ------------------------------------------------------------------------------------------------- the ball
/** The ball in the picture while he plays it: up for a cross he claims, onto the gloves at the touch, in them while he holds it. */
function ballInPlay(p, s, head, held, dt) {
  const j = s.job, ball = C.ballPos(), fs = C.st.frames; let own = false;
  if (j && j.ball && head < j.T) {
    const T0 = j.T0, up = j.up != null, t1 = T0 - 9;
    if (j.quick && up && head > t1) {
      // the engine keeps the ball at his feet for a moment before it is cleared: here it comes down onto his fists instead
      const f = fs[frameAt(t1)], P = world(f[2], f[3]), y0 = 0.11 + f[4] / 10, u = (head - t1) / (j.T - t1), k = smooth((head - t1) / 3);
      const x = P.x + (j.ball.x - P.x) * u, z = P.z + (j.ball.z - P.z) * u, y = y0 + (j.ball.y - y0) * u + 1.8 * u * (1 - u);
      ball.x += (x - ball.x) * k; ball.y += (y - ball.y) * k; ball.z += (z - ball.z) * k;
      own = head > T0;
    } else {
      const k = j.a[0] - 1;
      if (head > k && head < j.T) { const f = fs[frameAt(k)], P = world(f[2], f[3]), u = (head - k) / Math.max(0.01, j.T - k), y0 = 0.11 + f[4] / 10, y1 = 0.11 + (j.a[9] || 0) / 10; ball.set(P.x + (j.ball.x - P.x) * u, y0 + (y1 - y0) * u, P.z + (j.ball.z - P.z) * u); }
      if (up) ball.y += (j.up - 0.11 - (j.a[9] || 0) / 10) * smooth((head - T0 + 8) / 8);
    }
  } else if (j && j.ball && j.quick && !j.up && head < actTime(j.quick)) { inGloves(p, s, dt); own = true; }   // palmed on
  else if (j && j.kind === 'parry' && !j.quick && head >= j.T && head < j.a[0] + 1) {                   // off the gloves, onto the engine's rebound
    const f = fs[Math.min(fs.length - 1, frameAt(j.a[0] + 1))], P = world(f[2], f[3]), u = C.clamp((head - j.T) / Math.max(0.2, f[0] - j.T), 0, 1);
    ball.set(j.ball.x + (P.x - j.ball.x) * u, j.ball.y + (0.11 + f[4] / 10 - j.ball.y) * u, j.ball.z + (P.z - j.ball.z) * u);
  }
  if (held && !(s.move?.throwing && head >= s.move.T)) { inGloves(p, s, dt); own = true; } else if (!own) s.glove = 0;
  // it leaves him from where the gloves (or the fists) had it and joins the engine's flight on a short arc
  if (own) { (s.heldAt ||= ball.clone()).copy(ball); s.rel = null; return; }
  if (s.heldAt) { const o = s.heldAt.clone().sub(ball); s.rel = o.length() < 4 && p.holder.visible ? { o, k: 1 } : null; s.heldAt = null; }
  if (s.rel) { s.rel.k -= dt / 0.45; if (s.rel.k <= 0) s.rel = null; else ball.addScaledVector(s.rel.o, s.rel.k * s.rel.k); }
}
function inGloves(p, s, dt) {
  const g = n => p.model.getObjectByName('mixamorig5' + n), B = p.gkHands ||= [g('LeftHand'), g('RightHand'), g('LeftHandMiddle1'), g('RightHandMiddle1')];
  if (!B[0] || !B[1]) return;
  p.holder.updateMatrixWorld(true);
  const V = C.THREE.Vector3, fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), L = B[0].getWorldPosition(new V()), R = B[1].getWorldPosition(new V());
  const pos = L.clone().add(R).multiplyScalar(0.5); pos.x += fx * PALM; pos.z += fz * PALM;
  const mv = s.move?.throwing ? s.move : null, r = mv && RELEASE[mv.name], t = mv ? p.A[mv.name].time : 0;
  if (r) {                                                                                 // one hand takes it for the throw
    const k = smooth((t - r.from) / 0.25), H = r.hand ? R : L, F = B[r.hand ? 3 : 2];
    if (k > 0) { if (F) H.add(F.getWorldPosition(new V()).sub(H).setLength(0.13)); pos.lerp(H, k); }
    if (t > r.rel && r.contact > r.rel) {                                                   // dropped onto the foot (measured: 0.28 m to his right, 0.74 m in front, 0.33 m up)
      const d = s.drop ||= pos.clone(), u = C.clamp((t - r.rel) / (r.contact - r.rel), 0, 1), [rx, rz] = rightOf(p.yaw), k2 = size(p);
      pos.set(d.x + (s.pos.x + (rx * 0.28 + fx * 0.74) * k2 - d.x) * u, d.y + (0.33 - d.y) * u * u, d.z + (s.pos.z + (rz * 0.28 + fz * 0.74) * k2 - d.z) * u);
    } else s.drop = null;
  } else s.drop = null;
  pos.y = Math.max(0.11, pos.y);
  s.glove = Math.min(1, (s.glove || 0) + dt / 0.1);                                         // the last centimetres, not in one frame
  const from = s.heldAt || C.ballPos(); C.ballPos().copy(s.glove < 1 ? from.clone().lerp(pos, s.glove) : pos);
}

// ------------------------------------------------------------------------------------------------- reactions
function scoreWatch(p, s, head, before) {
  const sm = C.sample(head); if (!sm) return;
  const sc = [sm.a[6], sm.a[7]];
  if (s.score && Math.abs(head - before) < 30 && !C.st.rp && (sc[0] > s.score[0] || sc[1] > s.score[1])) {
    const mine = (sc[0] > s.score[0] ? 0 : 1) === p.side;
    s.react = { name: mine ? ((sc[0] + sc[1]) % 2 ? 'FistPump' : 'Clapping') : p.A.Disappointed && (sc[0] + sc[1]) % 3 ? 'Disappointed' : 'Angry', wait: mine ? 1 : 0.4, till: head + 90, stay: !mine };
  }
  s.score = sc;
}
/** Standing still with a moment to himself: dejected after a goal, pleased after one of ours, organising before a corner. */
function maybeReact(p, s, head, held, v) {
  if (held || s.job) return;
  const rt = rateTicks(), r = s.react;
  if (r) {
    if (head > r.till) { s.react = null; return; }
    r.wait -= s.dt || 1 / 60; if (r.wait > 0 || !p.A[r.name]) return;
    s.react = null; begin(p, s, r.name, 0, 0.3, { face: p.yaw, stay: r.stay }); p.A[r.name].timeScale = 1;
    return;
  }
  if (!p.A.Arguing || v > 0.3) return;
  for (const a of C.actsBetween(head + rt * 1.6, head + rt * 2.4)) {                          // a corner against: he points and shouts while it is set up
    if (a[13] !== 'corner' || a[4] === p.side || s.done.has('o' + a[0])) continue;
    s.done.add('o' + a[0]); if (Math.abs(C.ballPos().x - p.pos.x) < 30) begin(p, s, 'Arguing', 0, 0.3, { face: p.yaw });
    return;
  }
}

export default { clipForAct, locomotion };
