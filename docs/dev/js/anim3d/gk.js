// V18: 3D animation rules for the GOALKEEPER. Loaded by stadium3d.js through ./index.js.
// Hooks: clipForAct(p, a, ctx) -> [clip, dur, fallback, fallbackDur, contact] | null | undefined (default)
//        locomotion(p, m, ctx)  -> true when this module played the animation for this frame
//
// What this module does for the keeper:
//  - saves chosen from the engine's outcome (catch/parry/claim × left/right/centre × high/mid/low) AND from where the
//    ball really is relative to the keeper's body, timed with contact frames measured on the bones (hands at the
//    ball's height), so the gloves meet the ball at the save moment;
//  - the body keeps facing the shot while it dives. The engine moves the keeper to the save point in one step, and
//    before this the body turned to face that sideways movement, so the dive went the wrong way. The holder now
//    glides to the save point during the take-off, so the dive carries him there instead of him sliding on his feet;
//  - each move plays to its end and he gets up with the clip's own get-up (no pop back to the idle pose);
//  - beaten keepers dive, jump, or stay rooted for a shot into the far top corner, timed on the ball crossing the
//    line; a penalty taker sends him the wrong way now and then. This replaces the old moment-based keeperReact,
//    which this module silences so that no save plays twice;
//  - crosses: he runs out and jumps to claim (GK_Catch_Run/GK_Catch3) or jumps standing (GK_Catch4);
//  - the ball sits in his gloves while he holds it, and he bounces it when he stands with it. No "Dribble" with the
//    ball in his hands. Distribution: rolled out (GK_Pass), side-arm (GK_Throw2) or overarm (GK_Overhand) throws, a
//    drop-kick from the hands (GK_DropKick2) for long balls; goal kicks and free kicks with a short run-up;
//  - set position: Goalkeeper_Idle (ready) when the ball is in his half, a relaxed Breathing_Idle when it is far
//    away; side-steps along the line (GK_Side_A/B slow, GK_Step_Left/Right faster, Strafe for quick shuffles);
//    backpedals facing the ball;
//  - reactions: frustration after conceding (Disappointed/Angry), a fist pump or applause when his team scores, and
//    organising the defence (Arguing: pointing, shouting) before a corner against.
// V21: with the ball in his hands he stands in a holding pose (GK_Hold, both gloves on the ball at his chest); the ball
//  goes into the throwing hand for the wind-up and leaves it on a short arc (no jump from the hand to the grass);
//  he gets up from a dive at the clip's own pace (no lying-to-standing pop) and stays down after a goal; the beaten
//  dive is timed on the ball going past him, not on the goal line behind him; goal kicks have a set moment and a
//  run-up; the side-step / backpedal choice no longer flickers.
// Test hooks: window.__rfGkOff = true turns the module off (the stadium defaults play; the counters still run);
//             window.__rfAnim_gk = {} collects counters (see measure()); window.__rfGkDbg = [] logs starts, contacts,
//             pops and the beaten-keeper decisions.

import { turnStep } from './outfield.js?v=mxz34xt1';

// V22: the keeper's body turns like a body too: eased, and never faster than TURN rad/s (it whipped round up to 50°
// in one frame when he changed from a backpedal to a run: the yaw steps of 30–60° a frame)
const TURN = 9;
const SHOT_KINDS = new Set(['shot', 'header', 'volley', 'pen']);
const KICK_KINDS = new Set(['pass', 'long', 'through', 'cross', 'clear', 'throw', 'shot', 'header', 'volley', 'pen']);
const actTime = a => a[0] - 1 + (a[1] || 0);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

// ---- measured on the bones (hands/feet world positions every 1/30 s): contact moments, the clip time when the move
// is over (standing again), the ground phase of the clips that go down, and where the ball leaves the hands
const END = { GK_Dive_Left: 3.3, GK_Dive_Right: 3.3, Goalkeeper_Diving_Save: 3.3, GK_BodyBlock: 2.45, GK_BodyBlock2: 2.35,
  GK_Catch4: 1.75, GK_Catch_Stand: 1.75, GK_Catch3: 2.35, GK_Catch_Run: 2.35, GK_Catch1: 1.8, GK_Scoop2: 1.75, GK_Scoop: 1.75,
  GK_Block: 1.6, Goalkeeper_Catch: 1.75, GK_Miss: 2.1, GK_Overhand: 2.3, GK_Throw: 2.3, GK_Throw2: 2.6, GK_Pass: 2.4,
  GK_DropKick2: 3.0, GK_Drop_Kick: 3.0, Strike_Run: 1.1, Strike: 1.15, Soccer_Pass: 1.2,
  Disappointed: 3.2, Angry: 2.15, FistPump: 2.0, Clapping: 1.15, Arguing: 2.4 };
// [goes down, starts getting up] (clip seconds)
const GROUND = { GK_Dive_Left: [1.35, 2.4], GK_Dive_Right: [1.35, 2.4], Goalkeeper_Diving_Save: [1.35, 2.45], GK_BodyBlock: [0.8, 1.9], GK_BodyBlock2: [0.75, 1.8] };
// the ball leaves the gloves (throws) / is dropped onto the foot (drop kicks)
const RELEASE = { GK_Overhand: 1.5, GK_Throw: 1.5, GK_Throw2: 1.62, GK_Pass: 1.2, GK_DropKick2: 1.62, GK_Drop_Kick: 1.62 };
// V21: the hand that throws (0 left, 1 right; the left hand drops the ball for a drop-kick) and the clip second from
// which that hand alone has the ball (measured on the bones)
const THROW_HAND = { GK_Pass: [1, 0.3], GK_Throw2: [1, 0.45], GK_Throw: [1, 0.45], GK_Overhand: [1, 0.35], GK_DropKick2: [0, 0.9], GK_Drop_Kick: [0, 0.9] };
// V21: clip seconds at the start of each release that can be left out when there is little time after a catch (he
// only stands with the ball there); a drop-kick was started the moment he caught the ball to fit its 2 s lead-in
const SKIP = { GK_DropKick2: 1.0, GK_Drop_Kick: 1.0, GK_Throw2: 0.4, GK_Overhand: 0.3, GK_Throw: 0.3, GK_Pass: 0.25 };
const DIST = new Set(['GK_Overhand', 'GK_Throw', 'GK_Throw2', 'GK_Pass', 'GK_DropKick2', 'GK_Drop_Kick']);
const SAVES = new Set(['GK_Dive_Left', 'GK_Dive_Right', 'Goalkeeper_Diving_Save', 'GK_BodyBlock', 'GK_BodyBlock2', 'GK_Catch4', 'GK_Catch_Stand',
  'GK_Catch3', 'GK_Catch_Run', 'GK_Catch1', 'GK_Scoop2', 'GK_Scoop', 'GK_Block', 'Goalkeeper_Catch', 'GK_Miss']);
