'use strict';
/*
 * RetroFoot '98 V13 · Funcionalidades da versão solo agora no multiplayer:
 *  - Taças (Taça Nacional com os 32 clubes e Taça da Liga com a 1.ª e 2.ª divisão), jogadas em 2D ao vivo
 *  - Carreira: reputação do treinador, despedimentos e propostas de emprego
 *  - Capitão e subcapitão (liderança dá um pequeno impulso à equipa)
 *  - Fisioterapia (recuperação física e tratamento de lesões)
 *  - Anúncios de venda (clubes da IA podem comprar; outros treinadores veem o anúncio)
 *  - Extrato financeiro por clube
 */
const core = require('./core');
const clamp = core.clamp;

// ---------------------------------------------------------------- cups
const CUPS = {
  nacional: { name: 'Taça Nacional', short: 'Taça', weeks: [3, 8, 13, 18, 23], entrants: w => w.clubs.map(c => c.id),
    prize: { 32: 350, 16: 700, 8: 1500, 4: 3000 }, winner: 9000, runnerUp: 3000 },
  liga: { name: 'Taça da Liga', short: 'Taça da Liga', weeks: [6, 11, 16, 21], entrants: w => w.clubs.filter(c => c.div <= 2).map(c => c.id),
    prize: { 16: 900, 8: 1800, 4: 3600 }, winner: 12000, runnerUp: 4200 }
};
const stageName = n => n >= 32 ? '16-avos de final' : n === 16 ? 'Oitavos de final' : n === 8 ? 'Quartos de final' : n === 4 ? 'Meias-finais' : n === 2 ? 'Final' : 'Concluída';
function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/** Weeks for the stages still to play; squeezes them in when a cup starts mid-season. */
function scheduleWeeks(preferred, stages, fromRound) {
  const left = preferred.filter(x => x > fromRound);
  if (left.length >= stages) return left.slice(0, stages);
  const out = [], start = fromRound + 1, end = 23, step = Math.max(1, Math.floor((end - start) / Math.max(1, stages)));
  for (let i = 0; i < stages; i++) out.push(Math.min(end, start + i * step));
  return out;
}
function newCup(w, key) {
  const def = CUPS[key], ids = shuffle(def.entrants(w));
  const stages = Math.round(Math.log2(ids.length));
  return { key, name: def.name, season: w.season, remaining: ids, rounds: [], champion: null, runnerUp: null, weeks: scheduleWeeks(def.weeks, stages, w.round), draw: null };
}
function ensureCups(w) {
  if (!w.cups || w.cups.season !== w.season) {
    if (w.cups) (w.cupHistory ||= []).unshift(...Object.values(w.cups.list || {}).filter(c => c.champion).map(c => ({ season: c.season, name: c.name, champion: c.champion, runnerUp: c.runnerUp })));
    if (w.cupHistory) w.cupHistory = w.cupHistory.slice(0, 20);
    w.cups = { season: w.season, list: { nacional: newCup(w, 'nacional'), liga: newCup(w, 'liga') } };
    w.cupQueue = [];
  }
  w.cupQueue ||= [];
}
function drawCup(cup) {
  const ids = shuffle(cup.remaining), pairs = [];
  for (let i = 0; i + 1 < ids.length; i += 2) pairs.push({ home: ids[i], away: ids[i + 1] });
  cup.draw = { stage: stageName(cup.remaining.length), size: cup.remaining.length, pairs };
  return cup.draw;
}
/** After a league round: queue the cup rounds scheduled for this week. */
function queueCups(w) {
  ensureCups(w);
  const played = w.round; // jornadas already played this season
  for (const cup of Object.values(w.cups.list)) {
    if (cup.champion || cup.remaining.length < 2) continue;
    const stageIdx = cup.rounds.length;
    if (cup.weeks[stageIdx] === played && !w.cupQueue.includes(cup.key)) {
      drawCup(cup); w.cupQueue.push(cup.key);
      core.log(w, `${cup.name}: sorteio dos ${cup.draw.stage} — a próxima ronda é de taça.`);
    }
  }
}
function pendingCup(w) { const k = w.cupQueue?.[0]; return k ? w.cups?.list?.[k] : null; }
/** Called by live.openRound when the next round is a cup round. */
function cupFixtures(w) { const cup = pendingCup(w); if (!cup) return null; if (!cup.draw) drawCup(cup); return { cup, pairs: cup.draw.pairs }; }

