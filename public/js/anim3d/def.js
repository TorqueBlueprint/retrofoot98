// V18: 3D animation rules for the defenders (centre-backs, full-backs, wing-backs). Loaded by stadium3d.js through ./index.js.
// Hooks (all optional). Return undefined to fall back to the shared default behaviour in stadium3d.js.
//  clipForAct(p, a, ctx)  -> [clip, duration, fallbackClip, fallbackDuration] | null (no clip) | undefined (default)
//  locomotion(p, m, ctx)  -> true when this hook already chose and played the animation for this frame
//                            m = { speed, real, rate, dt, faceTo, prevReal }
//
// What a defender does here:
//  · keeps his eyes on the ball while he is slow (backpedal, side-shuffle, diagonals), but turns and RUNS once he goes fast
//    (no backwards strafing at sprint speed; a real 180° turn when a ball is played in behind him)
//  · jockeys a nearby carrier in a low defensive stance (trimmed from "Defender")
//  · tackles: a standing block tackle (lunge, trimmed from "Tackle_A") by default; the slide only on the run, from the
//    side or behind, usually when it is a foul or the ball goes out — never from a standing start
//  · interceptions and blocks: a toe-poke stretch into the lane, a sole/leg block, a body/head block for high balls
//  · clearances: a big strike or volley, headers with the jump timed to the ball's height (late take-off on the run)
//  · first touches under pressure: no flourish (no Spin, no fancy receive) — he just plays it
//  · throw-ins: the in-place throw, facing the target; appeals with both arms up when the flag goes up for offside
//  · faces the target of every ball he plays (pass, clearance, header, throw) and the ball when he tackles or blocks
//
// Measurements: window.__rfAnim_def (always on, cheap). window.__rfDefOff = true turns the rules off (measures the
// shared default), to compare before/after in the same build.

const STRIDE = { Walk2: 1.48, Jog_Forward: 2.36, Run: 3.68, Dribble: 2.39, Sprint: 5.28, Jog_Backward: 1.97, Strafe_Left: 4.05, Strafe_Right: 4.05,
  Strafe_Walk_L: 1.56, Strafe_Walk_R: 1.34, Jog_Diag_FL: 2.41, Jog_Diag_FR: 2.43, Jog_Diag_BL: 2.23, Jog_Diag_BR: 2.05 };
const BACKISH = new Set(['Jog_Backward', 'Jog_Diag_BL', 'Jog_Diag_BR', 'Strafe_Left', 'Strafe_Right', 'Strafe_Walk_L', 'Strafe_Walk_R']);
const GROUND = new Set(['Slide_Tackle', 'Soccer_Tackle', 'Fall_Flat', 'Tripping', 'SweepFall', 'KnockedDown', 'Trip']);
const IDLE = new Set(['Breathing_Idle', 'D_Stance']);
const OWN_FEET = new Set(['Strike_Run', 'Run_Turn_180', 'Sprint_Turn', 'Turn_L90', 'Turn_R90', 'Run_Stop', 'Idle_Sprint', 'Header_Jump', 'D_HeadLate', 'D_Tackle', 'D_Poke', 'Stand_Up']);
// trimmed clips made from the libraries (seconds in the source clip; contact = foot/head on the ball, from the start of the trim)
const DERIVED = {
  D_Stance: { src: 'Defender', from: 0.0, to: 0.55, loop: 'pingpong' },          // low, knees bent, arms out: jockeying
  D_Tackle: { src: 'Tackle_A', from: 0.3, to: 0.92, contact: 0.48 },            // standing block tackle (leg across), cut before the fall
  D_Poke: { src: 'Kick_B', from: 0.0, to: 0.5, contact: 0.28 },                 // toe-poke / stretch into the passing lane
  D_Block: { src: 'Trap_D', from: 0.0, to: 1.25, contact: 0.42 },               // leg/sole up to block a low ball
  D_HeadLate: { src: 'Header_Jump', from: 0.55, to: 2.0, contact: 0.58 },       // jump header with a short take-off (on the run)
  D_Appeal: { src: 'Victory', from: 0.45, to: 1.7 }                             // both arms up: appeal for offside
};
const PLAYS_BALL = new Set(['Soccer_Pass', 'Strike', 'Strike_Run', 'Kick_Soccerball', 'Throw_In', 'Throw_In2', 'Header_Jump', 'Header_Stand', 'Soccer_Header', 'Header_A',
  'D_HeadLate', 'D_Poke', 'D_Block', 'D_Tackle', 'Slide_Tackle', 'Soccer_Tackle', 'Trap_C', 'Receive_Ball', 'Spin', 'Penalty_B', 'Penalty_Kick']);