const CARRY = new Set(['GK_Dive_Left', 'GK_Dive_Right', 'Goalkeeper_Diving_Save', 'GK_BodyBlock', 'GK_BodyBlock2', 'GK_Catch3', 'GK_Catch_Run']);  // the clip carries him
const REACT = new Set(['Disappointed', 'Angry', 'FistPump', 'Clapping', 'Arguing']);
const KICKS = new Set(['Strike_Run', 'Strike', 'Soccer_Pass']);
const OWN = new Set([...SAVES, ...DIST, ...REACT]);
// moving clips this module plays itself, with their stride (m/s at timeScale 1 for a 1.8 m player)
const STRIDE = { GK_Side_A: 1.38, GK_Side_B: 1.57, GK_Step_Left: 1.82, GK_Step_Right: 1.82, Strafe_Left: 4.05, Strafe_Right: 4.05,
  Jog_Backward: 1.97, Jog_Diag_BL: 2.23, Jog_Diag_BR: 2.05, Walk2: 1.48, Jog_Forward: 2.36, Run: 3.68, Sprint: 5.28 };

/** Contact moment (clip seconds) where the hands are at the ball's height z (metres) / the ball leaves. */
function contactFor(name, z) {
  switch (name) {
    case 'GK_Dive_Left': case 'GK_Dive_Right': return z > 1.1 ? 0.87 : z > 0.75 ? 0.97 : z > 0.45 ? 1.1 : 1.2;
    case 'Goalkeeper_Diving_Save': return z > 0.75 ? 1.0 : 1.2;
    case 'GK_Catch4': case 'GK_Catch_Stand': return z < 1.55 ? 0.5 : z < 1.95 ? 0.6 : z < 2.15 ? 0.7 : 0.83;
    case 'GK_Catch3': case 'GK_Catch_Run': return z < 1.5 ? 1.22 : z < 1.9 ? 1.3 : z < 2.15 ? 1.4 : 1.52;
    case 'GK_BodyBlock': case 'GK_BodyBlock2': return 1.0;
    case 'GK_Scoop2': case 'GK_Scoop': return 0.8;
    case 'GK_Catch1': return 1.05;
    case 'GK_Block': case 'Goalkeeper_Catch': return 1.0;
    case 'GK_Miss': return 0.73;
    case 'GK_Overhand': case 'GK_Throw': return 1.5;
    case 'GK_Throw2': return 1.62;
    case 'GK_Pass': return 1.2;
    case 'GK_DropKick2': return 2.13;
    case 'GK_Drop_Kick': return 2.1;
    default: return null;
  }
}

let C = null;           // ctx, kept from the calls
/** V21: the holding pose, built from the first frames of the overarm throw (both gloves on the ball at chest height). */
function ensureClips(p) {
  if (p.gkClips) return; p.gkClips = true;
  const src = p.A.GK_Overhand || p.A.GK_Pass, U = C.THREE.AnimationUtils;
  if (!src || !U?.subclip || !p.mixer || p.A.GK_Hold) return;
  p.A.GK_Hold = p.mixer.clipAction(U.subclip(src.getClip(), 'GK_Hold', 0, 4, 30));
}
// state per keeper, kept on the player object (a new stadium = new players = fresh state)
const st = p => (p.gkS ||= { plans: {}, done: new Set(), head: null, score: null });
const off = () => typeof window !== 'undefined' && window.__rfGkOff;
const rateTicks = () => Math.max(1, C.st.hz * (C.st.slow || 1));                       // match ticks per real second
const gameRate = () => Math.max(0.3, (C.st.hz / 10) * (C.st.slow || 1));
const tsNow = () => C.clamp((C.st.hz / 10) * (C.st.slow || 1) * 0.55, 1, 2);            // oneShot's time scale
const world = (x, y) => new C.THREE.Vector3(C.toX(x / 10), 0, C.toZ(y / 10));           // engine decimetres -> world
const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
const rightOf = yaw => [-Math.cos(yaw), Math.sin(yaw)];                                  // + = the body's right
const now = () => performance.now();

/** The action that sent the ball to this one (the shot, cross or pass before it). */
function originAct(a) {
  const acts = C.st.acts, i = acts.indexOf(a);
  for (let k = i - 1; k >= 0 && k > i - 12; k--) {
    const b = acts[k]; if (b[3] === a[3]) continue;
    if (KICK_KINDS.has(b[2]) || b[2] === 'block' || b[2] === 'save') return b;
  }
  return null;
}
/** Where the ball came from for an action, as a world point. */
function originOf(a) { const b = originAct(a); return b ? world(b[5], b[6]) : null; }
/** Did the keeper's last action at or before tick t leave the ball in his hands? */
function handsAt(p, t) {
  const acts = C.st.acts;
  for (let k = acts.length - 1; k >= 0; k--) {
    const b = acts[k], bt = actTime(b); if (bt > t) continue; if (bt < t - 600) break;
    if (b[3] !== p.i) { if (KICK_KINDS.has(b[2]) || b[2] === 'ctrl' || b[2] === 'int' || b[2] === 'tackle') return false; continue; }
    return (b[2] === 'save' && /^(catch|claim)/.test(b[12] || '')) || (b[2] === 'int' && b[12] === 'gk');
  }
  return false;
}

// ------------------------------------------------------------------------------------------------- clip choice
function chooseSave(p, a) {
  const [how, dir, ht] = String(a[12] || '').split('.');
  const z = Math.max(0, (a[9] || 0) / 10);                    // ball height at the touch
  const ball = world(a[5], a[6]), from = originOf(a) || C.ballPos();
  const yaw = yawTo(p.pos, from), [rx, rz] = rightOf(yaw);
  const lat3 = (ball.x - p.pos.x) * rx + (ball.z - p.pos.z) * rz;   // where the ball really is, seen from his body
  const dist = Math.hypot(ball.x - p.pos.x, ball.z - p.pos.z), L = Math.abs(lat3);
  const side = L > 0.5 ? (lat3 > 0 ? 'right' : 'left') : dir === 'left' || dir === 'right' ? dir : 'centre';
  let name;
  if (how === 'claim') {
    // coming for a cross: a running jump if he has ground to cover, a standing jump otherwise; chest / low for a low ball
    if (z < 0.6) name = 'GK_Scoop2';
    else if (z < 1.45) name = 'GK_Catch1';
    else name = dist > 1.6 ? (p.A.GK_Catch_Run ? 'GK_Catch_Run' : 'GK_Catch3') : 'GK_Catch4';
  } else if (side !== 'centre' && (L > 0.9 || dir === 'left' || dir === 'right')) {
    if (z < 0.5 && L < 1.8) name = side === 'left' ? 'GK_BodyBlock' : 'GK_BodyBlock2';   // goes down sideways to smother it
    else name = side === 'left' ? 'GK_Dive_Left' : 'GK_Dive_Right';
  } else if (ht === 'high' || z > 1.5) name = 'GK_Catch4';
  else if (ht === 'low' || z < 0.5) name = how === 'catch' ? 'GK_Scoop2' : 'GK_Scoop';
  else name = how === 'catch' ? 'GK_Catch1' : 'GK_Block';
  if (!p.A[name]) name = CARRY.has(name) ? 'Goalkeeper_Diving_Save' : 'Goalkeeper_Catch';
  return { name, z, face: yaw, to: ball, glide: CARRY.has(name) ? (name.includes('Catch') ? 'run' : 'dive') : 'step' };
}
function chooseDistribution(p, a, rs) {
  const d = Math.hypot(a[7] - a[5], a[8] - a[6]) / 10, apex = (a[9] || 0) / 10, kind = a[2];
  const to = world(a[7], a[8]), face = yawTo(p.pos, to);
  if (rs === 'gk' || rs === 'fk') {
    const long = d > 28 || kind === 'long' || kind === 'clear' || apex > 2;
    const moving = p.vel.length() / gameRate() > 1.2;           // still walking onto the ball: a kick in stride
    return { name: long || moving ? 'Strike_Run' : 'Soccer_Pass', face };
  }
  if (!C.inHands(a)) return undefined;                         // ball at his feet: the shared kicks
  let name;
  if (kind === 'long' || kind === 'clear' || d > 42 || apex > 4) name = 'GK_DropKick2';
  else if (d < 16 && apex < 1) name = 'GK_Pass';
  else if (d < 28) name = 'GK_Throw2';
  else name = 'GK_Overhand';
  if (!p.A[name]) name = name === 'GK_DropKick2' ? 'GK_Drop_Kick' : 'GK_Throw';
  return { name, face };
}

