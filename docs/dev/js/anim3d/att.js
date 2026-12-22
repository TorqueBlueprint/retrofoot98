// V18: 3D animation rules for the forwards (strikers and wingers). Loaded by stadium3d.js through ./index.js.
// Hooks (all optional). Return undefined to fall back to the shared default behaviour in stadium3d.js.
//  clipForAct(p, a, ctx)  -> [clip, duration, fallbackClip, fallbackDuration] | null (no clip) | undefined (default)
//  locomotion(p, m, ctx)  -> true when this hook already chose and played the animation for this frame
//                            m = { speed, real, rate, dt, faceTo, prevReal }
//
// What a forward does here:
//  · shots picked from the situation: planted Strike from the edge of the box, Strike_Run in stride, a placed
//    side-foot finish from close range, volleys for balls in the air (a scissor kick now and then for a high ball in
//    the box), free kicks hit with a planted Strike, penalties with Penalty_B / Penalty_Kick;
//  · headers: Header_Jump (a real jump, head at its highest on the contact) for a high cross, Header_A below that;
//  · the body turns to where the ball is sent while the kick plays (no shots fired out of the side of the body);
//  · after his own shot: goal -> knee slide when he arrives running, then arms up (team-mates turn to him and
//    celebrate); saved -> disbelief / anger; wide or over -> head back / disappointed; blocked -> angry;
//  · runs in behind: always run facing forward (never the defenders' backpedal or strafes when going towards the
//    opponents' goal), an explosive burst on the last defender's shoulder;
//  · holding the ball up with the back to goal: Receive_Ball / Trap_C on the first touch, back into the marker;
//  · dribbles: Spin only when he really beats a tackle (and is not at full speed), the Dribble run otherwise;
//  · offside: stops (Run_Stop) and argues towards the assistant's flag;
//  · kick-off: an alert ready stance (Soccer_Idle) at the centre circle, facing the ball.
//
// Test helpers: window.__rfAnim_att = {} collects counters (see note()); window.__rfAttBaseline = true makes the
// hooks only measure (the shared defaults play), to compare before/after.

import { ensureClips, awayFromBall, tackleClip, headerClip, touchClip, giveWay, reach, look, turnStep, setPiece, gesture, gaitMotion, pickGait } from './outfield.js?v=mxzb6h6t';

const F = 1;                                   // action field: fraction of the tick
const actTime = a => a[0] - 1 + (a[F] || 0);
const W = 105, CY = 34;
const SHOT_KINDS = new Set(['shot', 'volley']);
const KICK = new Set(['pass', 'long', 'through', 'cross', 'clear', 'throw', 'shot', 'header', 'volley', 'pen']);
const SHOT_CLIPS = new Set(['Strike', 'Strike_Run', 'Scissor_Kick', 'Soccer_Pass', 'Kick_Soccerball', 'Kick_B']);
const HEAD_CLIPS = new Set(['Header_Jump', 'Header_A', 'Header_Stand', 'Soccer_Header', 'Volley']);
const JUMP_HEAD = new Set(['Header_Jump', 'Soccer_Header']);
const AIM_CLIPS = new Set(['Strike', 'Strike_Run', 'Volley', 'Header_Nod', 'Soccer_Pass', 'Kick_Soccerball', 'Scissor_Kick', 'Header_Jump', 'Header_A', 'Header_Stand', 'Soccer_Header', 'Penalty_B', 'Penalty_Kick']);
const BACKWARDS = new Set(['Jog_Backward', 'Strafe_Left', 'Strafe_Right', 'Strafe_Walk_L', 'Strafe_Walk_R', 'Jog_Diag_BL', 'Jog_Diag_BR']);
const CORE_CELEB = new Set(['Victory', 'Celebrate_Victory', 'Celebrate_Fist_Pump', 'Cheer', 'FistPump', 'Excited', 'Clapping', 'Disappointed', 'Defeated', 'Angry', 'Surprised']);
const REACT_CLIPS = new Set([...CORE_CELEB, 'KneeSlide', 'Arguing', 'Run_Stop']);
const STRIDE = { Walk2: 1.48, Jog_Forward: 2.36, Run: 3.68, Dribble: 2.39, Sprint: 5.28, Jog_Backward: 1.97, Strafe_Left: 4.05, Strafe_Right: 4.05,
  Strafe_Walk_L: 1.56, Strafe_Walk_R: 1.34, Jog_Diag_FL: 2.41, Jog_Diag_FR: 2.43, Jog_Diag_BL: 2.23, Jog_Diag_BR: 2.05 };
