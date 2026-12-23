// V23: how the outfield players move — one system for all of them (defenders, midfielders, forwards), whatever the game speed.
//
// It used to be "pick a clip by thresholds and switch": 30 clip changes per 1000 player-frames, bodies snapping round and
// feet sliding on 4 contacts out of 10. Here nothing is switched:
//  · trackFrames() / motion(): each player's path is a smooth curve through the engine's decimetre positions (a B-spline
//    over the frames before AND after now: the picture plays ~2 s behind the match). Position, velocity and
//    acceleration come from that one curve: no noise and no lag;
//  · a standing player stands: he is held on his spot until he really leaves it, and eased back onto the curve;
//  · steer(): where the body faces. Slow, he keeps his eyes on the ball (side-steps, backpedals); from a jog on he turns
//    and runs. The turn is a damped spring with the rate a body can turn at that speed, and it starts a little early;
//    standing, he turns with steps, never swivelling on planted feet;
//  · stepLegs(): idle, walk, jog, run, sprint, diagonals, side-steps and backpedal all play at once on ONE stride
//    phase (left foot under the body = 0), mixed by the speed and the direction seen from the body. The phase advances
//    by the metres he really covers, so the planted foot stays where it is.
// The other modules still say "play Run" or "play Breathing_Idle": for these players it only means "on his legs"
// (LEG_CLIPS), and play()/oneShot() in stadium3d.js fade the whole mix out and in around a kick, a tackle or a fall.
//
// For def.js, mid.js and att.js: while a player is free (p.busy <= 0) do not choose gaits, set their speeds or turn him —
// return undefined. What a module may say about a free player: "a stance, facing there" while he stands
// (ctx.play(p, 'D_Stance'), turnStep(p, yaw, …), return true). A move with a clip of its own (ctx.oneShot, p.busy > 0) is
// the module's until it ends; one that must work on the run belongs in OVER below.

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const ramp = (x, a, b) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const IDX0 = 8, N = 22, TICK = 0.1;

// ---------------------------------------------------------------- the moving clips
// [ground speed of the planted foot in m/s on a 1.8 m player, strides in the clip, where in the stride the left foot is
// under the body] — measured on the bones
const CLIP = {
  Walk2: [1.55, 1, 0.58], Jog_Forward: [2.3, 1, 0.415], Run: [3.95, 1, 0.54], Sprint: [5.05, 1, 0.435], Dribble: [2.38, 2, 0.45],
  Jog_Diag_FL: [2.55, 1, 0.48], Jog_Diag_FR: [2.55, 1, 0.98], Strafe_Walk_L: [1.56, 1, 0.58], Strafe_Walk_R: [1.58, 1, 0.55],
  Strafe_Left: [4.0, 1, 0.52], Strafe_Right: [4.05, 1, 0.545], Jog_Diag_BL: [2.26, 1, 0.55], Jog_Diag_BR: [2.26, 1, 0.05], Jog_Backward: [2.07, 1, 0.49]
};
// two of the diagonals slide in the clip itself (a planted foot moving at 1 m/s and more): the other side's is used, mirrored
const MIRROR = { Jog_Diag_FL: 'Jog_Diag_FR', Jog_Diag_BR: 'Jog_Diag_BL' };
const NODES = Object.keys(CLIP), K = Object.fromEntries(NODES.map((n, i) => [n, i]));
// which way each of them goes, seen from the body [forward, to his left]
const WAY = NODES.map(n => { const a = { Jog_Diag_FL: 1, Jog_Diag_FR: -1, Strafe_Walk_L: 2, Strafe_Walk_R: -2, Strafe_Left: 2, Strafe_Right: -2, Jog_Diag_BL: 3, Jog_Diag_BR: -3, Jog_Backward: 4 }[n] || 0; return [Math.cos(a * Math.PI / 4), Math.sin(a * Math.PI / 4)]; });
const STANCES = new Set(['Breathing_Idle', 'D_Stance', 'Soccer_Idle']);
// single moves the old system used around a run: with the mix they are not needed (asking for one is asking for the legs)
const FLOURISH = new Set(['Run_Turn_180', 'Sprint_Turn', 'Turn_L90', 'Turn_R90', 'Run_Stop', 'Idle_Sprint', 'Walk_Start', 'Walk_Turn_180']);
export const LEG_CLIPS = new Set([...NODES, ...STANCES]);
// ball moves laid over the legs' mix: only the kicking leg and the upper body are the clip's, so the other foot plants and
// the hips travel as he runs (a whole kicking clip on a running man slid at 3 m/s). [source clip, weight against the
// legs' 1 — less than all of it makes a softer, shorter swing —, which limbs stay the legs', mirrored for the left foot]
const SIDE_L = /(Hips|Left(UpLeg|Leg|Foot|Toe))/, SIDE_R = /(Hips|Right(UpLeg|Leg|Foot|Toe))/, LOWER = /(Hips|UpLeg|Leg|Foot|Toe)/;
const OVER = {
  Strike_Run: ['Strike_Run', 5, SIDE_L], Pass_Run: ['Strike_Run', 1.9, SIDE_L], Pass_Run_L: ['Strike_Run', 1.9, SIDE_R, true],
  Stab: ['Strike_Run', 4, SIDE_L],                                                         // a tackle in stride: the leg stabbed through the ball and back (def.js, outfield.js)
  Pass_Short: ['Soccer_Pass', 1.7, SIDE_L], Pass_Short_L: ['Soccer_Pass', 1.7, SIDE_R, true], // the inside of the foot, low and short
  Recv_Foot: ['Kick_B', 2.5, SIDE_L], Recv_Foot_L: ['Kick_B', 2.5, SIDE_R, true],           // the leg put out to the ball and giving with it: a first touch
  Throw_In: ['Throw_In', 5, LOWER], Throw_In2: ['Throw_In2', 5, LOWER]                      // both feet on the grass, as the rule wants
};
export const OVER_LEGS = new Set(Object.keys(OVER)), OVER_CONTACT = { Strike_Run: 0.525, Stab: 0.525, Pass_Run: 0.53, Pass_Run_L: 0.54, Pass_Short: 0.515, Pass_Short_L: 0.525, Recv_Foot: 0.17, Recv_Foot_L: 0.17 };
// seconds of the swing after the contact, before the run takes the leg back
export const overTail = name => name === 'Strike_Run' ? 0.34 : name === 'Stab' ? 0.12 : name.startsWith('Throw') ? 0.6 : 0.22;
// clips made while walking or running up: how the hips travelled in them [forward, to his left, m/s], until when (s)
const TRAVEL = { Strike: [2.15, 0, 1.1], Volley: [2.15, 0, 1.1], Penalty_Kick: [2.2, -0.6, 1.15], Penalty_B: [2.2, -0.6, 1.1], Tackle_Stand: [2.6, 0, 0.35] };
/** Metres [forward, left] the body moves between second t of a clip and its contact c (negative = still to come). */
export function travelled(name, t, c, out) {
  const T = TRAVEL[name]; if (!T) { out[0] = out[1] = 0; return out; }
  const d = Math.min(t, T[2]) - c; out[0] = d * T[0]; out[1] = d * T[1]; return out;
}
export const isLegs = name => LEG_CLIPS.has(name) || FLOURISH.has(name);

