'use strict';
// The server owns every ball event, score, lineup and match clock.
// V13: each match is a real 2D simulation (server/engine.js). The browser
// receives compact position frames and draws exactly what the engine did.
const core = require('./core');
const engine = require('./engine');
const features = require('./features');
const tactics = require('./tactics');
const social = require('./social');
const ratings = require('./ratings');
const summary = require('./summary');
const scouting = require('./scouting');

const id = () => core.id();
const clamp = core.clamp;
const SIDE = { home: 0, away: 1 };
const memberTeam = (w, tid) => w.members.some(m => m.clubId === tid);
// Playback speed: 1 = one simulated second per real second. 90 minutes = 270 simulated seconds.
const speed = () => clamp(Number(process.env.MATCH_SPEED || 3), 0.25, 100);
const TICK_HZ = 1 / engine.DT; // 10 engine ticks per simulated second
// Quick mode: the whole round is played in ~15 s, without half-time or injury pauses.
const QUICK_SPEED = 26;
// V14: each world chooses how fast the matches are shown (cinema is best to enjoy the 3D view).
const MAX_SPEED = 4;   // V24: it was 6x: players crossed the screen at 150 km/h (94 mph)
const SPEEDS = { cinema: 1.5, rapido: MAX_SPEED };
// MATCH_SPEED (environment) overrides the world option: used by the automatic tests and by advanced setups.
// V14.1: the speed is a number chosen with a slider (0.5x to 4x; careers saved with more play at 4x), and it can change during the match.
const speedFor = w => w?.quick ? QUICK_SPEED : process.env.MATCH_SPEED ? speed() : Math.min(MAX_SPEED, Number(w?.options?.speedX) || SPEEDS[w?.options?.speed] || 2);
const FRAME_KEEP = 900;

// In-memory frame buffers (never written to disk).
const frameStore = new Map();
function store(mid) { let s = frameStore.get(mid); if (!s) { s = { frames: [], acts: [] }; frameStore.set(mid, s); } if (!s.acts) s.acts = []; return s; }

function clubForSide(w, m, side) { return core.club(w, m[side]); }
function opponent(side) { return side === 'home' ? 'away' : 'home'; }
function humans(w, m) { return ['home', 'away'].filter(s => memberTeam(w, m[s])); }
function lineupPlayers(t, ids) { return ids.map(pid => t.players.find(p => p.id === pid)).filter(Boolean); }

// V21: injured or suspended (sent off in the club's last match)
const unavailable = p => (p.injury || 0) > 0 || (p.susp || 0) > 0;
function botLineup(t) {
  // AI clubs leave injured and suspended players out when possible.
  tactics.applyStyle(t);   // V25: the club's own style, formation included
  const counts = core.FORMATIONS[t.formation] || core.FORMATIONS['4-4-2'];
  const out = [];
  ['G', 'D', 'M', 'A'].forEach((pos, i) => {
    const ps = t.players.filter(p => p.pos === pos).sort((a, b) => unavailable(a) - unavailable(b) || b.skill - a.skill);
    out.push(...ps.slice(0, counts[i]).map(p => p.id));
  });
  if (out.length === 11) t.lineup = out;
}
/**
 * V21: the eleven a club really starts with. A coach's saved line-up is not touched, but a suspended player never
 * plays and an injured one only when nobody fit can take his place (same position first; for a suspended outfield
 * player, anyone fit who is not a keeper). AI clubs short in one line go through the same rule.
 */
function matchLineup(w, t, swaps) {
  const plan = kickoffPlan(t);
  for (const x of plan.swaps) {
    if (!x.inId) continue;
    if (memberTeam(w, t.id)) core.log(w, `${x.why === 'susp' ? '🟥' : '🚑'} ${t.name}: ${x.outName} está ${x.why === 'susp' ? 'castigado' : 'lesionado'} e não joga; entra ${x.inName} no onze.`);
  }
  swaps?.push(...plan.swaps);
  return plan.ids;
}
/**
 * V22: the same rule without side effects, so the coach can be told before the match (home screen, tactics) and at
 * kick-off (match page) who is swapped and why. `inId` is null when nobody can take the place (the starter plays).
 */
