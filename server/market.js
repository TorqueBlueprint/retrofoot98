'use strict';
// RetroFoot '98 V13.2 · Mercado disputado: leilões ao vivo entre treinadores (e IA) e cláusulas de rescisão.
const core = require('./core');
const clamp = core.clamp;
const CAP = { 1: 50, 2: 43, 3: 35, 4: 27 };
const CLAUSE = { Baixa: { k: 1.6, wage: 0.9 }, Normal: { k: 2.5, wage: 1 }, Alta: { k: 4, wage: 1.25 } };
const isHuman = (w, clubId) => w.members.some(m => m.clubId === clubId);
const findPlayer = (w, pid) => { for (const c of w.clubs) { const p = c.players.find(x => x.id === pid); if (p) return { c, p }; } return null; };

// ---------------------------------------------------------------- release clauses
function clauseOf(w, c, p) {
  if (!isHuman(w, c.id)) return Math.round(core.valuation(p) * 2.2 / 50) * 50;
  return Math.round(core.valuation(p) * (CLAUSE[p.clauseLevel || 'Normal']?.k || 2.5) / 50) * 50;
}
function setClause(w, t, playerId, level) {
  const p = t.players.find(x => x.id === playerId); if (!p) throw Error('Jogador inválido.');
  if (!core.own(CLAUSE, level)) throw Error('Nível de cláusula inválido.');
  if (p.loan) throw Error('Jogador emprestado: a cláusula é a do clube dele.');   // V21: it changed a wage paid by two clubs
  // work from the wage the player earns now (it may have grown since signing), not an old base
  const base = p.wage / (CLAUSE[p.clauseLevel || 'Normal']?.wage || 1);
  p.baseWage = Math.round(base);
  p.clauseLevel = level;
  p.wage = Math.max(7, Math.round(base * CLAUSE[level].wage));
}
function payClause(w, buyer, playerId) {
  const f = findPlayer(w, playerId); if (!f) throw Error('Jogador não encontrado.');
  const { c: seller, p } = f;
  if (seller.id === buyer.id) throw Error('O jogador já é teu.');
  if (p.loan) throw Error('Jogador emprestado: a cláusula não se aplica.');
  if (buyer.clauseAt === w.roundsPlayed) throw Error('Só podes pagar uma cláusula por jornada.');
  if ((p.protectedUntil || -1) > w.roundsPlayed) throw Error('Jogador transferido há pouco tempo: está protegido durante 4 jornadas.');
  if (w.auctions?.some(a => a.status === 'open' && a.playerId === p.id)) throw Error('Este jogador está em leilão.');
  const T = require('./transfers');
  T.requireWindow(w);
  const why = T.refusal(p, buyer, seller); if (why) throw Error(why);
  if (!isHuman(w, seller.id) && seller.players.filter(q => q.pos === p.pos).length <= core.SQUAD_MIN[p.pos]) throw Error(`O ${seller.name} não tem mais ${p.pos === 'G' ? 'guarda-redes' : 'jogadores nessa posição'}: a cláusula fica bloqueada até contratarem outro.`);
  const newWage = T.wageDemand(p, buyer, seller); T.checkWages(w, buyer, newWage);
  const amount = clauseOf(w, seller, p);
  core.transfer(w, seller, buyer, p, amount); // validates budget, squad sizes, division cap
  p.wage = newWage; p.baseWage = newWage; p.contract = Math.max(p.contract ?? 2, 3);
  p.protectedUntil = w.roundsPlayed + 4; p.clauseLevel = 'Normal';
  p.listPrice = null;
  buyer.clauseAt = w.roundsPlayed;
  core.log(w, `💥 Cláusula de rescisão paga! O ${buyer.name} levou ${p.name} do ${seller.name} por ${amount.toLocaleString('pt-PT')} contos.`);
  return { amount, from: seller.name };
}

