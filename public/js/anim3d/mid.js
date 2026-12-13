// V18: 3D animation rules for midfielders (defensive, central, attacking and wide). Loaded by stadium3d.js through ./index.js.
// Hooks (all optional). Return undefined to fall back to the shared default behaviour in stadium3d.js.
//  clipForAct(p, a, ctx)  -> [clip, duration, fallbackClip, fallbackDuration] | null (no clip) | undefined (default)
//  locomotion(p, m, ctx)  -> true when this hook already chose and played the animation for this frame
//                            m = { speed, real, rate, dt, faceTo, prevReal }
//
// What a midfielder does here:
//  - receives the ball with the part of the body that fits its height (foot swivel, thigh, high-ball cushion, head),
//    facing where it comes from, then opens up towards where he plays next; a one-touch pass gets no receive clip
//    (it would block the pass) and on the run the first touch is taken in stride;
//  - picks the kick by distance and running speed: planted side-foot pass, quick jab on the move, in-stride kick,
//    full strike for long balls, switches, crosses and shots; set pieces (corner, free kick, kick-off) from a standstill;
//  - the body turns to face the target before the foot meets the ball;
//  - standing poke tackles (a slide only for some fouls and for desperate tackles at speed);
//  - Spin only when he really beats a man (the engine's 'dribble' = 'beat'), and not again for a while;
//  - checks his shoulders (head turns) before a pass reaches him and now and then while his team has the ball;
//  - bursts (Idle_Sprint) and sharp stops (Run_Stop) when offering for the ball, but not every few ticks;
//  - frustration after a shot of his goes wide/over or is saved.
// Switch off with window.__midOff = true (for before/after measurements). Measurements: window.__rfAnim_mid = {}.

const KICK_KINDS = new Set(['pass', 'long', 'through', 'cross', 'clear', 'throw', 'shot', 'header', 'volley', 'pen']);
// contact moments of the extra clips used here (measured on the clips: knee/foot highest, foot fastest)
const MID_CONTACT = { Knee_Ball: 0.5, Trap_D: 1.27, Kick_B: 0.43 };
// clips played standing: when the engine carries him off at pace they give way to running legs
const MID_STANDING = new Set(['Knee_Ball', 'Trap_D', 'Trap_C', 'Receive_Ball', 'Header_Stand', 'Soccer_Pass']);
const KICK_CLIPS = new Set(['Pass_Run', 'Soccer_Pass', 'Strike', 'Strike_Run', 'Kick_Soccerball', 'Kick_B', 'Penalty_Kick', 'Penalty_B', 'Throw_In', 'Header_Stand', 'Header_Jump', 'Header_A', 'Soccer_Header']);
const RECV_CLIPS = new Set(['Receive_Ball', 'Trap_C', 'Trap_D', 'Knee_Ball', 'Header_Stand']);
const TACKLE_CLIPS = new Set(['Kick_B', 'Kick_Soccerball', 'Soccer_Tackle', 'Slide_Tackle']);
const MOVING = new Set(['Walk2', 'Jog_Forward', 'Run', 'Sprint', 'Dribble', 'Jog_Backward', 'Strafe_Left', 'Strafe_Right', 'Strafe_Walk_L', 'Strafe_Walk_R', 'Jog_Diag_FL', 'Jog_Diag_FR', 'Jog_Diag_BL', 'Jog_Diag_BR']);
const OWN_FEET = new Set(['Strike_Run', 'Run_Turn_180', 'Turn_L90', 'Turn_R90', 'Slide_Tackle', 'Run_Stop', 'Idle_Sprint', 'Soccer_Tackle', 'Header_Jump', 'Spin']);
const IDX0 = 8, A_SPEED = 10;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const now = () => performance.now() / 1000;
const off = () => typeof window !== 'undefined' && window.__midOff;
const actT = a => a[0] - 1 + (a[1] || 0);
const keyOf = a => a[0] + ':' + a[1] + ':' + a[2] + ':' + a[3];

function S(p) {
  return p.midS || (p.midS = { plans: new Map(), lastSpin: -99, lastStop: -99, lastBurst: -99, lastRecv: -99, scan: null, headAng: 0,
    nextScan: now() + 2 + (p.i % 5), scanned: new Set(), moods: new Set(), lastPh: null, prevCur: null, active: null });
}
const rateOf = st => Math.max(1, st.hz * (st.slow || 1));            // match ticks per real second
const tsOf = (st, clamp) => clamp((st.hz / 10) * (st.slow || 1) * 0.55, 1, 2);

