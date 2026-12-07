'use strict';
/*
 * RetroFoot '98 · Motor de jogo 2D (V13)
 * ---------------------------------------------------------------
 * 22 jogadores e a bola existem num campo de 105 x 68 metros.
 * Cada jogador decide (passar, conduzir, rematar, cruzar, desarmar,
 * marcar, desmarcar-se) com base nos atributos, na posição e nas
 * instruções da equipa. Os golos nascem do que acontece no campo.
 *
 * Tempo: 1 tick = 0,1 s de jogo simulado. O relógio do jogo corre
 * CLOCK vezes mais depressa do que a simulação (um jogo de
 * 90 minutos vê-se em poucos minutos).
 *
 * O estado é 100% serializável (JSON) e usa um gerador aleatório
 * com semente, para que uma partida possa ser retomada após reiniciar
 * o servidor e para que os testes sejam reprodutíveis.
 */

const W = 105, H = 68, CY = H / 2;
const GOAL_HALF = 3.66, GOAL_H = 2.44;
const DT = 0.1;                 // seconds of simulated play per tick
const CLOCK = 12;               // game seconds per simulated second
const TICKS_PER_MIN = 60 / (DT * CLOCK); // 40
const BOX_D = 16.5, BOX_HALF = 20.16;
const GRAV = 9.8;
const ROLL = 1.7; // rolling deceleration m/s²

// ---------------------------------------------------------------- formations
// [x, y] in the team's own frame: x 0 = own goal line, 1 = opponent goal line; y 0..1 across.
// Order inside each line matters only for shirt numbers.
const F = {
  '4-4-2': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.45, .13, 'WM'], [.41, .38, 'CM'], [.41, .62, 'CM'], [.45, .87, 'WM']], A: [[.64, .40, 'ST'], [.64, .60, 'ST']] },
  '4-3-3': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.42, .30, 'CM'], [.36, .50, 'DM'], [.42, .70, 'CM']], A: [[.56, .2, 'W'], [.66, .50, 'ST'], [.56, .8, 'W']] },
  '4-5-1': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.45, .11, 'WM'], [.42, .33, 'CM'], [.36, .50, 'DM'], [.42, .67, 'CM'], [.45, .89, 'WM']], A: [[.66, .50, 'ST']] },
  '3-5-2': { D: [[.20, .27, 'CB'], [.17, .50, 'CB'], [.20, .73, 'CB']], M: [[.44, .08, 'WB'], [.42, .35, 'CM'], [.36, .50, 'DM'], [.42, .65, 'CM'], [.44, .92, 'WB']], A: [[.64, .40, 'ST'], [.64, .60, 'ST']] },
  '5-3-2': { D: [[.27, .08, 'WB'], [.19, .30, 'CB'], [.16, .50, 'CB'], [.19, .70, 'CB'], [.27, .92, 'WB']], M: [[.42, .30, 'CM'], [.39, .50, 'CM'], [.42, .70, 'CM']], A: [[.64, .40, 'ST'], [.64, .60, 'ST']] },
  '4-2-3-1': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.36, .38, 'DM'], [.36, .62, 'DM'], [.53, .14, 'W'], [.54, .50, 'AM'], [.53, .86, 'W']], A: [[.68, .50, 'ST']] },
  '3-4-3': { D: [[.20, .27, 'CB'], [.17, .50, 'CB'], [.20, .73, 'CB']], M: [[.44, .10, 'WM'], [.41, .38, 'CM'], [.41, .62, 'CM'], [.44, .90, 'WM']], A: [[.56, .22, 'W'], [.66, .50, 'ST'], [.56, .78, 'W']] },
  '5-4-1': { D: [[.27, .08, 'WB'], [.19, .30, 'CB'], [.16, .50, 'CB'], [.19, .70, 'CB'], [.27, .92, 'WB']], M: [[.44, .12, 'WM'], [.40, .38, 'CM'], [.40, .62, 'CM'], [.44, .88, 'WM']], A: [[.64, .50, 'ST']] },
  '4-2-4': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.40, .38, 'CM'], [.40, .62, 'CM']], A: [[.60, .12, 'W'], [.65, .38, 'ST'], [.65, .62, 'ST'], [.60, .88, 'W']] }
};

// ---------------------------------------------------------------- helpers
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const hyp = (x, y) => Math.sqrt(x * x + y * y);
const r1 = x => Math.round(x * 10) / 10;

