// V21: what the three outfield modules (def.js, mid.js, att.js) share for the moments a player meets the ball
// without kicking it away: tackles, headers, first touches and interceptions.
//  · the clip is picked from what the engine says really happens: the tackler's speed and where he comes from, the
//    height of the ball at the touch, how long he has before his next move;
//  · reach(): the engine decides a tackle up to ~2 m from the ball and a header up to 1 m from it, and no clip
//    stretches that far. While the clip plays the body is carried the missing distance (a lunge, a higher jump), so the
//    foot / head / chest is on the ball at the contact, and it comes back as the move ends. Picture only: the
//    player's place on the pitch stays the engine's;
//  · look(): the head follows the ball (a glance over the shoulder when it is behind him);
//  · settled() / turnStep(): no stepping on the spot from decimetre jitter, no body that snaps round in one frame.
// Test switch: window.__rfOutfieldOff = true turns reach() and look() off (to measure the difference).

import { travelled } from './legs.js?v=my0kvggp';

const actTime = a => a[0] - 1 + (a[1] || 0);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
export const hash = n => { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); return (n ^ (n >>> 15)) >>> 0; };
const IDX0 = 8;
const off = () => typeof window !== 'undefined' && window.__rfOutfieldOff;

// clips cut out of the libraries (seconds in the source clip; contact from the start of the cut)
const DERIVED = {
  Tackle_Stand: { src: 'Tackle_A', from: 0.33, to: 0.8, contact: 0.29 },     // standing tackle: a step and the leg hooked across, cut before he falls (V23: it met the ball with the foot 40 cm up)
  Poke: { src: 'Kick_B', from: 0, to: 0.5, contact: 0.18 },                  // a poke at the ball (V23: the toe goes through it at 0.18 s; at 0.25 s it is already over it)
  Header_Run: { src: 'Header_Jump', from: 0.9, to: 1.47, contact: 0.23 },     // V23: a jump header on the run: from the take-off to the landing, he runs up to it and on from it
  Chest: { src: 'Header_A', from: 0.25, to: 1.45, contact: 0.5 },            // ball at chest height: leans back and takes it on the chest
  Volley: { src: 'Strike', from: 0, to: 1.3, contact: 0.55 },                // the same swing met later, with the foot a metre up: a waist-high ball
  Header_Nod: { src: 'Header_Stand', from: 0, to: 1.43, contact: 0.5 }       // the standing header for a player still drifting (Header_Stand itself is cancelled as soon as he moves)
};
// where the part that meets the ball is at the clip's contact: [to his left, up, forward] in metres on a 1.8 m player
// (measured on the bones). up = 0: a ball on the grass.
const TOUCH = {
  Poke: [-0.22, 0, 0.52], D_Poke: [-0.22, 0, 0.52], Tackle_Stand: [-0.03, 0, 0.66], Slide_Tackle: [0.12, 0, 1.0], Pass_Run: [-0.1, 0, 0.75],
  Header_Stand: [0, 1.66, 0.17], Header_Nod: [0, 1.66, 0.17], Header_Jump: [0.03, 2.03, 0.15], Soccer_Header: [0.03, 2.03, 0.15], Header_Run: [0.03, 2.03, 0.15],
  Chest: [0, 1.28, 0.05], Knee_Ball: [0.17, 0.88, 0.32], Recv_Foot: [-0.2, 0, 0.4], Recv_Foot_L: [0.2, 0, 0.4], Receive_Ball: [0.28, 0, 0.25], D_Block: [-0.1, 0.45, 0.4], Volley: [0.05, 1.07, 1.03]
};
// how far the body may be carried to the ball [along the grass, upwards] (m)
const REACH_MAX = { Slide_Tackle: [0.9, 0], Tackle_Stand: [0.8, 0], Poke: [0.8, 0], D_Poke: [0.8, 0], Pass_Run: [0.8, 0],
  Header_Jump: [0.8, 0.55], Soccer_Header: [0.8, 0.55], Header_Run: [0.8, 0.55], Header_Stand: [0.7, 0.12], Header_Nod: [0.7, 0.12] };
// standing touches: they give way as soon as the engine carries him off (no skating in a trap pose)
const SOFT = new Set(['Chest', 'Knee_Ball', 'Header_Nod']);
const KICKS = new Set(['pass', 'long', 'through', 'cross', 'clear', 'throw', 'shot', 'header', 'volley', 'pen']);
const subclips = {};

/** Makes the shared cut clips for this player (once) and registers their contact moments. */
export function ensureClips(p, ctx) {
  if (p.outfieldReady) return;
  p.outfieldReady = true;
  const T = ctx.THREE;
  for (const name in DERIVED) {
    const d = DERIVED[name], src = p.A[d.src]; if (!src || p.A[name]) continue;
    const clip = subclips[name] ||= T.AnimationUtils.subclip(src.getClip(), name, Math.round(d.from * 30), Math.round(d.to * 30), 30);
    const a = p.mixer.clipAction(clip);
    a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true;
    p.A[name] = a;
    if (ctx.CONTACT[name] == null) ctx.CONTACT[name] = d.contact;
  }
}

// engine frames: where player i is at tick t (field metres), how fast he moves there (m/s of match time), the ball's height
function posAt(ctx, i, t) {
  const s = ctx.sample(t); if (!s) return null;
  const L = k => (s.a[k] + (s.b[k] - s.a[k]) * s.t) / 10;
  const x = L(IDX0 + 2 * i), y = L(IDX0 + 2 * i + 1);
  return x < -8 ? null : { x, y };
}
export function speedAt(ctx, i, t) {
  const a = posAt(ctx, i, t - 2), b = posAt(ctx, i, t);
  return a && b ? Math.hypot(b.x - a.x, b.y - a.y) / 0.2 : null;
}
export function ballHeightAt(ctx, t) {
  const s = ctx.sample(t); if (!s) return 0;
  return Math.max(0, (s.a[4] + (s.b[4] - s.a[4]) * s.t) / 10);
}
// seconds (of real time) until this player's next action after a — a touch must be over before it
export function gapAfter(ctx, a) {
  const st = ctx.st, t = actTime(a), rate = Math.max(1, st.hz * (st.slow || 1));
  for (const b of ctx.actsBetween(t, t + 40)) if (b !== a && b[3] === a[3] && actTime(b) > t) return { gap: (actTime(b) - t) / rate, kick: KICKS.has(b[2]), dir: KICKS.has(b[2]) && (b[7] !== b[5] || b[8] !== b[6]) ? Math.atan2(b[7] - b[5], b[8] - b[6]) : null };
  return { gap: 9, kick: false, dir: null };
}

