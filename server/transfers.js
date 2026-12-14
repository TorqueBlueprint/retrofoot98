'use strict';
// RetroFoot '98 V14 · Mercado realista.
// Janelas de transferências, preço pedido pela IA (com jogadores intocáveis), negociação com paciência limitada,
// propostas da IA pelos jogadores dos treinadores, salário pedido pelo jogador, vontade de mudar de clube,
// teto salarial da direção, regras anti-conluio entre treinadores e agentes livres.
const core = require('./core');
const clamp = core.clamp;
const CAP = { 1: 50, 2: 43, 3: 35, 4: 27 };
// Janelas (índice da jornada, inclusive): jornadas 1–5 (verão) e 12–15 (inverno).
const WINDOWS = [[0, 4], [11, 14]];
const WAGE_CAP = { 1: 2400, 2: 1500, 3: 950, 4: 450 };
const MIN_AT = { G: 2, D: 5, M: 5, A: 3 };
const SURPLUS_AT = { G: 2, D: 6, M: 6, A: 4 };
const NEED_AT = { G: 1, D: 4, M: 4, A: 2 };
const isHuman = (w, clubId) => w.members.some(m => m.clubId === clubId);
const r50 = x => Math.max(50, Math.round(x / 50) * 50);
const rnd = (a, b) => a + Math.random() * (b - a);
const fmt = n => Math.round(n).toLocaleString('pt-PT');

/** Instalments a club still has to pay for earlier purchases. */
function owedInstalments(w, clubId) {
  return (w.transferNews || []).filter(x => x.type === 'instalment' && x.buyer === clubId).reduce((a, x) => a + (x.amount || 0), 0);
}
// ---------------------------------------------------------------- windows
function windowOpen(w) {
  if (w.options?.windows === false) return true;
  return WINDOWS.some(([a, b]) => w.round >= a && w.round <= b);
}
function windowInfo(w) {
  if (w.options?.windows === false) return { open: true, always: true, text: 'Mercado sempre aberto neste mundo.' };
  const cur = WINDOWS.find(([a, b]) => w.round >= a && w.round <= b);
  if (cur) return { open: true, closesAfter: cur[1] + 1, text: `Mercado aberto até à jornada ${cur[1] + 1}.` };
  const next = WINDOWS.find(([a]) => a > w.round);
  return { open: false, opensAt: next ? next[0] + 1 : 1, text: next ? `Mercado fechado: abre na jornada ${next[0] + 1}. Agentes livres podem ser contratados a qualquer altura.` : 'Mercado fechado até à próxima época. Agentes livres podem ser contratados a qualquer altura.' };
}
function requireWindow(w) {
  if (!windowOpen(w)) throw Error(windowInfo(w).text);
}

// ---------------------------------------------------------------- wages and willingness
const wageBill = t => t.players.reduce((a, p) => a + (p.wage || 0), 0);
const wageCap = t => Math.round(WAGE_CAP[t.div] * (1 + Math.max(0, (t.stadium?.level || 1) - 1) * 0.06));
/** Salário que o jogador pede para assinar pelo clube comprador. */
function wageDemand(p, buyer, seller) {
  const divK = { 1: 1.25, 2: 1.05, 3: 0.9, 4: 0.8 }[buyer.div] || 1;
  let d = p.skill * p.skill * 0.04 * divK * (p.age < 30 ? 1.05 : 0.9);
  if (seller && buyer.div < seller.div) d = Math.max(d, (p.wage || 0) * 1.25);
  d = Math.max(d, (p.wage || 0) * 1.05);
  return Math.max(7, Math.round(d));
}
/** Motivo pelo qual o jogador recusa mudar, ou null. */
function refusal(p, buyer, seller) {
  if (p.skill > CAP[buyer.div]) return `${p.name} é forte demais para a ${buyer.div}.ª Divisão (teto ${CAP[buyer.div]}).`;
  if (seller && buyer.div >= seller.div + 2 && p.age < 31) return `${p.name} não aceita descer duas divisões.`;
  return null;
}
function checkWages(w, buyer, newWage) {
  if (!isHuman(w, buyer.id)) return;
  const after = wageBill(buyer) + newWage, cap = wageCap(buyer);
  if (after > cap) throw Error(`A direção não aprova: a massa salarial passaria para ${fmt(after)} por jornada (limite ${fmt(cap)}). Vende ou dispensa alguém primeiro.`);
}