const OWN_FEET = new Set(['Strike_Run', 'Run_Turn_180', 'Turn_L90', 'Turn_R90', 'Slide_Tackle', 'Run_Stop', 'Idle_Sprint', 'Soccer_Tackle', 'Header_Jump', 'KneeSlide', 'Sprint_Turn']);
// clips of the second library that stadium3d.js does not time: contact moment (s) measured on the bones
// (Scissor_Kick: right foot 1.7 m up and at its fastest at 0.78-0.83 s)
const NEW_CONTACT = { Scissor_Kick: 0.8 };
const PLAY_ONCE = new Set(['Scissor_Kick', 'KneeSlide']);
// KneeSlide carries its own root motion (the hips travel 6.1 m forward in 1.53 s): cancelled on the model so the
// slide moves only as far as the engine moves the player, and nothing pops back at the end
const KNEE_Z = [0, 0.72, 1.35, 1.98, 2.6, 3.18, 3.69, 4.13, 4.53, 4.85, 5.18, 5.59, 6.09], KNEE_DUR = 1.533;
const kneeZ = t => { const u = Math.max(0, Math.min(1, t / KNEE_DUR)) * (KNEE_Z.length - 1), i = Math.min(KNEE_Z.length - 2, Math.floor(u)); return KNEE_Z[i] + (KNEE_Z[i + 1] - KNEE_Z[i]) * (u - i); };

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const angTo = (x, z) => Math.atan2(x, z);
const M = () => window.__rfAnim_att;
function note(k, v = 1) { const s = M(); if (s) s[k] = (s[k] || 0) + v; }
function noteEx(k, row) { const s = M(); if (s) { const l = (s[k] ||= []); if (l.length < 25) l.push(row); } }
const baseline = () => !!window.__rfAttBaseline;

// per-match state (a new stadium has a new st)
const STATE = new WeakMap();
function S(ctx) {
  let s = STATE.get(ctx.st);
  if (!s) { s = { seenMo: new Set(), goal: null, ball: null, ballStill: 0, frame: -1 }; STATE.set(ctx.st, s); }
  return s;
}
const rateOf = st => Math.max(0.3, (st.hz / 10) * (st.slow || 1));
const tsOf = st => Math.max(1, Math.min(2, (st.hz / 10) * (st.slow || 1) * 0.55));

// which way the player's team attacks (+1 = towards +x): the own keeper stands in the own half
function attackDir(p, ctx) {
  for (const k of ctx.st.players) if (k.gk && k.side === p.side && k.holder.visible && Math.abs(k.pos.x) > 5) return k.pos.x > 0 ? -1 : 1;
  return p.side ? -1 : 1;
}
// x of the second-last opponent (the offside line), world metres
function offsideLineX(p, ctx, dir) {
  const xs = ctx.st.players.filter(q => q.side !== p.side && q.holder.visible).map(q => q.pos.x * dir).sort((a, b) => b - a);
  return xs.length > 1 ? xs[1] * dir : null;
}
function nearestFoe(p, ctx) {
  let best = null, bd = 1e9;
  for (const q of ctx.st.players) if (q.side !== p.side && q.holder.visible) { const d = q.pos.distanceTo(p.pos); if (d < bd) { bd = d; best = q; } }
  return [best, bd];
}
function ballZAt(ctx, t) {
  const s = ctx.sample(t); if (!s) return 0;
  return (s.a[4] + (s.b[4] - s.a[4]) * s.t) / 10;
}
// the player's own speed (m/s of match time) just before a moment, from the engine frames: the clip is chosen
// ~0.5 s before the contact, when the body on screen may still be speeding up or slowing down
function speedAt(ctx, i, t) {
  const pos = tt => { const s = ctx.sample(tt); if (!s) return null; const k = 8 + 2 * i; const L = j => (s.a[j] + (s.b[j] - s.a[j]) * s.t) / 10; return [L(k), L(k + 1)]; };
  const p0 = pos(t - 2), p1 = pos(t - 0.05);
  if (!p0 || !p1 || p0[0] < -8 || p1[0] < -8) return null;
  return Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / (1.95 * 0.1);
}
function ensureOnce(p, ctx, name) {
  const a = p.A[name]; if (!a || !PLAY_ONCE.has(name) || a._attOnce) return;
  a.setLoop(ctx.THREE.LoopOnce, 1); a.clampWhenFinished = true; a._attOnce = true;
}
const rosterIdx = (ctx, pid) => pid ? ctx.st.roster.findIndex(r => r.id === pid) : -1;
function lastKickBefore(ctx, a) {
  const acts = ctx.st.acts;
  for (let k = acts.indexOf(a) - 1; k >= 0 && k > acts.length - 60; k--) if (KICK.has(acts[k][2])) return acts[k];
  return null;
}

