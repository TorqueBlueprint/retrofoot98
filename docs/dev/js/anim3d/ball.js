// V23: where the ball is drawn (picture only: the engine's ball is never touched).
//  · dribbleBall(): at the feet of an outfield player. The engine carries the ball 0.55 m in front of him on every tick,
//    which on screen is a ball glued to the shins that slides sideways when he turns. Here it goes from touch to touch:
//    a foot (in the running clip's own rhythm) sends it ahead in a straight line, it slows down and he catches it up.
//    The path of the player is known ~2 s ahead, so every touch ends exactly where his foot will be;
//  · deadBall(): the engine moves a dead ball to its restart spot in one tick. A ball that is close is tossed or rolled
//    back to the spot; one that is far away stays where it is (a second, "stray" ball) and a new one comes in from the
//    ball boy behind the nearest boards; after a goal it stays in the net and a new one is on the centre spot. The ball
//    itself (what the camera and the players look at) glides unseen from one to the other, so nobody's view jumps;
//  · spinBall(): rolls it at its own speed on the grass and keeps the kick's spin in the air.
// Test hook: window.__rfBall = [] collects what deadBall() did: [step tick, kind, metres, ticks].

const W = 105, H = 68, IDX0 = 8, SCALE = 1.35, R = 0.11 * SCALE, GOAL_HALF = 3.66;
/** Radius of the ball as drawn (updateCamera draws it 1.35 times its size): lower than this and it sinks into the grass. */
export const BALL_R = R;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const actTime = a => a[0] - 1 + (a[1] || 0);

/** Height as drawn: a shot smashed over from a metre out climbs to 70 m in the engine (its rise is worked out from the time to the goal line); here it tops out at 12 m. */
export const drawnHeight = z => z <= 6 ? Math.max(0, z) : 6 + 6 * (1 - Math.exp((6 - z) / 6));

// ---------------------------------------------------------------- at the dribbler's feet
// when each foot is furthest forward, in strides of the shared legs (legs.js: 0 = left foot under the body); [phase, foot: -1 right, +1 left]
const FEET = [[0.27, -1], [0.77, 1]];
const AHEAD = 0.62, SIDE = 0.09;                                  // the ball at the touching foot: in front of him, to that foot's side (m)
const MIN_BODY = 0.42;                                            // never closer than this to the middle of his body: not through the legs