function kickoffPlan(t) {
  const ids = [...(t.lineup || [])], swaps = [];
  for (const [i, pid] of ids.entries()) {
    const p = t.players.find(x => x.id === pid); if (!p || !unavailable(p)) continue;
    const bench = t.players.filter(q => !ids.includes(q.id) && !unavailable(q)).sort((a, b) => b.skill - a.skill);
    const sub = bench.find(q => q.pos === p.pos) || (p.susp > 0 && p.pos !== 'G' ? bench.find(q => q.pos !== 'G') : null);
    swaps.push({ outId: p.id, outName: p.name, why: p.susp > 0 ? 'susp' : 'injury', inId: sub?.id || null, inName: sub?.name || null, samePos: !!sub && sub.pos === p.pos });
    if (sub) ids[i] = sub.id;
  }
  return { ids, swaps };
}
/** V22: "trocar pelo melhor disponível" — the swaps of the same position go into the saved eleven (tactic spots follow). */
function fixLineup(w, t) {
  const done = [];
  for (const x of kickoffPlan(t).swaps) {
    if (!x.inId || !x.samePos) continue;
    t.lineup[t.lineup.indexOf(x.outId)] = x.inId;
    if (t.instructions?.[x.outId]) { t.instructions[x.inId] = t.instructions[x.outId]; delete t.instructions[x.outId]; }
    for (const k of Object.keys(t.tactics?.setp || {})) if (t.tactics.setp[k] === x.outId) delete t.tactics.setp[k];
    done.push(x);
  }
  if (!done.length) throw Error('Não há suplente disponível da mesma posição. Muda a formação ou o onze na Tática.');
  return done;
}

function newEngine(w, m) {
  const a = core.club(w, m.home), b = core.club(w, m.away);
  const teams = [a, b].map((t, i) => { const ids = m.lineups[i ? 'away' : 'home']; if (!t.tactics && !memberTeam(w, t.id)) tactics.applyStyle(t, t.formation); return { formation: t.formation, mentality: t.mentality, intensity: t.intensity, tactics: t.tactics, instructions: t.instructions, spirit: features.spirit(t, ids), players: lineupPlayers(t, ids) }; });
  m.derby = social.derbyOf(w, a, b);
  if (m.derby) teams[0].derby = teams[1].derby = true;
  const seed = (parseInt(String(m.id).slice(0, 8), 16) ^ (Date.now() & 0xffffffff)) >>> 0;
  const e = engine.create(teams, seed);
  e.teamNames = [a.name, b.name];
  e.wall = Date.now();
  e.shown = scouting.shown(teams);   // V25: what both sides show at kick-off, for the opponent reports of the next rounds
  return e;
}

function openRound(w) {
  if (w.stage === 'live') throw Error('A jornada já está a decorrer.');
  // V21: injuries are counted down when a round ends (round.recover), so "1 jornada" means one match missed
  core.ensureSquads(w);
  for (const t of w.clubs) if (!memberTeam(w, t.id)) botLineup(t);
  const matches = [];
  // V13: a cup round (Taça Nacional / Taça da Liga) replaces the league round when one is queued
  const cupRound = features.cupFixtures(w);
  const list = cupRound ? cupRound.pairs.map(p => ({ ...p, div: 0 })) : [0, 1, 2, 3].flatMap(d => (w.fixtures[d]?.[w.round] || []).map(f => ({ ...f, div: d + 1 })));
  for (const f of list) {
    const a = core.club(w, f.home), b = core.club(w, f.away);
    const m = {
      id: id(), division: f.div, cup: cupRound ? cupRound.cup.key : null, cupName: cupRound ? cupRound.cup.name : null, cupStage: cupRound ? cupRound.cup.draw.stage : null, home: a.id, away: b.id, minute: 0, phase: 'first', hg: 0, ag: 0,
      events: [{ minute: 0, type: 'whistle', text: 'Tudo pronto para o início da partida.' }],
      shots: { home: 0, away: 0 }, shotsOnTarget: { home: 0, away: 0 }, passes: { home: 0, away: 0 }, accuratePasses: { home: 0, away: 0 },
      xg: { home: 0, away: 0 }, possession: { home: 50, away: 50 }, substitutions: { home: 0, away: 0 },
      corners: { home: 0, away: 0 }, fouls: { home: 0, away: 0 }, offsides: { home: 0, away: 0 },
      halfReady: { home: false, away: false }, halfDeadline: null, pauseDeadline: null, pausedSide: null,
      swaps: { home: [], away: [] },   // V22: starters replaced at kick-off (injured or suspended), shown to the coach
      lineups: null, injured: [], subbedOut: [], decisions: {},
      ballSide: 'home', ballX: 50, ballY: 50, lastActorId: null, lastAction: 'kickoff', motion: null, heatmap: Array(96).fill(0)
    };
    m.lineups = { home: matchLineup(w, a, m.swaps.home), away: matchLineup(w, b, m.swaps.away) };
    for (const side of ['home', 'away']) for (const x of m.swaps[side]) if (x.inId && memberTeam(w, m[side])) m.events.push({ minute: 0, tick: 0, type: 'sub', side, playerId: null, text: `${x.outName} está ${x.why === 'susp' ? 'castigado' : 'lesionado'} e não joga: ${x.inName} entra no onze do ${core.club(w, m[side]).name}.` });
    m.eng = newEngine(w, m);
    if (m.derby) m.events.push({ minute: 0, tick: 0, type: 'whistle', text: m.derby === 'Dérbi' ? `🔥 Dérbi! ${a.name} contra ${b.name}: estádio a ferver.` : `⚔ Duelo de treinadores: ${a.name} contra ${b.name}.` });
    matches.push(m);
  }
  w.live = { startedAt: Date.now(), matches, speed: speedFor(w), quick: !!w.quick, cup: cupRound ? cupRound.cup.key : null, cupName: cupRound ? cupRound.cup.name : null, cupStage: cupRound ? cupRound.cup.draw.stage : null };
  w.stage = 'live'; w.deadline = null;
  for (const mm of w.members) mm.ready = false;
  core.log(w, cupRound ? `${cupRound.cup.name} — ${cupRound.cup.draw.stage}: ${matches.length} jogos em 2D.` : `A jornada ${w.round + 1} começou: ${matches.length} partidas 2D em simultâneo.`);
  return matches;
}