function clipForAct(p, a, ctx) {
  C = ctx; if (off()) return undefined;
  const kind = a[2], rs = a[13] || '', s = st(p);
  let c = null;
  if (kind === 'save') c = chooseSave(p, a);
  else if (kind === 'int' && a[12] === 'gk') {
    // gathers a loose or through ball
    const z = (a[9] || 0) / 10, name = z < 0.6 ? 'GK_Scoop2' : z < 1.5 ? 'GK_Catch1' : 'GK_Catch4';
    const from = originOf(a); c = { name, z, face: from ? yawTo(p.pos, from) : p.yaw };
  } else if (KICK_KINDS.has(kind) && kind !== 'header' && kind !== 'throw') c = chooseDistribution(p, a, rs);
  if (!c) return undefined;
  if (DIST.has(c.name)) {
    // from the hands: this module starts it itself (drive), after the catch it follows, even when the engine releases
    // the ball sooner than the wind-up takes (planActions would skip it as "busy" and nothing would play)
    const contact = contactFor(c.name, 0);
    if (!s.pend || s.pend.a !== a) s.pend = { a, ...c, contact };
    return null;
  }
  const contact = contactFor(c.name, c.z ?? 0) ?? C.CONTACT[c.name] ?? 0.45;
  // on the move, a save starts late (part of its wind-up skipped, see drive) so his feet are not planted while he
  // still runs: planActions is told a shorter lead
  let lead = contact;
  if (SAVES.has(c.name)) {
    const minLead = (CARRY.has(c.name) ? 0.45 : 0.32) * tsNow();
    if (c.glide !== 'run' && p.vel.length() / gameRate() > 0.8) lead = Math.min(contact, minLead);
    // he reacts to the shot: the move never starts before the ball is struck (part of the set-up is skipped instead)
    const o = originAct(a);
    if (o) lead = Math.min(lead, Math.max(minLead, (actTime(a) - actTime(o)) / rateTicks() * tsNow() + 0.06));
  }
  c.lead = lead < contact ? lead : null;
  // planActions reads CONTACT[name] right after this call: the contact for this very ball (hands at its height).
  // (Proposed stadium3d.js change: read clip[4] instead, then this line can go.)
  C.CONTACT[c.name] = lead;
  s.plans[c.name] = { a, ...c, contact };
  const dur = Math.max(0.3, (END[c.name] ?? contact + 0.8) - contact);
  return [c.name, dur + contact - lead, CARRY.has(c.name) ? 'Goalkeeper_Diving_Save' : 'Goalkeeper_Catch', 1.6, lead];
}

// ------------------------------------------------------------------------------------------------- per frame
function locomotion(p, m, ctx) {
  C = ctx;
  const s = st(p), head = C.st.playhead ?? 0;
  ensureClips(p);
  if (s.head != null && head < s.head - 5) { s.done.clear(); s.react = null; s.runup = null; s.glide = null; s.move = null; s.rel = null; s.heldAt = null; }   // a replay went back
  // the old moment-based keeper reaction (keeperReact) gives way to the action-based saves and beaten dives below
  if (!off() && C.st.hasActs) for (const mo of C.st.moments) if ((mo.res === 'save' || mo.res === 'goal') && mo.tick > head - 12 && mo.tick < head + 60) C.st.dived.add(mo.tick);
  let r;
  try { r = off() ? undefined : drive(p, m, s, head); }
  catch (e) { if (!s.warned) { s.warned = true; console.warn('gk anim', e); } r = undefined; }
  measure(p, m, s, head);
  s.head = head;
  return r;
}