const KICKS = new Set(['pass', 'long', 'through', 'cross', 'clear', 'throw', 'shot', 'header', 'volley', 'pen']);
const SUITS = {
  tackle: ['D_Tackle', 'Slide_Tackle', 'Soccer_Tackle'], clear: ['Strike', 'Strike_Run', 'Kick_Soccerball', 'Header_Jump', 'Header_Stand', 'D_HeadLate', 'Soccer_Header'],
  header: ['Header_Jump', 'Header_Stand', 'D_HeadLate', 'Soccer_Header', 'Header_A'], block: ['D_Block', 'Header_Stand', 'Slide_Tackle', 'D_Poke'],
  int: ['D_Poke', 'D_Block', 'Header_Stand', 'Trap_C', 'Receive_Ball', 'D_HeadLate', 'Header_Jump'], throw: ['Throw_In', 'Throw_In2'],
  pass: ['Soccer_Pass', 'Strike', 'Strike_Run', 'Kick_Soccerball'], long: ['Strike', 'Strike_Run', 'Kick_Soccerball', 'Soccer_Pass'],
  through: ['Soccer_Pass', 'Strike', 'Strike_Run', 'Kick_Soccerball'], cross: ['Strike', 'Strike_Run', 'Kick_Soccerball', 'Soccer_Pass'],
  shot: ['Strike', 'Strike_Run', 'Kick_Soccerball'], volley: ['Strike', 'Strike_Run', 'Kick_Soccerball']
};
const ODD = new Set(['Spin', 'Soccer_Tackle']);   // a dribble flourish, or the slide clip with root motion (pops back at the end)

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const angTo = (x, z) => Math.atan2(x, z);
const hash = n => { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); return (n ^ (n >>> 15)) >>> 0; };
const actTime = a => a[0] - 1 + (a[1] || 0);
const subclips = {};

function stats() {
  return window.__rfAnim_def ||= { frames: 0, fastBack: 0, slide: 0, standSkate: 0, stanceFrames: 0, by: {},
    acts: { n: 0, clip: 0, suit: 0, noclip: 0, odd: 0, slideStill: 0, flourishPressure: 0, cErrN: 0, cErrSum: 0, cErrBig: 0, faceN: 0, faceSum: 0, faceBad: 0, appeals: 0 }, kinds: {} };
}
// a trimmed clip as an action of this player's mixer (made once per player, the clip itself once for everybody)
function derived(p, name, ctx) {
  if (p.A[name]) return name;
  const d = DERIVED[name], src = d && p.A[d.src]; if (!src) return null;
  const T = ctx.THREE;
  const clip = subclips[name] ||= T.AnimationUtils.subclip(src.getClip(), name, Math.round(d.from * 30), Math.round(d.to * 30), 30);
  const a = p.mixer.clipAction(clip);
  if (d.loop === 'pingpong') a.setLoop(T.LoopPingPong, Infinity);
  else { a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true; }
  p.A[name] = a;
  if (d.contact != null && ctx.CONTACT[name] == null) ctx.CONTACT[name] = d.contact;   // new names only: nobody else's clip changes
  return name;
}
const ensure = (p, ctx) => { if (!p.defReady) { for (const n in DERIVED) derived(p, n, ctx); p.defReady = true; } };
function ballHeightAt(ctx, t) {
  const s = ctx.sample(t); if (!s) return 0;
  return Math.max(0, (s.a[4] + (s.b[4] - s.a[4]) * s.t) / 10);
}
const realSpeed = (p, ctx) => p.vel.length() / Math.max(0.3, (ctx.st.hz / 10) * (ctx.st.slow || 1));
// the nearest opponent to a point (world metres)
function nearestFoe(p, ctx, x, z) {
  let best = null, bd = 1e9;
  for (const q of ctx.players()) { if (q.side === p.side || !q.holder.visible) continue; const d = Math.hypot(q.pos.x - x, q.pos.z - z); if (d < bd) { bd = d; best = q; } }
  return [best, bd];
}
// the carrier near this defender (an opponent on the ball within r metres)
function carrierNear(p, ctx, r) {
  for (const q of ctx.players()) if (q.owner && q.side !== p.side && q.holder.visible && Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) < r) return q;
  return null;
}