// ---------------------------------------------------------------- the clip for each ball action
function clipForAct(p, a, ctx) {
  for (const k in NEW_CONTACT) if (ctx.CONTACT[k] == null) ctx.CONTACT[k] = NEW_CONTACT[k];   // shared table: timing of the new clips
  if (baseline()) return undefined;
  ensureClips(p, ctx);
  if (awayFromBall(p, a, ctx)) return null;                     // V21: the engine played it before he got there
  if (KICK.has(a[ctx.A.KIND])) p._attSync = actTime(a);
  const st = ctx.st, I = ctx.A, kind = a[I.KIND], o = String(a[I.OUT] || ''), rs = a[I.RS] || '';
  const real = speedAt(ctx, p.i, actTime(a)) ?? p.vel.length() / rateOf(st), running = real > 1.8;
  const x0 = a[I.X0] / 10, y0 = a[I.Y0] / 10, dx = a[I.X1] / 10 - x0, dy = a[I.Y1] / 10 - y0, dist = Math.hypot(dx, dy);
  const aim = () => { if (dist > 0.3) p._attAim = { yaw: angTo(dx, dy), tick: actTime(a) }; };
  const pick = (r, why) => { note('pick:' + kind + '>' + (r ? r[0] : 'none') + (why ? ':' + why : '')); return r; };

  if (kind === 'pen') { aim(); return pick(a[0] % 2 ? ['Penalty_Kick', 0.9, 'Penalty_B', 0.8] : ['Penalty_B', 0.8, 'Penalty_Kick', 0.9]); }
  if (SHOT_KINDS.has(kind)) {
    aim();
    const bz = ballZAt(ctx, actTime(a));
    const gx = a[I.X1] / 10 > W / 2 ? W : 0, dGoal = Math.hypot(gx - x0, CY - y0);
    if (rs === 'fk') return pick(['Strike', 0.9, 'Kick_Soccerball', 0.45], 'fk');
    if (kind === 'volley' || bz > 0.5) {
      // a high ball in the box: the scissor kick, now and then
      if (bz > 1.15 && dGoal < 16 && p.A.Scissor_Kick && a[0] % 3 === 0) { ensureOnce(p, ctx, 'Scissor_Kick'); return pick(['Scissor_Kick', 2.0, 'Strike', 0.8], 'volley-high'); }
      return pick(running ? ['Strike_Run', 0.8, 'Strike', 0.8] : ['Strike', 0.8, 'Strike_Run', 0.8], 'volley');
    }
    // close range: a placed side-foot finish when set, in stride when arriving on the run
    if (dGoal < 9) return pick(running ? ['Strike_Run', 0.6, 'Kick_Soccerball', 0.45] : ['Soccer_Pass', 0.65, 'Kick_Soccerball', 0.45], 'close');
    return pick(running ? ['Strike_Run', 0.8, 'Kick_Soccerball', 0.45] : ['Strike', 0.85, 'Kick_Soccerball', 0.45], 'open');
  }
  if (kind === 'header') {
    aim();
    // V21: by the height of the ball at the touch — a real jump for a high cross, a standing header at head height,
    // a volley when the engine's "header" is too low for the head
    { const c = headerClip(p, a, ctx); p._attSync = a.vt ?? actTime(a); return pick(c, o); }   // V22: timed on the ball's closest pass
  }
  if (kind === 'tackle') return pick(tackleClip(p, a, ctx));   // V21: a forward pressing: poke, stab in stride, the odd slide
  if (kind === 'cross') { aim(); return pick(running && !rs ? ['Strike_Run', 0.8, 'Kick_Soccerball', 0.45] : ['Strike', 0.85, 'Kick_Soccerball', 0.45]); }
  if (kind === 'dribble') {
    // Spin only for a real beat-a-man (he rode a tackle) at a speed a spin can be done at; the Dribble run otherwise
    const [, dFoe] = nearestFoe(p, ctx);
    if (o === 'beat' && real < 2.4 && dFoe < 3.5) return pick(['Spin', 0.7, null, 0], 'beat');
    pick(null, 'run'); return null;
  }
  if (kind === 'int') return pick(touchClip(p, a, ctx));
  if (kind === 'ctrl') {
    if (real > 2.2) return pick(touchClip(p, a, ctx), 'run');
    // holding the ball up: a ball played up to him from behind, back to goal, a marker close
    const dir = attackDir(p, ctx), prev = lastKickBefore(ctx, a);
    const fromBehind = prev && (a[I.X0] - prev[I.X0]) / 10 * dir > 4;
    const [, dFoe] = nearestFoe(p, ctx);
    if (fromBehind && dFoe < 4) {
      p._attShield = actTime(a);
      return pick((a[I.APEX] || 0) / 10 > 1.1 ? ['Trap_C', 1.4, 'Receive_Ball', 1.2] : ['Receive_Ball', 1.3, 'Trap_C', 1.4], 'holdup');
    }
    return pick(touchClip(p, a, ctx));                          // V21: a plain first touch by the height of the ball
  }
  return undefined;
}