// ---------------------------------------------------------------- auctions
function leadingTotal(w, clubId, except) {
  return (w.auctions || []).filter(a => a.status === 'open' && a.bidderId === clubId && a.id !== except).reduce((s, a) => s + a.bid, 0);
}
function createAuction(w, t, playerId, start, rounds) {
  w.auctions ||= [];
  require('./transfers').requireWindow(w);
  const p = t.players.find(x => x.id === playerId); if (!p) throw Error('Jogador inválido.');
  if (p.loan) throw Error('Um jogador emprestado não pode ir a leilão.');
  if ((p.noResaleUntil || 0) > w.roundsPlayed) throw Error(`${p.name} foi contratado há pouco e ainda não pode ser revendido.`);
  if (t.players.length <= 15) throw Error('Plantel curto demais para leiloar jogadores.');
  if (w.auctions.some(a => a.status === 'open' && a.playerId === p.id)) throw Error('Este jogador já está em leilão.');
  if (w.auctions.filter(a => a.status === 'open' && a.sellerId === t.id).length >= 3) throw Error('Máximo de 3 leilões abertos por clube.');
  const s = Math.round(Number(start)); if (!Number.isFinite(s) || s < 100 || s > 5e6) throw Error('Base de licitação inválida (entre 100 e 5 000 000 contos).');
  let r = clamp(Number(rounds) | 0 || 1, 1, 3);
  // the auction has to end while the transfer window is still open
  const T = require('./transfers'), win = T.windowInfo(w);
  if (win.closesAfter) r = Math.max(1, Math.min(r, win.closesAfter - w.round));
  const a = { id: core.id(), playerId: p.id, playerName: p.name, pos: p.pos, skill: p.skill, age: p.age, sellerId: t.id, start: s, bid: 0, bidderId: null, bids: [], endsAt: w.roundsPlayed + r, status: 'open', createdAt: Date.now() };
  w.auctions.unshift(a); w.auctions = w.auctions.slice(0, 120);
  p.listPrice = null;
  core.log(w, `🔨 Leilão aberto: ${p.name} (${t.name}) com base de ${s.toLocaleString('pt-PT')} contos. Termina após ${r} jornada(s).`);
  return a;
}
function minNext(a) { return a.bid ? a.bid + Math.max(100, Math.round(a.bid * 0.05 / 50) * 50) : a.start; }
function bid(w, t, auctionId, amount) {
  const a = (w.auctions || []).find(x => x.id === auctionId && x.status === 'open'); if (!a) throw Error('Leilão já fechado.');
  if (a.sellerId === t.id) throw Error('Não podes licitar no teu próprio leilão.');
  const f = findPlayer(w, a.playerId); if (!f || f.c.id !== a.sellerId) throw Error('Jogador já indisponível.');
  const v = Math.round(Number(amount)); if (!Number.isFinite(v) || v < minNext(a)) throw Error(`A licitação mínima é ${minNext(a).toLocaleString('pt-PT')} contos.`);
  if (f.p.skill > CAP[t.div]) throw Error('Força acima do teto da tua divisão.');
  if (isHuman(w, a.sellerId) && isHuman(w, t.id)) { const floor = require('./transfers').minHumanPrice(w, t, f.c, f.p); if (v < floor) throw Error(`Entre treinadores a licitação mínima é metade do valor de mercado (${floor.toLocaleString('pt-PT')} contos).`); }
  const why = require('./transfers').refusal(f.p, t, core.club(w, a.sellerId)); if (why) throw Error(why);
  if (t.players.length >= 25) throw Error('Plantel cheio.');
  // V21: said at once; before, a winning bid over the board's wage limit was dropped without a word when the auction closed
  { const T = require('./transfers'); T.checkWages(w, t, T.wageDemand(f.p, t, f.c)); }
  if (t.budget < v + 600 + leadingTotal(w, t.id, a.id)) throw Error('Saldo insuficiente (conta também com as tuas licitações a ganhar noutros leilões).');
  const prev = a.bidderId;
  a.bid = v; a.bidderId = t.id; a.bids.unshift({ clubId: t.id, amount: v, at: Date.now() }); a.bids = a.bids.slice(0, 30);
  // anti-sniping: a bid in the last round keeps the auction open at least until the end of the next round
  // (V21: it used to set the same round again, so a bid during the last matches could not be answered)
  if (a.endsAt <= w.roundsPlayed + 1 && w.stage === 'live') a.endsAt = w.roundsPlayed + 2;
  core.log(w, `🔨 ${t.name} licitou ${v.toLocaleString('pt-PT')} contos por ${a.playerName}${prev && prev !== t.id ? ` (ultrapassou o ${core.club(w, prev)?.name})` : ''}.`);
  return a;
}
/**
 * V22: how AI clubs bid. Each auction has one ceiling for all of them (`aiLimit`, a share of what the player is worth
 * to an AI club; now and then nobody is very interested and it is low: that is the bargain a patient coach finds).
 * A coach in front with a low bid is answered almost every round, with a bid at a sensible level and not just the
 * minimum step: before, the minimum bid won one auction in five at 55% of the value. Among themselves the AI clubs
 * raise slowly, as before.
 */