// ---------------------------------------------------------------- AI as seller
function importance(seller, p) {
  const same = seller.players.filter(q => q.pos === p.pos).sort((a, b) => b.skill - a.skill);
  const rank = same.indexOf(p);
  const best = [...seller.players].sort((a, b) => b.skill - a.skill).slice(0, 3).includes(p);
  return { rank, starter: seller.lineup.includes(p.id) || rank < NEED_AT[p.pos], best, surplus: same.length > SURPLUS_AT[p.pos] && rank >= NEED_AT[p.pos], count: same.length };
}
function askingPrice(w, seller, p) {
  const v = core.valuation(p), im = importance(seller, p);
  let k = im.best ? 1.6 : im.starter ? 1.3 : im.surplus ? 0.9 : 1.1;
  if (seller.budget < 0) k *= 0.85;
  if ((p.contract ?? 2) <= 1) k *= 0.88;
  if (p.unhappy) k = Math.min(k, 0.85); // the player asked to leave
  return r50(v * k);
}
function aiSellBlock(w, seller, p) {
  if (seller.players.length <= 16) return 'O clube tem o plantel curto e não vende ninguém.';
  if (importance(seller, p).count <= MIN_AT[p.pos]) return 'O clube não pode ficar sem jogadores nesta posição.';
  return null;
}
function settle(w, o) {
  if (!windowOpen(w)) { o.status = 'expired'; o.turn = 'none'; o.note = 'O mercado fechou antes de o negócio ficar fechado.'; return; }
  const buyer = core.club(w, o.buyerId), seller = core.club(w, o.sellerId);
  const p = seller?.players.find(x => x.id === o.playerId);
  if (!buyer || !p) throw Error('O jogador deixou de estar disponível.');
  const why = refusal(p, buyer, seller); if (why) throw Error(why);
  const newWage = o.kind === 'buy' ? wageDemand(p, buyer, seller) : 0;
  if (o.kind === 'buy') checkWages(w, buyer, newWage);
  else checkWages(w, buyer, Math.round((p.wage || 0) * (o.wageShare || 100) / 100));
  core.fulfill(w, o);
  if (o.kind === 'buy') { p.wage = newWage; p.baseWage = newWage; p.contract = Math.max(p.contract ?? 2, 3); p.clauseLevel = 'Normal'; }
  p.listPrice = null; delete p.unhappy;
  o.status = 'completed'; o.turn = 'none';
  // anti-conluio: negócios entre treinadores muito abaixo do valor ficam registados nas notícias
  if (isHuman(w, buyer.id) && isHuman(w, seller.id) && o.kind === 'buy' && o.amount < core.valuation(p) * 0.8)
    core.log(w, `⚠ Negócio entre treinadores abaixo do valor de mercado: ${p.name} por ${fmt(o.amount)} contos (vale cerca de ${fmt(core.valuation(p))}).`);
}
/** Resposta do diretor desportivo de um clube da IA a uma proposta (compra ou empréstimo). */
function aiAsSeller(w, o) {
  const seller = core.club(w, o.sellerId), buyer = core.club(w, o.buyerId);
  const p = seller.players.find(x => x.id === o.playerId);
  const reject = note => { o.status = 'rejected'; o.turn = 'none'; o.note = note; };
  if (!p) return reject('O jogador já não está disponível.');
  const block = aiSellBlock(w, seller, p); if (block) return reject(block);
  const why = refusal(p, buyer, seller); if (why) return reject(why);
  o.rounds = (o.rounds || 0) + 1;
  if (o.kind === 'loan') {
    if (importance(seller, p).starter) return reject('É titular: o clube não o empresta.');
    const floor = r50(core.valuation(p) * 0.04);
    const optionMin = askingPrice(w, seller, p);
    if (o.option > 0 && o.option < optionMin) {
      if (o.rounds >= 3) return reject('O clube desistiu do empréstimo.');
      o.option = optionMin; o.amount = Math.max(o.amount, floor); o.wageShare = Math.max(50, o.wageShare); o.turn = 'buyer';
      o.note = `O clube só aceita uma opção de compra de pelo menos ${fmt(optionMin)} contos (ou empréstimo sem opção).`;
      return;
    }
    if (o.amount >= floor && o.wageShare >= 50) { try { settle(w, o); } catch (e) { reject(e.message); } return; }
    if (o.rounds >= 3) return reject('O clube desistiu do empréstimo.');
    o.amount = floor; o.wageShare = Math.max(50, o.wageShare); o.turn = 'buyer'; o.note = `O clube aceita emprestar por ${fmt(floor)} contos, com pelo menos metade do salário pago por ti.`;
    return;
  }
  const ask = o.ask || askingPrice(w, seller, p);
  o.ask = ask;
  if (o.amount >= ask) { try { settle(w, o); } catch (e) { reject(e.message); } return; }
  if (o.rounds >= 4) { (seller.noTalks ||= {})[buyer.id + ':' + p.id] = w.roundsPlayed + 3; return reject('O clube perdeu a paciência e fechou as negociações (3 jornadas).'); }
  if (o.amount < ask * 0.55) return reject(`Oferta insuficiente. O clube nem responde a menos de metade do que pede.`);
  // cada ronda o clube desce um pouco, mas nunca abaixo de 92% do preço inicial
  const next = o.rounds >= 2 ? Math.max(r50(ask * 0.92), r50((ask + o.amount) / 2 + ask * 0.06)) : ask;
  o.ask = Math.min(ask, next); o.amount = o.ask; o.turn = 'buyer';
  o.note = o.rounds >= 2 ? `O clube baixou para ${fmt(o.ask)} contos. Última oportunidade antes de perder a paciência.` : `O diretor desportivo pede ${fmt(o.ask)} contos.`;
}

