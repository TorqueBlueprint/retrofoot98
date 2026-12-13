'use strict';
// RetroFoot '98 V13.2 · Finanças com consequências: estádio, bilhetes, patrocínios por objetivos, contratos e falência.
const core = require('./core');
const clamp = core.clamp;
const CAPACITY = [0, 6000, 12000, 22000, 35000, 52000];
const BUILD_COST = [0, 0, 16000, 36000, 72000, 135000];
const POP = { 1: 27000, 2: 13000, 3: 6000, 4: 2800 };
const PRICE = { Barato: { k: 0.75, demand: 1.3, morale: 1 }, Normal: { k: 1, demand: 1, morale: 0 }, Caro: { k: 1.4, demand: 0.72, morale: -1 } };
const SPONSOR_BASE = { 1: 900, 2: 450, 3: 230, 4: 130 };
const DEBT_LIMIT = { 1: -20000, 2: -10000, 3: -5000, 4: -2500 };
const isHuman = (w, id) => w.members.some(m => m.clubId === id);

function ensureClub(w, t) {
  if (!t.stadium) t.stadium = { level: { 1: 4, 2: 3, 3: 2, 4: 1 }[t.div] || 1, build: null, price: 'Normal' };
  for (const p of t.players) if (p.contract === undefined) p.contract = 1 + Math.floor(Math.random() * 4);
  t.debtRounds ??= 0;
}
function ensureWorld(w) { for (const t of w.clubs) ensureClub(w, t); }

// ---------------------------------------------------------------- stadium & tickets
const capacity = t => Math.round(CAPACITY[t.stadium.level] * (t.stadium.build ? 0.8 : 1));
function attendance(w, home, away, derby) {
  const st = w.standings[home.id] || {};
  const table = w.clubs.filter(c => c.div === home.div).sort((a, b) => (w.standings[b.id]?.pts || 0) - (w.standings[a.id]?.pts || 0));
  const pos = table.findIndex(c => c.id === home.id);
  const form = 0.85 + (1 - pos / Math.max(1, table.length - 1)) * 0.3;
  const demand = POP[home.div] * (0.55 + (home.morale || 68) / 160) * form * PRICE[home.stadium.price || 'Normal'].demand * (derby ? 1.5 : 1) * (away.div < home.div ? 1.3 : 1) * (st.played ? 1 : 1.1);
  return Math.round(Math.min(capacity(home), demand * (0.9 + Math.random() * 0.2)));
}
function matchday(w, home, away, derby) {
  const fans = attendance(w, home, away, derby);
  const price = { 1: 0.14, 2: 0.13, 3: 0.12, 4: 0.11 }[home.div] * PRICE[home.stadium.price || 'Normal'].k;
  const revenue = Math.round(fans * price);
  home.budget += revenue; core.ledger(w, home, revenue, `Bilheteira vs ${away.name} (${fans.toLocaleString('pt-PT')} espetadores)`);
  home.morale = clamp(home.morale + PRICE[home.stadium.price || 'Normal'].morale * 0.5, 30, 100);
  home.lastCrowd = fans;
  return fans;
}
function upgradeStadium(w, t) {
  if (t.stadium.build) throw Error('Já há uma obra em curso.');
  if (t.stadium.level >= 5) throw Error('O estádio já está no tamanho máximo.');
  const cost = BUILD_COST[t.stadium.level + 1];
  if (t.budget < cost + 600) throw Error(`Precisas de ${cost.toLocaleString('pt-PT')} contos (mais a reserva mínima).`);
  t.budget -= cost; core.ledger(w, t, -cost, `Obras: ampliação do estádio para ${CAPACITY[t.stadium.level + 1].toLocaleString('pt-PT')} lugares`);
  t.stadium.build = { to: t.stadium.level + 1, ready: w.roundsPlayed + 4 };
  core.log(w, `🏗 ${t.name} começou a ampliar o estádio (pronto em 4 jornadas).`);
}
function setPrice(t, price) { if (!core.own(PRICE, price)) throw Error('Preço inválido.'); t.stadium.price = price; }

// ---------------------------------------------------------------- sponsors
function sponsorOffers(w, t) {
  const b = SPONSOR_BASE[t.div];
  const goal = t.div > 1 ? { key: 'promote', label: 'Subir de divisão' } : { key: 'top3', label: 'Acabar no top 3' };
  return [
    { kind: 'fixo', name: 'Seguros Atlântico', perRound: b, bonus: 0, text: 'Pagamento fixo por jornada, sem objetivos.' },
    { kind: 'objetivo', name: 'Banco Lusitano', perRound: Math.round(b * 0.55), bonus: Math.round(b * 22), goal, text: `Menos dinheiro por jornada; prémio grande no fim da época se cumprires: ${goal.label}.` },
    { kind: 'taca', name: 'Cervejas Estrela', perRound: Math.round(b * 0.75), bonus: Math.round(b * 11), goal: { key: 'cupqf', label: 'Chegar aos quartos da Taça Nacional' }, text: 'Prémio se chegares aos quartos de final da Taça Nacional.' }
  ];
}
function chooseSponsor(w, t, kind) {
  if (t.sponsor?.season === w.season && !t.sponsor.auto) throw Error('Já tens patrocinador nesta época.');
  if (w.round >= 3) throw Error('As propostas de patrocínio só se aceitam até à jornada 3. Na próxima época há novas propostas.');
  const o = sponsorOffers(w, t).find(x => x.kind === kind); if (!o) throw Error('Proposta inválida.');
  t.sponsor = { ...o, season: w.season };
  core.log(w, `🤝 ${t.name} assinou com o patrocinador ${o.name}.`);
}