// ---------------------------------------------------------------- measuring (window.__rfAnim_att)
function measureContact(p, ctx, from, to, real) {
  const I = ctx.A;
  for (const a of ctx.actsBetween(from, to)) {
    if (a[I.P] !== p.i || actTime(a) <= from) continue;
    const kind = a[I.KIND], cur = p.cur, act = p.A[cur], c = ctx.CONTACT[cur];
    note('n:' + kind); note('clip:' + kind + '>' + cur);
    const bz = ballZAt(ctx, actTime(a));
    let ok;
    if (SHOT_KINDS.has(kind)) ok = SHOT_CLIPS.has(cur) && !(cur === 'Strike' && real > 2.6) && !(cur === 'Scissor_Kick' && bz < 0.8);
    else if (kind === 'header') ok = HEAD_CLIPS.has(cur) && !(bz > 1.9 && !JUMP_HEAD.has(cur));
    else if (kind === 'pen') ok = cur === 'Penalty_B' || cur === 'Penalty_Kick';
    else if (kind === 'cross' || kind === 'pass' || kind === 'long' || kind === 'through') ok = ['Strike', 'Strike_Run', 'Soccer_Pass', 'Kick_Soccerball', 'Kick_B'].includes(cur);
    else if (kind === 'dribble') ok = cur !== 'Spin' || real < 2.4;
    else continue;
    note('ok:' + kind, ok ? 1 : 0);
    if (!ok) noteEx('bad', [kind, cur, +real.toFixed(1), String(a[I.OUT] || ''), +bz.toFixed(2)]);
    if (KICK.has(kind) && act && c != null) { note('cErrSum:' + kind, Math.abs(act.time - c) / Math.max(0.1, act.timeScale) * 1000); note('cErrN:' + kind); }
    const dist = Math.hypot(a[I.X1] - a[I.X0], a[I.Y1] - a[I.Y0]) / 10;
    if ((SHOT_KINDS.has(kind) || kind === 'header' || kind === 'cross' || kind === 'pen') && dist > 0.5) {
      const e = Math.abs(wrap(p.yaw - angTo(a[I.X1] - a[I.X0], a[I.Y1] - a[I.Y0]))) * 180 / Math.PI;
      note('faceSum', e); note('faceN'); if (e > 45) { note('face45'); noteEx('faceBad', [kind, cur, Math.round(e), +p.busy.toFixed(2), p._attAim ? +(ctx.st.playhead - p._attAim.tick).toFixed(1) : null, act ? +act.time.toFixed(2) : null]); }
    }
  }
}
function measureLoco(p, ctx, m) {
  const s = M();
  const vAtt = p.vel.x * attackDir(p, ctx) / m.rate;
  note('loco');
  if (!p.owner && vAtt > 1.5 && p.busy <= 0) { note('fwdRun'); if (BACKWARDS.has(p.cur)) { note('fwdRunBack'); s.backBy ||= {}; s.backBy[p.cur] = (s.backBy[p.cur] || 0) + 1; } }
  // sliding: legs vs body speed (the same rule as stadium3d's slideCheck)
  const speed = m.speed, tb = p.A.Trot_Base ? p.A.Trot_Base.getEffectiveWeight() : 0;
  const ref = STRIDE[p.cur] ? ctx.strideOf(p, p.cur) / (1 + tb) : 0;
  let bad;
  if (ref) { const legs = ref * (p.A[p.cur].timeScale || 1); bad = speed > 0.3 && Math.abs(legs - speed) / Math.max(speed, legs) > 0.35; }
  else bad = speed > 0.6 && !OWN_FEET.has(p.cur);
  if (bad) { note('slide'); s.slideBy ||= {}; s.slideBy[p.cur] = (s.slideBy[p.cur] || 0) + 1; }
}

