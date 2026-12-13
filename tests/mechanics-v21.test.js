'use strict';
// V21 (Trello 49, "ver se cada mecânica está a funcionar"): regression tests for the management game outside the 3D
// match. The rounds here are "quick": the real round flow (openRound → completeRound) with the scores written by the
// test, so whole seasons take milliseconds. The slow soak with the real match engine is tools/soak-v21.js.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-v21-')), 'state.json');
const core = require('../server/core'), live = require('../server/live'), round = require('../server/round');
const { youth, club, market, features, transfers } = round;
const inv = require('../tools/qa-invariants');

const rnd = (n) => Math.floor(Math.random() * n);
/** A world with coaches: spec = [[userId, division], ...]. */
function world(spec = [['u1', 4]], opts = {}) {
  const w = core.createWorld({ name: 'Mecânicas V21', type: 'private', country: opts.country || 'PT', startingDivision: 'all' }, spec[0][0]);
  w.members = [];
  const taken = new Set();
  for (const [uid, div] of spec) { const c = w.clubs.find((x) => x.div === div && !taken.has(x.id)); taken.add(c.id); w.members.push({ userId: uid, clubId: c.id, ready: false }); }
  w.mode = opts.mode || 'free';   // 'free': nobody is sacked in the middle of a test
  w.options = { speedX: 2, windows: opts.windows !== false };
  round.ensureAll(w);
  return w;
}
const clubOf = (w, uid) => core.club(w, core.member(w, uid).clubId);
const bots = (w) => w.clubs.filter((c) => !core.owner(w, c.id));
/** One round (league or cup) with made-up scores; `before(w)` runs between kick-off and the final whistle. */
function quick(w, { score, before } = {}) {
  live.openRound(w);
  before?.(w);
  for (const m of w.live.matches) {
    const [h, a] = score?.(m) ?? [rnd(4), rnd(3)];
    Object.assign(m, { phase: 'finished', minute: 90, hg: h, ag: a });
    if (m.cup && h === a) m.pens = { home: 5, away: 4 };
  }
  return round.completeRound(w);
}
const healthy = (w, label) => assert.deepEqual(inv.check(w), [], label);
const total = (w) => w.clubs.reduce((a, c) => a + c.budget, 0);

test('V21 mercado da IA: um negócio impossível entre clubes da IA não pára a jornada', () => {
  const w = world([['u1', 4]], { windows: false });
  // every AI squad is full: before V21 the first AI deal threw "Plantel comprador está cheio" inside core.advance
  for (const c of bots(w)) while (c.players.length < 25) c.players.push(core.newPlayer('Extra ' + c.players.length, 'G', 'PT', 20, false));
  round.ensureAll(w);
  for (let i = 0; i < 6; i++) assert.doesNotThrow(() => quick(w), 'a jornada tem de acabar');
  assert.ok(w.round >= 5);
  // a player on loan at a club that became an AI club is never sold by it
  const w2 = world([['u1', 4]], { windows: false }), me = clubOf(w2, 'u1'), owner = bots(w2).find((c) => c.div === 4);
  const p = owner.players.find((x) => !owner.lineup.includes(x.id));
  core.fulfill(w2, { kind: 'loan', buyerId: me.id, sellerId: owner.id, playerId: p.id, amount: 100, duration: 24, wageShare: 50, option: 0 });
  w2.members[0].clubId = bots(w2).find((c) => c.div === 4 && c.id !== owner.id).id;   // the coach moves on
  for (let i = 0; i < 12; i++) quick(w2);
  assert.ok(me.players.some((x) => x.id === p.id) && p.loan, 'o emprestado continua no clube que o recebeu');
});