// ---------------------------------------------------------------- the path
// cubic B-spline and its derivatives; spread over `h` ticks it reproduces straight lines and constant speed exactly
const b0 = x => { x = Math.abs(x); return x < 1 ? 2 / 3 - x * x + x * x * x / 2 : x < 2 ? (2 - x) ** 3 / 6 : 0; };
const b1 = x => { const a = Math.abs(x), s = Math.sign(x); return a < 1 ? -2 * x + 1.5 * x * a : a < 2 ? -s * (2 - a) ** 2 / 2 : 0; };
const b2 = x => { x = Math.abs(x); return x < 1 ? -2 + 3 * x : x < 2 ? 2 - x : 0; };
const H_POS = 2, H_WIDE = 4, LEAD = 3;            // ticks: the drawn path, the heading and the lean, how far ahead the body starts to turn
const BACK = 8, AHEAD = 12, SPAN = BACK + AHEAD + 1;
const W_POS = new Float64Array(SPAN), W_VEL = new Float64Array(SPAN), W_ACC = new Float64Array(SPAN), W_LEAD = new Float64Array(SPAN);
const STEP = 0.8;                                                // m in a tick: 8 m/s, faster than anybody runs in the engine
const win = { lo: 0, u: 0, first: 0, last: -1, breaks: 0 };

/**
 * Prepares the frames that have just arrived: positions in world metres (f.q) and a bit per player where his path is cut
 * (f.brk: he comes on, goes off, or everybody is put in place for a kick-off). A step the engine makes in one tick (up
 * to 14 m: the taker of a restart, a header) becomes a run that ends on time: the frames before it are moved.
 */
export function trackFrames(frames, toX, toZ) {
  let k = frames.length - 1; while (k >= 0 && !frames[k].q) k--;
  for (k++; k < frames.length; k++) {
    const f = frames[k], e = frames[k - 1], q = f.q = new Float32Array(2 * N); f.brk = 0;
    let far = 0;
    for (let i = 0; i < N; i++) {
      const x = f[IDX0 + 2 * i], y = f[IDX0 + 2 * i + 1];
      q[2 * i] = toX(x / 10); q[2 * i + 1] = toZ(y / 10);
      if (e && x > -90 && e[IDX0 + 2 * i] > -90 && Math.hypot(x - e[IDX0 + 2 * i], y - e[IDX0 + 2 * i + 1]) > 30) far++;
    }
    if (!e || far >= 8 || f[0] - e[0] > 4) { f.brk = -1; continue; }
    for (let i = 0; i < N; i++) {
      const x = f[IDX0 + 2 * i], x0 = e[IDX0 + 2 * i];
      if (x <= -90 || x0 <= -90) { if (x > -90 || x0 > -90) f.brk |= 1 << i; continue; }
      const jx = q[2 * i] - e.q[2 * i], jz = q[2 * i + 1] - e.q[2 * i + 1], D = Math.hypot(jx, jz);
      if (D < 0.95) continue;
      if (D > 14) { f.brk |= 1 << i; continue; }
      // backwards from here: nobody covers more than STEP in a tick, so he sets off earlier
      for (let j = k - 1; j > k - 28 && j >= 0; j--) {
        const n = frames[j + 1].q, o = frames[j].q, dx = o[2 * i] - n[2 * i], dz = o[2 * i + 1] - n[2 * i + 1], d = Math.hypot(dx, dz);
        if (d <= STEP) break;
        o[2 * i] = n[2 * i] + dx * STEP / d; o[2 * i + 1] = n[2 * i + 1] + dz * STEP / d;
        if (frames[j].brk & (1 << i)) break;
      }
    }
  }
}
/** Once per picture: the spline's weights for tick lo + u of the frames, shared by all the players. */
export function setWindow(frames, lo, u) {
  win.u = u; win.lo = lo; win.first = Math.max(0, lo - BACK); win.last = Math.min(frames.length - 1, lo + AHEAD); win.breaks = 0;
  for (let j = 0; j < SPAN; j++) {
    const d = j - BACK - u;
    W_POS[j] = b0(d / H_POS) / H_POS; W_VEL[j] = -b1(d / H_POS) / (H_POS * H_POS) / TICK;
    W_ACC[j] = b2(d / H_WIDE) / (H_WIDE ** 3) / (TICK * TICK); W_LEAD[j] = -b1((d - LEAD) / H_WIDE) / (H_WIDE * H_WIDE) / TICK;
  }
  for (let k = win.first + 1; k <= win.last; k++) win.breaks |= frames[k].brk;
}
const PLANT_PRE = 0.12, PLANT_POST = 0.25;                       // real seconds either side of the contact
const _tr = [0, 0];
const FOOT = { Strike: [-0.25, 0.35], Soccer_Pass: [-0.29, 0.22], Strike_Run: [-0.38, 0.38], Stab: [-0.38, 0.4], Pass_Run: [-0.36, 0.38], Pass_Run_L: [0.36, 0.38], Pass_Short: [-0.16, 0.36], Pass_Short_L: [0.15, 0.34] };   // where the kicking foot is at the contact [to his left, forward]
const mot = p => p.mot || (p.mot = { fresh: false, x: 0, z: 0, vx: 0, vz: 0, ax: 0, az: 0, lx: 0, lz: 0, gx: 0, gz: 0, nx: 0, nz: 0, ox: 0, oz: 0, held: false, s: 0, seg: -1, dtM: 0, tx: 0, tz: 0 });
/**
 * For a ball move (p.plant, set with its clip in stadium3d.js): how far off his path the picture has him, so that the foot
 * meets the ball (out: metres along x and z). A planted kick or a trap: he stands, for the contact, where the engine has
 * him at that moment, instead of drifting through the clip; in stride he only moves over onto the line of the ball.
 * Returns how much of it applies now (0..1).
 */
const _of = [0, 0];
function plantOffset(p, a, frames, x, z) {
  const pl = p.plant, now = frames[win.lo][0] + win.u, u = (now - pl.t) * TICK / pl.rate, run = OVER_LEGS.has(p.cur);
  let k = win.lo + Math.floor(pl.t) - frames[win.lo][0];
  if (u > (run ? 0 : TRAVEL[p.cur] ? 0.45 : PLANT_POST) || u < -1.2 || !frames[k]?.q) { p.plant = null; return 0; }
  const w = run ? ramp(u, -0.55, 0) : ramp(u, -PLANT_PRE - 0.28, -PLANT_PRE); if (w <= 0) return 0;
  const f = pl.t - Math.floor(pl.t), q0 = frames[k].q, q1 = (frames[k + 1]?.q || q0), ex = q0[a] + (q1[a] - q0[a]) * f, ez = q0[a + 1] + (q1[a + 1] - q0[a + 1]) * f, sz = p.model.scale.y / p.baseScale;
  let ox = 0, oz = 0; const ft = pl.dir != null && FOOT[p.cur];
  if (ft) {                                                      // the spot from which that foot meets the ball, if it is within half a step of the engine's
    const S = Math.sin(pl.dir), C = Math.cos(pl.dir), far = p.cur === 'Stab' ? 1.4 : run ? 0.4 : 0.5;   // (a tackle in stride: the engine decides it up to 2.5 m from the ball, he puts on a spurt for it)
    ox = pl.bx - (ft[0] * C + ft[1] * S) * sz - ex; oz = pl.bz - (-ft[0] * S + ft[1] * C) * sz - ez;
    const g = Math.hypot(ox, oz); if (g > far) { ox *= far / g; oz *= far / g; }
  }
  if (!run) {                                                    // (a clip made on the move carries him through the ball at its own pace)
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw); travelled(p.cur, p.A[p.cur].time, pl.c, _tr);
    ox += ex - x + (_tr[0] * s + _tr[1] * c) * sz; oz += ez - z + (_tr[0] * c - _tr[1] * s) * sz;
  }
  const o = Math.hypot(ox, oz), q = w * (o > 1 ? 1 / o : 1); _of[0] = ox * q; _of[1] = oz * q;
  return w;
}
const DOWN = new Set(['Stand_Up', 'Fall_Flat', 'Tripping', 'SweepFall', 'KnockedDown', 'Trip', 'Injured_Down']);
const DOWN_MAX = 5, FASTEST = 9.5, PUSH_OFF = 11;                // m, m/s, m/s²
/**
 * Where player i is drawn now and how he moves: fills p.mot (metres, m/s of match time). dtM = match seconds since the
 * last picture, pace = how fast the match runs against its normal speed (0 = it stands still: out of frames at the
 * break, he stops and stands too). Returns true when he is somewhere else altogether (he has just come on, a cut).
 */