// ---------------------------------------------------------------- AI as buyer (offers for the coaches' players)
function aiAsBuyer(w, o) {
  const reject = note => { o.status = 'rejected'; o.turn = 'none'; o.note = note; };
  o.rounds = (o.rounds || 0) + 1;
  if (o.amount <= o.maxPay) { try { settle(w, o); } catch (e) { reject(e.message); } return; }
  if (o.rounds >= 3) return reject('O clube comprador desistiu: o preço é alto demais.');
  const counter = r50(Math.min(o.maxPay, (o.amount + o.maxPay) / 2));
  o.amount = counter; o.turn = 'seller'; o.note = `O clube sobe a proposta para ${fmt(counter)} contos.`;
}
function aiOffersForHumans(w) {
  if (!windowOpen(w)) return;
  for (const t of w.clubs.filter(c => isHuman(w, c.id))) {
    if (Math.random() > 0.4) continue;
    if (w.offers.some(o => o.ai && o.sellerId === t.id && o.status === 'pending')) continue;
    if (t.players.length <= 16) continue;
    const pool = [...t.players].filter(p => !p.loan && (p.noResaleUntil || 0) <= w.roundsPlayed).sort((a, b) => core.valuation(b) - core.valuation(a)).slice(0, 10);
    const p = pool[Math.floor(Math.random() * pool.length)]; if (!p) continue;
    const value = aiWorth(w, p);
    const buyers = w.clubs.filter(c => !isHuman(w, c.id) && c.id !== t.id && !refusal(p, c, t) && c.players.length < 24 && c.budget > value * 1.2 + 3000);
    const buyer = buyers[Math.floor(Math.random() * buyers.length)]; if (!buyer) continue;
    // V22: an opening offer under the value and a ceiling a little over it (it went up to 1.4x: countering every
    // offer sold players for a third more than any club would ask for them)
    const amount = r50(value * rnd(0.8, 1));
    const o = { id: core.id(), buyerId: buyer.id, sellerId: t.id, playerId: p.id, playerName: p.name, kind: 'buy', amount, installments: 0, sellOn: 0, duration: 0, wageShare: 0, option: 0, status: 'pending', turn: 'seller', createdRound: w.roundsPlayed, expires: w.roundsPlayed + 2, ai: true, maxPay: r50(value * rnd(0.98, 1.15)), note: `O ${buyer.name} quer contratar ${p.name}.` };
    w.offers.unshift(o); w.offers = w.offers.slice(0, 150);
    core.log(w, `📨 O ${buyer.name} fez uma proposta de ${fmt(amount)} contos por ${p.name} (${t.name}).`);
  }
}
/**
 * V21: what a player is worth to an AI buyer. Someone a coach signed without a fee, this season or the last one, is
 * not bought back for a full fee: signing free agents and selling them on paid a 4th-division club years of income.
 */
