'use strict';
// V21 QA: invariants of a world's state. Used by tests/mechanics-v21.test.js and tools/soak-v21.js.
// check(w) returns a list of human-readable violations (empty = healthy world).
const core = require('../server/core');

const POS = ['G', 'D', 'M', 'A'];
const STATS = ['speed', 'pass', 'shot', 'defense', 'keeping'];
const isInt = (x) => Number.isInteger(x);

/** Every number anywhere in the saved state must be finite (NaN/Infinity become null in the save file). */
function badNumbers(v, path, out, depth = 0) {
  if (out.length > 20 || depth > 12 || v === null || v === undefined) return;
  if (typeof v === 'number') { if (!Number.isFinite(v)) out.push(`${path} = ${v}`); return; }
  if (typeof v !== 'object') return;
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) badNumbers(v[i], `${path}[${i}]`, out, depth + 1); return; }
  for (const k of Object.keys(v)) { if (k === 'eng' || k === 'heatmap') continue; badNumbers(v[k], `${path}.${k}`, out, depth + 1); }
}

function checkPlayer(p, where, out) {
  const bad = (msg) => out.push(`${where} ${p?.name || '?'}: ${msg}`);
  if (!p || typeof p !== 'object') return out.push(`${where}: jogador inválido`);
  if (typeof p.id !== 'string' || !p.id) bad('sem id');
  if (!POS.includes(p.pos)) bad(`posição ${p.pos}`);
  if (!isInt(p.skill) || p.skill < 1 || p.skill > 50) bad(`força ${p.skill}`);
  if (!isInt(p.age) || p.age < 15 || p.age > 45) bad(`idade ${p.age}`);
  if (!Number.isFinite(p.wage) || p.wage <= 0) bad(`salário ${p.wage}`);
  if (!Number.isFinite(p.fitness) || p.fitness < 0 || p.fitness > 100) bad(`forma física ${p.fitness}`);
  if (p.morale !== undefined && (!Number.isFinite(p.morale) || p.morale < 0 || p.morale > 100)) bad(`moral ${p.morale}`);
  if (p.injury !== undefined && (!isInt(p.injury) || p.injury < 0 || p.injury > 30)) bad(`lesão ${p.injury}`);
  if (p.susp !== undefined && (!isInt(p.susp) || p.susp < 0 || p.susp > 5)) bad(`castigo ${p.susp}`);
  if (p.pot !== undefined && (!isInt(p.pot) || p.pot < 1 || p.pot > 50)) bad(`potencial ${p.pot}`);
  if (p.contract !== undefined && (!isInt(p.contract) || p.contract < 0 || p.contract > 6)) bad(`contrato ${p.contract}`);
  if (!p.stats) bad('sem atributos');
  else for (const k of STATS) if (!isInt(p.stats[k]) || p.stats[k] < 1 || p.stats[k] > 50) bad(`atributo ${k} = ${p.stats[k]}`);
  for (const f of p.form || []) if (!Number.isFinite(f.r) || f.r < 10 || f.r > 100) bad(`nota ${f.r}`);
}

/**
 * opts.stage: 'prepare' (between rounds, default) or 'live' (right after openRound).
 * opts.strictSquads: also require AI squads to hold the minimum per position (true right after openRound).
 */