export function motion(p, i, frames, dtM, pace, dt) {
  const m = mot(p); let lo = win.first, hi = win.last;
  if (win.breaks & (1 << i)) {
    for (let k = win.lo; k > win.first; k--) if (frames[k].brk & (1 << i)) { lo = k; break; }
    for (let k = win.lo + 1; k <= win.last; k++) if (frames[k].brk & (1 << i)) { hi = k - 1; break; }
  }
  let x = 0, z = 0, vx = 0, vz = 0, ax = 0, az = 0, lx = 0, lz = 0;
  const base = win.lo - BACK, a = 2 * i;
  for (let j = 0; j < SPAN; j++) {
    const k = base + j, q = frames[k < lo ? lo : k > hi ? hi : k].q, qx = q[a], qz = q[a + 1];
    x += W_POS[j] * qx; z += W_POS[j] * qz; vx += W_VEL[j] * qx; vz += W_VEL[j] * qz;
    ax += W_ACC[j] * qx; az += W_ACC[j] * qz; lx += W_LEAD[j] * qx; lz += W_LEAD[j] * qz;
  }
  headed(m, frames, a, hi, x, z, dt > 0 ? dtM / dt : 1);
  // a different stretch of his path (after a cut), or the picture itself has jumped
  const seg = frames[lo].brk & (1 << i) ? frames[lo][0] : -1, jump = Math.hypot(x - m.tx, z - m.tz);
  const cut = !p.seen || (seg !== m.seg && jump > 1.5) || jump > 14, px = m.x, pz = m.z;
  m.seg = seg; m.fresh = true; m.dtM = dtM; m.tx = x; m.tz = z;
  if (cut) { m.ox = m.oz = 0; m.held = false; }
  else if (jump > 12 * dtM + 0.15) { m.ox = px - x; m.oz = pz - z; }                // never a hop: he runs to the new curve
  const v = Math.hypot(vx, vz), vl = Math.hypot(lx, lz);
  let still = 0;                                                 // how much of his speed the picture takes away
  if (!cut && p.busy > 0 && (DOWN.has(p.cur) || (p.cur === 'Slide_Tackle' && p.A.Slide_Tackle.time > 0.85))) {   // on the grass, getting up: nobody slides over the grass on his knees, he runs after it once he is up
    m.held = false; still = 1; m.ox = px - x; m.oz = pz - z;
    const o = Math.hypot(m.ox, m.oz); if (o > DOWN_MAX) { m.ox *= DOWN_MAX / o; m.oz *= DOWN_MAX / o; }
  } else {
    const w = p.plant && !cut ? plantOffset(p, a, frames, x, z) : 0;
    if (w > 0) {
      if (m.held) { m.held = false; m.ox = px - x; m.oz = pz - z; }
      // never a hop: no faster over the grass than a quick step
      let sx = x + _of[0] - px, sz = z + _of[1] - pz; const o = Math.hypot(sx, sz), lim = (Math.max(v, 3) + 2.5) * dtM; if (o > lim) { sx *= lim / o; sz *= lim / o; }
      m.ox = px + sx - x; m.oz = pz + sz - z; still = OVER_LEGS.has(p.cur) ? 0 : w;
      if (p.cur === 'Stab' && dtM > 1e-6) { vx = sx / dtM; vz = sz / dtM; }           // the spurt to the ball is run, not slid
    } else {
      // standing: he stays on his spot while the engine's place only drifts under him
      if (m.held) { if (vl > 0.75 || v > 0.9 || Math.hypot(x - px, z - pz) > 0.95 || cut) { m.held = false; m.ox = px - x; m.oz = pz - z; } }
      else if (!cut && v < 0.4 && vl < 0.45 && Math.hypot(m.ox, m.oz) < 0.9) m.held = true;
      if (m.held && pace < 0.4) m.dtM = Math.max(dtM, dt * 0.4);   // the match has stopped (half-time, an injury): his legs still come to rest, he does not freeze on one foot
      if (m.held) { m.s = 0; m.vx = m.vz = m.ax = m.az = m.lx = m.lz = 0; return false; }
      // off the curve (he left his spot, a kick, a fall): back onto it in half a second, at a run at most
      const L = Math.hypot(m.ox, m.oz);
      if (L > 1e-3) {
        const s = Math.min(L * (1 - Math.exp(-dtM * 2.5)), Math.max(1.5, FASTEST - v) * dtM) / L;
        let sx = x + m.ox * (1 - s) - px, sz = z + m.oz * (1 - s) - pz; const o = Math.hypot(sx, sz), far = ramp(L, 0.4, 1);
        // V24: ...and turned round first: after a slide he made up five metres at 35 km/h (22 mph), backwards
        const turned = far > 0 && o > 1e-6 ? 2.5 + 7 * ramp((sx * Math.sin(p.yaw) + sz * Math.cos(p.yaw)) / o, -0.3, 0.6) : 99, lim = Math.min(m.s + PUSH_OFF * dtM, turned + 9 * (1 - far)) * dtM;   // from standing he has to get going first
        if (far > 0) { const q = -far * Math.min(2.5, 6 / L); lx += m.ox * q; lz += m.oz * q; m.nx += m.ox * q; m.nz += m.oz * q; m.gx += m.ox * q; m.gz += m.oz * q; }   // he runs, and turns, for where he has to be
        if (o > lim && L > 0.1) { sx *= lim / o; sz *= lim / o; }
        m.ox = px + sx - x; m.oz = pz + sz - z; if (dtM > 1e-6) { vx = sx / dtM; vz = sz / dtM; }
      } else m.ox = m.oz = 0;
    }
  }
  m.x = x + m.ox; m.z = z + m.oz; if (dtM > 1e-6) m.s = cut ? v : still === 1 ? 0 : Math.hypot(m.x - px, m.z - pz) / dtM;
  let k = 1 - still;
  if (pace < 0.4) { k *= pace / 0.4; m.dtM = Math.max(dtM, dt * 0.4); }             // the match slows to a stop: so do his legs, in real time
  m.vx = vx * k; m.vz = vz * k; m.ax = still ? 0 : ax * k; m.az = still ? 0 : az * k; m.lx = lx * k; m.lz = lz * k;
  return cut;
}
/**
 * V24: what is coming on his path, read by steer(): the mean velocity over the next AIM_T ticks (m.gx, m.gz: a run, or only
 * a step or two?), and the velocity at the moment a turn begun now would be half done (m.nx, m.nz) — later the faster the
 * match is played (x times real time): on screen nobody turns faster than an eye follows.
 */