function clipForAct(p, a, ctx) {
  if (window.__rfDefOff) return undefined;
  ensure(p, ctx);
  const r = clipForAct0(p, a, ctx);
  if (window.__rfDefDebug) { const W = (stats().why ||= {}); const k = a[ctx.A.KIND] + '>' + (r === undefined ? 'default' : r === null ? 'none' : r[0]); W[k] = (W[k] || 0) + 1; }
  return r;
}
function clipForAct0(p, a, ctx) {
  const K = ctx.A, kind = a[K.KIND], o = String(a[K.OUT] || ''), rs = a[K.RS] || '', apex = (a[K.APEX] || 0) / 10;
  const real = realSpeed(p, ctx), h = hash(a[K.TICK] * 31 + a[K.P]);
  const bx = ctx.toX(a[K.X0] / 10), bz = ctx.toZ(a[K.Y0] / 10);
  if (kind === 'throw' || rs === 'throw') return ['Throw_In2', 1.65, 'Throw_In', 1.65];
  if (kind === 'tackle') {
    // where does he come from, seen from the carrier's run? (side or behind = the slide is the natural tackle)
    const [c] = nearestFoe(p, ctx, bx, bz);
    let fromSideOrBehind = false;
    if (c) {
      const cv = c.vel.length(), dx = p.pos.x - c.pos.x, dz = p.pos.z - c.pos.z, dl = Math.hypot(dx, dz) || 1;
      fromSideOrBehind = cv > 0.5 && (dx * c.vel.x + dz * c.vel.z) / (dl * cv) < 0.35;
    }
    let slide = false;
    if (real >= 1.6 && p.A.Slide_Tackle) {
      if (o === 'foul') slide = real >= 2.4 && (fromSideOrBehind || h % 3 === 0);
      else if (o === 'won.out') slide = real >= 2.2;
      else if (o === 'lost') slide = real >= 3.2 && fromSideOrBehind && h % 5 < 2;
      else slide = real >= 3.0 && fromSideOrBehind && h % 2 === 0;
    }
    return slide ? ['Slide_Tackle', 1.25, 'D_Tackle', 0.6] : ['D_Tackle', 0.6, 'Slide_Tackle', 1.25];
  }
  if (kind === 'header' || (kind === 'clear' && ballHeightAt(ctx, actTime(a)) > 1.3)) {
    const hz = ballHeightAt(ctx, actTime(a));
    // (Header_Stand is a standing clip: the shared code cancels it as soon as he moves, so on the move he jumps)
    if (hz > 1.95 || real > 0.8) return real > 2.0 ? ['D_HeadLate', 1.1, 'Header_Jump', 1.1] : ['Header_Jump', 1.1, 'Soccer_Header', 1.1];
    return ['Header_Stand', 0.9, 'Soccer_Header', 1.1];
  }
  if (kind === 'clear') {
    const hz = ballHeightAt(ctx, actTime(a));
    if (real > 1.8 && p.A.Strike_Run) return ['Strike_Run', 0.8, 'Strike', 0.8];                // on the run: the clearance in stride
    if (hz > 0.45) return ['Strike', 0.85, 'Kick_Soccerball', 0.45];                            // volleyed clearance: the big high swing
    return ['Strike', 0.85, 'Kick_Soccerball', 0.45];                       // standing: plant and the big swing
  }
  if (kind === 'block') {
    if (apex > 1.4) return real > 0.8 ? ['D_HeadLate', 1.1, 'D_Block', 0.9] : ['Header_Stand', 0.9, 'D_Block', 0.9];
    if (real > 3.0 && h % 2 === 0 && p.A.Slide_Tackle) return ['Slide_Tackle', 1.25, 'D_Block', 0.9];
    return ['D_Block', 0.9, 'D_Poke', 0.45];
  }
  if (kind === 'int') {
    if (apex > 1.4) return real > 0.8 ? ['D_HeadLate', 1.1, 'Header_Jump', 1.1] : apex > 1.95 ? ['Header_Jump', 1.1, 'Header_Stand', 0.9] : ['Header_Stand', 0.9, 'Trap_C', 1.2];
    if (o === 'heavy') return ['D_Block', 0.8, 'D_Poke', 0.45];             // it bounces off him
    if (apex > 0.9) return real < 2 ? ['Trap_C', 1.2, 'D_Block', 0.8] : null;
    if (real >= 1.8 || h % 2 === 0) return ['D_Poke', 0.45, 'Kick_Soccerball', 0.45];   // a step into the lane, the foot stretched
    return null;
  }
  if (kind === 'ctrl') {
    const [, fd] = nearestFoe(p, ctx, p.pos.x, p.pos.z);
    if (apex > 1.7) return real > 0.8 ? null : ['Header_Stand', 0.9, 'Trap_C', 1.2];
    if (fd < 4 || real > 2.2) return null;                                   // under pressure he just plays it
    if (apex > 1.1) return ['Trap_C', 1.3, 'Receive_Ball', 1.2];
    return h % 3 === 0 ? ['Receive_Ball', 1.2, 'Soccer_Pass', 0.6] : null;
  }
  if (kind === 'dribble') return null;                                       // no Spin for a defender
  // passes on the move: the kick in stride (the planted Soccer_Pass is a standing clip, cancelled as soon as he moves)
  if (!rs && real > 0.9 && p.A.Strike_Run && ['pass', 'through', 'long', 'cross', 'shot', 'volley'].includes(kind)) {
    const big = kind !== 'pass' && kind !== 'through' || apex > 1.5; return ['Strike_Run', big ? 0.8 : 0.6, 'Kick_Soccerball', 0.45];
  }
  return undefined;                                                          // passes, long balls, crosses, shots: shared default
}