function rnd(e) { // mulberry32, state kept in e.rng
  let a = (e.rng = (e.rng + 0x6D2B79F5) | 0);
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function gauss(e) { return (rnd(e) + rnd(e) + rnd(e) - 1.5) * 1.15; }
const dirOf = (e, s) => (e.half === 1 ? 1 : -1) * (s === 0 ? 1 : -1);
const fx = (e, s, x) => dirOf(e, s) > 0 ? x / W : 1 - x / W;
const fy = (e, s, y) => dirOf(e, s) > 0 ? y / H : 1 - y / H;
const wx = (e, s, f) => dirOf(e, s) > 0 ? f * W : W - f * W;
const wy = (e, s, f) => dirOf(e, s) > 0 ? f * H : H - f * H;
const goalX = (e, s) => dirOf(e, s) > 0 ? W : 0;   // goal that side s attacks
const ownGoalX = (e, s) => dirOf(e, s) > 0 ? 0 : W;
const other = s => 1 - s;
const live = p => p && !p.off;

function shortName(name) { const parts = String(name || '').split(' '); return parts.length > 1 ? parts.slice(-1)[0] : parts[0]; }

function attrsOf(pl) {
  const st = pl.stats || {}, sk = pl.skill || 25;
  const n = v => clamp((v ?? sk) / 50, 0.05, 1);
  return { spd: n(st.speed), pas: n(st.pass), sho: n(st.shot), def: n(st.defense), kee: n(st.keeping), sk: n(sk) };
}

const dbg = (e, k, n = 1) => { if (e.dbg) e.dbg[k] = (e.dbg[k] || 0) + n; };

// ---------------------------------------------------------------- setup
const TAC_DEFAULT = { m: 'Normal', i: 'Normal', line: 'Normal', trap: false, tempo: 'Normal', width: 'Normal', pass: 'Misto', cornerCB: false, setp: {} };
function makeTac(t) {
  const x = t.tactics || {};
  return { ...TAC_DEFAULT, m: t.mentality || 'Normal', i: t.intensity || 'Normal', line: x.line || 'Normal', trap: !!x.trap, tempo: x.tempo || 'Normal', width: x.width || 'Normal', pass: x.pass || 'Misto', cornerCB: !!x.cornerCB, setp: { ...(x.setp || {}) } };
}
// tactic-board position (board %) → engine shape fractions: the board's defence row (72%) is 0.2, attack row (20%) is 0.65
function boardToShape(px, py) { return { x: clamp(0.2 + (72 - py) * 0.00865, 0.08, 0.8), y: clamp((px - 4) / 92, 0.05, 0.95) }; }
// tactic-board arrow (board %) → shape shift when the team has the ball (older saves: steps mx/my)
function arrowShape(ins) {
  let adx = Number(ins?.adx) || 0, ady = Number(ins?.ady) || 0;
  if (!adx && !ady && (ins?.mx || ins?.my)) { adx = clamp(ins.my | 0, -2, 2) * 12; ady = -clamp(ins.mx | 0, -2, 2) * 8; }
  return { ax: clamp(-ady * 0.00865, -0.4, 0.4), ay: clamp(adx / 92, -0.5, 0.5) };
}
function makePlayer(e, side, slot, pl, num, ins) {
  if (slot.pos !== 'G' && Number.isFinite(ins?.px) && Number.isFinite(ins?.py)) { const b = boardToShape(ins.px, ins.py); slot = { ...slot, x: b.x, y: b.y }; }
  return {
    ins: { run: ins?.run | 0, mark: !!ins?.mark, shoot: ins?.shoot | 0, stay: !!ins?.stay, ...arrowShape(ins) },
    id: pl.id, nm: shortName(pl.name), s: side, k: slot.k, pos: slot.pos, role: slot.role, sx: slot.x, sy: slot.y,
    x: 0, y: 0, vx: 0, vy: 0, en: clamp((pl.fitness ?? 100) / 100, 0.5, 1), yc: 0, off: false, inj: false,
    cd: 0, tk: 0, run: 0, rx: 0, ry: 0, num, a: attrsOf(pl)
  };
}

/** Build slot list for a team from formation + lineup (players array resolved). */
function slotsFor(formation, lineupPlayers) {
  const layout = F[formation] || F['4-4-2'];
  const slots = []; let k = 0;
  const gk = lineupPlayers.filter(p => p.pos === 'G');
  for (const p of gk.slice(0, 1)) slots.push({ p, k: k++, pos: 'G', role: 'GK', x: .02, y: .5 });
  for (const pos of ['D', 'M', 'A']) {
    const ps = lineupPlayers.filter(p => p.pos === pos), spots = layout[pos] || [];
    ps.forEach((p, i) => {
      const sp = spots[i] || [pos === 'D' ? .2 : pos === 'M' ? .42 : .65, (i + 1) / (ps.length + 1), pos === 'D' ? 'CB' : pos === 'M' ? 'CM' : 'ST'];
      slots.push({ p, k: k++, pos, role: sp[2], x: sp[0], y: sp[1] });
    });
  }
  return slots;
}

/**
 * Create the engine state for a match.
 * teams: [{formation, mentality, intensity, players:[club player objects in lineup order]}, {...}]
 */
function create(teams, seed) {
  const e = {
    v: 13, tick: 0, clock: 0, half: 1, rng: (seed >>> 0) || 1, kickoffSide: 0,
    players: [], ball: { x: W / 2, y: CY, z: 0, vx: 0, vy: 0, vz: 0, own: -1, last: 0, lastP: -1 },
    restart: null, flight: null, shot: null, poss: 0, lastPass: null, prevPass: null,
    tac: teams.map(makeTac),
    form: teams.map(t => t.formation || '4-4-2'),
    spirit: teams.map(t => clamp(t.spirit || 1, 0.85, 1.15)), derby: !!teams[0]?.derby,
    ticksPoss: [0, 0], acc: 0, celebrate: 0, nextNum: [12, 12],
    // V15: average strength of each eleven (the better side creates and finishes better) and home ground
    str: teams.map(t => { const ps = (t.players || []).filter(Boolean); return ps.length ? ps.reduce((a, p) => a + (p.skill || 20), 0) / ps.length : 20; }),
    neutral: !!teams[0]?.neutral
  };
  teams.forEach((t, s) => {
    for (const slot of slotsFor(t.formation, t.players)) e.players.push(makePlayer(e, s, slot, slot.p, slot.k + 1, t.instructions?.[slot.p.id]));
  });
  pickMarkTargets(e);
  setupKickoff(e, 0);
  return e;
}

/** Man-marking: each side's markers follow the opponent's most dangerous outfield player. */
function pickMarkTargets(e) {
  for (const s of [0, 1]) {
    const opp = e.players.filter(p => p.s !== s && !p.off && p.pos !== 'G').sort((a, b) => (b.pos === 'A') - (a.pos === 'A') || (b.a.sho + b.a.sk) - (a.a.sho + a.a.sk));
    e.players.filter(p => p.s === s && p.ins?.mark).forEach((p, i) => { p.markId = opp[i]?.id || null; });
  }
}
const TEMPO = { Lento: 1.45, Normal: 1, 'Rápido': 0.62 };

// ---------------------------------------------------------------- shape & targets
function teamPlayers(e, s) { return e.players.filter(p => p.s === s && !p.off); }

function offsideLine(e, s) { // frame x of the second-last defender of the opponent (in s's frame)
  const xs = e.players.filter(p => p.s !== s && !p.off).map(p => fx(e, s, p.x)).sort((a, b) => b - a);
  return Math.max(xs[1] ?? 0.5, 0.5);
}

function shapeTarget(e, p, ballF, ballFY, inPoss, offLine) {
  const t = e.tac[p.s];
  const ms = t.m === 'Atacar' ? 0.09 : t.m === 'Defender' ? -0.1 : 0;
  const press = t.i === 'Alta' ? 0.04 : t.i === 'Baixa' ? -0.03 : 0;
  const line = (t.line === 'Subida' ? 0.075 : t.line === 'Recuada' ? -0.065 : 0) + (t.trap ? 0 : 0);
  let tx, ty;
  if (p.pos === 'G') {
    return null;
  } else if (inPoss) {
    tx = p.sx * 0.95 + 0.04 + (ballF - 0.35) * 0.55 + ms;
    if (p.pos === 'A') tx += 0.03;
    if (t.m === 'Atacar' && (p.role === 'FB' || p.role === 'WB')) tx += 0.1;
    if (t.m === 'Atacar' && (p.role === 'CM' || p.role === 'DM')) tx += 0.04;
    if (t.m === 'Defender' && p.pos === 'D') tx -= 0.05;
    if (t.m === 'Defender' && (p.role === 'DM' || p.role === 'CM')) tx -= 0.04;
    if (p.pos === 'D') tx += line * 0.6;
    if (p.ins?.stay) tx = Math.min(tx, p.sx * 0.95 + 0.04 + (ballF - 0.35) * 0.3);
    if (p.ins?.run > 0 && p.pos !== 'D') tx += 0.04;
    const spread = t.width === 'Largo' ? 1.38 : t.width === 'Estreito' ? 0.95 : 1.2;
    ty = 0.5 + (p.sy - 0.5) * spread + (ballFY - 0.5) * 0.18;
    // tactic-board arrows: forward/back and to the sides when the team has the ball
    if (p.ins?.ax) tx += p.ins.ax;
    if (p.ins?.ay) ty += p.ins.ay;
    tx = Math.min(tx, Math.max(offLine - 0.01, ballF - 0.02));
  } else {
    const wing = p.role === 'W';            // wingers track back into midfield
    tx = 0.1 + (wing ? Math.min(p.sx, 0.47) : p.sx) * 0.6 + (ballF - 0.5) * 0.36 + ms * 0.8 + press;
    if (p.pos === 'A' && !wing) tx += t.m === 'Defender' ? 0.01 : 0.07;
    if (p.pos === 'D') { tx += line; tx = Math.min(tx, Math.max(0.07, ballF - 0.04)); }
    else if (p.pos === 'M') tx += line * 0.5;
    // never collapse onto the goal line: hold the edge of the six-yard box / penalty spot area
    tx = Math.max(tx, p.pos === 'D' ? 0.085 + (p.role === 'FB' || p.role === 'WB' ? 0.02 : 0) : p.pos === 'M' ? 0.15 : 0.25);
    const width = t.m === 'Defender' ? 0.6 : t.m === 'Atacar' ? 0.8 : 0.72;
    ty = 0.5 + (p.sy - 0.5) * (wing ? width * 0.92 : width) + (ballFY - 0.5) * 0.38;
  }
  return { x: wx(e, p.s, clamp(tx, 0.03, 0.96)), y: wy(e, p.s, clamp(ty, 0.04, 0.96)) };
}

function keeperTarget(e, p) {
  const gx = ownGoalX(e, p.s), b = e.ball;
  const dx = b.x - gx, dy = b.y - CY, d = hyp(dx, dy) || 1;
  const off = clamp(d * 0.11, 0.8, 5.5);
  let x = gx + dx / d * off, y = CY + dy / d * off;
  y = clamp(y, CY - GOAL_HALF - 1.2, CY + GOAL_HALF + 1.2);
  return { x, y };
}

function lerpN(a, b, t) { return a + (b - a) * t; }
function maxSpeed(p) { return (5.4 + 2.8 * p.a.spd) * (0.55 + 0.45 * p.en) * (p.inj ? 0.45 : 1); }

function moveTo(e, p, tx, ty, urgency) {
  const dx = tx - p.x, dy = ty - p.y, d = hyp(dx, dy);
  const vmax = maxSpeed(p) * urgency;
  const sp = Math.min(vmax, d * 2.2);
  const dvx = (d > 0.01 ? dx / d * sp : 0) - p.vx, dvy = (d > 0.01 ? dy / d * sp : 0) - p.vy;
  const dv = hyp(dvx, dvy), amax = 8 * DT;
  const k = dv > amax ? amax / dv : 1;
  p.vx += dvx * k; p.vy += dvy * k;
}

// ---------------------------------------------------------------- evaluation
/** Threat of having the ball at (x,y) for side s, in "goal probability" units (xT-like). */
function threat(e, s, x, y) {
  const gx = goalX(e, s), d = hyp(gx - x, y - CY);
  const ang = goalAngle(gx, x, y);
  return 0.3 * Math.exp(-d / 15) * (0.45 + 0.55 * clamp(ang / 0.5, 0, 1)) + 0.003;
}
/** V14.4: is a dangerous move under way? The referee does not blow for half-time or full-time during one
 *  (shot in flight, ball still travelling into the goal, celebration, corner or free kick near the box,
 *  or an attack within 30 m of goal). The live layer gives it at most MAX_EXTRA game seconds. */
const MAX_EXTRA = 180;
function dangerous(e) {
  if (e.shot || e.ghost || e.celebrate > 0) return true;
  const b = e.ball, r = e.restart;
  if (r) {
    if (r.type === 'corner' || r.type === 'penalty') return true;
    if (r.type === 'freekick') return hyp(goalX(e, r.side) - r.x, r.y - CY) < 30;
    return false;
  }
  const carrier = b.own >= 0 ? e.players[b.own] : null;
  const side = carrier ? carrier.s : e.flight ? e.flight.side : null;
  if (side === null || side === undefined) return Math.min(hyp(b.x, b.y - CY), hyp(W - b.x, b.y - CY)) < 20;
  return hyp(goalX(e, side) - b.x, b.y - CY) < 30;
}
function goalAngle(gx, x, y) { // angle subtended by the goal mouth
  const a1 = Math.atan2(CY - GOAL_HALF - y, Math.abs(gx - x)), a2 = Math.atan2(CY + GOAL_HALF - y, Math.abs(gx - x));
  return Math.abs(a2 - a1);
}
function baseXG(e, s, x, y) {
  const gx = goalX(e, s), d = hyp(gx - x, y - CY), ang = goalAngle(gx, x, y);
  if (d > 40) return 0.002;
  return clamp(0.97 * Math.exp(-d / 7) * (0.3 + 0.7 * clamp(ang / 0.7, 0, 1)) + 0.003, 0.002, 0.8);
}
function nearestOpp(e, p, x = p.x, y = p.y) {
  let best = null, bd = 1e9;
  for (const o of e.players) { if (o.s === p.s || o.off) continue; const d = hyp(o.x - x, o.y - y); if (d < bd) { bd = d; best = o; } }
  return { o: best, d: bd };
}
/** Opponents standing in the shooting lane (bodies between ball and goal). */
function laneCrowd(e, s, x, y) {
  const gx = goalX(e, s), dx = gx - x, dy = CY - y, L2 = dx * dx + dy * dy;
  let n = 0;
  for (const o of e.players) {
    if (o.s === s || o.off || o.pos === 'G') continue;
    const u = ((o.x - x) * dx + (o.y - y) * dy) / L2;
    if (u < 0.03 || u > 1) continue;
    const dl = hyp(o.x - (x + dx * u), o.y - (y + dy * u));
    if (dl < 1.2 + u * 2.2) n += dl < 1.2 ? 1 : 0.5;
  }
  return n;
}
function pressureOn(e, p) { const n = nearestOpp(e, p); return clamp(1 - (n.d - 0.8) / 4.5, 0, 1); }

/** Probability that a ball sent from (x0,y0) to (x1,y1) at speed v reaches its destination. */
function laneSafety(e, s, x0, y0, x1, y1, v, lofted) {
  const dx = x1 - x0, dy = y1 - y0, L = hyp(dx, dy) || 0.01;
  let safe = 1;
  for (const o of e.players) {
    if (o.s === s || o.off) continue;
    const ux = o.x - x0, uy = o.y - y0;
    const u = clamp((ux * dx + uy * dy) / (L * L), 0, 1);
    if (lofted && u > 0.18 && u < 0.85) continue;
    const px = x0 + dx * u, py = y0 + dy * u, dl = hyp(o.x - px, o.y - py);
    const reach = 0.8 + 0.7 * o.a.def + (o.pos === 'G' ? 1.2 : 0);
    const tb = (u * L) / v + 0.05;
    const to = Math.max(0, dl - reach) / maxSpeed(o) + 0.28;
    let pi = to < tb ? clamp(0.35 + (tb - to) * 1.3, 0, 0.92) : 0.25 * Math.exp(-(to - tb) * 4);
    if (u > 0.85 && !lofted) pi *= 0.8;
    safe *= 1 - pi;
  }
  return safe;
}

// ---------------------------------------------------------------- action stream (V16)
// Every ball action is recorded at the exact moment it happens, so the 3D view does not have to guess a kick from
// the positions. One action is a compact array (positions, heights and speeds in decimetres, like the frames):
//   [tick, f, kind, player, side, x0, y0, x1, y1, apex, speed, curve, outcome, restart]
// tick+f: the moment on the frame timeline = (tick - 1) + f, i.e. f is the fraction of the way from frame tick-1 to
// frame tick (decisions are taken on the state of frame tick-1, so a kick has f = 0; a touch found after the ball
// moved has the fraction of the step at which the ball reached the player). kind: pass long through cross clear
// throw | shot header volley pen | save block int ctrl tackle dribble. x0,y0: ball at the action; x1,y1: target of a
// kick or shot (with the execution error already in), else where the ball is sent / the player who got it. apex:
// highest point of the ball's flight (0 = along the ground); for ctrl, int and save it is the height of the ball at
// the touch. speed: horizontal launch speed. curve: sign of the swerve (the engine has none yet: always 0).
// outcome: shots goal|saved|off|blocked (decided by the engine when the ball is struck); save
// (catch|parry|claim).(left|right|centre).(high|mid|low) from the keeper's point of view; tackle won|won.loose|
// won.out|foul|lost; dribble beat; block corner|loose; header (as a clearance) clear|corner|knock; ctrl/int heavy
// (heavy first touch) or gk (keeper gathers). restart: kickoff corner fk gk throw pen when the action takes (or
// follows straight from) a set piece. Trailing empty fields are left out.
const ACT_FIELDS = ['tick', 'f', 'kind', 'player', 'side', 'x0', 'y0', 'x1', 'y1', 'apex', 'speed', 'curve', 'outcome', 'restart'];
const ACT_MAX = 4000; // safety cap when nobody drains the queue (tools that run the engine on their own)
const dm = v => Math.round(v * 10);
function actQ(e) {
  if (!e.actq) Object.defineProperty(e, 'actq', { value: [], writable: true, enumerable: false, configurable: true });
  return e.actq;
}
function act(e, kind, p, f, x0, y0, x1, y1, apex, speed, outcome, restart) {
  const q = actQ(e);
  let ff = clamp(Number.isFinite(f) ? f : 0, 0, 1);
  if (q.lt === e.tick && ff < q.lf) ff = q.lf; // never earlier than an action already recorded in this tick
  q.lt = e.tick; q.lf = ff;
  const a = [e.tick, Math.round(ff * 100) / 100, kind, p ? e.players.indexOf(p) : -1, p ? p.s : -1, dm(x0), dm(y0), dm(x1), dm(y1), dm(apex || 0), dm(speed || 0), 0, outcome || 0, restart || 0];
  while (a.length > 11 && !a[a.length - 1]) a.pop();
  q.push(a);
  if (q.length > ACT_MAX) q.splice(0, q.length - ACT_MAX);
}
/** Actions recorded since the last call (the live layer stores them next to the frames). */
function drainActions(e) { const q = e.actq; return q && q.length ? q.splice(0) : []; }
// set piece being taken: the taker's next kick or shot carries it (a short goal kick is played a few ticks later)
const RS_KIND = { kickoff: 'kickoff', corner: 'corner', freekick: 'fk', goalkick: 'gk', throw: 'throw', penalty: 'pen' };
function restartOf(e, p) {
  const r = e.rsTaker; e.rsTaker = null;
  return r && r.p === e.players.indexOf(p) && e.tick - r.tick <= 60 ? r.type : 0;
}
// fraction of this tick's step at which the ball (from bx0,by0 to its position now) came within reach of p
function contactFrac(e, p, bx0, by0, reach) {
  const b = e.ball, px0 = p.x - p.vx * DT, py0 = p.y - p.vy * DT;
  const d0x = bx0 - px0, d0y = by0 - py0, ddx = (b.x - p.x) - d0x, ddy = (b.y - p.y) - d0y;
  const c = d0x * d0x + d0y * d0y - reach * reach;
  if (c <= 0) return 0;
  const a = ddx * ddx + ddy * ddy, bq = 2 * (d0x * ddx + d0y * ddy), disc = bq * bq - 4 * a * c;
  if (a < 1e-9 || disc < 0) return 1;
  return clamp((-bq - Math.sqrt(disc)) / (2 * a), 0, 1);
}
// an action that sends the ball out of play (a deflection for a corner): the end point is where the ball is seen going
function actOut(e, kind, p, f, x0, y0, apex, outcome) {
  const g = e.ghost, b = e.ball;
  act(e, kind, p, f, x0, y0, g ? g.x + g.vx * 0.5 : b.x, g ? g.y + g.vy * 0.5 : b.y, g && kind !== 'save' ? apexOf(g.z, g.vz) : apex, g ? hyp(g.vx, g.vy) : 0, outcome);
}
const apexOf = (z0, vz) => z0 + (vz > 0 ? vz * vz / (2 * GRAV) : 0);

// ---------------------------------------------------------------- ball actions
function release(e, p) { e.ball.own = -1; p.cd = 0; }

function kickBall(e, p, tx, ty, kind, receiver) {
  const b = e.ball, d = hyp(tx - b.x, ty - b.y) || 0.1;
  const pres = pressureOn(e, p);
  // execution error grows with distance, pressure and low passing ability
  const err = (0.025 + 0.11 * (1 - p.a.pas)) * (1 + pres * 0.9) * (kind === 'cross' ? 1.35 : 1) * (1.35 - 0.35 * p.en);
  const ang = Math.atan2(ty - b.y, tx - b.x) + gauss(e) * err;
  // V15: now and then a pass is simply overhit (runs past everyone and often out of play)
  const over = kind !== 'clear' && kind !== 'throw' && rnd(e) < err * 1.1 ? 1.5 + rnd(e) * 0.6 : 1;
  const dd = d * (1 + gauss(e) * err * 0.8) * over;
  const ex = b.x + Math.cos(ang) * dd, ey = b.y + Math.sin(ang) * dd;
  const lofted = kind === 'cross' || kind === 'long' || kind === 'clear' || (kind === 'pass' && d > 30) || kind === 'throw-high';
  if (lofted) {
    const T = clamp(dd / (kind === 'clear' ? 22 : 19), 0.7, 2.3);
    b.vx = (ex - b.x) / T; b.vy = (ey - b.y) / T; b.vz = GRAV * T / 2 * (kind === 'cross' ? 0.95 : 1); b.z = 0.2; e._T = Math.round(T / DT);
  } else {
    const arrive = (kind === 'through' ? 6 : 9) + dd * 0.2, a = ROLL;
    const v0 = clamp(Math.sqrt(arrive * arrive + 2 * a * dd), 8, 30);
    b.vx = Math.cos(ang) * v0; b.vy = Math.sin(ang) * v0; b.vz = 0; b.z = 0;
  }
  b.own = -1; b.last = p.s; b.lastP = e.players.indexOf(p); e.touch = 'site1';
  dbg(e, 'kick_' + kind);
  {
    const ak = kind === 'throw-high' ? 'throw' : kind === 'pass' && lofted ? 'long' : kind;
    act(e, ak, p, 0, b.x, b.y, ex, ey, lofted ? apexOf(b.z, b.vz) : 0, hyp(b.vx, b.vy), 0, restartOf(e, p));
  }
  e.flight = { kind, from: e.players.indexOf(p), to: receiver ? e.players.indexOf(receiver) : -1, tx: ex, ty: ey, side: p.s, t: 0, lofted, T: lofted ? e._T : 0 };
  e.prevPass = e.lastPass; e.lastPass = { from: e.players.indexOf(p), side: p.s, tick: e.tick };
  if (['pass', 'through', 'cross', 'long', 'throw', 'throw-high'].includes(kind)) e.m.passes[sideKey(p.s)]++;
  p.cd = 4;
}

function gainControl(e, p, how) {
  const b = e.ball, idx = e.players.indexOf(p), prevSide = b.last;
  const f = e.flight;
  if (f && f.side === p.s && f.kind !== 'clear' && f.kind !== 'shot' && f.from !== idx) { e.m.accuratePasses[sideKey(p.s)]++; dbg(e, 'ok_' + f.kind); }
  if (f && f.side !== p.s) { dbg(e, 'int_' + f.kind); dbg(e, 's' + f.side + '_lost_int'); }
  if (!(f && f.side === p.s) && prevSide !== p.s) { e.lastPass = null; e.prevPass = null; }
  e.lastRecv = f ? (f.side === p.s ? f.kind : 'int') : 'loose';
  e.flight = null;
  if (e.rsTaker && e.rsTaker.p !== idx) e.rsTaker = null;
  b.own = idx; b.last = p.s; b.lastP = idx; e.touch = 'site2'; b.z = 0; b.vz = 0; b.vx = p.vx; b.vy = p.vy;
  e.poss = p.s; p.gotAt = e.tick;
  p.cd = Math.round((2 + Math.floor(rnd(e) * 3) + Math.round((1 - p.a.pas) * 3)) * (TEMPO[e.tac[p.s].tempo] || 1));
  // header from a cross inside the box → immediate attempt
  if (how === 'header') { p.cd = 0; p.headerChance = true; }
}

// ---------------------------------------------------------------- carrier decision
function decide(e, p) {
  const s = p.s, b = e.ball, t = e.tac[s];
  const att = t.m === 'Atacar' ? 1.08 : t.m === 'Defender' ? 0.9 : 1;
  const risk = t.m === 'Atacar' ? 1.0 : t.m === 'Defender' ? 0.85 : 1;
  const shootBias = (t.m === 'Atacar' ? 1.7 : t.m === 'Defender' ? 0.72 : 1) * (p.ins?.shoot > 0 ? 1.3 : p.ins?.shoot < 0 ? 0.65 : 1);
  const direct = t.pass === 'Direto', short = t.pass === 'Curto';
  const ot = e.tac[other(s)];
  // a deep, compact block (Defender) closes shooting lanes; an opponent pushed up (Atacar) leaves space behind
  const block = ot.m === 'Defender' ? 0.74 : ot.m === 'Atacar' ? 1.14 : 1;
  const behind = (ot.m === 'Atacar' ? 1.2 : ot.m === 'Defender' ? 0.8 : 1) * (ot.line === 'Subida' ? 1.12 : ot.line === 'Recuada' ? 0.88 : 1);
  const pres = pressureOn(e, p);
  const pressK = ot.i === 'Alta' ? 1.5 : ot.i === 'Baixa' ? 0.55 : 1;
  const noise = 0.18 + 0.4 * (1 - (p.a.pas + p.a.sk) / 2) + (t.tempo === 'Rápido' ? 0.12 : t.tempo === 'Lento' ? -0.05 : 0) + pres * 0.22 * pressK - (short ? 0.04 : 0) + (direct ? 0.05 : 0);
  const opts = [];
  const lossCost = (x, y) => threat(e, other(s), x, y) * 0.85;
  const curF = fx(e, s, p.x);

  // shoot
  if (p.pos !== 'G') {
    let xg = baseXG(e, s, b.x, b.y);
    if (p.headerChance) xg *= 0.75;
    if (xg > (t.m === 'Atacar' ? 0.008 : t.m === 'Defender' ? 0.02 : 0.012)) {
      const crowd = laneCrowd(e, s, b.x, b.y);
      const adj = xg * (0.8 + 0.6 * p.a.sho) * (1 - pres * 0.3) * Math.max(0.45, 1 - 0.09 * crowd);
      opts.push({ k: 'shoot', ev: adj * block * (1.3 + 0.35 * p.a.sho) * (xg > 0.06 ? shootBias : Math.pow(shootBias, 0.8)) + (p.headerChance ? 0.2 : 0) });
    }
  }
  p.headerChance = false;
  // passes
  for (const q of e.players) {
    if (q.s !== s || q === p || q.off || q.inj) continue;
    const dist = hyp(q.x - b.x, q.y - b.y);
    if (dist < 4 || dist > 55) continue;
    if (q.pos === 'G' && (pres < 0.6 || fx(e, s, q.x) > 0.2)) continue;
    const T = dist / 15;
    let rx = q.x + q.vx * T * 0.6, ry = q.y + q.vy * T * 0.6;
    rx = clamp(rx, 1, W - 1); ry = clamp(ry, 1, H - 1);
    const qF = fx(e, s, rx);
    const offside = qF > offsideLine(e, s) && qF > curF && qF > 0.5;
    if (offside && rnd(e) < 0.35 + 0.6 * p.a.pas) continue; // usually seen
    const lofted = dist > 30;
    const v = lofted ? 19 : clamp(10 + dist * 0.3, 10, 26);
    let safe = laneSafety(e, s, b.x, b.y, rx, ry, v, lofted);
    safe *= clamp(1.05 - dist / (75 + 70 * p.a.pas), 0.25, 1);
    const recvPress = clamp(1 - (nearestOpp(e, q, rx, ry).d - 1) / 6, 0, 1);
    const gain = threat(e, s, rx, ry) * (1 - recvPress * 0.4);
    let style = 1;
    if (direct) style = qF > curF + 0.08 ? 1.3 : qF < curF ? 0.7 : 1;
    if (short) style = dist > 26 ? 0.45 : dist < 16 ? 1.15 : 1;
    const ev0 = safe * gain * (qF > curF ? att : 1) - (1 - safe) * lossCost((b.x + rx) / 2, (b.y + ry) / 2) * (1 / risk);
    const ev = ev0 >= 0 ? ev0 * style : ev0 / style;
    opts.push({ k: 'pass', q, rx, ry, ev, offside, lofted });
    // through ball into space for forward runners
    if ((q.pos === 'A' || q.role === 'W' || q.role === 'AM' || q.run > 0) && qF > curF + 0.05) {
      const lead = 5 + 6 * q.a.spd;
      const d = dirOf(e, s);
      let tx = clamp(q.x + d * lead, 2, W - 2), ty = clamp(q.y + (CY - q.y) * 0.12, 3, H - 3);
      if (Math.abs(tx - goalX(e, s)) < 6) tx = goalX(e, s) - d * 6;
      const tqd = hyp(tx - q.x, ty - q.y) / maxSpeed(q);
      const no = nearestOpp(e, q, tx, ty);
      const tod = no.o ? Math.max(0, no.d - 1) / maxSpeed(no.o) + 0.2 : 9;
      if (tqd < tod + 0.4) {
        const dd = hyp(tx - b.x, ty - b.y);
        let s2 = laneSafety(e, s, b.x, b.y, tx, ty, clamp(8 + dd * 0.3, 9, 24), false) * clamp(1.05 - dd / (70 + 70 * p.a.pas), 0.25, 1) * (0.55 + 0.4 * p.a.pas);
        const g2 = threat(e, s, tx, ty);
        opts.push({ k: 'through', q, rx: tx, ry: ty, ev: (s2 * g2 * att * 1.05 * behind - (1 - s2) * lossCost(tx, ty) * 0.6 / risk) * (direct ? 1.3 : short ? 0.8 : 1), offside });
      }
    }
    // cross from wide areas into the box
    const wide = Math.abs(b.y - CY) > 15 && curF > 0.72;
    const inBox = Math.abs(q.x - goalX(e, s)) < BOX_D && Math.abs(q.y - CY) < 11;
    if (wide && inBox && q.pos !== 'G') {
      let nd = 0; for (const o of e.players) if (o.s !== s && !o.off && hyp(o.x - q.x, o.y - q.y) < 3.2) nd++;
      const win = clamp(0.62 / (1 + nd * 0.7) * (0.7 + 0.5 * q.a.sk), 0.05, 0.8);
      const hx = baseXG(e, s, q.x, q.y) * 0.62;
      opts.push({ k: 'cross', q, rx: q.x + (goalX(e, s) - q.x) * 0.15, ry: q.y, ev: (win * hx * 1.05 * att + 0.004) * (t.width === 'Largo' ? 1.3 : t.width === 'Estreito' ? 0.7 : 1) });
    }
  }
  // dribble / carry
  {
    const d = dirOf(e, s);
    const nx = clamp(b.x + d * 4, 1, W - 1), ny = b.y;
    const near = nearestOpp(e, p);
    const keep = clamp(0.3 + 0.12 * near.d + 0.25 * (p.a.sk + p.a.spd) / 2, 0.08, 0.97);
    const ev = keep * threat(e, s, nx, ny) * 1.02 - (1 - keep) * lossCost(b.x, b.y) / risk;
    opts.push({ k: 'carry', ev });
  }
  // clearance under heavy pressure in own third
  if (curF < 0.3 && pres > 0.55) opts.push({ k: 'clear', ev: 0.0015 });
  // V14.4: the keeper cannot hold the ball for ever (he cannot carry it either): after ~3 s he must play it —
  // the best pass, or a long kick upfield when no pass is safe. This stopped matches with the keeper frozen on the ball.
  if (p.pos === 'G' && e.tick - (p.gotAt ?? e.tick) > 30) {
    for (let i = opts.length - 1; i >= 0; i--) if (opts[i].k === 'carry') opts.splice(i, 1);
    opts.push({ k: 'clear', ev: -0.0001 });
  }
  for (const o of opts) o.score = o.ev * (1 + gauss(e) * noise);
  opts.sort((a, b2) => b2.score - a.score);
  return opts[0];
}

function execute(e, p, o) {
  const s = p.s;
  dbg(e, 'opt_' + (o ? o.k : 'none')); dbg(e, 's' + s + '_opt_' + (o ? o.k : 'none'));
  if (!o || o.k === 'carry') { p.cd = Math.max(1, Math.round((3 + Math.floor(rnd(e) * 3)) * (TEMPO[e.tac[s].tempo] || 1))); return; }
  if (o.k === 'shoot') return shoot(e, p, false);
  if (o.k === 'clear') {
    const d = dirOf(e, s);
    // V15: about a third of clearances are hit for touch (the safe option), the rest up the pitch
    const toTouch = rnd(e) < 0.45, ty = toTouch ? (p.y < CY ? -6 : H + 6) : clamp(p.y + (rnd(e) - 0.5) * 40, 3, H - 3);
    return kickBall(e, p, clamp(p.x + d * (toTouch ? 15 + rnd(e) * 20 : 35 + rnd(e) * 20), 3, W - 3), ty, 'clear', null);
  }
  if (o.offside && rnd(e) < 0.92) { // flag goes up when the ball is played
    return offsideCall(e, p, o.q);
  }
  const kind = o.k === 'pass' ? (o.lofted ? 'long' : 'pass') : o.k;
  // offside trap: defenders step up as the ball is played forward to a runner near the line
  let beat = false;
  if (o.q && e.tac[other(s)].trap && (kind === 'through' || kind === 'pass' || kind === 'long')) {
    const qF = fx(e, s, o.q.x), line = offsideLine(e, s);
    if (qF > fx(e, s, p.x) && qF > 0.5 && line - qF < 0.03) {
      // V15: the trap is a gamble: it catches fewer runners, and a runner who beats it is clean through on goal
      const r = rnd(e), catchP = 0.18 * (line - qF < 0.01 ? 1.3 : 0.8);
      if (r < catchP) { dbg(e, 'trap_caught'); return offsideCall(e, p, o.q); }
      if (r < catchP + 0.3 * (0.6 + 0.6 * p.a.pas) * (0.5 + o.q.a.spd)) { beat = true; o.q.brk = e.tick + 10; dbg(e, 'trap_beaten'); }
    }
  }
  // V15: a high line leaves space behind: a through ball against it can put the runner clean through
  if (!beat && o.q && kind === 'through' && e.tac[other(s)].line === 'Subida' && rnd(e) < 0.5) o.q.brk = e.tick + 10;
  kickBall(e, p, o.rx, o.ry, kind, o.q);
  if (beat && e.flight) e.flight.beat = true;
  if (o.q) { o.q.run = 0; }
}

// ---------------------------------------------------------------- crosses
/** The cross arrives: keeper claim, defensive header or attacking header. */
function aerialDuel(e) {
  const f = e.flight, b = e.ball, s = f.side;
  const gx = goalX(e, s), lx = b.x, ly = b.y;
  const near = (side, r) => e.players.filter(p => p.s === side && !p.off && !p.inj && hyp(p.x - lx, p.y - ly) < r);
  const gk = e.players.find(p => p.s !== s && p.pos === 'G' && !p.off);
  // keeper comes for crosses dropping in the six-yard area
  if (gk && Math.abs(lx - gx) < 6.5 && Math.abs(ly - CY) < 10 && hyp(gk.x - lx, gk.y - ly) < 5 && rnd(e) < 0.4 + 0.4 * gk.a.kee) {
    gk.x = lx; gk.y = ly; dbg(e, 'cross_gk'); act(e, 'save', gk, 1, lx, ly, lx, ly, b.z, 0, 'claim.centre.high'); gainControl(e, gk); gk.cd = 10; return;
  }
  const atk = near(s, 3), def = near(other(s), 3).filter(p => p.pos !== 'G');
  if (!atk.length && !def.length) { f.kind = 'cross-loose'; return; } // nobody there: drops loose
  const A = atk.reduce((m, p) => Math.max(m, 0.5 * p.a.sk + 0.3 * p.a.spd + 0.2 + (p.pos === 'A' ? 0.08 : 0)), 0);
  const D = def.reduce((m, p) => m + 0.6 * p.a.def + 0.25 + (p.pos === 'D' ? 0.08 : 0), 0) * 1.05;
  const pa = atk.length ? A / (A + D) : 0;
  if (rnd(e) < pa) {
    const p = atk.sort((a, c) => hyp(a.x - lx, a.y - ly) - hyp(c.x - lx, c.y - ly))[0];
    dbg(e, 'cross_att');
    p.x = lx - dirOf(e, s) * 0.3; p.y = ly;
    if (rnd(e) < 0.72) { gainControl(e, p, 'header'); p.wasHeader = true; shoot(e, p, false); }
    else { // knock down / nod across
      e.flight = null; b.vz = 0; b.z = 1; const ang = rnd(e) * Math.PI * 2; b.vx = Math.cos(ang) * 4; b.vy = Math.sin(ang) * 4; b.last = s; b.lastP = e.players.indexOf(p); e.touch = 'site3';
      act(e, 'header', p, 1, lx, ly, lx + b.vx * 0.45, ly + b.vy * 0.45, 1, 4, 'knock');
    }
    return;
  }
  const d0 = def.length ? def.sort((a, c) => hyp(a.x - lx, a.y - ly) - hyp(c.x - lx, c.y - ly))[0] : null;
  dbg(e, 'cross_def');
  if (!d0) { f.kind = 'cross-loose'; return; }
  e.flight = null; b.last = d0.s; b.lastP = e.players.indexOf(d0); e.touch = 'site4';
  if (rnd(e) < 0.42) { b.x = d0.x; b.y = d0.y; cornerOff(e, s, gx, d0.y); actOut(e, 'header', d0, 1, lx, ly, 1.9, 'corner'); return; }
  const d = dirOf(e, d0.s); b.vx = d * (9 + rnd(e) * 9); b.vy = (rnd(e) - 0.5) * 16; b.vz = 5; b.z = 1.8;
  act(e, 'header', d0, 1, lx, ly, lx + b.vx * 1.2, ly + b.vy * 1.2, apexOf(1.8, 5), hyp(b.vx, b.vy), 'clear');
}

// ---------------------------------------------------------------- shooting
const GOAL_K = 1.45, HOME_K = [1.12, 0.92], STR_EXP = 0.45;
function homeK(e, s) { return e.neutral ? 1 : HOME_K[s]; }
function strK(e, s) { const a = e.str?.[s] || 20, b = e.str?.[other(s)] || 20; return clamp(Math.pow(a / b, STR_EXP), 0.55, 1.8); }
function shoot(e, p, penalty, freeKick) {
  const s = p.s, b = e.ball, gx = goalX(e, s), side = sideKey(s);
  const keeper = e.players.find(q => q.s !== s && q.pos === 'G' && !q.off);
  const pres = penalty ? 0 : pressureOn(e, p);
  const header = !!p.wasHeader; p.wasHeader = false;
  const volley = !header && !penalty && b.z > 0.5;
  const crowd = penalty || freeKick ? 0 : laneCrowd(e, s, b.x, b.y);
  let xg = penalty ? 0.76 : baseXG(e, s, b.x, b.y) * (header ? 0.62 : 1) * (freeKick ? 0.75 : 1) * (1 - pres * 0.3) * Math.max(0.45, 1 - 0.09 * crowd);
  const raw = xg;
  // mentality: attacking sides commit more bodies forward (better chances, more exposed at the back)
  const MA = { Atacar: 1.2, Normal: 1, Defender: 0.86 }, MD = { Atacar: 1.12, Normal: 1, Defender: 0.74 };
  let adj = xg * (1.1 + 0.65 * p.a.sho) * (0.82 + 0.18 * p.en) * (keeper ? 1.4 - 0.44 * keeper.a.kee : 1.6) * (MA[e.tac[s].m] || 1) * (MD[e.tac[other(s)].m] || 1) * ((e.spirit?.[s] || 1) / (e.spirit?.[other(s)] || 1)) * (e.tac[s].width === 'Estreito' ? 0.93 : 1);
  // V15: finishing tuned to real goal rates, plus home ground and the gap in quality between the two elevens
  adj *= GOAL_K * homeK(e, s) * strK(e, s);
  if ((p.brk || 0) > e.tick) adj *= 1.8; // through on goal after beating an offside trap
  { const dt = e.tac[other(s)]; if (dt.line === 'Subida') adj *= 1.12; if (dt.trap) adj *= 1.12; } // space left behind a high line
  if (penalty) adj = clamp(0.64 + 0.2 * p.a.sho - (keeper ? 0.12 * keeper.a.kee : 0), 0.55, 0.88);
  adj = clamp(adj, 0.003, 0.9);
  // block by defenders in the shooting lane
  let blocked = null;
  if (!penalty && !freeKick) {
    for (const o of e.players) {
      if (o.s === s || o.off || o.pos === 'G') continue;
      const dx = gx - b.x, dy = CY - b.y, L = hyp(dx, dy);
      const u = ((o.x - b.x) * dx + (o.y - b.y) * dy) / (L * L);
      if (u < 0.02 || u > 0.93) continue;
      const dl = hyp(o.x - (b.x + dx * u), o.y - (b.y + dy * u));
      const reach = 1.1 + (u < 0.3 ? 0.5 : 0);
      if (dl < reach && rnd(e) < (0.15 + 0.2 * o.a.def) * (u < 0.5 ? 1.2 : 0.8) + (e.tac[o.s].m === 'Defender' ? 0.08 : 0)) { blocked = o; break; }
    }
  }
  const pOn = clamp(adj + 0.2 + 0.25 * p.a.sho - 0.12 * pres, adj + 0.06, 0.9);
  const r = rnd(e);
  let outcome = blocked ? 'blocked' : r < adj ? 'goal' : r < pOn ? 'saved' : 'off';
  if (outcome === 'saved' && !keeper) outcome = 'goal'; // keeper sent off: nobody in goal
  dbg(e, 'out_' + outcome);
  e.m.shots[side]++;
  { const dd = Math.round(hyp(gx - b.x, CY - b.y) / 5) * 5; dbg(e, 'shotd_' + dd); dbg(e, 's' + s + '_shotd_' + dd); dbg(e, 'shot_' + (penalty ? 'pen' : freeKick ? 'fk' : header ? 'head' : 'open')); }
  e.m.xg[side] = Math.round((e.m.xg[side] + Math.min(0.95, raw * 1.3)) * 100) / 100;
  if (outcome === 'goal' || outcome === 'saved') e.m.shotsOnTarget[side]++;
  // ball trajectory toward a target consistent with the outcome
  const kSide = keeper ? (keeper.y > CY ? -1 : 1) : (rnd(e) < 0.5 ? -1 : 1);
  let ty, tz = 0;
  if (outcome === 'goal') { ty = CY + kSide * (1.2 + rnd(e) * 2.2); tz = rnd(e) < 0.3 ? 1 + rnd(e) * 1.2 : 0; }
  else if (outcome === 'saved') { ty = keeper ? keeper.y + (rnd(e) - 0.5) * 2.2 : CY; tz = rnd(e) < 0.3 ? 1.2 : 0; }
  else if (outcome === 'off') { const over = rnd(e) < 0.45; ty = over ? CY + (rnd(e) - 0.5) * 6 : CY + (rnd(e) < 0.5 ? -1 : 1) * (GOAL_HALF + 0.5 + rnd(e) * 4); tz = over ? 3.4 + rnd(e) * 1.8 : 0.4; e._over = over; }
  else { ty = blocked.y; }
  const tx = outcome === 'blocked' ? blocked.x : gx + (gx > W / 2 ? 1.5 : -1.5);
  const v = penalty ? 24 : 21 + 9 * p.a.sho;
  const d = hyp(tx - b.x, ty - b.y) || 1;
  b.vx = (tx - b.x) / d * v; b.vy = (ty - b.y) / d * v; b.z = 0.15;
  b.vz = tz > 0 ? (tz + GRAV * (d / v) * (d / v) / 2) / (d / v) : 0.6;
  b.own = -1; b.last = s; b.lastP = e.players.indexOf(p); e.touch = 'site5';
  e.flight = null;
  // distance along the path at which the outcome happens (block point, save point or goal line)
  const ux = (tx - b.x) / d, uy = (ty - b.y) / d;
  // never further than the aim point: a shot from on the goal line has ux≈0 and would otherwise wait forever
  let rd = Math.min(d, Math.abs((gx - b.x) / (ux || 1e-6)));
  if (outcome === 'blocked') rd = Math.max(0.5, (blocked.x - b.x) * ux + (blocked.y - b.y) * uy);
  if (outcome === 'saved' && keeper) rd = Math.max(0.5, Math.min(rd - 0.3, (keeper.x - b.x) * ux + (keeper.y - b.y) * uy));
  e.shot = { outcome, shooter: e.players.indexOf(p), side: s, keeper: keeper ? e.players.indexOf(keeper) : -1, blocker: blocked ? e.players.indexOf(blocked) : -1, tx, ty, penalty: !!penalty, header, over: outcome === 'off' && !!e._over, xg: raw, x0: b.x, y0: b.y, ux, uy, rd };
  { const rs = restartOf(e, p); act(e, penalty ? 'pen' : header ? 'header' : volley ? 'volley' : 'shot', p, e._actF ?? (header ? 1 : 0), b.x, b.y, tx, ty, apexOf(b.z, b.vz), v, outcome, freeKick ? 'fk' : penalty ? 'pen' : rs); }
  p.cd = 6;
}

function resolveShot(e) {
  const sh = e.shot, b = e.ball, p = e.players[sh.shooter], s = sh.side, side = sideKey(s), gk = e.players[sh.keeper];
  const gx = goalX(e, s);
  const travelled = (b.x - sh.x0) * sh.ux + (b.y - sh.y0) * sh.uy;
  // the ball can also die before reaching the point (slowed by the ground): resolve it where it is
  if (travelled < sh.rd && hyp(b.vx, b.vy) > 0.6) return false;
  // the moment of the touch inside this tick: the point where the ball crossed sh.rd on this step
  const step = hyp(b.vx, b.vy) * DT, fr = travelled < sh.rd ? 1 : clamp(1 - (travelled - sh.rd) / (step || 1), 0, 1);
  if (travelled < sh.rd) sh.rd = Math.max(0, travelled);
  // put the ball exactly at the resolution point (no tunnelling through players/lines)
  b.x = sh.x0 + sh.ux * sh.rd; b.y = sh.y0 + sh.uy * sh.rd;
  if (sh.outcome === 'blocked') {
    const bl = e.players[sh.blocker];
    event(e, 'shot', `Remate de ${p.nm} bloqueado por ${bl.nm}.`, s, p, false, 'block');
    e.shot = null;
    const bx = b.x, by = b.y, bz = b.z;
    if (rnd(e) < 0.5) { cornerOff(e, s, gx, b.y); actOut(e, 'block', bl, fr, bx, by, bz, 'corner'); return true; }
    const away = gx > W / 2 ? Math.PI : 0, ang = away + (rnd(e) - 0.5) * 2.6;
    b.vx = Math.cos(ang) * 7; b.vy = Math.sin(ang) * 7; b.vz = 2; b.last = bl.s; b.lastP = sh.blocker; e.touch = 'site6';
    act(e, 'block', bl, fr, bx, by, bx + b.vx * 0.6, by + b.vy * 0.6, apexOf(bz, 2), 7, 'loose');
    return true;
  }
  if (sh.outcome === 'saved' && (!gk || gk.off)) sh.outcome = 'goal';
  if (sh.outcome === 'saved') {
    const hold = rnd(e) < 0.4 + 0.42 * gk.a.kee;
    e.shot = null;
    if (sh.penalty) event(e, 'penalty-miss', `Penálti defendido por ${gk.nm}! ${p.nm} não marca.`, s, p, false, 'save');
    else event(e, 'shot', `Defesa de ${gk.nm} a remate de ${p.nm}.`, s, p, false, 'save');
    // how the keeper makes the save, from his own point of view (he faces the pitch): to his left or right, high or low
    const lat = (b.y - gk.y) * dirOf(e, gk.s), bz = b.z, bx = b.x, by = b.y;
    const how = `${Math.abs(lat) < 0.9 ? 'centre' : lat > 0 ? 'right' : 'left'}.${bz > 1.5 ? 'high' : bz < 0.5 ? 'low' : 'mid'}`;
    gk.x = clamp(b.x, 0.3, W - 0.3); gk.y = b.y;
    if (hold) { act(e, 'save', gk, fr, bx, by, gk.x, gk.y, bz, 0, 'catch.' + how); b.last = gk.s; gainControl(e, gk); gk.cd = 12; e.lastPass = null; return true; }
    // parry: corner or loose ball
    b.last = gk.s; b.lastP = sh.keeper; e.touch = 'site7';
    if (rnd(e) < 0.6) { cornerOff(e, s, gx, b.y); actOut(e, 'save', gk, fr, bx, by, bz, 'parry.' + how); }
    else { const d = dirOf(e, s); b.vx = -d * (4 + rnd(e) * 5); b.vy = (rnd(e) - 0.5) * 14; b.vz = 1.5; b.x = gx - d * 1.2; act(e, 'save', gk, fr, bx, by, b.x + b.vx * 0.6, b.y + b.vy * 0.6, bz, hyp(b.vx, b.vy), 'parry.' + how); }
    return true;
  }
  // goal / off target: the ball has reached the goal line
  b.x = gx + (gx > W / 2 ? 0.6 : -0.6);
  e.shot = null;
  if (sh.outcome === 'goal') { e._goalXg = sh.xg; scoreGoal(e, s, p, sh.penalty, sh.header); return true; }
  if (sh.penalty) event(e, 'penalty-miss', `Penálti falhado por ${p.nm}!`, s, p, false, sh.over ? 'over' : 'wide');
  else event(e, 'shot', `${p.nm} remata ${sh.over ? 'por cima da barra' : 'ao lado'}.`, s, p, false, sh.over ? 'over' : 'wide');
  setRestart(e, 'goalkick', other(s));
  return true;
}

function scoreGoal(e, s, scorer, penalty, header, ownGoal) {
  const m = e.m;
  if (s === 0) m.hg++; else m.ag++;
  dbg(e, 's' + s + '_g_' + (penalty ? 'pen' : header ? 'head' : ownGoal ? 'og' : e.lastRecv));
  if (e.dbgGoals) e.dbgGoals.push({ tick: e.tick, kind: penalty ? 'pen' : header ? 'head' : ownGoal ? 'og' : e.lastRecv, side: s });
  let assist = '';
  const lp = e.lastPass;
  if (!penalty && !ownGoal && lp && lp.side === s && lp.from !== e.players.indexOf(scorer) && e.tick - lp.tick < 60) assist = ` Assistência de ${e.players[lp.from].nm}.`;
  const text = ownGoal ? `Autogolo de ${scorer.nm}! ${m.hg}–${m.ag}` : `${penalty ? 'PENÁLTI! ' : ''}GOLO de ${scorer.nm}${header ? ' de cabeça' : ''}! ${m.hg}–${m.ag}.${assist}`;
  event(e, 'goal', text, s, ownGoal ? null : scorer);
  { const ev = e.m.events[e.m.events.length - 1]; ev.xg = penalty ? 0.76 : ownGoal ? null : (e._goalXg ?? null); ev.scorerId = ownGoal ? null : scorer.id; ev.assistId = assist ? e.players[lp.from].id : null; e._goalXg = null; }
  startGhost(e);
  e.ball.vx *= 0.15; e.ball.vy *= 0.15; e.ball.vz = 0; e.ball.z = Math.min(e.ball.z, 1);
  e.celebrate = 25;
  e.restart = { type: 'kickoff', side: other(s), x: W / 2, y: CY, taker: -1, wait: 45 };
  e.lastPass = null;
}

// ---------------------------------------------------------------- restarts
// V14.1: when the ball goes dead (out, goal, save) it keeps travelling on screen for a moment, so the
// viewer sees it cross the line or hit the net. This "ghost" is only drawn: the game logic is unchanged.
function startGhost(e) {
  const b = e.ball;
  if (b.own >= 0) return;
  e.ghost = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, t: 14 };
}
function stepGhost(e) {
  const g = e.ghost; if (!g) return;
  if (!e.restart || --g.t <= 0) { e.ghost = null; return; }
  g.x += g.vx * DT; g.y += g.vy * DT;
  if (g.z > 0 || g.vz > 0) { g.vz -= GRAV * DT; g.z += g.vz * DT; if (g.z <= 0) { g.z = 0; g.vz = Math.abs(g.vz) > 2.5 ? -g.vz * 0.4 : 0; g.vx *= 0.7; g.vy *= 0.7; } }
  else { const v = hyp(g.vx, g.vy); if (v > 0) { const nv = Math.max(0, v - ROLL * 2 * DT); g.vx *= nv / v; g.vy *= nv / v; } }
  // inside the goal: the net stops the ball
  for (const line of [0, W]) {
    const beyond = line === 0 ? -g.x : g.x - W;
    if (beyond > 0 && Math.abs(g.y - CY) < GOAL_HALF && g.z < GOAL_H) {
      if (beyond > 1.8) { g.x = line === 0 ? -1.8 : W + 1.8; g.vx *= -0.15; g.vy *= 0.3; g.vz = Math.min(g.vz, 0); }
    }
  }
  // past the advertising boards the ball stops
  g.x = clamp(g.x, -4, W + 4); g.y = clamp(g.y, -4, H + 4);
}