const AIM_T = 8;
function headed(m, frames, a, hi, x, z, fast) {
  const c = Math.min(win.lo + Math.round((0.2 + 1.7 / Math.min(7.5, 8.5 / Math.max(fast, 0.5))) / TICK), win.lo + AHEAD - 2, hi - 2);
  if (c > win.lo) { const o = frames[c - 2].q, w = frames[c + 2].q; m.nx = (w[a] - o[a]) / (4 * TICK); m.nz = (w[a + 1] - o[a + 1]) / (4 * TICK); } else { m.nx = m.lx; m.nz = m.lz; }
  const k = Math.min(win.lo + AIM_T, hi - 1), n = k - win.lo + win.u;
  if (n < 3) { m.gx = m.lx; m.gz = m.lz; return; }              // (nothing known beyond: a cut, out of frames)
  const q0 = frames[k].q, q1 = frames[k + 1].q, u = win.u, s = 1 / ((k - win.lo) * TICK);
  m.gx = (q0[a] + (q1[a] - q0[a]) * u - x) * s; m.gz = (q0[a + 1] + (q1[a + 1] - q0[a + 1]) * u - z) * s;
}
/** For a player who is not on the engine's path (menu background, walking off): the motion from his own velocity. */
export function freeMotion(p, vx, vz, dtM) {
  const m = mot(p); m.vx = m.lx = m.gx = m.nx = vx; m.vz = m.lz = m.gz = m.nz = vz; m.ax = m.az = 0; m.dtM = dtM; m.held = false; m.fresh = false;
  return m;
}

// ---------------------------------------------------------------- the mix of clips
const made = {};
/** The same move to the other side: left and right limbs swapped, rotations reflected in the body's middle plane. */
function mirrored(T, src, name) {
  const c = src.clone(); c.name = name; c.uuid = T.MathUtils.generateUUID();
  for (const t of c.tracks) {
    t.name = /Left/.test(t.name) ? t.name.replace('Left', 'Right') : t.name.replace('Right', 'Left');
    const v = t.values = t.values.slice();
    if (/quaternion$/.test(t.name)) for (let k = 0; k < v.length; k += 4) { v[k + 1] = -v[k + 1]; v[k + 2] = -v[k + 2]; }
    else if (/position$/.test(t.name)) for (let k = 0; k < v.length; k += 3) v[k] = -v[k];
  }
  return c;
}
/**
 * A quarter turn whose own rotation is taken out of the hips: the feet step round and the holder does the turning, so it
 * can fade in and out at any moment (with the turn inside the clip every end was a cut).
 */
function inPlace(T, p, name) {
  const src = p.A[name]?.getClip(); if (!src) return null;
  if (made[name]) return made[name];
  const hips = p.model.getObjectByName('mixamorig5Hips'), qt = src.tracks.find(t => /Hips\.quaternion$/.test(t.name)), pt = src.tracks.find(t => /Hips\.position$/.test(t.name));
  if (!hips || !qt) return null;
  p.holder.updateMatrixWorld(true);
  const P = hips.parent.getWorldQuaternion(new T.Quaternion()).premultiply(p.holder.getWorldQuaternion(new T.Quaternion()).invert()), Pi = P.clone().invert();
  const q = new T.Quaternion(), r = new T.Quaternion(), v = new T.Vector3(), up = new T.Vector3(0, 1, 0), fwd = new T.Vector3(), n = qt.times.length;
  const world = k => q.fromArray(qt.values, k * 4).premultiply(P);
  fwd.set(0, 0, 1).applyQuaternion(world(0).clone().invert());
  let total = 0, last = 0;
  for (let k = 0; k < n; k++) { v.copy(fwd).applyQuaternion(world(k)); const a = Math.atan2(v.x, v.z); total += wrap(a - last); last = a; }
  const D = src.duration, clip = src.clone(); clip.name = name + '_step'; clip.uuid = T.MathUtils.generateUUID();
  const undo = t => r.setFromAxisAngle(up, -total * ramp(t / D, 0, 1)).premultiply(Pi).multiply(P);   // the same turn, seen from the hips' parent
  for (const t of clip.tracks) {
    if (t.name === qt.name) { const o = t.values = t.values.slice(); for (let k = 0; k < n; k++) q.fromArray(o, k * 4).premultiply(undo(t.times[k])).toArray(o, k * 4); }
    else if (pt && t.name === pt.name) { const o = t.values = t.values.slice(); for (let k = 0; k < t.times.length; k++) v.fromArray(o, k * 3).applyQuaternion(undo(t.times[k])).toArray(o, k * 3); }
  }
  return (made[name] = clip);
}
/** Starts every moving clip of this player at weight 0; from here on stepLegs() owns their weights and times. */
export function initLegs(T, p) {
  for (const n in MIRROR) { const src = p.A[MIRROR[n]]?.getClip(); if (src && p.A[n]) p.A[n] = p.mixer.clipAction(made[n] ||= mirrored(T, src, n)); }
  const act = NODES.map(n => p.A[n] || null), L = p.legs = {
    act, W: new Float64Array(NODES.length), T: new Float64Array(NODES.length), D: act.map(a => a ? a.getClip().duration : 1),
    ph: (p.i * 0.37) % 1, w: 1, to: 1, rate: 0, easy: p.A.Breathing_Idle, low: null, ready: 0, alert: 0, own: 0,
    yv: 0, side: 0, relS: 0, going: false, turn: null, tw: 0, turnL: null, turnR: null, adj: 0
  };
  const from = Object.fromEntries(Object.values(OVER).map(o => [o[0], p.A[o[0]]?.getClip()]));
  for (const n in OVER) {
    const [srcName, , legs, flip] = OVER[n], src = from[srcName]; if (!src) continue;
    if (!made['over:' + n]) { const c = flip ? mirrored(T, src, n) : src.clone(); c.name = n; c.uuid = T.MathUtils.generateUUID(); c.tracks = c.tracks.filter(t => !legs.test(t.name)); made['over:' + n] = c; }
    const a = p.A[n] = p.mixer.clipAction(made['over:' + n]); a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true;
  }
  // the ready stance: a second of Soccer_Idle, there and back, slowly (the rest of that clip plays with a ball that is not
  // there). It also stands in for the two stances the position modules ask for (see STANCES)
  if (p.A.Soccer_Idle) {
    const c = made.ready ||= T.AnimationUtils.subclip(p.A.Soccer_Idle.getClip(), 'Ready', 20, 47, 30), a = L.low = p.mixer.clipAction(c);
    a.setLoop(T.LoopPingPong, Infinity); a.reset(); a.setEffectiveWeight(0); a.play(); a.time = (p.i * 0.37 % 1) * c.duration; a.timeScale = 0.3 + (p.i % 5) * 0.04;
    p.A.Soccer_Idle = p.A.D_Stance = a;
  }
  // everybody at his own point of the loop and at his own pace: men who stop together do not breathe in unison
  { const a = L.easy; a.reset(); a.play(); a.time = ((p.i * 0.618) % 1) * a.getClip().duration; a.timeScale = 0.85 + (p.i * 7 % 10) * 0.03; }
  for (const a of act) if (a) { a.reset(); a.setEffectiveWeight(0); a.play(); }
  for (const [k, n] of [['turnL', 'Turn_L90'], ['turnR', 'Turn_R90']]) { const c = inPlace(T, p, n); if (c) { const a = L[k] = p.mixer.clipAction(c); a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true; p.A[c.name] = a; } }
  return L;
}
export function startOver(a, name, fade) { a.reset(); a.setEffectiveWeight(OVER[name][1]); a.play(); a.fadeIn(Math.max(fade, 0.14)); }
/** The whole mix fades to weight w over `fade` real seconds (0 = at once). */
export function fadeLegs(p, w, fade) { const L = p.legs; L.to = w; L.rate = fade > 0 ? 1 / fade : 1e6; }