test('V21 dinheiro: cada transação tira a um clube exatamente o que dá ao outro (menos as taxas anunciadas) e fica no extrato', () => {
  const w = world([['u1', 1]], { windows: false }), me = clubOf(w, 'u1');
  me.budget = 500000;
  const statement = (fn) => { const mark = me.ledger?.[0], b = me.budget, all = total(w); fn(); return { mine: me.budget - b, world: total(w) - all, booked: inv.ledgerSince(me, mark).sum }; };
  const seller = bots(w).find((c) => c.div === 1);
  const surplus = (c) => c.players.find((x) => x.pos === 'D' && !c.lineup.includes(x.id));

  // purchase with part of the fee paid later and a sell-on clause
  const p = surplus(seller), ask = transfers.askingPrice(w, seller, p), later = Math.round(ask * 0.4);
  let r = statement(() => { const o = transfers.buildOffer(w, me, { playerId: p.id, kind: 'buy', amount: ask, installments: later, sellOn: 10 }); w.offers.unshift(o); transfers.aiTurn(w, o); assert.equal(o.status, 'completed', o.note); });
  assert.equal(r.mine, -(ask - later)); assert.equal(r.world, 0); assert.equal(r.booked, r.mine);
  w.roundsPlayed += 3;
  r = statement(() => core.duePayments(w));
  assert.equal(r.mine, -later, 'a prestação sai três jornadas depois'); assert.equal(r.world, 0); assert.equal(r.booked, r.mine);
  assert.equal(w.transferNews.filter((x) => x.type === 'instalment').length, 0);

  // selling him on: 5% tax (the only money that leaves the world) and 10% for the club he came from
  const buyer = bots(w).find((c) => c.div === 1 && c.id !== seller.id), before = seller.budget;
  r = statement(() => core.transfer(w, me, buyer, p, 20000));
  assert.equal(r.mine, 20000 - 1000 - 2000); assert.equal(seller.budget - before, 2000, 'cláusula de futura venda'); assert.equal(r.world, -1000, 'só a taxa de 5% sai do jogo'); assert.equal(r.booked, r.mine);

  // loan: the fee is on the statement (it was not before V21), and so is the option when it is used
  const lender = bots(w).find((c) => c.div === 1 && c.id !== seller.id && c.id !== buyer.id), lp = lender.players.find((x) => !lender.lineup.includes(x.id));
  r = statement(() => core.fulfill(w, { kind: 'loan', buyerId: me.id, sellerId: lender.id, playerId: lp.id, amount: 700, duration: 8, wageShare: 50, option: 9000 }));
  assert.equal(r.mine, -700); assert.equal(r.world, 0); assert.equal(r.booked, -700, 'taxa de empréstimo no extrato');
  healthy(w, 'empréstimo coerente');
  r = statement(() => transfers.exerciseOption(w, me, w.loans[0].id));
  assert.equal(r.mine, -9000); assert.equal(r.world, 0); assert.equal(r.booked, -9000);
  assert.equal(lp.loan, null); assert.equal(w.loans.length, 0);

  // release clause, free agent and contract termination
  me.clauseAt = -1;
  const victimClub = bots(w).find((c) => c.div === 1 && c.players.length > 18), victim = [...victimClub.players].sort((a, b) => a.skill - b.skill)[0], clause = market.clauseOf(w, victimClub, victim);
  me.budget += clause;
  r = statement(() => market.payClause(w, me, victim.id));
  assert.equal(r.mine, -clause); assert.equal(r.world, 0); assert.equal(r.booked, r.mine);
  const fa = w.freeAgents.find((x) => x.skill <= 50);
  r = statement(() => assert.ok(transfers.signFree(w, me, fa.id, fa.ask).ok));
  assert.equal(r.mine, -fa.wage * 6); assert.equal(r.booked, r.mine);
  const out = me.players.find((x) => !me.lineup.includes(x.id) && !x.loan && x.id !== fa.id);
  const cost = Math.round(out.wage * Math.max(1, (out.contract ?? 1) * 24 - w.round) / 2);
  r = statement(() => transfers.releasePlayer(w, me, out.id));
  assert.equal(r.mine, -cost); assert.equal(r.booked, r.mine); assert.ok(w.freeAgents.includes(out));
  // staff, training, physio, scouting, stadium and academy are all on the statement too
  for (const fn of [() => core.staffAction(w, me, 'doctor', 'hire'), () => core.training(w, me, { focus: 'attack', group: 'all', intensity: 'Alta' }), () => features.physio(w, me, { kind: 'team' }), () => youth.scoutPlayer(w, me, buyer.players[0].id), () => club.upgradeStadium(w, me), () => youth.upgradeAcademy(w, me)]) {
    r = statement(fn); assert.ok(r.mine < 0); assert.equal(r.booked, r.mine);
  }
  healthy(w, 'mundo coerente depois de todas as transações');
});