// A deflection that gives a corner: the ball really goes out over the goal line on the side of that corner flag
// (otherwise the ball seen on screen could leave on one side and the corner be taken on the other).
function cornerOff(e, side, goalLineX, nearY) {
  const b = e.ball, cy = nearY < CY ? 0 : H;
  b.x = clamp(b.x, 0.5, W - 0.5);
  b.vx = (goalLineX > W / 2 ? 1 : -1) * (7 + rnd(e) * 4);
  b.vy = (cy === 0 ? -1 : 1) * (2 + rnd(e) * 4);
  b.vz = 2.5 + rnd(e) * 2;
  setRestart(e, 'corner', side, goalLineX, cy);
}
function setRestart(e, type, side, x, y) {
  const b = e.ball;
  startGhost(e);
  b.own = -1; b.vx = b.vy = b.vz = 0; b.z = 0;
  e.flight = null;
  let rx = x ?? b.x, ry = y ?? b.y;
  if (type === 'throw') { ry = ry < CY ? 0.3 : H - 0.3; rx = clamp(rx, 1, W - 1); }
  if (type === 'goalkick') { rx = ownGoalX(e, side) + dirOf(e, side) * 5.5; ry = CY + (rnd(e) - 0.5) * 8; }
  if (type === 'corner') { rx = goalX(e, side) + (goalX(e, side) > W / 2 ? -0.4 : 0.4); ry = ry < CY ? 0.4 : H - 0.4; }
  if (type === 'penalty') { rx = goalX(e, side) - dirOf(e, side) * 11; ry = CY; }
  if (type === 'kickoff') { rx = W / 2; ry = CY; }
  b.x = rx; b.y = ry;
  const wait = { throw: 9, goalkick: 14, corner: 16, freekick: 12, penalty: 22, kickoff: 18 }[type] || 10;
  e.restart = { type, side, x: rx, y: ry, taker: -1, wait };
  if (type === 'corner') e.m.corners[sideKey(side)]++;
}