// how far the body may be turned away from the way he goes, by speed: any angle up to v1, the shoulders open at v2, square to
// his run from v3 on. A defender keeps his front to the play longest, a forward goes where he runs.
const OPEN = { D: [1.7, 2.9, 3.8], M: [1.3, 2.4, 3.5], A: [1.0, 2.0, 3.1] };
function openAngle(v, role) {
  const [v1, v2, v3] = OPEN[role] || OPEN.M;
  return v <= v1 ? Math.PI : v < v2 ? Math.PI + (0.9 - Math.PI) * ramp(v, v1, v2) : 0.9 * (1 - ramp(v, v2, v3));
}
// V24: ...and that holds for a step or two and for a man close to the play. One who is going somewhere (L.going: his path
// over the next 0.8 s, at a jog or — with the ball far away — at a walk) turns his hips to the run at once, the shoulders a
// little open, the head on the ball: a line that shifted across did it side-stepping, chest to the ball 30 m away.
const GO_NEAR = 2.3, GO_FAR = 1.5, GO_OFF = 0.65, CLOSE = 12, AWAY = 30, HIPS = 0.6, SOON = 1.8;   // m/s near / far from the ball, share of it to stop; m; rad; m/s
/**
 * Turns the body (p.yaw). face = what he looks at (world point or null), want = the heading a position module asks for
 * while he stands (or null). p.aim = the way he is about to play the ball. Returns true while he stands.
 */
export function steer(p, dt, role, face, want, tick) {
  const L = p.legs, m = p.mot, dtM = m.dtM, v = Math.hypot(m.vx, m.vz), vl = Math.hypot(m.lx, m.lz);
  if (!(dtM > 0)) return m.held;
  let eye = face ? Math.atan2(face.x - m.x, face.z - m.z) : null;
  const o = p.open; if (o && eye != null) { if (tick > o.to || tick < o.from - 30) p.open = null; else if (tick > o.from) eye = o.yaw; }   // waiting for a pass, half turned (outfield.js)
  const soon = p.aim == null && Math.hypot(m.nx, m.nz) > SOON ? Math.atan2(m.nx, m.nz) : null;   // V24: about to run off that way
  if (v < 0.25 && vl < 0.45) {
    L.yv = 0; L.side = 0;
    const to = p.aim ?? soon ?? want ?? eye;
    if (!L.turn && to != null && L.w > 0.6) {
      const d = wrap(to - p.yaw), A = Math.abs(d);
      if (A > (p.aim != null ? 0.25 : p.open ? 0.4 : 0.85)) { const a = d > 0 ? L.turnL : L.turnR; if (a) { L.turn = { a, r: 0, d: A > 2.2 && p.aim == null ? d / 2 : d, t: 0, len: Math.min(a.getClip().duration * (A < 1.2 ? 0.8 : 1), p.aim != null ? Math.max(0.25, p.aimIn - 0.1) : 9) }; a.reset(); a.setEffectiveWeight(0); a.play(); } else p.yaw += d * Math.min(1, dt * 4); }
    }
    return true;
  }
  if (L.turn) L.turn.off = true;                                 // he sets off: the legs take over from here
  // moving: the way he will be going in a moment, opened towards what he looks at as far as the speed allows
  let sp = Math.max(vl, v * 0.6), dir = vl > 0.25 ? Math.atan2(m.lx, m.lz) : Math.atan2(m.vx, m.vz);
  if (soon != null && Math.abs(wrap(soon - dir)) > 0.9) { dir = soon; sp = Math.max(sp, Math.hypot(m.nx, m.nz)); }   // V24: he turns back, or sharply: the hips go first
  let to = dir;
  if (p.aim != null) { const max = Math.PI - 2.3 * ramp(sp, 0.8, 3); to = dir + clamp(wrap(p.aim - dir), -max, max); }   // he opens his body to the pass, as far as the run lets him
  else if (eye != null) {
    let rel = wrap(eye - dir);
    // the ball right behind him: he keeps the side he was open to
    if (Math.abs(rel) > 2.65 && L.relS && Math.sign(rel) !== L.relS) rel += 2 * Math.PI * L.relS; else L.relS = Math.sign(rel) || 1;
    const far = Math.hypot(face.x - m.x, face.z - m.z), g = Math.hypot(m.gx, m.gz), on = GO_NEAR + (GO_FAR - GO_NEAR) * ramp(far, CLOSE, AWAY);
    L.going = g > on * (L.going ? GO_OFF : 1);
    let max = openAngle(sp, role) * (1 - 0.7 * ramp(far, 30, 48));
    if (L.going) max = Math.min(max, HIPS + (Math.PI - HIPS) * (1 - ramp(far, 6, CLOSE)));
    to = dir + clamp(rel, -max, max);
  }
  let d = wrap(to - p.yaw);
  // turning right round: over the shoulder the ball is on; any other turn: the short way. And the same way until it is done
  // (V24: chosen again half-way, he unwound and went round by the other side) — unless he goes somewhere else by then
  const A = Math.abs(d);
  if (L.side && A < 0.5) L.side = 0;
  if (!L.side && A > 1) L.side = A > 2.7 && eye != null && Math.abs(wrap(eye - p.yaw)) > 0.3 ? Math.sign(wrap(eye - p.yaw)) : Math.sign(d);
  if (L.side && Math.sign(d) !== L.side) { if (2 * Math.PI - A > 4.2) L.side = Math.sign(d); else d += 2 * Math.PI * L.side; }
  // critically damped, no faster than a body turns at this speed (nor than an eye follows: 8.5 rad/s on screen)
  const om = 7, e = Math.exp(-om * dtM), y = -d, k = (L.yv + om * y) * dtM, max = Math.min((7.5 - 4 * ramp(v, 1.5, 6)) * dtM, 8.5 * dt);
  const step = clamp((y + k) * e - y, -max, max);
  L.yv = clamp((L.yv - om * k) * e, -max / dtM, max / dtM);
  p.yaw = wrap(p.yaw + step);
  return false;
}

