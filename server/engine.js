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
const NET_D = 2.0;    // depth of the net behind the goal line (the 2D and 3D goals are 2 m deep at the ground)
const DT = 0.1;                 // seconds of simulated play per tick
const CLOCK = 10;               // game seconds per simulated second
const TICKS_PER_MIN = 60 / (DT * CLOCK); // 60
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
const r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100;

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
    cd: 0, tk: 0, run: 0, rx: 0, ry: 0, num, a: attrsOf(pl),
    // V17 off-ball state: smoothed target (gx, gy) and the tick it was last used (gt), zonal mark id (mk),
    // side a team-mate slid to open a passing lane (ls). Declared here so every player has the same shape.
    gx: 0, gy: 0, gt: -9, mk: null, ls: 0,
    // V25: on the ground after a parry until this tick; a second ball won in front of goal is hit at once until this one
    down: 0, snap: 0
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
    ticksPoss: [0, 0], pressPrev: [[], []], acc: 0, celebrate: 0, nextNum: [12, 12],
    // V15: average strength of each eleven (the better side creates and finishes better) and home ground
    str: teams.map(t => { const ps = (t.players || []).filter(Boolean); return ps.length ? ps.reduce((a, p) => a + (p.skill || 20), 0) / ps.length : 20; }),
    neutral: !!teams[0]?.neutral
  };
  teams.forEach((t, s) => {
    for (const slot of slotsFor(t.formation, t.players)) e.players.push(makePlayer(e, s, slot, slot.p, slot.k + 1, t.instructions?.[slot.p.id]));
  });
  // V22: the referee of the match: how readily he blows for a foul (strict) and reaches for a card (cards), the same
  // man for the whole match; the live layer may appoint one (teams[0].referee). Stoppages (game seconds, per half)
  // feed the added time he gives at the end of each half (addT, whole minutes, set when the 45/90 is reached).
  const rf = teams[0]?.referee;
  e.ref = { strict: r2(clamp(Number(rf?.strict) || 1 + gauss(e) * 0.3, 0.65, 1.4)), cards: r2(clamp(Number(rf?.cards) || 1 + gauss(e) * 0.3, 0.65, 1.4)) };
  e.stop = [0, 0]; e.addT = [null, null]; e.gs = [0, 0]; e.fat = [1, 1];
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
  const ms = (t.m === 'Atacar' ? 0.09 : t.m === 'Defender' ? -0.1 : 0) + (e.gs ? e.gs[p.s] * 0.04 : 0); // V22: + game state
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
    // V17: centre-forwards stretch the play: once the ball is out of the first phase they play on the
    // shoulder of the last defender (a few metres onside) instead of dropping 10+ m short of the line.
    if (p.role === 'ST' && !p.ins?.stay && ballF > 0.3) tx = Math.max(tx, offLine - 0.03); // V22: 3 m onside (was 4)
    // V17: the ball-side full-back / wing-back supports an attack down his flank from ~15-20 m behind the
    // ball (ready to overlap) instead of staying ~30 m back.
    if ((p.role === 'FB' || p.role === 'WB') && !p.ins?.stay && t.m !== 'Defender' && ballF > 0.55 && (p.sy - 0.5) * (ballFY - 0.5) > 0 && Math.abs(ballFY - 0.5) > 0.15)
      tx = Math.max(tx, ballF - (p.role === 'WB' ? 0.14 : 0.18));
    tx = Math.min(tx, Math.max(offLine + (p.pos === 'A' ? 0.008 : -0.01), ballF - 0.02)); // V22: a forward may stray a step offside
  } else {
    const wing = p.role === 'W';            // wingers track back into midfield
    // V17: the defending block is built around ONE common back line. Every defender (full-backs and
    // wing-backs included) takes the same depth instead of his own formation depth, so the line is
    // flat and steps up / drops off together with the ball.
    const DEF_SX = 0.19;
    const lineX = Math.max(Math.min(0.1 + DEF_SX * 0.6 + (ballF - 0.5) * 0.36 + ms * 0.8 + press + line, Math.max(0.07, ballF - 0.04)), 0.095);
    const sx = p.pos === 'D' ? DEF_SX : wing ? Math.min(p.sx, 0.47) : p.sx;
    tx = 0.1 + sx * 0.6 + (ballF - 0.5) * 0.36 + ms * 0.8 + press;
    if (p.pos === 'A' && !wing) tx += t.m === 'Defender' ? 0.01 : 0.07;
    if (p.pos === 'D') tx = lineX;
    else if (p.pos === 'M') tx += line * 0.5;
    // V17: vertical compactness: midfield screens 7-14 m in front of the back line and the forwards
    // stay within ~30 m of it, so the block is ~30-35 m deep instead of ~41 m.
    if (p.pos === 'M') tx = clamp(tx, lineX + 0.065, lineX + 0.135);
    else if (p.pos === 'A') tx = Math.min(tx, lineX + (wing ? 0.2 : 0.29));
    // never collapse onto the goal line: hold the edge of the six-yard box / penalty spot area
    tx = Math.max(tx, p.pos === 'D' ? 0.095 : p.pos === 'M' ? 0.15 : 0.25);
    const width = t.m === 'Defender' ? 0.6 : t.m === 'Atacar' ? 0.8 : 0.72;
    // V17: the whole block slides towards the ball (horizontal shift) and the defender on the far
    // side tucks in to cover the centre-backs (balance) instead of marking empty space on his wing.
    const farSide = (p.sy - 0.5) * (ballFY - 0.5) < 0 && Math.abs(ballFY - 0.5) > 0.12;
    const tuck = farSide && (p.pos === 'D' || p.role === 'WM' || wing) ? 0.72 : 1;
    ty = 0.5 + (p.sy - 0.5) * (wing ? width * 0.92 : width) * tuck + (ballFY - 0.5) * (p.pos === 'A' ? 0.38 : 0.46);
  }
  return { x: wx(e, p.s, clamp(tx, 0.03, 0.96)), y: wy(e, p.s, clamp(ty, 0.04, 0.96)) };
}

function keeperTarget(e, p) {
  const gx = ownGoalX(e, p.s), b = e.ball;
  // V17: the keeper stands on the bisector of the angle between the ball and the two posts (the line
  // that halves the shooting angle), not on the line to the centre of the goal.
  const a1 = Math.atan2(CY - GOAL_HALF - b.y, gx - b.x), a2 = Math.atan2(CY + GOAL_HALF - b.y, gx - b.x);
  let am = (a1 + a2) / 2; if (Math.abs(a1 - a2) > Math.PI) am += Math.PI;
  const ux = Math.cos(am), uy = Math.sin(am);                    // from the ball towards the goal
  const dx = b.x - gx, dy = b.y - CY, d = hyp(dx, dy) || 1;
  let off = clamp(d * 0.11, 0.8, 5.5);
  // V17: sweeper-keeper: with the ball far away (> 35 m) he leaves his line to stay within ~18 m of
  // his last outfield man, up to the edge of the box, so balls played in behind a high line are his.
  if (d > 35) {
    let last = W;
    for (const q of e.players) if (q.s === p.s && !q.off && q.pos !== 'G') last = Math.min(last, Math.abs(q.x - gx));
    off = clamp(Math.max(off, last - 18), off, Math.min(BOX_D - 2, off + (d - 35) * 0.5));
  }
  // the point on the bisector 'off' metres out from the goal line (never beyond the ball)
  const x = gx + Math.sign(dx || 1) * Math.min(off, Math.abs(dx));
  let y = b.y + (x - b.x) * (Math.abs(ux) > 0.05 ? uy / ux : 0);
  y = clamp(y, CY - GOAL_HALF - 1.2, CY + GOAL_HALF + 1.2);
  return { x, y };
}

// V21: a keeper does not shuffle after every metre the ball travels. He holds his spot until his ideal position has
// drifted away by a margin that grows with the distance of the ball (a step when it is near his box, ~2 m (6.5 ft)
// when it is in the other half), then goes there — at a walk when the ball is far — and sets again.
function keeperMove(e, p, urgency) {
  const kt = keeperTarget(e, p), d = hyp(kt.x - p.x, kt.y - p.y);
  const far = hyp(e.ball.x - ownGoalX(e, p.s), e.ball.y - CY);
  const tol = clamp((far - 14) * 0.07, 0.25, 3);
  if (p.kset && d > tol) p.kset = false;
  else if (!p.kset && d < Math.max(0.2, tol * 0.3)) p.kset = true;
  if (p.kset) moveTo(e, p, p.x, p.y, urgency);
  else moveTo(e, p, kt.x, kt.y, urgency * clamp(1.5 - far / 40, 0.4, 1) * (e.poss === p.s ? 0.55 : 1));   // no hurry when his team has it
}

// V17: how open the passing lane from the carrier to (x1, y1) is: distance (m, capped at 9) from the line
// segment to the nearest opponent
function laneClear(e, c, x1, y1) {
  const lx = x1 - c.x, ly = y1 - c.y, L = lx * lx + ly * ly || 1;
  let m = 9;
  for (const o of e.players) {
    if (o.s === c.s || o.off) continue;
    const t = clamp(((o.x - c.x) * lx + (o.y - c.y) * ly) / L, 0, 1), d = hyp(o.x - c.x - t * lx, o.y - c.y - t * ly);
    if (d < m) m = d;
  }
  return m;
}
function lerpN(a, b, t) { return a + (b - a) * t; }
function maxSpeed(p) { return (5.4 + 2.8 * p.a.spd) * (0.55 + 0.45 * p.en) * (p.inj ? 0.45 : 1); }