function chooseTaker(e) {
  const r = e.restart, ps = teamPlayers(e, r.side).filter(p => !p.inj);
  const chosen = e.tac[r.side]?.setp?.[r.type === 'freekick' ? 'fk' : r.type === 'penalty' ? 'pen' : r.type];
  if (chosen && ['corner', 'freekick', 'penalty'].includes(r.type)) { const c = ps.find(p => p.id === chosen); if (c) return c; }
  if (r.type === 'goalkick') return ps.find(p => p.pos === 'G') || ps[0];
  if (r.type === 'penalty') return ps.filter(p => p.pos !== 'G').sort((a, b) => b.a.sho - a.a.sho)[0];
  if (r.type === 'kickoff') return ps.filter(p => p.pos === 'A' || p.pos === 'M').sort((a, b) => hyp(a.x - r.x, a.y - r.y) - hyp(b.x - r.x, b.y - r.y))[0] || ps[0];
  if (r.type === 'corner') return ps.filter(p => p.pos === 'M' || p.role === 'W' || p.role === 'FB').sort((a, b) => b.a.pas - a.a.pas)[0] || ps[0];
  return ps.filter(p => p.pos !== 'G').sort((a, b) => hyp(a.x - r.x, a.y - r.y) - hyp(b.x - r.x, b.y - r.y))[0] || ps[0];
}