/**
 * true when the engine has this player more than 3 m from the ball at the moment he "plays" it — it takes some
 * restarts (corners above all) before the taker has arrived. A kick clip there would skate across the grass in a
 * shooting pose; without one he just keeps running to the ball.
 */
export function awayFromBall(p, a, ctx) {
  const me = posAt(ctx, p.i, actTime(a));
  return !!me && Math.hypot(a[ctx.A.X0] / 10 - me.x, a[ctx.A.Y0] / 10 - me.y) > 3;
}

/**
 * Remembers which clip was picked for an action, so reach() knows which contact a playing clip belongs to (the same
 * clip can also be an ordinary kick). Returns the clip. The modules call it for contact clips of their own too.
 */
export function planned(p, a, clip) {
  if (!clip) return clip;
  const m = p.touchPlans ||= new Map();
  m.set(a[0] + ':' + a[1] + ':' + a[2], clip);
  if (m.size > 16) m.delete(m.keys().next().value);
  return clip;
}

/**
 * The tackle. Standing or slow: a poke of the foot when the ball is close, a step in with the leg hooked across when it
 * is not. On the run: a stab at the ball in stride (V23: Stab, the kicking leg only, laid over his run in legs.js); the slide only at pace and from the front or the side — from
 * behind it is the foul itself, never a clean tackle.
 */
export function tackleClip(p, a, ctx) {
  const K = ctx.A, o = String(a[K.OUT] || ''), t = actTime(a), me = posAt(ctx, p.i, t);
  const v = speedAt(ctx, p.i, t) ?? 0, bx = a[K.X0] / 10, by = a[K.Y0] / 10;
  const d = me ? Math.hypot(bx - me.x, by - me.y) : 1;
  // the carrier (the opponent nearest the ball) and which way he runs: is the tackler behind him?
  let behind = false, cd = 3, c = -1;
  ctx.players().forEach((q, i) => { if (q.side === p.side || !q.holder.visible) return; const w = posAt(ctx, i, t); if (!w) return; const dd = Math.hypot(w.x - bx, w.y - by); if (dd < cd) { cd = dd; c = i; } });
  if (c >= 0 && me) {
    const c0 = posAt(ctx, c, t - 3), c1 = posAt(ctx, c, t);
    if (c0 && c1) { const hx = c1.x - c0.x, hy = c1.y - c0.y, hl = Math.hypot(hx, hy), rx = me.x - c1.x, ry = me.y - c1.y, rl = Math.hypot(rx, ry) || 1; behind = hl > 0.45 && (hx * rx + hy * ry) / (hl * rl) < -0.5; }
  }
  const h = hash(a[K.TICK] * 31 + p.i) % 100;
  let slide = false;
  if (v >= 3.4 && p.A.Slide_Tackle) slide = behind ? o === 'foul' && h < 60 : h < ({ 'won.out': 80, foul: 55, 'won.loose': 40, lost: 30, won: 15 }[o] ?? 25);
  if (slide) return planned(p, a, ['Slide_Tackle', 1.25, 'Tackle_Stand', 0.45]);
  if (v >= 1.1 && p.A.Stab) return ['Stab', 0.4, 'Poke', 0.45];  // (carried to the ball by his path, not by reach(): plantOffset in legs.js)
  if (p.A.Tackle_Stand && d > 1.0) return planned(p, a, ['Tackle_Stand', 0.45, 'Poke', 0.45]);
  return planned(p, a, ['Poke', 0.45, 'Kick_Soccerball', 0.45]);
}

/**
 * V22: when and where the ball is really at him. The engine stamps a touch with the moment the ball came within its
 * reach of the player (about a metre away) and moves it to the touch point by the end of that tick; the clip's contact
 * is timed on the ball's closest pass instead (a.vt, frame ticks; a.vb, field metres) — headers met thin air a metre
 * in front of the ball.
 */
export function touchMoment(p, a, ctx) {
  if (a.vt != null) return;
  const f = a[1] || 0;
  a.vt = actTime(a);
  const s0 = ctx.sample(a[0] - 1), s1 = ctx.sample(a[0]), me = posAt(ctx, p.i, a[0]);
  if (!s0 || !s1 || !me || s1.a[0] !== a[0]) return;
  // the ball as the frames (the picture) have it through this tick
  const x0 = s0.a[2] / 10, y0 = s0.a[3] / 10, dx = s1.a[2] / 10 - x0, dy = s1.a[3] / 10 - y0, L = dx * dx + dy * dy;
  const u = f >= 1 ? 1 : L > 1e-6 ? Math.max(f, Math.min(1, ((me.x - x0) * dx + (me.y - y0) * dy) / L)) : f;
  a.vt = a[0] - 1 + u; a.vb = { x: x0 + dx * u, y: y0 + dy * u };
}

/**
 * What the engine calls a header, by the height of the ball at the touch: a jump for a high ball (reach() lifts him the
 * rest), a standing header at head height, and below that it is not a header at all — a waist-high volley.
 * V23: on the run (v > 1.2) he takes off out of his stride (Header_Run); the whole Header_Jump, with its crouch, slid.
 */