function aiBids(w) {
  const T = require('./transfers');
  for (const a of (w.auctions || []).filter(x => x.status === 'open')) {
    const f = findPlayer(w, a.playerId); if (!f) continue;
    const worth = T.aiWorth(w, f.p);
    a.aiLimit ??= r50(worth * (Math.random() < QUIET_AUCTION ? 0.62 + Math.random() * 0.16 : 0.84 + Math.random() * 0.16));
    const sellerClub = core.club(w, a.sellerId);
    for (let k = 0; k < 2; k++) {
      const next = minNext(a);
      if (next > a.aiLimit) break;
      const human = a.bidderId && isHuman(w, a.bidderId);
      if (Math.random() < (human ? 0.12 : 0.45)) break;
      const buyers = w.clubs.filter(c => !isHuman(w, c.id) && c.id !== a.sellerId && c.id !== a.bidderId && !T.refusal(f.p, c, sellerClub) && c.players.length < 25 && c.budget > a.aiLimit + 1400);
      const buyer = buyers[Math.floor(Math.random() * buyers.length)]; if (!buyer) break;
      const amount = human ? Math.max(next, Math.min(a.aiLimit, r50(worth * (0.7 + Math.random() * 0.1)))) : next;
      a.bid = amount; a.bidderId = buyer.id; a.bids.unshift({ clubId: buyer.id, amount, at: Date.now(), ai: true }); a.bids = a.bids.slice(0, 30);
    }
  }
}
const QUIET_AUCTION = 0.15;
const r50 = x => Math.max(50, Math.round(x / 50) * 50);
function aiList(w) {
  w.auctions ||= [];
  if (!require('./transfers').windowOpen(w)) return;
  if (w.auctions.filter(a => a.status === 'open').length >= 8) return;
  const bots = w.clubs.filter(c => !isHuman(w, c.id) && c.players.length > 17);
  for (let k = 0; k < 2; k++) {
    const c = bots[Math.floor(Math.random() * bots.length)]; if (!c) return;
    const p = [...c.players].filter(x => !x.loan && !w.auctions.some(a => a.status === 'open' && a.playerId === x.id) && c.players.filter(q => q.pos === x.pos).length > core.SQUAD_MIN[x.pos]).sort(() => Math.random() - 0.5)[0]; if (!p) continue;
    try {
      // V22: an AI club does not let a player go for the opening bid. The reserve is not shown (the auction list only
      // says whether it was reached). Usually near the value; a club in debt, or one in a hurry, takes less.
      const v = core.valuation(p), hurry = c.budget < 0 || Math.random() < QUIET_AUCTION;
      const a = createAuction(w, c, p.id, r50(v * 0.6), 2);
      a.reserve = r50(v * (hurry ? 0.66 + Math.random() * 0.12 : 0.82 + Math.random() * 0.13));
    } catch { /* skip */ }
  }
}
/** End of a round: AI bids, then auctions that reached their deadline are settled. */
function settle(w, onWin) {
  aiBids(w);
  for (const a of (w.auctions || []).filter(x => x.status === 'open' && x.endsAt <= w.roundsPlayed)) {
    const seller = core.club(w, a.sellerId), f = findPlayer(w, a.playerId);
    if (!f || f.c.id !== a.sellerId) { a.status = 'cancelled'; continue; }
    // V22: below the reserve of an AI seller nobody takes the player home
    if (a.reserve && a.bid && a.bid < a.reserve) {
      a.status = 'unsold';
      core.log(w, `🔨 Leilão de ${a.playerName}: a melhor licitação (${a.bid.toLocaleString('pt-PT')} contos) ficou abaixo do preço de reserva do ${seller?.name}. Não foi vendido.`);
      continue;
    }
    // highest valid bid wins; if the leader can no longer pay, the next distinct bidder is tried
    const tried = new Set(); let done = false;
    for (const b of [{ clubId: a.bidderId, amount: a.bid }, ...a.bids]) {
      if (!b.clubId || tried.has(b.clubId)) continue; tried.add(b.clubId);
      const buyer = core.club(w, b.clubId);
      try {
        const T = require('./transfers'); if (T.refusal(f.p, buyer, seller)) throw Error('recusa');
        if (isHuman(w, seller.id) && isHuman(w, buyer.id) && b.amount < T.minHumanPrice(w, buyer, seller, f.p)) throw Error('abaixo do mínimo');
        const newWage = T.wageDemand(f.p, buyer, seller); T.checkWages(w, buyer, newWage);
        core.transfer(w, seller, buyer, f.p, b.amount);
        f.p.wage = newWage; f.p.baseWage = newWage; f.p.contract = Math.max(f.p.contract ?? 2, 3);
        f.p.protectedUntil = w.roundsPlayed + 4;
        a.status = 'sold'; a.bid = b.amount; a.bidderId = b.clubId; done = true;
        core.log(w, `🔨 Vendido! ${a.playerName} foi para o ${buyer.name} por ${b.amount.toLocaleString('pt-PT')} contos.`);
        onWin?.(buyer, a);
        break;
      } catch { /* try next bidder */ }
    }
    if (!done) { a.status = 'unsold'; core.log(w, `🔨 Leilão de ${a.playerName} terminou sem comprador.`); }
  }
  aiList(w);
}
function cancel(w, t, auctionId) {
  const a = (w.auctions || []).find(x => x.id === auctionId && x.status === 'open' && x.sellerId === t.id);
  if (!a) throw Error('Leilão não encontrado.');
  if (a.bidderId) throw Error('Já há licitações: o leilão não pode ser cancelado.');
  a.status = 'cancelled';
}
function view(w) {
  return (w.auctions || []).filter(a => a.status === 'open' || (Date.now() - a.createdAt < 3 * 86400000)).slice(0, 60)
    // V22: the reserve and the AI ceiling stay on the server; the list only says whether the reserve was reached
    .map(({ reserve, aiLimit, ...a }) => ({ ...a, minNext: minNext(a), bids: a.bids.slice(0, 8), ...(reserve ? { reserveMet: a.bid >= reserve } : {}) }));
}

module.exports = { CLAUSE, clauseOf, setClause, payClause, createAuction, bid, settle, cancel, view, minNext };