function moveTo(e, p, tx, ty, urgency, acc = 8) {
  const dx = tx - p.x, dy = ty - p.y, d = hyp(dx, dy);
  const vmax = maxSpeed(p) * urgency;
  const sp = Math.min(vmax, d * 2.2);
  const dvx = (d > 0.01 ? dx / d * sp : 0) - p.vx, dvy = (d > 0.01 ? dy / d * sp : 0) - p.vy;
  const dv = hyp(dvx, dvy), amax = acc * DT;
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
const MAX_EXTRA = 540; // V22: up to 7 minutes of added time, then the move under way
function dangerous(e) {
  // V22: the added time is still being played
  { const h = e.half - 1, add = e.addT ? e.addT[h] : null; if (add && e.clock < (h ? 5400 : 2700) + add * 60) return true; }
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
  // V22: outside the box the chance falls away faster (a shot from 22 m goes in about 1 time in 25, from 28 m 1 in 50)
  return clamp(0.97 * Math.exp(-d / 7 - Math.max(0, d - 16) / 10) * (0.3 + 0.7 * clamp(ang / 0.7, 0, 1)) + 0.003, 0.002, 0.8);
}
/** V24: where a free ball will be over the next 3 seconds (flight, bounce, roll), inside the pitch. */
function ballPath(b) {
  const out = []; let { x, y, z, vx, vy, vz } = b;
  for (let t = 0; t <= 3.01; t += 0.2) {
    out.push({ t, x: clamp(x, 0.5, W - 0.5), y: clamp(y, 0.5, H - 0.5), z });
    x += vx * 0.2; y += vy * 0.2;
    if (z > 0 || vz > 0) { vz -= GRAV * 0.2; z += vz * 0.2; if (z <= 0) { z = 0; vz = Math.abs(vz) > 2.5 ? -vz * 0.4 : 0; vx *= 0.75; vy *= 0.75; } }
    else { const v = hyp(vx, vy), k = v > 0 ? Math.max(0, v - ROLL * 0.2) / v : 0; vx *= k; vy *= k; }
  }
  return out;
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

// V17 (out of play): a kick may only leave the pitch for a reason. `forTouch` marks the one kick that is aimed out
// on purpose (a clearance into touch under pressure); every other target is kept inside the pitch.
function kickBall(e, p, tx, ty, kind, receiver, forTouch) {
  const b = e.ball;
  if (!forTouch) { tx = clamp(tx, 1.5, W - 1.5); ty = clamp(ty, 1.5, H - 1.5); } // nobody aims at the stands
  const d = hyp(tx - b.x, ty - b.y) || 0.1;
  const pres = pressureOn(e, p);
  // execution error grows with distance, pressure and low passing ability
  const err = (0.025 + 0.11 * (1 - p.a.pas)) * (1 + pres * 0.9) * (kind === 'cross' ? 1.35 : 1) * (1.35 - 0.35 * p.en);
  const ang = Math.atan2(ty - b.y, tx - b.x) + gauss(e) * err;
  // V15: now and then a pass is simply overhit (runs past everyone and often out of play).
  // V17: the overrun is a few metres (more under pressure), not a multiple of the distance: a 50 m goal kick
  // hit "1.8x" flew 90 m and out over the far line, and a corner cleared the far touchline.
  const over = kind !== 'clear' && kind !== 'throw' && rnd(e) < err * 1.1 ? Math.min(d * (0.5 + rnd(e) * 0.6), 5 + rnd(e) * 6 + pres * 8) : 0;
  const dd = d * (1 + gauss(e) * err * 0.8) + over;
  let ex = b.x + Math.cos(ang) * dd, ey = b.y + Math.sin(ang) * dd;
  // V17: without pressure a player does not miskick the ball out of play: only a weak or tired passer may still
  // put an unhurried ball out (a realistic bad pass); otherwise the landing point stays a little inside the lines.
  if (!forTouch && pres < 0.25) {
    const outX = ex < 0 || ex > W, outY = ey < 0 || ey > H;
    const sloppy = clamp((1 - p.a.pas) * 0.35 + (1 - p.en) * 0.5, 0, 0.4);
    if ((outX || outY) && rnd(e) >= sloppy) {
      const m = 2 + Math.min(6, dd * 0.06); // keep room for the bounce / roll of the ball
      if (!(outX && Math.abs(ey - CY) < GOAL_HALF + 1)) { ex = clamp(ex, m, W - m); ey = clamp(ey, m, H - m); }
    }
  }
  const lofted = kind === 'cross' || kind === 'long' || kind === 'clear' || (kind === 'pass' && d > 30) || kind === 'throw-high';
  if (lofted) {
    let T = clamp(dd / (kind === 'clear' ? 22 : 19), 0.7, 2.3), vz = GRAV * T / 2;
    // V25: a cross reaches its target at head height (it used to come down there: at head height it was still 4 m short,
    // so half of them went past everybody who had run to the spot)
    if (kind === 'cross') { T = Math.round(T / DT) * DT; vz = (CROSS_Z - 0.2) / T + GRAV * (T + DT) / 2; }
    b.vx = (ex - b.x) / T; b.vy = (ey - b.y) / T; b.vz = vz; b.z = 0.2; e._T = Math.round(T / DT);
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
  if (kind === 'cross') e.flight.gk = keeperComes(e, p.s, ex, ey, e._T * DT);
  e.prevPass = e.lastPass; e.lastPass = { from: e.players.indexOf(p), side: p.s, tick: e.tick };
  if (['pass', 'through', 'cross', 'long', 'throw', 'throw-high'].includes(kind)) e.m.passes[sideKey(p.s)]++;
  p.cd = 4;
}

// V24: for the first 4 s after winning the ball a side plays forward at once, while the other one is out of shape
const BREAK_T = 40, CROSS_BLOCK = 1;
// V25
const CROSS_Z = 2,     // m: height at which a cross reaches its target
      LOCK_T = 6,      // ticks in which the man who headed, punched or blocked the ball away cannot play it again himself
      SNAP_T = 12, SNAP_CD = 2, SNAP_K = 1.5; // second ball in front of goal: for SNAP_T ticks he shoots more readily (SNAP_K), after SNAP_CD ticks at most
function onBreak(e, s) { return e.poss === s && e.tick - (e.brkAt ?? -99) < BREAK_T; }
function gainControl(e, p, how) {
  const b = e.ball, idx = e.players.indexOf(p), prevSide = b.last;
  const f = e.flight;
  if (f && f.side === p.s && f.kind !== 'clear' && f.kind !== 'shot' && f.from !== idx) { e.m.accuratePasses[sideKey(p.s)]++; dbg(e, 'ok_' + f.kind); }
  if (f && f.side !== p.s) { dbg(e, 'int_' + f.kind); dbg(e, 's' + f.side + '_lost_int'); }
  if (!(f && f.side === p.s) && prevSide !== p.s) { e.lastPass = null; e.prevPass = null; }
  if (e.poss !== p.s && p.pos !== 'G') e.brkAt = e.tick;   // V24: the ball has changed hands in play: a break is on
  e.lastRecv = f ? (f.side === p.s ? f.kind : 'int') : 'loose';
  e.flight = null;
  if (e.rsTaker && e.rsTaker.p !== idx) e.rsTaker = null;
  b.own = idx; b.last = p.s; b.lastP = idx; e.touch = 'site2'; b.z = 0; b.vz = 0; b.vx = p.vx; b.vy = p.vy;
  e.poss = p.s; p.gotAt = e.tick;
  // V22: late on, the side chasing the game plays quicker and the side protecting a lead takes its time on the ball
  p.cd = Math.round((1 + Math.floor(rnd(e) * 3) + Math.round((1 - p.a.pas) * 3)) * (onBreak(e, p.s) ? 0.6 : 1) * (TEMPO[e.tac[p.s].tempo] || 1) * (1 - 0.18 * (e.gs ? e.gs[p.s] : 0)));
  // V25: a second ball won in front of goal is hit before the defence is set again
  if (!(f && f.side === p.s) && p.pos !== 'G' && fx(e, p.s, b.x) > 0.75 && Math.abs(b.y - CY) < 16) { p.snap = e.tick + SNAP_T; p.cd = Math.min(p.cd, SNAP_CD); }
  // header from a cross inside the box → immediate attempt
  if (how === 'header') { p.cd = 0; p.headerChance = true; }
}

// V21: a keeper with the ball in his hands keeps it for 3.5-5 s (longer when he went down for it: he has to get up)
// before he plays it, as keepers do; before, it left his hands ~1 s after the catch
// V22: a little longer when his side is protecting a lead late in the game
function keeperHold(e, p, extra) { p.cd = 32 + extra + Math.floor(rnd(e) * 14) + Math.round(Math.max(0, -(e.gs ? e.gs[p.s] : 0)) * 16); p.holdTill = e.tick + p.cd; }

// ---------------------------------------------------------------- carrier decision
function decide(e, p) {
  const s = p.s, b = e.ball, t = e.tac[s];
  const gs = e.gs ? e.gs[s] : 0; // V22 game state: > 0 chasing the game late, < 0 protecting a lead
  const att = (t.m === 'Atacar' ? 1.08 : t.m === 'Defender' ? 0.9 : 1) * (1 + 0.06 * gs);
  const risk = (t.m === 'Atacar' ? 1.0 : t.m === 'Defender' ? 0.85 : 1) * (1 + 0.1 * gs);
  const shootBias = (t.m === 'Atacar' ? 1.7 : t.m === 'Defender' ? 0.72 : 1) * (p.ins?.shoot > 0 ? 1.3 : p.ins?.shoot < 0 ? 0.65 : 1) * (1 + 0.25 * Math.max(0, gs));
  const direct = t.pass === 'Direto', short = t.pass === 'Curto';
  const ot = e.tac[other(s)];
  // a deep, compact block (Defender) closes shooting lanes; an opponent pushed up (Atacar) leaves space behind
  const block = ot.m === 'Defender' ? 0.74 : ot.m === 'Atacar' ? 1.14 : 1;
  const behind = (ot.m === 'Atacar' ? 1.2 : ot.m === 'Defender' ? 0.8 : 1) * (ot.line === 'Subida' ? 1.12 : ot.line === 'Recuada' ? 0.88 : 1);
  const pres = pressureOn(e, p);
  const pressK = ot.i === 'Alta' ? 1.5 : ot.i === 'Baixa' ? 0.55 : 1;
  const noise = 0.18 + 0.4 * (1 - (p.a.pas + p.a.sk) / 2) + (t.tempo === 'Rápido' ? 0.12 : t.tempo === 'Lento' ? -0.05 : 0) + pres * 0.22 * pressK - (short ? 0.04 : 0) + (direct ? 0.05 : 0);
  const opts = [], brk = onBreak(e, s);
  const lossCost = (x, y) => threat(e, other(s), x, y) * 0.85;
  const curF = fx(e, s, p.x);
  // V22: keeping the ball has a value of its own (a safe pass to a free man recycles the attack instead of forcing
  // it): more for a short-passing side, for the better eleven (it can afford patience) and for a side ahead late on
  const patience = KEEP_V * (short ? 1.5 : direct ? 0.55 : 1) * Math.pow(strK(e, s), 4) * (1 - 0.6 * Math.min(0, gs)) * (t.tempo === 'Lento' ? 1.2 : 1) * (curF < 0.6 ? PAT_OWN : 1);

  // shoot
  if (p.pos !== 'G') {
    let xg = baseXG(e, s, b.x, b.y);
    if (p.headerChance) xg *= 0.75;
    if (xg > (t.m === 'Atacar' ? 0.008 : t.m === 'Defender' ? 0.02 : 0.012)) {
      const crowd = laneCrowd(e, s, b.x, b.y);
      const adj = xg * (0.8 + 0.6 * p.a.sho) * (1 - pres * 0.3) * Math.max(0.45, 1 - 0.09 * crowd);
      // V22: from long range a player would rather keep the move going, the more so with bodies in the way: the shot
      // from 25-30 m is the exception (a player told to shoot on sight still takes it on)
      const dG = hyp(goalX(e, s) - b.x, CY - b.y), snap = (p.snap || 0) > e.tick, far = p.headerChance || snap || p.ins?.shoot > 0 ? 1 : clamp(1 - (dG - LONG_D) / 16, 0.3, 1) * (dG > LONG_D ? Math.max(0.5, 1 - 0.2 * crowd) : 1);
      opts.push({ k: 'shoot', ev: adj * far * (snap ? SNAP_K : 1) * (dG > 17 ? SHOOT_K : 1.2) * block * (1.3 + 0.35 * p.a.sho) * (xg > 0.06 ? shootBias : Math.pow(shootBias, 0.8)) + (p.headerChance ? 0.2 : 0) });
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
    // V22: offside is judged where the receiver STANDS when the ball is played (beyond the second-last defender and
    // the ball, in the other half; level is onside), not where he will receive it: a run from an onside position is fair
    const qNow = fx(e, s, q.x);
    const offside = qNow > offsideLine(e, s) + 0.002 && qNow > curF && qNow > 0.5;
    if (offside && rnd(e) < 0.03 + 0.15 * p.a.pas) continue; // sometimes seen (V22: less often, now that only men really offside count)
    const lofted = dist > 30;
    const v = lofted ? 19 : clamp(10 + dist * 0.3, 10, 26);
    let safe = laneSafety(e, s, b.x, b.y, rx, ry, v, lofted);
    safe *= clamp(1.05 - dist / (75 + 70 * p.a.pas), 0.25, 1);
    const recvPress = clamp(1 - (nearestOpp(e, q, rx, ry).d - 1) / 6, 0, 1);
    if (lofted) safe *= 0.9 - 0.3 * recvPress; // V22: a long ball to a marked man is a duel in the air
    const gain = threat(e, s, rx, ry) * (1 - recvPress * 0.4);
    let style = 1;
    if (direct) style = qF > curF + 0.08 ? 1.3 : qF < curF ? 0.7 : 1;
    if (short) style = dist > 26 ? 0.45 : dist < 16 ? 1.15 : 1;
    const ev0 = safe * gain * (qF > curF ? att * (brk ? 1.25 : 1) : 1) - (1 - safe) * lossCost((b.x + rx) / 2, (b.y + ry) / 2) * (1 / risk);
    let ev = ev0 >= 0 ? ev0 * style : ev0 / style;
    if (q.pos !== 'G') ev += patience * safe * safe * (1 - recvPress);
    // V22 cut-back: from the byline inside the box the ball is pulled back to a man arriving around the penalty spot
    if (curF > 0.88 && Math.abs(b.y - CY) > 6 && qF < curF && ev > 0 && Math.abs(ry - CY) < 9 && Math.abs(rx - goalX(e, s)) > 5 && Math.abs(rx - goalX(e, s)) < 17) ev *= 1.6;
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
      opts.push({ k: 'cross', q, rx: q.x + (goalX(e, s) - q.x) * 0.15, ry: q.y, ev: (win * hx * 1.05 * att + 0.004) * CROSS_K * (t.width === 'Largo' ? 1.3 : t.width === 'Estreito' ? 0.7 : 1) });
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
    // V21: from his hands, he would rather throw it to an unmarked team-mate than kick it long (two times in three)
    if (e.tick - p.holdTill < 40 && rnd(e) < 0.66) for (const o of opts) if (o.k === 'pass' && !o.offside && o.ev < 0.0003 && nearestOpp(e, o.q, o.rx, o.ry).d > 8 && laneClear(e, p, o.rx, o.ry) > 5) o.ev = 0.0003;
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
    const d = dirOf(e, s), pres = pressureOn(e, p), wide = Math.abs(p.y - CY) > 14;
    // V15: about a third of clearances are hit for touch (the safe option), the rest up the pitch.
    // V17: only an outfield player who is really hurried puts it into touch: from a wide position under pressure,
    // seldom from the middle (only with an opponent right on top of him, otherwise he hits it upfield). A keeper
    // (who clears after holding the ball too long, nobody near him) never kicks it out: he hits it long, inside
    // the pitch. Upfield clearances aim well inside the lines.
    const toTouch = p.pos !== 'G' && (wide ? pres > 0.55 && rnd(e) < 0.55 : pres > 0.8 && rnd(e) < 0.3);
    const ty = toTouch ? (p.y < CY ? -6 : H + 6) : clamp(p.y + (rnd(e) - 0.5) * 40, 8, H - 8);
    return kickBall(e, p, clamp(p.x + d * (toTouch ? 15 + rnd(e) * 20 : 35 + rnd(e) * 20), 3, W - 3), ty, 'clear', null, toTouch);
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
  if (kind === 'cross' && e.flight) {   // V24: the man in front of him gets a leg to the cross: most corners start like this
    const v = hyp(e.ball.vx, e.ball.vy) || 1; let bk = null, bd = 4.5;
    for (const q of e.players) {
      if (q.s === s || q.off || q.pos === 'G') continue;
      const dx = q.x - p.x, dy = q.y - p.y, al = (dx * e.ball.vx + dy * e.ball.vy) / v, off = Math.abs(dx * e.ball.vy - dy * e.ball.vx) / v;
      if (al > 0.4 && al < bd && off < 1.7) { bd = al; bk = q; }
    }
    if (bk && rnd(e) < CROSS_BLOCK * (0.7 + 0.6 * bk.a.def)) { e.flight.bk = e.players.indexOf(bk); e.flight.bd = bd / v; }
  }
  if (beat && e.flight) e.flight.beat = true;
  if (o.q) { o.q.run = 0; }
}

// ---------------------------------------------------------------- crosses
/** The cross arrives: keeper claim, defensive header or attacking header. */
// V24: a cross stopped on its way out: behind for a corner, into touch, or loose near the corner of the box
function blockCross(e) {
  const f = e.flight, b = e.ball, q = e.players[f.bk], s = f.side, gx = goalX(e, s), x = b.x, y = b.y, z = b.z, u = rnd(e);
  if (q.off || x < 0.5 || x > W - 0.5 || y < 0.5 || y > H - 0.5) { f.bk = null; return; }
  e.flight = null; b.last = q.s; b.lastP = e.players.indexOf(q); e.touch = 'site11'; e.lock = e.tick + LOCK_T;
  dbg(e, 'cross_blocked');
  if (u < 0.55) { cornerOff(e, s, gx, y); actOut(e, 'block', q, 1, x, y, z, 'corner'); return; }
  const d = dirOf(e, s), out = y < CY ? -1 : 1;
  if (u < 0.75) { b.vx = -d * (1 + rnd(e) * 3); b.vy = out * (8 + rnd(e) * 3); } else { b.vx = -d * (2 + rnd(e) * 5); b.vy = -out * rnd(e) * 5; }
  b.vz = 1.5;
  act(e, 'block', q, 1, x, y, x + b.vx * 0.6, y + b.vy * 0.6, z, hyp(b.vx, b.vy), 'loose');
}
// V25
const DUEL_R = 2.2,                      // m: who is near enough to jump for a cross
      HDR_CORNER = 0.56, HDR_V = 10.5,   // defensive headers behind for a corner; speed of the others (m/s, +0-8)
      CLAIM_R = 2.2, CLAIM_P = 0.45, CLAIM_K = 0.4, CLAIM_CROWD = 0.4, // the keeper comes for a cross: reach, chance, his skill, with attackers there
      PUNCH_P = 0.45;                    // ...and punches instead of catching with attackers around him
/** V25: the keeper decides as the cross is struck: he comes for one dropping near his six-yard box that he can reach,
 *  seldom when attackers are waiting there. */
function keeperComes(e, s, tx, ty, T) {
  const gx = goalX(e, s), gk = e.players.find(p => p.s !== s && p.pos === 'G' && !p.off);
  if (!gk || Math.abs(tx - gx) > 8 || Math.abs(ty - CY) > 10 || hyp(gk.x - tx, gk.y - ty) - 1 > maxSpeed(gk) * (T - 0.5)) return -1;
  const crowd = e.players.some(p => p.s === s && !p.off && hyp(p.x - tx, p.y - ty) < 4);
  return rnd(e) < (CLAIM_P + CLAIM_K * gk.a.kee) * (crowd ? CLAIM_CROWD : 1) ? e.players.indexOf(gk) : -1;
}
/** V25: with attackers around him the keeper punches: the ball drops around the edge of the box, away from the middle. */
function punch(e, gk, lx, ly) {
  const b = e.ball, d = dirOf(e, gk.s), bz = b.z, side = ly < CY - 1 ? -1 : ly > CY + 1 ? 1 : rnd(e) < 0.5 ? -1 : 1;
  gk.x = lx - d * 0.3; gk.y = ly; e.flight = null;
  b.vx = d * (7 + rnd(e) * 4); b.vy = side * rnd(e) * 6; b.vz = 4.5; b.z = Math.max(bz, 1.8);
  b.last = gk.s; b.lastP = e.players.indexOf(gk); e.touch = 'site13'; gk.down = e.tick + LOCK_T; dbg(e, 'cross_punch');
  act(e, 'save', gk, 1, lx, ly, lx + b.vx * 1.2, ly + b.vy * 1.2, bz, hyp(b.vx, b.vy), 'parry.centre.high');
}
function aerialDuel(e) {
  const f = e.flight, b = e.ball, s = f.side;
  // FIX (goal not given): a cross already over the goal line is out of play (checkOut decides: goal, goal kick or
  // corner); the keeper must not claim it behind his line
  if (b.x < 0 || b.x > W) return;
  const gx = goalX(e, s), lx = b.x, ly = b.y;
  const near = (side, r) => e.players.filter(p => p.s === side && !p.off && !p.inj && hyp(p.x - lx, p.y - ly) < r);
  const gk = e.players.find(p => p.s !== s && p.pos === 'G' && !p.off);
  // keeper comes for crosses dropping in the six-yard area
  // V25: only when he set off for it as the ball was struck (keeperComes) and got there: he is no longer put on a ball metres away
  if (gk && f.gk === e.players.indexOf(gk) && hyp(gk.x - lx, gk.y - ly) < CLAIM_R) {
    if (near(s, 2.5).length && rnd(e) < PUNCH_P) { punch(e, gk, lx, ly); return; }
    gk.x = lx; gk.y = ly; dbg(e, 'cross_gk'); act(e, 'save', gk, 1, lx, ly, lx, ly, b.z, 0, 'claim.centre.high'); gainControl(e, gk); keeperHold(e, gk, 0); return;
  }
  const atk = near(s, DUEL_R), def = near(other(s), DUEL_R).filter(p => p.pos !== 'G');
  if (!atk.length && !def.length) { f.kind = 'cross-loose'; return; } // nobody there: drops loose
  const A = atk.reduce((m, p) => Math.max(m, 0.5 * p.a.sk + 0.3 * p.a.spd + 0.2 + (p.pos === 'A' ? 0.08 : 0)), 0);
  const D = def.reduce((m, p) => m + 0.6 * p.a.def + 0.25 + (p.pos === 'D' ? 0.08 : 0), 0) * AIR_D; // V22: defenders win most crosses
  const pa = atk.length ? A / (A + D) : 0;
  if (rnd(e) < pa) {
    const p = atk.sort((a, c) => hyp(a.x - lx, a.y - ly) - hyp(c.x - lx, c.y - ly))[0];
    dbg(e, 'cross_att');
    p.x = lx - dirOf(e, s) * 0.3; p.y = ly;
    if (rnd(e) < 0.66) { gainControl(e, p, 'header'); p.wasHeader = true; shoot(e, p, false); }
    else { // knock down / nod across
      e.flight = null; b.vz = 0; b.z = clamp(b.z, 1, 2.2); const ang = rnd(e) * Math.PI * 2; b.vx = Math.cos(ang) * 4; b.vy = Math.sin(ang) * 4; b.last = s; b.lastP = e.players.indexOf(p); e.touch = 'site3'; e.lock = e.tick + LOCK_T;
      act(e, 'header', p, 1, lx, ly, lx + b.vx * 0.45, ly + b.vy * 0.45, b.z, 4, 'knock');
    }
    return;
  }
  const d0 = def.length ? def.sort((a, c) => hyp(a.x - lx, a.y - ly) - hyp(c.x - lx, c.y - ly))[0] : null;
  dbg(e, 'cross_def');
  if (!d0) { f.kind = 'cross-loose'; return; }
  e.flight = null; b.last = d0.s; b.lastP = e.players.indexOf(d0); e.touch = 'site4'; e.lock = e.tick + LOCK_T;
  if (rnd(e) < HDR_CORNER) { cornerOff(e, s, gx, ly); actOut(e, 'header', d0, 1, lx, ly, 1.9, 'corner'); return; }
  const d = dirOf(e, d0.s); b.vx = d * (HDR_V + rnd(e) * 8); b.vy = (rnd(e) - 0.5) * 14; b.vz = 5; b.z = 1.8;
  act(e, 'header', d0, 1, lx, ly, lx + b.vx * 1.2, ly + b.vy * 1.2, apexOf(1.8, 5), hyp(b.vx, b.vy), 'clear');
}

// ---------------------------------------------------------------- shooting
// V22: finishing retuned to real conversion by distance (about 1 shot in 9, long shots seldom go in); the goals now
// come from more shots, more of them inside the box, and many more are blocked on the way
const GOAL_K = 1.29,
      HOME_K = [1.12, 0.92], STR_EXP = 0.45;
const LONG_D = 20.5,     // m: beyond this a shot is a long shot (taken less and less often)
      KEEP_V = 0.0012, // value of a safe pass to a free man (possession), in threat units
      CROSS_K = 2.0,   // readiness to cross from wide
      AIR_D = 1.15,   // weight of the defenders in an aerial duel
      SHOOT_K = 1.55,  // readiness to try from outside the box (17 m and more) although it seldom goes in
      BLOCK_K = 4;   // readiness of defenders to throw themselves in front of a shot
// V25
const STR_FIN = 0.7,                    // weight of the gap in strength in the finishing: with more shots the better side already gains more
      HEAD_XG = 0.55, HEAD_BLK = 0.4,   // a header against a shot from the same place: chance of a goal, of being blocked
      ON_BASE = 0.2,                    // base chance of a shot being on target
      PAT_OWN = 0.7,                    // value of keeping the ball before the last 40% of the pitch (they get forward sooner)
      GK_LONG = 0.7,                    // goal kicks hit long
      GK_WAIT = 12, GK_LOOK = 10, KO_WAIT = 56, // ticks: pause before a goal kick, the keeper's look up, the kick-off after a goal
      FOLLOW_T = 25, FOLLOW_N = 2;      // ticks and men that follow a shot in for the rebound
function homeK(e, s) { return e.neutral ? 1 : HOME_K[s]; }
function strK(e, s) { const a = e.str?.[s] || 20, b = e.str?.[other(s)] || 20; return clamp(Math.pow(a / b, STR_EXP), 0.55, 1.8); }
function shoot(e, p, penalty, freeKick) {
  const s = p.s, b = e.ball, gx = goalX(e, s), side = sideKey(s);
  const keeper = e.players.find(q => q.s !== s && q.pos === 'G' && !q.off);
  const pres = penalty ? 0 : pressureOn(e, p);
  const header = !!p.wasHeader; p.wasHeader = false;
  const volley = !header && !penalty && b.z > 0.5;
  const crowd = penalty || freeKick ? 0 : laneCrowd(e, s, b.x, b.y);
  let xg = penalty ? 0.76 : baseXG(e, s, b.x, b.y) * (header ? HEAD_XG : 1) * (freeKick ? 0.5 : 1) * (1 - pres * 0.3) * Math.max(0.45, 1 - 0.09 * crowd);
  const raw = xg;
  // mentality: attacking sides commit more bodies forward (better chances, more exposed at the back)
  const MA = { Atacar: 1.2, Normal: 1, Defender: 0.86 }, MD = { Atacar: 1.12, Normal: 1, Defender: 0.74 };
  let adj = xg * (1.1 + 0.65 * p.a.sho) * (0.82 + 0.18 * p.en) * (keeper ? 1.4 - 0.44 * keeper.a.kee : 1.6) * (MA[e.tac[s].m] || 1) * (MD[e.tac[other(s)].m] || 1) * ((e.spirit?.[s] || 1) / (e.spirit?.[other(s)] || 1)) * (e.tac[s].width === 'Estreito' ? 0.93 : 1);
  // V15: finishing tuned to real goal rates, plus home ground and the gap in quality between the two elevens
  adj *= GOAL_K * homeK(e, s) * Math.pow(strK(e, s), STR_FIN);
  // V22: tired legs leave space (the defending side's average energy), and so does a side that has thrown men forward
  // to chase the game; a side sitting on its lead gives less away
  if (!penalty) { const gd = e.gs ? e.gs[other(s)] : 0; adj *= (1 + 0.8 * (1 - (e.fat ? e.fat[other(s)] : 1))) * (1 + (gd > 0 ? 0.12 : 0.07) * gd) * (1 + 0.06 * (e.gs ? e.gs[s] : 0)); }
  if ((p.brk || 0) > e.tick) adj *= 1.8; // through on goal after beating an offside trap
  { const dt = e.tac[other(s)]; if (dt.line === 'Subida') adj *= 1.12; if (dt.trap) adj *= 1.12; } // space left behind a high line
  if (penalty) adj = clamp(0.74 + 0.2 * p.a.sho - (keeper ? 0.12 * keeper.a.kee : 0), 0.6, 0.9); // V22: about 3 in 4 go in (was ~62%)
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
      const reach = 2.3 + (u < 0.3 ? 0.4 : 0);
      if (dl < reach && rnd(e) < (0.15 + 0.2 * o.a.def) * (u < 0.5 ? 1.2 : 0.8) * BLOCK_K * (header ? HEAD_BLK : 1) + (e.tac[o.s].m === 'Defender' ? 0.08 : 0)) { blocked = o; break; }
    }
  }
  const pOn = clamp(adj + ON_BASE + 0.22 * p.a.sho - 0.12 * pres, adj + 0.06, 0.9); // V22: about 1 shot in 3 on target
  const r = rnd(e);
  let outcome = blocked ? 'blocked' : r < adj ? 'goal' : r < pOn ? 'saved' : 'off';
  if (outcome === 'saved' && !keeper) outcome = 'goal'; // keeper sent off: nobody in goal
  // V21: a free kick that was not going in often dies on the wall (about one in three of them)
  let wallHit = false;
  if (freeKick && freeKick.wall && outcome !== 'goal') {
    const set = freeKick.wall.map(w => e.players[w.i]).filter((q, k) => live(q) && hyp(q.x - freeKick.wall[k].x, q.y - freeKick.wall[k].y) < 1);
    if (set.length && rnd(e) < 0.16 + 0.03 * set.length) { blocked = set[Math.floor(rnd(e) * set.length)]; outcome = 'blocked'; wallHit = true; }
  }
  dbg(e, 'out_' + outcome);
  e.m.shots[side]++;
  { const dd = Math.round(hyp(gx - b.x, CY - b.y) / 5) * 5; dbg(e, 'shotd_' + dd); dbg(e, 's' + s + '_shotd_' + dd); dbg(e, 'shot_' + (penalty ? 'pen' : freeKick ? 'fk' : header ? 'head' : 'open')); }
  e.m.xg[side] = Math.round((e.m.xg[side] + Math.min(0.95, raw * 1.3)) * 100) / 100;
  if (outcome === 'goal' || outcome === 'saved') e.m.shotsOnTarget[side]++;
  // ball trajectory toward a target consistent with the outcome
  const kSide = keeper ? (keeper.y > CY ? -1 : 1) : (rnd(e) < 0.5 ? -1 : 1);
  // FIX (goal not given): goal / wide / over are decided where the ball CROSSES THE GOAL LINE (yl, tz), not at the
  // aim point 1.5 m behind it. Before, ty/tz were set at that aim point, so an angled shot from the far side could
  // pass through the goal mouth on its way to a "wide" target (and a "goal" from a tight angle could cross the line
  // beside the post), and a lob "over" could still be under the bar at the line.
  let ty, tz = 0, yl = null;
  if (outcome === 'goal') { yl = CY + kSide * (1.2 + rnd(e) * 2.2); tz = rnd(e) < 0.3 ? 1 + rnd(e) * 1.2 : 0; }
  else if (outcome === 'saved') {
    // V21: a saved shot comes at the keeper (he stands and catches or blocks it) or up to ~2.5 m (8 ft) to one side
    // (a dive), along the ground or at any height under the bar; before, all were within a step, low or at 1.2 m
    const u = rnd(e) - 0.5, r = rnd(e), o = Math.abs(u) < 0.28 ? u * 3 : Math.sign(u) * (1.1 + (Math.abs(u) - 0.28) * 6.4);
    tz = r < 0.4 ? 0 : 0.5 + (r - 0.4) * 2.7;
    // the path passes that far beside him at his own depth (not at the aim point behind the line: an angled shot
    // was metres away from him there), and stays between the posts
    if (keeper && Math.abs(keeper.x - b.x) > 1 && Math.abs(gx - b.x) > Math.abs(gx - keeper.x)) yl = clamp(b.y + (keeper.y + o - b.y) * (gx - b.x) / (keeper.x - b.x), CY - GOAL_HALF + 0.3, CY + GOAL_HALF - 0.3);
    else ty = keeper ? keeper.y + o : CY;
  }
  else if (outcome === 'off') { const over = rnd(e) < 0.45 || (Math.abs(gx - b.x) < 1.5 && Math.abs(b.y - CY) < GOAL_HALF + 0.5); yl = over ? CY + (rnd(e) - 0.5) * 6 : CY + (rnd(e) < 0.5 ? -1 : 1) * (GOAL_HALF + 0.5 + rnd(e) * 4); tz = over ? 3.4 + rnd(e) * 1.8 : 0.4; e._over = over; } // V22: on the line between the posts a miss can only go over
  else { ty = blocked.y; if (wallHit) tz = 0.9; }
  const tx = outcome === 'blocked' ? blocked.x : gx + (gx > W / 2 ? 1.5 : -1.5);
  // carry the line point on to the aim point behind the line (straight path from the ball)
  if (yl !== null) { const k = Math.abs(gx - b.x) > 0.3 ? (tx - b.x) / (gx - b.x) : 1; ty = b.y + (yl - b.y) * k; }
  let v = penalty ? 24 : header ? 16 + 6 * p.a.sho : 21 + 9 * p.a.sho; // V25: a header is slower than a shot
  const d = hyp(tx - b.x, ty - b.y) || 1;
  // height tz is reached at the goal line (for goal / off), at the aim point otherwise
  const dz = yl !== null ? Math.max(0.5, Math.min(d, d * Math.abs(gx - b.x) / (Math.abs(tx - b.x) || 1))) : d;
  // V23: lifted from right in front of goal the ball went up like a rocket (70 m high) to clear the bar: there it is a slower, steep shot
  if (tz > 0) v = Math.min(v, dz * 13 / tz);
  b.vx = (tx - b.x) / d * v; b.vy = (ty - b.y) / d * v; b.z = header ? clamp(b.z, 1.5, 2.3) : 0.15;
  b.vz = tz > 0 ? (tz + GRAV * (dz / v) * (dz / v) / 2) / (dz / v) : 0.6;
  // V25: a header leaves from the head (it started on the grass), up or down to the same point on the line
  if (header) { const t = Math.max(0.15, dz / v); b.vz = Math.max(-6, (Math.max(tz, 0.2) - b.z + GRAV * t * (t + DT) / 2) / t); }
  b.own = -1; b.last = s; b.lastP = e.players.indexOf(p); e.touch = 'site5';
  e.flight = null;
  { const lim = Math.max(offsideLine(e, s), fx(e, s, b.x)) + 0.002, c = [];
    if (FOLLOW_N && !penalty) e.players.forEach((q, i) => { const f = fx(e, s, q.x); if (q.s === s && q !== p && !q.off && !q.inj && q.pos !== 'G' && q.pos !== 'D' && f > 0.72 && f <= lim && Math.abs(q.y - CY) < 22) c.push({ i, d: hyp(gx - q.x, CY - q.y) }); });
    e.reb = { t: e.tick, p: c.sort((a, z) => a.d - z.d).slice(0, FOLLOW_N).map(o => o.i) }; }
  // distance along the path at which the outcome happens (block point, save point or goal line)
  const ux = (tx - b.x) / d, uy = (ty - b.y) / d;
  // never further than the aim point: a shot from on the goal line has ux≈0 and would otherwise wait forever
  let rd = Math.min(d, Math.abs((gx - b.x) / (ux || 1e-6)));
  if (outcome === 'blocked') rd = Math.max(0.5, (blocked.x - b.x) * ux + (blocked.y - b.y) * uy);
  if (outcome === 'saved' && keeper) rd = Math.max(0.5, Math.min(rd - 0.3, (keeper.x - b.x) * ux + (keeper.y - b.y) * uy));
  e.shot = { outcome, shooter: e.players.indexOf(p), side: s, keeper: keeper ? e.players.indexOf(keeper) : -1, blocker: blocked ? e.players.indexOf(blocked) : -1, tx, ty, penalty: !!penalty, header, wall: wallHit, over: outcome === 'off' && !!e._over, xg: raw, x0: b.x, y0: b.y, ux, uy, rd };
  { const rs = restartOf(e, p); act(e, penalty ? 'pen' : header ? 'header' : volley ? 'volley' : 'shot', p, e._actF ?? (header ? 1 : 0), b.x, b.y, tx, ty, apexOf(b.z, b.vz), v, outcome, freeKick ? 'fk' : penalty ? 'pen' : rs); }
  p.cd = 6;
}

// V25: ticks a keeper is on the ground after a parry; share of saves held (plus his skill), parries and blocks that go behind
const GK_DOWN = 9, HOLD_P = 0.4, PARRY_C = 0.7, BLOCK_C = 0.52;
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
    event(e, 'shot', sh.wall ? `Livre de ${p.nm} bate na barreira.` : `Remate de ${p.nm} bloqueado por ${bl.nm}.`, s, p, false, 'block');
    e.shot = null;
    const bx = b.x, by = b.y, bz = b.z;
    if (rnd(e) < (sh.wall ? 0.25 : BLOCK_C)) { cornerOff(e, s, gx, b.y); actOut(e, 'block', bl, fr, bx, by, bz, 'corner'); return true; }
    const away = gx > W / 2 ? Math.PI : 0, ang = away + (rnd(e) - 0.5) * 2.6;
    b.vx = Math.cos(ang) * 7; b.vy = Math.sin(ang) * 7; b.vz = 2; b.last = bl.s; b.lastP = sh.blocker; e.touch = 'site6'; e.lock = e.tick + LOCK_T;
    act(e, 'block', bl, fr, bx, by, bx + b.vx * 0.6, by + b.vy * 0.6, apexOf(bz, 2), 7, 'loose');
    return true;
  }
  if (sh.outcome === 'saved' && (!gk || gk.off)) sh.outcome = 'goal';
  if (sh.outcome === 'saved') {
    const hold = rnd(e) < HOLD_P + 0.42 * gk.a.kee;
    e.shot = null;
    if (sh.penalty) event(e, 'penalty-miss', `Penálti defendido por ${gk.nm}! ${p.nm} não marca.`, s, p, false, 'save');
    else event(e, 'shot', `Defesa de ${gk.nm} a remate de ${p.nm}.`, s, p, false, 'save');
    // how the keeper makes the save, from his own point of view (he faces the pitch): to his left or right, high or low
    const lat = (b.y - gk.y) * dirOf(e, gk.s), bz = b.z, bx = b.x, by = b.y;
    const how = `${Math.abs(lat) < 0.9 ? 'centre' : lat > 0 ? 'right' : 'left'}.${bz > 1.5 ? 'high' : bz < 0.5 ? 'low' : 'mid'}`;
    gk.x = clamp(b.x, 0.3, W - 0.3); gk.y = b.y;
    if (hold) { act(e, 'save', gk, fr, bx, by, gk.x, gk.y, bz, 0, 'catch.' + how); b.last = gk.s; gainControl(e, gk); keeperHold(e, gk, Math.abs(lat) >= 0.9 || bz < 0.5 ? 20 : 0); e.lastPass = null; return true; }
    // parry: corner or loose ball
    b.last = gk.s; b.lastP = sh.keeper; e.touch = 'site7'; gk.down = e.tick + GK_DOWN;
    if (rnd(e) < PARRY_C) { cornerOff(e, s, gx, b.y); actOut(e, 'save', gk, fr, bx, by, bz, 'parry.' + how); }
    else { const d = dirOf(e, s); b.vx = -d * (4 + rnd(e) * 5); b.vy = (rnd(e) - 0.5) * 14; b.vz = 1.5; b.x = clamp(b.x, 1.2, W - 1.2); act(e, 'save', gk, fr, bx, by, b.x + b.vx * 0.6, b.y + b.vy * 0.6, bz, hyp(b.vx, b.vy), 'parry.' + how); }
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
  e.celebrate = 25; refOf(e); e.stop[e.half - 1] += 45;
  e.restart = { type: 'kickoff', side: other(s), x: W / 2, y: CY, taker: -1, wait: KO_WAIT };   // V23: time to celebrate and to walk back
  e.lastPass = null;
}

// ---------------------------------------------------------------- restarts
// V14.1: when the ball goes dead (out, goal, save) it keeps travelling on screen for a moment, so the
// viewer sees it cross the line or hit the net. This "ghost" is only drawn: the game logic is unchanged.
function startGhost(e) {
  const b = e.ball;
  if (b.own >= 0) return;
  e.ghost = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, t: 14 };
  e.ghost.inNet = inNetBox(b.x, b.y, b.z); // a goal: the ball is already in the net
}
// inside the volume of either net (behind the goal line, between the posts, under the bar, up to the back net)
function inNetBox(x, y, z) {
  const beyond = x < W / 2 ? -x : x - W;
  return beyond > 0 && beyond <= NET_D + 0.2 && Math.abs(y - CY) < GOAL_HALF && z < GOAL_H;
}
function stepGhost(e) {
  const g = e.ghost; if (!g) return;
  if (!e.restart || --g.t <= 0) { e.ghost = null; return; }
  const ox = g.x, oy = g.y, oz = g.z;
  g.x += g.vx * DT; g.y += g.vy * DT;
  if (g.z > 0 || g.vz > 0) { g.vz -= GRAV * DT; g.z += g.vz * DT; if (g.z <= 0) { g.z = 0; g.vz = Math.abs(g.vz) > 2.5 ? -g.vz * 0.4 : 0; g.vx *= 0.7; g.vy *= 0.7; } }
  else { const v = hyp(g.vx, g.vy); if (v > 0) { const nv = Math.max(0, v - ROLL * 2 * DT); g.vx *= nv / v; g.vy *= nv / v; } }
  // inside the goal: the net stops the ball
  // FIX (goal not given): this used to catch ANY ball behind the line between the posts, so a shot wide of the post
  // or over the bar (and a parry or block going out for a corner) was pulled into the net on screen with no goal.
  // Only a ball that went in through the goal mouth (a goal) is held by the net; any other ball hitting the net
  // from outside drops onto the roof or bounces off the side netting.
  if (!g.inNet) {
    // test the step in short pieces: a fast ball moves 1–3 m per tick and could skip through a corner of the net
    const n = Math.max(1, Math.ceil(hyp(g.x - ox, g.y - oy) / 0.25));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      if (!inNetBox(ox + (g.x - ox) * t, oy + (g.y - oy) * t, oz + (g.z - oz) * t)) continue;
      // stop at the last point outside the net and react to the face it hit
      const t0 = (k - 1) / n, px = ox + (g.x - ox) * t0, py = oy + (g.y - oy) * t0, pz = oz + (g.z - oz) * t0;
      g.x = px; g.y = py;
      if (pz >= GOAL_H - 0.05) { g.z = GOAL_H + 0.11; g.vz = 0; g.vx *= 0.8; g.vy *= 0.8; }                    // onto the roof
      else if (Math.abs(py - CY) >= GOAL_HALF) { g.y = CY + Math.sign(py - CY) * (GOAL_HALF + 0.05); g.vy *= -0.25; g.vx *= 0.5; } // side netting
      else { g.vx *= -0.3; g.vy *= 0.3; }                                                                  // the frame / back of the net
      break;
    }
  }
  for (const line of [0, W]) {
    const beyond = line === 0 ? -g.x : g.x - W;
    if (g.inNet && beyond > 0 && Math.abs(g.y - CY) < GOAL_HALF && g.z < GOAL_H) {
      if (beyond > NET_D - 0.2) { g.x = line === 0 ? -(NET_D - 0.2) : W + NET_D - 0.2; g.vx *= -0.15; g.vy *= 0.3; g.vz = Math.min(g.vz, 0); }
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
  // FIX (goal not given): a parry / block / header in front of the goal used to fly straight back over the goal
  // line between the posts (into the net on screen) before the corner. Send it out past the post on the corner's side.
  if (Math.abs(b.y - CY) < GOAL_HALF + 1.5) {
    const out = goalLineX > W / 2 ? 1 : -1, sp = hyp(b.vx, b.vy);
    const tx = goalLineX + out * 1.0, ty = CY + (cy === 0 ? -1 : 1) * (GOAL_HALF + 0.8 + rnd(e) * 2);
    const dl = hyp(tx - b.x, ty - b.y) || 1;
    b.vx = (tx - b.x) / dl * sp; b.vy = (ty - b.y) / dl * sp;
  }
  setRestart(e, 'corner', side, goalLineX, cy);
}
function setRestart(e, type, side, x, y, info) {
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
  const wait = { throw: 9, goalkick: GK_WAIT, corner: 16, freekick: 12, penalty: 22, kickoff: 18 }[type] || 10;
  e.restart = { type, side, x: rx, y: ry, taker: -1, wait };
  // V22: a side protecting a lead late in the game is in no hurry to restart
  if (type !== 'corner' && type !== 'penalty' && e.gs && e.gs[side] < 0) e.restart.wait += Math.round(-e.gs[side] * 14);
  if (type === 'corner') cornerRoutine(e, e.restart);
  if (info) Object.assign(e.restart, info);
  if (type === 'freekick') planFreeKick(e, e.restart);
  else if (type === 'penalty' && e.restart.foul) e.restart.wait = 36; // V21: the foul is seen (fall, whistle, card) before the spot kick
  if (type === 'corner') e.m.corners[sideKey(side)]++;
}

// ---------------------------------------------------------------- free kicks (V21)
// A foul leaves a scene the viewer can read: the fouled player stays down for a moment, the fouler stands (longer when
// he is booked), everybody walks to his place and the opponents retreat 9.15 m (10 yd). A direct free kick within 30 m
// of goal gets a wall of 2-5 men on the line ball → near post, the keeper covers the other side, the rest of both teams
// line up in the box, and the kick waits until the wall is set.
const FK_DIST = 9.15, FK_NEAR = 30, FK_DOWN = 38, FK_STAND = 10, FK_BOOKED = 46, FK_SENT = 50; // metres; match ticks
function planFreeKick(e, r) {
  if (!r.foul) return;                                   // offside: indirect, taken quickly as before
  r.wait = 24;
  const s = r.side, ds = other(s), gx = goalX(e, s), dG = hyp(gx - r.x, CY - r.y);
  if (dG > FK_NEAR) return;
  const depth = Math.abs(gx - r.x), offY = Math.abs(r.y - CY);
  // a shooting position: inside a cone in front of the goal (from wide of it the ball is crossed)
  r.shoot = offY <= depth * 0.75 + 4;
  let n = dG <= 21.5 ? 5 : dG <= 25 ? 4 : dG <= 28 ? 3 : 2;
  if (!r.shoot) n = 2; else if (offY > 13) n = Math.max(2, n - 1);
  // the wall: 9.15 m from the ball, first man just outside the line to the near post, the others towards the far post
  const near = r.y >= CY ? 1 : -1, px = gx, py = CY + near * GOAL_HALF;
  const dP = hyp(px - r.x, py - r.y) || 1, ux = (px - r.x) / dP, uy = (py - r.y) / dP;
  let nx = -uy, ny = ux; if (ny * near > 0) { nx = -nx; ny = -ny; }   // across the line, pointing to the far post
  const dist = Math.min(FK_DIST + 0.1, dP - 0.5), cx = r.x + ux * dist, cy = r.y + uy * dist;
  const spots = [];
  for (let k = 0; k < n; k++) spots.push({ x: clamp(cx + nx * (k * 0.7 - 0.4), 0.3, W - 0.3), y: cy + ny * (k * 0.7 - 0.4) });
  // who: the men nearest to it, midfielders and forwards before defenders (these mark in the box); never the booked man
  const mx = cx + nx * n * 0.3, my = cy + ny * n * 0.3;
  const men = e.players.map((p, i) => ({ p, i })).filter(o => o.p.s === ds && !o.p.off && !o.p.inj && o.p.pos !== 'G' && !(r.foul.card && o.i === r.foul.d))
    .sort((a, c) => hyp(a.p.x - mx, a.p.y - my) + (a.p.pos === 'D' ? 9 : 0) - hyp(c.p.x - mx, c.p.y - my) - (c.p.pos === 'D' ? 9 : 0)).slice(0, n);
  // side by side in the order they already stand in, so nobody crosses a team-mate on the way
  men.sort((a, c) => (a.p.x * nx + a.p.y * ny) - (c.p.x * nx + c.p.y * ny));
  r.wall = men.map((o, k) => ({ i: o.i, x: spots[k].x, y: spots[k].y }));
  r.near = near;
  // both teams line up in the box a little behind the wall (depth from the goal line)
  r.line = clamp(Math.abs(gx - cx) - 2.5, 5.5, 15);
  if (r.shoot) r.tk = { x: r.x - ux * 0.7, y: r.y - uy * 0.7 };       // the taker stands behind the ball, facing the goal
  r.wait = 40;
}
// the wall is set when every man of it (still on the pitch) stands on his spot
function wallSet(e, r) {
  return r.wall.every(w => { const p = e.players[w.i]; return !live(p) || hyp(p.x - w.x, p.y - w.y) < 0.45; });
}
// nobody of the defending side within 9.15 m of the ball: a target inside the circle is pushed out to its edge
function keepDistance(r, t) {
  const dd = hyp(t.x - r.x, t.y - r.y);
  if (dd >= FK_DIST + 0.35) return t;
  const k = (FK_DIST + 0.45) / (dd || 1), ax = dd ? t.x - r.x : 1, ay = dd ? t.y - r.y : 0;
  return { x: clamp(r.x + ax * k, 0.5, W - 0.5), y: clamp(r.y + ay * k, 0.5, H - 0.5) };
}
// the way there never goes through the circle: a man inside it leaves by the shortest way, a man whose path would
// cut across it goes round its edge (a wall man may stand right on the edge: `slack`)
function roundBall(r, p, t, slack = -0.2) {
  const dp = hyp(p.x - r.x, p.y - r.y);
  if (dp < FK_DIST - slack) return keepDistance(r, { x: p.x, y: p.y });
  const dx = t.x - p.x, dy = t.y - p.y, L2 = dx * dx + dy * dy;
  if (L2 < 0.25) return t;
  const u = clamp(((r.x - p.x) * dx + (r.y - p.y) * dy) / L2, 0, 1);
  if (hyp(p.x + dx * u - r.x, p.y + dy * u - r.y) >= FK_DIST - 0.05) return t;
  const a0 = Math.atan2(p.y - r.y, p.x - r.x), a1 = Math.atan2(t.y - r.y, t.x - r.x);
  const da = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)), a = a0 + Math.sign(da || 1) * Math.min(Math.abs(da), 0.3), rr = Math.max(dp, FK_DIST + 0.6);
  return { x: clamp(r.x + Math.cos(a) * rr, 0.5, W - 0.5), y: clamp(r.y + Math.sin(a) * rr, 0.5, H - 0.5) };
}