// where player i and the ball are at tick t (field metres)
function posAt(ctx, i, t) {
  const s = ctx.sample(t); if (!s) return null;
  const L = k => (s.a[k] + (s.b[k] - s.a[k]) * s.t) / 10;
  return { x: L(IDX0 + 2 * i), y: L(IDX0 + 2 * i + 1), bx: L(2), by: L(3), owner: s.t < 0.5 ? s.a[5] : s.b[5] };
}
// how fast (m/s of match time) and which way he really moves at tick t
function motionAt(ctx, i, t) {
  const a = posAt(ctx, i, t - 1), b = posAt(ctx, i, t);
  if (!a || !b) return { v: 0, dir: 0 };
  const dx = b.x - a.x, dy = b.y - a.y;
  return { v: Math.hypot(dx, dy) / 0.1, dir: Math.atan2(dx, dy) };
}
// the same player's next action after a (within 4 s of match time)
function nextOwn(ctx, a) {
  const t = actT(a);
  for (const b of ctx.actsBetween(t, t + 40)) if (b !== a && b[3] === a[3] && actT(b) > t) return b;
  return null;
}

/** The clip for one of a midfielder's actions, with the way he should face. */
function decide(p, a, ctx) {
  const { st, clamp } = ctx;
  const kind = a[2], o = String(a[12] || ''), rs = a[13] || '', apex = (a[9] || 0) / 10, t = actT(a);
  const rate = rateOf(st), ts = tsOf(st, clamp);
  const mo = motionAt(ctx, p.i, t), v = mo.v;
  const dx = (a[7] - a[5]) / 10, dy = (a[8] - a[6]) / 10, dist = Math.hypot(dx, dy), dirYaw = Math.atan2(dx, dy);
  const turn = Math.abs(wrap(dirYaw - mo.dir));
  const plan = { t, kind, clip: undefined, face: null, faceAfter: null, why: '' };

  if (KICK_KINDS.has(kind)) {
    if (kind === 'header' || kind === 'pen' || kind === 'throw' || rs === 'throw' || rs === 'pen') return plan; // shared defaults
    plan.face = dist > 0.5 ? dirYaw : null;
    const shot = kind === 'shot' || kind === 'volley';
    const big = shot || kind === 'long' || kind === 'cross' || kind === 'clear' || apex > 1.5 || dist > 25;
    if (rs === 'corner') { plan.clip = ['Strike', 0.95, 'Kick_Soccerball', 0.5]; plan.why = 'corner'; }
    else if (rs === 'fk') { plan.clip = big ? ['Strike', 0.95, 'Kick_Soccerball', 0.5] : ['Soccer_Pass', 0.75, 'Kick_Soccerball', 0.5]; plan.why = 'fk'; }
    else if (rs === 'kickoff') { plan.clip = ['Soccer_Pass', 0.75, 'Kick_Soccerball', 0.5]; plan.why = 'kickoff'; }
    else if (big) {
      // the full strike: in stride when he arrives running (towards it, or too fast to plant), planted otherwise
      plan.clip = (v > 2.5 && turn < 0.9) || v > 3.6 ? ['Strike_Run', 0.85, 'Strike', 0.95] : ['Strike', 0.95, 'Kick_Soccerball', 0.5];
      plan.why = shot ? 'shot' : 'long';
    } else if (v < 1.0) { plan.clip = ['Soccer_Pass', 0.75, 'Kick_Soccerball', 0.5]; plan.why = 'pass-stand'; }
    else if ((v >= 2.2 && turn < 1.1) || v > 2.8) { plan.clip = ['Strike_Run', 0.8, 'Kick_Soccerball', 0.5]; plan.why = 'pass-stride'; }
    else { plan.clip = ['Kick_Soccerball', 0.5, 'Soccer_Pass', 0.6]; plan.why = 'pass-quick'; }
    // a kick in stride cannot turn the body far from where he runs: the foot (inside/outside) does the rest
    if (plan.clip[0] === 'Strike_Run' && plan.face != null) plan.face = mo.dir + clamp(wrap(dirYaw - mo.dir), -0.7, 0.7);
    return plan;
  }

  if (kind === 'ctrl' || kind === 'int') {
    if (o === 'gk') { plan.clip = null; return plan; }
    // where the ball comes from (a few ticks before the touch) and where he will play it next
    const pb = posAt(ctx, p.i, t - 3), me = posAt(ctx, p.i, t);
    if (pb && me && Math.hypot(pb.bx - me.x, pb.by - me.y) > 0.6) plan.face = Math.atan2(pb.bx - me.x, pb.by - me.y);
    const nx = nextOwn(ctx, a), gap = nx ? (actT(nx) - t) / rate : 9;
    if (nx && KICK_KINDS.has(nx[2])) { const ddx = (nx[7] - nx[5]) / 10, ddy = (nx[8] - nx[6]) / 10; if (Math.hypot(ddx, ddy) > 1) plan.faceAfter = Math.atan2(ddx, ddy); }
    const ballV = (a[A_SPEED] || 0) / 10;
    if (nx && KICK_KINDS.has(nx[2]) && gap < 0.55) { plan.clip = null; plan.why = 'one-touch'; return plan; }   // first time: the pass is the touch
    if (v > 2.6) { plan.clip = null; plan.why = 'in-stride'; return plan; }                                     // touch taken on the run
    const fits = d => gap > d / ts + 0.12;                                                                      // the clip ends before his next move
    if (apex > 1.7) { plan.clip = fits(1.0) ? ['Header_Stand', 1.0, 'Knee_Ball', 0.85] : null; plan.why = 'head'; return plan; }
    if (apex > 0.9) { plan.clip = fits(1.7) ? ['Trap_D', 1.7, 'Knee_Ball', 0.85] : fits(0.85) ? ['Knee_Ball', 0.85, 'Receive_Ball', 1.25] : null; plan.why = 'high'; return plan; }
    if (apex > 0.35) { plan.clip = fits(0.85) ? ['Knee_Ball', 0.85, 'Receive_Ball', 1.25] : null; plan.why = 'thigh'; return plan; }
    // a ground pass: the receive with a swivel only for a firm ball to a (nearly) still player, and not every time
    if (v < 1.6 && (ballV > 6 || o === 'heavy') && fits(1.25) && now() - S(p).lastRecv > 4) { plan.clip = ['Receive_Ball', 1.25, null, 0]; plan.why = 'ground'; return plan; }
    plan.clip = null; plan.why = 'ground-plain'; return plan;
  }

  if (kind === 'dribble') {
    // the engine only sends 'dribble' when the carrier beats a tackle: a spin past him, unless he is flying already
    const nx = nextOwn(ctx, a), gap = nx ? (actT(nx) - t) / rateOf(st) : 9;
    plan.clip = o === 'beat' && v < 4.5 && now() - S(p).lastSpin > 6 && gap > 0.9 / tsOf(st, clamp) + 0.2 ? ['Spin', 0.9, null, 0] : null;
    plan.face = mo.dir; plan.why = 'beat';
    return plan;
  }

  if (kind === 'tackle') {
    const me = posAt(ctx, p.i, t);
    if (me) plan.face = Math.atan2(a[5] / 10 - me.x, a[6] / 10 - me.y);
    // there is no standing-tackle clip (all the tackle clips go to ground): a quick poke of the foot at the ball
    const slide = (o === 'foul' && v > 3 && a[0] % 2 === 0) || (o === 'won.out' && v > 3.5 && a[0] % 3 === 0);
    // at full pace he just takes the ball in his stride (a standing poke would skate across the grass)
    plan.clip = slide ? ['Slide_Tackle', 1.2, 'Soccer_Tackle', 1.2] : v < 3.2 ? ['Kick_B', 0.55, 'Kick_Soccerball', 0.55] : null;
    plan.why = slide ? 'slide' : plan.clip ? 'poke' : 'run-through';
    return plan;
  }
  return plan;   // block, save...: shared defaults
}