export function headerClip(p, a, ctx) {
  touchMoment(p, a, ctx);
  // (V24: still running half a second before it: it is a header on the run too, the crouch of Header_Jump was skated)
  const t = a.vt, bz = ballHeightAt(ctx, t), v = Math.max(speedAt(ctx, p.i, t) ?? 0, 0.6 * (speedAt(ctx, p.i, t - 5) ?? 0));
  // V22: the engine gives a cross to a defender up to 3 m from where it comes down, and he does not move: what the
  // lunge of reach() cannot cover, the ball's picture covers — its path bends to his head (a.pull, field metres)
  if (a[2] === 'header' && !a.pull) {
    const me = posAt(ctx, p.i, t), b = a.vb;
    if (me && b) { const gx = b.x - me.x, gy = b.y - me.y, g = Math.hypot(gx, gy), k = g > 0.6 ? (g - 0.6) / g : 0; a.pull = { x: -gx * k, y: -gy * k }; }
  }
  // V22: the engine settles most crosses where they come down: its "header" (and the commentary's) happens with the
  // ball at knee height, and was shown as a kick. It is a header: the picture keeps the ball up to his head for it
  // (a.headAt, see headLift in stadium3d.js) and he jumps for a header at goal, or nods a knock-down standing
  if (a[2] === 'header' && bz < 1.5) {
    const o = String(a[ctx.A.OUT] || ''), jump = !/^(knock|corner|clear)$/.test(o) || v > 3;
    const clip = jump ? (v > 1.2 && p.A.Header_Run ? 'Header_Run' : 'Header_Jump') : v < 0.8 ? 'Header_Stand' : 'Header_Nod';
    a.headZ = bz; a.headAt = TOUCH[clip][1] * (p.model.scale.y / p.baseScale) - 0.11;
    return planned(p, a, [clip, clip === 'Header_Run' ? 0.57 : jump ? 1.1 : 0.9, 'Soccer_Header', 1.1]);
  }
  if (bz < 0.8) return v > 1.8 && p.A.Strike_Run ? ['Strike_Run', 0.8, 'Strike', 0.8] : ['Strike', 0.85, 'Kick_Soccerball', 0.45];
  if (bz < 1.3 && p.A.Volley) return planned(p, a, ['Volley', 0.9, 'Strike', 0.85]);
  if (bz < 1.8 && v < 4) return planned(p, a, [v < 0.8 ? 'Header_Stand' : 'Header_Nod', 0.9, 'Soccer_Header', 1.1]);
  return planned(p, a, v > 1.2 && p.A.Header_Run ? ['Header_Run', 0.57, 'Header_Jump', 1.1] : ['Header_Jump', 1.1, 'Soccer_Header', 1.1]);
}

/**
 * A first touch or an interception by a player who is (nearly) standing: head, chest, thigh or the inside of the foot,
 * by the height the ball arrives at. null when it is taken in stride (he is running), when the next kick is the touch
 * (one-touch play) or when there is no time for the clip before his next move.
 */
export function touchClip(p, a, ctx) {
  const K = ctx.A, st = ctx.st, t = actTime(a), o = String(a[K.OUT] || '');
  // test helper (window.__rfTouchWhy = {}): why a touch got its clip or none
  const why = (r, c) => { if (window.__rfTouchWhy) (window.__rfTouchWhy[a[0] + ':' + p.i] = r); return c; };
  if (o === 'gk') return null;
  touchMoment(p, a, ctx);                                        // V23: the foot meets the ball where it passes closest, not a metre away
  const v = speedAt(ctx, p.i, t) ?? 0, h = (a[K.APEX] || 0) / 10;
  const { gap, kick, dir } = gapAfter(ctx, a);
  openUp(p, a, ctx, t, dir);
  if (kick && gap < 0.55) return why('first-time', null);
  const ts = ctx.clamp((st.hz / 10) * (st.slow || 1) * 0.55, 1, 2), fits = d => gap > d / ts + 0.1;
  if (h > 1.5) return v < 2.2 && fits(0.7) ? why('head', planned(p, a, [v < 0.8 ? 'Header_Stand' : 'Header_Nod', 0.9, 'Chest', 1.0])) : why('high-run', null);
  // V23: the first touch on the grass is laid over the legs (anim3d/legs.js), so it works standing and on the run; on the run
  // with the foot on the side the ball comes from
  if (h <= 0.45 && v < 5.5) {
    if (!p.A.Recv_Foot || !fits(0.25)) return why('no-time', null);
    const b0 = ctx.sample(t - 4), b1 = ctx.sample(t), me = posAt(ctx, p.i, t), pm = posAt(ctx, p.i, t - 3);
    let left = false;
    if (v > 1 && b0 && b1 && me && pm) { const bx = b0.a[2] / 10 - me.x, by = b0.a[3] / 10 - me.y, mx = me.x - pm.x, my = me.y - pm.y; left = mx * -by + my * bx > 0.25 * Math.hypot(bx, by) * Math.hypot(mx, my); }
    return why('foot', planned(p, a, [left ? 'Recv_Foot_L' : 'Recv_Foot', 0.4, null, 0]));
  }
  if (v > 1.7) return why('stride', null);
  if (h > 1.05) return p.A.Chest && fits(0.8) ? why('chest', planned(p, a, ['Chest', 1.0, 'Knee_Ball', 0.8])) : why('no-time', null);
  if (h > 0.45) return p.A.Knee_Ball && fits(0.6) ? why('thigh', planned(p, a, ['Knee_Ball', 0.8, 'Recv_Foot', 0.75])) : why('no-time', null);
  return why('stride', null);
}

/**
 * V23: receiving on the half-turn: he does not wait square to the ball but opened towards where he will play it next (or
 * the goal he attacks), so the first touch already goes that way — unless a man stands tight on that side: then he
 * keeps his body between him and the ball. Read by steer() in legs.js (p.open: heading, until which tick).
 */