function aiWorth(w, p) {
  const since = p.freeSigned !== undefined ? w.season - p.freeSigned : 99;
  const v = core.valuation(p) * (since <= 1 ? 0.3 : p.callUp && since <= 3 ? 0.6 : 1);
  // V22: cooling-off. For a season after a coach bought him, AI clubs know the fee and pay at most 10% over it:
  // buying low and selling at once for the full value was a money machine. Held for a season, he is worth his value.
  return flipping(w, p) ? Math.min(v, p.paid.a * FLIP_MARGIN) : v;
}
const FLIP_ROUNDS = 24, FLIP_MARGIN = 1.1;
const flipping = (w, p) => !!p.paid && (w.roundsPlayed || 0) - p.paid.at < FLIP_ROUNDS;
/** V22: the most an AI club pays for a player a coach lists for sale, and the chance per round at a given price. */
const LIST_MAX = 1.05;
function listedChance(worth, price) {
  const r = price / Math.max(1, worth);
  return r > LIST_MAX ? 0 : clamp(0.6 - (r - 0.85) * 2.4, 0.1, 0.6);
}
function expireOffers(w) {
  for (const o of w.offers) if (o.status === 'pending' && w.roundsPlayed - (o.createdRound ?? w.roundsPlayed) >= 3) { o.status = 'expired'; o.turn = 'none'; o.note = 'A proposta expirou sem resposta.'; }
}