// ---------------------------------------------------------------- head turns (shoulder checks)
// The mixer overwrites the bones every frame, so the head turn is added right after the mixer's own update.
function headRig(p, ctx) {
  const s = S(p);
  if (s.head === undefined) {
    s.head = null; s.neck = null;
    p.model.traverse(o => { if (!o.isBone) return; if (!s.head && /Head$/.test(o.name)) s.head = o; if (!s.neck && /Neck$/.test(o.name)) s.neck = o; });
    if (s.head && p.mixer && !p.mixer.__midWrapped) {
      // the mixer only writes a bone when its animated value changes, so last frame's turn is taken off first
      // (otherwise a still pose would keep adding it up)
      const up = p.mixer.update.bind(p.mixer), axis = new ctx.THREE.Vector3(0, 1, 0), q = new ctx.THREE.Quaternion();
      const baseH = new ctx.THREE.Quaternion(), baseN = new ctx.THREE.Quaternion(); let turned = false;
      p.mixer.update = dt => {
        if (turned) { s.head.quaternion.copy(baseH); if (s.neck) s.neck.quaternion.copy(baseN); turned = false; }
        const r = up(dt), ang = s.headAng || 0;
        if (Math.abs(ang) > 1e-3) {
          baseH.copy(s.head.quaternion); if (s.neck) baseN.copy(s.neck.quaternion); turned = true;
          s.head.quaternion.multiply(q.setFromAxisAngle(axis, ang * 0.6)); if (s.neck) s.neck.quaternion.multiply(q.setFromAxisAngle(axis, ang * 0.4));
        }
        return r;
      };
      p.mixer.__midWrapped = true;
    }
  }
  return s.head;
}
function startScan(s, side, amp, dur) { s.scan = { t0: now(), dur, amp: side * amp }; }
function stepScan(s) {
  if (!s.scan) { s.headAng = 0; return; }
  const u = (now() - s.scan.t0) / s.scan.dur;
  if (u >= 1) { s.scan = null; s.headAng = 0; return; }
  s.headAng = s.scan.amp * Math.sin(Math.PI * u);
}