function drive(p, m, s, head) {
  const { dt, real, faceTo } = m, A = p.A, ts = tsNow();
  s.dt = dt;
  releaseArc(p, s, dt);
  if (p.lock) return undefined;
  scoreWatch(p, s, head);
  planBeaten(p, s, head);
  planRunup(p, s, head);
  if (s.runup) runupOffset(p, s);
  // his next release (throw, kick) of the ball: the move before it must leave time for its wind-up
  s.next = null;
  for (const a of C.actsBetween(head, head + rateTicks() * 2.5)) if (a[3] === p.i && KICK_KINDS.has(a[2])) { s.next = (actTime(a) - head) / rateTicks(); break; }

  // a throw / drop-kick from the hands, due now: starts once the catch before it is over (a late start skips part of
  // the wind-up instead of skipping the throw)
  const pd = s.pend;
  if (pd) {
    const until = (actTime(pd.a) - head) / rateTicks();
    if (until < -0.25 || !p.holder.visible) { if (window.__rfGkDbg) window.__rfGkDbg.push(['pendDrop', pd.name, +until.toFixed(2), p.cur]); s.pend = null; }
    else if (until * ts <= pd.contact) {
      const mn = s.move?.name, g = GROUND[mn], tt = mn ? A[mn].time : 0, sc = s.move?.plan?.contact ?? 0;
      const saving = s.move && SAVES.has(mn) && p.cur === mn;
      // not before he has the ball (a catch, a gather still to come) nor while the catch is not over
      // V21: ... and while there is time to spare the catch plays out before the wind-up starts (it was cut 0.15 s
      // after the ball was in his gloves)
      const spare = until * ts - (pd.contact - (SKIP[pd.name] ?? 0.2));
      const blocking = (!saving && !handsAt(p, head) && until > 0.15) || (saving && until > 0.3 && (tt < sc + 0.15 || (g && tt < g[1] + 0.75) || (spare > 0 && tt < (END[mn] ?? 9) - 0.25)));
      if (blocking && g && tt > sc + 0.15 && tt >= g[0] && tt < g[1]) { A[mn].time = g[1]; A[mn].timeScale = Math.max(A[mn].timeScale, ts * 2.2); }   // (V22: only once he is on the grass: it cut him out of mid-air)
      if (!blocking) {
        if (window.__rfGkDbg) window.__rfGkDbg.push(['pendGo', pd.name, +until.toFixed(2), p.cur, +tt.toFixed(2), head.toFixed(1), actTime(pd.a)]);
        s.pend = null;
        if (A[pd.name] && C.oneShot(p, pd.name, END[pd.name] - pd.contact)) {
          A[pd.name].time = Math.max(0, pd.contact - Math.max(0, until) * ts);
          s.plans[pd.name] = pd; s.cur = null; s.move = null;
          if (window.__rfAnim_gk) bump(until * ts < pd.contact - 0.15 ? 'distLate' : 'distOnTime');
        }
      }
    }
  }
  // a move started (by planActions or by this module): take its plan. A restart of the same clip shows as time going back.
  const act0 = A[p.cur]; let t0 = act0?.time ?? 0;
  if (p.cur !== s.cur || (s.move && s.move.name === p.cur && t0 < s.lastT - 0.05)) {
    const plan = s.plans[p.cur] || null;
    if (plan?.lead != null && plan.a && act0) { act0.time = Math.max(act0.time, plan.contact - Math.max(0, (actTime(plan.a) - head) / rateTicks()) * ts); t0 = act0.time; }
    s.move = OWN.has(p.cur) || (KICKS.has(p.cur) && plan) ? { name: p.cur, plan, start: t0, fast: 0 } : null;
    if (s.move && plan && (plan.glide === 'dive' || plan.glide === 'run' || plan.glide === 'step') && plan.to)
      s.glide = { to: plan.to.clone(), name: p.cur, contact: plan.contact, kind: plan.glide, start: t0 };
    else if (s.move && plan?.beaten) s.glide = { off: plan.beaten.clone(), name: p.cur, contact: plan.contact, kind: 'dive', start: t0 };
    s.cur = p.cur;
    if (plan && window.__rfGkDbg && plan.a) window.__rfGkDbg.push(['start', p.cur, +t0.toFixed(3), +((actTime(plan.a) - head) / rateTicks()).toFixed(3), +(act0?.timeScale || 0).toFixed(2), plan.contact, +rateTicks().toFixed(1), head.toFixed(1), actTime(plan.a)]);
    if (plan) delete s.plans[p.cur];
  }
  s.lastT = t0;

  // ---- a move of this module is playing: it plays to its end, facing the ball's origin / the target
  const mv = s.move;
  if (mv && A[mv.name] && p.cur === mv.name) {
    const act = A[mv.name], t = act.time, end = END[mv.name] ?? act.getClip().duration;
    const face = mv.plan?.face;
    if (face != null) turnStep(p, face, 12, dt, 11);
    p.holder.rotation.y = p.yaw;
    const g = GROUND[mv.name], contact = mv.plan?.contact ?? C.CONTACT[mv.name] ?? 0.5;
    // keeps the gloves (or the foot) on time: the picture slows down around shots after the move was planned, so the
    // clip's speed follows the time left to the action instead of running ahead of it
    const at = mv.plan?.at ?? (mv.plan?.a ? actTime(mv.plan.a) : null), due = at != null ? (at - head) / rateTicks() : null;
    if (due != null && !mv.synced) {
      if (due > 0.02 && t < contact - 0.01) act.timeScale = C.clamp((contact - t) / due, 0.4, 3);
      else { mv.synced = true; act.timeScale = ts; }
    }
    const passed = due == null || due <= 0;
    // the engine wants him somewhere else (not the jump to the save point right after the touch): lying down he gets up
    // faster, a standing move ends once the ball has gone
    const react = REACT.has(mv.name), sad = mv.name === 'Disappointed' || mv.name === 'Angry';
    // V21: dejected after a goal he stays where he is until it has played (the walk back for the kick-off cut it after
    // 0.4 s), then jogs to where the engine has him
    if (sad && mv.plan?.stay && !mv.stay) { mv.stay = true; s.glide = { endFrom: mv.plan.stay, k: 1, name: mv.name, hold: true }; }
    // (standing moves give way as soon as he walks; the dives only to a real run)
    const after = passed && (DIST.has(mv.name) ? t > (RELEASE[mv.name] ?? 1.5) + 0.15 : t > contact + 0.3);
    // V21: beaten for a goal there is no hurry (he stays down, then gets up slowly); after a parry he is up 1.4x faster
    const beaten = mv.plan?.at != null && !mv.plan.a;
    mv.fast = beaten || sad ? 0 : (react ? real > 0.5 : after && real > (g || CARRY.has(mv.name) ? 1.3 : 0.8)) ? mv.fast + dt : 0;
    if (mv.fast > (react ? 0.08 : g ? 0.25 : 0.1)) {
      if (g) { if (t >= g[0] && t < g[1]) act.time = g[1]; act.timeScale = Math.max(act.timeScale, ts * 1.4); }
      else { s.move = null; p.busy = 0; s.glide && (s.glide.name = null); return undefined; }
    }
    // the throw / kick that follows a catch: get up quicker, and leave the stage free for its wind-up (planActions
    // only starts it when the move before is nearly over)
    if (s.next != null && !DIST.has(mv.name) && !KICKS.has(mv.name)) {
      // V21: he lies on the ball no longer than he can afford, then gets up at the clip's own pace (a little quicker
      // at most: no lying-to-standing pop); the throw gives up part of its wind-up before the get-up is cut
      if (g && passed && t > contact + 0.3) {
        const wind = (s.pend?.contact ?? 1.2) / ts, up = (end - g[1]) / ts;
        if (t >= g[0] && t < g[1] && s.next < up + wind + 0.25) act.time = g[1];
        if (act.time >= g[1]) act.timeScale = ts * C.clamp(((end - act.time) / ts) / Math.max(0.2, s.next - wind * 0.8), 1, 1.45);
      }
      mv.cap = g ? null : Math.max(0.01, s.next * 0.45);
    } else mv.cap = null;
    // a throw or a drop-kick is taken standing: the feet stay where the move began until the ball has gone
    if (DIST.has(mv.name)) {
      mv.plant ||= p.holder.position.clone();
      const rel = RELEASE[mv.name] ?? 1.5;
      if (t < rel + 0.15) { s.plant = { pos: mv.plant, k: 1 }; }
    }
    applyGlide(p, s, t);
    applyPlant(p, s, mv && DIST.has(mv.name) && t < (RELEASE[mv.name] ?? 1.5) + 0.15);
    holdBall(p, s, t);
    let left = (end - act.time) / Math.max(0.01, act.timeScale);
    if (mv.cap != null && passed && SAVES.has(mv.name) && t > contact + 0.2) left = Math.min(left, mv.cap);
    C.trotBlend(p, 0, dt * 3);
    if (left <= 0) { s.move = null; p.busy = 0; C.play(p, idleFor(p), 0.35); }
    else p.busy = left;
    p.lastReal = real;
    return true;
  }
  if (mv) s.move = null;
  if (p.busy > 0) return undefined;                           // someone else's one-shot (a fall, a card): the default
  applyGlide(p, s, null);
  applyPlant(p, s, false);
  // ---- a reaction waiting for a free moment
  const sadNext = s.react && (s.react.name === 'Disappointed' || s.react.name === 'Angry');
  if (s.react && now() >= s.react.at && (real < 0.9 || sadNext) && !s.runup) {
    const n = s.react.name; s.react = null;
    if (A[n] && C.oneShot(p, n, END[n])) { A[n].time = 0; A[n].timeScale = 1; s.plans[n] = { face: p.yaw, stay: sadNext && Math.hypot(p.holder.position.x - p.pos.x, p.holder.position.z - p.pos.z) < 12 ? p.holder.position.clone() : null }; p.lastReal = real; return true; }
  }

  // V21: he jogs back from where a move left him (he slid there in a standing pose)
  if (s.glide?.walk != null && real < 1.2) {
    const n = A.Jog_Forward ? 'Jog_Forward' : 'Walk2';
    turnStep(p, s.glide.walk, 8, dt, TURN); p.holder.rotation.y = p.yaw;
    C.play(p, n, 0.25); A[n].timeScale = C.clamp(BACK * gameRate() / C.strideOf(p, n), 0.3, 8); C.trotBlend(p, 0, dt);
    holdBall(p, s, null);
    p.lastReal = real;
    return true;
  }

  // ---- goal kick / free kick: backs off the ball and runs up to it
  if (s.runup && runupAnim(p, s, m)) { p.lastReal = real; return true; }

  // ---- ball in his hands: no dribble; walks or jogs with it, bounces it when he stands
  if (p.owner && handsAt(p, head)) {
    let name = real < 0.3 ? (A.GK_Hold ? 'GK_Hold' : idleFor(p)) : real < 1.9 ? 'Walk2' : real < 3.4 ? 'Jog_Forward' : 'Run';
    if (!A[name]) name = 'Jog_Forward';
    const want = real > 0.25 ? Math.atan2(p.vel.x, p.vel.z) : yawTo(p.pos, { x: 0, z: p.pos.z * 0.5 });   // where he goes / up the pitch
    turnStep(p, want, real > 0.25 ? 8 : 3, dt, TURN); p.holder.rotation.y = p.yaw;
    C.play(p, name, 0.25);
    if (STRIDE[name]) { const w = name === 'Walk2' ? C.clamp(real / 1.2, 0.55, 1) : 1; A[name].timeScale = C.clamp(m.speed / (C.strideOf(p, name) * w), 0.3, 8); C.trotBlend(p, (1 - w) / w, dt); }
    else C.trotBlend(p, 0, dt);
    holdBall(p, s, null);
    p.lastReal = real;
    return true;
  }
  if (p.cur === 'GK_Hold') C.play(p, idleFor(p), 0.3);
  if (p.owner || !faceTo) return undefined;                   // ball at his feet: the shared dribble and kicks

  // ---- set position: faces the ball, shuffles sideways, backpedals; ready stance or relaxed
  const yawBall = yawTo(p.pos, faceTo);
  if (real < 0.3) {
    const d = wrap(yawBall - p.yaw);
    if (Math.abs(d) > 1.2) return undefined;                  // a real 90° turn on the spot (shared)
    turnStep(p, yawBall, 4, dt, TURN); p.holder.rotation.y = p.yaw;
    C.play(p, idleFor(p), 0.4); C.trotBlend(p, 0, dt);
    maybeOrganise(p, s, head);
    p.lastReal = real; s.mode = null;
    return true;
  }
  if (real > 4.2) { s.mode = null; return undefined; }        // sweeping / racing out: the shared run and sprint
  const [rx, rz] = rightOf(yawBall), fx = Math.sin(yawBall), fz = Math.cos(yawBall);
  const lat = (p.vel.x * rx + p.vel.z * rz) / m.speed, fwd = (p.vel.x * fx + p.vel.z * fz) / m.speed;
  const prev = s.mode;
  let want = null;
  // (V21: side-steps are for shuffles: above ~3 m/s (10 ft/s) he turns and runs, e.g. to fetch a dead ball)
  if (Math.abs(lat) > (prev === 'side' ? 0.55 : 0.7) && real < (prev === 'side' ? 3.2 : 2.8)) want = 'side';
  else if (fwd < (prev === 'back' ? -0.55 : -0.7)) want = 'back';
  else if (fwd < -0.25) want = 'diag';
  // V21: a change of gait has to last 0.2 s before it is taken (on his way to a dead ball the choice flipped between
  // side-step, backpedal and jog several times a second)
  if (want !== prev) { s.modeT = (s.modeT || 0) + dt; if (s.modeT < 0.2) want = prev; else s.modeT = 0; } else s.modeT = 0;
  if (!want) { s.mode = null; return undefined; }             // forwards: the shared gaits (he faces where he goes = the ball)
  s.mode = want;
  const heading = Math.atan2(p.vel.x, p.vel.z);
  let name, faceYaw;
  if (want === 'side') {
    const right = Math.abs(lat) < 0.3 && s.right != null ? s.right : lat > 0; s.right = right;
    let tier = real < (s.tier >= 1 ? 1.45 : 1.65) ? 0 : real < (s.tier === 2 ? 2.9 : 3.1) ? 1 : 2;
    if (prev === 'side' && s.tier != null && tier !== s.tier) { s.tierT = (s.tierT || 0) + dt; if (s.tierT < 0.25) tier = s.tier; else s.tierT = 0; } else s.tierT = 0;
    s.tier = tier;
    name = tier === 0 ? (right ? 'GK_Side_B' : 'GK_Side_A') : tier === 1 ? (right ? 'GK_Step_Right' : 'GK_Step_Left') : (right ? 'Strafe_Right' : 'Strafe_Left');
    if (!A[name]) name = right ? 'Strafe_Right' : 'Strafe_Left';
    faceYaw = heading + (right ? Math.PI / 2 : -Math.PI / 2);   // the clip moves exactly sideways: sideways is where he goes
  } else if (want === 'back') { name = 'Jog_Backward'; faceYaw = heading + Math.PI; }
  else { const l = lat < 0; name = l ? 'Jog_Diag_BL' : 'Jog_Diag_BR'; faceYaw = heading + (l ? -2.356 : 2.356); }
  if (!A[name]) { name = 'Jog_Backward'; faceYaw = heading + Math.PI; }
  turnStep(p, faceYaw, 7, dt, TURN); p.holder.rotation.y = p.yaw;
  C.play(p, name, 0.2);
  // short strides below the clip's own pace (blended with the still stance), never slow-motion legs
  const base = C.strideOf(p, name), w = C.clamp(real / (STRIDE[name] * 0.9), 0.55, 1);
  A[name].timeScale = C.clamp(m.speed / (base * w), 0.3, 8); C.trotBlend(p, (1 - w) / w, dt);
  p.lastReal = real;
  return true;
}