function setupKickoff(e, side) {
  for (const p of e.players) {
    if (p.off) continue;
    let f, g;
    if (p.pos === 'G') { f = 0.02; g = 0.5; } else { f = Math.min(p.sx * 0.8, 0.47); g = p.sy; }
    p.x = wx(e, p.s, f); p.y = wy(e, p.s, g); p.vx = p.vy = 0;
  }
  e.ball.x = W / 2; e.ball.y = CY; e.ball.z = 0; e.ball.vx = e.ball.vy = e.ball.vz = 0; e.ball.own = -1;
  e.restart = { type: 'kickoff', side, x: W / 2, y: CY, taker: -1, wait: 12 };
}

function restartPositions(e, p, r) {
  // where off-ball players stand while the ball is dead
  const ownBox = ownGoalX(e, p.s), oppBox = goalX(e, p.s), d = dirOf(e, p.s);
  if (r.type === 'kickoff') {
    const f = p.pos === 'G' ? 0.02 : Math.min(p.sx * 0.8, 0.47);
    return { x: wx(e, p.s, f), y: wy(e, p.s, p.pos === 'G' ? 0.5 : p.sy) };
  }
  if (r.type === 'corner') {
    if (p.s === r.side) {
      if (p.pos === 'A' || (p.role === 'CB' && (p.k % 2 === 1 || e.tac[p.s].cornerCB)) || p.role === 'AM' || (p.role === 'CM' && p.k % 2 === 0))
        return { x: oppBox - d * (6 + (p.k % 4) * 2.5), y: CY + ((p.k * 37) % 17 - 8) };
      return null;
    }
    if (p.pos === 'D' || p.role === 'DM' || p.role === 'CM') return { x: ownBox + d * (3 + (p.k % 3) * 3), y: CY + ((p.k * 29) % 19 - 9) };
    return null;
  }
  if (r.type === 'penalty') {
    if (p.pos === 'G') return null;
    const bx = goalX(e, r.side) - dirOf(e, r.side) * 19;
    return { x: bx + (p.s === r.side ? -dirOf(e, r.side) * 2 : 0), y: CY + ((p.k * 31) % 30 - 15) };
  }
  if (r.type === 'goalkick' && p.s !== r.side) { // opponents wait outside the box
    const gx = ownGoalX(e, r.side), out = gx > W / 2 ? -1 : 1;
    if (Math.abs(p.x - gx) < BOX_D + 3 && Math.abs(p.y - CY) < BOX_HALF + 2) return { x: gx + out * (BOX_D + 4), y: p.y };
    return null;
  }
  if (r.type === 'freekick' && p.s !== r.side) {
    const dd = hyp(p.x - r.x, p.y - r.y);
    if (dd < 9.15) { const k = 9.2 / (dd || 1); return { x: r.x + (p.x - r.x) * k, y: r.y + (p.y - r.y) * k }; }
  }
  return null;
}