function add(m, type, text, side, player) {
  const minute = m.eng && (m.phase === 'first' || m.phase === 'second' || m.phase === 'injury') ? engine.minuteLabel(m.eng) : m.minute;
  m.events.push({ minute, tick: m.eng?.tick, type, text, side, playerId: player?.id || null, res: type === 'injury' ? 'injury' : undefined });
  summary.onEvent(m, m.events.at(-1));   // V25: changes and injuries for the end-of-match summary
  if (m.events.length > 80) m.events.shift();
}

function ensureEliteState(w, m) {
  // Backwards compatible with older saves (V12.x matches already in progress).
  for (const key of ['shotsOnTarget', 'passes', 'accuratePasses', 'xg', 'corners', 'fouls', 'offsides', 'shots', 'possession', 'substitutions']) {
    if (!m[key] || typeof m[key] !== 'object') m[key] = { home: 0, away: 0 };
    for (const side of ['home', 'away']) if (!Number.isFinite(Number(m[key][side]))) m[key][side] = 0;
  }
  if (!Array.isArray(m.heatmap) || m.heatmap.length !== 96) m.heatmap = Array(96).fill(0);
  if (!Array.isArray(m.subbedOut)) m.subbedOut = [];
  if (!Array.isArray(m.injured)) m.injured = [];
  if (!m.lastAction) m.lastAction = 'pass';
  if (!m.eng || m.eng.v !== 13) {
    m.eng = newEngine(w, m);
    if (m.minute >= 45 && m.phase !== 'first') engine.halfTime(m.eng);
    m.eng.clock = Math.max(m.eng.clock, m.minute * 60);
  }
}

function setEngineMeta(e, m) { Object.defineProperty(e, 'm', { value: m, writable: true, enumerable: false, configurable: true }); }