const FREE = 4.6, MOST = 6, HURRY = 0.35;                        // strides a second on screen (see below); how unevenly the phase may run
/** x as it is up to a, then ever more slowly towards b. */
const level = (x, a, b) => x <= a ? x : a + (b - a) * (1 - Math.exp((a - x) / (b - a)));
/** One picture of the legs: weights, stride phase and clip times for the way he moves, seen from the way he faces. */
export function stepLegs(p, dt, rate) {
  const L = p.legs, m = p.mot, T = L.T, W = L.W, dtM = m.dtM, k = p.model.scale.y / p.baseScale;
  // the mix as a whole
  if (L.w !== L.to) L.w = L.w < L.to ? Math.min(L.to, L.w + dt * L.rate) : Math.max(L.to, L.w - dt * L.rate);
  if (L.w < 1 && !LEG_CLIPS.has(p.cur) && !OVER_LEGS.has(p.cur)) L.w = Math.max(L.w, 1 - p.A[p.cur].getEffectiveWeight());   // the two always add up: less than all of it shows the skeleton's rest pose
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw), v = Math.hypot(m.vx, m.vz), vk = v / k;
  const go = v < 0.06 ? 0 : clamp(vk / 1.15, 0, 1);              // below a walk the steps get shorter: part of the stance stays in
  // V24: in fast-forward the longer-striding gaits start earlier: a jog at 4x would need five short steps a second and more
  const play = dt > 0 ? dtM / dt : 1, gk = vk * (1 + 0.16 * clamp(play - 2, 0, 3.5));
  T.fill(0);
  if (go > 0) {
    const a = Math.atan2(m.vx * c - m.vz * s, m.vx * s + m.vz * c), A = Math.abs(a) / (Math.PI / 4), left = a > 0, q = Math.min(3, Math.floor(A)), u = A - q;
    for (let e = 0; e < 2; e++) {
      const w = go * (e ? u : 1 - u), at = q + e; if (w <= 0) continue;
      if (at === 0) {                                            // forward: walk, jog, run, sprint (on the ball: short dribbling steps in place of the jog)
        const jog = ramp(gk, 1.65, 2.3), run = ramp(gk, 2.7, 4.0), spr = ramp(gk, 4.6, 6.0), own = L.own;
        const rj = own ? run * (1 - own) + ramp(gk, 3.6, 5.0) * own : run;
        T[K.Walk2] += w * (1 - jog); T[K.Jog_Forward] += w * jog * (1 - rj) * (1 - own); T[K.Dribble] += w * jog * (1 - rj) * own;
        T[K.Run] += w * jog * rj * (1 - spr); T[K.Sprint] += w * jog * rj * spr;
      } else if (at === 1) T[left ? K.Jog_Diag_FL : K.Jog_Diag_FR] += w;
      else if (at === 2) { const f = ramp(gk, 1.7, 3.2); T[left ? K.Strafe_Left : K.Strafe_Right] += w * f; T[left ? K.Strafe_Walk_L : K.Strafe_Walk_R] += w * (1 - f); }
      else if (at === 3) T[left ? K.Jog_Diag_BL : K.Jog_Diag_BR] += w;
      else T[K.Jog_Backward] += w;
    }
  }
  const f = 1 - Math.exp(-Math.min(dtM * 9, dt * 16));
  let len = 0, sum = 0, lf = 0, ll = 0;
  for (let i = 0; i < W.length; i++) {
    W[i] += (T[i] - W[i]) * f; if (W[i] < 0.012 && T[i] === 0) W[i] = 0;
    if (W[i] > 0) { const l = W[i] * CLIP[NODES[i]][0] * L.D[i] / CLIP[NODES[i]][1]; sum += W[i]; len += l; lf += l * WAY[i][0]; ll += l * WAY[i][1]; }
  }
  len = Math.max(Math.hypot(lf, ll), len * 0.7);                 // V24: half a side-step and half a diagonal make a shorter stride than either
  // metres covered -> strides. V24: in fast-forward the strides get longer, not only quicker: up to FREE strides a second on
  // screen every metre is stepped out; beyond that the rate levels off at MOST (a sprinter at 6x would need 17, which at 60
  // pictures a second is only flicker) and `far` says how much longer than the clip's the stride has to be. That is made
  // up where a runner does it, off the ground: the phase hurries through the stance and lingers in the flight, and
  // plantFeet() puts each foot down for a moment, on one spot, and carries it clear of the grass in between
  const full = len > 0.05 ? vk / len : 0, most = Math.min(MOST, 0.2 / Math.max(dt, 1e-3));
  const cad = play > 0 ? level(level(full, 2.4, 2.8) * play, Math.min(FREE, most * 0.8), most) / play : 0, far = cad > 0 ? Math.min(full / cad, 4) : 1;
  // a ball to be played on the run (p.stride = its moment, match seconds from now): the last steps before it get a little
  // longer or shorter so that the standing foot is down, under the body, at the touch
  if (p.stride > 0.04 && cad > 0.5) { let e = ((p.strideFoot || 0) - L.ph - cad * p.stride) % 1; if (e < -0.5) e += 1; else if (e > 0.5) e -= 1; L.adj = clamp(e / (cad * p.stride), -0.3, 0.35); }
  else L.adj = 0;
  p.stride = 0; L.cad = cad * (1 + L.adj);                        // strides a match second (ball.js times the dribbler's touches with it)
  const hurry = clamp(far - 1, 0, HURRY), mean = L.cad * dtM / Math.sqrt(1 - hurry * hurry), at = x => mean * (1 + hurry * Math.cos(4 * Math.PI * x));
  const adv = at(L.ph + at(L.ph) / 2);
  L.ph = (L.ph + adv) % 2; L.adv = adv; L.far = far; L.play = play; L.len = len * k;
  const idle = Math.max(0, 1 - sum);
  let best = -1, bw = 0;
  for (let i = 0; i < W.length; i++) {
    const a = L.act[i]; if (!a) continue;
    a.setEffectiveWeight(W[i] * L.w);
    if (W[i] <= 0) continue;
    const C = CLIP[NODES[i]], per = L.D[i] / C[1];
    let t = (L.ph + C[2]) * per - adv * per; t %= L.D[i]; if (t < 0) t += L.D[i];
    a.time = t; a.timeScale = dt > 0 ? Math.max(adv * per / dt, 1e-5) : 1e-5;   // the mixer's own update brings it to the new phase
    const w = W[i] + (p.cur === NODES[i] ? 0.12 : 0); if (w > bw) { bw = w; best = i; }
  }
  stepStance(p, L, idle, dt, dtM);
  if (LEG_CLIPS.has(p.cur)) p.cur = best < 0 || idle > (STANCES.has(p.cur) ? 0.4 : 0.55) ? (L.alert > 0.75 ? 'D_Stance' : 'Breathing_Idle') : NODES[best];   // the name the rest of the code reads
}
// the standing part: at ease or ready (knees bent, arms out — the more, the nearer the play), and the steps of a turn on the spot
function stepStance(p, L, idle, dt, dtM) {
  L.alert += (L.ready - L.alert) * (1 - Math.exp(-dt * 5));
  const t = L.turn;
  if (t) {
    t.t += Math.min(dtM * 1.1, dt * 2.2);
    const u = Math.min(1, t.t / t.len), r = ramp(u, 0, 1);
    if (!t.off) p.yaw = wrap(p.yaw + t.d * (r - t.r));
    t.r = r;
    L.tw += ((t.off || u > 0.9 ? 0 : 1) - L.tw) * (1 - Math.exp(-dt * 14));
    t.a.time = u * t.a.getClip().duration * 0.999; t.a.timeScale = 1e-5;
    if ((t.off || u >= 1) && L.tw < 0.03) { t.a.stop(); L.turn = null; L.tw = 0; } else t.a.setEffectiveWeight(idle * L.w * L.tw);
  }
  const w = idle * L.w * (1 - L.tw), al = L.low ? L.alert : 0;
  L.easy.setEffectiveWeight(w * (1 - al)); if (L.low) L.low.setEffectiveWeight(w * al);
}
/** The body leans with the acceleration, like a runner: into a curve, forward setting off, back when braking. */
export function leanLegs(p, dt, free) {
  const m = p.mot, k = free ? 0.03 : 0, s = Math.sin(p.yaw), c = Math.cos(p.yaw), f = 1 - Math.exp(-dt * 9);
  let fw = (m.ax * s + m.az * c) * k, lf = (m.ax * c - m.az * s) * k; const n = Math.hypot(fw, lf), max = 0.2; if (n > max) { fw *= max / n; lf *= max / n; }
  p.tilt = (p.tilt || 0) + (fw - (p.tilt || 0)) * f; p.lean = (p.lean || 0) + (-lf - (p.lean || 0)) * f;
  p.model.rotation.x = p.tilt; p.model.rotation.z = p.lean;
}

