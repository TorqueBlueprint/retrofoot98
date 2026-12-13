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

const actTime = a => a[0] - 1 + (a[1] || 0);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
export const hash = n => { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); return (n ^ (n >>> 15)) >>> 0; };
const IDX0 = 8;
const off = () => typeof window !== 'undefined' && window.__rfOutfieldOff;

// clips cut out of the libraries (seconds in the source clip; contact from the start of the cut)
const DERIVED = {
  Tackle_Stand: { src: 'Tackle_A', from: 0.33, to: 0.8, contact: 0.33 },     // standing tackle: a step and the leg hooked across, cut before he falls
  Poke: { src: 'Kick_B', from: 0, to: 0.5, contact: 0.25 },                  // a poke at the ball (the toe is furthest out at 0.25 s)
  Recv_Foot: { src: 'Receive_Soccer', from: 0.13, to: 1.0, contact: 0.3 },   // first touch on the ground: the inside of the foot cushions the pass
  Chest: { src: 'Header_A', from: 0.25, to: 1.45, contact: 0.5 },            // ball at chest height: leans back and takes it on the chest
  Volley: { src: 'Strike', from: 0, to: 1.3, contact: 0.55 },                // the same swing met later, with the foot a metre up: a waist-high ball
  Header_Nod: { src: 'Header_Stand', from: 0, to: 1.43, contact: 0.5 }       // the standing header for a player still drifting (Header_Stand itself is cancelled as soon as he moves)
};
// where the part that meets the ball is at the clip's contact: [to his left, up, forward] in metres on a 1.8 m player
// (measured on the bones). up = 0: a ball on the grass.
const TOUCH = {
  Poke: [-0.22, 0, 0.66], D_Poke: [-0.22, 0, 0.66], Tackle_Stand: [0.26, 0, 0.95], Slide_Tackle: [0.12, 0, 1.0], Pass_Run: [-0.1, 0, 0.75],
  Header_Stand: [0, 1.66, 0.17], Header_Nod: [0, 1.66, 0.17], Header_Jump: [0.03, 2.03, 0.15], Soccer_Header: [0.03, 2.03, 0.15], D_HeadLate: [0.03, 2.03, 0.15],
  Chest: [0, 1.28, 0.05], Knee_Ball: [0.17, 0.88, 0.32], Recv_Foot: [-0.18, 0, 0.62], Receive_Ball: [0.28, 0, 0.25], D_Block: [-0.1, 0.45, 0.4], Volley: [0.05, 1.07, 1.03]
};
// how far the body may be carried to the ball [along the grass, upwards] (m)
const REACH_MAX = { Slide_Tackle: [0.9, 0], Tackle_Stand: [1.1, 0], Poke: [0.8, 0], D_Poke: [0.8, 0], Pass_Run: [0.8, 0],
  Header_Jump: [0.8, 0.55], Soccer_Header: [0.8, 0.55], D_HeadLate: [0.8, 0.55], Header_Stand: [0.7, 0.12], Header_Nod: [0.7, 0.12] };
// standing touches: they give way as soon as the engine carries him off (no skating in a trap pose)
const SOFT = new Set(['Recv_Foot', 'Chest', 'Knee_Ball', 'Header_Nod']);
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
  for (const b of ctx.actsBetween(t, t + 40)) if (b !== a && b[3] === a[3] && actTime(b) > t) return { gap: (actTime(b) - t) / rate, kick: KICKS.has(b[2]) };
  return { gap: 9, kick: false };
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
 * is not. On the run: a stab at the ball in stride; the slide only at pace and from the front or the side — from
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
  if (v >= 2.6 && p.A.Pass_Run) return planned(p, a, ['Pass_Run', 0.55, 'Poke', 0.45]);
  if (p.A.Tackle_Stand && (d > 1.0 || (v > 1.6 && h % 2 === 0))) return planned(p, a, ['Tackle_Stand', 0.45, 'Poke', 0.45]);
  return planned(p, a, ['Poke', 0.45, 'Kick_Soccerball', 0.45]);
}