function idleFor(p) {
  // ready stance when the ball is within 50 m (164 ft) of his goal, relaxed when it is far away
  const goalX = Math.sign(p.pos.x || 1) * 52.5;
  return Math.abs(C.ballPos().x - goalX) < 50 || !p.A.Breathing_Idle ? 'Goalkeeper_Idle' : 'Breathing_Idle';
}

const BACK = 2.4;        // m/s: the jog back from where a move left him to where the engine has him
// holder position: glides to the save point during the take-off (dive) or the run (claim); after the move, the frames
function applyGlide(p, s, t) {
  const g = s.glide; if (!g) return;
  const at = p.pos;
  if (g.hold && t != null && p.cur === g.name) {
    // V21: staying put for a reaction; off again if the engine takes him far away (a reset)
    if (Math.hypot(g.endFrom.x - at.x, g.endFrom.z - at.z) > 12) { s.glide = null; return; }
    p.holder.position.copy(g.endFrom); return;
  }
  if (t == null || p.cur !== g.name) {
    // the move is over: back onto the frames' position, no faster than a jog
    if (g.endFrom == null) { g.endFrom = (g.last || p.holder.position).clone(); g.k = 1; if (window.__rfGkDbg) window.__rfGkDbg.push(['glideEnd', g.name, +Math.hypot(g.endFrom.x - at.x, g.endFrom.z - at.z).toFixed(2)]); }
    const d = Math.hypot(g.endFrom.x - at.x, g.endFrom.z - at.z);
    g.k -= d > 0.05 ? Math.max(0.02, BACK * gameRate() * (s.dt || 1 / 60) / d) : 1; if (g.k <= 0) { s.glide = null; return; }
    p.holder.position.set(at.x + (g.endFrom.x - at.x) * g.k, 0, at.z + (g.endFrom.z - at.z) * g.k);
    g.walk = d * g.k > 0.25 ? Math.atan2(at.x - g.endFrom.x, at.z - g.endFrom.z) : null; return;
  } else {
    const t0 = Math.min(g.start ?? 0, g.contact - 0.05);
    if (g.kind === 'dive') g.k = smooth((t - Math.max(t0, g.contact - 0.4)) / Math.max(0.15, g.contact + 0.25 - Math.max(t0, g.contact - 0.4)));
    else if (g.kind === 'run') g.k = smooth((t - t0) / Math.max(0.2, g.contact - t0));
    else g.k = smooth((t - Math.max(t0, g.contact - 0.3)) / Math.max(0.1, g.contact - Math.max(t0, g.contact - 0.3)));
  }
  if (g.off) {
    // V21: a beaten dive: once he is on the grass he stays where he landed (the frames already walk him back for the
    // kick-off: he slid along the ground lying down); he walks from there when he is up
    const gr = GROUND[g.name];
    if (gr && t > gr[0]) g.fix ||= (g.last || p.holder.position).clone();
    if (g.fix) p.holder.position.copy(g.fix); else p.holder.position.set(at.x + g.off.x * g.k, 0, at.z + g.off.z * g.k);
    (g.last ||= p.holder.position.clone()).copy(p.holder.position);
    return;
  }
  if (Math.hypot(g.to.x - at.x, g.to.z - at.z) > 9) { s.glide = null; return; }   // a reset, not a save
  p.holder.position.set(at.x + (g.to.x - at.x) * g.k, 0, at.z + (g.to.z - at.z) * g.k);
  (g.last ||= p.holder.position.clone()).copy(p.holder.position);
}