// V22 corner routines: swung to the near post, to the far post or onto the penalty spot, or played short to a
// team-mate who comes to the corner (rt; sh = index of that team-mate)
function cornerRoutine(e, r) {
  const u = rnd(e);
  r.rt = u < 0.36 ? 'near' : u < 0.7 ? 'far' : u < 0.85 ? 'centre' : 'short';
  if (r.rt !== 'short') return;
  let best = -1, bd = 1e9;
  e.players.forEach((p, i) => {
    if (p.s !== r.side || p.off || p.inj || p.pos === 'G' || p.pos === 'A' || p.role === 'CB') return;
    const d = hyp(p.x - r.x, p.y - r.y); if (d < bd) { bd = d; best = i; }
  });
  r.sh = best; if (best < 0) r.rt = 'near';
}

function chooseTaker(e) {
  const r = e.restart, ps = teamPlayers(e, r.side).filter(p => !p.inj);
  const chosen = e.tac[r.side]?.setp?.[r.type === 'freekick' ? 'fk' : r.type === 'penalty' ? 'pen' : r.type];
  if (chosen && ['corner', 'freekick', 'penalty'].includes(r.type)) { const c = ps.find(p => p.id === chosen); if (c) return c; }
  if (r.type === 'goalkick') return ps.find(p => p.pos === 'G') || ps[0];
  if (r.type === 'penalty') return ps.filter(p => p.pos !== 'G').sort((a, b) => b.a.sho - a.a.sho)[0];
  if (r.type === 'kickoff') return ps.filter(p => p.pos === 'A' || p.pos === 'M').sort((a, b) => hyp(a.x - r.x, a.y - r.y) - hyp(b.x - r.x, b.y - r.y))[0] || ps[0];
  if (r.type === 'corner') return ps.filter(p => p.pos === 'M' || p.role === 'W' || p.role === 'FB').sort((a, b) => b.a.pas - a.a.pas)[0] || ps[0];
  // V21: a free kick in a shooting position is taken by the best striker of the ball among those near enough;
  // the player who was fouled (on the ground) leaves the kick to a team-mate when one is close
  const down = r.foul ? e.players[r.foul.c] : null, dT = p => hyp(p.x - r.x, p.y - r.y);
  if (r.type === 'freekick' && r.wall && r.shoot) return ps.filter(p => p.pos !== 'G' && dT(p) < 40).sort((a, b) => b.a.sho - a.a.sho)[0] || ps[0];
  return ps.filter(p => p.pos !== 'G').sort((a, b) => dT(a) + (a === down ? 14 : 0) - dT(b) - (b === down ? 14 : 0))[0] || ps[0];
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

function restartPositions(e, p, r, i) {
  // where off-ball players stand while the ball is dead
  const ownBox = ownGoalX(e, p.s), oppBox = goalX(e, p.s), d = dirOf(e, p.s);
  if (r.type === 'kickoff') {
    const f = p.pos === 'G' ? 0.02 : Math.min(p.sx * 0.8, 0.47);
    return { x: wx(e, p.s, f), y: wy(e, p.s, p.pos === 'G' ? 0.5 : p.sy) };
  }
  if (r.type === 'corner') {
    if (p.s === r.side) {
      if (r.rt === 'short' && i === r.sh && i !== r.taker) return { x: r.x - d * 5.5, y: r.y + (r.y < CY ? 8 : -8) };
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
  if (r.type === 'freekick' && r.wall) {
    // V21: close direct free kick: the wall, and both teams lined up in the box behind it
    const w = r.wall.find(q => q.i === i);
    if (w) return { x: w.x, y: w.y, wall: true };
    if (p.pos === 'G') return p.s === r.side || !r.shoot ? null : { x: ownBox + d * 1.0, y: CY - r.near * 1.3 };   // the keeper takes the side the wall leaves open
    const dgx = goalX(e, r.side), dd = dirOf(e, r.side);
    if (p.s !== r.side) {
      if (p.pos === 'D' || p.role === 'DM') return keepDistance(r, { x: dgx - dd * r.line, y: CY + ((p.k * 29) % 19 - 9) });
      return null;
    }
    if (p.pos === 'A' || p.role === 'AM' || (p.role === 'CB' && (p.k % 2 === 1 || e.tac[p.s].cornerCB)) || (p.role === 'CM' && p.k % 2 === 0)) {
      // on the last line, a step onside
      const f = Math.min(fx(e, p.s, dgx - dd * (r.line + 1)), offsideLine(e, p.s) - 0.008);
      return { x: wx(e, p.s, f), y: CY + ((p.k * 37) % 17 - 8) };
    }
  }
  return null;
}

function takeRestart(e, p) {
  const r = e.restart, b = e.ball;
  e.restart = null; e.ghost = null;
  b.x = r.x; b.y = r.y; b.own = -1;
  p.x = r.tk ? r.tk.x : r.x - dirOf(e, p.s) * 0.6; p.y = r.tk ? r.tk.y : r.y;
  gainControl(e, p);
  e.flight = null;
  e.rsTaker = { p: e.players.indexOf(p), type: RS_KIND[r.type] || r.type, tick: e.tick };
  if (r.type === 'penalty') return shoot(e, p, true);
  if (r.type === 'freekick') {
    const xg = baseXG(e, p.s, r.x, r.y);
    if (xg > 0.02 && hyp(goalX(e, p.s) - r.x, CY - r.y) < 27 && rnd(e) < 0.4 + p.a.sho * 0.3) return shoot(e, p, false, r.wall ? r : true); // V22: 27 m, 0.4 (was 30 m, 0.6)
    if (r.wall) {
      // V21: from further out some are still struck at goal over the wall; the others are crossed into the box
      if (r.shoot && rnd(e) < 0.06 + p.a.sho * 0.14) return shoot(e, p, false, r);
      const gx = goalX(e, p.s), tgt = teamPlayers(e, p.s).filter(q => q !== p && Math.abs(q.x - gx) < 18 && Math.abs(q.y - CY) < 14);
      const q = tgt.length && rnd(e) < 0.8 ? tgt[Math.floor(rnd(e) * tgt.length)] : null;
      if (q) return kickBall(e, p, q.x, q.y, 'cross', q);
    }
  }
  if (r.type === 'corner') {
    const gx = goalX(e, p.s), d = dirOf(e, p.s), nr = r.y < CY ? -1 : 1, sh = e.players[r.sh];
    if (r.rt === 'short' && sh !== p && live(sh) && hyp(sh.x - r.x, sh.y - r.y) < 14) return kickBall(e, p, sh.x, sh.y, 'pass', sh);
    // V22: the delivery goes to a zone and the nearest man in the box attacks it
    const zone = r.rt === 'far' ? { x: gx - d * 6.5, y: CY - nr * 5 } : r.rt === 'centre' ? { x: gx - d * 10, y: CY + nr } : { x: gx - d * 5, y: CY + nr * 4.5 };
    const tgt = teamPlayers(e, p.s).filter(q => q !== p && Math.abs(q.x - gx) < 15 && Math.abs(q.y - CY) < 12).sort((a, c) => hyp(a.x - zone.x, a.y - zone.y) - hyp(c.x - zone.x, c.y - zone.y));
    const q = tgt.length ? tgt[tgt.length > 1 && rnd(e) < 0.3 ? 1 : 0] : null;
    if (q) return kickBall(e, p, lerpN(q.x, zone.x, 0.7), lerpN(q.y, zone.y, 0.7), 'cross', q);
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
    const longProb = t.m === 'Defender' ? 0.75 : t.m === 'Atacar' ? 0.35 : GK_LONG;
    if (rnd(e) < longProb) {
      const fw = teamPlayers(e, p.s).filter(q => q.pos === 'A' || q.pos === 'M');
      const q = fw[Math.floor(rnd(e) * fw.length)];
      if (q) return kickBall(e, p, q.x, q.y, 'long', q);
    }
  }
  p.cd = 3; // short option chosen by the normal decision on the next ticks
}

/**
 * V22: what the replay graphic needs, measured on the tick the ball is played (decimetres, pitch coordinates):
 * line = x of the offside line (second-last opponent, never behind halfway), ax/ay = the attacker, def = index of that
 * opponent, att/pas = attacker and passer, dir = attacking direction (+1 towards x = W), m = how far the attacker is
 * beyond the line (negative when the flag went up for the run he was making, not for where he stood).
 */
function offsideData(e, passer, receiver) {
  const s = passer.s, d = dirOf(e, s);
  const opp = e.players.filter(p => p.s !== s && !p.off).sort((a, b) => fx(e, s, b.x) - fx(e, s, a.x));
  const lineF = offsideLine(e, s), line = d > 0 ? lineF * W : (1 - lineF) * W;
  const def = opp[1] && fx(e, s, opp[1].x) >= 0.5 ? e.players.indexOf(opp[1]) : -1; // -1: the halfway line is the limit
  return { line: dm(line), ax: dm(receiver.x), ay: dm(receiver.y), def, att: e.players.indexOf(receiver), pas: e.players.indexOf(passer), dir: d, m: dm((receiver.x - line) * d) };
}
function offsideCall(e, passer, receiver) {
  e.m.offsides[sideKey(passer.s)]++;
  event(e, 'offside', `Fora de jogo de ${receiver.nm}.`, passer.s, receiver, true, 'offside');
  e.m.events[e.m.events.length - 1].off = offsideData(e, passer, receiver);
  setRestart(e, 'freekick', other(passer.s), receiver.x, receiver.y);
}

// ---------------------------------------------------------------- fouls & tackles
function tackle(e, d, c) {
  dbg(e, 'tackle');
  d.tk = 8 + Math.floor(rnd(e) * 4);
  const t = e.tac[d.s];
  // V22: a strict referee blows for more of the contacts, a lenient one lets them go; a booked player holds back
  const foulBase = (t.i === 'Alta' ? 0.46 : t.i === 'Baixa' ? 0.26 : 0.36) * (1.25 - 0.45 * d.a.def) * (d.manMark ? 1.45 : 1) * (e.derby ? 1.25 : 1) * refOf(e).strict * (d.yc ? 0.6 : 1);
  const drib = (c.a.sk + c.a.spd + c.a.pas) / 3;
  const strGap = ((e.str?.[d.s] || 20) - (e.str?.[c.s] || 20)) * 0.007 + (e.neutral ? 0 : d.s === 0 ? 0.02 : -0.02);
  const pSucc = clamp(0.31 + ((e.spirit?.[d.s] || 1) - (e.spirit?.[c.s] || 1)) * 0.8 + 0.5 * (d.a.def - drib) + 0.3 * (d.en - c.en) + (t.i === 'Alta' ? 0.06 : t.i === 'Baixa' ? -0.03 : 0) + strGap, 0.1, 0.8);
  const r = rnd(e);
  if (r < pSucc) {
    dbg(e, 'tackle_won'); dbg(e, 's' + c.s + '_lost_tackle');
    const nearLine = c.y < 10 || c.y > H - 10, b = e.ball, bx = b.x, by = b.y;
    e.rsTaker = null;
    // V24: near his own goal line a defender gets it behind, the safe way out
    if (fx(e, c.s, c.x) > 0.86 && rnd(e) < 0.6) { b.last = d.s; b.lastP = e.players.indexOf(d); e.touch = 'site12'; act(e, 'tackle', d, 0, bx, by, goalX(e, c.s), by, 0, 8, 'won.out'); cornerOff(e, c.s, goalX(e, c.s), by); return; }
    if (rnd(e) < (nearLine ? 0.3 : 0.5)) { gainControl(e, d); d.cd = 3; act(e, 'tackle', d, 0, bx, by, bx, by, 0, 0, 'won'); }
    else if (nearLine && rnd(e) < 0.75) { b.own = -1; b.vx = (rnd(e) - 0.5) * 3; b.vy = (c.y < CY ? -1 : 1) * (6 + rnd(e) * 3); b.last = d.s; b.lastP = e.players.indexOf(d); e.touch = 'site8b'; e.flight = null; act(e, 'tackle', d, 0, bx, by, bx + b.vx * 0.6, by + b.vy * 0.6, 0, hyp(b.vx, b.vy), 'won.out'); }
    else { b.own = -1; const ang = rnd(e) * Math.PI * 2; b.vx = Math.cos(ang) * 4 + d.vx; b.vy = Math.sin(ang) * 4 + d.vy; b.last = d.s; b.lastP = e.players.indexOf(d); e.touch = 'site8'; e.flight = null; act(e, 'tackle', d, 0, bx, by, bx + b.vx * 0.6, by + b.vy * 0.6, 0, hyp(b.vx, b.vy), 'won.loose'); }
    return;
  }
  if (r < pSucc + (foulBase + 0.05) * (inOwnBox(e, d) ? 0.36 : 1)) { // V25: 0.36 (was 0.6): more balls are fought for in the box; penalties stay near 0.3 a match
    const b = e.ball;
    if (advantage(e, d, c)) { c.tk = 8; act(e, 'tackle', d, 0, b.x, b.y, b.x, b.y, 0, 0, 'lost'); act(e, 'dribble', c, 0, b.x, b.y, b.x + c.vx * 0.6, b.y + c.vy * 0.6, 0, hyp(c.vx, c.vy), 'beat'); }
    else { act(e, 'tackle', d, 0, b.x, b.y, c.x, c.y, 0, 0, 'foul'); foul(e, d, c); }
  }
  else { c.tk = 3; const b = e.ball; act(e, 'tackle', d, 0, b.x, b.y, b.x, b.y, 0, 0, 'lost'); act(e, 'dribble', c, 0, b.x, b.y, b.x + c.vx * 0.6, b.y + c.vy * 0.6, 0, hyp(c.vx, c.vy), 'beat'); } // carrier beats the tackle; small immunity
}

// V21 (advantage): the fouled player rides the challenge in the other half with nobody else near him to stop the
// attack: the referee lets play go on (the foul is counted and reported, no free kick, no card).
function advantage(e, d, c) {
  if (fx(e, c.s, c.x) < 0.55 || inOwnBox(e, d)) return false;
  for (const o of e.players) if (o.s === d.s && !o.off && o !== d && o.pos !== 'G' && hyp(o.x - c.x, o.y - c.y) < 8) return false;
  if (rnd(e) > 0.4 / refOf(e).strict) return false; // V22: a lenient referee plays more advantage
  e.m.fouls[sideKey(d.s)]++;
  event(e, 'foul', `Falta de ${d.nm} sobre ${c.nm}: o árbitro dá a lei da vantagem.`, c.s, c);
  return true;
}

function foul(e, d, c) {
  const m = e.m, side = sideKey(d.s);
  m.fouls[side]++;
  const t = e.tac[d.s];
  const inBox = Math.abs(c.x - ownGoalX(e, d.s)) < BOX_D && Math.abs(c.y - CY) < BOX_HALF;
  event(e, 'foul', `${inBox ? 'Penálti! ' : ''}Falta de ${d.nm} sobre ${c.nm}.`, c.s, c, true, 'foul'); // quiet: used by the 3D view (the player falls, caption)
  const ev0 = m.events.length;
  // V22: the referee's own readiness to book; a third foul by the same player is persistent fouling, a foul that
  // stops a break in the other half is tactical; a second yellow is not given lightly
  d.fl = (d.fl || 0) + 1;
  const brk = fx(e, c.s, c.x) > 0.5 && !e.players.some(o => o.s === d.s && !o.off && o !== d && o.pos !== 'G' && hyp(o.x - c.x, o.y - c.y) < 10);
  const card = rnd(e) < ((t.i === 'Alta' ? 0.22 : 0.17) + (inBox ? 0.08 : 0) + (d.fl >= 3 ? 0.12 : 0) + (brk ? 0.2 : 0)) * refOf(e).cards * (d.yc ? 0.55 : 1);
  e.stop[e.half - 1] += 5;
  if (rnd(e) < 0.004 * refOf(e).cards) sendOff(e, d, `Cartão vermelho direto para ${d.nm}! Falta grave sobre ${c.nm}.`);
  else if (card) {
    d.yc++;
    if (d.yc >= 2) sendOff(e, d, `Segundo amarelo para ${d.nm} — expulso!`);
    else { e.stop[e.half - 1] += 20; event(e, 'card', `Cartão amarelo para ${d.nm} (falta sobre ${c.nm}).`, d.s, d, false, 'card'); }
  }
  if (rnd(e) < 0.035 && !c.inj) e.pendingInjury = e.players.indexOf(c);
  // V21: who fouled whom and whether a card came out (index of the two players, tick of the foul)
  const booked = m.events.slice(ev0).some(v => v.type === 'card' || v.type === 'red');
  c.vx = c.vy = 0; d.vx = d.vy = 0;
  setRestart(e, inBox ? 'penalty' : 'freekick', c.s, c.x, c.y, { foul: { d: e.players.indexOf(d), c: e.players.indexOf(c), t: e.tick, card: booked } });
  if (inBox) event(e, 'penalty-award', `Penálti para o ${e.teamNames[c.s]}! Falta de ${d.nm} sobre ${c.nm}.`, c.s, c, true);
}

const REF_DEFAULT = { strict: 1, cards: 1 };
function refOf(e) { if (!e.stop) { e.stop = [0, 0]; e.addT = [null, null]; e.gs = [0, 0]; } return e.ref || REF_DEFAULT; } // matches saved before V22

function sendOff(e, p, text) {
  e.stop[e.half - 1] += 30;
  p.off = true; p.vx = p.vy = 0; p.offT = e.tick; // V21: still drawn for a moment (see frame): the red card is shown to someone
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
  const ref = refOf(e);
  if (e.tick === 1 && e.ref) event(e, 'whistle', ref.strict > 1.15 ? 'O árbitro de hoje é rigoroso: apita ao mínimo contacto.' : ref.strict < 0.87 ? 'O árbitro de hoje gosta de deixar jogar.' : 'O árbitro de hoje tem um critério equilibrado.');
  gameState(e, m);
  { // V22 added time: announced when the 45 / 90 minutes are up, from the stoppages of the half
    const h = e.half - 1;
    if (e.addT[h] === null && e.clock >= (h ? 5400 : 2700)) {
      const n = clamp(Math.round(((h ? 60 : 25) + e.stop[h]) / 60), 1, h ? 7 : 4);
      e.addT[h] = n; event(e, 'whistle', `O árbitro dá mais ${n} minuto${n > 1 ? 's' : ''} de compensação.`);
    }
  }

  // ---------- dead ball handling
  stepGhost(e);
  if (e.restart) {
    const r = e.restart;
    if (r.taker < 0 || !live(e.players[r.taker])) { const tk = chooseTaker(e); r.taker = tk ? e.players.indexOf(tk) : -1; }
    const taker = e.players[r.taker];
    r.wait--;
    // V23: after a goal the ball stayed in the net until the very tick of the kick-off, 50 m away: it is back on the spot ~2 s before
    if (r.type === 'kickoff' && r.wait === 20 && Math.abs(b.x - r.x) > 1) { e.ghost = null; b.x = r.x; b.y = r.y; b.z = 0; b.vx = b.vy = b.vz = 0; b.own = -1; }
    if (taker) {
      const sx = r.tk ? r.tk.x : r.x - (r.type === 'corner' ? 0 : dirOf(e, taker.s) * 0.6), sy = r.tk ? r.tk.y : r.y;
      // V21: a fouled taker gets up first; nobody sprints to a free kick that waits for the wall
      if (r.foul && r.taker === r.foul.c && e.tick - r.foul.t < FK_DOWN) taker.vx = taker.vy = 0;
      else moveTo(e, taker, sx, sy, r.wall ? 0.75 : 1);
      // V18: throw-ins and corners have a set moment — the taker gets there, stops, picks his target — before the ball
      // is played (the 3D shows him at the flag / on the line instead of the ball already being in the box)
      const there = hyp(taker.x - sx, taker.y - sy) < 1.2;
      r.held = there ? (r.held || 0) + 1 : 0;
      const HOLD = { throw: 22, corner: 20, freekick: r.wall ? 24 : 16, goalkick: GK_LOOK }[r.type] || 0;
      // V21: the kick waits for the wall (up to ~6 s more), then for a still moment with everybody in place
      let ready = !r.wall || r.wait < -60 || (wallSet(e, r) ? (r.set = (r.set || 0) + 1) : (r.set = 0)) >= 10;
      // ...and for the opponents to be 9.15 m away (the referee does not wait for ever: ~4 s)
      if (ready && r.type === 'freekick' && r.wait <= 0 && r.wait > -40) ready = !e.players.some(q => q.s !== r.side && !q.off && q.pos !== 'G' && hyp(q.x - r.x, q.y - r.y) < FK_DIST - 0.15);
      if (r.wait <= 0 && e.celebrate <= 0 && there && r.held >= HOLD && ready) takeRestart(e, taker);
      // V21: never from a distance — corners used to be "taken" with the taker still 12–32 m away once the patience ran out.
      // Out of patience he takes it as soon as he is there; only after ~14 s is he put on the ball
      else if (r.wait < -25 - HOLD - (r.wall ? 60 : 0)) {
        // V23: late or not, he stops and looks up first (a taker with a long way to the flag used to hit it on the run)
        if (there) { if (r.held >= Math.min(HOLD, 9)) takeRestart(e, taker); }
        else if (r.wait < -140) { taker.x = sx; taker.y = sy; taker.vx = taker.vy = 0; takeRestart(e, taker); }
      }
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
  const chaser = [-1, -1], chase = [null, null];
  if (!carrier && !e.restart && !e.shot && (!e.flight || e.flight.kind === 'cross-loose' || e.flight.kind === 'clear' || e.flight.t > 8)) {
    // V24: both sides attack a loose or cleared ball where it can be won first, not where it is now (they ran after it and
    // a clearance rolled for four seconds with nobody near it)
    const path = ballPath(b), px = b.x + b.vx * 0.35, py = b.y + b.vy * 0.35;
    for (const s of [0, 1]) {
      let best = -1, bt = 1e9;
      e.players.forEach((p, i) => {
        if (p.s !== s || p.off || p.down > e.tick) return;
        if (p.pos === 'G' && !(Math.abs(px - ownGoalX(e, s)) < BOX_D && Math.abs(py - CY) < BOX_HALF)) return;
        const v = maxSpeed(p); let k = 0;
        while (k < path.length - 1 && (path[k].z > 2.2 || hyp(p.x - path[k].x, p.y - path[k].y) - 1 > v * path[k].t)) k++;
        const q = path[k], tt = Math.max(q.t, hyp(p.x - q.x, p.y - q.y) / v);
        if (tt < bt) { bt = tt; best = i; chase[s] = q; }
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
      if (p.pos === 'G' && (f.kind === 'cross' || !(Math.abs(f.tx - ownGoalX(e, ds)) < 7 && Math.abs(f.ty - CY) < 10))) return;
      const tt = hyp(p.x - f.tx, p.y - f.ty) / maxSpeed(p);
      if (tt < bt) { bt = tt; interceptor = i; }
    });
    if (bt > 1.4) interceptor = -1;
  }
  // V25: the forwards and the runners who were onside follow the shot in, and stay there for the rebound
  const follow = e.reb && !e.restart && e.tick - e.reb.t < FOLLOW_T && (e.shot || !carrier) ? e.reb : null;
  // pressers against the carrier
  const pressers = new Set();
  if (carrier && !e.restart) {
    const ds = other(carrier.s), t = e.tac[ds];
    const cf = fx(e, ds, carrier.x); // carrier position in the defending side's frame (0 = own goal)
    // V15: low intensity still closes the ball down with one player everywhere (two near its own goal)
    let n = t.i === 'Alta' ? (cf > 0.45 ? 3 : 2) : t.i === 'Baixa' ? (cf < 0.4 ? 2 : 1) : (cf < 0.45 ? 2 : 1);
    if (e.gs[ds] > 0.5 && n < 3) n++; // V22: chasing the game late, or a man up: one more man closes the ball down
    if (carrier.pos === 'G' && inOwnBox(e, carrier)) n = 0; // a keeper holding the ball is not challenged
    const cand = [];
    // V17: hysteresis: a player already pressing keeps the job unless a team-mate is clearly (2 m)
    // closer, so the pressing player does not flip between two team-mates every tick (jitter).
    e.players.forEach((p, i) => { if (p.s === ds && !p.off && p.pos !== 'G') cand.push({ i, d: hyp(p.x - carrier.x, p.y - carrier.y) - (e.pressPrev?.[ds]?.includes(i) ? 2 : 0) }); });
    cand.sort((a, c) => a.d - c.d);
    cand.slice(0, n).forEach(o => pressers.add(o.i));
    (e.pressPrev || (e.pressPrev = [[], []]))[ds] = cand.slice(0, n).map(o => o.i);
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
    // V17: zonal marking, most dangerous attacker first. Attackers are taken in order of how close they
    // are to our goal and each one is picked up by the free defender whose zone (shape spot) is nearest.
    // A defender keeps the man he already had while that man stays in reach (hysteresis: no swapping of
    // marks every tick, which made defenders zig-zag). Before, each defender grabbed the nearest attacker
    // in list order, so the forward in the box was often left free while a defender marked a midfielder.
    const spot = new Map(defenders.map(o => [o.i, shapeTarget(e, o.p, ballF[ds], ballFY[ds], false, offL[ds])]));
    const og = ownGoalX(e, ds), free = new Set(defenders.map(o => o.i));
    const danger = attackers.filter(a => !taken.has(a)).sort((a, c) => hyp(a.x - og, a.y - CY) - hyp(c.x - og, c.y - CY));
    for (const a of danger) {
      const deep = fx(e, ds, a.x) < 0.36; // in our defensive third every runner is picked up
      let best = -1, bd = deep ? 12.5 : 9.5;
      const aF = fx(e, ds, a.x);
      for (const i of free) {
        const p = e.players[i], st = spot.get(i);
        // distance from the defender's zone, measured half from his spot and half from where he is now
        let d = hyp(a.x - (st.x + p.x) / 2, a.y - (st.y + p.y) / 2);
        // a man in our third is picked up by a defender who is goal-side of him, not by a midfielder
        // he has already run past (that one could only chase him from behind)
        const behind = fx(e, ds, p.x) > aF + 0.02;
        if (deep && behind) d += 5;
        if (p.mk === a.id && !(deep && behind)) d -= 3;
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) { free.delete(best); taken.add(a); marks.set(best, a); }
    }
    for (const o of defenders) o.p.mk = marks.get(o.i)?.id ?? null;
  }

  const carrierPres = carrier && !e.restart ? pressureOn(e, carrier) : 1;
  // V17: the two midfielders closest to the carrier are his supporting options (see the off-ball code)
  const supporters = new Set();
  if (carrier && !e.restart) e.players.map((p, i) => ({ p, i, d: hyp(p.x - carrier.x, p.y - carrier.y) }))
    .filter(o => o.p.s === carrier.s && !o.p.off && o.p !== carrier && o.p.pos === 'M' && o.p.role !== 'WB' && o.d < 36)
    .sort((a, c) => a.d - c.d).slice(0, 2).forEach(o => supporters.add(o.i));
  e.players.forEach((p, i) => {
    if (p.off) { p.vx = p.vy = 0; return; }
    if (p.cd > 0) p.cd--; if (p.tk > 0) p.tk--; if (p.run > 0) p.run--;
    if (e.restart && e.restart.taker === i) { /* already moved */ }
    else if (b.own === i) { /* carrier handled below */ }
    else if (e.restart) {
      const r = e.restart, fk = r.type === 'freekick', fl = r.foul, since = fl ? e.tick - fl.t : 99;
      const rp = restartPositions(e, p, r, i);
      // V21: after a foul the fouled player stays down for a moment and the fouler stands (longer when he is booked)
      if (fl && ((i === fl.c && since < FK_DOWN) || (i === fl.d && since < (fl.card ? FK_BOOKED : FK_STAND)))) { p.vx = p.vy = 0; }
      else if (p.pos === 'G' && !rp && r.type !== 'goalkick') keeperMove(e, p, 0.6);
      else if (rp) {
        // V21: nobody of the defending side cuts across the 9.15 m circle on his way (a wall man stands on its edge)
        const t = rp.wall ? (hyp(p.x - rp.x, p.y - rp.y) > 1.5 ? roundBall(r, p, rp, 0.4) : rp) : fk && p.s !== r.side && p.pos !== 'G' ? roundBall(r, p, rp) : rp;
        moveTo(e, p, t.x, t.y, rp.wall ? 1 : 0.8);
      } else if (p.pos === 'G') keeperMove(e, p, 0.6);
      else {
        let st = shapeTarget(e, p, ballF[p.s], ballFY[p.s], r.side === p.s, offL[p.s]);
        // V21: free kick: opponents retreat 9.15 m and stay there (their place in the shape is moved out of the circle)
        const out = fk && p.s !== r.side && p.pos !== 'G';
        if (out) st = roundBall(r, p, keepDistance(r, st));
        moveTo(e, p, st.x, st.y, out && hyp(p.x - r.x, p.y - r.y) < FK_DIST ? 0.9 : fl ? 0.5 : 0.6);
      }
    } else if (e.shot && p.pos === 'G' && i === e.shot.keeper) {
      // keeper reacts to the shot. V21: he sets his feet where he stands (no retreat to his line while the ball flies,
      // from where he jumped back out to the save point): a step towards a ball he will not reach, none before a
      // save — the save itself (a catch in front of him or a dive) takes him to the ball
      const sh = e.shot;
      if (sh.outcome === 'saved') moveTo(e, p, p.x, p.y, 1.6);
      else moveTo(e, p, p.x, clamp(p.y + (sh.ty > p.y ? 1.4 : -1.4), CY - GOAL_HALF - 0.5, CY + GOAL_HALF + 0.5), 1.6);
    } else if (e.flight && (e.flight.to === i || e.flight.gk === i)) {
      moveTo(e, p, e.flight.tx, e.flight.ty, 1);
    } else if (interceptor === i) {
      moveTo(e, p, e.flight.tx, e.flight.ty, 1);
    } else if (chaser[p.s] === i) {
      moveTo(e, p, chase[p.s].x, chase[p.s].y, 1);
    } else if (follow && follow.p.includes(i)) {
      const n = follow.p.indexOf(i), gx = goalX(e, p.s), d = dirOf(e, p.s);
      moveTo(e, p, gx - d * (6 + n * 3), CY + clamp((p.y - CY) * 0.7, -7, 7), 0.95);
    } else if (p.pos === 'G') {
      if (p.down > e.tick) p.vx = p.vy = 0; else keeperMove(e, p, 0.7);
    } else if (pressers.has(i) && carrier) {
      const gx = ownGoalX(e, p.s), dx = gx - carrier.x, dy = CY - carrier.y, d = hyp(dx, dy) || 1;
      moveTo(e, p, carrier.x + dx / d * 0.7, carrier.y + dy / d * 0.7, 1);
      if (!p.tk && !carrier.tk && hyp(p.x - carrier.x, p.y - carrier.y) < 1.9 && rnd(e) < (e.tac[p.s].i === 'Alta' ? 0.56 : e.tac[p.s].i === 'Baixa' ? 0.22 : 0.36) * (inOwnBox(e, p) ? 0.55 : 1) * (p.yc ? 0.8 : 1)) tackle(e, p, carrier);
    } else {
      const inPoss = possSide === p.s;
      let st = shapeTarget(e, p, ballF[p.s], ballFY[p.s], inPoss, offL[p.s]);
      const tt = e.tac[p.s];
      let urg = 0.62 + (tt.i === 'Alta' ? 0.08 : tt.i === 'Baixa' ? -0.07 : 0);
      // transition: after losing the ball, players caught upfield recover at different speeds
      if (!inPoss && fx(e, p.s, p.x) > ballF[p.s]) urg += tt.m === 'Defender' ? 0.25 : tt.m === 'Atacar' ? -0.08 : 0.1;
      let deepMark = false; // V17: marking a man in our defensive third: never slowed to a jog below
      if (!inPoss && marks.has(i)) {
        const a = marks.get(i), gx = ownGoalX(e, p.s), dx = gx - a.x, dy = CY - a.y, d = hyp(dx, dy) || 1;
        // V17: inside our defensive third a runner near the ball is marked tightly (goal-side, ~1.3 m);
        // further up the pitch the marking stays loose/zonal as before.
        // (with the ball more than 30 m away the man is only shadowed, ~60%, at a jog)
        const near = hyp(b.x - a.x, b.y - a.y) < 30, deep = !p.manMark && fx(e, p.s, a.x) < 0.33, gs = deep ? (near ? 1.3 : 1.6) : 2.1;
        let mx = a.x + dx / d * gs, my = a.y + dy / d * gs;
        let tight = p.manMark ? 0.84 : clamp(1 - Math.abs(fx(e, p.s, a.x) - fx(e, p.s, b.x)) * 1.6 + (tt.m === 'Defender' ? 0.15 : 0), 0.25, 0.92);
        if (deep) { tight = Math.max(tight, near ? 0.93 : 0.6); deepMark = near; }
        // V17: a zonal defender does not follow a man deep into midfield and break the back line: he
        // steps out at most ~6 m in front of the line (the midfield screen picks the man up there).
        // With the ball far away (> 25 m) he does not drop off either: the line holds (within ~2-3 m) and
        // the man behind it is left offside / to the keeper.
        if (p.pos === 'D' && !p.manMark) {
          const lf = fx(e, p.s, st.x), far = hyp(b.x - p.x, b.y - p.y) > 25;
          mx = wx(e, p.s, clamp(fx(e, p.s, mx), far ? lf - 0.02 : 0, lf + (far ? 0.03 : 0.055)));
        }
        st = { x: st.x * (1 - tight) + mx * tight, y: st.y * (1 - tight) + my * tight }; urg = Math.max(urg, 0.85);
      }
      let overlap = false; // V17: an overlapping full-back (or a forward retaking the last line) is not slowed to a jog below
      if (inPoss && carrier) {
        const cF = fx(e, p.s, carrier.x);
        // forward runs in behind
        const runP = (tt.m === 'Atacar' ? 0.022 : tt.m === 'Defender' ? 0.007 : 0.014) * (1 + 0.6 * e.gs[p.s]) * (p.ins?.run > 0 ? 2.2 : p.ins?.run < 0 ? 0 : 1) * (tt.pass === 'Direto' ? 1.25 : 1) * (onBreak(e, p.s) ? 2.5 : 1);
        const runner = !p.ins?.stay && (p.ins?.run > 0 || p.pos === 'A' || (tt.m !== 'Defender' && (p.role === 'W' || p.role === 'AM')) || (tt.m === 'Atacar' && (p.role === 'WB' || p.role === 'FB' || p.role === 'CM')));
        // V17: runs are timed on the last defender: the runner starts from an onside position, and only
        // when the carrier is facing play with a moment on the ball (not under heavy pressure) and is not
        // the keeper, so the run can actually be found instead of drifting offside.
        if (p.run === 0 && runner && ballF[p.s] > 0.4 && carrier.pos !== 'G' && fx(e, p.s, p.x) <= offL[p.s] + 0.015 && carrierPres < 0.75 && rnd(e) < runP) {
          p.run = 14 + Math.floor(rnd(e) * 8);
          p.rx = wx(e, p.s, clamp(offL[p.s] + 0.07, 0, 0.93)); p.ry = clamp(p.y + (CY - p.y) * 0.25 + (rnd(e) - 0.5) * 8, 4, H - 4);
        }
        if (p.run > 0) { st = { x: p.rx, y: p.ry }; urg = 1; }
        else {
          // V17: a centre-forward more than 6 m short of the last defender gets back up onto his shoulder
          // at a steady run (not a walk) to stretch the opposing line again.
          if (p.role === 'ST' && !p.ins?.stay && cF > 0.3 && offL[p.s] - fx(e, p.s, p.x) > 0.06) overlap = true;
          // V17: full-back overlap: when the wide player on his side has the ball in the opponents' half,
          // the full-back / wing-back goes round the outside of him (unless told to stay or the team is
          // defending). The full-back on the far side stays back and tucks in to keep the balance.
          const wide = carrier.role === 'W' || carrier.role === 'WM' || carrier.role === 'WB' || Math.abs(carrier.y - CY) > 20;
          const sameSide = (p.y - CY) * (carrier.y - CY) > 0;
          if ((p.role === 'FB' || p.role === 'WB') && wide && carrier.pos !== 'D' && !p.ins?.stay && tt.m !== 'Defender' && cF > 0.5 && p.en > 0.55) {
            if (sameSide) {
              const tF = Math.min(cF + 0.06, offL[p.s] - 0.01), edge = carrier.y < CY ? 3.5 : H - 3.5;
              st = { x: wx(e, p.s, Math.max(tF, fx(e, p.s, st.x))), y: Math.abs(carrier.y - CY) > 27 ? lerpN(carrier.y, CY, 0.25) : edge };
              urg = Math.max(urg, 0.85); overlap = true;
            } else st = { x: st.x, y: lerpN(st.y, CY, 0.3) };
          }
          // V17: the ball-side full-back pushing up to support (target well ahead of him) runs near the play
          if ((p.role === 'FB' || p.role === 'WB') && !overlap && fx(e, p.s, st.x) - fx(e, p.s, p.x) > 0.1 && cF > 0.55 && (p.y - CY) * (carrier.y - CY) > 0) urg = Math.max(urg, 0.62);
          // V17: support play: the two midfielders nearest the ball come to ~12-14 m of the carrier
          // (instead of ~20 m), keeping their side of the pitch, so the carrier always has a short option.
          const dc0 = hyp(st.x - carrier.x, st.y - carrier.y);
          if (supporters.has(i) && dc0 > 13 && dc0 < 36) {
            const k = 0.7, tgt = 12 / dc0;
            st = { x: lerpN(st.x, carrier.x + (st.x - carrier.x) * tgt, k), y: lerpN(st.y, carrier.y + (st.y - carrier.y) * tgt, k) };
          }
          // V17: passing angles: a team-mate within passing range whose line to the carrier is blocked by
          // an opponent slides 3.5 m sideways to the side that opens the lane (and keeps that side for a
          // while instead of flipping every tick).
          const dl = hyp(st.x - carrier.x, st.y - carrier.y);
          if (dl > 5 && dl < 30) {
            const ux = (st.x - carrier.x) / dl, uy = (st.y - carrier.y) / dl;
            const c0 = laneClear(e, carrier, st.x, st.y);
            if (c0 < 2 || p.ls) {
              // the two candidate spots, 3.5 m either side of the line to the carrier
              const xa = st.x + uy * 3.5, ya = clamp(st.y - ux * 3.5, 1, H - 1), xb = st.x - uy * 3.5, yb = clamp(st.y + ux * 3.5, 1, H - 1);
              const va = laneClear(e, carrier, xa, ya) + (p.ls === -1 ? 0.8 : 0), vb = laneClear(e, carrier, xb, yb) + (p.ls === 1 ? 0.8 : 0);
              const sg = va > vb ? -1 : 1, bv = Math.max(va, vb);
              if (bv > c0 + 0.5 || (p.ls && sg === p.ls && c0 < 3)) { st = sg < 0 ? { x: xa, y: ya } : { x: xb, y: yb }; p.ls = sg; } else p.ls = 0;
            }
          } else p.ls = 0;
        }
        // make space: avoid standing on top of the carrier
        const dc = hyp(p.x - carrier.x, p.y - carrier.y);
        if (dc < 7) { st = { x: st.x + (p.x - carrier.x) * 0.8, y: st.y + (p.y - carrier.y) * 0.8 }; }
      }
      // V17: near the ball only the men marking someone go flat out; the others close the space at a
      // run (before, every defender within 12 m sprinted: 38% of near-ball time was spent sprinting).
      if (!inPoss && hyp(p.x - b.x, p.y - b.y) < 12) urg = marks.has(i) ? 0.92 : Math.max(urg, 0.78);
      // V16: far from the ball (and not on a run, not in a transition) players jog or walk into position instead of running
      // (V17: an overlapping full-back, a forward retaking the line or a man marking in our third keeps a steady run)
      if (!transition && p.run === 0 && !(p.manMark && !inPoss)) {
        const db = hyp(p.x - b.x, p.y - b.y);
        // V17: the back line moves as one unit: a defender far from the ball is slowed less than other
        // players (that made the far full-back lag a few metres behind when the line stepped up).
        // (only with the ball in our half: with the ball far upfield the defenders may still jog back)
        const lineMan = p.pos === 'D' && !inPoss && !marks.has(i) && ballF[p.s] < 0.5;
        // A defender more than 4 m off the line (e.g. a full-back back from an attack) runs to rejoin it.
        const awayFromLine = lineMan && hyp(st.x - p.x, st.y - p.y) > 4;
        if (db > 18) urg = Math.min(urg, overlap || deepMark ? 0.58 : awayFromLine ? 0.58 : lerpN(0.62, lineMan ? 0.5 : 0.4, Math.min(1, (db - 18) / 14)));
      }
      // V17: after losing the ball the players far from it recover at a strong run, not a flat sprint
      // (only those near the ball or behind it need to sprint back).
      if (transition && !inPoss && p.run === 0 && hyp(p.x - b.x, p.y - b.y) > 30) urg = Math.min(urg, p.pos === 'A' ? 0.62 : 0.74);
      // the opposing keeper has the ball: get out of his box and let him play it
      if (!inPoss && carrier && carrier.pos === 'G' && inOwnBox(e, carrier)) {
        const gx = ownGoalX(e, carrier.s), out = gx > W / 2 ? -1 : 1;
        if (Math.abs(st.x - gx) < BOX_D + 3 && Math.abs(st.y - CY) < BOX_HALF + 2) st = { x: gx + out * (BOX_D + 3), y: st.y };
        urg = Math.max(urg, 0.7);
      }
      // V17: smooth movement. The positional target is low-pass filtered (~0.4 s near the ball, ~1 s far
      // from it) so that small target changes (ball rolling, marks/lane updates) do not make a player
      // zig-zag or stop-start. Runs in behind, marking a moving man (no lag allowed there) and big target
      // jumps (> 12 m, e.g. a new phase of play) are followed directly.
      if (!inPoss) p.ls = 0;
      if (p.run > 0 || (!inPoss && marks.has(i)) || p.gt !== e.tick - 1 || hyp(st.x - p.gx, st.y - p.gy) > 12) { p.gx = st.x; p.gy = st.y; }
      else { const db = hyp(p.x - b.x, p.y - b.y), k = transition || db < 15 || (p.pos === 'D' && !inPoss) ? 0.25 : db > 28 ? 0.1 : 0.17; p.gx += (st.x - p.gx) * k; p.gy += (st.y - p.gy) * k; }
      p.gt = e.tick;
      // far from the play there is no need for explosive starts/stops: gentler acceleration (5 m/s²)
      moveTo(e, p, p.gx, p.gy, urg, !transition && p.run === 0 && !overlap && !(p.pos === 'D' && !inPoss) && hyp(p.x - b.x, p.y - b.y) > 25 ? 5 : 8);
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
    const sp = p.pos === 'G' ? 0 : onBreak(e, s) ? 1 : 0.9;
    moveTo(e, p, p.x + dx / n * 6, p.y + dy / n * 6, sp);
    if (p.cd <= 0 || (pressureOn(e, p) > 0.8 && p.cd > 1 && !(e.tick < p.holdTill) && rnd(e) < 0.4)) execute(e, p, decide(e, p));
  }

  // ---------- integrate player positions
  for (const p of e.players) {
    if (p.off) continue;
    p.x = clamp(p.x + p.vx * DT, -2, W + 2); p.y = clamp(p.y + p.vy * DT, -2, H + 2);
  }
  // bodies do not go through each other: players closer than ~0.9 m are pushed apart
  const wl = e.restart?.wall; // V21: the men of a wall stand shoulder to shoulder
  for (let i = 0; i < e.players.length; i++) {
    const p = e.players[i]; if (p.off) continue;
    for (let j = i + 1; j < e.players.length; j++) {
      const q = e.players[j], dx = q.x - p.x; if (dx >= 0.9 || dx <= -0.9 || q.off) continue; // V25: most pairs are far apart
      const dy = q.y - p.y, d = hyp(dx, dy);
      if (d >= 0.9) continue;
      if (wl && d >= 0.6 && wl.some(w => w.i === i) && wl.some(w => w.i === j)) continue;
      const nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0, push = (0.9 - d) / 2;
      // the player with the ball holds his line a little better
      const kp = b.own === i ? 0.4 : b.own === j ? 1.6 : 1;
      p.x -= nx * push * kp; p.y -= ny * push * kp; q.x += nx * push * (2 - kp); q.y += ny * push * (2 - kp);
    }
  }
  const en = [0, 0, 0, 0];
  for (const p of e.players) {
    if (p.off) continue;
    if (p.pos !== 'G') { en[p.s] += p.en; en[2 + p.s]++; }
    const sp = hyp(p.vx, p.vy);
    const ti = (e.tac[p.s].i === 'Alta' ? 1.8 : e.tac[p.s].i === 'Baixa' ? 0.65 : 1) * (e.tac[p.s].tempo === 'Rápido' ? 1.12 : e.tac[p.s].tempo === 'Lento' ? 0.92 : 1);
    p.en = clamp(p.en - DT * (CLOCK / 12) * (0.00022 + 0.00112 * (sp / 8) * (sp / 8)) * ti * (1.25 - 0.45 * p.a.sk), 0.25, 1);
  }
  e.fat = [en[2] ? en[0] / en[2] : 1, en[3] ? en[1] / en[3] : 1]; // V22: average energy of each side's outfield players

  // ---------- ball physics
  if (b.own >= 0) {
    const p = e.players[b.own], sp = hyp(p.vx, p.vy) || 1;
    // FIX (goal not given): a player on the ball (mostly a keeper backing off after a catch) could carry it over a
    // goal line between the posts, into the net on screen, with nothing happening. Keep a carrier in front of the line there.
    if (Math.abs(p.y - CY) < GOAL_HALF + 1) p.x = clamp(p.x, 0.6, W - 0.6);
    b.x = p.x + p.vx / sp * 0.55; b.y = p.y + p.vy / sp * 0.55; b.z = 0; b.vx = p.vx; b.vy = p.vy;
    // FIX: the "carried over a line" check below only ran on the tick the ball was won, so a player could keep
    // dribbling behind the goal line (and shoot from there along the net). Check it on every carrying tick too.
    if (!e.restart && !e.shot) carriedOut(e);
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
    if (e.flight && e.flight.bk != null && (e.flight.t + 0.5) * DT >= e.flight.bd) blockCross(e);
    else if (e.flight && e.flight.kind === 'cross' && e.flight.t >= e.flight.T) aerialDuel(e);
    if (e.shot) resolveShot(e);
    // V17: the aerial duel may already have put the ball out (corner): then nobody plays it. V23: or given it to somebody (the
    // keeper claiming a cross): it was won again in the same tick, which wiped his hold, and the ball left his hands at once
    else if (!e.restart && b.own < 0) {
      // control / interception
      let best = -1, bd = 1e9;
      // FIX (goal not given): a ball that has already crossed a goal line is out of play (a goal between the posts):
      // nobody may control it any more, else a keeper within reach "caught" it behind his line and no goal was given.
      // V17: the same for a ball over a touchline — it is dead and nobody should be blamed for the restart
      const overLine = b.x < 0 || b.x > W || b.y < 0 || b.y > H;
      e.players.forEach((p, i) => {
        if (overLine || p.off || p.down > e.tick || (i === b.lastP && e.lock > e.tick) || (e.flight && e.flight.from === i && e.flight.t < 4)) return;
        const d = hyp(p.x - b.x, p.y - b.y), reach = p.pos === 'G' && inOwnBox(e, p) ? 1.6 : 1.05;
        const headH = b.z > 1.0 && b.z < 2.6;
        if (d > reach || b.z > (p.pos === 'G' && inOwnBox(e, p) ? 2.7 : 2.6)) return;
        let pr = 1;
        const v = hyp(b.vx, b.vy);
        const air = e.flight && e.flight.lofted && e.flight.kind !== 'cross'; // V22: a long ball is a duel when a marker is there
        if (e.flight && e.flight.side !== p.s) pr = (0.2 + 0.45 * p.a.def) * clamp(1.45 - v / 22, 0.3, 1) * (headH ? 0.75 : 1) * (air ? 1.7 : 1);
        else if (e.flight && e.flight.to !== i) pr = 0.6;
        else if (air && nearestOpp(e, p).d < 1.6) pr = 0.6;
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
        if (defHeader && inOwnBox(e, p) && rnd(e) < 0.42) { b.x = p.x; b.y = p.y; cornerOff(e, other(p.s), ownGoalX(e, p.s), p.y); actOut(e, 'header', p, fr, cx, cy, cz, 'corner'); }
        else if (defHeader) { // defensive header / clearance
          const d = dirOf(e, p.s); b.vx = d * (8 + rnd(e) * 8); b.vy = (rnd(e) - 0.5) * 12; b.vz = 4; b.last = p.s; b.lastP = best; e.touch = 'site9'; e.lock = e.tick + LOCK_T; e.flight = null;
          act(e, 'header', p, fr, cx, cy, cx + b.vx * 0.9, cy + b.vy * 0.9, apexOf(cz, 4), hyp(b.vx, b.vy), 'clear');
        } else if (opp && p.pos !== 'G' && fx(e, p.s, p.x) < 0.13 && pressureOn(e, p) > 0.3 && rnd(e) < 0.2) { b.last = p.s; b.lastP = best; cornerOff(e, other(p.s), ownGoalX(e, p.s), p.y); actOut(e, 'block', p, fr, cx, cy, cz, 'corner');   // V24: hurried in front of goal, he puts it behind
        } else if (header) { gainControl(e, p, 'header'); p.wasHeader = true; e._actF = fr; shoot(e, p, false); e._actF = undefined; }
        else {
          const v = hyp(b.vx, b.vy), pres = pressureOn(e, p);
          const miss = p.pos === 'G' ? 0.02 : clamp((v - 9) / 40 + pres * 0.12, 0, 0.4) * (1.25 - p.a.sk) * (b.z > 0.6 ? 1.4 : 1);
          if (rnd(e) < miss) { // heavy first touch: ball bounces away
            let ang = Math.atan2(b.vy, b.vx) + (rnd(e) - 0.5) * 2.2; const sp = 3 + rnd(e) * 4;
            if (inOwnBox(e, p)) ang = (ownGoalX(e, p.s) > W / 2 ? Math.PI : 0) + (rnd(e) - 0.5) * 2.4; // never back into his own net
            b.vx = Math.cos(ang) * sp; b.vy = Math.sin(ang) * sp; b.vz = 0; b.last = p.s; b.lastP = best; e.touch = 'site10'; e.flight = null; dbg(e, 'miscontrol');
            act(e, opp ? 'int' : 'ctrl', p, fr, cx, cy, cx + b.vx * 0.6, cy + b.vy * 0.6, cz, sp, 'heavy');
          } else { act(e, opp ? 'int' : 'ctrl', p, fr, cx, cy, p.x, p.y, cz, v, p.pos === 'G' && opp ? 'gk' : 0); gainControl(e, p); if (p.pos === 'G' && opp && inOwnBox(e, p)) keeperHold(e, p, 0); }
        }
      }
    }
    // out of play
    if (!e.restart && !e.shot && e.ball.own < 0) checkOut(e);
    else if (!e.restart && !e.shot && e.ball.own >= 0) {
      carriedOut(e);
    }
  }

  // ---------- pending injury: reported to the live layer
  if (e.pendingInjury !== undefined && e.pendingInjury !== null) {
    const p = e.players[e.pendingInjury]; e.pendingInjury = null;
    if (p && !p.off) { p.inj = true; e.injuryNow = p.id; refOf(e); e.stop[e.half - 1] += 60; }
  }

  if (e.dbg) { if (e.restart) dbg(e, 't_dead'); else { dbg(e, 't_live'); const cf = carrier ? fx(e, carrier.s, b.x) : -1; if (cf > 0.66) { dbg(e, 't_f3'); dbg(e, 's' + carrier.s + '_f3'); } if (cf > 0.84 && Math.abs(b.y - CY) < BOX_HALF) { dbg(e, 't_box'); dbg(e, 's' + carrier.s + '_box'); } if (!carrier && !e.flight) dbg(e, 't_loose'); if (e.flight) dbg(e, 't_flight'); } if (e.restart) dbg(e, 'rs_' + e.restart.type, 1 / 10); }
  // ---------- stats sampled per tick
  const col = clamp(Math.floor((e.half === 1 ? b.x : W - b.x) / W * 12), 0, 11), row = clamp(Math.floor((e.half === 1 ? b.y : H - b.y) / H * 8), 0, 7);
  m.heatmap[row * 12 + col]++;
  const tot = e.ticksPoss[0] + e.ticksPoss[1];
  if (tot) { m.possession.home = Math.round(e.ticksPoss[0] / tot * 100); m.possession.away = 100 - m.possession.home; }
}

// V15: a player running with the ball over a line has taken it out of play
// V22 game state: what the score and the clock ask of each side in the last half hour (e.gs[s], -1..1). A side that
// is losing pushes on (block higher, quicker and riskier play, more runs), a side that is winning sits a little
// deeper and takes its time; level late on, the clearly better eleven goes for it, and in a cup tie the weaker one
// settles for penalties. A side with fewer men on the pitch drops deeper. Tactics still set the base behaviour.
function gameState(e, m) {
  const late = clamp((e.clock / 60 - 60) / 20, 0, 1), n = [0, 0];
  for (const p of e.players) if (!p.off) n[p.s]++;
  for (const s of [0, 1]) {
    const diff = s === 0 ? m.hg - m.ag : m.ag - m.hg, k = strK(e, s);
    let g = diff < 0 ? late * (diff <= -3 ? 0.35 : 1) : diff > 0 ? -late * (diff === 1 ? 0.7 : 0.4) : k > 1.04 ? 0.4 * late : m.cup && k < 0.96 ? -0.4 * late : 0;
    g -= 0.35 * clamp(n[other(s)] - n[s], -1, 2);
    e.gs[s] = clamp(g, -1, 1);
  }
}

function carriedOut(e) {
  const b = e.ball;
  if (b.y < -0.4 || b.y > H + 0.4 || ((b.x < -0.4 || b.x > W + 0.4) && Math.abs(b.y - CY) > GOAL_HALF)) {
    const p = e.players[b.own]; b.last = p.s; b.lastP = b.own; b.own = -1; checkOut(e);
  }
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
  e.players[idx] = fresh; refOf(e); e.stop[e.half - 1] += 30;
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
  for (const p of e.players) { if (p.off && !(p.offT && e.tick - p.offT < FK_SENT)) out.push(-99, -99); else out.push(Math.round(p.x * 10), Math.round(p.y * 10)); }
  return out;
}
function roster(e) { return e.players.map(p => ({ id: p.id, s: p.s, n: p.num, pos: p.pos, nm: p.nm, off: p.off, inj: p.inj, yc: p.yc })); }
function energies(e) { return Object.fromEntries(e.players.map(p => [p.id, Math.round(p.en * 100)])); }

module.exports = { ACT_FIELDS, drainActions, dangerous, MAX_EXTRA, minuteLabel, create, tick, halfTime, substitute, setTactics, frame, roster, energies, TICKS_PER_MIN, DT, CLOCK, W, H, F, baseXG };