/**
 * What the engine calls a header, by the height of the ball at the touch: a jump for a high ball (reach() lifts him the
 * rest), a standing header at head height, and below that it is not a header at all — a waist-high volley.
 * late = true: the short take-off for a player arriving on the run (defenders).
 */
export function headerClip(p, a, ctx, late) {
  const t = actTime(a), bz = ballHeightAt(ctx, t), v = speedAt(ctx, p.i, t) ?? 0;
  if (bz < 0.8) return v > 1.8 && p.A.Strike_Run ? ['Strike_Run', 0.8, 'Strike', 0.8] : ['Strike', 0.85, 'Kick_Soccerball', 0.45];
  if (bz < 1.3 && p.A.Volley) return planned(p, a, ['Volley', 0.9, 'Strike', 0.85]);
  if (bz < 1.8 && v < 4) return planned(p, a, [v < 0.8 ? 'Header_Stand' : 'Header_Nod', 0.9, 'Soccer_Header', 1.1]);
  return planned(p, a, late && v > 2.0 && p.A.D_HeadLate ? ['D_HeadLate', 1.1, 'Header_Jump', 1.1] : ['Header_Jump', 1.1, 'Soccer_Header', 1.1]);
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
  const v = speedAt(ctx, p.i, t) ?? 0, h = (a[K.APEX] || 0) / 10;
  const { gap, kick } = gapAfter(ctx, a);
  if (kick && gap < 0.55) return why('first-time', null);
  const ts = ctx.clamp((st.hz / 10) * (st.slow || 1) * 0.55, 1, 2), fits = d => gap > d / ts + 0.1;
  if (h > 1.5) return v < 2.2 && fits(0.7) ? why('head', planned(p, a, [v < 0.8 ? 'Header_Stand' : 'Header_Nod', 0.9, 'Chest', 1.0])) : why('high-run', null);
  if (v > 1.7) return why('stride', null);
  if (h > 1.05) return p.A.Chest && fits(0.8) ? why('chest', planned(p, a, ['Chest', 1.0, 'Knee_Ball', 0.8])) : why('no-time', null);
  if (h > 0.45) return p.A.Knee_Ball && fits(0.6) ? why('thigh', planned(p, a, ['Knee_Ball', 0.8, 'Recv_Foot', 0.75])) : why('no-time', null);
  return p.A.Recv_Foot && fits(0.5) ? why('foot', planned(p, a, ['Recv_Foot', 0.75, null, 0])) : why('no-time', null);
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
      const lead = Math.max(0.12, (actTime(a) - st.playhead) / rate);
      r = p.reach = { key, clip: p.cur, t: actTime(a), lead: Math.min(lead, 0.45), w: r ? r.w : 0, x: r ? r.x : 0, y: r ? r.y : 0, z: r ? r.z : 0, bx: ctx.toX(a[K.X0] / 10), bz: ctx.toZ(a[K.Y0] / 10), by: ballHeightAt(ctx, actTime(a)) };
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
const GAITS = new Set(['Walk2', 'Jog_Forward', 'Run', 'Sprint']);
/**
 * The gait to play when the speed asks for `name`: a change has to last a moment. Near a threshold the speed flickers
 * (more so at 2×) and so did walk-jog-walk within a quarter of a second.
 */
export function steadyGait(p, name, real, dt) {
  if (p.gaitCur !== p.cur) { p.gaitCur = p.cur; p.gaitT = 0; p.gaitV = real; }   // the clip changed (here or elsewhere) since the last frame
  p.gaitT += dt;
  if (name !== p.cur && GAITS.has(p.cur) && GAITS.has(name) && p.gaitT < 0.35 && Math.abs(real - p.gaitV) < 1.0) return p.cur;
  return name;
}
/** One frame of turning towards yaw: eased (k) and never faster than a body can turn (rad/s on screen). */
export function turnStep(p, yaw, k, dt, max = 8) {
  const d = wrap(yaw - p.yaw) * Math.min(1, dt * k), m = max * dt;
  p.yaw += Math.max(-m, Math.min(m, d));
}