// planted feet for a throw: the holder stays put, then blends back onto the frames' position
function applyPlant(p, s, hold) {
  const pl = s.plant; if (!pl) return;
  if (!hold) { pl.k -= 0.06; if (pl.k <= 0) { s.plant = null; return; } }
  const k = smooth(pl.k);
  p.holder.position.set(p.pos.x + (pl.pos.x - p.pos.x) * k, 0, p.pos.z + (pl.pos.z - p.pos.z) * k);
}

// the ball in the gloves while he holds it, following the hands in a throw until it leaves them
function holdBall(p, s, t) {
  if (!p.owner || !handsAt(p, C.st.playhead ?? 0)) return;
  const name = p.cur, rel = RELEASE[name];
  if (t != null && SAVES.has(name) && t < (s.move?.plan?.contact ?? 0)) return;   // before the gloves meet it
  if (t != null && rel != null && t > rel + 0.4) return;
  const B = handBones(p); if (!B) return;
  p.holder.updateMatrixWorld(true);
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), V = C.THREE.Vector3;
  const L = B[0].getWorldPosition(new V()), R = B[1].getWorldPosition(new V());
  const pos = L.clone().add(R).multiplyScalar(0.5); pos.x += fx * 0.1; pos.z += fz * 0.1;
  // V21: one hand takes the ball for the wind-up of a throw (it floated between the hands as the arm went back)
  const th = THROW_HAND[name];
  if (t != null && th) {
    const k = smooth((t - th[1]) / 0.25);
    if (k > 0) { const H = th[0] ? R : L, F = B[th[0] ? 3 : 2]; if (F) H.add(F.getWorldPosition(new V()).sub(H).setLength(0.13)); pos.lerp(H, k); }
  }
  if ((name === 'GK_DropKick2' || name === 'GK_Drop_Kick') && t != null && t > rel) {
    // dropped from the hand onto the foot that kicks it
    const ct = contactFor(name, 0), k = C.clamp((t - rel) / Math.max(0.1, ct - rel), 0, 1), from = s.dropFrom ||= pos.clone();
    // where the right foot meets it (measured on the bones): 0.28 m to his right, 0.74 m in front, 0.33 m up
    const [rx, rz] = rightOf(p.yaw), hp = p.holder.position, tx = hp.x + rx * 0.28 + fx * 0.74, tz = hp.z + rz * 0.28 + fz * 0.74;
    pos.set(from.x + (tx - from.x) * k, from.y + (0.33 - from.y) * k * k, from.z + (tz - from.z) * k);
  } else s.dropFrom = null;
  pos.y = Math.max(0.11, pos.y);
  C.ballPos().copy(pos);
  (s.heldAt ||= new V()).copy(pos); s.heldNow = true;
}
function handBones(p) {
  const g = n => p.model.getObjectByName('mixamorig5' + n);
  const H = p.gkHands ||= [g('LeftHand'), g('RightHand'), g('LeftHandMiddle1'), g('RightHandMiddle1')];
  return H[0] && H[1] ? H : null;
}
// V21: when the ball leaves his hands the engine's flight starts at his feet: it joins that flight on a short arc
// (0.3 s) instead of jumping from the hand to the grass
function releaseArc(p, s, dt) {
  if (s.heldAt && !s.heldNow) {
    const ball = C.ballPos(), off = s.heldAt.clone().sub(ball);
    s.rel = off.length() < 3 && p.holder.visible ? { off, k: 1 } : null; s.heldAt = null;
  }
  s.heldNow = false;
  if (!s.rel) return;
  s.rel.k -= dt / 0.3; if (s.rel.k <= 0) { s.rel = null; return; }
  C.ballPos().addScaledVector(s.rel.off, s.rel.k * s.rel.k);
}