// ---------------------------------------------------------------- offers made by coaches
/** Half of the market value the buyer can see (estimated with the buyer's scouting knowledge). */
function minHumanPrice(w, buyer, seller, p) {
  const youth = require('./youth');
  const k = youth.knowledge(w, buyer, seller, p.id);
  const { est } = youth.estimate(buyer, p, k);
  return r50(core.valuation({ ...p, skill: est, pot: k >= 3 ? p.pot : undefined }) * 0.5);
}
/** Valida uma proposta de um treinador e devolve o objeto da proposta. */
function buildOffer(w, team, data) {
  const seller = w.clubs.find(c => c.players.some(p => p.id === data.playerId));
  if (!seller || seller.id === team.id) throw Error('Jogador não disponível.');
  const p = seller.players.find(x => x.id === data.playerId);
  if (p.loan) throw Error('Jogador emprestado.');
  requireWindow(w);
  const kind = data.kind === 'loan' ? 'loan' : 'buy';
  const amount = core.number(data.amount, 0, 99999999);
  const installments = kind === 'buy' ? core.number(data.installments, 0, amount) : 0;
  const duration = kind === 'loan' && [4, 8, 12, 24].includes(Number(data.duration)) ? Number(data.duration) : 8;
  const wageShare = kind === 'loan' && [25, 50, 75, 100].includes(Number(data.wageShare)) ? Number(data.wageShare) : 75;
  const sellOn = kind === 'buy' ? core.number(data.sellOn, 0, 25) : 0;
  const option = kind === 'loan' ? core.number(data.option, 0, 99999999) : 0;
  if (amount <= 0) throw Error('Indica um valor.');
  if (installments > amount * 0.5) throw Error('No máximo metade do valor pode ficar para pagar mais tarde.');
  const owed = owedInstalments(w, team.id);
  if (team.budget - owed < amount - installments + 600) throw Error(owed ? `Orçamento insuficiente: ainda deves ${fmt(owed)} contos em prestações.` : 'Orçamento insuficiente para esta proposta e a reserva mínima.');
  // what is left after paying now must cover at least half of everything still to be paid later
  if (installments && team.budget - (amount - installments) - 600 < (owed + installments) * 0.5) throw Error('Dívida a prestações demasiado alta para o teu saldo. Paga mais agora ou espera pelas prestações em curso.');
  if (p.skill > CAP[team.div] + (kind === 'loan' ? 4 : 0)) throw Error('Força acima do teto desta divisão.');
  if (team.players.length >= 25) throw Error('Plantel cheio (máximo 25).');
  if (seller.players.length <= 14) throw Error('O clube vendedor tem poucos jogadores.');
  if (w.offers.some(o => o.playerId === p.id && o.status === 'pending' && o.buyerId === team.id)) throw Error('Já tens uma proposta em curso por este jogador.');
  if ((seller.noTalks?.[team.id + ':' + p.id] || -1) > w.roundsPlayed) throw Error('Este clube não quer voltar a negociar contigo por este jogador tão cedo.');
  if (isHuman(w, seller.id)) {
    const floor = minHumanPrice(w, team, seller, p);
    if (kind === 'buy' && amount < floor) throw Error(`Entre treinadores o preço mínimo é metade do valor de mercado (${fmt(floor)} contos).`);
    if (kind === 'loan' && option && amount + option < floor) throw Error(`Entre treinadores, empréstimo + opção de compra têm de somar pelo menos metade do valor de mercado (${fmt(floor)} contos).`);
    if ((p.noResaleUntil || 0) > w.roundsPlayed) throw Error(`${p.name} foi contratado há pouco e não pode ser revendido a outro treinador antes da jornada ${p.noResaleUntil - w.roundsPlayed + w.round + 1}.`);
  }
  const why = refusal(p, team, seller); if (why) throw Error(why);
  return { id: core.id(), buyerId: team.id, sellerId: seller.id, playerId: p.id, playerName: p.name, kind, amount, installments, sellOn, duration, wageShare, option, status: 'pending', turn: 'seller', createdRound: w.roundsPlayed };
}
/** Depois de criada ou de uma contraproposta: a IA responde logo quando é a vez dela. */
function aiTurn(w, o) {
  if (o.status !== 'pending') return;
  const waiting = o.turn === 'buyer' ? o.buyerId : o.sellerId;
  if (isHuman(w, waiting)) return;
  if (o.turn === 'seller') aiAsSeller(w, o); else if (o.ai) aiAsBuyer(w, o);
}
function respond(w, team, data) {
  const o = w.offers.find(x => x.id === data.offerId);
  if (!o || o.status !== 'pending') throw Error('Proposta não disponível.');
  const expected = o.turn === 'buyer' ? o.buyerId : o.sellerId;
  if (team.id !== expected) throw Error('Não és o destinatário desta decisão.');
  if (data.decision === 'reject') { o.status = 'rejected'; o.turn = 'none'; core.log(w, `Proposta por ${o.playerName} recusada.`); return; }
  if (data.decision === 'counter') {
    const next = core.number(data.amount, 0, 99999999); if (next <= 0) throw Error('Indica um valor válido.');
    const p = core.club(w, o.sellerId)?.players.find(x => x.id === o.playerId);
    if (p && isHuman(w, o.buyerId) && isHuman(w, o.sellerId) && (o.kind === 'buy' || o.option) && next + (o.kind === 'loan' ? o.option || 0 : 0) < minHumanPrice(w, core.club(w, o.buyerId), core.club(w, o.sellerId), p)) throw Error('Entre treinadores o preço mínimo é metade do valor de mercado.');
    o.amount = next; o.turn = o.turn === 'buyer' ? 'seller' : 'buyer'; o.note = 'Nova contraproposta.';
    aiTurn(w, o); return;
  }
  if (data.decision === 'accept') { requireWindow(w); settle(w, o); return; }
  throw Error('Decisão inválida.');
}