function finishCupRound(w, outcomes) {
  const cup = pendingCup(w), def = CUPS[cup.key];
  const games = [];
  const winners = [];
  for (const r of outcomes) {
    const winner = r.hg > r.ag ? r.home : r.ag > r.hg ? r.away : (r.pens && r.pens.home > r.pens.away ? r.home : r.away);
    const loser = winner === r.home ? r.away : r.home;
    games.push({ home: r.home, away: r.away, hg: r.hg, ag: r.ag, pens: r.pens || null, winner });
    winners.push(winner);
    const h = core.club(w, r.home), wc = core.club(w, winner), lc = core.club(w, loser);
    const gate = { 1: 1300, 2: 600, 3: 280, 4: 150 }[h.div] || 200;
    money(w, h, gate, `${cup.name}: bilheteira`);
    if (wc) wc.morale = clamp(wc.morale + 2, 30, 100);
    if (lc) lc.morale = clamp(lc.morale - 1, 30, 100);
    const stagePrize = def.prize[cup.remaining.length];
    if (stagePrize && wc && cup.remaining.length > 2) money(w, wc, stagePrize, `${cup.name}: apuramento (${stageName(cup.remaining.length)})`);
  }
  cup.rounds.push({ stage: stageName(cup.remaining.length), games });
  const finalRound = cup.remaining.length === 2;
  cup.remaining = winners; cup.draw = null;
  if (finalRound && winners.length === 1) {
    cup.champion = winners[0];
    const g = games[0]; cup.runnerUp = g.winner === g.home ? g.away : g.home;
    const champ = core.club(w, cup.champion), ru = core.club(w, cup.runnerUp);
    money(w, champ, def.winner, `${cup.name}: prémio de vencedor`);
    money(w, ru, def.runnerUp, `${cup.name}: prémio de finalista`);
    core.log(w, `🏆 ${champ.name} venceu a ${cup.name} ${w.season}/${String(w.season + 1).slice(-2)}!`);
    w._events?.push({ type: 'cup-win', clubId: champ.id });
    const mm = w.members.find(m => m.clubId === champ.id); if (mm) { careerEvent(w, mm, `Venceu a ${cup.name} com o ${champ.name}`); mm.rep = clamp((mm.rep ?? 55) + 8, 0, 100); (mm.trophies ||= []).push(`${cup.name} ${w.season}/${String(w.season + 1).slice(-2)}`); }
  } else core.log(w, `${cup.name}: ${stageName(games.length * 2)} concluídos. Seguem ${winners.length} equipas.`);
  w.lastCupResults = { name: cup.name, stage: stageName(games.length * 2), games };
  w.cupQueue.shift();
  w.stage = 'prepare'; w.live = null; w.deadline = null;
  for (const m of w.members) m.ready = false;
}

// ---------------------------------------------------------------- money / ledger
function money(w, t, amount, label) {
  if (!t || !amount) return;
  t.budget = Math.round(t.budget + amount);
  core.ledger(w, t, amount, label);
}

// ---------------------------------------------------------------- career
function ensureMember(m) {
  m.rep ??= 55; m.played ??= 0; m.wins ??= 0; m.draws ??= 0; m.losses ??= 0; m.streak ??= 0; m.career ||= []; m.dismissals ??= 0; m.trophies ||= [];
}
function careerEvent(w, m, text) { ensureMember(m); m.career.unshift({ season: w.season, round: w.round, text }); m.career = m.career.slice(0, 40); }
function teamStrength(t) { const xi = t.lineup.map(id => t.players.find(p => p.id === id)).filter(Boolean); const ps = xi.length === 11 ? xi : [...t.players].sort((a, b) => b.skill - a.skill).slice(0, 11); return ps.reduce((s, p) => s + p.skill, 0) / Math.max(1, ps.length); }