function openUp(p, a, ctx, t, next) {
  if (p.open && p.open.key === a[0]) return;
  const me = posAt(ctx, p.i, t), b = ctx.sample(t - 5); if (!me || !b) return;
  const bx = b.a[2] / 10 - me.x, by = b.a[3] / 10 - me.y; if (Math.hypot(bx, by) < 1.5) return;
  const own = ctx.players().find(q => q.gk && q.side === p.side), from = Math.atan2(bx, by), to = next ?? (own && own.pos.x > 0 ? -Math.PI / 2 : Math.PI / 2);
  let turn = Math.max(-1.25, Math.min(1.25, wrap(to - from))) * 0.8;
  const sx = me.x + Math.sin(from + turn * 1.6) * 1.5, sy = me.y + Math.cos(from + turn * 1.6) * 1.5;
  for (const q of ctx.players()) { if (q.side === p.side || !q.holder.visible) continue; const w = posAt(ctx, q.i, t); if (w && Math.hypot(w.x - sx, w.y - sy) < 1.6) { turn *= 0.2; break; } }
  p.open = { key: a[0], yaw: from + turn, from: t - 14, to: t + 1 };
}
/**
 * A standing touch gives way when the engine carries him off at pace — after the contact; before it he is still
 * arriving (the clip was picked for his speed at the touch). Call first in the module's locomotion.
 */
export function giveWay(p, real, ctx) {
  if (!(p.busy > 0) || !SOFT.has(p.cur)) return;
  const after = p.A[p.cur].time > (ctx.CONTACT[p.cur] ?? 0) + 0.15;
  if (real > (after ? 2.0 : 4.5)) p.busy = 0;
}

/**
 * Carries the body to the ball for the contact of a tackle, header or touch and brings it back afterwards.
 * Call every frame from the module's locomotion (before anything else moves the model).
 */
export function reach(p, ctx, dt) {
  const st = ctx.st, K = ctx.A, rate = Math.max(1, st.hz * (st.slow || 1));
  let r = p.reach;
  if (off() || st.paused || st.free) { if (r) { p.model.position.set(0, 0, 0); p.reach = null; } return; }
  if (p.busy > 0 && TOUCH[p.cur] && (!r || r.clip !== p.cur || st.playhead > r.t + rate * 0.5)) {
    // the action this clip was started for: his next (or only just past) contact with the ball
    const plans = p.touchPlans, keyOf = b => b[0] + ':' + b[1] + ':' + b[2];
    const a = plans && ctx.actsBetween(st.playhead, st.playhead + rate * 1.6).find(b => { const c = b[K.P] === p.i && plans.get(keyOf(b)); return c && (c[0] === p.cur || c[2] === p.cur); });
    const key = a && keyOf(a);
    if (a && (!r || r.key !== key)) {
      const lead = Math.max(0.12, ((a.vt ?? actTime(a)) - st.playhead) / rate);
      const tv = a.vt ?? actTime(a), v0 = a.vb || { x: a[K.X0] / 10, y: a[K.Y0] / 10 }, vb = a.pull ? { x: v0.x + a.pull.x, y: v0.y + a.pull.y } : v0;   // V22: the ball's closest pass (touchMoment), where the picture has it (a.pull)
      r = p.reach = { key, clip: p.cur, t: tv, lead: Math.min(lead, 0.45), w: r ? r.w : 0, x: r ? r.x : 0, y: r ? r.y : 0, z: r ? r.z : 0, bx: ctx.toX(vb.x), bz: ctx.toZ(vb.y), by: a.headAt ?? ballHeightAt(ctx, tv) };
    }
  }
  if (!r) return;
  const until = (r.t - st.playhead) / rate, live = p.cur === r.clip && p.busy > 0;
  if (live && until > -0.12) {
    // the gap between the ball and where the foot / head will be at the contact, with him where the engine has him then
    const T = TOUCH[r.clip], max = REACH_MAX[r.clip] || [0.6, 0], k = p.model.scale.y / p.baseScale;
    const at = posAt(ctx, p.i, r.t), px = at ? ctx.toX(at.x) : p.pos.x, pz = at ? ctx.toZ(at.y) : p.pos.z;
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    let ox = r.bx - (px + (T[0] * c + T[2] * s) * k), oz = r.bz - (pz + (-T[0] * s + T[2] * c) * k);
    const ol = Math.hypot(ox, oz); if (ol > max[0]) { ox *= max[0] / ol; oz *= max[0] / ol; }
    r.x = ox; r.z = oz; r.y = T[1] ? Math.max(0, Math.min(max[1], r.by + 0.11 - T[1] * k)) : 0;
    r.w = Math.max(r.w, Math.min(1, 1 - until / r.lead));
  } else r.w -= dt / 0.35;
  if (r.w <= 0) { p.model.position.set(0, 0, 0); p.reach = null; return; }
  // world offset -> the holder's own axes (it turns with his yaw)
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw), w = smooth(r.w);
  p.model.position.set((r.x * c - r.z * s) * w, r.y * w, (r.x * s + r.z * c) * w);
}