/** Advance a match by one engine tick; returns true when something visible to the UI changed. */
function runTick(w, m, now) {
  const e = m.eng;
  setEngineMeta(e, m);
  const before = m.events.length + ':' + m.hg + ':' + m.ag + ':' + m.minute;
  const lastEv = m.events[m.events.length - 1];
  engine.tick(e, m);
  if (e.restart && m.pendingSubs?.length) flushSubs(w, m); // ball out of play: make the changes now
  const fr = engine.frame(e);
  store(m.id).frames.push(fr);
  // V16: the ball actions of this tick (kick, touch, save, tackle…), kept next to the frames and keyed by tick
  const acts = engine.drainActions(e);
  if (acts.length) { const sa = store(m.id).acts; for (const a of acts) sa.push(a); const ros = engine.roster(e); ratings.feed(m, acts, ros); summary.feed(m, acts, ros); }
  social.feed(w, m, fr);
  for (let k = m.events.lastIndexOf(lastEv) + 1; k < m.events.length; k++) {
    const ev = m.events[k];
    if (ev.type === 'goal') social.capture(w, m, ev, store(m.id).frames, engine.roster(e));
    ratings.onEvent(m, ev, engine.roster(e)); summary.onEvent(m, ev);
    // V14.4: per-player goals and shots for the live player list (the commentary keeps only the last 80 lines)
    if (ev.playerId && (ev.type === 'goal' || ev.type === 'shot' || ev.type === 'penalty-miss')) {
      const ps = (m.pstats ||= {}), r = (ps[ev.playerId] ||= { g: 0, sh: 0 });
      r.sh++;
      if (ev.type === 'goal' && ev.scorerId !== null) r.g++;
    }
  }
  const fs = store(m.id).frames; if (fs.length > FRAME_KEEP) fs.splice(0, fs.length - FRAME_KEEP);
  { const sa = store(m.id).acts, t0 = fs[0]?.[0] ?? 0; let k = 0; while (k < sa.length && sa[k][0] < t0) k++; if (k) sa.splice(0, k); }
  const half = e.half;
  m.minute = Math.min(half === 1 ? 45 : 90, Math.floor(e.clock / 60));
  // compat fields for older clients / tests
  const b = e.ball, carrier = b.own >= 0 ? e.players[b.own] : null;
  const toPct = (v, max) => clamp(Math.round(v / max * 1000) / 10, 0, 100);
  m.ballX = toPct(b.x, engine.W); m.ballY = toPct(b.y, engine.H); m.ballSide = e.poss === 0 ? 'home' : 'away';
  m.lastActorId = carrier?.id || null;
  m.motion = { minute: m.minute, side: m.ballSide, actorId: m.lastActorId, kind: m.lastAction, fromX: m.ballX, fromY: m.ballY, toX: m.ballX, toY: m.ballY };
  const last = m.events.at(-1); if (last) m.lastAction = last.type;
  // injuries reported by the engine
  if (e.injuryNow) {
    const pid = e.injuryNow; e.injuryNow = null;
    const side = e.players.find(p => p.id === pid)?.s === 0 ? 'home' : 'away';
    const t = clubForSide(w, m, side), hurt = t.players.find(p => p.id === pid);
    if (hurt && !m.injured.includes(pid)) {
      hurt.injury = Math.max(hurt.injury || 0, 1 + Math.floor(Math.random() * 2));
      m.injured.push(pid);
      add(m, 'injury', `Lesão de ${hurt.name}. É possível substituí-lo.`, side, hurt);
      if (memberTeam(w, m[side]) && m.substitutions[side] < 3 && !w.quick) {
        m.phase = 'injury'; m.pausedSide = side; m.pauseDeadline = now + Math.max(500, Number(process.env.MATCH_INJURY_WAIT_MS || 30000)); flushSubs(w, m);
      } else if (!memberTeam(w, m[side]) || w.quick) { if (!botReplace(w, m, side, pid)) autoInjurySub(w, m, side); }
    }
  }
  // AI coaching for clubs without a human coach
  if (m.minute !== Number(before.split(':')[3])) botCoach(w, m);
  if (half === 1 && e.clock >= 2700 && m.phase === 'first' && (!engine.dangerous(e) || e.clock >= 2700 + engine.MAX_EXTRA)) {
    m.minute = 45; m.phase = 'halftime';
    m.halfReady = { home: !memberTeam(w, m.home), away: !memberTeam(w, m.away) };
    m.halfDeadline = now + Math.max(500, Number(process.env.MATCH_HALF_WAIT_MS || (w.type === 'local' ? 40000 : 60000)));
    m.lastAction = 'halftime'; add(m, 'whistle', `INTERVALO — ${m.hg}–${m.ag}.`);
    engine.halfTime(e);
    flushSubs(w, m);
    store(m.id).frames.push(engine.frame(e));
    if (humans(w, m).length === 0 || w.quick) { m.phase = 'second'; m.halfDeadline = null; add(m, 'whistle', 'Começou a segunda parte!'); }
  }
  if (half === 2 && e.clock >= 5400 && m.phase !== 'finished' && (!engine.dangerous(e) || e.clock >= 5400 + engine.MAX_EXTRA)) {
    m.minute = 90; m.phase = 'finished'; m.lastAction = 'finished';
    add(m, 'whistle', `Final da partida — ${m.hg}–${m.ag}.`);
    if (m.cup && m.hg === m.ag) penaltyShootout(w, m);
    recordForm(w, m);
    restoreTactics(w, m);
  }
  return before !== m.events.length + ':' + m.hg + ':' + m.ag + ':' + m.minute;
}

/** V16: each player keeps his last 5 match ratings (with goals and assists) for the profile's form chart. */
function recordForm(w, m) {
  for (const side of ['home', 'away']) {
    const t = clubForSide(w, m, side); if (!t) continue;
    const ids = new Set([...(m.lineups?.[side] || []), ...(m.subbedOut || [])]);
    for (const p of t.players) {
      if (!ids.has(p.id) || m.rt?.[p.id] === undefined) continue;
      const g = m.events.filter(e => e.type === 'goal' && e.scorerId === p.id).length, a = m.events.filter(e => e.type === 'goal' && e.assistId === p.id).length;
      p.form = [...(p.form || []), { r: m.rt[p.id], g, a }].slice(-5);
    }
  }
}