function afterLeagueRound(w, results, pre) {
  // reputation from the result of each human club
  for (const m of w.members) {
    if (!m.clubId) continue; ensureMember(m);
    const r = results.find(x => x.home === m.clubId || x.away === m.clubId); if (!r) continue;
    const home = r.home === m.clubId, gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
    const t = core.club(w, m.clubId), o = core.club(w, home ? r.away : r.home);
    const gap = teamStrength(t) - teamStrength(o);
    m.played++; let d;
    if (gf > ga) { m.wins++; m.streak = Math.max(1, m.streak + 1); d = 3 + (gap < -4 ? 2 : 0) + (m.streak >= 4 ? 1 : 0); }
    else if (gf === ga) { m.draws++; m.streak = 0; d = gap > 6 ? -2 : 1; }
    else { m.losses++; m.streak = Math.min(-1, m.streak - 1); d = -5 - (gap > 6 ? 2 : 0) - (m.streak <= -3 ? 2 : 0); }
    m.rep = clamp(m.rep + d, 0, 100);
    if (m.offer && m.offer.expires <= w.roundsPlayed) { careerEvent(w, m, `A proposta do ${core.club(w, m.offer.clubId)?.name} expirou`); m.offer = null; }
    // dismissal
    if (w.mode !== 'free' && m.played >= 6 && m.rep <= 18 && m.firedSeason !== w.season) {
      const options = w.clubs.filter(c => c.div === 4 && !w.members.some(x => x.clubId === c.id)).sort((a, b) => teamStrength(a) - teamStrength(b));
      if (options.length) {
        const next = options[0];
        careerEvent(w, m, `Despedido do ${t.name} pela direção`);
        core.log(w, `❌ O treinador do ${t.name} foi despedido após maus resultados e recomeça no ${next.name} (4.ª Divisão).`);
        m.clubId = next.id; m.rep = 40; m.dismissals++; m.firedSeason = w.season; m.offer = null; m.ready = false;
        careerEvent(w, m, `Contratado pelo ${next.name}`);
        continue;
      }
    }
    // job offers for successful coaches
    const rate = m.wins / Math.max(1, m.played);
    if (!m.offer && m.rep >= 78 && m.played >= 10 && rate >= 0.5 && (w.roundsPlayed - (m.lastOffer || -99)) >= 4 && Math.random() < 0.18) {
      const free = w.clubs.filter(c => c.id !== t.id && !w.members.some(x => x.clubId === c.id));
      const up = free.filter(c => c.div === Math.max(1, t.div - 1) && (t.div > 1 || teamStrength(c) > teamStrength(t) + 2)).sort((a, b) => teamStrength(b) - teamStrength(a));
      const target = up[0];
      if (target) {
        m.offer = { clubId: target.id, expires: w.roundsPlayed + 3 }; m.lastOffer = w.roundsPlayed;
        careerEvent(w, m, `Recebeu uma proposta do ${target.name} (${target.div}.ª Divisão)`);
        core.log(w, `📨 O ${target.name} quer contratar o treinador do ${t.name}.`);
      }
    }
  }
  // end of season: promotions, relegations and titles
  if (pre && pre.season !== w.season) {
    // champions from the final table (the honours entry written when the season closed), not from before round 24
    const hon = (w.honours || []).find(h => h.season === pre.season);
    const champs = hon ? Object.values(hon.champions) : [];
    for (const m of w.members) {
      if (!m.clubId) continue; ensureMember(m);
      const t = core.club(w, m.clubId), before = pre.div[m.clubId];
      if (before && t.div < before) { m.rep = clamp(m.rep + 10, 0, 100); careerEvent(w, m, `Subiu à ${t.div}.ª Divisão com o ${t.name}`); }
      if (before && t.div > before) { m.rep = clamp(m.rep - 10, 0, 100); careerEvent(w, m, `Desceu à ${t.div}.ª Divisão com o ${t.name}`); }
      if (champs.includes(m.clubId)) { m.rep = clamp(m.rep + 8, 0, 100); careerEvent(w, m, `Campeão da ${before}.ª Divisão com o ${t.name}`); m.trophies.push(`Campeão ${before}.ª Divisão ${pre.season}/${String(pre.season + 1).slice(-2)}`); }
    }
    ensureCups(w);
  }
  randomWorldEvents(w);
  aiSpending(w);
  // sale listings: AI clubs may buy listed players
  aiBuyListed(w);
  queueCups(w);
}
// Things that happen around the league, different in every game: investors, revelations, serious injuries, star wanting to leave.
// V15: AI clubs spend surplus money (works, academy, staff) instead of hoarding it, so the world does not inflate
const AI_BASE = { 1: 115000, 2: 42000, 3: 13500, 4: 4200 };
function aiSpending(w) {
  for (const c of w.clubs) {
    if (w.members.some(m => m.clubId === c.id)) continue;
    const extra = c.budget - AI_BASE[c.div] * 1.5;
    if (extra > 0) c.budget -= Math.round(extra * 0.04);
  }
}
function randomWorldEvents(w) {
  if (Math.random() > 0.45) return;
  const ai = w.clubs.filter(c => !w.members.some(m => m.clubId === c.id));
  if (!ai.length) return;
  const anyOf = a => a[Math.floor(Math.random() * a.length)];
  const t = anyOf(ai), r = Math.random();
  if (r < 0.25 && t.budget < AI_BASE[t.div]) {  // investors only come to clubs that need the money
    const cash = Math.round((t.div === 1 ? 15000 : t.div === 2 ? 6000 : t.div === 3 ? 2500 : 1000) * (0.6 + Math.random()) / 50) * 50;
    t.budget += cash;
    core.log(w, `💰 Um investidor entrou no ${t.name} e meteu ${cash.toLocaleString('pt-PT')} contos no clube. Vai ao mercado.`);
  } else if (r < 0.5) {
    const young = t.players.filter(p => p.age <= 21 && p.skill < 48);
    const p = anyOf(young.length ? young : t.players); if (!p) return;
    const jump = 3 + Math.floor(Math.random() * 4);
    p.skill = clamp(p.skill + jump, 1, 50);
    if (p.stats) for (const k of Object.keys(p.stats)) p.stats[k] = clamp(p.stats[k] + Math.round(jump * 0.8), 1, 50);
    core.log(w, `⭐ ${p.name} (${p.age} anos), do ${t.name}, está a ser a revelação da época. Os grandes já perguntam por ele.`);
  } else if (r < 0.72) {
    const p = [...t.players].sort((a, b) => b.skill - a.skill)[Math.floor(Math.random() * 3)]; if (!p || p.injury > 0) return;
    p.injury = 3 + Math.floor(Math.random() * 5);
    core.log(w, `🚑 ${p.name}, uma das figuras do ${t.name}, lesionou-se com gravidade e fica ${p.injury} jornadas de fora.`);
  } else {
    const p = [...t.players].sort((a, b) => b.skill - a.skill)[0]; if (!p || p.unhappy) return;
    p.unhappy = true;
    core.log(w, `📢 ${p.name} quer sair do ${t.name} e o clube aceita negociar abaixo do valor.`);
  }
}
function preRoundSnapshot(w) {
  return { season: w.season, div: Object.fromEntries(w.clubs.map(c => [c.id, c.div])) };
}
function careerAction(w, mm, action) {
  ensureMember(mm);
  if (!mm.offer) throw Error('Não tens nenhuma proposta pendente.');
  const target = core.club(w, mm.offer.clubId);
  if (action === 'reject') { careerEvent(w, mm, `Recusou a proposta do ${target?.name}`); mm.offer = null; return; }
  if (action !== 'accept') throw Error('Ação inválida.');
  if (!target || w.members.some(x => x.clubId === target.id)) { mm.offer = null; throw Error('O clube já não está disponível.'); }
  const prev = core.club(w, mm.clubId);
  mm.clubId = target.id; mm.offer = null; mm.rep = clamp(mm.rep + 2, 0, 100);
  careerEvent(w, mm, `Saiu do ${prev?.name} e assinou pelo ${target.name}`);
  core.log(w, `✍ Mudança de treinador: deixou o ${prev?.name} e é o novo treinador do ${target.name}.`);
}