// ---- beaten by a shot: dive / jump / stay rooted, timed on the ball crossing his line
function planBeaten(p, s, head) {
  if (s.move) return;
  const rate = rateTicks(), ts = tsNow();
  for (const a of C.actsBetween(head - rate * 2.5, head + rate * 2.2)) {   // the shot may be struck well before it crosses
    if (!SHOT_KINDS.has(a[2]) || a[12] !== 'goal' || a[4] === p.side) continue;
    const key = 'b' + a[0] + ':' + a[2] + ':' + a[3]; if (s.done.has(key)) continue;
    // where and when the ball crosses the line (the frames are ~2 s ahead of the picture)
    const fs = C.st.frames; let cross = null, before = null;
    for (let i = fs.length - 1; i > 0 && fs[i][0] >= a[0]; i--) { const f = fs[i]; if (f[2] <= 0 || f[2] >= 1050) { cross = f; before = fs[i - 1]; } }
    if (!cross) continue;
    // (the frame on the line is already the goal's reset: the height and the side come from the frame before)
    let ballAt = world(before[2], before[3]), z = before[4] / 10, at = cross[0] - 1;
    if (Math.abs(ballAt.x - p.pos.x) > 25) { s.done.add(key); continue; }            // not his goal
    // V21: he stands a few metres off his line: the dive is timed on the ball going past him, not on it crossing the
    // line behind him (he dived when the ball was already in the net, most of all in the slow motion of a goal)
    for (let i = fs.length - 1; i > 0 && fs[i][0] > a[0]; i--) {
      if (fs[i][0] > cross[0]) continue;
      const b0 = world(fs[i - 1][2], fs[i - 1][3]), b1 = world(fs[i][2], fs[i][3]), g = Math.sign(p.pos.x) || 1;
      if ((b0.x - p.pos.x) * g < 0 && (b1.x - p.pos.x) * g >= 0) {
        const u = (p.pos.x - b0.x) / ((b1.x - b0.x) || 1e-6);
        ballAt = b0.lerp(b1, u); z = (fs[i - 1][4] + (fs[i][4] - fs[i - 1][4]) * u) / 10; at = fs[i - 1][0] - 1 + u * (fs[i][0] - fs[i - 1][0]);
      }
    }
    const from = world(a[5], a[6]), yaw = yawTo(p.pos, from), [rx, rz] = rightOf(yaw);
    let lat = (ballAt.x - p.pos.x) * rx + (ballAt.z - p.pos.z) * rz;
    if (a[2] === 'pen' && a[0] % 3 === 0) lat = -Math.sign(lat || 1) * 2.4;           // sent the wrong way
    const L = Math.abs(lat);
    if (window.__rfGkDbg && !s.done.has('d' + key)) { s.done.add('d' + key); window.__rfGkDbg.push(['beaten?', a[2], +lat.toFixed(2), +z.toFixed(2), cross[0], head.toFixed(1), !!s.move]); }
    let name;
    if (L <= 0.9) name = z > 1.6 ? 'GK_Miss' : z < 0.5 ? 'GK_Scoop' : 'GK_Block';
    else if (L <= 1.7 && z < 0.5) name = lat > 0 ? 'GK_BodyBlock2' : 'GK_BodyBlock';
    else if (L <= 7.5 && !(z > 1.9 && L > 4)) name = lat > 0 ? 'GK_Dive_Right' : 'GK_Dive_Left';   // full stretch, even when it falls short
    else { s.done.add(key); continue; }                                                  // into the far top corner: rooted
    if (!p.A[name]) name = 'Goalkeeper_Diving_Save';
    const contact = contactFor(name, Math.min(z, 1.2)) ?? 0.9;
    const until = (at - head) / rate;
    if (until * ts > contact || head < actTime(a)) continue;                             // not yet (he reacts to the strike)
    s.done.add(key);
    if (until < -0.2 || !C.oneShot(p, name, END[name] - contact)) continue;
    p.A[name].time = Math.max(0, contact - Math.max(0, until) * ts);
    p.busy += Math.max(0, until);
    const reach = Math.min(Math.max(0, L - 0.8), 1.7) * Math.sign(lat);
    s.plans[name] = { face: yaw, contact, at, beaten: GROUND[name] ? new C.THREE.Vector3(rx * reach, 0, rz * reach) : null };
    s.cur = null;                                                                        // taken as a new move next frame
    if (window.__rfAnim_gk) bump('beaten>' + name);
    return;
  }
}

// ---- goal kicks and free kicks: steps back from the ball and runs up to it
function planRunup(p, s, head) {
  if (s.runup || s.move) return;
  const rate = rateTicks();
  for (const a of C.actsBetween(head, head + rate * 2.3)) {
    if (a[3] !== p.i || !KICK_KINDS.has(a[2])) continue;
    const rs = a[13] || ''; if (rs !== 'gk' && rs !== 'fk') return;
    const key = 'ru' + a[0]; if (s.done.has(key)) return;
    const ball = world(a[5], a[6]), until = (actTime(a) - head) / rate;
    // V21: not by the ball yet: tried again until there is no time left for a run-up (it was given up at once)
    if (Math.hypot(ball.x - p.pos.x, ball.z - p.pos.z) > 2.2 || p.vel.length() / gameRate() > 1) { if (until < 0.7) s.done.add(key); return; }
    s.done.add(key);
    const to = world(a[7], a[8]), dir = Math.atan2(to.x - ball.x, to.z - ball.z);
    const long = Math.hypot(a[7] - a[5], a[8] - a[6]) / 10 > 28 || a[2] === 'long' || a[2] === 'clear';
    const R = (long ? 3.0 : 1.5) * C.clamp((until - 0.3) / 1.7, 0.3, 1), ang = dir + Math.PI - 0.45;   // from behind, slightly from the left
    // a planted pass: the run-in ends when the kick starts; a kick in stride (Strike_Run) carries on to the contact
    const u0 = long ? 0 : (C.CONTACT.Soccer_Pass ?? 0.43) / tsNow();
    s.runup = { at: actTime(a), off: new C.THREE.Vector3(Math.sin(ang) * R, 0, Math.cos(ang) * R), face: dir, k: 0, sp: 0, dir: 0, t0: until, u0 };
    if (window.__rfAnim_gk) bump('runup');
    return;
  }
}
function runupOffset(p, s) {
  const r = s.runup, until = (r.at - (C.st.playhead ?? 0)) / rateTicks();
  if (until < -0.3) { s.runup = null; return; }
  // 0 → 1 while backing off (the first 45% of the time there is, 1.0 s at most before the kick), then 1 → 0 running in
  const u0 = Math.min(r.u0 || 0, r.t0 * 0.3), tb = Math.min(1.0, Math.max(u0 + 0.15, r.t0 * 0.55));
  const k = until > tb ? smooth((r.t0 - until) / Math.max(0.15, r.t0 - tb)) : smooth((until - u0) / (tb - u0));
  const dk = k - r.k; r.k = k;
  r.sp = Math.abs(dk) * r.off.length() / Math.max(1 / 240, (r.lastNow ? (now() - r.lastNow) / 1000 : 1 / 60)); r.lastNow = now(); r.dir = Math.sign(dk);
  p.holder.position.set(p.pos.x + r.off.x * k, 0, p.pos.z + r.off.z * k);
}
function runupAnim(p, s, m) {
  const r = s.runup;
  turnStep(p, r.face, 8, m.dt, TURN); p.holder.rotation.y = p.yaw;
  let name;
  if (r.sp < 0.25) name = idleFor(p);
  else if (r.dir < 0) name = r.sp > 3.2 ? 'Run' : 'Jog_Forward';                    // running in
  else name = 'Jog_Backward';                                                        // backing off, eyes on the ball
  C.play(p, name, 0.2);
  if (STRIDE[name]) { const w = C.clamp(r.sp / STRIDE[name], 0.55, 1); p.A[name].timeScale = C.clamp(r.sp / (C.strideOf(p, name) * w), 0.3, 8); C.trotBlend(p, (1 - w) / w, m.dt); }
  else C.trotBlend(p, 0, m.dt);
  return true;
}

// ---- reactions
function scoreWatch(p, s, head) {
  const sm = C.sample(head); if (!sm) return;
  const sc = [sm.a[6], sm.a[7]];
  if (s.score && s.head != null && Math.abs(head - s.head) < 30 && !C.st.rp && (sc[0] > s.score[0] || sc[1] > s.score[1])) {
    const scorer = sc[0] > s.score[0] ? 0 : 1, at = now() + 450;
    s.react = scorer !== p.side ? { name: p.A.Disappointed ? 'Disappointed' : 'Angry', at } : { name: (sc[0] + sc[1]) % 2 ? 'FistPump' : 'Clapping', at: at + 600 };
    if (window.__rfAnim_gk) bump('react>' + s.react.name);
  }
  s.score = sc;
}
function maybeOrganise(p, s, head) {
  if (s.react || !p.A.Arguing) return;
  const rate = rateTicks();
  // a corner against: he organises his defence (points, shouts) while it is set up
  for (const a of C.actsBetween(head + rate * 1.6, head + rate * 2.4)) {
    if (a[13] !== 'corner' || a[4] === p.side) continue;
    const key = 'org' + a[0]; if (s.done.has(key)) return; s.done.add(key);
    if (Math.abs(C.ballPos().x - p.pos.x) > 30) return;
    s.react = { name: 'Arguing', at: 0 }; if (window.__rfAnim_gk) bump('react>Arguing');
    return;
  }
}