test('V21 lesões: quem tem N jornadas de lesão falha N jogos; a IA não o põe a jogar e ao treinador é trocado no onze', () => {
  const w = world([['u1', 4]]), me = clubOf(w, 'u1'), bot = bots(w).find((c) => c.div === 4);
  const star = bot.players.find((p) => p.id === bot.lineup[5]), mine = me.players.find((p) => p.id === me.lineup[5]);
  star.injury = 1; mine.injury = 2;
  const saved = [...me.lineup];
  let hurtNow = null;
  quick(w, { before: () => {
    const mb = live.ownMatch(w, bot.id), mm = live.ownMatch(w, me.id);
    // before V21 the injury was counted down at kick-off, so one round of injury meant no match missed at all
    assert.equal(star.injury, 1); assert.ok(!mb.lineups[live.ownSide(mb, bot.id)].includes(star.id), 'IA deixa o lesionado de fora');
    const xi = mm.lineups[live.ownSide(mm, me.id)];
    assert.ok(!xi.includes(mine.id), 'o lesionado do treinador é trocado por um suplente apto'); assert.equal(xi.length, 11);
    assert.equal(xi.map((id) => me.players.find((p) => p.id === id).pos).join(''), saved.map((id) => me.players.find((p) => p.id === id).pos).join(''), 'a troca é por alguém da mesma posição');
    assert.throws(() => live.applySub(w, mm, live.ownSide(mm, me.id), xi.find((id) => me.players.find((p) => p.id === id).pos === mine.pos), mine.id), /lesionado/);
    // someone gets hurt in this match
    hurtNow = me.players.find((p) => p.id === xi[8]); hurtNow.injury = 1; mm.injured.push(hurtNow.id);
  } });
  assert.deepEqual(me.lineup, saved, 'o onze guardado pelo treinador não é alterado');
  assert.equal(star.injury, 0, 'recuperou depois de falhar um jogo'); assert.equal(mine.injury, 1);
  assert.equal(hurtNow.injury, 1, 'quem se lesiona hoje falha o próximo jogo');
  quick(w, { before: () => { const mm = live.ownMatch(w, me.id), xi = mm.lineups[live.ownSide(mm, me.id)]; assert.ok(!xi.includes(hurtNow.id) && !xi.includes(mine.id)); } });
  assert.equal(mine.injury, 0); assert.equal(hurtNow.injury, 0);
  // with nobody fit for the position the injured player still plays (eleven on the pitch)
  const gk = me.players.find((p) => p.pos === 'G' && me.lineup.includes(p.id)); gk.injury = 3;
  for (const p of me.players) if (p.pos === 'G' && p !== gk) p.injury = 3;
  quick(w, { before: () => { const mm = live.ownMatch(w, me.id), xi = mm.lineups[live.ownSide(mm, me.id)]; assert.equal(xi.filter((id) => me.players.find((p) => p.id === id).pos === 'G').length, 1); } });
});