// ---------------------------------------------------------------- captains
function leadership(p) { return clamp(Math.round(p.skill * 0.55 + (p.age - 17) * 1.3 + ((p.morale ?? 70) - 70) * 0.1), 1, 50); }
function ensureCaptains(t) {
  const ranked = [...t.players].sort((a, b) => leadership(b) - leadership(a));
  if (!t.players.some(p => p.id === t.captainId)) t.captainId = ranked[0]?.id || null;
  if (t.viceId === t.captainId || !t.players.some(p => p.id === t.viceId)) t.viceId = ranked.find(p => p.id !== t.captainId)?.id || null;
}
function setCaptains(t, captainId, viceId) {
  if (!t.players.some(p => p.id === captainId) || !t.players.some(p => p.id === viceId)) throw Error('Jogador inválido.');
  if (captainId === viceId) throw Error('O capitão e o subcapitão têm de ser jogadores diferentes.');
  t.captainId = captainId; t.viceId = viceId;
}
/** Team spirit used by the match engine: club morale plus the captain's leadership (≈ ±7%). */
function spirit(t, lineupIds) {
  ensureCaptains(t);
  const c = lineupIds.includes(t.captainId) ? t.players.find(p => p.id === t.captainId) : lineupIds.includes(t.viceId) ? t.players.find(p => p.id === t.viceId) : null;
  return 1 + ((t.morale ?? 68) - 68) / 600 + (c ? (leadership(c) - 25) / 500 : -0.01);
}