/** Cup ties level after 90 minutes are decided on penalties. */
function penaltyShootout(w, m) {
  const takers = side => { const t = clubForSide(w, m, side), off = new Set(m.eng?.players.filter(p => p.off).map(p => p.id) || []); return m.lineups[side].map(id => t.players.find(p => p.id === id)).filter(p => p && !off.has(p.id)).sort((a, b) => (b.stats?.shot || b.skill) - (a.stats?.shot || a.skill)); };
  const keeper = side => takers(side).find(p => p.pos === 'G');
  const H = takers('home'), A = takers('away'), kH = keeper('home'), kA = keeper('away');
  const pens = { home: 0, away: 0 };
  const kick = (p, k) => Math.random() < clamp(0.74 + ((p.stats?.shot || p.skill) - 30) * 0.004 - ((k?.stats?.keeping || 25) - 30) * 0.004, 0.55, 0.92);
  let i = 0;
  for (; i < 5; i++) { // best of five, stopping as soon as it is decided
    if (kick(H[i % H.length], kA)) pens.home++;
    if (pens.home > pens.away + (5 - i) || pens.away > pens.home + (4 - i)) break;
    if (kick(A[i % A.length], kH)) pens.away++;
    if (pens.home > pens.away + (4 - i) || pens.away > pens.home + (4 - i)) break;
  }
  for (i = 5; pens.home === pens.away && i < 40; i++) { // sudden death
    if (kick(H[i % H.length], kA)) pens.home++;
    if (kick(A[i % A.length], kH)) pens.away++;
  }
  m.pens = pens;
  const winner = core.club(w, pens.home > pens.away ? m.home : m.away);
  add(m, 'whistle', `Desempate por penáltis: ${pens.home}–${pens.away}. Passa o ${winner.name}!`);
}

function autoInjurySub(w, m, side) {
  if (m.substitutions[side] >= 3) return false;
  const t = clubForSide(w, m, side), lineup = m.lineups[side];
  const outId = (m.injured || []).find(id => lineup.includes(id) && !m.eng?.players.find(p => p.id === id)?.off);
  if (!outId || (m.pendingSubs || []).some(x => x.outId === outId)) return false;
  const out = t.players.find(p => p.id === outId);
  const free = t.players.filter(p => !lineup.includes(p.id) && !unavailable(p) && !(m.subbedOut || []).includes(p.id) && !(m.pendingSubs || []).some(x => x.inId === p.id));
  const keeperOk = p => out.pos === 'G' || p.pos !== 'G';   // a keeper only comes on for a keeper
  const pick = free.filter(p => p.pos === out.pos).sort((a, b) => b.skill - a.skill)[0] || free.filter(keeperOk).sort((a, b) => b.skill - a.skill)[0];
  if (!pick) return false;
  doSub(w, m, side, outId, pick.id);
  if (pick.pos !== out.pos) add(m, 'tactics', `${pick.name} entra fora da posição para o lugar de ${out.name}.`, side, pick);
  return true;
}

function botReplace(w, m, side, outId) {
  const pend = (m.pendingSubs || []).filter(x => x.side === side);
  if (m.substitutions[side] + pend.length >= 3 || pend.some(x => x.outId === outId)) return false;
  const t = clubForSide(w, m, side), out = t.players.find(p => p.id === outId);
  const ep = m.eng.players.find(p => p.id === outId);
  if (!out || !ep || ep.off) return false;
  const replacement = t.players.filter(p => p.pos === out.pos && !m.lineups[side].includes(p.id) && !unavailable(p) && !m.subbedOut.includes(p.id) && !pend.some(x => x.inId === p.id)).sort((a, b) => b.skill - a.skill)[0];
  if (!replacement) return false;
  try { applySub(w, m, side, outId, replacement.id); } catch { return false; }
  return true;
}

function botCoach(w, m) {
  for (const side of ['home', 'away']) {
    // plan B (human coaches set it before the match; it switches on by itself)
    const pb = tactics.checkPlanB(clubForSide(w, m, side), m, side);
    if (pb) { engine.setTactics(m.eng, SIDE[side], pb); add(m, 'tactics', `Plano B ativado: ${pb.m.toLowerCase()}, ritmo ${pb.tempo.toLowerCase()}, passe ${pb.pass.toLowerCase()}.`, side); }
    if (memberTeam(w, m[side])) continue;
    const e = m.eng, s = SIDE[side];
    // substitutions for tired or injured players from minute 58
    if (m.minute >= 58 && m.minute % 4 === 0 && m.substitutions[side] < 3) {
      const waiting = new Set((m.pendingSubs || []).filter(x => x.side === side).map(x => x.outId));
      const mine = e.players.filter(p => p.s === s && !p.off && p.pos !== 'G' && !waiting.has(p.id));
      // injured or worn out first; from minute 60 also fresh legs for the most tired (like a real bench)
      const used = m.substitutions[side] + waiting.size;
      const plan = m.minute >= 75 ? 3 : m.minute >= 66 ? 2 : 1;
      const tired = mine.filter(p => p.inj || p.en < 0.66).sort((a, b) => a.en - b.en)[0]
        || (m.minute >= 60 && used < plan ? mine.filter(p => p.en < 0.86).sort((a, b) => a.en - b.en)[0] : null);
      if (tired) botReplace(w, m, side, tired.id);
    }
    // tactical reaction late in the game (match-local, the club settings are not changed)
    const diff = side === 'home' ? m.hg - m.ag : m.ag - m.hg;
    if (m.minute === 68 && diff < 0) engine.setTactics(e, s, 'Atacar', 'Alta');
    if (m.minute === 80 && diff > 0) engine.setTactics(e, s, 'Defender', 'Normal');
  }
}