/** The player's place and heading at tick t (world metres, from the frames). */
function runnerAt(ctx, i, t, yaw) {
  const L = (s, k) => (s.a[k] + (s.b[k] - s.a[k]) * s.t) / 10, kx = IDX0 + 2 * i;
  const s = ctx.sample(t), s0 = ctx.sample(t - 2), s1 = ctx.sample(t + 1);
  const x = ctx.toX(L(s, kx)), z = ctx.toZ(L(s, kx + 1)), dx = L(s1, kx) - L(s0, kx), dz = L(s1, kx + 1) - L(s0, kx + 1), v = Math.hypot(dx, dz) / 0.3;
  return { x, z, v, yaw: v > 0.8 ? Math.atan2(dx, dz) : yaw };
}
/** Ticks until his next touch and the foot that makes it. */
function nextTouch(p, v) {
  const L = p.legs; if (!L || !(L.cad > 0.4) || v < 0.8) return { T: 5, foot: -1 };
  // at a walk nearly every step, at a run once a stride with the better foot, at full pace every other stride
  const min = v < 2 ? 3.5 : v < 4.7 ? 4.2 : 6.5, u = L.ph % 1;
  let best = null;
  for (let n = 0; n < 5; n++) for (const [ph, foot] of FEET) {
    const T = (ph - u + n) / L.cad * 10; if (T < min || (v >= 2 && foot > 0)) continue;
    if (!best || T < best.T) best = { T, foot };
  }
  return best && best.T < 14 ? best : { T: Math.max(min, 5), foot: -1 };
}
// The picture can have him metres behind the engine's place (he was still getting up when it ran him on): the ball stays with
// the man on the screen, and joins the engine's path in the moments after he has kicked it (D.rel).
const joinLeft = (D, ph) => D.rel && ph >= D.rel.t && ph < D.rel.t + 8 ? (1 - (ph - D.rel.t) / 8) ** 2 : 0;
export function afterKick(D, pos, ph) { const k = joinLeft(D, ph); if (k) { pos.x += D.rel.x * k; pos.z += D.rel.z * k; } }
/** Places `pos` (world, y = centre of the ball) while player p has the ball between frames a and b. */
export function dribbleBall(ctx, D, p, pos, a, b, lo) {
  const st = ctx.st, ph = st.playhead, i = p.i, fs = st.frames;
  const engine = f => ({ x: ctx.toX(f[2] / 10), z: ctx.toZ(f[3] / 10) });
  const now = runnerAt(ctx, i, ph, p.yaw), ol = Math.hypot(p.pos.x - now.x, p.pos.z - now.z), ok = clamp((ol - 0.5) / 0.5, 0, 1) * Math.min(1, 5 / (ol || 1)), O = { x: (p.pos.x - now.x) * ok, z: (p.pos.z - now.z) * ok };
  let s = D.seg;
  if (!s || s.i !== i || ph < s.t0 - 0.01 || ph > s.t1 + 6) {
    s = null;
    if (a[5] !== i) {                                              // the tick he gets it: first the ball reaches the foot (chest, thigh) that meets it
      const c = st.acts.find(q => q[0] === b[0] && q[3] === i && (q[2] === 'ctrl' || q[2] === 'int')), out = releaseTick(fs, lo, i, 3);
      const P0 = engine(a), left = joinLeft(D, ph), h = c ? (c[ctx.A.APEX] || 0) / 10 : 0;
      if (left) { P0.x += D.rel.x * left; P0.z += D.rel.z * left; }
      if (out) s = { i, t0: a[0], t1: Math.max(b[0], out[0]), P0, P1: engine(out), k: 0, h0: a[4] / 10, h1: 0 };
      else if (c) s = { i, t0: a[0], t1: b[0], P0, P1: { x: ctx.toX(c[ctx.A.X0] / 10), z: ctx.toZ(c[ctx.A.Y0] / 10) }, k: 0, h0: a[4] / 10, h1: h, drop: h };
      else s = { i, t0: a[0], t1: b[0], P0, P1: engine(b), k: 0, h0: a[4] / 10, h1: 0 };
    } else s = { i, t0: ph - 0.001, t1: ph, P0: { x: pos.x, z: pos.z }, P1: { x: pos.x, z: pos.z }, k: 0, h0: 0, h1: 0 };
  }
  for (let n = 0; n < 6 && ph >= s.t1; n++) {
    const t0 = s.t1, P0 = s.P1, me = runnerAt(ctx, i, t0, p.yaw), out = releaseTick(fs, lo, i, 16), drop = s.drop || 0;
    let { T, foot } = nextTouch(p, me.v);
    if (drop > 0.4) T = Math.max(T, Math.sqrt(2 * drop / 9.8) * 10);
    let to = runnerAt(ctx, i, t0 + T, p.yaw);
    if (Math.hypot(to.x - me.x, to.z - me.z) > 1.2 * T + 2) to = me;   // half-time: the frames after a cut are another place
    // a sharp change of direction: a shorter touch, so the ball goes round with him
    if (Math.abs(wrap(to.yaw - me.yaw)) > 0.6 && T > 5) { T = 4; to = runnerAt(ctx, i, t0 + T, p.yaw); }
    if (out && out[0] <= t0 + T + 2.5) {                      // his pass or shot (or a tackle) comes first: there the ball is the engine's
      const t1 = Math.max(out[0], t0 + 0.01);
      const E = engine(out); D.rel = ok ? { t: out[0], x: O.x * 0.85, z: O.z * 0.85 } : null;
      if (ok) { E.x += D.rel.x; E.z += D.rel.z; }
      s = { i, t0, t1, P0, P1: E, k: Math.min(0.5, (t1 - t0) * 0.08), drop };
      if (out[0] <= t0) { s.t1 = t0 + 1; break; }
      continue;
    }
    const c = Math.cos(to.yaw), w = Math.sin(to.yaw), still = me.v < 0.6 && to.v < 0.6, d = still ? 0.5 : AHEAD, k = p.model.scale.y / p.baseScale;
    const P1 = { x: to.x + O.x * 0.9 + (w * d + c * foot * SIDE) * k, z: to.z + O.z * 0.9 + (c * d - w * foot * SIDE) * k };
    // standing on the ball: it lies still in front of him unless he has turned or stepped away from it
    if (still && Math.hypot(P1.x - P0.x, P1.z - P0.z) < 0.3 && Math.hypot(P0.x - to.x - O.x, P0.z - to.z - O.z) > MIN_BODY) { P1.x = P0.x; P1.z = P0.z; }
    s = { i, t0, t1: t0 + T, P0, P1, k: me.v > 4.7 ? 0.6 : me.v > 1.5 ? 0.5 : 0.35, drop };
  }
  D.seg = s;
  const u = clamp((ph - s.t0) / Math.max(0.01, s.t1 - s.t0), 0, 1), q = u + s.k * u * (1 - u);
  let x = lerp(s.P0.x, s.P1.x, q), z = lerp(s.P0.z, s.P1.z, q);
  const ox = x - p.pos.x, oz = z - p.pos.z, od = Math.hypot(ox, oz);
  let y = s.h1 != null && s.h0 != null ? lerp(s.h0, s.h1, u) : 0;
  if (s.drop && s.h0 == null) y = Math.max(0, s.drop - 4.9 * ((ph - s.t0) / 10) ** 2);
  if (od < MIN_BODY && y < 0.9) {                                  // round the legs, on the side it is
    const side = od > 0.05 ? [ox / od, oz / od] : [Math.sin(p.yaw), Math.cos(p.yaw)];
    x = p.pos.x + side[0] * MIN_BODY; z = p.pos.z + side[1] * MIN_BODY;
  }
  pos.set(x, R + Math.max(0, y), z);
}
/** The last frame player i still has the ball in, if he loses or kicks it within `max` ticks. */
function releaseTick(fs, lo, i, max) {
  for (let k = lo + 1; k < fs.length && k <= lo + max; k++) if (fs[k][5] !== i && (k > lo + 1 || fs[lo][5] === i)) return fs[k - 1];   // (the frame, not its tick: at half-time two frames bear the same one)
  return null;
}