// ---------------------------------------------------------------- free agents
function freeAgentAsk(p) { return Math.max(7, Math.round(p.skill * p.skill * 0.034 * (p.age < 30 ? 1 : 0.85))); }
function ensureFreeAgents(w) {
  if (w.freeAgents) return;
  w.freeAgents = [];
  const powers = [35, 30, 27, 23, 20, 17];
  for (let i = 0; i < 18; i++) {
    const pos = ['G', 'D', 'D', 'M', 'M', 'A'][i % 6];
    const used = new Set(w.clubs.flatMap(c => c.players.map(p => p.name)));
    const pools = core.seed.RETRO_DB[w.country]?.names || core.seed.RETRO_DB.PT.names;
    const p = core.newPlayer(require('./names').randomName(pools, used), pos, w.country, powers[i % powers.length], false);
    p.age = 27 + Math.floor(Math.random() * 7); p.contract = 0;
    addFree(w, p);
  }
}
function addFree(w, p) {
  w.freeAgents ||= [];
  const base = freeAgentAsk(p);
  Object.assign(p, { listPrice: null, loan: null, clauseLevel: 'Normal', contract: 0, ask: base, freeSince: w.roundsPlayed || 0, tries: {} });
  p.pot ??= p.skill;   // V21: set here, not by chance the next time the save is loaded
  w.freeAgents.unshift(p); w.freeAgents = w.freeAgents.slice(0, 60);
}
function signFree(w, t, playerId, wage) {
  ensureFreeAgents(w);
  const p = w.freeAgents.find(x => x.id === playerId); if (!p) throw Error('Agente livre já não está disponível.');
  if (t.players.length >= 25) throw Error('Plantel cheio (máximo 25).');
  if (p.skill > CAP[t.div]) throw Error(`Força acima do teto da ${t.div}.ª Divisão.`);
  wage = Math.round(Number(wage)); if (!Number.isFinite(wage) || !(wage > 0)) throw Error('Indica um salário.');
  if (p.releasedBy === t.id && (p.releasedUntil || 0) > w.roundsPlayed) throw Error(`${p.name} saiu do teu clube há pouco e não quer voltar esta época.`);
  p.tries ||= {}; const tries = p.tries[t.id] || 0;
  if (tries >= 3) throw Error(`${p.name} já não quer negociar contigo.`);
  const bonus = wage * 6;
  if (t.budget < bonus + 600) throw Error(`Precisas de ${fmt(bonus + 600)} contos (prémio de assinatura de 6 salários + reserva).`);
  p.tries[t.id] = tries + 1;
  if (wage < p.ask * 0.95) return { ok: false, ask: p.ask };
  checkWages(w, t, wage);
  w.freeAgents = w.freeAgents.filter(x => x !== p);
  t.budget -= bonus; core.ledger(w, t, -bonus, `Prémio de assinatura: ${p.name}`);
  const asked = p.ask;
  Object.assign(p, { wage, baseWage: wage, contract: 2, morale: 75, fitness: Math.min(p.fitness ?? 90, 90), freeSigned: w.season, noResaleUntil: (w.roundsPlayed || 0) + 6 });
  delete p.ask; delete p.tries; delete p.freeSince;
  t.players.push(p); core.repairLineup(w, t);
  core.log(w, `✍ ${t.name} contratou o agente livre ${p.name} (${p.pos}, força ${p.skill}).`);
  return { ok: true, ask: asked };
}
function freeAgentsRound(w) {
  ensureFreeAgents(w);
  for (const p of w.freeAgents) p.ask = Math.max(Math.round(freeAgentAsk(p) * 0.6), Math.round(p.ask * 0.95));
  // a AI contrata quem lhe faz falta
  if (Math.random() < 0.3) {
    const bots = w.clubs.filter(c => !isHuman(w, c.id) && c.players.length < 19);
    const c = bots[Math.floor(Math.random() * bots.length)];
    const p = c && w.freeAgents.filter(x => x.skill <= CAP[c.div]).sort((a, b) => b.skill - a.skill)[0];
    if (p) { w.freeAgents = w.freeAgents.filter(x => x !== p); Object.assign(p, { wage: p.ask, contract: 2 }); delete p.ask; delete p.tries; delete p.freeSince; c.players.push(p); core.autoLineup(c); core.log(w, `✍ ${c.name} contratou o agente livre ${p.name}.`); }
  }
  // quem fica muito tempo sem clube retira-se
  w.freeAgents = w.freeAgents.filter(p => (w.roundsPlayed - (p.freeSince || 0)) < 30 || p.age < 33);
}
function seasonRelease(w, t, p) { addFree(w, p); }
/** V21: players without a club grow older like everybody else (they stayed 30 for ever) and retire at 36. */
function newSeason(w) {
  for (const p of w.freeAgents || []) { p.age++; require('./youth').decline(p); p.ask = Math.min(p.ask ?? Infinity, freeAgentAsk(p)); }
  w.freeAgents = (w.freeAgents || []).filter(p => p.age < 36);
}
/** Rescindir com um jogador: paga metade do que falta do contrato (salário × jornadas restantes ÷ 2). */
function releasePlayer(w, t, playerId) {
  const pl = t.players.find(x => x.id === playerId); if (!pl) throw Error('Jogador inválido.');
  if (pl.loan) throw Error('Jogador emprestado: não podes rescindir.');
  if (t.players.length <= 16) throw Error('Plantel curto demais (mínimo 16 jogadores).');
  if ((w.auctions || []).some(a => a.status === 'open' && a.playerId === pl.id)) throw Error('Este jogador está em leilão.');   // V21
  const left = Math.max(1, (pl.contract ?? 1) * 24 - w.round);
  const cost = Math.round(pl.wage * left / 2);
  if (t.budget < cost + 600) throw Error(`A rescisão custa ${fmt(cost)} contos e não tens saldo suficiente.`);
  t.budget -= cost; core.ledger(w, t, -cost, `Rescisão: ${pl.name}`);
  t.players = t.players.filter(x => x !== pl); core.repairLineup(w, t);
  pl.releasedBy = t.id; pl.releasedUntil = w.roundsPlayed + Math.max(6, 24 - w.round); // no cheap re-signing straight away
  for (const o of w.offers) if (o.playerId === pl.id && o.status === 'pending') { o.status = 'expired'; o.turn = 'none'; o.note = 'O jogador rescindiu contrato.'; }   // V21
  seasonRelease(w, t, pl);
  core.log(w, `✂ ${t.name} rescindiu com ${pl.name} (custo ${fmt(cost)} contos). Agora é agente livre.`);
  return { cost };
}
/** The borrower pays the agreed option and keeps the player (same rules as a normal transfer). */
function exerciseOption(w, team, loanId) {
  const l = w.loans.find(x => x.id === loanId && x.borrowerId === team.id);
  if (!l || !l.option) throw Error('Opção de compra inexistente.');
  const seller = core.club(w, l.ownerId), pl = team.players.find(x => x.id === l.playerId);
  if (!pl || !seller) throw Error('Jogador indisponível.');
  requireWindow(w);
  const why = refusal(pl, team, seller); if (why) throw Error(why);
  if (team.budget < l.option + 600) throw Error('Saldo insuficiente.');
  if (isHuman(w, seller.id) && isHuman(w, team.id) && l.option < minHumanPrice(w, team, seller, pl)) throw Error('Entre treinadores a opção de compra tem de ser pelo menos metade do valor de mercado.');
  team.budget -= l.option; seller.budget += l.option;
  core.ledger(w, team, -l.option, 'Opção de compra: ' + pl.name); core.ledger(w, seller, l.option, 'Opção de compra: ' + pl.name);
  // same rules as a normal transfer: 5% tax for a coach who sells, no instant resale to another coach
  if (isHuman(w, seller.id)) { const tax = Math.round(l.option * core.TRANSFER_TAX); seller.budget -= tax; core.ledger(w, seller, -tax, 'Taxa de transferência (5%): ' + pl.name); }
  if (isHuman(w, team.id)) pl.noResaleUntil = w.roundsPlayed + 6;
  if (isHuman(w, team.id)) pl.paid = { a: l.option, at: w.roundsPlayed }; else delete pl.paid;   // V22: see aiWorth
  pl.protectedUntil = w.roundsPlayed + 4;
  pl.loan = null; w.loans = w.loans.filter(x => x !== l);
  pl.contract = Math.max(pl.contract ?? 2, 2);
  core.log(w, `${team.name} exerceu a opção de compra de ${pl.name}.`);
}
function aiSeasonClearOut(w) {
  for (const c of w.clubs.filter(x => !isHuman(w, x.id) && x.players.length > 21)) {
    const old = [...c.players].filter(x => !x.loan && c.players.filter(q => q.pos === x.pos).length > core.SQUAD_MIN[x.pos]).sort((a, b) => b.age - a.age)[0];
    if (old && old.age >= 31) { c.players = c.players.filter(x => x !== old); core.autoLineup(c); addFree(w, old); }
  }
}