// Substitutions wait for the ball to go out of play (or a stoppage) before the change happens on the pitch.
function applySub(w, m, side, outId, inId) {
  const t = clubForSide(w, m, side);
  const pend = (m.pendingSubs ||= []);
  if (m.substitutions[side] + pend.filter(x => x.side === side).length >= 3) throw Error('Só são permitidas três substituições por equipa.');
  if (pend.some(x => x.outId === outId || x.inId === inId)) throw Error('Esse jogador já está numa substituição à espera.');
  if (!m.lineups[side].includes(outId)) throw Error('O jogador a sair não está em campo.');
  const exiting = t.players.find(p => p.id === outId), incoming = t.players.find(p => p.id === inId);
  if (!incoming || m.lineups[side].includes(inId) || !exiting) throw Error('Suplente inválido.');
  if (incoming.pos !== exiting.pos) throw Error('Escolhe um suplente da mesma posição.');
  if ((incoming.injury || 0) > 0) throw Error('Este suplente está lesionado.');
  if ((incoming.susp || 0) > 0) throw Error('Este suplente está castigado e não pode jogar.');
  if ((m.subbedOut || []).includes(inId)) throw Error('Esse jogador já foi substituído neste jogo.');
  const ep = m.eng?.players.find(p => p.id === outId);
  if (ep?.off) throw Error('Um jogador expulso não pode ser substituído.');
  const ballLive = m.eng && (m.phase === 'first' || m.phase === 'second') && !m.eng.restart;
  if (ballLive) {
    pend.push({ side, outId, inId });
    add(m, 'subwait', `${t.name}: ${incoming.name} está pronto para entrar para o lugar de ${exiting.name}. A troca faz-se quando a bola sair.`, side, incoming);
    return { pending: true };
  }
  doSub(w, m, side, outId, inId);
  return { pending: false };
}
function doSub(w, m, side, outId, inId) {
  const t = clubForSide(w, m, side);
  const exiting = t.players.find(p => p.id === outId), incoming = t.players.find(p => p.id === inId);
  if (!exiting || !incoming || !m.lineups[side].includes(outId) || m.eng?.players.find(p => p.id === outId)?.off) return false;
  m.lineups[side][m.lineups[side].indexOf(outId)] = inId; m.substitutions[side]++;
  (m.subbedOut ||= []).push(outId);
  if (m.eng) engine.substitute(m.eng, SIDE[side], outId, incoming);
  add(m, 'sub', `Substituição no ${t.name}: sai ${exiting.name}, entra ${incoming.name}.`, side, incoming);
  if (m.phase === 'injury' && m.pausedSide === side && m.injured.includes(outId)) { m.phase = m.eng?.half === 2 ? 'second' : 'first'; m.pauseDeadline = null; m.pausedSide = null; if (m.eng) m.eng.wall = Date.now(); }
  return true;
}
function flushSubs(w, m) {
  if (!m.pendingSubs?.length) return;
  const list = m.pendingSubs; m.pendingSubs = [];
  for (const x of list) doSub(w, m, x.side, x.outId, x.inId);
}

function halfContinue(w, m, side) {
  if (m.phase !== 'halftime') throw Error('Não estamos no intervalo.');
  m.halfReady[side] = true;
  if (humans(w, m).every(s => m.halfReady[s])) { m.phase = 'second'; m.halfDeadline = null; if (m.eng) m.eng.wall = Date.now(); add(m, 'whistle', 'Começou a segunda parte!'); }
}

function restoreTactics(w, m) {
  for (const [side, snap] of Object.entries(m.tacSnap || {})) {
    const t = clubForSide(w, m, side); if (!t || !snap) continue;
    t.mentality = snap.mentality; t.intensity = snap.intensity; t.tactics = snap.tactics;
  }
  m.tacSnap = null;
}