// ---------------------------------------------------------------- head
// The mixer overwrites the bones every frame, so the head turn is added right after the mixer's own update (and
// taken off before the next one: the mixer only writes a bone whose animated value changed).
function headRig(p, ctx) {
  if (p.headRig !== undefined) return p.headRig;
  let head = null, neck = null;
  p.model.traverse(o => { if (!o.isBone) return; if (!head && /Head$/.test(o.name)) head = o; if (!neck && /Neck$/.test(o.name)) neck = o; });
  if (!head || !p.mixer) return (p.headRig = null);
  const rig = p.headRig = { ang: 0, look: 0 };
  const up = p.mixer.update.bind(p.mixer), axis = new ctx.THREE.Vector3(0, 1, 0), q = new ctx.THREE.Quaternion();
  const baseH = new ctx.THREE.Quaternion(), baseN = new ctx.THREE.Quaternion(); let turned = false;
  p.mixer.update = dt => {
    if (turned) { head.quaternion.copy(baseH); if (neck) neck.quaternion.copy(baseN); turned = false; }
    const r = up(dt), ang = rig.ang;
    if (Math.abs(ang) > 1e-3) {
      baseH.copy(head.quaternion); if (neck) baseN.copy(neck.quaternion); turned = true;
      head.quaternion.multiply(q.setFromAxisAngle(axis, ang * 0.6)); if (neck) neck.quaternion.multiply(q.setFromAxisAngle(axis, ang * 0.4));
    }
    return r;
  };
  return rig;
}
/**
 * The head follows the ball while he runs or stands looking elsewhere (up to a glance over the shoulder), plus `extra`
 * radians of the module's own (a midfielder's scan). Not during a ball move, not on the ball.
 */
export function look(p, ctx, dt, extra = 0) {
  const rig = headRig(p, ctx); if (!rig) return;
  let want = 0;
  if (!off() && !(p.busy > 0) && !p.owner && !p.lock) {
    const b = ctx.ballPos(), dx = b.x - p.pos.x, dz = b.z - p.pos.z, d = Math.hypot(dx, dz);
    const a = wrap(Math.atan2(dx, dz) - p.yaw);
    // straight behind him he cannot see it: the head comes back instead of flipping from one shoulder to the other
    if (d > 2 && d < 55 && Math.abs(a) < 2.5) want = Math.max(-1.05, Math.min(1.05, a)) * (Math.abs(a) > 2.1 ? (2.5 - Math.abs(a)) / 0.4 : 1);
  }
  rig.look += (want - rig.look) * Math.min(1, dt * 5);
  rig.ang = off() ? extra : Math.max(-1.25, Math.min(1.25, rig.look + extra));
}

// ---------------------------------------------------------------- standing still, turning
/**
 * true while a standing player only drifts: the engine's positions come in decimetres, so a man holding his place
 * "moves" a step now and then — he stays in his stance until he has really left the spot.
 */
export function settled(p, real, standing) {
  if (!standing) { p.anchor = null; return false; }
  const s = p.anchor ||= { x: p.pos.x, z: p.pos.z };
  if (real < 0.15) { s.x = p.pos.x; s.z = p.pos.z; }
  return real < 0.9 && Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < 0.25;
}
/**
 * V22: a slide tackle plays to the end of its clip — it gets him back up itself. Its planned time ended with him still
 * on the grass, and when the engine was already running him off he popped onto his feet. true = still sliding
 * (the caller keeps the move going); quicker when he has to be off.
 */
export function finishSlide(p, real) {
  const a = p.cur === 'Slide_Tackle' && p.A.Slide_Tackle, left = a ? a.getClip().duration - 0.12 - a.time : 0;
  if (left <= 0.05) return false;
  const behind = p.mot ? Math.hypot(p.mot.ox, p.mot.oz) : 0;       // (V24: the match has left him well behind: up he jumps, or he is dragged after it on his knees)
  if (real > 1 || behind > 0.6) a.timeScale = Math.max(a.timeScale, behind > 2 ? 2.3 : 1.7);
  p.busy = left / a.timeScale;
  return true;
}
/**
 * V22: how fast and which way he really goes, for choosing the gait: over ±3 engine ticks of his frames. The frames are
 * decimetre positions at 10 Hz, so the frame-to-frame speed jumps by up to 1 m/s and the gait flickered with it
 * (walk-jog-walk, run-sprint-run: 40–60 clip changes per 1000 player-frames). The legs' pace still follows the body.
 */
export function gaitMotion(p, ctx, real) {
  const ph = ctx.st.playhead;
  if (p.gm && p.gm.ph === ph) return p.gm;
  let v = real, dir = Math.atan2(p.vel.x, p.vel.z);
  const a = ph == null || p.sp ? null : posAt(ctx, p.i, ph - 3), b = a && posAt(ctx, p.i, ph + 3);
  if (a && b) { const dx = b.x - a.x, dy = b.y - a.y, w = Math.hypot(dx, dy) / 0.6; if (Math.abs(w - real) < 2.5) { v = w; if (w > 0.4) dir = Math.atan2(dx, dy); } }
  return (p.gm = { ph, v, dir });
}
const G_LO = { Walk2: 0, Jog_Forward: 1.85, Run: 3.3, Sprint: 4.9, Dribble: 0 }, G_HI = { Walk2: 1.85, Jog_Forward: 3.3, Run: 4.9, Sprint: 99, Dribble: 4.75 };
/** V22: walk · jog · run · sprint (on the ball: dribble · sprint) for speed v: a gait is left only when the speed is clearly out of its range, and not within 0.8 s of taking it unless it is far out. */
export function pickGait(p, v, dt, owner) {
  const cur = p.cur, want = owner ? (v < 4.75 ? 'Dribble' : 'Sprint') : v < 1.85 ? 'Walk2' : v < 3.3 ? 'Jog_Forward' : v < 4.9 ? 'Run' : 'Sprint';
  if (p.gaitCur !== cur) { p.gaitCur = cur; p.gaitT = 0; }
  p.gaitT += dt;
  if (want !== cur && G_LO[cur] != null && !(owner && cur !== 'Dribble' && cur !== 'Sprint') && !(!owner && cur === 'Dribble')) {
    const out = v < G_LO[cur] ? G_LO[cur] - v : v - G_HI[cur];
    if (out < 0.45 || (p.gaitT < 0.8 && out < 1.2)) return cur;
  }
  return want;
}
/** One frame of turning towards yaw: eased (k) and never faster than a body can turn (rad/s on screen). */
export function turnStep(p, yaw, k, dt, max = 8) {
  p.yawWant = yaw;                                               // V23: read by the shared legs (stadium3d.js locomoteOutfield)
  // V24: a header, a slide or a block on the run turns him only as far from his run as hips and shoulders go
  const mo = p.legs && p.busy > 0 && !p.sp && p.mot, v = mo ? Math.hypot(mo.vx, mo.vz) : 0;
  if (v > 1.8) { const run = Math.atan2(mo.vx, mo.vz), lim = Math.PI - (Math.PI - 0.95) * smooth((v - 1.8) / 1.7); yaw = run + Math.max(-lim, Math.min(lim, wrap(yaw - run))); }
  const d = wrap(yaw - p.yaw) * Math.min(1, dt * k), m = max * dt;
  p.yaw += Math.max(-m, Math.min(m, d));
}

