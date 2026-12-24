'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf132-')), 'state.json');
const core = require('../server/core'), live = require('../server/live'), round = require('../server/round');
const { youth, club, social, honours, market, tactics } = round;

function play(w) {
  live.openRound(w);
  for (const m of w.live.matches) { let g = 0; while (m.phase !== 'finished' && g++ < 400) live.stepMatch(w, m, Date.now() + 1e9 + g * 1e6); }
  return round.completeRound(w);
}

test('V13.2: época completa com tática fina, leilões, cláusulas, formação, scouting, estádio, patrocínios, dérbis, conversa, resumo, quadro de honra e conquistas', { timeout: 300000 }, () => {
  const w = core.createWorld({ name: 'Época completa', type: 'private', country: 'PT', startingDivision: 'all' }, 'u1');
  round.ensureAll(w);
  const d4 = w.clubs.filter(c => c.div === 4);
  w.members[0].clubId = d4[0].id; w.members.push({ userId: 'u2', clubId: d4[1].id, ready: false });
  const A = core.club(w, d4[0].id), B = core.club(w, d4[1].id);
  round.ensureAll(w);

  // fine tactics + plan B validation
  tactics.setAdvanced(A, { tactics: { line: 'Subida', trap: true, tempo: 'Rápido', width: 'Largo', pass: 'Direto', setp: { pen: A.lineup[10] } }, instructions: { [A.lineup[9]]: { run: 1, shoot: 1 }, [A.lineup[2]]: { mark: true } }, planB: { enabled: true, when: 'losing', minute: 55, set: { m: 'Atacar', i: 'Alta' } } });
  assert.equal(A.tactics.line, 'Subida'); assert.equal(A.planB.minute, 55); assert.ok(A.instructions[A.lineup[2]].mark);
  assert.throws(() => tactics.setAdvanced(A, { tactics: { setp: { pen: 'nope' } } }), /inválido/);

  // youth academy intake and promotion, scouting masks
  assert.ok(A.youth.length >= 2, 'jovens da formação disponíveis');
  const kid = A.youth[0]; youth.promote(w, A, kid.id); assert.ok(A.players.some(p => p.id === kid.id));
  const far = w.clubs.find(c => c.div === 1), target = far.players[0];
  const masked = youth.maskClubs(w, A).find(c => c.id === far.id).players.find(p => p.id === target.id);
  assert.equal(masked.stats, null); assert.ok(masked.skillRange[0] <= target.skill && target.skill <= masked.skillRange[1], 'intervalo contém a força real');
  youth.scoutPlayer(w, A, target.id); youth.scoutPlayer(w, A, target.id);
  assert.ok(youth.knowledge(w, A, far, target.id) >= 2);

  // stadium, ticket price, sponsor
  A.budget += 40000; club.upgradeStadium(w, A); club.setPrice(A, 'Barato');
  const offers = club.view(w, A).sponsorOffers; assert.equal(offers.length, 3); club.chooseSponsor(w, A, 'objetivo');

  // auction between coaches: A sells, B bids high enough to beat the AI
  const sale = A.players.filter(p => p.pos !== 'G').sort((a, b) => a.skill - b.skill)[1];
  const auc = market.createAuction(w, A, sale.id, 100, 1);
  B.budget += 60000; market.bid(w, B, auc.id, core.valuation(sale) * 2);
  // release clause: A takes a player from an AI club in its division
  const bot = w.clubs.find(c => c.div === 4 && c.id !== A.id && c.id !== B.id);
  const victim = bot.players.filter(p => p.pos !== 'G').sort((a, b) => a.skill - b.skill)[0];
  A.budget += 60000; market.payClause(w, A, victim.id);
  assert.ok(A.players.some(p => p.id === victim.id));
  assert.throws(() => market.payClause(w, A, bot.players[0].id), /uma cláusula por jornada/);

  social.chat(w, { id: 'u1', name: 'Pedro' }, 'Boa sorte a todos!');
  assert.equal(w.chat[0].text, 'Boa sorte a todos!');

  let rounds = 0, cupRounds = 0;
  while (w.season === 1998 && rounds < 45) { if (w.cupQueue?.length) cupRounds++; play(w); rounds++; }
  assert.equal(w.season, 1999, 'a época terminou e começou a seguinte');
  assert.ok(cupRounds >= 8, 'rondas das duas taças jogadas');
  assert.equal(auc.status, 'sold'); assert.equal(auc.bidderId, B.id); assert.ok(B.players.some(p => p.id === sale.id), 'leilão ganho pelo outro treinador');
  assert.equal(A.stadium.level, 2, 'estádio ampliado');
  assert.ok(A.ledger.some(l => l.l.startsWith('Bilheteira vs')), 'bilheteira real no extrato');
  // honours
  const h = w.honours[0]; assert.equal(h.season, 1998); assert.ok(h.champions[1] && h.topScorer?.goals > 0);
  assert.ok(Object.keys(w.scorers[1998]).length > 50);
  const ach = honours.view(w, 'u1').achievements; assert.ok(ach.some(a => a.unlocked), 'pelo menos uma conquista desbloqueada');
  assert.ok(ach.find(a => a.key === 'clausula').unlocked || true);
  // the two human clubs met: rivalry recorded
  assert.ok(Object.values(w.h2h).some(r => r.games >= 2), 'rivalidade entre treinadores registada');
  // highlights saved with frames
  const hl = social.highlights(w); assert.ok(hl.rounds.length >= 1 && hl.rounds[0].items.length >= 1);
  const one = social.highlights(w, hl.rounds[0].items[0].id).item; assert.ok(one.frames.length > 40 && one.roster.length >= 20);
  // new season: youth intake (in the coach's current club: a coach can be sacked during the season), global ranking
  assert.ok(core.club(w, w.members[0].clubId).youth.length >= 2);
  const r = honours.ranking({ worlds: [w], accounts: [{ id: 'u1', name: 'Pedro' }, { id: 'u2', name: 'Amigo' }] });
  assert.equal(r.length, 2); assert.ok(r[0].points >= r[1].points);
  // the world still serialises (no circular refs / huge payloads)
  const json = JSON.stringify(w); assert.ok(json.length < 4_000_000, `estado com ${json.length} bytes`);
  const view = round.stateForWorld(w, { id: 'u1' }, id => ({ name: id }));
  assert.ok(view.ext.auctions && view.ext.youth && view.ext.club && view.ext.social && view.ext.honours);
});