// ------------------------------------------------------------------------------------------------- counters
function bump(k, n = 1) { const M = window.__rfAnim_gk; M[k] = (M[k] || 0) + n; }
const STILL = new Set(['Goalkeeper_Idle', 'Breathing_Idle', 'GK_Catch4', 'GK_Catch_Stand', 'GK_Catch1', 'GK_Scoop2', 'GK_Scoop', 'GK_Block', 'Goalkeeper_Catch', 'GK_Miss', ...DIST, ...REACT, 'Strike', 'Soccer_Pass', 'Kick_Soccerball']);
function measure(p, m, s, head) {
  const M = typeof window !== 'undefined' && window.__rfAnim_gk; if (!M || !C.st.frames.length) return;
  window.__rfGkCtx = C;
  M.frames = (M.frames || 0) + 1;
  const A = p.A, act = A[p.cur];
  // body speed (the holder, with this module's glides) against the legs
  // (the frames' smoothed velocity, like __rfSlide; the holder's own movement while this module moves it off the frames)
  const hp = p.holder.position, offX = hp.x - p.pos.x, offZ = hp.z - p.pos.z, lo = s.mOff || [offX, offZ];
  const moved = Math.hypot(offX - lo[0], offZ - lo[1]) > 1e-3; s.mOff = [offX, offZ];
  const last = s.mHold || hp.clone();
  const sp = moved ? Math.hypot(hp.x - last.x, hp.z - last.z) / Math.max(m.dt, 1e-3) : p.vel.length(); s.mHold = hp.clone();
  if (sp < 25 && m.dt > 0) {
    if (STRIDE[p.cur] && act && act.getEffectiveWeight() > 0.5) {
      const tb = A.Trot_Base ? A.Trot_Base.getEffectiveWeight() : 0, legs = C.strideOf(p, p.cur) / (1 + tb) * act.timeScale;
      if (sp > 0.3 && Math.abs(legs - sp) / Math.max(sp, legs) > 0.35) { bump('slide'); bump('slide:' + p.cur); if ((M.ex ||= []).length < 25) M.ex.push([p.cur, +sp.toFixed(2), +legs.toFixed(2), +m.real.toFixed(2), +act.timeScale.toFixed(2), +tb.toFixed(2), +act.getEffectiveWeight().toFixed(2)]); }
    } else if (STILL.has(p.cur) && sp > 0.6 * gameRate()) { bump('slideStill'); bump('slide:' + p.cur); if ((M.exS ||= []).length < 25) M.exS.push([p.cur, +sp.toFixed(2), +m.real.toFixed(2), p.busy > 0, !!s.move, moved]); if (SAVES.has(p.cur)) bump('slideSave:' + (s.move?.plan?.contact != null && act.time < s.move.plan.contact ? 'pre' : 'post') + (moved ? 'Glide' : '')); }
  }
  if (p.owner && handsAt(p, head)) { bump('holdFrames'); if (p.cur === 'Dribble') bump('dribbleWithHands'); }
  // a clip of the ground left while he was still lying (pop)
  if (s.mPrev && s.mPrev !== p.cur && GROUND[s.mPrev] && (s.mPrevT ?? 9) < END[s.mPrev] - 0.2 && p.cur !== 'Stand_Up' && !GROUND[p.cur]) { bump('popFromGround'); if (window.__rfGkDbg) window.__rfGkDbg.push(['pop', s.mPrev, s.mPrevT, p.cur, head]); }
  // two save clips within a second (double trigger)
  if (s.mPrev !== p.cur && SAVES.has(p.cur)) {
    const t = now(); if (s.mSaveAt && t - s.mSaveAt < 1000) bump('doubleSave');
    s.mSaveAt = t; s.mStart = p.pos.clone();
  }
  s.mPrev = p.cur; s.mPrevT = act?.time;
  // actions crossing their moment now
  const from = s.mHead ?? head; s.mHead = head;
  if (head <= from || head - from > 5) return;
  for (const a of C.actsBetween(from + 1e-6, head)) {
    if (a[3] !== p.i) continue;
    const kind = a[2], rs = a[13] || '';
    const isSave = kind === 'save', restart = rs === 'gk' || rs === 'fk', hands = !isSave && !restart && KICK_KINDS.has(kind) && C.inHands(a);
    const gather = kind === 'int' && a[12] === 'gk';
    if (!isSave && !hands && !restart && !gather) continue;
    const tag = isSave ? 'save' : hands ? 'hands' : restart ? 'restart' : 'gather';
    bump('act:' + tag);
    const cur = p.cur, z = isSave || gather ? (a[9] || 0) / 10 : 0;
    const ok = isSave ? SAVES.has(cur) : hands ? DIST.has(cur) : restart ? KICKS.has(cur) || cur === 'Kick_Soccerball' : SAVES.has(cur);
    bump(ok ? 'clip:' + tag : 'noclip:' + tag); if (!ok && tag === 'hands' && window.__rfGkDbg) window.__rfGkDbg.push(['MISS', cur, head.toFixed(1), actTime(a), a[2]]); bump('use:' + tag + '>' + cur);
    if (!ok || !act) continue;
    const contact = contactFor(cur, z) ?? C.CONTACT[cur]; if (contact == null) continue;
    const err = Math.abs(act.time - contact) / Math.max(0.01, act.timeScale) * 1000;
    if (window.__rfGkDbg && tag === 'hands') window.__rfGkDbg.push(['hit', cur, +act.time.toFixed(3), contact, +act.timeScale.toFixed(2), head.toFixed(1), actTime(a)]);
    (M.ctErr ||= []).push(Math.round(err)); ((M.ctBy ||= {})[tag + ':' + cur] ||= []).push(Math.round(err));
    // facing at the moment: towards the ball's origin (saves) or the target (distribution)
    const tgt = isSave || gather ? originOf(a) : world(a[7], a[8]);
    if (tgt) { const e = Math.abs(wrap(yawTo(p.holder.position, tgt) - p.holder.rotation.y)) * 180 / Math.PI; (M.faceErr ||= []).push(Math.round(e)); }
    // dive to the side the ball is on, seen from the body
    if (isSave && /Left|Right|BodyBlock|Diving/.test(cur) && s.mStart) {
      const [rx, rz] = rightOf(p.holder.rotation.y), ball = world(a[5], a[6]);
      const lat = (ball.x - s.mStart.x) * rx + (ball.z - s.mStart.z) * rz;
      const goesRight = /Right|BodyBlock2/.test(cur) || cur === 'Goalkeeper_Diving_Save' ? /Right|BodyBlock2/.test(cur) : false;
      bump('sideChecked');
      if (Math.abs(lat) > 0.5 && (lat > 0) !== goesRight) bump('wrongSide');
    }
  }
}

export default { clipForAct, locomotion };