// ---------------------------------------------------------------- a dead ball and its restart spot
const same = (f, g) => f[2] === g[2] && f[3] === g[3] && f[4] === g[4];
/** Does the straight line from A to B go through a goal? */
function throughGoal(A, B) {
  const g = Math.sign(A.x || B.x) * W / 2;
  for (let k = 0; k <= 20; k++) { const x = lerp(A.x, B.x, k / 20), z = lerp(A.z, B.z, k / 20); if ((x - g) * Math.sign(g) > -0.3 && (x - g) * Math.sign(g) < 2.4 && Math.abs(z) < GOAL_HALF + 0.3) return true; }
  return false;
}
/** Everybody put somewhere else in one tick (the second half's kick-off): a cut, see stepMatch. */
export function isCut(f0, f1) {
  let far = 0;
  for (let q = IDX0; q < f0.length - 1; q += 2) if (f0[q] > -90 && f1[q] > -90 && Math.hypot(f1[q] - f0[q], f1[q + 1] - f0[q + 1]) > 30) far++;
  return far >= 8;
}
/** The dead-ball step between frames k and k+1 (free ball, then lying still on its spot), or null. */
function stepAt(fs, k) {
  const f0 = fs[k], f1 = fs[k + 1], f2 = fs[k + 2], f3 = fs[k + 3];
  if (!f3 || f1[0] !== f0[0] + 1 || f1[5] >= 0) return null;
  const d = Math.hypot(f1[2] - f0[2], f1[3] - f0[3]) / 10;
  if (d < 0.35 || f1[4] > 0) return null;
  if (isCut(f0, f1)) return null;
  if (same(f1, f2) && same(f1, f3)) return d;
  // kicked again within a tick or two: only a step no ball could fly
  const g = fs[k - 1] || f0; return d > 6 && f0[5] < 0 && Math.hypot(f2[2] - f1[2], f2[3] - f1[3]) < 35 && Math.hypot(f0[2] - g[2], f0[3] - g[3]) < 35 ? d : null;
}
/** What the picture does with that step. */
function planStep(ctx, D, k) {
  const fs = ctx.st.frames, f0 = fs[k], f1 = fs[k + 1], T0 = f1[0];
  const P0 = { x: ctx.toX(f0[2] / 10), y: f0[4] / 10, z: ctx.toZ(f0[3] / 10) }, P1 = { x: ctx.toX(f1[2] / 10), z: ctx.toZ(f1[3] / 10) };
  const fv = fs[k - 1] || f0, v = f0[5] < 0 ? { x: (f0[2] - fv[2]) / 10, z: (f0[3] - fv[3]) / 10 } : { x: 0, z: 0 };         // metres per tick
  const D0 = Math.hypot(P1.x - P0.x, P1.z - P0.z), out = Math.abs(P0.x) > W / 2 || Math.abs(P0.z) > H / 2, centre = Math.hypot(P1.x, P1.z) < 0.5;
  // when it is kicked again: the ball lies on the spot a moment before that
  let kick = Infinity; for (let q = k + 2; q < fs.length; q++) if (fs[q][5] >= 0 || Math.hypot(fs[q][2] - f1[2], fs[q][3] - f1[3]) > 1) { kick = fs[q][0] - 1; break; }
  const hz = ctx.st.hz, room = kick - Math.min(7, 0.35 * hz);
  let kind, ticks, from = P0;
  if (centre && D0 > 12) { kind = 'centre'; ticks = 14; }
  else if (out && D0 > 1.2 && (D0 > 13 || throughGoal(P0, P1))) {   // far away or behind the goal: the ball boy has another one
    kind = 'new';
    const side = Math.sign(P1.z) || 1, corner = Math.abs(P1.x) > W / 2 - 2 && Math.abs(P1.z) > H / 2 - 2, line = Math.abs(P1.z) > H / 2 - 2;
    from = corner ? { x: Math.sign(P1.x) * (W / 2 + 4.3), y: 0.9, z: side * (H / 2 - 7.5) }
      : line ? { x: P1.x + 1.5, y: 0.9, z: side * (H / 2 + 3.8) }
      : { x: Math.sign(P1.x) * (W / 2 + 4.3), y: 0.9, z: side * (GOAL_HALF + 3) };
    ticks = 10;
  } else { kind = out && D0 > 1.2 ? 'toss' : 'roll'; ticks = clamp(D0 / 1.1, 3, 30); }
  // starts a little before the engine's step (the ball has all but stopped by then) and is there in time for the kick
  const t0 = T0 - (D0 < 1.2 ? 2 : Math.min(6, ticks * 0.5)), t1 = Math.max(t0 + Math.min(ticks, 3), Math.min(t0 + ticks, Math.max(T0, room, kind === 'roll' ? Math.min(kick - 1, t0 + D0 / 2) : 0)));   // (never rolled faster than ~20 m/s while there is time)
  return { T0, kind, P0, P1, from, d: D0, t0, t1, v, kick };
}
/**
 * A ball in flight that the engine shifts sideways in one tick (a header or a block by a man a few metres off its path):
 * the flight bends towards him over the ticks before, instead of breaking off at right angles.
 */