// ---------------------------------------------------------------- reactions (own little state machine)
function startReact(p, ctx, list, why) {
  list = list.filter(r => p.A[r.clip]); if (!list.length) return false;
  p._attR = { list, i: 0, el: 0, why };
  beginStep(p, ctx);
  note('react:' + why);
  return true;
}
function beginStep(p, ctx) {
  const R = p._attR, r = R.list[R.i], act = p.A[r.clip];
  ensureOnce(p, ctx, r.clip);
  if (p.cur === r.clip) { act.reset(); act.play(); } else ctx.play(p, r.clip, r.fade ?? 0.18);
  act.timeScale = r.ts || 1; act.time = r.from || 0;
  R.el = 0; R.dur = r.dur ?? (act.getClip().duration - (r.from || 0)) / act.timeScale;
  p.busy = R.dur;
}
function endReact(p, ctx, real) {
  p._attR = null; p.model.position.z = 0; p.busy = 0;
  if (real < 0.3) ctx.play(p, 'Breathing_Idle', 0.35);
}
function stepReact(p, ctx, m) {
  const R = p._attR, r = R.list[R.i], dt = m.dt;
  if (p.cur !== r.clip) {
    // the shared goal celebration started over ours: ours goes on; anything else (a kick, a fall) takes over
    if (CORE_CELEB.has(p.cur) || p.cur === 'Breathing_Idle') { ctx.play(p, r.clip, 0.12); p.A[r.clip].time = (r.from || 0) + R.el * (r.ts || 1); }
    else { p._attR = null; p.model.position.z = 0; return false; }
  }
  // a standing reaction while the engine walks him away: stop it instead of sliding over the grass
  const moving = r.clip === 'KneeSlide' ? m.real > 7 : r.clip === 'Run_Stop' ? m.real > 3.5 : m.real > 1.7;
  if (moving) {
    note('reactCut:' + r.clip); endReact(p, ctx, m.real);
    // V22: the engine runs him off: the reaction carries on as a gesture over the run
    gesture(p, ctx, R.why === 'goal' ? 'G_ArmsUp' : R.why === 'save' || R.why === 'block' ? 'G_Shock' : R.why === 'offside' ? 'G_What' : 'G_HandsHead');
    return false;
  }
  R.el += dt; p.busy = Math.max(0.05, R.dur - R.el);
  if (r.clip === 'KneeSlide') p.model.position.z = -kneeZ(p.A.KneeSlide.time) * (p.model.scale.y / p.baseScale);
  // facing: the goal he shot at, the assistant's flag, where he runs…
  let fy = null;
  if (r.face === 'run') { if (m.real > 0.5) fy = angTo(p.vel.x, p.vel.z); }
  else if (r.face && r.face.x !== undefined) fy = angTo(r.face.x - p.pos.x, r.face.z - p.pos.z);
  else if (m.faceTo && r.face !== 'keep') fy = angTo(m.faceTo.x - p.pos.x, m.faceTo.z - p.pos.z);
  if (fy !== null) p.yaw += wrap(fy - p.yaw) * Math.min(1, dt * (r.clip === 'KneeSlide' ? 2 : 4));
  p.holder.rotation.y = p.yaw;
  ctx.trotBlend(p, 0, dt * 3); p.lastReal = m.real;
  if (R.el >= R.dur) {
    p.model.position.z = 0;
    if (++R.i < R.list.length) beginStep(p, ctx); else endReact(p, ctx, m.real);
  }
  return true;
}