// ---------------------------------------------------------------- measurements (window.__rfAnim_mid = {})
function measure(p, m, ctx, ph, prevPh) {
  const M = window.__rfAnim_mid; if (!M) return;
  const { st, CONTACT } = ctx;
  // legs against body speed (same rule as the shared slide check)
  M.frames = (M.frames || 0) + 1;
  const tb = p.A.Trot_Base ? p.A.Trot_Base.getEffectiveWeight() : 0;
  const stride = ctx.strideOf(p, p.cur);
  let bad = false;
  if (stride) { const legs = stride / (1 + tb) * (p.A[p.cur].timeScale || 1); bad = m.speed > 0.3 && Math.abs(legs - m.speed) / Math.max(m.speed, legs) > 0.35; }
  else bad = m.speed > 0.6 && !OWN_FEET.has(p.cur);
  if (bad) { M.slide = (M.slide || 0) + 1; (M.slideBy ||= {})[p.cur] = (M.slideBy[p.cur] || 0) + 1; }
  if (p.cur === 'Spin') M.spinFrames = (M.spinFrames || 0) + 1;
  if (S(p).headAng) M.scanFrames = (M.scanFrames || 0) + 1;
  if (ph == null || prevPh == null || ph <= prevPh || ph - prevPh > 30) return;
  for (const a of ctx.actsBetween(prevPh, ph)) {
    if (a[3] !== p.i || actT(a) <= prevPh) continue;
    const kind = a[2], o = String(a[12] || ''), t = actT(a), cur = p.cur, busy = p.busy > 0;
    const v = motionAt(ctx, p.i, t).v;
    const C = M.k ||= {}; const c = C[kind] ||= { n: 0, ok: 0, clip: 0 };
    c.n++;
    const inClip = busy && !MOVING.has(cur) && cur !== 'Breathing_Idle';
    if (inClip) { c.clip++; (M.clips ||= {})[kind + '>' + cur] = (M.clips[kind + '>' + cur] || 0) + 1; }
    const mis = r => { (M.mis ||= {})[r] = (M.mis[r] || 0) + 1; };
    let ok = false, faceTo = null;
    const dx = (a[7] - a[5]) / 10, dy = (a[8] - a[6]) / 10;
    if (KICK_KINDS.has(kind)) {
      ok = inClip && KICK_CLIPS.has(cur);
      if (!ok) mis(inClip ? 'kick-wrongclip:' + cur : 'kick-noclip');
      if (inClip && cur === 'Strike_Run' && v < 1) mis('stride-kick-standing');
      if (inClip && cur === 'Soccer_Pass' && v > 3.5) mis('standing-pass-at-speed');
      if (Math.hypot(dx, dy) > 1) faceTo = Math.atan2(dx, dy);
    } else if (kind === 'ctrl' || kind === 'int') {
      const nx = nextOwn(ctx, a), gap = nx ? (actT(nx) - t) / rateOf(st) : 9, h = (a[9] || 0) / 10;
      if (o === 'gk') ok = true;
      else if (v > 2.6 || (nx && KICK_KINDS.has(nx[2]) && gap < 0.55)) ok = !inClip;     // in stride / one touch: no standing clip
      else ok = inClip ? RECV_CLIPS.has(cur) : h < 0.35;                                  // still: a receive (or a plain ground touch)
      if (inClip && h < 0.35 && (cur === 'Trap_C' || cur === 'Trap_D' || cur === 'Header_Stand')) { ok = false; mis('high-clip-for-ground-ball'); }
      if (inClip && h > 1.7 && cur === 'Receive_Ball') { ok = false; mis('foot-clip-for-high-ball'); }
      if (inClip && v > 2.6) mis('standing-receive-while-running');
      if (!inClip && v <= 2.6 && h >= 0.35) mis('high-ball-no-control-clip');
      const pb = posAt(ctx, p.i, t - 3), me = posAt(ctx, p.i, t);
      if (pb && me && Math.hypot(pb.bx - me.x, pb.by - me.y) > 0.6 && v < 2.6 && !(inClip && KICK_CLIPS.has(cur))) faceTo = Math.atan2(pb.bx - me.x, pb.by - me.y);
    } else if (kind === 'dribble') {
      ok = cur === 'Spin' || !inClip;
      if (cur === 'Spin' && v > 4.5) { ok = false; mis('spin-at-sprint'); }
      if (cur === 'Spin') M.spins = (M.spins || 0) + 1;
    } else if (kind === 'tackle') {
      ok = inClip ? TACKLE_CLIPS.has(cur) : v >= 3.2;
      if (cur === 'Slide_Tackle' || cur === 'Soccer_Tackle') { M.slides = (M.slides || 0) + 1; if (o !== 'foul' && o !== 'won.out') { ok = false; mis('slide-for-' + o); } }
      const me = posAt(ctx, p.i, t); if (me) faceTo = Math.atan2(a[5] / 10 - me.x, a[6] / 10 - me.y);
    } else ok = true;
    if (ok) c.ok++;
    // the clip's time at the action's own moment (the mixer last ran at prevPh), so the frame rate does not count
    if (inClip && CONTACT[cur] != null && p.A[cur]) { const sc = p.A[cur].timeScale || 1, at = p.A[cur].time + (t - prevPh) / rateOf(st) * sc; (M.cerr ||= []).push(Math.round(Math.abs(at - CONTACT[cur]) / sc * 1000)); }
    if (KICK_KINDS.has(kind) && M.kdbg && M.kdbg.length < 80) M.kdbg.push([kind, cur, +v.toFixed(1), S(p).active ? S(p).active.why : '-', Math.round(Math.abs(wrap(p.holder.rotation.y - Math.atan2(dx, dy))) * 57.3), Math.round(Math.abs(wrap(motionAt(ctx, p.i, t).dir - Math.atan2(dx, dy))) * 57.3)]);
    if (faceTo != null) { const e = Math.abs(wrap(p.holder.rotation.y - faceTo)) * 180 / Math.PI; (M['ferr_' + (KICK_KINDS.has(kind) ? 'kick' : kind)] ||= []).push(Math.round(e)); }
  }
}