function bendFlight(ctx, pos, lo) {
  const fs = ctx.st.frames, ph = ctx.st.playhead;
  for (let k = Math.max(1, lo); k < fs.length - 2 && k <= lo + 8; k++) {
    const g = fs[k - 1], f0 = fs[k], f1 = fs[k + 1], f2 = fs[k + 2];
    if (f0[5] >= 0 || f1[5] >= 0 || f1[0] !== f0[0] + 1) return;
    if (same(f1, f2)) return;                                      // dead: deadBall's business
    if (f1[2] < 0 || f1[2] > W * 10 || f1[3] < 0 || f1[3] > H * 10) return;   // off the net or the boards it may well break off
    // out of line with the tick before it and with the tick after it (a kick or a rebound is only out of line with one)
    const px = f1[2] - 2 * f0[2] + g[2], pz = f1[3] - 2 * f0[3] + g[3], nx = 2 * f1[2] - f0[2] - f2[2], nz = 2 * f1[3] - f0[3] - f2[3];
    if (px * nx + pz * nz < 0.5 * Math.hypot(px, pz) * Math.hypot(nx, nz)) continue;
    const [ex, ez] = Math.hypot(px, pz) < Math.hypot(nx, nz) ? [px / 10, pz / 10] : [nx / 10, nz / 10], e = Math.hypot(ex, ez);
    if (e < 1.3 || e > 6) continue;
    const w = k === lo ? 1 - clamp(ph - f0[0], 0, 1) : clamp(1 - (f0[0] - ph) / 8, 0, 1), s = k === lo ? w : w * w * (3 - 2 * w);
    pos.x += ex * s; pos.z += ez * s;
  }
}
/**
 * A goal: the ball stops in the net and drops to the ground there until the next kick-off. (The engine tests the shot
 * once per tick; a hard one is up to 3 m past the line by then and flew on through the net to the boards.)
 */