// which way he must face for the ball move that has just started: the target of a ball he plays, the ball for a tackle/block
function faceForCurrentAction(p, ctx) {
  const st = ctx.st, K = ctx.A, rate = Math.max(1, st.hz * (st.slow || 1));
  // the first of his actions that is still to come (or only just happened): the one this clip was started for
  const best = ctx.actsBetween(st.playhead - 0.6, st.playhead + rate * 2.5).find(a => a[K.P] === p.i);
  if (!best) return null;
  p.defFaceAct = best[K.KIND] + '@' + best[K.TICK]; p.defActT = actTime(best); p.defActClip = p.cur;
  const kick = KICKS.has(best[K.KIND]);
  const tx = ctx.toX((kick ? best[K.X1] : best[K.X0]) / 10), tz = ctx.toZ((kick ? best[K.Y1] : best[K.Y0]) / 10);
  if (Math.hypot(tx - p.pos.x, tz - p.pos.z) < 0.5) {
    // the ball is at his feet: face the man he tackles, or where the ball came from / goes
    const [c, d] = nearestFoe(p, ctx, p.pos.x, p.pos.z); if (c && d < 3) return angTo(c.pos.x - p.pos.x, c.pos.z - p.pos.z);
    const ox = ctx.toX(best[K.X1] / 10) - p.pos.x, oz = ctx.toZ(best[K.Y1] / 10) - p.pos.z;
    return Math.hypot(ox, oz) > 0.5 ? angTo(ox, oz) : null;
  }
  return angTo(tx - p.pos.x, tz - p.pos.z);
}