function tacticalChange(w, m, side, { mentality, intensity, line, tempo, width, pass, trap }) {
  const t = clubForSide(w, m, side);
  if (!['Defender', 'Normal', 'Atacar'].includes(mentality) || !['Baixa', 'Normal', 'Alta'].includes(intensity)) throw Error('Tática inválida.');
  if (!['halftime', 'first', 'second', 'injury'].includes(m.phase)) throw Error('A partida terminou.');
  // V19: touchline changes last only for this match — keep what the manager set before kick-off and put it back at full time
  m.tacSnap = m.tacSnap || {};
  if (!m.tacSnap[side]) m.tacSnap[side] = { mentality: t.mentality, intensity: t.intensity, tactics: JSON.parse(JSON.stringify(t.tactics || {})) };
  t.mentality = mentality; t.intensity = intensity;
  const extra = {};
  if (tactics.OPTIONS.line.includes(line)) extra.line = line;
  if (tactics.OPTIONS.tempo.includes(tempo)) extra.tempo = tempo;
  if (tactics.OPTIONS.width.includes(width)) extra.width = width;
  if (tactics.OPTIONS.pass.includes(pass)) extra.pass = pass;
  if (trap !== undefined) extra.trap = !!trap;
  t.tactics = { ...(t.tactics || {}), ...extra };
  if (m.eng) engine.setTactics(m.eng, SIDE[side], { m: mentality, i: intensity, ...extra });
  add(m, 'tactics', `Alteração tática: ${mentality.toLowerCase()}, intensidade ${intensity.toLowerCase()}${extra.tempo ? ', ritmo ' + extra.tempo.toLowerCase() : ''}${extra.line ? ', linha ' + extra.line.toLowerCase() : ''}.`, side);
}

function handlePauses(m, now, w) {
  if (m.phase === 'halftime') {
    if (m.halfDeadline && now >= m.halfDeadline) { m.phase = 'second'; m.halfDeadline = null; if (m.eng) m.eng.wall = now; add(m, 'whistle', 'Começou a segunda parte (tempo limite).'); return true; }
    return false;
  }
  if (m.phase === 'injury') {
    if (m.pauseDeadline && now >= m.pauseDeadline) {
      // V16: the coach did not react in time — the injured player is replaced automatically
      // (someone from the same position; if there is nobody, any fit substitute)
      if (w && m.pausedSide) autoInjurySub(w, m, m.pausedSide);
      m.phase = m.eng?.half === 2 ? 'second' : 'first'; m.pauseDeadline = null; m.pausedSide = null; if (m.eng) m.eng.wall = now; add(m, 'whistle', 'A partida recomeçou após a assistência médica.'); return true; }
    return false;
  }
  return null;
}

/** Play exactly one game minute (used by tests and tools). */
function stepMatch(w, m, now = Date.now()) {
  if (m.phase === 'finished') return false;
  ensureEliteState(w, m);
  const paused = handlePauses(m, now, w);
  if (paused !== null) return paused;
  // allow external clock jumps (tests set m.minute directly)
  const e = m.eng;
  if (m.minute >= 45 && e.half === 1 && m.phase !== 'first') { engine.halfTime(e); }
  if (m.minute * 60 > e.clock) e.clock = m.minute * 60;
  const start = m.minute;
  // past 45'/90' the referee may wait for a dangerous move to finish: keep playing until he blows
  const overtime = () => (m.phase === 'first' && e.clock >= 2700) || (m.phase === 'second' && e.clock >= 5400);
  for (let i = 0; i < engine.TICKS_PER_MIN * 8 && (m.minute === start || overtime()) && (m.phase === 'first' || m.phase === 'second'); i++) runTick(w, m, now);
  return true;
}

/** Real-time loop: advances each match according to wall-clock time. */
function tick(w, now = Date.now()) {
  if (w.stage !== 'live' || !w.live) return { changed: false, completed: false };
  let changed = false;
  const rate = TICK_HZ * speedFor(w) / 1000;
  // V14.4: the referee waits a moment before the first whistle, so the 3D has time to load and nobody misses the kick-off
  const hold = !w.quick && now < (w.live.startedAt || 0) + Number(process.env.MATCH_KICKOFF_HOLD_MS ?? 3000);
  for (const m of w.live.matches) {
    if (m.phase === 'finished') continue;
    if (hold && !w.live.skip) { if (m.eng) m.eng.wall = now; continue; }
    ensureEliteState(w, m);
    const e = m.eng;
    const paused = handlePauses(m, now, w);
    if (paused !== null) { e.wall = now; changed = paused || changed; continue; }
    const due = (now - (e.wall || now)) * rate + (e.acc || 0);
    let n = Math.floor(due); e.acc = due - n; e.wall = now;
    if (n > 60) { n = 60; e.acc = 0; }
    for (let i = 0; i < n && (m.phase === 'first' || m.phase === 'second'); i++) changed = runTick(w, m, now) || changed;
  }
  if (w.live.skip) changed = fastForward(w, now) || changed;
  // V23: the picture runs ~2 s behind the engine (more after a replay): the round closed while the coach was still
  // watching the last seconds of his match. It waits for the final whistle, and longer for a late goal and its replay
  const HOLD = w.quick || w.live.skip ? 0 : Number(process.env.MATCH_END_HOLD_MS ?? 6000);
  for (const m of w.live.matches) if (m.phase === 'finished' && !m.doneAt) m.doneAt = now;
  const mine = w.live.matches.filter(m => humans(w, m).length), seen = mine.length ? mine : w.live.matches;
  const late = m => m.eng && m.events.some(e => e.type === 'goal' && e.tick > m.eng.tick - 12 * TICK_HZ * speedFor(w));
  const completed = w.live.matches.every(m => m.phase === 'finished') && seen.every(m => now - m.doneAt >= (HOLD && late(m) ? HOLD + 12000 : HOLD));
  return { changed, completed };
}