export function ballInNet(ctx, D, pos, lo, dt) {
  const st = ctx.st, fs = st.frames, ph = st.playhead; let t = null, f = null;
  for (let k = Math.min(fs.length - 1, lo + 1); k > 0 && k > lo - 60; k--) {
    if (fs[k][2] === W * 5 && fs[k][3] === H * 5) break;             // back on the centre spot
    if (fs[k][6] + fs[k][7] !== fs[k - 1][6] + fs[k - 1][7]) { t = fs[k][0]; f = fs[k]; break; }
  }
  if (t == null || ph < t - 1) { D.net = null; return; }
  const g = Math.sign(f[2] / 10 - W / 2) || 1; let n = D.net;
  if (!n || n.t !== t) {
    const deep = (pos.x * g) - W / 2; if (ph < t + 3 && (deep < 0 || (deep < 1.6 && Math.abs(pos.z) < GOAL_HALF - 0.3))) return;   // still on its way in
    n = D.net = { t, x: g * (W / 2 + clamp(deep, 0.6, 1.7)), y: clamp(pos.y - R, 0, 2.1), z: clamp(pos.z, 0.25 - GOAL_HALF, GOAL_HALF - 0.25), vy: 0 };
  }
  const k = dt * (st.hz / 10) * (st.slow || 1); n.vy -= 9.8 * k; n.y = Math.max(0, n.y + n.vy * k); if (!n.y) n.vy = 0;
  pos.set(n.x, R + n.y, n.z);
}
/**
 * Draws the way of a dead ball to its spot. `stray` is the ball left behind, `fresh` the new one on its way in. While
 * that one comes `pos` only leads the eye from one to the other: returns where the shadow goes then, otherwise null.
 */