// ---------------------------------------------------------------- measuring (both modes)
function observe(p, m, ctx) {
  const S = stats(), st = ctx.st;
  if (!p.holder.visible || st.playhead == null) return;
  const sp = m.speed, real = m.real;
  if (!p.owner) {
    S.frames++;
    if (BACKISH.has(p.cur) && real > 3.6) S.fastBack++;
    if (p.cur === 'D_Stance') S.stanceFrames++;
    const tb = p.A.Trot_Base ? p.A.Trot_Base.getEffectiveWeight() : 0;
    if (STRIDE[p.cur]) { const legs = ctx.strideOf(p, p.cur) / (1 + tb) * (p.A[p.cur].timeScale || 1); if (sp > 0.3 && Math.abs(legs - sp) / Math.max(sp, legs) > 0.35) { S.slide++; S.by[p.cur] = (S.by[p.cur] || 0) + 1; } }
    else if (real > 0.9 && !GROUND.has(p.cur) && !OWN_FEET.has(p.cur)) { S.standSkate++; S.by['stand:' + p.cur] = (S.by['stand:' + p.cur] || 0) + 1; }
  }
  // actions of this defender whose moment passed since the last frame: which clip, how far from its contact frame, facing
  const from = p.defLastPH ?? st.playhead; p.defLastPH = st.playhead;
  if (st.playhead <= from || st.playhead - from > 40) return;
  const K = ctx.A;
  for (const a of ctx.actsBetween(from + 1e-6, st.playhead)) {
    if (a[K.P] !== p.i) continue;
    const kind = a[K.KIND], A = S.acts, cur = p.cur, act = p.A[cur];
    A.n++; (S.kinds[kind] ||= {})[cur] = (S.kinds[kind][cur] || 0) + 1;
    const isClip = PLAYS_BALL.has(cur);
    if (isClip) A.clip++; else A.noclip++;
    if ((SUITS[kind] || []).includes(cur)) A.suit++;
    else if (!SUITS[kind] && (kind === 'ctrl' || kind === 'dribble') && cur !== 'Spin') A.suit++;
    if (ODD.has(cur)) A.odd++;
    if (kind === 'tackle' && (cur === 'Slide_Tackle' || cur === 'Soccer_Tackle') && real < 1.5) A.slideStill++;
    if ((kind === 'ctrl' || kind === 'int') && ['Spin', 'Receive_Ball', 'Trap_C'].includes(cur)) { const [, d] = nearestFoe(p, ctx, p.pos.x, p.pos.z); if (d < 4) A.flourishPressure++; }
    const c = ctx.CONTACT[cur];
    if (isClip && c != null && act) { const err = Math.abs(act.time - c) / Math.max(act.timeScale, 0.01) * 1000; A.cErrN++; A.cErrSum += err; if (err > 150) A.cErrBig++; const ce = ((S.cErr ||= {})[cur] ||= []); if (ce.length < 50) ce.push(Math.round((act.time - c) / Math.max(act.timeScale, 0.01) * 1000)); }
    if (isClip) {
      const kick = KICKS.has(kind);
      const tx = ctx.toX((kick ? a[K.X1] : a[K.X0]) / 10), tz = ctx.toZ((kick ? a[K.Y1] : a[K.Y0]) / 10);
      if (Math.hypot(tx - p.pos.x, tz - p.pos.z) > 1.5) {
        const e = Math.abs(wrap(angTo(tx - p.pos.x, tz - p.pos.z) - p.holder.rotation.y)) * 180 / Math.PI;
        A.faceN++; A.faceSum += e; if (e > 60) A.faceBad++;
        if ((S.faceEx ||= []).length < 40) S.faceEx.push([kind, cur, Math.round(e), +real.toFixed(1), p.defFace == null ? 'nf' : Math.round(Math.abs(wrap(p.defFace - p.holder.rotation.y)) * 57), !!p.owner, p.defFaceAct, kind + '@' + a[K.TICK], +Math.hypot(tx - p.pos.x, tz - p.pos.z).toFixed(1)]);
      }
    }
  }
}

// ---------------------------------------------------------------- locomotion
function turnTo(p, ry, k, dt) { p.yaw += wrap(ry - p.yaw) * Math.min(1, dt * k); }