// ---------------------------------------------------------------- V22: set pieces
// A corner, free kick, kick-off or penalty gets its routine (picture only, like reach(): the engine's place for him does
// not change, and he is back on it after the kick). The engine often keeps the taker a few metres away and plays the
// ball the tick he runs onto it; the picture knows the kick ~2 s ahead, so here he sets off earlier: he goes to a spot
// a few steps behind the ball, stands, runs up and strikes it planted. When there is no time for that (he comes from
// far away) there is no routine and the kick is played in stride.
const SP_RS = new Set(['corner', 'fk', 'kickoff', 'pen']);
const SP_GO = 6.5, SP_RUN = 3.2, SP_BACK = 2.5;                // m/s: getting to the run-up spot, the run-up itself, stepping back off the ball
/** Where a man kicking from F towards dir is at second t of his clip (contact at c): some clips carry him through the ball. */
const _th = [0, 0];
function through(F, dir, name, t, c, k) {
  travelled(name, t, c, _th); const S = Math.sin(dir), C = Math.cos(dir);
  return { x: F.x + (_th[0] * S + _th[1] * C) * k, z: F.z + (_th[0] * C - _th[1] * S) * k };
}
export function setPiece(p, m, ctx) {
  const st = ctx.st, K = ctx.A, ph = st.playhead, rate = Math.max(1, st.hz * (st.slow || 1)), dt = m.dt, gr = m.rate;
  if (off() || st.paused || st.free || ph == null) { p.sp = null; return false; }
  let r = p.sp;
  if (r && (ph < r.seen - 1 || ph > r.t + rate * 2 || !p.holder.visible)) r = p.sp = null;   // a replay, a jump in the picture
  if (!r) {
    for (const a of ctx.actsBetween(ph + rate * 0.5, ph + rate * 2.1)) {
      if (a[K.P] !== p.i) continue;
      const rs = a[K.RS], T = actTime(a), key = a[0] + ':' + a[2];
      if (!SP_RS.has(rs) || !KICKS.has(a[K.KIND]) || p.spSeen === key) break;
      const until = (T - ph) / rate;
      const tied = p.busy > 0 && !LEGS.has(p.cur);                // a kick, a fall (a stop or a turn of his run does not count)
      if (tied && until > 1.3) break;                             // still getting up from the foul: looked at again
      p.spSeen = key;
      const at = posAt(ctx, p.i, T), bx = a[K.X0] / 10, by = a[K.Y0] / 10, dx = a[K.X1] / 10 - bx, dy = a[K.Y1] / 10 - by;
      if (!at || tied || Math.hypot(at.x - bx, at.y - by) > 1.6 || Math.hypot(dx, dy) < 1) break;
      const dir = Math.atan2(dx, dy), pen = rs === 'pen', short = !pen && (rs === 'kickoff' || a[K.KIND] === 'pass' || a[K.KIND] === 'through');
      // where he stands for the kicking foot to meet the ball [to his left, forward], and the run-up behind that
      // (the right foot at the clips' contact times, measured on the bones: Penalty_Kick / Penalty_B, Soccer_Pass, Strike)
      const tc = pen ? (ctx.roleOf(p) === 'A' && a[0] % 2 ? [-0.5, 0.63] : [-0.4, 0.25]) : short ? [-0.29, 0.2] : [-0.25, 0.35], k = p.model.scale.y / p.baseScale, c = Math.cos(dir), s = Math.sin(dir);
      const B = { x: ctx.toX(bx), z: ctx.toZ(by) }, F = { x: B.x - (tc[0] * c + tc[1] * s) * k, z: B.z - (-tc[0] * s + tc[1] * c) * k };
      const ts = ctx.clamp((st.hz / 10) * (st.slow || 1) * 0.55, 1, 2), contact = pen ? 0.74 : short ? 0.46 : 0.42, lead = contact / ts;
      // V23: the big kicks were made running up: the last steps are inside the clip, so the run-up ends that much earlier (G)
      const G = through(F, dir, pen ? 'Penalty_Kick' : short ? 'Soccer_Pass' : 'Strike', 0, contact, k);
      const dF = Math.hypot(p.pos.x - F.x, p.pos.z - F.z);
      if (typeof window !== 'undefined' && window.__rfSP) window.__rfSP.push([rs, +until.toFixed(2), +dF.toFixed(1), dF / (SP_GO * gr) + 0.15 > until - lead ? 'far' : 'ok']);   // test hook
      if (dF / (SP_GO * gr) + 0.15 > until - lead) break;        // too far to be set in time: in stride
      // the run-up: three steps (more for a penalty, one for a short pass), fewer when time is short; a right-footer
      // comes at the ball from a little to the left
      const far = Math.max(0, dF - 1) / (SP_GO * gr);
      let run = Math.max(0.9, Math.min(pen ? 3.2 : short ? 1.3 : 2.4, (until - lead - far - 0.15) * SP_RUN * gr));
      if (dF < 1.2) run = Math.max(0.9, Math.min(run, (until - lead - 0.3) * gr / (1 / SP_BACK + 1 / SP_RUN)));   // on the ball already: he has to step back first
      // ...unless an official stands there (the assistant at the corner flag): then from the other side
      let S0 = null;
      for (const da of short ? [-0.15, 0.15] : [-0.4, 0.4, -0.95, 0.95]) {
        const q = { x: G.x - Math.sin(dir + da) * run, z: G.z - Math.cos(dir + da) * run };
        if (!S0) S0 = q;
        if (!(st.officials || []).some(o => Math.hypot(o.pos.x - q.x, o.pos.z - q.z) < 1.4)) { S0 = q; break; }
      }
      p.busy = 0; p.lock = null;
      r = p.sp = { t: T, dir, B, F, G, k, S0, lead, contact, pos: { x: p.pos.x, z: p.pos.z }, phase: 0, seen: ph, v: m.real };
      break;
    }
    if (!r) return false;
  }
  r.seen = Math.max(r.seen, ph);
  const until = (r.t - ph) / rate, left = until - r.lead;
  const kick = p.busy > 0 && until > -0.4 && until < r.lead + 0.05 && ctx.CONTACT[p.cur] != null && !LEGS.has(p.cur);
  const dF = Math.hypot(r.pos.x - r.G.x, r.pos.z - r.G.z), dS = Math.hypot(r.pos.x - r.S0.x, r.pos.z - r.S0.z), runL = Math.hypot(r.S0.x - r.G.x, r.S0.z - r.G.z);
  const go = dF < runL ? SP_BACK : SP_GO;                        // stepping back from the ball is slower than running to the spot
  let tgt, ws;                                                    // where the picture takes him now, how fast (m per real second)
  if (kick) { tgt = through(r.F, r.dir, p.cur, p.A[p.cur].time, ctx.CONTACT[p.cur], r.k); ws = 6 * gr; }   // V23: he goes through the ball as the clip does
  else if (until < 0) { tgt = p.pos; ws = (p.busy > 0 ? 0.5 : Math.max(m.real + 2, 3.5)) * gr; }   // back onto the engine's place once the kick has played
  else if (r.phase === 1 || left <= dF / (SP_RUN * gr) || (dS > 0.3 && dS / (go * gr) + runL / (SP_RUN * gr) > left)) {
    r.phase = 1; tgt = r.G; ws = left > 0.01 ? Math.min(7.5 * gr, dF / left) : 7.5 * gr;
  } else {
    // to the run-up spot, in time to stand there half a second; eases onto it
    const spare = left - runL / (SP_RUN * gr) - 0.5;
    tgt = r.S0; ws = Math.min(ctx.clamp(dS / Math.max(0.15, spare) / gr, Math.min(2.2, go), go), 1.0 + dS * 2.5) * gr;
  }
  const ox = tgt.x - r.pos.x, oz = tgt.z - r.pos.z, od = Math.hypot(ox, oz), step = Math.min(od, ws * dt);
  if (od > 1e-4) { r.pos.x += ox / od * step; r.pos.z += oz / od * step; }
  if (until < 0 && !kick && (od < 0.08 || until < -1.5 || !(p.busy > 0))) { p.sp = null; if (p.mot) { const o = p.mot; o.ox = r.pos.x - o.tx; o.oz = r.pos.z - o.tz; o.x = r.pos.x; o.z = r.pos.z; o.s = 0; o.held = false; } p.holder.position.set(r.pos.x, 0, r.pos.z); return false; }   // (V23: what is left to his place is walked off, see motion(); V24: from the moment the kick is over: he turns and runs back into play)
  p.holder.position.set(r.pos.x, 0, r.pos.z);
  r.vx = od > 1e-4 && dt > 0 ? ox / od * step / dt / gr : 0; r.vz = od > 1e-4 && dt > 0 ? oz / od * step / dt / gr : 0;   // V23: for the legs (m/s of match time)
  const wsp = dt > 0 ? step / dt : 0; r.v += (wsp / gr - r.v) * Math.min(1, dt * 12);
  if (p.busy > 0) return false;                                   // the kick itself: the module's own rules (it faces the target)
  const real = r.v, toBall = Math.atan2(r.B.x - r.pos.x, r.B.z - r.pos.z);
  if (real < 0.3 || od < 0.03) {
    turnStep(p, r.phase === 1 || Math.hypot(r.B.x - r.pos.x, r.B.z - r.pos.z) < 0.9 ? r.dir : toBall, 6, dt);
    ctx.play(p, 'Breathing_Idle', 0.3);
  } else {
    const mv = Math.atan2(ox, oz), back = Math.cos(mv - toBall) < -0.3 && real < 2.8 && until >= 0;
    turnStep(p, back ? mv + Math.PI : mv, 10, dt, 10);
    ctx.play(p, 'Jog_Forward', 0.2);                             // (V23: on his legs; the mix in legs.js picks the gait)
  }
  p.holder.rotation.y = p.yaw; p.lastReal = real; p.mode = 'fwd';
  return true;
}