// ---------------------------------------------------------------- contracts
function wageDemand(p, years) {
  const base = Math.max(p.wage, p.skill * p.skill * 0.04 * (p.age < 30 ? 1.1 : 0.9) * (1.15 - (p.morale ?? 70) / 400));
  return Math.round(base * (1 + 0.06 * (years - 1)));
}
function renew(w, t, playerId, wage, years) {
  const p = t.players.find(x => x.id === playerId); if (!p) throw Error('Jogador inválido.');
  years = clamp(Number(years) | 0, 1, 4); wage = Math.round(Number(wage));
  if (p.loan) throw Error('Jogador emprestado: o contrato é com o clube dele.');   // V21
  if (p.contract >= 3) throw Error('O contrato ainda é longo; renova mais perto do fim.');
  p.renewTries = p.renewSeason === w.season ? (p.renewTries || 0) : 0; p.renewSeason = w.season;
  if (p.renewTries >= 3) throw Error(`${p.name} já não quer negociar esta época.`);
  const ask = wageDemand(p, years);
  if (!Number.isFinite(wage) || !(wage > 0)) throw Error('Indica um salário.');
  if (wage > Math.max(ask * 3, ask + 50)) throw Error(`Isso é muito mais do que ${p.name} pede (${ask} por jornada).`);
  p.renewTries++;
  if (wage < ask * (0.9 + Math.random() * 0.08)) { p.morale = clamp((p.morale ?? 70) - 3, 20, 100); return { ok: false, ask }; }
  p.wage = wage; p.baseWage = wage; p.contract = years; p.morale = clamp((p.morale ?? 70) + 4, 20, 100);
  core.log(w, `✍ ${p.name} renovou com o ${t.name} por ${years} época(s).`);
  return { ok: true, ask };
}

