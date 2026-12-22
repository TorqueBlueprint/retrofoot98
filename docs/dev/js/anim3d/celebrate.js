// V23: after a goal. The engine sends all 22 men back to their places for the kick-off at a sprint the moment the ball is
// in, so nobody celebrated and the scorer ran home alone. The picture shows the scene instead (picture only, like the
// set-piece routine): the scorer runs off towards the corner with his arms up, the nearest team-mates run to him and
// gather round, the others come after him or cheer where they are, the opponents walk back with their heads down. Shortly
// before the kick-off the picture cuts, as on television, to everybody in his place at the centre.
// The camera follows the ball, so meanwhile the ball leads it (unseen) to the scorer; the real one lies in the net.
import { gesture } from './outfield.js?v=mxzc541f';

const W = 105, H = 68;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const actTime = a => a[0] - 1 + (a[1] || 0);
const RUN = 6.2, FOLLOW = 5.6, WALK = 1.35;                       // m/s: the scorer, those who run to him, the opponents
const HUG = ['Cheer', 'FistPump', 'Victory', 'Celebrate_Fist_Pump', 'Excited', 'Celebrate_Victory'];
const FREE = new Set([...HUG, 'Clapping', 'Disappointed', 'Defeated', 'Angry', 'Surprised', 'Breathing_Idle', 'Soccer_Idle', 'D_Stance', 'Run_Stop', 'Run_Turn_180', 'Sprint_Turn', 'Turn_L90', 'Turn_R90', 'Idle_Sprint']);

/** Starts, runs and ends the scene; call once a frame before the players are placed. Returns 'cut' on the frame it ends. */
export function goalScene(ctx, G, a) {
  const st = ctx.st, ph = st.playhead, sum = a[6] + a[7], off = st.rp || st.paused || st.free || (typeof window !== 'undefined' && window.__rfNoScene);
  const jumped = G.ph == null || ph < G.ph - 1 || ph > G.ph + st.hz * 2;
  G.ph = ph;
  if (off || jumped) { if (G.on) stop(ctx, G); G.score = off ? null : [a[6], a[7]]; return null; }
  if (G.score && sum === G.score[0] + G.score[1] + 1 && !G.on) start(ctx, G, a, a[6] > G.score[0] ? 0 : 1);
  G.score = [a[6], a[7]];
  if (!G.on) return null;
  const k = st.acts.find(q => q[ctx.A.RS] === 'kickoff' && actTime(q) > G.t), late = Math.max(8, st.hz * 0.6);
  if (k ? actTime(k) - ph <= late : ph > G.t + 75 && ph < st.frames[st.frames.length - 1][0] - 2) { stop(ctx, G); return 'cut'; }
  return null;
}
export function stop(ctx, G) { G.on = false; for (const p of ctx.st.players) p.scene = null; }

function start(ctx, G, a, side) {
  const st = ctx.st, t = a[0], mo = st.moments.find(m => m.res === 'goal' && Math.abs(m.tick - t) <= 3), bx = a[2] / 10 - W / 2, g = Math.sign(bx) || 1;
  const mates = st.players.filter(p => p.side === side && !p.gk && p.holder.visible && !p.walkOff);
  let who = mo?.pid ? st.players[st.roster.findIndex(r => r.id === mo.pid)] : null;
  if (!mates.length) return;
  if (!who || who.side !== side || !who.holder.visible) who = mates.slice().sort((p, q) => Math.abs(p.pos.x - bx) - Math.abs(q.pos.x - bx))[0];   // an own goal: the man nearest to it
  Object.assign(G, { on: true, t, who, side });
  // towards the nearer corner (on the camera's side only to where the picture still has him); as far as the time allows (the kick-off comes ~45 ticks after the goal)
  const sz = Math.sign(who.pos.z || a[3] / 10 - H / 2) || 1, C = { x: g * (W / 2 - 7), z: sz > 0 ? H / 2 - 5 : -17 }, dx = C.x - who.pos.x, dz = C.z - who.pos.z, d = Math.hypot(dx, dz) || 1, go = Math.min(d, 17);
  const end = { x: who.pos.x + dx / d * go, z: who.pos.z + dz / d * go };
  who.scene = { role: 'scorer', to: end, v: RUN, wait: 0 };
  const rest = mates.filter(p => p !== who).sort((p, q) => p.pos.distanceTo(who.pos) - q.pos.distanceTo(who.pos));
  rest.forEach((p, n) => {
    const from = Math.atan2(p.pos.x - end.x, p.pos.z - end.z);
    p.scene = n < 5 ? { role: 'hug', ang: from, n, r: 1.15 + (n % 2) * 0.35, v: FOLLOW - n * 0.15, wait: 0.15 + n * 0.12 } : { role: 'far', v: 2.9, wait: 0.5 + (n % 3) * 0.3, stop: 14 + (n % 3) * 4 };
  });
  // those who gather round him stand apart from each other: their angles spread over the side they come from
  const hug = rest.slice(0, 5).sort((p, q) => p.scene.ang - q.scene.ang);
  for (let k = 0; k < 8; k++) for (let i = 0; i < hug.length; i++) { const p = hug[i].scene, q = hug[(i + 1) % hug.length].scene; if (p === q) break; const gap = Math.atan2(Math.sin(q.ang - p.ang), Math.cos(q.ang - p.ang)); if (gap < 0.95 && gap > -2) { p.ang -= (0.95 - gap) / 2; q.ang += (0.95 - gap) / 2; } }
  for (const p of st.players) if (p.side !== side && !p.gk && p.holder.visible && !p.walkOff) {
    const e = Math.atan2(-p.pos.x, -p.pos.z) + ((p.i * 7) % 5 - 2) * 0.12;   // back towards the centre circle
    p.scene = { role: 'sad', v: WALK, wait: 0.4 + (p.i % 4) * 0.35, home: { x: p.pos.x + Math.sin(e) * 12, z: p.pos.z + Math.cos(e) * 12 } };
  }
}