// ---------------------------------------------------------------- V22: gestures on the move
// After a goal, a miss or a whistle the engine keeps everybody running (back for the kick-off, after the ball), and a
// standing reaction clip cannot play on a running body: it was dropped, so hardly anybody reacted. A gesture is the
// upper body of such a clip (spine, head, arms) laid over whatever the legs are doing: arms up on the run, hands to
// the head while he jogs back.
const UPPER = /(Spine|Neck|Head|Shoulder|Arm|Hand)/;
const GEST = { G_ArmsUp: ['Victory', 0.55, 2.4], G_Cheer: ['Cheer', 0.2, 2.0], G_Fist: ['FistPump', 0.2, 1.7], G_HandsHead: ['Defeated', 1.1, 2.5],
  G_Rue: ['Disappointed', 1.1, 2.0], G_What: ['Disappointed', 0.45, 1.6], G_Shock: ['Surprised', 0.5, 1.9] };
const LEGS = new Set(['Walk2', 'Jog_Forward', 'Run', 'Sprint', 'Dribble', 'Jog_Backward', 'Strafe_Left', 'Strafe_Right', 'Strafe_Walk_L', 'Strafe_Walk_R',
  'Jog_Diag_FL', 'Jog_Diag_FR', 'Jog_Diag_BL', 'Jog_Diag_BR', 'Breathing_Idle', 'D_Stance', 'Soccer_Idle', 'Run_Turn_180', 'Sprint_Turn', 'Turn_L90', 'Turn_R90', 'Run_Stop', 'Idle_Sprint']);