// ---------------------------------------------------------------- per-round hook
function afterLeagueRound(w, results, pre, derbyOf) {
  for (const t of w.clubs) ensureClub(w, t);
  for (const r of results) {
    const h = core.club(w, r.home), a = core.club(w, r.away);
    if (h && a) matchday(w, h, a, derbyOf?.(h, a));
  }
  for (const t of w.clubs) {
    // the old flat gate was paid by core.finance; with stadiums the club only earns at home
    const flat = { 1: 2500, 2: 1100, 3: 490, 4: 260 }[pre.div[t.id] || t.div];
    t.budget -= flat;
    // V21: the statement shows only the real gate: the flat line written by core.finance is taken out again
    // (it used to stay, followed by a correction line, on every round of the coach's statement)
    const k = (t.ledger || []).findIndex(l => l.l === 'Bilheteira e patrocínios');
    if (k >= 0 && k < 12 && t.ledger[k].a === flat) t.ledger.splice(k, 1); else core.ledger(w, t, -flat, '(acerto: receita fixa substituída pela bilheteira real)');
    // sponsor
    // V21: the last round of a season is still paid by that season's sponsor (a coach used to lose that payment,
    // because the season number has already changed when this runs)
    if (pre.season !== undefined && pre.season !== w.season && t.sponsor?.season === pre.season) { t.budget += t.sponsor.perRound; core.ledger(w, t, t.sponsor.perRound, `Patrocínio: ${t.sponsor.name || 'patrocinador'}`); }
    if (!t.sponsor || t.sponsor.season !== w.season) { if (w.round >= 3 || !isHuman(w, t.id)) t.sponsor = { ...sponsorOffers(w, t)[0], season: w.season, auto: true }; }
    if (t.sponsor?.season === w.season) { t.budget += t.sponsor.perRound; core.ledger(w, t, t.sponsor.perRound, `Patrocínio: ${t.sponsor.name || 'patrocinador'}`); }
    // stadium upkeep and construction
    const upkeep = t.stadium.level * 55; t.budget -= upkeep; core.ledger(w, t, -upkeep, 'Manutenção do estádio');
    if (t.stadium.build && t.stadium.build.ready <= w.roundsPlayed) { t.stadium.level = t.stadium.build.to; t.stadium.build = null; core.log(w, `🏟 O novo estádio do ${t.name} está pronto: ${CAPACITY[t.stadium.level].toLocaleString('pt-PT')} lugares.`); w._events?.push({ type: 'stadium', clubId: t.id, level: t.stadium.level }); }
    // debt: interest and administration
    if (t.budget < 0) { const interest = Math.round(-t.budget * 0.03) + 40; t.budget -= interest; core.ledger(w, t, -interest, 'Juros da dívida'); }
    if (t.budget < DEBT_LIMIT[t.div]) t.debtRounds++; else t.debtRounds = 0;
    if (t.debtRounds === 2 && isHuman(w, t.id)) core.log(w, `⚠ O ${t.name} está em risco de falência: a direção exige que equilibres as contas já.`);
    if (t.debtRounds >= 3) administration(w, t);
  }
}
function administration(w, t) {
  t.debtRounds = 0;
  const best = [...t.players].filter(p => !p.loan).sort((a, b) => core.valuation(b) - core.valuation(a))[0];
  const buyers = w.clubs.filter(c => c.id !== t.id && !isHuman(w, c.id) && c.players.length < 25 && best && best.skill <= ({ 1: 50, 2: 43, 3: 35, 4: 27 }[c.div]) && c.budget > core.valuation(best) * 0.6 + 1000);
  if (best && buyers.length) { const b = buyers[Math.floor(Math.random() * buyers.length)]; try { core.transfer(w, t, b, best, Math.round(core.valuation(best) * 0.6)); } catch { /* ignore */ } }
  if (w.standings[t.id]) w.standings[t.id].pts -= 6;
  t.morale = clamp(t.morale - 10, 30, 100);
  t.administrations = (t.administrations || 0) + 1;
  core.log(w, `🚨 ${t.name} entrou em insolvência: venda forçada de ${best?.name || 'jogadores'} e 6 pontos de penalização.`);
  w._events?.push({ type: 'administration', clubId: t.id });
}
/** Season change: contracts run down; human clubs lose players they did not renew. */
function newSeason(w) {
  if (w.clubSeason === w.season) return;
  w.clubSeason = w.season;
  require('./transfers').aiSeasonClearOut(w);
  for (const t of w.clubs) {
    ensureClub(w, t);
    for (const p of [...t.players]) {
      if (p.loan) continue; // loaned players belong to another club
      p.contract = (p.contract ?? 2) - 1;
      if (p.contract > 0) continue;
      if (!isHuman(w, t.id) || t.players.length <= 16) { p.contract = 1 + Math.floor(Math.random() * 3); continue; }
      t.players = t.players.filter(x => x !== p);
      t.lineup = t.lineup.filter(id => id !== p.id);
      require('./transfers').seasonRelease(w, t, p);
      core.log(w, `👋 ${p.name} terminou contrato e saiu do ${t.name} a custo zero (agora é agente livre).`);
    }
    if (t.lineup.length !== 11) core.autoLineup(t);
    // sponsor objectives of the season that just ended
    const s = t.sponsor;
    if (s && s.season === w.season - 1 && s.bonus && s.met) { t.budget += s.bonus; core.ledger(w, t, s.bonus, `Prémio do patrocinador (${s.goal.label})`); core.log(w, `🤝 ${t.name} cumpriu o objetivo do patrocinador e recebeu ${s.bonus.toLocaleString('pt-PT')} contos.`); }
  }
}
/** Called before the season rolls over: evaluates sponsor objectives with the final table. */
function evaluateSponsors(w, finalDiv, cups) {
  for (const t of w.clubs) {
    const s = t.sponsor; if (!s?.goal || s.season !== w.season) continue;
    const table = w.clubs.filter(c => c.div === t.div).sort(core.tableCmp(w));
    const pos = table.findIndex(c => c.id === t.id);
    if (s.goal.key === 'promote') s.met = pos === 0;
    if (s.goal.key === 'top3') s.met = pos <= 2;
    if (s.goal.key === 'cupqf') s.met = !!cups?.nacional?.rounds?.some(r => r.games.length <= 4 && r.games.some(g => g.home === t.id || g.away === t.id));
  }
}
function view(w, t) {
  if (!t) return null; ensureClub(w, t);
  return {
    stadium: { ...t.stadium, capacity: capacity(t), next: t.stadium.level < 5 ? { capacity: CAPACITY[t.stadium.level + 1], cost: BUILD_COST[t.stadium.level + 1] } : null, lastCrowd: t.lastCrowd || 0, upkeep: t.stadium.level * 55 },
    sponsor: t.sponsor?.season === w.season ? t.sponsor : null, sponsorOffers: t.sponsor?.season === w.season && !(t.sponsor.auto && w.round < 3) ? [] : sponsorOffers(w, t),
    debt: { rounds: t.debtRounds, limit: DEBT_LIMIT[t.div], administrations: t.administrations || 0 },
    contracts: t.players.map(p => ({ id: p.id, contract: p.contract, wage: p.wage, ask: wageDemand(p, 2), tries: p.renewSeason === w.season ? p.renewTries || 0 : 0 }))
  };
}

module.exports = { ensureWorld, ensureClub, afterLeagueRound, newSeason, evaluateSponsors, upgradeStadium, setPrice, chooseSponsor, renew, view, matchday, wageDemand, CAPACITY };