// the engine's moments (goal, save, wide, over, block, offside) that concern this forward
function checkMoments(p, ctx, s) {
  const st = ctx.st, rid = st.roster?.[p.i]?.id; if (!rid || st.rp) return;   // a goal replay only shows the play again
  for (const mo of st.moments) {
    if (mo.tick > st.playhead || mo.tick < st.playhead - 12) continue;
    if (mo.res === 'goal' && (!s.goal || s.goal.tick !== mo.tick)) { const k = rosterIdx(ctx, mo.pid); s.goal = { tick: mo.tick, scorer: k, side: k >= 0 ? st.players[k].side : null }; }
    if (mo.pid !== rid) continue;
    const key = mo.tick + ':' + mo.res + ':' + p.i; if (s.seenMo.has(key)) continue;
    s.seenMo.add(key);
    if (['goal', 'save', 'wide', 'over', 'block', 'offside'].includes(mo.res)) {
      p._attPending = { res: mo.res, tick: mo.tick };
      if (M()) p._attWatch = { res: mo.res, t: st.playhead, seen: false };
    }
  }
}
function firePending(p, ctx, m) {
  const P = p._attPending; if (!P) return false;
  const st = ctx.st;
  if (st.rp || st.playhead - P.tick > st.hz * (P.res === 'goal' ? 1.5 : 5)) { p._attPending = null; note('pendingLost:' + P.res); return false; }
  if (p.busy > 0.15 && !CORE_CELEB.has(p.cur) && p.cur !== 'Breathing_Idle') return false;   // still finishing the shot
  // a standing reaction waits until he slows down (a scorer arriving at speed slides on his knees instead)
  if (m.real > 1.2 && P.res !== 'goal' && !(P.res === 'offside' && m.real > 2.6)) return false;
  p._attPending = null;
  const dir = attackDir(p, ctx), goal = { x: dir * W / 2, z: 0 }, v = (p.i * 7 + P.tick) % 4;
  let list = null;
  if (P.res === 'goal') {
    const celebrate = [{ clip: 'Victory', dur: 2.6 }, { clip: 'Celebrate_Victory', dur: 2.6 }, { clip: 'Cheer', dur: 2.4 }, { clip: 'Celebrate_Fist_Pump', dur: 2.6 }][v];
    list = m.real > 1.0 && p.A.KneeSlide ? [{ clip: 'KneeSlide', dur: 1.45, face: 'run', fade: 0.12 }, { ...celebrate, face: 'keep' }] : [{ ...celebrate, face: 'keep' }];
  } else if (P.res === 'save') list = [{ clip: v % 2 ? 'Surprised' : 'Angry', dur: 1.8, face: goal }];
  else if (P.res === 'wide' || P.res === 'over') list = [{ clip: v % 2 ? 'Defeated' : 'Disappointed', dur: 2.0, from: v % 2 ? 0.3 : 0.5, face: goal }];
  else if (P.res === 'block') list = [{ clip: 'Angry', dur: 1.5 }];
  else if (P.res === 'offside') {
    const ar = { x: p.pos.x, z: (p.pos.z > 0 ? 1 : -1) * 35 };            // the assistant on the nearer touchline
    list = (m.real > 2.6 && p.A.Run_Stop ? [{ clip: 'Run_Stop', dur: 0.75 / tsOf(st), ts: tsOf(st), face: 'run', fade: 0.1 }] : []).concat([{ clip: 'Arguing', dur: 2.2, from: 0.4, face: ar }]);
  }
  return list ? startReact(p, ctx, list, P.res) : false;
}

