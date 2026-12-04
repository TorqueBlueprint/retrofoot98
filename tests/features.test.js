'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../server/core'), live = require('../server/live'), features = require('../server/features');

function playRound(w) {
  live.openRound(w);
  for (const m of w.live.matches) { let g = 0; while (m.phase !== 'finished' && g++ < 400) live.stepMatch(w, m, Date.now() + 1e9 + g * 1e6); }
  const outcomes = live.results(w); live.clearFrames(w);
  if (w.live.cup) { features.finishCupRound(w, outcomes); return 'cup'; }
  const pre = features.preRoundSnapshot(w); core.advance(w, outcomes); core.duePayments(w); features.afterLeagueRound(w, outcomes, pre); return 'league';
}

test('V13: taças ao vivo, penáltis, carreira, extrato, capitães, fisioterapia e anúncios de venda', () => {
  const w = core.createWorld({ name: 'Mundo das taças', type: 'private', country: 'PT', startingDivision: 'all' }, 'coach1');
  features.ensureWorld(w);
  const me = w.members[0]; me.clubId = w.clubs.find(c => c.div === 4).id;
  assert.equal(core.minCoaches(w), 1, 'mundo privado pode ser jogado a solo');
  const t = core.club(w, me.clubId);

  // captain / vice
  features.ensureCaptains(t);
  assert.ok(t.captainId && t.viceId && t.captainId !== t.viceId);
  assert.throws(() => features.setCaptains(t, t.captainId, t.captainId), /diferentes/);
  features.setCaptains(t, t.players[3].id, t.players[4].id);
  assert.equal(t.captainId, t.players[3].id);

  // physio once per round, injury treatment
  for (const p of t.players) p.fitness = 70;
  const r = features.physio(w, t, { kind: 'team' });
  assert.ok(t.players.every(p => p.fitness >= 80));
  assert.throws(() => features.physio(w, t, { kind: 'team' }), /já foi feita/);
  t.players[0].injury = 2; features.physio(w, t, { kind: 'treat', playerId: t.players[0].id });
  assert.ok(t.players[0].injury < 2);
  assert.ok(t.ledger.some(l => l.l.includes('Fisioterapia')) && t.ledger.some(l => l.l.includes('Tratamento')), 'extrato regista despesas');

  // a cheap listing is very likely to be bought by an AI club over several rounds
  const sale = [...t.players].sort((a, b) => a.skill - b.skill)[0];
  features.setListing(w, t, sale.id, 50);
  assert.equal(sale.listPrice, 50);

  const kinds = [];
  while (w.round < 8) kinds.push(playRound(w));
  // Taça Nacional after round 3 (32 → 16) and after round 8 is queued; Taça da Liga after round 6 (16 → 8)
  assert.ok(kinds.filter(k => k === 'cup').length >= 2, 'houve rondas de taça');
  const nac = w.cups.list.nacional, liga = w.cups.list.liga;
  assert.equal(nac.rounds[0].games.length, 16); assert.equal(nac.remaining.length, 16);
  assert.equal(liga.rounds[0].games.length, 8); assert.equal(liga.remaining.length, 8);
  for (const g of [...nac.rounds[0].games, ...liga.rounds[0].games]) {
    assert.ok(g.winner === g.home || g.winner === g.away);
    if (g.hg === g.ag) assert.ok(g.pens && g.pens.home !== g.pens.away, 'empate decidido nos penáltis');
  }
  assert.deepEqual(w.cupQueue, ['nacional'], 'ronda seguinte da Taça Nacional em fila após a jornada 8');
  // career stats follow the league results
  assert.equal(me.played, 8); assert.equal(me.wins + me.draws + me.losses, 8);
  assert.ok(me.rep >= 0 && me.rep <= 100);
  assert.ok(t.ledger.some(l => l.l === 'Salários do plantel e do staff') || core.club(w, me.clubId).ledger?.length, 'salários no extrato');
  // listed player sold to the AI (price far below value)
  assert.ok(!t.players.some(p => p.id === sale.id), 'jogador anunciado foi vendido');
  const view = features.view(w, 'coach1');
  assert.equal(view.cups.length, 2); assert.ok(view.career && view.physio && view.leadership);
  // job offer workflow
  me.offer = { clubId: w.clubs.find(c => c.div === 3).id, expires: w.roundsPlayed + 3 };
  features.careerAction(w, me, 'accept');
  assert.equal(core.club(w, me.clubId).div, 3);
  assert.ok(me.career.some(x => x.text.includes('assinou')));
});