// ---------------------------------------------------------------- planted feet
// While he speeds up, brakes or turns, a foot that is on the grass still drifts a little under a mixed stride. The
// planted foot is pinned: from the moment it lands its toe stays on that spot of the pitch (and pointing the same way)
// and hip and knee give way for it (two-bone solution), then it is let go as it leaves the ground.
// V24: in fast-forward (stepLegs: `far`) the grass passes faster than a foot can follow. There a foot is on the ground only as
// long as the leg can hold it on one spot — it lands ahead of where the clip has it and leaves behind it, one picture at the
// least — and for the rest of the stride it is carried clear of the grass, in longer steps.
const PIN_MAX = 0.34, HOLD = 0.2, CLEAR = 0.12, SOLE = 0.035, HEEL = 0.75;    // m: how far a planted foot may be from the clip's; ...either side of mid-stance, in fast-forward; height of the toe in between; and on the ground; how far the heel may come up (rad)
let _v = null;                                                   // scratch, made once
const near = x => { x %= 1; return x < -0.5 ? x + 1 : x > 0.5 ? x - 1 : x; };
function rigFeet(T, p) {
  const g = n => p.model.getObjectByName('mixamorig5' + n);
  const leg = s => ({ up: g(s + 'UpLeg'), knee: g(s + 'Leg'), foot: g(s + 'Foot'), toe: g(s + 'ToeBase'), on: false, kn: 0, x: 0, z: 0, yaw: 0, ox: 0, oz: 0, oy: 0, ax: 0, az: 0, bf: 0, bl: 0,
    q0: new T.Quaternion(), q1: new T.Quaternion(), q2: new T.Quaternion(), moved: false });
  const F = [leg('Left'), leg('Right')];
  _v ||= { H: new T.Vector3(), K: new T.Vector3(), A: new T.Vector3(), B: new T.Vector3(), t: new T.Vector3(), n: new T.Vector3(), a: new T.Vector3(), b: new T.Vector3(), up: new T.Vector3(0, 1, 0),
    q: new T.Quaternion(), r: new T.Quaternion(), wp: new T.Quaternion(), wu: new T.Quaternion(), wk: new T.Quaternion(), wf: new T.Quaternion(), s: new T.Vector3() };
  return ((p.legs || p.steps).feet = F.every(l => l.up && l.knee && l.foot && l.toe) ? F : null);
}
/** Before the mixer's update: the bones back as the mixer left them (it only writes what has changed). */
export function freeFeet(p) {
  const F = (p.legs || p.steps)?.feet; if (!F) return;
  for (const l of F) if (l.moved) { l.up.quaternion.copy(l.q0); l.knee.quaternion.copy(l.q1); l.foot.quaternion.copy(l.q2); l.moved = false; }
}
/** After the mixer's update. */
export function plantFeet(T, p, dt) {
  const L = p.legs || p.steps, F = L.feet === undefined ? rigFeet(T, p) : L.feet, m = p.mot; if (!F || !m) return;
  const v = Math.hypot(m.vx, m.vz), k = p.model.scale.y / p.baseScale, wide = 0.32 - 0.11 * ramp(v, 1.6, 2.6) - 0.04 * ramp(v, 2.8, 4.5);
  const run = L.w > 0.5 && v > 0.15 && p.model.position.y < 0.02, quick = Math.max(1, L.play / 1.5), sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  // metres of grass that pass a planted foot in a stride beyond what the clip's own foot does, and so for how much of the
  // stride (either side of the middle of its stance) it can stay on one spot: one picture at the least
  const slack = L.adv > 1e-5 ? Math.max(0, v * m.dtM / L.adv - L.len) : 0, hold = Math.max(HOLD * k / Math.max(slack, 0.01), L.adv / 2);
  for (let i = 0; i < 2; i++) {
    const l = F[i], off = near(L.ph - (L.at ? L.at[2 * i] : i * 0.5)), o = Math.abs(off), half = L.at ? L.at[2 * i + 1] : wide, stand = L.at ? half + 0.05 : Math.max(half, off < 0 ? 0.3 : 0.2);
    const fast = run && hold < half, less = fast ? ramp(half - hold, 0, 0.06) : 0, ux = fast ? m.vx / v : 0, uz = fast ? m.vz / v : 0;
    if (!fast && !l.on && (!run || o > 0.5 || off > 0) && Math.hypot(l.ox, l.oz) < 0.004 && Math.abs(l.oy) < 0.02 && Math.abs(l.kn) < 0.02) { l.ox = l.oz = l.oy = l.kn = 0; continue; }
    l.toe.updateWorldMatrix(true, false);
    const e = l.toe.matrixWorld.elements, tx = e[12], ty = e[13], tz = e[14];
    let dy = 0; const reach = PIN_MAX * k;
    if (run && (fast ? off > -hold && off <= hold && !(l.on && Math.hypot(l.x - tx, l.z - tz) > reach) : (1 - ramp(o, stand * 0.9, stand * 1.15)) * (1 - ramp(ty / k, 0.05, 0.085)) > 0.5)) {
      if (!l.on) {                                               // it lands: there it stays
        l.on = true; if (fast) { l.ox = l.bf * sy + l.bl * cy - ux * slack * off; l.oz = l.bf * cy - l.bl * sy - uz * slack * off; }
        l.x = tx + l.ox; l.z = tz + l.oz; l.yaw = p.yaw + l.oy; l.ax = l.ox; l.az = l.oz;
      }
      l.ox = l.x - tx; l.oz = l.z - tz; const D = Math.hypot(l.ox, l.oz);
      if (D > reach) { l.ox *= reach / D; l.oz *= reach / D; l.x = tx + l.ox; l.z = tz + l.oz; }   // too far for the leg: the foot slides the rest
      l.oy = clamp(wrap(l.yaw - p.yaw), -0.6, 0.6);
      if (fast) dy = Math.min(0, SOLE * k - ty) * less;
    } else {
      if (l.on) {
        // it leaves. V24: the next step lands as far to one side of the clip's foot as this one has drifted to the other
        l.on = false; const x = -(l.ax + l.ox) * 0.3, z = -(l.az + l.oz) * 0.3;
        l.bf += x * sy + z * cy; l.bl += x * cy - z * sy; const q = 0.14 * k / (Math.hypot(l.bf, l.bl) || 1); if (q < 1) { l.bf *= q; l.bl *= q; }
      }
      // in the air: towards the next landing, and in fast-forward a longer stride, clear of the grass
      const u = less * ((tx - p.pos.x) * ux + (tz - p.pos.z) * uz) * Math.min(0.25, 0.5 * slack / Math.max(L.len, 0.1)), w = run && off < 0 ? ramp(off, -stand - 0.2, -stand) : 0;
      const f = Math.max(less, 1 - Math.exp(-dt * quick * 24));
      l.ox += (ux * u + (l.bf * sy + l.bl * cy) * w - l.ox) * f; l.oz += (uz * u + (l.bf * cy - l.bl * sy) * w - l.oz) * f; l.oy -= l.oy * f;
      if (fast) dy = Math.max(0, CLEAR * k * (0.5 + 0.5 * ramp(o, hold, hold + 0.08)) - ty) * less;
    }
    pin(l, l.ox * L.w, dy * L.w, l.oz * L.w, l.oy * L.w, tx, ty, tz, fast ? 1 : dt * (dt > 0 ? clamp(m.dtM / dt, 1, 3) : 1));
  }
}
// The keeper chooses his clips himself (gk.js); his feet are planted in the same way.
// clip: [ground speed of a planted foot, m/s; middle and half-length of the stance, in strides: left foot, right foot]
const WALK = [1.52, 0.55, 0.27, 0.07, 0.3], JOG = [2.33, 0.44, 0.18, 0.957, 0.185], BACKWARD = [2.05, 0.565, 0.24, 0.025, 0.235];
const STEPS = { GK_Side_A: [1.38, 0.265, 0.325, 0.85, 0.37], GK_Side_B: [1.57, 0.825, 0.31, 0.34, 0.415], GK_Step_Left: [1.82, 0.295, 0.355, 0.85, 0.275], GK_Step_Right: [1.82, 0.85, 0.275, 0.295, 0.355],
  Walk2: WALK, GK_ReadyWalk: WALK, GK_HoldWalk: WALK, Jog_Forward: JOG, GK_HoldJog: JOG, Jog_Backward: BACKWARD, GK_ReadyBack: BACKWARD, Run: [3.92, 0.545, 0.145, 0.045, 0.17], Sprint: [5.3, 0.445, 0.155, 0.975, 0.165] };