// ---------------------------------------------------------------- physio
const doctor = t => t.staff?.doctor || 0;
const physioCost = t => Math.round(950 * (1 - doctor(t) * 0.2));
const treatCost = (t, p) => Math.round((320 + (p.injury || 0) * 280) * (1 - doctor(t) * 0.2));
function physio(w, t, { kind, playerId }) {
  if (kind === 'team') {
    if (t.physioAt === w.roundsPlayed) throw Error('A fisioterapia do plantel já foi feita nesta jornada.');
    const cost = physioCost(t); if (t.budget < cost + 600) throw Error('Saldo insuficiente para a fisioterapia.');
    const gain = 10 + doctor(t) * 4;
    for (const p of t.players) p.fitness = clamp((p.fitness ?? 100) + gain, 0, 100);
    money(w, t, -cost, 'Fisioterapia do plantel');
    t.physioAt = w.roundsPlayed;
    return { gain, cost };
  }
  if (kind === 'treat') {
    const p = t.players.find(x => x.id === playerId); if (!p || !(p.injury > 0)) throw Error('Esse jogador não está lesionado.');
    const cost = treatCost(t, p); if (t.budget < cost + 600) throw Error('Saldo insuficiente para o tratamento.');
    p.injury = Math.max(0, p.injury - 1 - Math.floor(doctor(t) / 2)); p.fitness = clamp((p.fitness ?? 100) + 8, 0, 100);
    money(w, t, -cost, `Tratamento médico: ${p.name}`);
    return { cost, injury: p.injury };
  }
  throw Error('Ação de fisioterapia inválida.');
}