// ---------------------------------------------------------------- round hook and views
function afterLeagueRound(w) {
  expireOffers(w);
  freeAgentsRound(w);
  aiOffersForHumans(w);
}
/** Dados públicos de mercado de um jogador de outro clube (para quem está a ver). */
function playerMarket(w, me, owner, p, est) {
  if (!me || owner.id === me.id) return {};
  // o que o treinador vê depende do que os olheiros sabem: valor e salário calculados com a força estimada
  const seen = { ...p, skill: est.skill, pot: est.potKnown ? p.pot : undefined };
  const value = core.valuation(seen), k = value / Math.max(1, core.valuation(p));
  const out = { value, wageAsk: wageDemand(seen, me, owner) };
  const why = refusal(p, me, owner); if (why) out.refuses = why;
  if (!isHuman(w, owner.id)) { out.ask = Math.max(500, Math.round(askingPrice(w, owner, p) * k / 500) * 500); const block = aiSellBlock(w, owner, p); if (block) out.blocked = block; }
  return out;
}
function view(w, me) {
  ensureFreeAgents(w);
  return {
    window: windowInfo(w), taxRate: core.TRANSFER_TAX,
    wageBill: me ? wageBill(me) : 0, wageCap: me ? wageCap(me) : 0,
    freeAgents: w.freeAgents.slice(0, 40).map(p => ({ id: p.id, name: p.name, pos: p.pos, age: p.age, skill: p.skill, stats: p.stats, ask: p.ask, tries: me ? (p.tries?.[me.id] || 0) : 0, overCap: me ? p.skill > CAP[me.div] : false, nat: p.nat }))
  };
}

module.exports = { aiWorth, flipping, listedChance, LIST_MAX, FLIP_ROUNDS, FLIP_MARGIN, newSeason, releasePlayer, exerciseOption, owedInstalments, minHumanPrice, aiOffersForHumans, WINDOWS, CAP, windowOpen, windowInfo, requireWindow, wageDemand, wageBill, wageCap, refusal, askingPrice, aiAsSeller, aiAsBuyer, aiTurn, buildOffer, respond, settle, signFree, ensureFreeAgents, seasonRelease, aiSeasonClearOut, afterLeagueRound, playerMarket, view, checkWages };