// ---------------------------------------------------------------- locomotion
function turn(p, yaw, k, dt) { turnStep(p, yaw, k, dt, 9); p.holder.rotation.y = p.yaw; }   // V21: never a snap round in one frame
function busyStep(p, ctx, m, yaw, k) {
  turn(p, yaw, k, m.dt);
  ctx.trotBlend(p, 0, m.dt * 3); p.busy -= m.dt; p.lastReal = m.real;
  if (p.busy <= 0) ctx.play(p, 'Breathing_Idle', 0.3);
  return true;
}
// the forward run: walk · jog · run · sprint facing where he goes (as the shared default, without the 8-way modes)
function runForward(p, ctx, m) {
  const { real, speed, dt } = m;
  turn(p, angTo(p.vel.x, p.vel.z), 9, dt);
  const name = pickGait(p, gaitMotion(p, ctx, real).v, dt, false);   // V22: steady gaits
  ctx.play(p, name);
  const w = name === 'Walk2' ? ctx.clamp(real / 1.2, 0.55, 1) : 1;
  p.A[name].timeScale = ctx.clamp(speed / (ctx.strideOf(p, name) * w), 0.3, 8);
  ctx.trotBlend(p, (1 - w) / w, dt);
  p.mode = 'fwd'; p.modeT = 0; p.lastReal = real;
  return true;
}
function locomotion(p, m, ctx) {
  const st = ctx.st, s = S(ctx);
  if (M()) {   // measurement, before anything changes the clip this frame
    const from = p._attPH ?? st.playhead;
    if (st.playhead > from && st.playhead - from < st.hz) measureContact(p, ctx, from, st.playhead, m.real);
    measureLoco(p, ctx, m);
    const Wt = p._attWatch;
    if (Wt) { if (REACT_CLIPS.has(p.cur)) Wt.seen = true; if (st.playhead - Wt.t > st.hz * 3.5) { note('watch:' + Wt.res); note('reacted:' + Wt.res, Wt.seen ? 1 : 0); p._attWatch = null; } }
    window.__rfAttCtx = ctx;
  }
  const jumped = p._attPH != null && (st.playhead < p._attPH - 0.5 || st.playhead > p._attPH + st.hz * 2);
  p._attPH = st.playhead;
  if (jumped && (p._attR || p._attPending)) { if (p._attR) { p._attR = null; p.model.position.z = 0; p.busy = 0; } p._attPending = null; }
  checkMoments(p, ctx, s);
  if (baseline()) return undefined;
  giveWay(p, m.real, ctx); reach(p, ctx, m.dt); look(p, ctx, m.dt);   // V21: shared with the other outfield positions
  if (st.paused || st.free) { if (p._attR) { p._attR = null; p.model.position.z = 0; } return undefined; }

  if (st.rp && p._attR) { p._attR = null; p.model.position.z = 0; p.busy = 0; }
  if (!p._attR && setPiece(p, m, ctx)) return true;             // V22: the set-piece routine (stand off the ball, run up)
  if (p._attR && stepReact(p, ctx, m)) return true;
  if (firePending(p, ctx, m)) return true;

  const dir = attackDir(p, ctx);
  // the kick's contact frame stays locked on the action's moment even when the picture changes pace on the way
  // (slow motion easing in before a shot, catching up after a stall): the clip phase follows the playhead
  if (p.busy > 0 && p._attSync != null && ctx.CONTACT[p.cur] != null && p.A[p.cur]) {
    const until = p._attSync - st.playhead;
    if (until > 0 && until < st.hz * 2) {
      const act = p.A[p.cur], want = ctx.CONTACT[p.cur] - until / Math.max(1, st.hz * (st.slow || 1)) * act.timeScale;
      if (want >= 0 && AIM_CLIPS.has(p.cur) && act.time <= ctx.CONTACT[p.cur] + 0.05 && Math.abs(act.time - want) > 0.02) { p.busy += (act.time - want) / act.timeScale; act.time = want; note('sync'); }
    } else if (until < -st.hz) p._attSync = null;
  }
  // while a kick or header plays, the body turns to where the ball is sent
  if (p.busy > 0 && p._attAim && st.playhead - p._attAim.tick < st.hz * 1.2 && AIM_CLIPS.has(p.cur)) return busyStep(p, ctx, m, p._attAim.yaw, 10);
  // team-mates celebrating a goal turn to the scorer
  if (p.busy > 0 && s.goal && s.goal.side === p.side && s.goal.scorer >= 0 && s.goal.scorer !== p.i && CORE_CELEB.has(p.cur) && st.playhead - s.goal.tick < st.hz * 5) {
    const sc = st.players[s.goal.scorer];
    return busyStep(p, ctx, m, angTo(sc.pos.x - p.pos.x, sc.pos.z - p.pos.z), 5);
  }
  // a turn or a first touch gives way to the shot / pass that follows straight after it (beat a man, then shoot)
  if (p.busy > 0 && (p.cur === 'Spin' || p.cur === 'Receive_Ball' || p.cur === 'Trap_C')) {
    const rate = Math.max(1, st.hz * (st.slow || 1));
    for (const a of ctx.actsBetween(st.playhead, st.playhead + rate * 0.9)) {
      if (a[ctx.A.P] !== p.i || !KICK.has(a[ctx.A.KIND])) continue;
      const until = (actTime(a) - st.playhead) / rate;
      if (p.busy > until * 0.4) { p.busy = until * 0.4; note('giveWay:' + p.cur); }
      break;
    }
  }
  // first touch with the back to goal: he keeps his back into the marker while the trap plays
  if (p.busy > 0 && p._attShield != null && st.playhead - p._attShield < st.hz * 1.5 && (p.cur === 'Receive_Ball' || p.cur === 'Trap_C')) {
    const [foe, d] = nearestFoe(p, ctx);
    if (foe && d < 4) return busyStep(p, ctx, m, angTo(p.pos.x - foe.pos.x, p.pos.z - foe.pos.z), 4);
  }
  if (p.busy > 0) return undefined;

  // kick-off: an alert stance at the centre circle while the ball waits on the spot
  const bp = ctx.ballPos();
  if (s.frame !== st.playhead) { s.frame = st.playhead; const still = s.ball && Math.hypot(bp.x - s.ball.x, bp.z - s.ball.z) < 0.02; s.ballStill = still ? s.ballStill + m.dt : 0; (s.ball ||= bp.clone()).copy(bp); }
  if (m.real < 0.3 && !p.owner && Math.hypot(bp.x, bp.z) < 0.6 && bp.y < 0.4 && s.ballStill > 0.3 && p.A.Soccer_Idle) {
    turn(p, angTo(bp.x - p.pos.x, bp.z - p.pos.z), 3, m.dt);
    ctx.play(p, 'Soccer_Idle', 0.4); ctx.trotBlend(p, 0, m.dt); p.lastReal = m.real; note('kickoffStance');
    return true;
  }
  // holding the ball up: standing on the ball with a marker goal-side of him, he keeps his back into him
  if (p.owner && m.real < 0.6) {
    const [foe, d] = nearestFoe(p, ctx);
    if (foe && d < 2.5 && (foe.pos.x - p.pos.x) * dir > 0) {
      turn(p, angTo(p.pos.x - foe.pos.x, p.pos.z - foe.pos.z), 4, m.dt);
      ctx.play(p, 'Breathing_Idle', 0.3); ctx.trotBlend(p, 0, m.dt); p.lastReal = m.real; note('shield');
      return true;
    }
  }
  if (p.owner) return undefined;

  const vAtt = p.vel.x * dir / m.rate;            // real m/s towards the opponents' goal
  // the burst on the last defender's shoulder: from a jog into a sprint in one explosive start
  if (m.real > 4.3 && m.prevReal < 2.4 && vAtt > 2.5 && p.A.Idle_Sprint && st.playhead - (p._attBurst ?? -1e9) > st.hz * 4) {
    const line = offsideLineX(p, ctx, dir);
    if (line != null && Math.abs(p.pos.x - line) < 5) {
      p._attBurst = st.playhead; turn(p, angTo(p.vel.x, p.vel.z), 12, m.dt);
      ctx.play(p, 'Idle_Sprint', 0.1); const ts = ctx.clamp(m.rate * 0.75, 1, 2.2); p.A.Idle_Sprint.timeScale = ts;
      p.busy = p.A.Idle_Sprint.getClip().duration / ts * 0.6; p.lastReal = m.real; note('burst');
      return true;
    }
  }
  // runs towards goal (or any fast run) face forward: no backpedal / strafe / diagonal jog on a forward run
  if (m.faceTo && m.real > 0.6 && m.real < 5.2 && (vAtt > 0.5 || m.real > 3.0)) {
    const a = wrap(angTo(p.vel.x, p.vel.z) - angTo(m.faceTo.x - p.pos.x, m.faceTo.z - p.pos.z));
    if (Math.abs(a) >= 0.6 || (p.mode && p.mode !== 'fwd')) return runForward(p, ctx, m);
  }
  return undefined;
}

export default { clipForAct, locomotion };