/** V15 "Saltar": play the matches without human coaches to the end, a slice of time per loop so the server keeps answering. */
function skipRound(w) { if (w.live) w.live.skip = true; }
function fastForward(w, now, budgetMs = 35) {
  const fast = w.live.matches.filter(m => m.phase !== 'finished' && humans(w, m).length === 0);
  if (!fast.length) return false;
  const until = Date.now() + budgetMs;
  let progressed = true;
  while (progressed && Date.now() < until) {
    progressed = false;
    for (const m of fast) {
      if (m.phase === 'finished') continue;
      if (Date.now() >= until) break;
      ensureEliteState(w, m);
      if (m.phase === 'halftime' || m.phase === 'injury') {
        // no coach to wait for: the pause ends at once
        if (handlePauses(m, Infinity, w) === false) { m.phase = m.phase === 'halftime' || m.eng?.half === 2 ? 'second' : 'first'; m.halfDeadline = null; m.pauseDeadline = null; m.pausedSide = null; }
      }
      for (let i = 0; i < 100 && (m.phase === 'first' || m.phase === 'second'); i++) runTick(w, m, now);
      if (m.eng) { m.eng.wall = now; m.eng.acc = 0; }
      progressed = true;
    }
  }
  return true;
}

function results(w) {
  return w.live.matches.map(m => ({
    home: m.home, away: m.away, hg: m.hg, ag: m.ag, pens: m.pens || null, cup: m.cup || null,
    scorersH: m.events.filter(e => e.type === 'goal' && e.side === 'home').map(e => e.text),
    scorersA: m.events.filter(e => e.type === 'goal' && e.side === 'away').map(e => e.text)
  }));
}
function ownMatch(w, tid) { return w.live?.matches.find(m => m.home === tid || m.away === tid); }
function ownSide(m, tid) { return m.home === tid ? 'home' : m.away === tid ? 'away' : null; }

/** Match object without the engine internals, plus each player's condition (%). */
function publicMatch(m) {
  if (!m) return null;
  const { eng, tacSnap, ...rest } = m;   // V25: tacSnap is a coach's saved tactic: it stays here
  if (eng) { rest.condition = engine.energies(eng); rest.sentOff = eng.players.filter(p => p.off).map(p => p.id); rest.cards = Object.fromEntries(eng.players.filter(p => p.yc).map(p => [p.id, p.yc])); }
  return rest;
}

/** Position frames newer than `since` (engine tick). */
function framesSince(m, since, w) {
  const fs = store(m.id).frames;
  let out = fs;
  if (Number.isFinite(since) && since > 0) { const i = fs.findIndex(f => f[0] > since); out = i < 0 ? [] : fs.slice(i); }
  // V23: only a view that has just opened starts near the present. One that is following gets everything it missed: the cut
  // to 160 frames left a hole whenever the browser fell behind (2.7 s at 6x) and the match jumped over it
  if (out.length > 160 && !(since > 0)) out = out.slice(-160);
  if (!out.length && m.eng && (!fs.length || !(since > 0))) out = [engine.frame(m.eng)];
  const from = out.length ? out[0][0] - 40 : (m.eng?.tick || 0) - 40;
  const moments = m.events.filter(e => e.res && e.tick >= from).map(e => ({ tick: e.tick, res: e.res, text: e.text, pid: e.playerId || undefined, off: e.off }));
  // V16: ball actions inside the frames sent (same ticks), see engine.ACT_FIELDS; older clients ignore them
  const t0 = out.length ? out[0][0] : Infinity, t1 = out.length ? out[out.length - 1][0] : -Infinity;
  const acts = (store(m.id).acts || []).filter(a => a[0] >= t0 && a[0] <= t1 && !(since > 0 && a[0] <= since));
  return { frames: out, moments, acts, roster: m.eng ? engine.roster(m.eng) : [], hz: TICK_HZ * speedFor(w), half: m.eng?.half || 1, phase: m.phase, hg: m.hg, ag: m.ag, minute: m.minute, possession: m.possession };
}
function clearFrames(w) { for (const m of w.live?.matches || []) frameStore.delete(m.id); }

module.exports = { kickoffPlan, fixLineup, speedFor, SPEEDS, MAX_SPEED, openRound, tick, skipRound, stepMatch, results, ownMatch, ownSide, applySub, halfContinue, tacticalChange, publicMatch, framesSince, clearFrames, speed };