const gclips = {};
/**
 * V23: no clip in the library puts the hands on the head ("Defeated" only drops it): the arms of this gesture are worked
 * out once on the skeleton itself, both elbows out to the sides and the hands on top of the head.
 */
function handsOnHead(p, ctx, clip) {
  const T = ctx.THREE, bone = n => p.model.getObjectByName('mixamorig5' + n), V = () => new T.Vector3(), at = o => o.getWorldPosition(V());
  const arms = [['Left', 1], ['Right', -1]].map(([n, s]) => ({ s, arm: bone(n + 'Arm'), fore: bone(n + 'ForeArm'), hand: bone(n + 'Hand') })), head = bone('Head');
  if (!head || arms.some(a => !a.arm || !a.fore || !a.hand)) return clip;
  const tracks = clip.tracks.map(t => ({ t, b: p.model.getObjectByName(t.name.split('.')[0]) })).filter(x => x.b), keep = tracks.map(x => x.b.quaternion.clone());
  for (const { t, b } of tracks) b.quaternion.fromArray(t.createInterpolant().evaluate(clip.duration / 2));
  p.holder.updateMatrixWorld(true);
  const up = new T.Vector3(0, 1, 0), fwd = new T.Vector3(Math.sin(p.holder.rotation.y), 0, Math.cos(p.holder.rotation.y)), left = V().crossVectors(up, fwd), made = [];
  const aim = (b, child, to) => {                                 // turns bone b so that its child lies towards `to`
    const o = at(b), q = new T.Quaternion().setFromUnitVectors(at(child).sub(o).normalize(), to.clone().sub(o).normalize());
    b.quaternion.copy(b.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(q.multiply(b.getWorldQuaternion(new T.Quaternion()))));
    b.updateMatrixWorld(true); made.push([b.name, b.quaternion.toArray()]);
  };
  for (const a of arms) {
    const S = at(a.arm), E = at(a.fore), la = E.distanceTo(S), lb = at(a.hand).distanceTo(E);
    const goal = at(head).addScaledVector(left, a.s * 0.11).addScaledVector(up, 0.15).addScaledVector(fwd, 0.01), line = goal.clone().sub(S), d = Math.min(line.length(), (la + lb) * 0.98); line.normalize();
    const along = (la * la - lb * lb + d * d) / (2 * d), side = Math.sqrt(Math.max(0, la * la - along * along));
    const pole = left.clone().multiplyScalar(a.s).addScaledVector(fwd, 0.45); pole.addScaledVector(line, -pole.dot(line)).normalize();
    aim(a.arm, a.fore, S.clone().addScaledVector(line, along).addScaledVector(pole, side)); aim(a.fore, a.hand, goal);
  }
  tracks.forEach((x, k) => x.b.quaternion.copy(keep[k])); p.holder.updateMatrixWorld(true);
  const names = new Set(made.map(m => m[0] + '.quaternion'));
  return new T.AnimationClip(clip.name, clip.duration, clip.tracks.filter(t => !names.has(t.name)).concat(made.map(([n, q]) => new T.QuaternionKeyframeTrack(n + '.quaternion', [0, clip.duration], [...q, ...q]))));
}
/** Starts a gesture (see GEST) after `delay` seconds — or once the shot he is still swinging through is over. */
export function gesture(p, ctx, name, delay = 0) {
  const g = GEST[name], src = g && p.A[g[0]];
  if (!src || !p.mixer || off()) return false;
  const T = ctx.THREE;
  let clip = gclips[name];
  if (!clip) {
    const c = T.AnimationUtils.subclip(src.getClip(), name, Math.round(g[1] * 30), Math.round(g[2] * 30), 30);
    clip = gclips[name] = new T.AnimationClip(name, c.duration, c.tracks.filter(t => UPPER.test(t.name) && /\.quaternion$/.test(t.name)));
    if (name === 'G_HandsHead') clip = gclips[name] = handsOnHead(p, ctx, clip);
  }
  if (p.gest) p.gest.act.stop();
  const act = p.mixer.clipAction(clip);
  act.setLoop(T.LoopOnce, 1); act.clampWhenFinished = true; act.reset(); act.setEffectiveWeight(0); act.play(); act.paused = true;
  p.gest = { act, t: -delay, dur: clip.duration, name };
  if (typeof window !== 'undefined' && window.__rfGest) window.__rfGest.push([p.i, name, +ctx.st.playhead.toFixed(1), p.cur]);   // test hook
  return true;
}
/** Every frame: fades the gesture in and out over the legs' clip; a kick, a tackle or a fall ends it at once. */
// (g.act.paused = not begun yet)
export function gestureStep(p, dt) {
  const g = p.gest; if (!g) return;
  g.t += dt;
  const other = p.busy > 0 && !LEGS.has(p.cur);                  // a kick, a tackle, a fall
  if (other && g.act.paused && g.t >= 0) { g.t = 0; g.wait = (g.wait || 0) + dt; if (g.wait < 1.6) return; }   // waits for his follow-through
  if (other && !g.act.paused) g.dur = Math.min(g.dur, g.t + 0.15);
  if (g.t >= g.dur || g.wait >= 1.6 || !p.holder.visible) { g.act.stop(); p.gest = null; return; }
  if (g.t < 0) return;
  g.act.paused = false;
  // well above the legs' clip (weight 1): the arms are the gesture's, not half a run
  g.act.setEffectiveWeight(6 * smooth(g.t / 0.25) * smooth((g.dur - g.t) / 0.3));
}