// keeps the clip on course for its contact frame: the picture's playhead does not always run at the speed the clip was
// planned for (catching up, slow motion starting or ending), so the clip's speed follows the playhead until the touch
function syncContact(p, ctx, dt) {
  const st = ctx.st, act = p.A[p.cur], c = ctx.CONTACT[p.cur];
  const dPH = st.playhead - (p.defPH ?? st.playhead); p.defPH = st.playhead;
  if (dt > 0 && dPH >= 0) p.defRate = p.defRate ? p.defRate + (dPH / dt - p.defRate) * Math.min(1, dt * 4) : dPH / dt;
  if (!act || c == null || p.defActClip !== p.cur || p.defActT == null || act.time >= c) return;
  const rate = Math.max(1, p.defRate || st.hz * (st.slow || 1)), remain = (p.defActT - st.playhead) / rate;
  if (act.paused) act.paused = false;
  if (remain > 0.04) act.timeScale = ctx.clamp((c - act.time) / remain, 0.5, 3);
  else act.timeScale = 3;                                          // late: hurry to the touch
}

function offsideAppeal(p, ctx, real) {
  const st = ctx.st;
  for (const mo of st.moments) {
    if (mo.res !== 'offside' || mo.tick > st.playhead || mo.tick < st.playhead - 4 || p.defOff === mo.tick) continue;
    p.defOff = mo.tick;
    const k = st.roster.findIndex(r => r.id === mo.pid), who = st.players[k];
    if (!who || who.side === p.side || p.busy > 0 || real > 3.8) continue;
    if (Math.hypot(who.pos.x - p.pos.x, who.pos.z - p.pos.z) > 32 || hash(mo.tick + p.i) % 4 === 0) continue;   // most of the line, not all in unison
    if (ctx.oneShot(p, 'D_Appeal', 1.25)) { p.defFace = null; p.defPrevCur = p.cur; stats().acts.appeals++; }
  }
}