function takeRestart(e, p) {
  const r = e.restart, b = e.ball;
  e.restart = null; e.ghost = null;
  b.x = r.x; b.y = r.y; b.own = -1;
  p.x = r.x - dirOf(e, p.s) * 0.6; p.y = r.y;
  gainControl(e, p);
  e.flight = null;
  e.rsTaker = { p: e.players.indexOf(p), type: RS_KIND[r.type] || r.type, tick: e.tick };
  if (r.type === 'penalty') return shoot(e, p, true);
  if (r.type === 'freekick') {
    const xg = baseXG(e, p.s, r.x, r.y);
    if (xg > 0.03 && hyp(goalX(e, p.s) - r.x, CY - r.y) < 30 && rnd(e) < 0.6 + p.a.sho * 0.3) return shoot(e, p, false, true);
  }
  if (r.type === 'corner') {
    const tgt = teamPlayers(e, p.s).filter(q => q !== p && Math.abs(q.x - goalX(e, p.s)) < 15 && Math.abs(q.y - CY) < 12);
    const q = tgt.length ? tgt[Math.floor(rnd(e) * tgt.length)] : null;
    if (q) return kickBall(e, p, q.x, q.y, 'cross', q);
  }
  if (r.type === 'kickoff') {
    const mates = teamPlayers(e, p.s).filter(q => q !== p && q.pos !== 'G').sort((a, b2) => hyp(a.x - p.x, a.y - p.y) - hyp(b2.x - p.x, b2.y - p.y));
    if (mates[0]) return kickBall(e, p, mates[0].x, mates[0].y, 'pass', mates[0]);
  }
  if (r.type === 'throw') {
    const o = decide(e, p);
    if (o && o.q && hyp(o.rx - p.x, o.ry - p.y) < 25) return kickBall(e, p, o.rx, o.ry, 'throw', o.q);
    const mates = teamPlayers(e, p.s).filter(q => q !== p && q.pos !== 'G').sort((a, b2) => hyp(a.x - p.x, a.y - p.y) - hyp(b2.x - p.x, b2.y - p.y));
    return kickBall(e, p, mates[0].x, mates[0].y, 'throw', mates[0]);
  }
  if (r.type === 'goalkick') {
    const t = e.tac[p.s];
    const longProb = t.m === 'Defender' ? 0.75 : t.m === 'Atacar' ? 0.35 : 0.5;
    if (rnd(e) < longProb) {
      const fw = teamPlayers(e, p.s).filter(q => q.pos === 'A' || q.pos === 'M');
      const q = fw[Math.floor(rnd(e) * fw.length)];
      if (q) return kickBall(e, p, q.x, q.y, 'long', q);
    }
  }
  p.cd = 3; // short option chosen by the normal decision on the next ticks
}

function offsideCall(e, passer, receiver) {
  e.m.offsides[sideKey(passer.s)]++;
  event(e, 'offside', `Fora de jogo de ${receiver.nm}.`, passer.s, receiver, true, 'offside');
  setRestart(e, 'freekick', other(passer.s), receiver.x, receiver.y);
}

// ---------------------------------------------------------------- fouls & tackles
function tackle(e, d, c) {
  dbg(e, 'tackle');
  d.tk = 8 + Math.floor(rnd(e) * 4);
  const t = e.tac[d.s];
  const foulBase = (t.i === 'Alta' ? 0.46 : t.i === 'Baixa' ? 0.26 : 0.36) * (1.25 - 0.45 * d.a.def) * (d.manMark ? 1.45 : 1) * (e.derby ? 1.25 : 1);
  const drib = (c.a.sk + c.a.spd + c.a.pas) / 3;
  const strGap = ((e.str?.[d.s] || 20) - (e.str?.[c.s] || 20)) * 0.004 + (e.neutral ? 0 : d.s === 0 ? 0.02 : -0.02);
  const pSucc = clamp(0.31 + ((e.spirit?.[d.s] || 1) - (e.spirit?.[c.s] || 1)) * 0.8 + 0.5 * (d.a.def - drib) + 0.3 * (d.en - c.en) + (t.i === 'Alta' ? 0.06 : t.i === 'Baixa' ? -0.03 : 0) + strGap, 0.1, 0.8);
  const r = rnd(e);
  if (r < pSucc) {
    dbg(e, 'tackle_won'); dbg(e, 's' + c.s + '_lost_tackle');
    const nearLine = c.y < 10 || c.y > H - 10, b = e.ball, bx = b.x, by = b.y;
    e.rsTaker = null;
    if (rnd(e) < (nearLine ? 0.3 : 0.5)) { gainControl(e, d); d.cd = 3; act(e, 'tackle', d, 0, bx, by, bx, by, 0, 0, 'won'); }
    else if (nearLine && rnd(e) < 0.75) { b.own = -1; b.vx = (rnd(e) - 0.5) * 3; b.vy = (c.y < CY ? -1 : 1) * (6 + rnd(e) * 3); b.last = d.s; b.lastP = e.players.indexOf(d); e.touch = 'site8b'; e.flight = null; act(e, 'tackle', d, 0, bx, by, bx + b.vx * 0.6, by + b.vy * 0.6, 0, hyp(b.vx, b.vy), 'won.out'); }
    else { b.own = -1; const ang = rnd(e) * Math.PI * 2; b.vx = Math.cos(ang) * 4 + d.vx; b.vy = Math.sin(ang) * 4 + d.vy; b.last = d.s; b.lastP = e.players.indexOf(d); e.touch = 'site8'; e.flight = null; act(e, 'tackle', d, 0, bx, by, bx + b.vx * 0.6, by + b.vy * 0.6, 0, hyp(b.vx, b.vy), 'won.loose'); }
    return;
  }
  if (r < pSucc + (foulBase + 0.05) * (inOwnBox(e, d) ? 0.55 : 1)) { const b = e.ball; act(e, 'tackle', d, 0, b.x, b.y, c.x, c.y, 0, 0, 'foul'); foul(e, d, c); }
  else { c.tk = 3; const b = e.ball; act(e, 'tackle', d, 0, b.x, b.y, b.x, b.y, 0, 0, 'lost'); act(e, 'dribble', c, 0, b.x, b.y, b.x + c.vx * 0.6, b.y + c.vy * 0.6, 0, hyp(c.vx, c.vy), 'beat'); } // carrier beats the tackle; small immunity
}

function foul(e, d, c) {
  const m = e.m, side = sideKey(d.s);
  m.fouls[side]++;
  event(e, 'foul', `Falta de ${d.nm} sobre ${c.nm}.`, c.s, c, true, 'foul'); // quiet: used by the 3D view (the player falls)
  const t = e.tac[d.s];
  const inBox = Math.abs(c.x - ownGoalX(e, d.s)) < BOX_D && Math.abs(c.y - CY) < BOX_HALF;
  const card = rnd(e) < (t.i === 'Alta' ? 0.2 : 0.155) + (inBox ? 0.08 : 0);
  if (rnd(e) < 0.005) sendOff(e, d, `Cartão vermelho direto para ${d.nm}! Falta grave sobre ${c.nm}.`);
  else if (card) {
    d.yc++;
    if (d.yc >= 2) sendOff(e, d, `Segundo amarelo para ${d.nm} — expulso!`);
    else event(e, 'card', `Cartão amarelo para ${d.nm} (falta sobre ${c.nm}).`, d.s, d, false, 'card');
  }
  if (rnd(e) < 0.035 && !c.inj) e.pendingInjury = e.players.indexOf(c);
  setRestart(e, inBox ? 'penalty' : 'freekick', c.s, c.x, c.y);
  if (inBox) event(e, 'penalty-award', `Penálti para o ${e.teamNames[c.s]}! Falta de ${d.nm} sobre ${c.nm}.`, c.s, c, true);
}

function sendOff(e, p, text) {
  p.off = true; p.vx = p.vy = 0;
  event(e, 'red', text, p.s, p, false, 'red');
  if (e.ball.own === e.players.indexOf(p)) e.ball.own = -1;
}

// ---------------------------------------------------------------- events
function sideKey(s) { return s === 0 ? 'home' : 'away'; }
function minuteLabel(e) { const base = e.half === 1 ? 0 : 45; return Math.min(base + 45, Math.floor((e.clock - (e.half === 1 ? 0 : 2700)) / 60) + base + 1); }
function event(e, type, text, s, p, quiet, res) {
  const m = e.m;
  // tick = exact engine moment, so the browser shows commentary when the pitch reaches that moment
  m.events.push({ minute: minuteLabel(e), tick: e.tick, type, text, side: s === undefined ? undefined : sideKey(s), playerId: p?.id || null, quiet: !!quiet, res: res || (type === 'goal' ? 'goal' : undefined) });
  if (m.events.length > 80) m.events.shift();
}