export function deadBall(ctx, D, pos, lo, stray, fresh, dt) {
  const st = ctx.st, fs = st.frames, ph = st.playhead;
  if (st.rp || D.last == null || ph < D.last - 1 || ph > D.last + st.hz * 2) { D.plan = null; D.stray = null; D.seen = -1; }
  D.last = ph; fresh.visible = false; st.ball.visible = true; let shadow = null;
  if (!st.rp) for (let k = Math.max(1, lo); k < fs.length - 3 && k <= lo + 6; k++) {
    if (fs[k + 1][0] <= D.seen) continue;
    if (stepAt(fs, k) == null) continue;
    const pl = planStep(ctx, D, k); if (D.net && pl.kind !== 'centre') continue; if (ph < pl.t0) break;
    D.seen = pl.T0; D.plan = pl; D.rel = null;
    if (window.__rfBall) window.__rfBall.push([pl.T0, pl.kind, +pl.d.toFixed(1), +(pl.t1 - pl.t0).toFixed(1), +(pl.kick - pl.t1).toFixed(1)]);
    if (pl.kind === 'new' || pl.kind === 'centre') { D.stray = { x: pos.x, y: pos.y - R, z: pos.z, vx: pl.v.x * 10, vz: pl.v.z * 10, vy: 0, off: 0 }; if (D.net) D.stray = { ...D.net, vx: 0, vz: 0, vy: 0, off: 0 }; pl.eye = { x: pos.x, z: pos.z }; }
    else pl.from = { x: pos.x, y: pos.y - R, z: pos.z };
    break;
  }
  const pl = D.plan;
  if (!pl) bendFlight(ctx, pos, lo);
  else {
    if (ph < pl.t1 || ph < pl.T0) {
      const to = pl.eye ? fresh.position : pos;
      const w = clamp((ph - pl.t0) / Math.max(0.01, pl.t1 - pl.t0), 0, 1), A = pl.from, B = pl.P1;
      if (pl.kind === 'toss' || pl.kind === 'new') {
        // thrown underarm: a low arc onto the grass short of the spot, a bounce, and it rolls up to it
        const f = 0.62, g = 0.8, s = w < f ? w / f * g : g + (1 - g) * (1 - (1 - (w - f) / (1 - f)) ** 1.8);
        const top = clamp(pl.d * 0.14, 0.35, 1.3), u = w < f ? w / f : clamp((w - f) / (1 - f) / 0.6, 0, 1);
        const y = w < f ? lerp(A.y || 0, 0, u) + top * 4 * u * (1 - u) : top * 0.22 * 4 * u * (1 - u);
        to.set(lerp(A.x, B.x, s), R + y, lerp(A.z, B.z, s));
      } else if (pl.kind === 'roll') {
        const s = 1 - (1 - w) ** 1.6; to.set(lerp(A.x, B.x, s), R + Math.max(0, (A.y || 0) * (1 - w * 3)), lerp(A.z, B.z, s));
      } else to.set(B.x, R, B.z);
      if (pl.eye) {
        fresh.visible = true; fresh.scale.copy(st.ball.scale); st.ball.visible = false; shadow = to;
        const e = w * w * (3 - 2 * w); pos.set(lerp(pl.eye.x, B.x, e), R, lerp(pl.eye.z, B.z, e));
      }
    } else D.plan = null;
  }
  strayBall(ctx, D, stray, fs[lo], dt);
  return shadow;
}
// the ball left behind: rolls on to the boards, stays there, and is gone once it is out of the picture or play goes on
function strayBall(ctx, D, mesh, f, dt) {
  const s = D.stray, st = ctx.st; mesh.visible = !!s; if (!s) return;
  const k = dt * (st.hz / 10) * (st.slow || 1), v = Math.hypot(s.vx, s.vz), nv = Math.max(0, v - 3.4 * k);
  if (v > 0) { s.vx *= nv / v; s.vz *= nv / v; }
  s.vy -= 9.8 * k; s.y += s.vy * k; if (s.y <= 0) { s.y = 0; s.vy = 0; }
  s.x = clamp(s.x + s.vx * k, -W / 2 - 4.2, W / 2 + 4.2); s.z = clamp(s.z + s.vz * k, -H / 2 - 3.7, H / 2 + 3.7);
  const d = Math.hypot(s.x - mesh.position.x, s.z - mesh.position.z);
  mesh.position.set(s.x, R + s.y, s.z); mesh.scale.copy(st.ball.scale); if (d < 1 && d > 0) mesh.rotateX(d / R);
  s.seen = (s.seen || 0) + dt;
  if (s.seen > 0.4 && ctx.onScreen && !ctx.onScreen(mesh.position)) s.off += dt; else s.off = 0;
  if (s.off > 0.4 || (!D.plan && f[5] >= 0)) { D.stray = null; mesh.visible = false; }
}

/** While a goal is celebrated: the ball lies in the net (the stray), and `pos`, unseen, leads the camera to the scorer. */
export function leadEye(ctx, D, pos, to, dt) {
  const e = D.eye ||= { x: pos.x, z: pos.z, k: 0 };
  if (!D.stray) D.stray = { x: pos.x, y: pos.y - R, z: pos.z, vx: 0, vz: 0, vy: 0, off: 0 };
  e.k = Math.min(1, e.k + dt * 2);
  e.x += (to.x - e.x) * Math.min(1, dt * 7 * e.k); e.z += (to.z - e.z) * Math.min(1, dt * 7 * e.k);
  ctx.st.ball.visible = false; pos.set(e.x, R, e.z);
}

// ---------------------------------------------------------------- spin
/** Turns the ball by the way it went this frame (d = world step in metres): rolling on the grass, the kick's spin in the air. */
export function spinBall(ctx, D, ball, dx, dz, dt) {
  const d = Math.hypot(dx, dz), T = ctx.THREE, q = D.q ||= new T.Quaternion(), ax = D.ax ||= new T.Vector3(1, 0, 0), air = ball.position.y > R + 0.12;
  if (!air) { if (d > 1e-4) ax.set(dz / d, 0, -dx / d); D.w = dt > 0 ? d / R / dt : 0; }
  else D.w = lerp(D.w || 0, Math.min(D.w || 0, 22), Math.min(1, dt * 4));      // off the foot it turns slower than it would roll
  // (more than ~70° a frame would look like turning backwards)
  const ang = Math.min(D.w * dt, 1.2); if (ang > 1e-4) ball.quaternion.premultiply(q.setFromAxisAngle(ax, ang));
}