test('V21 castigos: um expulso falha o jogo seguinte do clube (IA e treinador) e não pode entrar como suplente', () => {
  const w = world([['u1', 4]]), me = clubOf(w, 'u1'), bot = bots(w).find((c) => c.div === 4);
  let a, b;
  quick(w, { before: () => {
    const mm = live.ownMatch(w, me.id), mb = live.ownMatch(w, bot.id);
    a = mm.eng.players.find((p) => p.id === me.lineup[3]); b = mb.eng.players.find((p) => p.id === bot.lineup[3]);
    a.off = true; b.off = true;
  } });
  const pa = me.players.find((p) => p.id === a.id), pb = bot.players.find((p) => p.id === b.id);
  assert.equal(pa.susp, 1); assert.equal(pb.susp, 1);
  assert.ok(w.history.some((h) => h.text.includes(pa.name) && /expulso/.test(h.text)), 'notícia do castigo para o treinador');
  healthy(w, 'castigos dentro dos limites');
  while (w.cupQueue?.length && !features.cupFixtures(w).pairs.some((g) => [g.home, g.away].includes(me.id))) quick(w);   // a cup round without the club does not count
  quick(w, { before: () => {
    const mm = live.ownMatch(w, me.id), side = live.ownSide(mm, me.id), mb = live.ownMatch(w, bot.id);
    assert.ok(!mm.lineups[side].includes(pa.id), 'o castigado do treinador não joga'); assert.ok(me.lineup.includes(pa.id), 'mas continua no onze guardado');
    if (mb) assert.ok(!mb.lineups[live.ownSide(mb, bot.id)].includes(pb.id), 'o castigado da IA não joga');
    const out = mm.lineups[side].find((id) => me.players.find((p) => p.id === id).pos === pa.pos);
    assert.throws(() => live.applySub(w, mm, side, out, pa.id), /castigado/);
    assert.deepEqual(inv.check(w, { stage: 'live', strictSquads: true }), []);
  } });
  assert.equal(pa.susp, 0, 'castigo cumprido');
});

test('V21 sem becos sem saída: plantel desfeito, clube falido e treinador despedido — o mundo avança sempre', () => {
  // a) a squad sold down to two defenders could not press READY any more
  let w = world([['u1', 4]]), me = clubOf(w, 'u1');
  const keep = me.players.filter((p) => p.pos === 'D').slice(0, 2);
  me.players = me.players.filter((p) => p.pos !== 'D' || keep.includes(p));
  me.lineup = me.lineup.filter((id) => me.players.some((p) => p.id === id));
  assert.ok(core.validateLineup(me, me.lineup), 'o onze está incompleto');
  core.ensureCanPlay(w, me);
  assert.equal(core.validateLineup(me, me.lineup), null, 'a equipa volta a ter um onze válido');
  assert.ok(me.players.filter((p) => p.pos === 'D').length >= 3);
  // b) no player of one line at all, and the saved formation impossible
  me.players = me.players.filter((p) => p.pos !== 'A'); me.lineup = []; me.formation = '4-2-4';
  quick(w); healthy(w, 'plantel reconstruído');
  assert.equal(core.validateLineup(me, me.lineup), null);
  // c) only ten players left
  me.players = me.players.slice(0, 10); me.lineup = me.players.map((p) => p.id);
  quick(w); assert.ok(me.players.length >= 16); assert.equal(core.validateLineup(me, me.lineup), null);

  // d) a bankrupt club keeps playing: interest, points penalty and forced sales, never NaN
  me.budget = -400000;
  for (let i = 0; i < 8; i++) quick(w);
  assert.ok(Number.isFinite(me.budget) && me.administrations >= 2, 'insolvência aplicada'); healthy(w, 'clube falido');
  assert.ok(me.players.length >= 14);

  // e) a sacked coach starts again at another club and the old club carries on with the AI
  w = world([['u1', 2], ['u2', 4]], { mode: 'career' });
  const m = core.member(w, 'u1'), old = clubOf(w, 'u1');
  Object.assign(m, { rep: 5, played: 10 });
  const lose = (g) => (g.home === old.id ? [0, 3] : g.away === old.id ? [3, 0] : [1, 1]);
  quick(w, { score: lose });
  assert.notEqual(m.clubId, old.id, 'despedido'); assert.equal(m.dismissals, 1); assert.equal(clubOf(w, 'u1').div, 4);
  assert.ok(!core.owner(w, old.id));
  // the club he left plays on under the AI, even with a formation its squad cannot fill
  old.formation = '5-4-1'; old.players = old.players.filter((p) => p.pos !== 'D' || old.players.filter((q) => q.pos === 'D').indexOf(p) < 4);
  quick(w, { score: lose, before: () => assert.deepEqual(inv.check(w, { stage: 'live', strictSquads: true }), []) });
  for (let i = 0; i < 4; i++) quick(w, { score: lose });
  healthy(w, 'mundo depois do despedimento'); assert.equal(m.dismissals, 1, 'um despedimento por época, no máximo');
  // f) a job offer: accepted, the coach changes club and both clubs stay playable
  const m2 = core.member(w, 'u2'), target = bots(w).find((c) => c.div === 3);
  m2.offer = { clubId: target.id, expires: w.roundsPlayed + 3 };
  features.careerAction(w, m2, 'accept');
  assert.equal(m2.clubId, target.id); round.ensureAll(w);
  for (let i = 0; i < 3; i++) quick(w);
  healthy(w, 'mundo depois da mudança de clube');
});