/** Clip speed for `x` strides a second: in fast-forward it levels off, as in stepLegs(). */
export const strideRate = x => level(x, FREE, MOST);
/** After the mixer's update, for the keeper: rate = match seconds per real second, short = how much of a full step he takes. */
export function plantKeeper(T, p, dt, rate, short) {
  const L = p.steps ||= { w: 0, ph: 0, adv: 0, len: 1, play: 1, at: null }, m = p.mot ||= {}, S = STEPS[p.cur], a = p.A[p.cur], dtM = dt * rate;
  L.w = clamp(L.w + (S && p.busy <= 0 ? dt : -dt) * 8, 0, 1); if (!(dtM > 0)) return;
  const dx = p.pos.x - (m.x ?? p.pos.x), dz = p.pos.z - (m.z ?? p.pos.z); m.x = p.pos.x; m.z = p.pos.z;
  if (Math.hypot(dx, dz) > 12 * dtM + 0.3) { L.w = 0; return; }   // a cut
  m.vx = dx / dtM; m.vz = dz / dtM; m.dtM = dtM;
  if (S) { const D = a.getClip().duration; L.at = [S[1], S[2], S[3], S[4]]; L.ph = a.time / D; L.adv = a.timeScale * dt / D; L.len = S[0] * D * short * p.model.scale.y / p.baseScale; L.play = rate; }
  plantFeet(T, p, dt);
}
// the angle between sides a and b of a triangle whose third side is c
const corner = (a, b, c) => Math.acos(clamp((a * a + b * b - c * c) / (2 * a * b), -1, 1));
// moves the toe by (dx, dy, dz) and turns the foot by `yaw` about it: hip and knee follow
function pin(l, dx, dy, dz, yaw, tx, ty, tz, dt) {
  const V = _v, { H, K, A, B, n, a, b, q, r, wp, wu, wk, wf } = V;
  H.setFromMatrixPosition(l.up.matrixWorld); K.setFromMatrixPosition(l.knee.matrixWorld); A.setFromMatrixPosition(l.foot.matrixWorld);
  l.up.parent.matrixWorld.decompose(a, wp, V.s);
  wu.copy(wp).multiply(l.up.quaternion); wk.copy(wu).multiply(l.knee.quaternion); wf.copy(wk).multiply(l.foot.quaternion);
  r.setFromAxisAngle(V.up, yaw); wf.premultiply(r);
  B.copy(A); B.x -= tx; B.y -= ty; B.z -= tz; B.applyQuaternion(r); B.x += tx + dx; B.y += ty + dy; B.z += tz + dz;       // where the ankle has to be
  const l1 = H.distanceTo(K), l2 = K.distanceTo(A), d0 = H.distanceTo(A), far = (l1 + l2) * 0.985;
  // V24: farther than the leg is long: the heel comes up, as when a foot pushes off (it used to be dragged along on a straight leg)
  if (H.distanceTo(B) > far) {
    const t = V.t.set(tx + dx, ty + dy, tz + dz); a.subVectors(B, t); b.subVectors(H, t);
    const w = a.length(), h = b.length(), th = clamp(a.angleTo(b) - corner(w, h, far), 0, HEEL);
    n.crossVectors(a, b); if (n.lengthSq() > 1e-8) { r.setFromAxisAngle(n.normalize(), th); wf.premultiply(r); B.copy(a.applyQuaternion(r)).add(t); }
  }
  const d1 = Math.min(H.distanceTo(B), (l1 + l2) * 0.998);
  a.subVectors(K, H); b.subVectors(A, K); n.crossVectors(a, b); if (n.lengthSq() < 1e-8) return; n.normalize();
  // how much more the knee bends — eased: on a nearly straight leg a centimetre is worth twenty degrees of knee, and it would
  // jerk — and how much the thigh swings for that
  const b0k = corner(l1, l2, d0); l.kn += clamp(b0k - corner(l1, l2, d1) - l.kn, -4 * dt, 4 * dt);
  const kn = l.kn, d = Math.sqrt(l1 * l1 + l2 * l2 - 2 * l1 * l2 * Math.cos(Math.min(Math.PI - 0.02, b0k - kn))), h = corner(l1, d0, l2) - corner(l1, d, l2);
  l.q0.copy(l.up.quaternion); l.q1.copy(l.knee.quaternion); l.q2.copy(l.foot.quaternion); l.moved = true;
  a.subVectors(A, H).normalize(); b.subVectors(B, H).normalize(); q.setFromUnitVectors(a, b);
  r.setFromAxisAngle(n, h).premultiply(q); wu.premultiply(r);
  r.setFromAxisAngle(n, h + kn).premultiply(q); wk.premultiply(r);
  l.up.quaternion.copy(wp.invert()).multiply(wu); l.knee.quaternion.copy(wu.invert()).multiply(wk); l.foot.quaternion.copy(wk.invert()).multiply(wf);
}