/**
 * One picture of player p in the scene: p.pos and p.vel (world, per real second), the clip he celebrates with once he is
 * there, and what he looks at (p.scene.look). The shared legs do the rest (legs.js).
 */
export function sceneStep(ctx, G, p, dt) {
  const s = p.scene, gr = Math.max(0.3, (ctx.st.hz / 10) * (ctx.st.slow || 1)), x = p.pos.x, z = p.pos.z, w = G.who.pos;
  const place = (nx, nz) => { p.vel.set(dt > 0 ? (nx - x) / dt : 0, 0, dt > 0 ? (nz - z) / dt : 0); p.pos.set(nx, 0, nz); if (p.mot) { p.mot.x = nx; p.mot.z = nz; } };
  p._attR = null; p._attPending = null; p.sp = null; p.plant = null; p.reach = null; p.model.position.set(0, 0, 0);
  s.wait -= dt * gr; s.look = null;
  // the shot, header, tackle or fall he is in ends first, where he is
  if (s.wait > 0 || (p.busy > 0 && !FREE.has(p.cur))) {
    const v = p.vel.length(); s.sp = Math.max(0, (s.sp ?? Math.min(2.5, v / gr)) - 6 * dt * gr);
    const k = v > 0.01 ? s.sp * gr * dt / v : 0; return place(x + p.vel.x * k, z + p.vel.z * k);
  }
  let tx = x, tz = z, near = 0.05;
  if (s.role === 'scorer') { tx = s.to.x; tz = s.to.z; }
  else if (s.role === 'hug') { tx = w.x + Math.sin(s.ang) * s.r; tz = w.z + Math.cos(s.ang) * s.r; }
  else if (s.role === 'far') { tx = w.x; tz = w.z; near = s.stop; }
  else { tx = s.home.x; tz = s.home.z; }
  const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz), left = Math.max(0, d - near);
  if (s.there && left > 0.6) s.there = false; else if (left < 0.12) s.there = true;
  const want = s.there ? 0 : Math.min(s.v, 1.2 + left * 2.2);
  s.sp = (s.sp ?? 0) + clamp(want - (s.sp ?? 0), -9 * dt * gr, 5.5 * dt * gr);
  const step = Math.min(left, s.sp * gr * dt);
  place(d > 1e-3 ? clamp(x + dx / d * step, -W / 2 - 1, W / 2 + 1) : x, d > 1e-3 ? clamp(z + dz / d * step, -H / 2 - 1, H / 2 + 1) : z);
  if (!s.there) {
    if (FREE.has(p.cur) && p.busy > 0) p.busy = 0;                 // (the crowd's cheer he had started: he runs)
    if (!s.arms && s.sp > 2 && s.role === 'scorer') { s.arms = true; gesture(p, ctx, 'G_ArmsUp', 0.05); }
    if (s.arms && s.role === 'scorer' && !p.gest && left > 3) gesture(p, ctx, 'G_Fist', 0);
    if (!s.arms && s.sp > 2 && s.role === 'hug') { s.arms = true; if (s.n % 2 === 0) gesture(p, ctx, s.n % 4 ? 'G_Fist' : 'G_Cheer', 0.2); }
    return;
  }
  // the scorer celebrates the way he ran, towards the stand; the others with him
  s.look = s.role === 'scorer' ? { x: x + Math.sin(p.yaw) * 5, z: z + Math.cos(p.yaw) * 5 } : { x: w.x, z: w.z };
  const to = Math.atan2(s.look.x - x, s.look.z - z) - p.yaw, off = Math.abs(Math.atan2(Math.sin(to), Math.cos(to)));
  s.t = (s.t || 0) + dt;
  if (s.role !== 'sad' && (s.role !== 'far' || p.i % 2) && p.busy <= 0 && (off < 0.6 || s.t > 0.7)) {
    const list = HUG.filter(n => p.A[n]), n = list[(p.i * 7 + G.t + (s.turns = (s.turns || 0) + 1)) % list.length];
    if (n) ctx.oneShot(p, n, 2.4);
  }
}