test('V21 épocas: duas épocas em dois países — tabelas, taças, subidas e descidas, idades, contratos e patrocínio', () => {
  for (const country of ['PT', 'BR']) {
    const w = world([['u1', 4], ['u2', 1]], { country }), me = clubOf(w, 'u1');
    for (let s = 0; s < 2; s++) {
      const season = w.season;
      club.chooseSponsor(w, me, 'fixo');
      let sponsorLines = 0, lastTable = null, ages = null, guard = 0;
      while (w.season === season && guard++ < 40) {
        const league = !w.cupQueue?.length, final = league && w.round === 23;
        if (final) {
          lastTable = [1, 2, 3, 4].map((d) => w.clubs.filter((c) => c.div === d).map((c) => c.id));
          ages = new Map(w.clubs.flatMap((c) => c.players.map((p) => [p.id, p.age])));
        }
        const mark = me.ledger?.[0], st = final ? JSON.parse(JSON.stringify(w.standings)) : null;
        const results = quick(w);
        if (league) assert.equal(results.length, 16);
        if (league) {
          const fresh = []; for (const l of me.ledger) { if (l === mark) break; fresh.push(l); }
          sponsorLines += fresh.filter((l) => l.l.startsWith('Patrocínio')).length;
          assert.ok(!fresh.some((l) => /acerto/.test(l.l)), 'o extrato não mostra a linha de acerto da bilheteira');
          assert.ok(fresh.filter((l) => l.l === 'Bilheteira e patrocínios').length === 0, 'nem a receita fixa que já não existe');
        }
        healthy(w, `${country} ${season} ronda ${guard}`);
        if (final) {
          // the final table: before the last round plus the last results
          for (const r of results) { const h = st[r.home], a = st[r.away]; h.gf += r.hg; h.ga += r.ag; a.gf += r.ag; a.ga += r.hg; if (r.hg > r.ag) h.pts += 3; else if (r.hg < r.ag) a.pts += 3; else { h.pts++; a.pts++; } }
          const order = (ids) => [...ids].sort((x, y) => st[y].pts - st[x].pts || (st[y].gf - st[y].ga) - (st[x].gf - st[x].ga) || st[y].gf - st[x].gf || core.club(w, x).name.localeCompare(core.club(w, y).name));
          for (const d of [1, 2, 3, 4]) {
            const t = order(lastTable[d - 1]);
            t.forEach((id, i) => assert.equal(core.club(w, id).div, d + (i === 7 && d < 4 ? 1 : 0) - (i === 0 && d > 1 ? 1 : 0), `${d}.ª divisão, ${i + 1}.º lugar`));
          }
          for (const c of w.clubs) for (const p of c.players) if (ages.has(p.id)) assert.equal(p.age, ages.get(p.id) + 1);
        }
      }
      assert.equal(w.season, season + 1); assert.equal(w.round, 0);
      assert.equal(sponsorLines, 24, 'o patrocinador paga as 24 jornadas (a última ficava por pagar)');
      const cups = (w.cupHistory || []).filter((h) => h.season === season);
      assert.equal(cups.length, 2); for (const h of cups) { assert.ok(core.club(w, h.champion)); assert.ok(core.club(w, h.runnerUp)); assert.notEqual(h.champion, h.runnerUp); }
      assert.ok(w.honours.find((h) => h.season === season)?.champions[1]);
      for (const c of w.clubs) {
        for (const p of c.players) { assert.ok(p.age <= 38, 'ninguém joga com 39 anos'); assert.ok(p.loan || p.contract >= 1, `${p.name}: contrato ${p.contract}`); }
        assert.ok(c.players.length >= 14 && c.players.length <= 25, `${c.players.length} jogadores`);   // topped up to 16 at the next kick-off
      }
      for (const p of w.freeAgents) assert.ok(p.age < 36 && p.contract === 0);
    }
  }
});

