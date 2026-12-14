'use strict';
// V22: a match behaves like a real one — a referee with a personality that lasts the whole match, added time that
// depends on the stoppages, the score and the clock changing how the sides play, corner routines, booked players.
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../server/core'), engine = require('../server/engine');

const w = core.createWorld({ name: 'Mundo Real', country: 'PT', type: 'private', startingDivision: '4' }, 'coach1');
function eleven(t) {
  const counts = core.FORMATIONS[t.formation] || core.FORMATIONS['4-4-2'], ps = [];
  ['G', 'D', 'M', 'A'].forEach((pos, i) => ps.push(...t.players.filter(p => p.pos === pos).sort((a, b) => b.skill - a.skill).slice(0, counts[i])));
  return ps;
}
const team = (t, extra = {}) => ({ formation: t.formation, mentality: 'Normal', intensity: 'Normal', players: eleven(t), ...extra });
const newMatch = () => { const z = () => ({ home: 0, away: 0 }); return { hg: 0, ag: 0, events: [], shots: z(), shotsOnTarget: z(), passes: z(), accuratePasses: z(), xg: z(), possession: z(), corners: z(), fouls: z(), offsides: z(), heatmap: Array(96).fill(0) }; };

/** A whole match on the bare engine, ended by the same rule as the live layer; `each` sees every tick. */
function play(seed, extra, each) {
  const e = engine.create([team(w.clubs[0], extra), team(w.clubs[1])], seed), m = newMatch();
  e.teamNames = ['A', 'B'];
  const all = { events: [], acts: [], halfEnd: [] };
  for (let half = 1; half <= 2; half++) {
    const end = half * 2700;
    for (let g = 0; g < 9000; g++) {
      const n = m.events.length;
      engine.tick(e, m);
      all.events.push(...m.events.slice(n)); m.events.length = 0;
      all.acts.push(...engine.drainActions(e));
      if (each) each(e, m);
      if (e.clock >= end && (!engine.dangerous(e) || e.clock >= end + engine.MAX_EXTRA)) break;
    }
    all.halfEnd.push(e.clock - end);
    if (half === 1) engine.halfTime(e);
  }
  return { e, m, ...all };
}

test('V22 árbitro: cada jogo tem um árbitro com critério próprio, o mesmo do princípio ao fim, e o rigoroso apita mais', () => {
  const seen = new Set(); let strict = 0, lenient = 0;
  for (let s = 1; s <= 5; s++) {
    const a = engine.create([team(w.clubs[0]), team(w.clubs[1])], s * 977);
    assert.ok(a.ref.strict >= 0.65 && a.ref.strict <= 1.4 && a.ref.cards >= 0.65 && a.ref.cards <= 1.4, 'critério dentro dos limites');
    seen.add(a.ref.strict);
    assert.deepEqual(JSON.parse(JSON.stringify(a)).ref, a.ref, 'o árbitro fica gravado com o jogo');
    const hard = play(s * 31, { referee: { strict: 1.4, cards: 1.4 } }), soft = play(s * 31, { referee: { strict: 0.65, cards: 0.65 } });
    assert.deepEqual(hard.e.ref, { strict: 1.4, cards: 1.4 }, 'o árbitro nomeado não muda durante o jogo');
    assert.ok(hard.events.some(v => v.type === 'whistle' && /árbitro de hoje é rigoroso/.test(v.text)) && soft.events.some(v => /deixar jogar/.test(v.text)), 'o estilo do árbitro é anunciado');
    strict += hard.m.fouls.home + hard.m.fouls.away; lenient += soft.m.fouls.home + soft.m.fouls.away;
  }
  assert.ok(seen.size >= 4, 'árbitros diferentes de jogo para jogo');
  assert.ok(strict > lenient * 1.25, `o árbitro rigoroso marca mais faltas (${strict} contra ${lenient})`);
});

test('V22 compensação: cada parte tem tempo de compensação anunciado, que depende das paragens, e joga-se até ao fim dele', () => {
  const quiet = play(5), busy = play(5, {}, (e) => { if (e.half === 2 && e.clock < 5400) e.stop[1] = 400; });
  for (const r of [quiet, busy]) {
    const [a1, a2] = r.e.addT;
    assert.ok(a1 >= 1 && a1 <= 4 && a2 >= 1 && a2 <= 7, `minutos de compensação plausíveis (${a1}, ${a2})`);
    assert.equal(r.events.filter(v => /minutos? de compensação/.test(v.text)).length, 2, 'anunciado uma vez em cada parte');
    assert.ok(r.halfEnd[0] >= a1 * 60 && r.halfEnd[1] >= a2 * 60, 'a parte não acaba antes do fim da compensação');
    assert.ok(r.halfEnd[0] <= engine.MAX_EXTRA && r.halfEnd[1] <= engine.MAX_EXTRA, 'nem se arrasta para lá do limite');
  }
  assert.equal(busy.e.addT[1], 7, 'muitas paragens: o máximo de 7 minutos');
  assert.ok(quiet.e.addT[1] < 7, 'um jogo normal tem menos');
});

test('V22 momento do jogo: quem perde no fim arrisca, quem ganha recua; antes da hora de jogo o resultado não mexe com ninguém', () => {
  const early = [], late = [];
  play(9, {}, (e, m) => { m.hg = 1; m.ag = 0; (e.clock < 3500 ? early : e.clock > 4900 ? late : []).push([...e.gs]); });
  assert.ok(early.every(g => g[0] === 0 && g[1] === 0), 'até aos 60 minutos joga-se o plano de jogo');
  assert.ok(late.some(g => g[0] < -0.5) && late.some(g => g[1] > 0.9), 'no fim: a equipa em vantagem recua e a outra sobe');
  assert.ok(late.every(g => g[0] >= -1 && g[1] <= 1));
});

test('V22 cantos e cartões: canto ao primeiro poste, ao segundo, à marca ou curto; segundo amarelo dá vermelho', () => {
  const kinds = new Set(); let shortPass = 0, corners = 0;
  for (let s = 1; s <= 6; s++) {
    let last = null;
    const r = play(s * 53, {}, (e) => {
      if (e.restart && e.restart.type === 'corner' && e.restart !== last) { last = e.restart; kinds.add(e.restart.rt); corners++; }
      for (const p of e.players) assert.ok(p.yc < 2 || p.off, 'com dois amarelos o jogador está expulso');
    });
    shortPass += r.acts.filter(a => a[2] === 'pass' && a[13] === 'corner').length;
    assert.ok(r.acts.filter(a => a[13] === 'corner').every(a => a[2] === 'cross' || a[2] === 'pass'), 'um canto é cruzado ou jogado curto');
  }
  assert.ok(corners >= 10, `há cantos (${corners})`);
  for (const k of kinds) assert.ok(['near', 'far', 'centre', 'short'].includes(k), 'tipo de canto conhecido: ' + k);
  assert.ok(kinds.size >= 3, 'vários tipos de canto');
  assert.ok(shortPass >= 1, 'pelo menos um canto curto');
});