export default {
  clipForAct(p, a, ctx) {
    if (off()) return undefined;
    for (const k in MID_CONTACT) if (ctx.CONTACT[k] == null) ctx.CONTACT[k] = MID_CONTACT[k];
    const s = S(p), plan = decide(p, a, ctx);
    s.plans.set(keyOf(a), plan);
    if (s.plans.size > 40) for (const k of s.plans.keys()) { s.plans.delete(k); if (s.plans.size <= 30) break; }
    return plan.clip;
  },

  locomotion(p, m, ctx) {
    const { st } = ctx, s = S(p), ph = st.playhead ?? 0;
    // measured on what the last frame showed: actions between the two previous playheads against the pose rendered then
    if (typeof window !== 'undefined' && window.__rfAnim_mid) measure(p, m, ctx, s.lastPh, s.lastPh2);
    s.lastPh2 = s.lastPh; s.lastPh = ph;
    if (off() || p.gk) return undefined;
    const t = now(), rate = rateOf(st);
    headRig(p, ctx);

    // which planned clip has just started (planActions runs after the locomotion: it shows up one frame later)
    if (p.cur !== s.prevCur) {
      s.active = null;
      for (const pl of s.plans.values()) {
        if (!pl.clip) continue;
        if ((pl.clip[0] === p.cur || pl.clip[2] === p.cur) && pl.t - ph > -0.5 * rate && pl.t - ph < 2.5 * rate) { s.active = pl; break; }
      }
      if (p.cur === 'Spin') s.lastSpin = t;
      if (p.cur === 'Receive_Ball' || p.cur === 'Trap_D' || p.cur === 'Knee_Ball') s.lastRecv = t;
      if (p.cur === 'Run_Stop') s.lastStop = t;
      if (p.cur === 'Idle_Sprint') s.lastBurst = t;
      s.prevCur = p.cur;
    }

    // shoulder checks: before a team-mate's pass reaches him, and now and then while his team keeps the ball
    if (!s.scan && p.busy <= 0 && !p.owner) {
      for (const a of ctx.actsBetween(ph + 0.5 * rate, ph + 1.6 * rate)) {
        if (a[3] !== p.i || a[2] !== 'ctrl' || s.scanned.has(keyOf(a))) continue;
        s.scanned.add(keyOf(a)); if (s.scanned.size > 30) s.scanned.clear();
        // look the way he will play next (or to either side)
        const nx = nextOwn(ctx, a);
        const side = nx && KICK_KINDS.has(nx[2]) ? (Math.sign(wrap(Math.atan2(nx[7] - nx[5], nx[8] - nx[6]) - p.yaw)) || 1) : ((p.i + a[0]) % 2 ? 1 : -1);
        startScan(s, side, 0.95, 0.55); break;
      }
      if (!s.scan && t > s.nextScan && m.real < 4) {
        const here = posAt(ctx, p.i, ph), own = here && here.owner >= 0 ? st.players[here.owner] : null;
        if (own && own.side === p.side && own !== p) startScan(s, (p.i * 7 + Math.floor(t)) % 2 ? 1 : -1, 0.75, 0.6);
        s.nextScan = t + 3 + ((p.i * 13 + Math.floor(t * 10)) % 25) / 10;
      }
    }
    if (p.owner && !s.scan && t > s.nextScan && p.busy <= 0) { startScan(s, (p.i + Math.floor(t)) % 2 ? 1 : -1, 0.5, 0.5); s.nextScan = t + 2.5 + (p.i % 3); }  // head up on the ball
    if (p.busy > 0 && s.scan && s.active) s.scan = null;   // no head turn during a kick, a touch or a tackle
    stepScan(s);

    // a standing touch gives way when the engine carries him off at pace (no skating in a receive pose)
    if (p.busy > 0 && MID_STANDING.has(p.cur) && m.real > 1.6) { p.busy = 0; s.active = null; }

    // facing: during a planned kick/touch/tackle the body turns to the target (or to where the ball comes from,
    // then towards where he plays it next)
    if (p.busy > 0 && s.active && (s.active.clip[0] === p.cur || s.active.clip[2] === p.cur)) {
      const pl = s.active, before = ph < pl.t;
      const yaw = before || pl.faceAfter == null ? pl.face : pl.faceAfter;
      if (yaw != null) {
        p.yaw += wrap(yaw - p.yaw) * Math.min(1, m.dt * (before ? 12 : 6));
        p.holder.rotation.y = p.yaw;
        ctx.trotBlend(p, 0, m.dt * 3);
        p.busy -= m.dt;
        if (p.busy <= 0) { s.active = null; ctx.play(p, 'Breathing_Idle', 0.3); }
        p.lastReal = m.real;
        return true;
      }
    }

    // offering for the ball: a burst from standing and a sharp stop, but not every few ticks
    if (p.busy <= 0 && !p.owner) {
      const stop = (p.cur === 'Run' || p.cur === 'Sprint') && m.real < 1.2 && m.prevReal > 3.2;
      const burst = p.cur === 'Breathing_Idle' && m.real > 3.4 && m.prevReal < 1;
      if ((stop && t - s.lastStop < 3) || (burst && t - s.lastBurst < 4)) p.lastReal = m.real;   // the plain run / stop instead
    }

    // frustration after his own shot goes wide, over or is saved (only when he is not running on)
    if (p.busy <= 0 && m.real < 1.5 && st.roster?.[p.i]) {
      const id = st.roster[p.i].id;
      for (const mo of st.moments) {
        if (mo.pid !== id || !/^(wide|over|save)$/.test(mo.res || '') || s.moods.has(mo.tick)) continue;
        if (ph < mo.tick + 0.6 * rate || ph > mo.tick + 3 * rate) continue;
        s.moods.add(mo.tick);
        const pool = mo.res === 'save' ? ['Surprised', 'Disappointed'] : ['Disappointed', 'Angry'];
        const n = pool[mo.tick % pool.length];
        if (p.A[n] && ctx.oneShot(p, n, 1.8)) { p.A[n].time = 0.2; return true; }
      }
    }
    return undefined;
  }
};