test('V21 agentes livres: também envelhecem e retiram-se', () => {
  const w = world([['u1', 4]]);
  const ages = new Map(w.freeAgents.map((p) => [p.id, p.age]));
  w.freeAgents[0].age = 35;
  const old = w.freeAgents[0].id;
  let guard = 0; while (w.season === 1998 && guard++ < 40) quick(w);
  assert.ok(!w.freeAgents.some((p) => p.id === old), 'retirou-se aos 36');
  for (const p of w.freeAgents) if (ages.has(p.id)) assert.equal(p.age, ages.get(p.id) + 1);
});

test('V21 mercado sem dinheiro fácil: agente livre revendido, preço a dobrar e contrato de emprestado', () => {
  const w = world([['u1', 4]], { windows: false }), me = clubOf(w, 'u1');
  me.budget = 20000; for (const p of me.players) p.wage = 7;   // room under the board's wage limit
  const fa = [...w.freeAgents].filter((p) => p.skill <= 27).sort((a, b) => b.skill - a.skill)[0];
  assert.ok(transfers.signFree(w, me, fa.id, fa.ask).ok);
  const value = core.valuation(fa);
  assert.ok(value > 3000, 'vale várias vezes o prémio de assinatura');
  assert.ok(transfers.aiWorth(w, fa) <= value * 0.3, 'a IA não paga o valor inteiro por quem veio a custo zero');
  assert.throws(() => market.createAuction(w, me, fa.id, 100, 1), /contratado há pouco/);
  // another squad player at twice his value: before V21 an AI club paid that about once in nine rounds
  const other = me.players.find((p) => !me.lineup.includes(p.id) && p.id !== fa.id);
  Object.assign(other, { age: 25, contract: 4 }); fa.age = 28;   // neither leaves by himself (end of contract, retirement)
  for (let i = 0; i < 40; i++) {
    features.setListing(w, me, fa.id, Math.round(value * 0.9)); features.setListing(w, me, other.id, core.valuation(other) * 2);
    quick(w);
    if (w.season !== 1998) break;
  }
  assert.ok(me.players.includes(fa), 'o agente livre não é revendido à IA pelo valor de mercado');
  assert.ok(me.players.includes(other), 'ninguém paga o dobro do valor');
  // a fair price still sells
  let sold = false;
  for (let i = 0; i < 30 && !sold; i++) { if (me.players.includes(other)) features.setListing(w, me, other.id, core.valuation(other)); quick(w); sold = !me.players.includes(other); }
  assert.ok(sold, 'a um preço justo a IA compra');

  // a borrowed player: no contract renewal and no clause change by the borrower
  const lender = bots(w).find((c) => c.div === 4), lp = lender.players.find((x) => !lender.lineup.includes(x.id));
  core.fulfill(w, { kind: 'loan', buyerId: me.id, sellerId: lender.id, playerId: lp.id, amount: 50, duration: 8, wageShare: 100, option: 0 });
  lp.contract = 1;
  assert.throws(() => club.renew(w, me, lp.id, 500, 3), /emprestado/);
  assert.throws(() => market.setClause(w, me, lp.id, 'Alta'), /emprestado/);
});