// ---------------------------------------------------------------- main tick
function tick(e, m) {
  if (e.m !== m) Object.defineProperty(e, 'm', { value: m, writable: true, enumerable: false, configurable: true });
  e.tick++;
  const b = e.ball;
  // ---------- clock
  e.clock += DT * CLOCK;
  if (e.celebrate > 0) e.celebrate--;

  // ---------- dead ball handling
  stepGhost(e);
  if (e.restart) {
    const r = e.restart;
    if (r.taker < 0 || !live(e.players[r.taker])) { const tk = chooseTaker(e); r.taker = tk ? e.players.indexOf(tk) : -1; }
    const taker = e.players[r.taker];
    r.wait--;
    if (taker) {
      const sx = r.x - (r.type === 'corner' ? 0 : dirOf(e, taker.s) * 0.6);
      moveTo(e, taker, sx, r.y, 1);
      if (r.wait <= 0 && e.celebrate <= 0 && hyp(taker.x - sx, taker.y - r.y) < 1.2) takeRestart(e, taker);
      else if (r.wait < -25) takeRestart(e, taker);
    }
  }

  // ---------- possession bookkeeping
  const carrier = b.own >= 0 ? e.players[b.own] : null;
  if (carrier && carrier.off) b.own = -1;
  const possSide = carrier ? carrier.s : e.flight ? e.flight.side : b.last;
  // V16: when the ball changes hands everybody reacts for a few seconds (transition); otherwise players far from it save their legs
  if (possSide !== e.possPrev) { e.possPrev = possSide; e.possAt = e.tick; }
  const transition = e.tick - (e.possAt || 0) < 30;
  e.poss = possSide;
  if (!e.restart) e.ticksPoss[possSide]++;

  // ---------- targets for everyone
  const ballF = [fx(e, 0, b.x), fx(e, 1, b.x)], ballFY = [fy(e, 0, b.y), fy(e, 1, b.y)];
  const offL = [offsideLine(e, 0), offsideLine(e, 1)];
  // chasers for loose balls (one per team; keeper if the ball is in his area)
  const chaser = [-1, -1];
  if (!carrier && !e.restart && !e.shot && (!e.flight || e.flight.kind === 'cross-loose' || e.flight.t > 8)) {
    const px = b.x + b.vx * 0.35, py = b.y + b.vy * 0.35;
    for (const s of [0, 1]) {
      let best = -1, bt = 1e9;
      e.players.forEach((p, i) => {
        if (p.s !== s || p.off) return;
        if (p.pos === 'G' && !(Math.abs(px - ownGoalX(e, s)) < BOX_D && Math.abs(py - CY) < BOX_HALF)) return;
        const tt = hyp(p.x - px, p.y - py) / maxSpeed(p);
        if (tt < bt) { bt = tt; best = i; }
      });
      chaser[s] = best;
    }
  }
  // the defending side attacks the landing point of passes and crosses
  let interceptor = -1;
  if (e.flight && !e.restart && e.flight.kind !== 'clear' && !e.flight.beat) {
    const f = e.flight, ds = other(f.side);
    let bt = 1e9;
    e.players.forEach((p, i) => {
      if (p.s !== ds || p.off) return;
      if (p.pos === 'G' && !(Math.abs(f.tx - ownGoalX(e, ds)) < 7 && Math.abs(f.ty - CY) < 10)) return;
      const tt = hyp(p.x - f.tx, p.y - f.ty) / maxSpeed(p);
      if (tt < bt) { bt = tt; interceptor = i; }
    });
    if (bt > 1.4) interceptor = -1;
  }
  // pressers against the carrier
  const pressers = new Set();
  if (carrier && !e.restart) {
    const ds = other(carrier.s), t = e.tac[ds];
    const cf = fx(e, ds, carrier.x); // carrier position in the defending side's frame (0 = own goal)
    // V15: low intensity still closes the ball down with one player everywhere (two near its own goal)
    let n = t.i === 'Alta' ? (cf > 0.45 ? 3 : 2) : t.i === 'Baixa' ? (cf < 0.4 ? 2 : 1) : (cf < 0.45 ? 2 : 1);
    if (carrier.pos === 'G' && inOwnBox(e, carrier)) n = 0; // a keeper holding the ball is not challenged
    const cand = e.players.map((p, i) => ({ p, i })).filter(o => o.p.s === ds && !o.p.off && o.p.pos !== 'G')
      .sort((a, c) => hyp(a.p.x - carrier.x, a.p.y - carrier.y) - hyp(c.p.x - carrier.x, c.p.y - carrier.y));
    cand.slice(0, n).forEach(o => pressers.add(o.i));
  }
  // marking assignments for the defending team
  const marks = new Map();
  if (carrier && !e.restart) {
    const ds = other(carrier.s);
    const attackers = e.players.filter(p => p.s === carrier.s && !p.off && p !== carrier && p.pos !== 'G');
    const taken = new Set();
    // man-markers first: they follow their target wherever he goes
    e.players.forEach((p, i) => {
      if (p.s !== ds || p.off || !p.markId || pressers.has(i)) return;
      const tgt = attackers.find(a => a.id === p.markId);
      if (tgt) { taken.add(tgt); marks.set(i, tgt); p.manMark = true; } else p.manMark = false;
    });
    const defenders = e.players.map((p, i) => ({ p, i })).filter(o => o.p.s === ds && !o.p.off && o.p.pos !== 'G' && !pressers.has(o.i) && !marks.has(o.i));
    for (const o of defenders) {
      const st = shapeTarget(e, o.p, ballF[ds], ballFY[ds], false, offL[ds]);
      let best = null, bd = 9.5;
      for (const a of attackers) { if (taken.has(a)) continue; const d = hyp(a.x - st.x, a.y - st.y); if (d < bd) { bd = d; best = a; } }
      if (best) { taken.add(best); marks.set(o.i, best); }
    }
  }

  e.players.forEach((p, i) => {
    if (p.off) { p.vx = p.vy = 0; return; }
    if (p.cd > 0) p.cd--; if (p.tk > 0) p.tk--; if (p.run > 0) p.run--;
    if (e.restart && e.restart.taker === i) { /* already moved */ }
    else if (b.own === i) { /* carrier handled below */ }
    else if (e.restart) {
      const rp = restartPositions(e, p, e.restart);
      if (p.pos === 'G' && !rp && e.restart.type !== 'goalkick') { const kt = keeperTarget(e, p); moveTo(e, p, kt.x, kt.y, 0.6); }
      else if (rp) moveTo(e, p, rp.x, rp.y, 0.8);
      else { const st = p.pos === 'G' ? keeperTarget(e, p) : shapeTarget(e, p, ballF[p.s], ballFY[p.s], e.restart.side === p.s, offL[p.s]); moveTo(e, p, st.x, st.y, 0.6); }
    } else if (e.shot && p.pos === 'G' && i === e.shot.keeper) {
      // keeper reacts to the shot: dive toward the line of the ball
      const sh = e.shot, gx = goalX(e, sh.side);
      let ty = sh.outcome === 'goal' ? p.y + (sh.ty > p.y ? 1.4 : -1.4) : sh.ty;
      moveTo(e, p, gx + (gx > W / 2 ? -0.8 : 0.8), clamp(ty, CY - GOAL_HALF - 0.5, CY + GOAL_HALF + 0.5), 1.6);
    } else if (e.flight && e.flight.to === i) {
      moveTo(e, p, e.flight.tx, e.flight.ty, 1);
    } else if (interceptor === i) {
      moveTo(e, p, e.flight.tx, e.flight.ty, 1);
    } else if (chaser[p.s] === i) {
      moveTo(e, p, b.x + b.vx * 0.35, b.y + b.vy * 0.35, 1);
    } else if (p.pos === 'G') {
      const kt = keeperTarget(e, p); moveTo(e, p, kt.x, kt.y, 0.7);
    } else if (pressers.has(i) && carrier) {
      const gx = ownGoalX(e, p.s), dx = gx - carrier.x, dy = CY - carrier.y, d = hyp(dx, dy) || 1;
      moveTo(e, p, carrier.x + dx / d * 0.7, carrier.y + dy / d * 0.7, 1);
      if (!p.tk && !carrier.tk && hyp(p.x - carrier.x, p.y - carrier.y) < 1.9 && rnd(e) < (e.tac[p.s].i === 'Alta' ? 0.56 : e.tac[p.s].i === 'Baixa' ? 0.22 : 0.36) * (inOwnBox(e, p) ? 0.55 : 1)) tackle(e, p, carrier);
    } else {
      const inPoss = possSide === p.s;
      let st = shapeTarget(e, p, ballF[p.s], ballFY[p.s], inPoss, offL[p.s]);
      const tt = e.tac[p.s];
      let urg = 0.62 + (tt.i === 'Alta' ? 0.08 : tt.i === 'Baixa' ? -0.07 : 0);
      // transition: after losing the ball, players caught upfield recover at different speeds
      if (!inPoss && fx(e, p.s, p.x) > ballF[p.s]) urg += tt.m === 'Defender' ? 0.25 : tt.m === 'Atacar' ? -0.08 : 0.1;
      if (!inPoss && marks.has(i)) {
        const a = marks.get(i), gx = ownGoalX(e, p.s), dx = gx - a.x, dy = CY - a.y, d = hyp(dx, dy) || 1;
        const mx = a.x + dx / d * 2.1, my = a.y + dy / d * 2.1;
        const tight = p.manMark ? 0.84 : clamp(1 - Math.abs(fx(e, p.s, a.x) - fx(e, p.s, b.x)) * 1.6 + (tt.m === 'Defender' ? 0.15 : 0), 0.25, 0.92);
        st = { x: st.x * (1 - tight) + mx * tight, y: st.y * (1 - tight) + my * tight }; urg = Math.max(urg, 0.85);
      }
      if (inPoss && carrier) {
        // forward runs in behind
        const runP = (tt.m === 'Atacar' ? 0.022 : tt.m === 'Defender' ? 0.007 : 0.014) * (p.ins?.run > 0 ? 2.2 : p.ins?.run < 0 ? 0 : 1) * (tt.pass === 'Direto' ? 1.25 : 1);
        const runner = !p.ins?.stay && (p.ins?.run > 0 || p.pos === 'A' || (tt.m !== 'Defender' && (p.role === 'W' || p.role === 'AM')) || (tt.m === 'Atacar' && (p.role === 'WB' || p.role === 'FB' || p.role === 'CM')));
        if (p.run === 0 && runner && ballF[p.s] > 0.4 && rnd(e) < runP) {
          p.run = 14 + Math.floor(rnd(e) * 8);
          p.rx = wx(e, p.s, clamp(offL[p.s] + 0.07, 0, 0.93)); p.ry = clamp(p.y + (CY - p.y) * 0.25 + (rnd(e) - 0.5) * 8, 4, H - 4);
        }
        if (p.run > 0) { st = { x: p.rx, y: p.ry }; urg = 1; }
        // make space: avoid standing on top of the carrier
        const dc = hyp(p.x - carrier.x, p.y - carrier.y);
        if (dc < 7) { st = { x: st.x + (p.x - carrier.x) * 0.8, y: st.y + (p.y - carrier.y) * 0.8 }; }
      }
      if (!inPoss && hyp(p.x - b.x, p.y - b.y) < 12) urg = 0.95;
      // V16: far from the ball (and not on a run, not in a transition) players jog or walk into position instead of running
      if (!transition && p.run === 0 && !(p.manMark && !inPoss)) {
        const db = hyp(p.x - b.x, p.y - b.y);
        if (db > 18) urg = Math.min(urg, lerpN(0.62, 0.4, Math.min(1, (db - 18) / 14)));
      }
      // the opposing keeper has the ball: get out of his box and let him play it
      if (!inPoss && carrier && carrier.pos === 'G' && inOwnBox(e, carrier)) {
        const gx = ownGoalX(e, carrier.s), out = gx > W / 2 ? -1 : 1;
        if (Math.abs(st.x - gx) < BOX_D + 3 && Math.abs(st.y - CY) < BOX_HALF + 2) st = { x: gx + out * (BOX_D + 3), y: st.y };
        urg = Math.max(urg, 0.7);
      }
      moveTo(e, p, st.x, st.y, urg);
    }
  });

  // ---------- carrier: dribble + decision
  if (b.own >= 0 && !e.restart) {
    const p = e.players[b.own];
    const s = p.s, d = dirOf(e, s);
    // dribble direction: forward, away from opponents, back inside the pitch
    let dx = d, dy = (CY - p.y) * 0.006;
    if (fx(e, s, p.x) > 0.8) dy += (CY - p.y) * 0.03;
    for (const o of e.players) {
      if (o.s === s || o.off) continue;
      const ox = p.x - o.x, oy = p.y - o.y, dd = hyp(ox, oy);
      if (dd < 7 && dd > 0.01) { dx += ox / (dd * dd) * 3.2; dy += oy / (dd * dd) * 3.2; }
    }
    if (p.y < 1.5) dy += 0.6; if (p.y > H - 1.5) dy -= 0.6;
    const n = hyp(dx, dy) || 1;
    const sp = p.pos === 'G' ? 0 : 0.9;
    moveTo(e, p, p.x + dx / n * 6, p.y + dy / n * 6, sp);
    if (p.cd <= 0 || (pressureOn(e, p) > 0.8 && p.cd > 1 && rnd(e) < 0.4)) execute(e, p, decide(e, p));
  }

  // ---------- integrate player positions
  for (const p of e.players) {
    if (p.off) continue;
    p.x = clamp(p.x + p.vx * DT, -2, W + 2); p.y = clamp(p.y + p.vy * DT, -2, H + 2);
  }
  // bodies do not go through each other: players closer than ~0.9 m are pushed apart
  for (let i = 0; i < e.players.length; i++) {
    const p = e.players[i]; if (p.off) continue;
    for (let j = i + 1; j < e.players.length; j++) {
      const q = e.players[j]; if (q.off) continue;
      const dx = q.x - p.x, dy = q.y - p.y, d = hyp(dx, dy);
      if (d >= 0.9) continue;
      const nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0, push = (0.9 - d) / 2;
      // the player with the ball holds his line a little better
      const kp = b.own === i ? 0.4 : b.own === j ? 1.6 : 1;
      p.x -= nx * push * kp; p.y -= ny * push * kp; q.x += nx * push * (2 - kp); q.y += ny * push * (2 - kp);
    }
  }
  for (const p of e.players) {
    if (p.off) continue;
    const sp = hyp(p.vx, p.vy);
    const ti = (e.tac[p.s].i === 'Alta' ? 1.8 : e.tac[p.s].i === 'Baixa' ? 0.65 : 1) * (e.tac[p.s].tempo === 'Rápido' ? 1.12 : e.tac[p.s].tempo === 'Lento' ? 0.92 : 1);
    p.en = clamp(p.en - DT * (0.00022 + 0.00112 * (sp / 8) * (sp / 8)) * ti * (1.25 - 0.45 * p.a.sk), 0.25, 1);
  }

  // ---------- ball physics
  if (b.own >= 0) {
    const p = e.players[b.own], sp = hyp(p.vx, p.vy) || 1;
    b.x = p.x + p.vx / sp * 0.55; b.y = p.y + p.vy / sp * 0.55; b.z = 0; b.vx = p.vx; b.vy = p.vy;
  } else if (!e.restart) {
    const bx0 = b.x, by0 = b.y;
    b.x += b.vx * DT; b.y += b.vy * DT;
    if (b.z > 0 || b.vz > 0) {
      b.vz -= GRAV * DT; b.z += b.vz * DT;
      if (b.z <= 0) { b.z = 0; b.vz = Math.abs(b.vz) > 2.5 ? -b.vz * 0.4 : 0; b.vx *= 0.75; b.vy *= 0.75; }
    } else {
      const v = hyp(b.vx, b.vy);
      if (v > 0) { const nv = Math.max(0, v - ROLL * DT); b.vx *= nv / v; b.vy *= nv / v; }
    }
    if (e.flight) e.flight.t++;
    if (e.flight && e.flight.kind === 'cross' && e.flight.t >= e.flight.T - 2) aerialDuel(e);
    if (e.shot) resolveShot(e);
    else {
      // control / interception
      let best = -1, bd = 1e9;
      e.players.forEach((p, i) => {
        if (p.off || (e.flight && e.flight.from === i && e.flight.t < 4)) return;
        const d = hyp(p.x - b.x, p.y - b.y), reach = p.pos === 'G' && inOwnBox(e, p) ? 1.6 : 1.05;
        const headH = b.z > 1.0 && b.z < 2.6;
        if (d > reach || b.z > (p.pos === 'G' && inOwnBox(e, p) ? 2.7 : 2.6)) return;
        let pr = 1;
        const v = hyp(b.vx, b.vy);
        if (e.flight && e.flight.side !== p.s) pr = (0.2 + 0.45 * p.a.def) * clamp(1.45 - v / 22, 0.3, 1) * (headH ? 0.75 : 1);
        else if (e.flight && e.flight.to !== i) pr = 0.6;
        if (p.pos === 'G' && inOwnBox(e, p) && e.flight && e.flight.side !== p.s) pr = 0.55 + 0.4 * p.a.kee;
        if (rnd(e) < pr && d < bd) { bd = d; best = i; }
      });
      if (best >= 0) {
        const p = e.players[best];
        const f = e.flight;
        const header = b.z > 1.0 && f && f.kind === 'cross' && f.side === p.s && Math.abs(p.x - goalX(e, p.s)) < BOX_D + 1;
        const defHeader = b.z > 1.0 && f && f.side !== p.s && p.pos !== 'G';
        const fr = contactFrac(e, p, bx0, by0, p.pos === 'G' && inOwnBox(e, p) ? 1.6 : 1.05), cx = b.x, cy = b.y, cz = b.z;
        const opp = !!(f && f.side !== p.s);
        if (defHeader && inOwnBox(e, p) && rnd(e) < 0.3) { b.x = p.x; b.y = p.y; cornerOff(e, other(p.s), ownGoalX(e, p.s), p.y); actOut(e, 'header', p, fr, cx, cy, cz, 'corner'); }
        else if (defHeader) { // defensive header / clearance
          const d = dirOf(e, p.s); b.vx = d * (8 + rnd(e) * 8); b.vy = (rnd(e) - 0.5) * 12; b.vz = 4; b.last = p.s; b.lastP = best; e.touch = 'site9'; e.flight = null;
          act(e, 'header', p, fr, cx, cy, cx + b.vx * 0.9, cy + b.vy * 0.9, apexOf(cz, 4), hyp(b.vx, b.vy), 'clear');
        } else if (header) { gainControl(e, p, 'header'); p.wasHeader = true; e._actF = fr; shoot(e, p, false); e._actF = undefined; }
        else {
          const v = hyp(b.vx, b.vy), pres = pressureOn(e, p);
          const miss = p.pos === 'G' ? 0.02 : clamp((v - 9) / 40 + pres * 0.12, 0, 0.4) * (1.25 - p.a.sk) * (b.z > 0.6 ? 1.4 : 1);
          if (rnd(e) < miss) { // heavy first touch: ball bounces away
            let ang = Math.atan2(b.vy, b.vx) + (rnd(e) - 0.5) * 2.2; const sp = 3 + rnd(e) * 4;
            if (inOwnBox(e, p)) ang = (ownGoalX(e, p.s) > W / 2 ? Math.PI : 0) + (rnd(e) - 0.5) * 2.4; // never back into his own net
            b.vx = Math.cos(ang) * sp; b.vy = Math.sin(ang) * sp; b.vz = 0; b.last = p.s; b.lastP = best; e.touch = 'site10'; e.flight = null; dbg(e, 'miscontrol');
            act(e, opp ? 'int' : 'ctrl', p, fr, cx, cy, cx + b.vx * 0.6, cy + b.vy * 0.6, cz, sp, 'heavy');
          } else { act(e, opp ? 'int' : 'ctrl', p, fr, cx, cy, p.x, p.y, cz, v, p.pos === 'G' && opp ? 'gk' : 0); gainControl(e, p); }
        }
      }
    }
    // out of play
    if (!e.restart && !e.shot && e.ball.own < 0) checkOut(e);
    else if (!e.restart && !e.shot && e.ball.own >= 0) {
      // V15: a player running with the ball over a line has taken it out of play
      const b = e.ball;
      if (b.y < -0.4 || b.y > H + 0.4 || ((b.x < -0.4 || b.x > W + 0.4) && Math.abs(b.y - CY) > GOAL_HALF)) {
        const p = e.players[b.own]; b.last = p.s; b.lastP = b.own; b.own = -1; checkOut(e);
      }
    }
  }

  // ---------- pending injury: reported to the live layer
  if (e.pendingInjury !== undefined && e.pendingInjury !== null) {
    const p = e.players[e.pendingInjury]; e.pendingInjury = null;
    if (p && !p.off) { p.inj = true; e.injuryNow = p.id; }
  }

  if (e.dbg) { if (e.restart) dbg(e, 't_dead'); else { dbg(e, 't_live'); const cf = carrier ? fx(e, carrier.s, b.x) : -1; if (cf > 0.66) { dbg(e, 't_f3'); dbg(e, 's' + carrier.s + '_f3'); } if (cf > 0.84 && Math.abs(b.y - CY) < BOX_HALF) { dbg(e, 't_box'); dbg(e, 's' + carrier.s + '_box'); } if (!carrier && !e.flight) dbg(e, 't_loose'); if (e.flight) dbg(e, 't_flight'); } if (e.restart) dbg(e, 'rs_' + e.restart.type, 1 / 10); }
  // ---------- stats sampled per tick
  const col = clamp(Math.floor((e.half === 1 ? b.x : W - b.x) / W * 12), 0, 11), row = clamp(Math.floor((e.half === 1 ? b.y : H - b.y) / H * 8), 0, 7);
  m.heatmap[row * 12 + col]++;
  const tot = e.ticksPoss[0] + e.ticksPoss[1];
  if (tot) { m.possession.home = Math.round(e.ticksPoss[0] / tot * 100); m.possession.away = 100 - m.possession.home; }
}