// ---------------------------------------------------------------- sale listings
function setListing(w, t, playerId, price) {
  const p = t.players.find(x => x.id === playerId); if (!p) throw Error('Jogador inválido.');
  if (p.loan) throw Error('Um jogador emprestado não pode ser posto à venda.');
  if ((w.auctions || []).some(a => a.status === 'open' && a.playerId === p.id)) throw Error('Este jogador está em leilão.');
  const n = Number(price);
  if (!n) { p.listPrice = null; return; }
  if (!Number.isFinite(n) || n < 50 || n > 99999999) throw Error('Indica um preço válido.');
  p.listPrice = Math.round(n);
  core.log(w, `📢 ${t.name} colocou ${p.name} à venda por ${p.listPrice.toLocaleString('pt-PT')} contos.`);
}
function aiBuyListed(w) {
  if (!require('./transfers').windowOpen(w)) return;
  const caps = { 1: 50, 2: 43, 3: 35, 4: 27 };
  for (const t of w.clubs) {
    if (!w.members.some(m => m.clubId === t.id)) continue;
    for (const p of [...t.players]) {
      if (!p.listPrice || p.loan || t.players.length <= 14) continue;
      // V21: a player bought a moment ago is not resold at once, and no AI club pays far above what he is worth
      // (a price of twice the value still found a buyer about one round in nine)
      if ((p.noResaleUntil || 0) > w.roundsPlayed) continue;
      // V22: priced by what he is really worth to them (transfers.aiWorth): never more than 5% over it, and the
      // closer to that limit the longer it takes (up to 115% was bought two rounds in three)
      const T = require('./transfers'), value = T.aiWorth(w, p);
      if (Math.random() >= T.listedChance(value, p.listPrice)) continue;
      const buyers = w.clubs.filter(c => !w.members.some(m => m.clubId === c.id) && c.id !== t.id && p.skill <= caps[c.div] && c.budget >= p.listPrice + 1400 && c.players.length < 25);
      const buyer = buyers[Math.floor(Math.random() * buyers.length)]; if (!buyer) continue;
      const price = p.listPrice;
      try { core.transfer(w, t, buyer, p, price); p.wage = Math.max(p.wage, require('./transfers').wageDemand(p, buyer, t)); p.listPrice = null; core.log(w, `💰 ${p.name} foi vendido pelo ${t.name} ao ${buyer.name} por ${price.toLocaleString('pt-PT')} contos.`); } catch { /* conditions changed */ }
    }
  }
}

// ---------------------------------------------------------------- public view
function view(w, uid) {
  ensureCups(w);
  const mm = w.members.find(m => m.userId === uid); if (mm) ensureMember(mm);
  const t = mm?.clubId ? core.club(w, mm.clubId) : null; if (t) ensureCaptains(t);
  return {
    cups: Object.values(w.cups.list).map(c => ({ key: c.key, name: c.name, champion: c.champion, runnerUp: c.runnerUp, remaining: c.remaining, rounds: c.rounds, weeks: c.weeks, draw: c.draw, stage: stageName(c.remaining.length) })),
    cupQueue: w.cupQueue, cupHistory: w.cupHistory || [], lastCupResults: w.lastCupResults || null,
    career: mm ? { rep: mm.rep, played: mm.played, wins: mm.wins, draws: mm.draws, losses: mm.losses, streak: mm.streak, career: mm.career, dismissals: mm.dismissals, trophies: mm.trophies, offer: mm.offer } : null,
    coaches: w.members.map(m => ({ userId: m.userId, clubId: m.clubId, rep: m.rep ?? 55, played: m.played || 0, wins: m.wins || 0, trophies: (m.trophies || []).length })),
    leadership: t ? Object.fromEntries(t.players.map(p => [p.id, leadership(p)])) : {},
    physio: t ? { cost: physioCost(t), done: t.physioAt === w.roundsPlayed, treat: Object.fromEntries(t.players.filter(p => p.injury > 0).map(p => [p.id, treatCost(t, p)])) } : null,
    ledger: t?.ledger || []
  };
}

function ensureWorld(w) { ensureCups(w); for (const m of w.members) ensureMember(m); }

module.exports = { CUPS, ensureWorld, ensureCups, queueCups, pendingCup, cupFixtures, finishCupRound, afterLeagueRound, preRoundSnapshot, careerAction, setCaptains, ensureCaptains, spirit, leadership, physio, setListing, view, stageName, money };