test('V21 leilões: licitar durante os últimos jogos prolonga o leilão uma jornada e todos os leilões fecham', () => {
  const w = world([['u1', 4], ['u2', 4]], { windows: false }), A = clubOf(w, 'u1'), B = clubOf(w, 'u2');
  B.budget = 80000;
  const p = A.players.find((x) => !A.lineup.includes(x.id));
  const a = market.createAuction(w, A, p.id, 100, 1);
  assert.equal(a.endsAt, w.roundsPlayed + 1);
  // a bid the board would not pay the wages for is refused when it is made, not dropped in silence at the end
  for (const x of B.players) x.wage = 30;
  assert.throws(() => market.bid(w, B, a.id, core.valuation(p) * 3), /massa salarial/);
  for (const x of B.players) x.wage = 7;
  live.openRound(w);
  market.bid(w, B, a.id, core.valuation(p) * 3);
  assert.equal(a.endsAt, w.roundsPlayed + 2, 'a licitação no fim dá mais uma jornada aos outros');
  for (const m of w.live.matches) Object.assign(m, { phase: 'finished', hg: 1, ag: 0 });
  round.completeRound(w);
  assert.equal(a.status, 'open');
  while (w.cupQueue?.length) quick(w);
  quick(w);
  assert.equal(a.status, 'sold'); assert.ok(B.players.includes(p));
  for (let i = 0; i < 12; i++) quick(w);
  assert.ok(!w.auctions.some((x) => x.status === 'open' && x.endsAt < w.roundsPlayed), 'nenhum leilão fica por fechar');
  healthy(w, 'leilões');
});

test('V21 gravações: gravar e carregar a meio da época dá o mesmo mundo e a mesma continuação', () => {
  const w = world([['u1', 4], ['u2', 2]], { windows: false });
  for (let i = 0; i < 9; i++) quick(w);
  const text = JSON.stringify(w), back = JSON.parse(text);
  round.ensureAll(back);
  assert.equal(JSON.stringify(back), text, 'carregar não altera nada');
  // the same dice give the same next round (ids come from the system's generator, so compare what matters)
  const dice = Math.random;
  const seeded = () => { let s = 12345; Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const digest = (x) => JSON.stringify([x.round, x.season, x.standings, x.clubs.map((c) => [c.name, c.div, c.budget, c.morale, c.players.map((p) => [p.name, p.skill, p.fitness, p.injury || 0, p.wage, p.contract])]), x.freeAgents.map((p) => [p.name, p.ask])]);
  try {
    seeded(); for (let i = 0; i < 4; i++) quick(w);
    seeded(); for (let i = 0; i < 4; i++) quick(back);
  } finally { Math.random = dice; }
  assert.equal(digest(back), digest(w));
  // a save made during the matches keeps the match state (engine included)
  live.openRound(w);
  const m = w.live.matches[0]; for (let i = 0; i < 12; i++) live.stepMatch(w, m, Date.now() + 1e9);
  const mid = JSON.parse(JSON.stringify(w));
  assert.equal(mid.live.matches[0].eng.tick, m.eng.tick); assert.equal(mid.live.matches[0].minute, m.minute);
  assert.deepEqual(mid.live.matches[0].lineups, m.lineups);
});

test('V21 vários treinadores no mesmo mundo: cada um mexe só no seu clube e a vista de cada ecrã não tem valores partidos', () => {
  const w = world([['u1', 4], ['u2', 4], ['u3', 3]]);
  for (let i = 0; i < 5; i++) quick(w);
  for (const uid of ['u1', 'u2', 'u3']) {
    const s = JSON.parse(JSON.stringify(round.stateForWorld(w, { id: uid }, () => null)));
    const bad = []; (function walk(v, p) { if (v === null) return; if (typeof v === 'number' && !Number.isFinite(v)) bad.push(p); if (typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], p + '.' + k); })(s, 'state');
    assert.deepEqual(bad, []);
    const mine = s.clubs.find((c) => c.id === core.member(w, uid).clubId), other = s.clubs.find((c) => c.div === 1);
    assert.ok(mine.players.every((p) => p.known === 3 && p.stats)); assert.ok(mine.ledger.length > 0);
    assert.ok(other.players.every((p) => p.stats === null && p.skillRange && p.pot === undefined), 'os outros clubes só se veem pelo que os olheiros sabem');
    assert.ok(!('ledger' in other) && !('tactics' in other));
    assert.ok(s.offers.every((o) => [o.buyerId, o.sellerId].includes(mine.id)));
    assert.equal(s.ext.cups.length, 2); assert.ok(s.ext.market.freeAgents.length > 0); assert.ok(s.ext.club.stadium.capacity > 0);
  }
});