function locomotion(p, m, ctx) {
  const r = locomotion0(p, m, ctx); p.defLastBusy = p.busy; return r;
}
function locomotion0(p, m, ctx) {
  observe(p, m, ctx);
  if (window.__rfDefDebug) window.__rfDefCtx = ctx;
  if (window.__rfDefOff) return undefined;
  ensure(p, ctx);
  const { speed, real, dt, faceTo } = m, st = ctx.st, rate = m.rate;
  const ts = ctx.clamp(rate * 0.75, 1, 2.2);
  // a ball move has just started (by planActions or the moments): face where the ball goes / the ball
  // (also when the same clip starts again for the next touch, or the touch it was facing for is over)
  const restarted = p.busy > (p.defLastBusy ?? 0) + 0.05, stale = p.defActT != null && st.playhead > p.defActT + 0.5;
  if (p.cur !== p.defPrevCur || (PLAYS_BALL.has(p.cur) && p.busy > 0 && (restarted || stale))) {
    p.defActT = null; p.defFace = PLAYS_BALL.has(p.cur) && p.busy > 0 ? faceForCurrentAction(p, ctx) : null; p.defPrevCur = p.cur;
  }
  offsideAppeal(p, ctx, real);
  if (!(p.busy > 0)) { const dPH = st.playhead - (p.defPH ?? st.playhead); p.defPH = st.playhead; if (dt > 0 && dPH >= 0) p.defRate = p.defRate ? p.defRate + (dPH / dt - p.defRate) * Math.min(1, dt * 4) : dPH / dt; }
  // ---- busy with a move
  if (p.busy > 0) {
    const act = p.A[p.cur], c = ctx.CONTACT[p.cur];
    if ((p.cur === 'D_Appeal' || p.cur === 'D_Block' || p.cur === 'Trap_C' || p.cur === 'Receive_Ball') && real > 1.4) p.busy = 0;   // he has to move: the gesture gives way
    else if (c != null && act && !GROUND.has(p.cur) && !OWN_FEET.has(p.cur) && act.time > c + 0.2 && real > 1.2) p.busy = 0;     // ball gone, he sets off: no skating through the follow-through
    else {
      syncContact(p, ctx, dt);
      if (p.defFace != null) turnTo(p, p.defFace, 10, dt);
      else if (real > 0.25 && !GROUND.has(p.cur)) turnTo(p, angTo(p.vel.x, p.vel.z), 9, dt);
      p.holder.rotation.y = p.yaw; ctx.trotBlend(p, 0, dt * 3); p.busy -= dt;
      if (p.busy > 0) return true;
      p.defFace = null;
      if (GROUND.has(p.cur) && p.A.Stand_Up && real < 1) {   // up from the grass properly
        ctx.play(p, 'Stand_Up', 0.2); p.A.Stand_Up.timeScale = ts; p.busy = p.A.Stand_Up.getClip().duration / ts * 0.85; p.defPrevCur = p.cur; return true;
      }
    }
  }
  if (p.owner) { p.defMode = 'fwd'; return undefined; }       // on the ball: the shared dribble/run rules
  // ---- waiting to take a throw-in: stand still at the line, facing the pitch where the ball will go
  if (real < 0.6) {
    const rateT = Math.max(1, st.hz * (st.slow || 1)), K = ctx.A;
    const thr = ctx.actsBetween(st.playhead, st.playhead + rateT * 4).find(a => a[K.P] === p.i && (a[K.KIND] === 'throw' || a[K.RS] === 'throw'));
    if (thr) {
      turnTo(p, angTo(ctx.toX(thr[K.X1] / 10) - p.pos.x, ctx.toZ(thr[K.Y1] / 10) - p.pos.z), 5, dt);
      p.holder.rotation.y = p.yaw; ctx.play(p, 'Breathing_Idle', 0.3); ctx.trotBlend(p, 0, dt); p.lastReal = real; return true;
    }
  }
  const prevReal = p.lastReal ?? real; p.lastReal = real;
  const carrier = carrierNear(p, ctx, 6);
  // ---- standing
  if (real <= (IDLE.has(p.cur) ? 0.3 : 0.18) || (carrier && real < 0.45)) {
    p.defMode = 'fwd';
    if (p.A.Run_Stop && (p.cur === 'Run' || p.cur === 'Sprint') && prevReal > 3.2) {
      ctx.play(p, 'Run_Stop', 0.12); p.A.Run_Stop.timeScale = ts; p.busy = p.A.Run_Stop.getClip().duration / ts * 0.8; p.holder.rotation.y = p.yaw; return true;
    }
    if (faceTo) {
      const d = wrap(angTo(faceTo.x - p.pos.x, faceTo.z - p.pos.z) - p.yaw);
      if (Math.abs(d) > 1.2 && p.A.Turn_L90 && IDLE.has(p.cur)) {   // a real quarter turn on the spot
        const name = d > 0 ? 'Turn_L90' : 'Turn_R90';
        ctx.play(p, name, 0.15); p.A[name].timeScale = ts;
        p.lock = { yaw: p.yaw, add: d > 0 ? Math.PI / 2 : -Math.PI / 2, t: p.A[name].getClip().duration / ts * 0.9, next: carrier && p.A.D_Stance ? 'D_Stance' : 'Breathing_Idle', still: true };
        p.holder.rotation.y = p.yaw; return true;
      }
      turnTo(p, angTo(faceTo.x - p.pos.x, faceTo.z - p.pos.z), 4, dt);
    }
    p.holder.rotation.y = p.yaw;
    // facing a carrier close by: the low jockeying stance; otherwise the normal ready idle
    const stance = carrier && p.A.D_Stance ? 'D_Stance' : 'Breathing_Idle';
    ctx.play(p, stance, 0.3); ctx.trotBlend(p, 0, dt);
    return true;
  }
  // ---- moving: eyes on the ball while slow, turn and run when fast
  const vdir = angTo(p.vel.x, p.vel.z);
  let want = 'fwd';
  if (faceTo) {
    const fx = faceTo.x - p.pos.x, fz = faceTo.z - p.pos.z, far = Math.hypot(fx, fz) > 40;
    const a = wrap(vdir - angTo(fx, fz)), A = Math.abs(a), side = a > 0 ? 'L' : 'R';
    const backing = p.defMode && p.defMode !== 'fwd';
    const maxBack = backing ? 3.3 : 3.0, maxSide = backing ? 3.6 : 3.3;
    if (!(far && real > 2.6)) {
      if (A < 0.6) want = 'fwd';
      else if (A < 1.2) want = real < 5 ? 'F' + side : 'fwd';
      else if (A < 2.0) want = real < maxSide ? 'S' + side : 'fwd';
      else if (A < 2.6) want = real < maxBack ? 'B' + side : 'fwd';
      else want = real < maxBack ? 'back' : 'fwd';
    }
  }
  const cur = p.defMode || 'fwd';
  if (want !== cur) {
    p.defModeT = (p.defModeT || 0) + dt;
    // from backpedalling to a run the other way it is quick (it is a turn, below); other changes need to settle
    if (p.defModeT > (want === 'fwd' && cur !== 'fwd' && real > 3.1 ? 0.05 : 0.18)) { p.defMode = want; p.defModeT = 0; }
  } else p.defModeT = 0;
  const mode = p.defMode || 'fwd';
  if (mode !== 'fwd') {
    const off = { FL: 0.785, FR: -0.785, SL: 1.571, SR: -1.571, BL: 2.356, BR: -2.356, back: Math.PI }[mode];
    turnTo(p, vdir - off, 7, dt); p.holder.rotation.y = p.yaw;
    const slow = real < 2.2;
    const name = { back: 'Jog_Backward', SL: slow && p.A.Strafe_Walk_L ? 'Strafe_Walk_L' : 'Strafe_Left', SR: slow && p.A.Strafe_Walk_R ? 'Strafe_Walk_R' : 'Strafe_Right',
      FL: 'Jog_Diag_FL', FR: 'Jog_Diag_FR', BL: 'Jog_Diag_BL', BR: 'Jog_Diag_BR' }[mode];
    if (p.A[name]) { ctx.play(p, name, 0.22); p.A[name].timeScale = ctx.clamp(speed / ctx.strideOf(p, name), 0.3, 8); ctx.trotBlend(p, 0, dt); return true; }
  }
  // forward. A ball played in behind him while he faced up the pitch: the real 180° turn, then the run
  const d = wrap(vdir - p.yaw);
  if (Math.abs(d) > 2.4 && real > 1.6 && (BACKISH.has(p.cur) || ['Jog_Forward', 'Run', 'Sprint'].includes(p.cur) || IDLE.has(p.cur))) {
    const name = real > 4.4 && p.A.Sprint_Turn ? 'Sprint_Turn' : p.A.Run_Turn_180 ? 'Run_Turn_180' : null;
    if (name) {
      ctx.play(p, name, 0.12); p.A[name].timeScale = ts;
      p.lock = { yaw: p.yaw, add: Math.PI * Math.sign(d || 1), t: p.A[name].getClip().duration / ts * 0.92, next: real > 4.4 ? 'Sprint' : real > 3 ? 'Run' : 'Jog_Forward' };
      p.holder.rotation.y = p.yaw; return true;
    }
  }
  turnTo(p, vdir, 9, dt); p.holder.rotation.y = p.yaw;
  if (p.A.Idle_Sprint && IDLE.has(p.cur) && real > 3.4 && prevReal < 1) {
    ctx.play(p, 'Idle_Sprint', 0.1); p.A.Idle_Sprint.timeScale = ts; p.busy = p.A.Idle_Sprint.getClip().duration / ts * 0.7; return true;
  }
  const up = n => p.cur === n ? -0.3 : 0.2;
  let name;
  if (real > 4.6 + up('Sprint')) name = 'Sprint';
  else if (p.A.Run && real > 3.0 + up('Run') + (p.cur === 'Sprint' ? -0.3 : 0)) name = 'Run';
  else if (p.A.Walk2 && real < 1.9 - up('Walk2') + (p.cur === 'Jog_Forward' ? -0.3 : 0)) name = 'Walk2';
  else name = 'Jog_Forward';
  ctx.play(p, name);
  const base = ctx.strideOf(p, name), w = name === 'Walk2' ? ctx.clamp(real / 1.2, 0.55, 1) : 1;
  p.A[name].timeScale = ctx.clamp(speed / (base * w), 0.3, 8);
  ctx.trotBlend(p, (1 - w) / w, dt);
  return true;
}

export default { clipForAct, locomotion };