function check(w, opts = {}) {
  const out = [];
  const nums = []; badNumbers({ ...w, history: null, fixtures: null }, 'w', nums); out.push(...nums);
  const humans = new Set(w.members.map((m) => m.clubId).filter(Boolean));

  // ---- clubs and divisions
  if (w.clubs.length !== 32) out.push(`${w.clubs.length} clubes`);
  if (new Set(w.clubs.map((c) => c.id)).size !== w.clubs.length) out.push('ids de clubes repetidos');
  for (const d of [1, 2, 3, 4]) { const n = w.clubs.filter((c) => c.div === d).length; if (n !== 8) out.push(`divisão ${d} com ${n} clubes`); }

  // ---- players: unique everywhere (squads, academies, free agents)
  const seen = new Map();
  const note = (p, where) => { if (seen.has(p.id)) out.push(`jogador ${p.name} (${p.id}) em dois sítios: ${seen.get(p.id)} e ${where}`); else seen.set(p.id, where); };
  for (const c of w.clubs) {
    if (!Number.isFinite(c.budget)) out.push(`${c.name}: saldo ${c.budget}`);
    if (!Number.isFinite(c.morale) || c.morale < 30 || c.morale > 100) out.push(`${c.name}: moral ${c.morale}`);
    if (!Object.hasOwn(core.FORMATIONS, c.formation)) out.push(`${c.name}: formação ${c.formation}`);
    if (c.players.length > 25) out.push(`${c.name}: ${c.players.length} jogadores (máximo 25)`);
    for (const p of c.players) { note(p, c.name); checkPlayer(p, c.name, out); }
    for (const y of c.youth || []) { note(y, c.name + ' (formação)'); checkPlayer(y, c.name + ' (formação)', out); }
    const human = humans.has(c.id);
    if (opts.strictSquads) {
      if (c.players.length < 16) out.push(`${c.name}: só ${c.players.length} jogadores`);
      if (!c.players.some((p) => p.pos === 'G')) out.push(`${c.name}: sem guarda-redes`);
      if (!human) for (const pos of POS) { const n = c.players.filter((p) => p.pos === pos && !p.loan).length; if (n < core.SQUAD_MIN[pos]) out.push(`${c.name}: ${n} ${pos} (mínimo ${core.SQUAD_MIN[pos]})`); }
    }
    // between rounds a squad may be short for a moment (sale, retirement): it is completed at the next kick-off
    if (opts.strictSquads) { const err = core.validateLineup(c, c.lineup); if (err) out.push(`${c.name}: onze inválido (${err})`); }
    for (const id of c.lineup || []) if (!c.players.some((p) => p.id === id)) out.push(`${c.name}: onze com jogador que não é do clube`);
    if (c.stadium && (!isInt(c.stadium.level) || c.stadium.level < 1 || c.stadium.level > 5)) out.push(`${c.name}: estádio nível ${c.stadium.level}`);
    for (const [k, v] of Object.entries(c.staff || {})) if (!isInt(v) || v < 0 || v > 3) out.push(`${c.name}: staff ${k} = ${v}`);
  }
  for (const p of w.freeAgents || []) { note(p, 'agentes livres'); checkPlayer(p, 'agente livre', out); if (!Number.isFinite(p.ask) || p.ask <= 0) out.push(`agente livre ${p.name}: pede ${p.ask}`); }

  // ---- loans: the list and the players' own flags tell the same story
  for (const l of w.loans || []) {
    const b = core.club(w, l.borrowerId), o = core.club(w, l.ownerId), p = b?.players.find((x) => x.id === l.playerId);
    if (!b || !o) out.push('empréstimo com clube inexistente');
    else if (!p) out.push(`empréstimo: jogador ${l.playerId} não está no ${b.name}`);
    else if (!p.loan || p.loan.owner !== o.id) out.push(`empréstimo: ${p.name} sem marca de emprestado`);
  }
  for (const c of w.clubs) for (const p of c.players) if (p.loan && !(w.loans || []).some((l) => l.playerId === p.id && l.borrowerId === c.id)) out.push(`${c.name}: ${p.name} marcado como emprestado sem empréstimo registado`);

  // ---- league table
  const played = w.round;
  for (const d of [1, 2, 3, 4]) {
    const rows = w.clubs.filter((c) => c.div === d).map((c) => [c, w.standings[c.id]]);
    let gf = 0, ga = 0, won = 0, lost = 0, drawn = 0;
    for (const [c, s] of rows) {
      if (!s) { out.push(`${c.name}: sem linha na classificação`); continue; }
      if (s.played !== played) out.push(`${c.name}: ${s.played} jogos na tabela, jornada ${played}`);
      if (s.won + s.drawn + s.lost !== s.played) out.push(`${c.name}: V+E+D ≠ jogos`);
      const pen = s.won * 3 + s.drawn - s.pts;
      if (pen < 0 || pen % 6 !== 0) out.push(`${c.name}: ${s.pts} pontos com ${s.won}V ${s.drawn}E`);
      gf += s.gf; ga += s.ga; won += s.won; lost += s.lost; drawn += s.drawn;
    }
    if (gf !== ga) out.push(`divisão ${d}: golos marcados ${gf} ≠ sofridos ${ga}`);
    if (won !== lost) out.push(`divisão ${d}: vitórias ${won} ≠ derrotas ${lost}`);
    if (drawn % 2) out.push(`divisão ${d}: número ímpar de empates`);
  }

  // ---- fixtures: 24 rounds, everyone plays once a round, 12 at home and 12 away
  for (const d of [1, 2, 3, 4]) {
    const ids = new Set(w.clubs.filter((c) => c.div === d).map((c) => c.id)), cal = w.fixtures?.[d - 1];
    if (!cal || cal.length !== 24) { out.push(`divisão ${d}: calendário com ${cal?.length} jornadas`); continue; }
    const home = {};
    cal.forEach((rd, i) => {
      const inRound = rd.flatMap((g) => [g.home, g.away]);
      if (rd.length !== 4 || new Set(inRound).size !== 8 || inRound.some((id) => !ids.has(id))) out.push(`divisão ${d}, jornada ${i + 1}: calendário inválido`);
      for (const g of rd) home[g.home] = (home[g.home] || 0) + 1;
    });
    for (const id of ids) if (home[id] !== 12) out.push(`divisão ${d}: ${core.club(w, id)?.name} joga ${home[id]} vezes em casa`);
  }

  // ---- cups
  for (const cup of Object.values(w.cups?.list || {})) {
    const left = cup.remaining.length;
    if (left < 1 || (left & (left - 1))) out.push(`${cup.name}: ${left} equipas em prova`);
    if (new Set(cup.remaining).size !== left || cup.remaining.some((id) => !core.club(w, id))) out.push(`${cup.name}: equipas em prova inválidas`);
    if (left === 1 && cup.champion !== cup.remaining[0]) out.push(`${cup.name}: uma equipa em prova mas sem campeão`);
    if (cup.champion && cup.champion === cup.runnerUp) out.push(`${cup.name}: campeão igual ao finalista`);
  }

  // ---- coaches
  const taken = w.members.map((m) => m.clubId).filter(Boolean);
  if (new Set(taken).size !== taken.length) out.push('dois treinadores no mesmo clube');
  for (const m of w.members) {
    if (m.clubId && !core.club(w, m.clubId)) out.push('treinador com clube inexistente');
    if (m.rep !== undefined && (m.rep < 0 || m.rep > 100)) out.push(`reputação ${m.rep}`);
    if (m.offer && !core.club(w, m.offer.clubId)) out.push('proposta de emprego de clube inexistente');
  }

  // ---- market leftovers
  for (const a of w.auctions || []) {
    if (!['open', 'sold', 'unsold', 'cancelled'].includes(a.status)) out.push(`leilão com estado ${a.status}`);
    if (a.status === 'open' && opts.stage !== 'live' && a.endsAt < w.roundsPlayed) out.push(`leilão de ${a.playerName} por fechar (acabava na ronda ${a.endsAt}, estamos na ${w.roundsPlayed})`);
  }
  for (const o of w.offers || []) {
    if (!['pending', 'completed', 'rejected', 'expired'].includes(o.status)) out.push(`proposta com estado ${o.status}`);
    if (o.status === 'pending' && w.roundsPlayed - (o.createdRound ?? w.roundsPlayed) > 4) out.push(`proposta por ${o.playerName} pendente há demasiado tempo`);
  }
  for (const x of w.transferNews || []) if (x.type === 'instalment' && (!core.club(w, x.buyer) || !core.club(w, x.seller) || x.due < w.roundsPlayed - 1)) out.push(`prestação por ${x.player} por pagar`);

  // ---- live round
  if (opts.stage === 'live' && w.live) {
    const inRound = w.live.matches.flatMap((m) => [m.home, m.away]);
    if (new Set(inRound).size !== inRound.length) out.push('um clube com dois jogos na mesma ronda');
    for (const m of w.live.matches) for (const side of ['home', 'away']) {
      const t = core.club(w, m[side]), ids = m.lineups[side];
      const ps = ids.map((id) => t.players.find((p) => p.id === id));
      if (ids.length !== 11 || new Set(ids).size !== 11 || ps.some((p) => !p)) { out.push(`${t.name}: entra em campo com um onze inválido`); continue; }
      if (ps.filter((p) => p.pos === 'G').length !== 1) out.push(`${t.name}: entra em campo com ${ps.filter((p) => p.pos === 'G').length} guarda-redes`);
      for (const p of ps) {
        if (p.susp > 0 && t.players.some((q) => !ids.includes(q.id) && !(q.injury > 0) && !(q.susp > 0) && (q.pos === p.pos || (p.pos !== 'G' && q.pos !== 'G')))) out.push(`${t.name}: ${p.name} joga castigado com suplentes disponíveis`);
        if (p.injury > 0 && t.players.some((q) => q.pos === p.pos && !ids.includes(q.id) && !(q.injury > 0) && !(q.susp > 0))) out.push(`${t.name}: ${p.name} joga lesionado com suplentes disponíveis`);
      }
    }
  }
  return out;
}

/** Sum of the ledger lines written since `mark` (the ledger's first line at that moment). */
function ledgerSince(t, mark) {
  let sum = 0, n = 0;
  for (const l of t.ledger || []) { if (l === mark) break; sum += l.a; n++; }
  return { sum, n };
}

module.exports = { check, checkPlayer, ledgerSince };
