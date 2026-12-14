'use strict';
// V22 (Trello 48/49 follow-ups): the money loops QA found in the market, and the mechanics that had no counterweight
// (training, veterans, playing a match). Same "quick" rounds as tests/mechanics-v21.test.js: the real round flow with
// scores written by the test. The dice are seeded, so every run sees the same world.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-v22-')), 'state.json');
const core = require('../server/core'), live = require('../server/live'), round = require('../server/round');
const { youth, market, features, transfers } = round;
const inv = require('../tools/qa-invariants');

const realRandom = Math.random;
function seed(n) {
  let rs = n >>> 0;
  Math.random = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const seeded = (n, fn) => () => { seed(n); try { fn(); } finally { Math.random = realRandom; } };
const rnd = (n) => Math.floor(Math.random() * n), r50 = (x) => Math.max(50, Math.round(x / 50) * 50);
function world(spec = [['u1', 4]], opts = {}) {
  const w = core.createWorld({ name: 'Mecânicas V22', type: 'private', country: 'PT', startingDivision: 'all' }, spec[0][0]);
  w.members = [];
  const taken = new Set();
  for (const [uid, div] of spec) { const c = w.clubs.find((x) => x.div === div && !taken.has(x.id)); taken.add(c.id); w.members.push({ userId: uid, clubId: c.id, ready: false }); }
  w.mode = 'free';
  w.options = { speedX: 2, windows: opts.windows !== false };
  round.ensureAll(w);
  return w;
}
const clubOf = (w, uid) => core.club(w, core.member(w, uid).clubId);
const bots = (w) => w.clubs.filter((c) => !core.owner(w, c.id));
function quick(w, before) {
  live.openRound(w);
  before?.(w);
  for (const m of w.live.matches) {
    Object.assign(m, { phase: 'finished', minute: 90, hg: rnd(4), ag: rnd(3) });
    if (m.cup && m.hg === m.ag) m.pens = { home: 5, away: 4 };
  }
  return round.completeRound(w);
}
const sold = (me, mark) => { const l = me.ledger || [], i = mark ? l.indexOf(mark) : l.length; return l.slice(0, i < 0 ? l.length : i); };

test('V22 leilões da IA: a licitação mínima já não leva jogadores a metade do valor', seeded(11, () => {
  const w = world([['u1', 2]], { windows: false }), me = clubOf(w, 'u1');
  me.budget = 5e6;
  let seen = 0, bids = 0; const wins = [];
  for (let i = 0; i < 60; i++) {
    // one minimum bid on every new AI auction, never raised (what QA's script did)
    for (const a of (w.auctions || []).filter((x) => x.status === 'open' && !core.owner(w, x.sellerId) && !x.mine)) {
      a.mine = true; seen++;
      const p = core.club(w, a.sellerId).players.find((x) => x.id === a.playerId);
      const value = core.valuation(p);
      try { market.bid(w, me, a.id, market.minNext(a)); bids++; a.valueAtBid = value; } catch { /* over the cap, squad full… */ }
    }
    const mark = me.ledger?.[0];
    quick(w);
    for (const r of sold(me, mark)) if (/^Compra: /.test(r.l)) { const a = w.auctions.find((x) => x.status === 'sold' && x.bidderId === me.id && x.playerName === r.l.slice(8)); wins.push(-r.a / a.valueAtBid); }
    // keep the squad small enough to go on bidding
    while (me.players.length > 20) me.players.pop();
    core.repairLineup(w, me);
  }
  assert.ok(bids >= 60, `licitações feitas: ${bids} em ${seen} leilões`);
  assert.ok(wins.length / bids <= 0.06, `ganhou ${wins.length} de ${bids} com a licitação mínima (antes: 1 em 5)`);
  for (const k of wins) assert.ok(k >= 0.64, `nenhuma compra abaixo do preço de reserva (pagou ${Math.round(k * 100)}% do valor)`);
  // the reserve and the AI ceiling never leave the server
  w.auctions.unshift({ id: 'x1', playerId: bots(w)[0].players[0].id, playerName: 'Teste', sellerId: bots(w)[0].id, start: 1000, bid: 1000, bidderId: me.id, bids: [], endsAt: w.roundsPlayed + 2, status: 'open', createdAt: Date.now(), reserve: 5000, aiLimit: 6000 });
  const v = market.view(w).find((x) => x.id === 'x1');
  assert.equal(v.reserve, undefined); assert.equal(v.aiLimit, undefined); assert.equal(v.reserveMet, false);
  // below the reserve the player stays where he is, and the news says why
  w.auctions[0].endsAt = w.roundsPlayed; w.auctions[0].aiLimit = 500;
  const before = me.players.length;
  market.settle(w);
  assert.equal(w.auctions.find((x) => x.id === 'x1').status, 'unsold');
  assert.equal(me.players.length, before);
  assert.match(w.history.map((h) => h.text).join('\n'), /abaixo do preço de reserva/);
  assert.deepEqual(inv.check(w), []);
}));

test('V22 revenda: durante uma época a IA não paga mais do que o treinador pagou (+10%), e nunca mais de 5% acima do valor', seeded(12, () => {
  const w = world([['u1', 2]], { windows: false }), me = clubOf(w, 'u1');
  me.budget = 5e6;
  const seller = bots(w).find((c) => c.div === 2 && c.players.length > 16);
  const p = [...seller.players].sort((a, b) => a.skill - b.skill)[2];
  const value = core.valuation(p), price = r50(value * 0.6);
  core.transfer(w, seller, me, p, price);
  assert.deepEqual(p.paid, { a: price, at: w.roundsPlayed });
  assert.ok(transfers.flipping(w, p));
  assert.ok(Math.abs(transfers.aiWorth(w, p) - price * 1.1) < 1, 'vale o que custou mais 10%');
  assert.equal(transfers.listedChance(transfers.aiWorth(w, p), value), 0, 'ao valor de mercado ninguém da IA o compra já');
  assert.equal(transfers.listedChance(1000, 1060), 0); assert.ok(transfers.listedChance(1000, 1050) > 0);
  assert.ok(transfers.listedChance(1000, 850) > transfers.listedChance(1000, 1000), 'preço mais justo vende mais depressa');
  // listed at his value: not sold while the cooling-off lasts (24 rounds), whatever the dice say
  features.setListing(w, me, p.id, r50(value));
  for (let i = 0; i < 20 && transfers.flipping(w, p); i++) { quick(w); if (p.listPrice) features.setListing(w, me, p.id, r50(core.valuation(p))); assert.ok(me.players.includes(p), `vendido à jornada ${i + 1} do período de espera`); }
  // an AI club that makes an offer for him uses the same worth, and never opens a door to 1.4x
  w.offers = [];
  for (let i = 0; i < 300; i++) transfers.aiOffersForHumans(w), w.offers.forEach((o) => { if (o.status === 'pending') o.status = 'expired'; });
  assert.ok(w.offers.length > 20);
  for (const o of w.offers) { const q = me.players.find((x) => x.id === o.playerId), worth = transfers.aiWorth(w, q); assert.ok(o.maxPay <= worth * 1.15 + 50, `teto ${o.maxPay} para um jogador que vale ${worth}`); assert.ok(o.amount <= worth + 50); }
  // after a season he is worth his value again, and an AI buyer forgets the fee
  p.paid.at = w.roundsPlayed - transfers.FLIP_ROUNDS;
  assert.equal(transfers.aiWorth(w, p), core.valuation(p));
  const buyer = bots(w).find((c) => c.players.length < 24 && c.budget > value + 5000 && p.skill <= transfers.CAP[c.div]);
  p.noResaleUntil = 0; core.transfer(w, me, buyer, p, r50(value));
  assert.equal(p.paid, undefined);
}));

test('V22 formação de recurso: um jovem que sobe para tapar um buraco não é dinheiro fácil', seeded(13, () => {
  const w = world([['u1', 4]], { windows: false }), me = clubOf(w, 'u1');
  me.players = me.players.slice(0, 14); core.repairLineup(w, me);
  quick(w);
  const kids = me.players.filter((p) => p.callUp);
  assert.ok(kids.length >= 2 && me.players.length >= 16, 'os jovens completam o plantel');
  for (const k of kids) {
    assert.equal(k.freeSigned, w.season);
    assert.ok(transfers.aiWorth(w, k) <= core.valuation(k) * 0.3 + 1);
    k.freeSigned = w.season - 2; assert.ok(transfers.aiWorth(w, k) <= core.valuation(k) * 0.6 + 1, 'nas duas épocas seguintes ainda não vale tudo');
    k.freeSigned = w.season - 4; assert.equal(transfers.aiWorth(w, k), core.valuation(k));
  }
  // AI clubs' own call-ups are ordinary players
  const bot = bots(w)[0]; bot.players = bot.players.slice(0, 14); core.ensureSquads(w);
  assert.ok(bot.players.length >= 16 && bot.players.every((p) => p.freeSigned === undefined && !p.callUp));
}));

test('V22 "flipper" de três épocas: comprar em leilão e revender deixa de multiplicar o dinheiro', seeded(14, () => {
  const w = world([['u1', 3]]), me = clubOf(w, 'u1');
  me.budget = 60000;
  const own = new Set(me.players.map((p) => p.id)), paid = {}; let spent = 0, got = 0;
  const end = w.season + 3;
  while (w.season < end) {
    for (const a of (w.auctions || []).filter((x) => x.status === 'open' && !core.owner(w, x.sellerId) && x.bidderId !== me.id)) { try { market.bid(w, me, a.id, market.minNext(a)); } catch { /* refused */ } }
    for (const p of me.players) if (!own.has(p.id) && !p.callUp && (p.noResaleUntil || 0) <= w.roundsPlayed) { try { features.setListing(w, me, p.id, r50(core.valuation(p))); } catch { /* in auction */ } }
    const mark = me.ledger?.[0];
    quick(w);
    for (const r of sold(me, mark)) {
      if (/^Compra: /.test(r.l)) paid[r.l.slice(8)] = -r.a;
      if (/^Venda: /.test(r.l) && paid[r.l.slice(7)]) { spent += paid[r.l.slice(7)]; got += r.a * (1 - core.TRANSFER_TAX); delete paid[r.l.slice(7)]; }
    }
  }
  assert.ok(spent > 0, 'o guião chegou a comprar e a revender');
  // before V22 the same script got back about twice what it paid (QA: 55% → 115% of the value)
  assert.ok(got <= spent * 1.3, `revendas renderam ${Math.round(got)} para ${spent} gastos (${(got / spent).toFixed(2)}x)`);
  assert.deepEqual(inv.check(w), []);
}));

test('V22 treino: os atributos não fogem da força do jogador e há um limite por época', seeded(15, () => {
  const w = world([['u1', 3]], { windows: false }), me = clubOf(w, 'u1');
  me.budget = 5e6; me.staff = { ...me.staff, coach: 3 };
  const start = new Map(me.players.map((p) => [p.id, { ...p.stats }]));
  for (let s = 0; s < 2; s++) {
    const season = w.season, at = new Map(me.players.map((p) => [p.id, { ...p.stats }]));
    while (w.season === season) {
      try { core.training(w, me, { focus: 'attack', group: 'all', intensity: 'Alta' }); } catch { /* cup week: already trained */ }
      for (const p of me.players) {
        const a = at.get(p.id); if (!a) continue;
        const up = ['speed', 'pass', 'shot', 'defense', 'keeping'].reduce((n, k) => n + Math.max(0, p.stats[k] - a[k]), 0);
        // (growth by age, in youth.develop, comes on top: one point each time the player's level goes up)
        assert.ok((p.seasonStats || 0) <= 4, `${p.name}: ${p.seasonStats} pontos de treino numa época`);
        assert.ok(up <= 4 + 6, `${p.name}: +${up} numa época`);
      }
      quick(w);
    }
  }
  for (const p of me.players) {
    const a = start.get(p.id); if (!a) continue;
    for (const k of ['shot', 'pass', 'speed']) assert.ok(p.stats[k] <= Math.max(a[k], p.skill + 10) + 2, `${p.name}: ${k} ${a[k]} → ${p.stats[k]} com força ${p.skill}`);
  }
  assert.deepEqual(inv.check(w), []);
}));

test('V22 veteranos: quando a força desce, os atributos que o jogo usa descem com ela', seeded(16, () => {
  const mk = (age) => { const p = core.newPlayer('Veterano', 'M', 'PT', 30, false); p.age = age; p.pot = p.skill; return p; };
  const sum = (p) => p.stats.speed + p.stats.pass + p.stats.shot + p.stats.defense;
  // 29: untouched
  const young = mk(29), y0 = JSON.stringify(young); youth.decline(young); assert.equal(JSON.stringify(young), y0);
  // 30–31: only the legs, about half of the times
  let lost = 0; for (let i = 0; i < 200; i++) { const p = mk(30), s = p.skill, sp = p.stats.speed, rest = sum(p) - sp; youth.decline(p); assert.equal(p.skill, s); assert.equal(sum(p) - p.stats.speed, rest); lost += sp - p.stats.speed; }
  assert.ok(lost > 60 && lost < 140, `velocidade perdida aos 30: ${lost}/200`);
  // 34: always slower; when the level drops (60%), every attribute drops by as much
  let drops = 0;
  for (let i = 0; i < 200; i++) {
    const p = mk(34), s = p.skill, st = { ...p.stats }; youth.decline(p);
    const d = s - p.skill; assert.ok(d === 0 || d === 2);
    if (d) drops++;
    assert.equal(st.speed - p.stats.speed, Math.min(st.speed - 1, 1 + d)); assert.equal(st.pass - p.stats.pass, Math.min(st.pass - 1, d)); assert.equal(st.defense - p.stats.defense, Math.min(st.defense - 1, d));
    assert.ok(p.pot <= p.skill);
  }
  assert.ok(drops > 90 && drops < 150);
  // in a world: after three seasons no veteran still has the attributes of his best years
  const w = world([['u1', 4]], { windows: false });
  const vets = w.clubs.flatMap((c) => c.players).filter((p) => p.age >= 31).map((p) => ({ p, was: sum(p), skill: p.skill }));
  const end = w.season + 3; while (w.season < end) quick(w);
  const still = vets.filter((v) => w.clubs.some((c) => c.players.includes(v.p)));
  assert.ok(still.length > 5);
  for (const v of still) assert.ok(sum(v.p) < v.was, `${v.p.name} (${v.p.age}): atributos ${v.was} → ${sum(v.p)}`);
  assert.deepEqual(inv.check(w), []);
}));

test('V22 condição física: jogar cansa, descansar recupera e quem joga sempre estabiliza perto dos 90%', seeded(17, () => {
  const w = world([['u1', 4]], { windows: false }), me = clubOf(w, 'u1');
  const bot = bots(w).find((c) => c.div === 4);
  quick(w, (ww) => { for (const m of ww.live.matches) assert.equal(m.lineups.home.length, 11); });
  const xi = (t) => t.lineup.map((id) => t.players.find((p) => p.id === id)), bench = (t) => t.players.filter((p) => !t.lineup.includes(p.id));
  for (const t of [me, bot]) {
    for (const p of xi(t)) assert.ok(p.fitness < 100 && p.fitness >= 90, `${p.name}: ${p.fitness}% depois de um jogo e de uma semana`);
    for (const p of bench(t)) assert.equal(p.fitness, 100);
  }
  for (let i = 0; i < 10; i++) quick(w);
  const avg = (l) => l.reduce((a, p) => a + p.fitness, 0) / l.length;
  assert.ok(avg(xi(bot)) > 84 && avg(xi(bot)) < 96, `onze da IA a meio da época: ${avg(xi(bot)).toFixed(1)}%`);
  // high intensity and hard training every week leave the eleven clearly more tired, but never on the floor
  me.intensity = 'Alta'; me.budget = 5e6;
  for (let i = 0; i < 8; i++) { try { core.training(w, me, { focus: 'balanced', group: 'xi', intensity: 'Alta' }); } catch { /* cup week */ } quick(w); }
  assert.ok(avg(xi(me)) < avg(xi(bot)) - 6, `intensidade alta ${avg(xi(me)).toFixed(1)}% contra ${avg(xi(bot)).toFixed(1)}%`);
  assert.ok(Math.min(...me.players.map((p) => p.fitness)) >= 40);
  // a substitute who came on pays half, the player who went off a bit more than half
  live.openRound(w);
  const m = live.ownMatch(w, me.id), side = live.ownSide(m, me.id);
  const out = me.players.find((p) => p.id === m.lineups[side][10]), inn = me.players.find((p) => !m.lineups[side].includes(p.id) && p.pos === out.pos && !(p.injury > 0));
  const full = me.players.find((p) => p.id === m.lineups[side][9]);
  for (const p of [out, inn, full]) p.fitness = 100;
  m.lineups[side][10] = inn.id; m.subbedOut.push(out.id); m.events.push({ minute: 60, type: 'sub', side, playerId: inn.id, text: 'troca' });
  me.intensity = 'Normal';
  for (const x of w.live.matches) Object.assign(x, { phase: 'finished', minute: 90, hg: 1, ag: 0 });
  round.recover(w);
  assert.equal(full.fitness, 100 - 7 - (full.age >= 32 ? 2 : 0));
  assert.equal(inn.fitness, Math.round(100 - (7 + (inn.age >= 32 ? 2 : 0)) * 0.5));
  assert.equal(out.fitness, Math.round(100 - (7 + (out.age >= 32 ? 2 : 0)) * 0.6));
}));

test('V22 onze: o treinador sabe antes do jogo quem é trocado, troca com um clique e o jogo regista a troca', seeded(18, () => {
  const w = world([['u1', 4]], { windows: false }), me = clubOf(w, 'u1');
  const view = () => JSON.parse(JSON.stringify(round.stateForWorld(w, { id: 'u1' }, () => null)));
  assert.deepEqual(view().ext.kickoff, []);
  const xi = me.lineup.map((id) => me.players.find((p) => p.id === id));
  const hurt = xi.find((p) => p.pos === 'M'), banned = xi.find((p) => p.pos === 'D');
  hurt.injury = 2; banned.susp = 1;
  const k = view().ext.kickoff;
  assert.equal(k.length, 2);
  const kh = k.find((x) => x.outId === hurt.id), kb = k.find((x) => x.outId === banned.id);
  assert.equal(kh.why, 'injury'); assert.equal(kb.why, 'susp');
  assert.ok(kh.inName && kb.inName && kh.samePos && kb.samePos);
  // the players' state reaches the coach's own squad list
  const mine = view().clubs.find((c) => c.id === me.id).players;
  assert.equal(mine.find((p) => p.id === banned.id).susp, 1); assert.equal(mine.find((p) => p.id === hurt.id).injury, 2);
  // at kick-off the match keeps who was swapped (the saved eleven is not touched)
  const saved = [...me.lineup];
  live.openRound(w);
  const m = live.ownMatch(w, me.id), side = live.ownSide(m, me.id);
  assert.deepEqual(me.lineup, saved);
  assert.deepEqual(live.publicMatch(m).swaps[side].map((x) => [x.outId, x.inId, x.why]).sort(), [[hurt.id, kh.inId, 'injury'], [banned.id, kb.inId, 'susp']].sort());
  assert.ok(!m.lineups[side].includes(hurt.id) && !m.lineups[side].includes(banned.id));
  for (const x of w.live.matches) Object.assign(x, { phase: 'finished', minute: 90, hg: 0, ag: 0 });
  round.completeRound(w);
  // one click: the saved eleven takes the replacements, with the tactic spot of who left
  hurt.injury = 2; banned.susp = 1; me.lineup = saved; me.instructions = { [hurt.id]: { run: 1 } };
  const plan = live.kickoffPlan(me).swaps;
  const done = live.fixLineup(w, me);
  assert.equal(done.length, 2);
  assert.ok(!me.lineup.includes(hurt.id) && !me.lineup.includes(banned.id));
  assert.equal(core.validateLineup(me, me.lineup), null);
  assert.deepEqual(me.instructions[plan.find((x) => x.outId === hurt.id).inId], { run: 1 });
  assert.deepEqual(live.kickoffPlan(me).swaps, []);
  assert.throws(() => live.fixLineup(w, me), /Não há suplente/);
  // nobody fit for the place: the coach is told the starter plays
  const gk = me.players.find((p) => p.pos === 'G' && me.lineup.includes(p.id));
  for (const p of me.players) if (p.pos === 'G') p.injury = 3;
  const g = live.kickoffPlan(me).swaps.find((x) => x.outId === gk.id);
  assert.equal(g.inId, null);
  assert.deepEqual(inv.check(w), []);
}));