function inOwnBox(e, p) { return Math.abs(p.x - ownGoalX(e, p.s)) < BOX_D && Math.abs(p.y - CY) < BOX_HALF; }

function checkOut(e) {
  const b = e.ball;
  if (b.y < 0 || b.y > H) { setRestart(e, 'throw', other(b.last), b.x, b.y); return; }
  if (b.x < 0 || b.x > W) {
    const goalEnd = b.x > W ? W : 0;
    // which team attacks this end?
    const attacker = goalX(e, 0) === goalEnd ? 0 : 1;
    if (Math.abs(b.y - CY) < GOAL_HALF && b.z < GOAL_H) {
      const lp = e.players[b.lastP];
      if (lp && lp.s !== attacker) { dbg(e, 'og_' + e.touch + '_' + (e.flight ? e.flight.kind : 'nf')); scoreGoal(e, attacker, lp, false, false, true); }
      else if (lp) scoreGoal(e, attacker, lp, false, false, false);
      return;
    }
    if (b.last === attacker) setRestart(e, 'goalkick', other(attacker));
    else setRestart(e, 'corner', attacker, goalEnd, b.y);
  }
}

// ---------------------------------------------------------------- live-layer API
function halfTime(e) {
  e.half = 2;
  e.clock = 2700;
  e.flight = null; e.shot = null; e.celebrate = 0;
  setupKickoff(e, other(e.kickoffSide));
}

function substitute(e, side, outId, pl) {
  const p = e.players.find(q => q.s === side && q.id === outId);
  if (!p) return;
  const fresh = makePlayer(e, side, { k: p.k, pos: p.pos, role: p.role, x: p.sx, y: p.sy }, pl, e.nextNum[side]++);
  fresh.x = W / 2 + (side === 0 ? -3 : 3); fresh.y = e.half === 1 ? -1 : -1; fresh.yc = 0;
  const idx = e.players.indexOf(p);
  if (e.ball.own === idx) e.ball.own = -1;
  e.players[idx] = fresh;
}

function setTactics(e, side, a, b) {
  const cur = e.tac[side] || { ...TAC_DEFAULT };
  if (a && typeof a === 'object') e.tac[side] = { ...cur, ...a, setp: { ...cur.setp, ...(a.setp || {}) } };
  else e.tac[side] = { ...cur, m: a, i: b };
}

/** Compact frame for the browser: integers in decimetres. */
function frame(e) {
  const g = e.ghost, b = g || e.ball;
  const out = [e.tick, Math.floor(e.clock), Math.round(b.x * 10), Math.round(b.y * 10), Math.round(b.z * 10), g ? -1 : e.ball.own, e.m?.hg || 0, e.m?.ag || 0];
  for (const p of e.players) { if (p.off) out.push(-99, -99); else out.push(Math.round(p.x * 10), Math.round(p.y * 10)); }
  return out;
}
function roster(e) { return e.players.map(p => ({ id: p.id, s: p.s, n: p.num, pos: p.pos, nm: p.nm, off: p.off, inj: p.inj, yc: p.yc })); }
function energies(e) { return Object.fromEntries(e.players.map(p => [p.id, Math.round(p.en * 100)])); }

module.exports = { ACT_FIELDS, drainActions, dangerous, MAX_EXTRA, minuteLabel, create, tick, halfTime, substitute, setTactics, frame, roster, energies, TICKS_PER_MIN, DT, CLOCK, W, H, F, baseXG };
