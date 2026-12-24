'use strict';
// V25: opponent report — content, what a weak analyst hides, fairness between coaches, old saves, cups and season edges.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_FILE ||= path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-scout-')), 'state.json');
const core = require('../server/core'), live = require('../server/live'), round = require('../server/round'), scouting = require('../server/scouting'), tactics = require('../server/tactics');

const account = id => ({ id, name: 'Conta ' + id });
function world(coaches = ['ana'], extra = {}) {
  const w = core.createWorld({ name: 'Mundo Relatório', country: 'PT', type: 'private', startingDivision: 'all', ...extra }, coaches[0]);
  for (const id of coaches.slice(1)) w.members.push({ userId: id, clubId: null, ready: false });
  round.ensureAll(w); return w;
}
const give = (w, uid, t) => { core.member(w, uid).clubId = t.id; };
const div = (w, d) => w.clubs.filter(c => c.div === d);
/** A round played in an instant: kick-off as in the real thing, then a made-up score instead of 90 minutes. */
function playRound(w, score = (m, k) => [k % 3, (k + 1) % 2]) {
  live.openRound(w);
  w.live.matches.forEach((m, k) => { [m.hg, m.ag] = score(m, k); if (m.cup && m.hg === m.ag) m.pens = { home: 5, away: 4 }; m.phase = 'finished'; });
  round.completeRound(w);
}
const state = (w, uid) => round.stateForWorld(w, { id: uid }, account);
const rep = (w, uid) => state(w, uid).ext.opponent;

test('V25 relatório: primeira jornada sem jogos, depois forma, casa e fora, onze visto e jogos entre os dois', () => {
  const w = world(), me = div(w, 4)[0]; give(w, 'ana', me);
  const r0 = rep(w, 'ana');
  assert.equal(r0.basis, 'pre'); assert.equal(r0.pos, null); assert.deepEqual(r0.form, []); assert.equal(r0.eleven.length, 11); assert.equal(r0.meetings.length, 0);
  for (let k = 0; k < 9; k++) playRound(w);
  const r = rep(w, 'ana'), opp = core.club(w, r.oppId);
  assert.equal(r.basis, 'seen'); assert.equal(r.matches, 2, 'sem analista só se veem os dois últimos jogos');
  assert.equal(r.form.length, 5); assert.ok(r.pos >= 1 && r.pos <= 8);
  const own = w.played.list.filter(g => g.home === opp.id || g.away === opp.id);
  assert.equal(r.atHome.p + r.away.p, own.length); assert.equal(r.atHome.w + r.atHome.d + r.atHome.l, r.atHome.p);
  assert.equal(r.meetings.length, own.filter(g => g.home === me.id || g.away === me.id).length); assert.ok(r.meetings.length >= 1, 'à 10.ª jornada já se encontraram');
  assert.equal(new Set(r.eleven.map(p => p.id)).size, 11); assert.ok(r.danger.length >= 2 && r.danger.every(d => d.why && r.eleven.some(p => p.id === d.id)));
  assert.equal(r.sectors.length, 4);
  // the shape reported is the one the club showed
  assert.equal(r.formation, scouting.seenOf(w, opp)[0].f);
});

test('V25 relatório: lesionados e castigados aparecem e não estão no onze provável', () => {
  const w = world(), me = div(w, 4)[0]; give(w, 'ana', me); playRound(w);
  const opp = core.club(w, rep(w, 'ana').oppId), xi = opp.lineup.map(id => opp.players.find(p => p.id === id));
  for (const p of opp.players) { p.injury = 0; p.susp = 0; }
  const a = xi.find(p => p.pos === 'M'), b = xi.find(p => p.pos === 'D'); a.injury = 2; b.susp = 1;
  const r = rep(w, 'ana');
  assert.deepEqual(new Set(r.out.map(x => x.id)), new Set([a.id, b.id]));
  assert.ok(!r.eleven.some(p => p.id === a.id || p.id === b.id)); assert.equal(r.eleven.length, 11);
});

test('V25 relatório: um analista melhor vê mais; o potencial e os atributos por descobrir nunca aparecem', () => {
  const w = world(), me = div(w, 4)[0]; give(w, 'ana', me); for (let k = 0; k < 5; k++) playRound(w);
  const by = [0, 1, 2, 3].map(l => { me.staff.assistant = l; return rep(w, 'ana'); });
  assert.equal(by[0].style.width, null); assert.equal(by[0].style.tempo, null); assert.ok(by[1].style.width && !by[1].style.tempo); assert.ok(by[2].style.tempo);
  assert.deepEqual(by.map(r => r.matches), [2, 3, 4, 5]);
  const width = r => r.sectors[1].them[1] - r.sectors[1].them[0];
  assert.deepEqual(by.map(width), [6, 4, 2, 0]);
  for (const r of by) { assert.ok(r.tips.length <= r.level + 1); const s = JSON.stringify(r); assert.ok(!/"pot|potStars|"stats"|velocidade|remate /.test(s), 'nada por descobrir'); }
  // unknown player of another division: the range is the scouts' own, the exact number is not there
  const opp = core.club(w, by[0].oppId);
  for (const p of by[3].eleven) { assert.ok(p.skill[1] > p.skill[0]); const real = opp.players.find(x => x.id === p.id).skill; assert.ok(real >= p.skill[0] - 3 && real <= p.skill[1] + 3); }
});

test('V25 justiça: a tática e o onze guardados por outro treinador nunca saem do servidor', () => {
  const w = world(['ana', 'rui']), [a] = div(w, 4); give(w, 'ana', a);
  const f = w.fixtures[3][0].find(g => g.home === a.id || g.away === a.id), b = core.club(w, f.home === a.id ? f.away : f.home); give(w, 'rui', b);
  const save = (form, m, line) => {
    b.formation = form; core.autoLineup(b); b.mentality = m; b.intensity = 'Alta';
    tactics.setAdvanced(b, { tactics: { line, width: 'Largo', pass: 'Direto', tempo: 'Rápido', setp: { pen: b.players[8].id } }, instructions: { [b.players[8].id]: { mark: true } }, planB: { enabled: true, when: 'losing', minute: 61, set: {} } });
    tactics.setSlots(b, [{ formation: form, mentality: m, intensity: 'Alta', tactics: { line } }], core.FORMATIONS); b.activeSlot = 0;
  };
  save('5-3-2', 'Defender', 'Recuada');
  let s = state(w, 'ana'), r = s.ext.opponent, seen = s.clubs.find(c => c.id === b.id);
  assert.equal(r.basis, 'none'); assert.equal(r.formation, null); assert.ok(Object.values(r.style).every(v => v === null)); assert.deepEqual(r.tips, [], 'sem nada visto não há conselhos');
  assert.equal(seen.formation, null); assert.equal(seen.mentality, null); assert.deepEqual(seen.lineup, []);
  // the likely eleven is a guess that does not move with what he saves
  const guess = JSON.stringify(r); save('3-4-3', 'Atacar', 'Subida'); b.lineup = [...b.lineup].reverse(); assert.equal(JSON.stringify(rep(w, 'ana')), guess, 'mudar a tática guardada não muda o relatório do outro');
  for (const k of ['tactics', 'instructions', 'planB', 'tacticSlots', 'activeSlot', 'seen', 'captainId']) assert.ok(!(k in state(w, 'ana').clubs.find(c => c.id === b.id)), k);
  // he still sees his own
  const mine = state(w, 'rui').clubs.find(c => c.id === b.id); assert.equal(mine.formation, '3-4-3'); assert.ok(mine.tacticSlots && mine.planB && mine.lineup.length === 11);
  // during the match the kick-off tactic is not in the public data either
  live.openRound(w); const m = live.ownMatch(w, a.id), side = live.ownSide(m, b.id);
  live.tacticalChange(w, m, side, { mentality: 'Defender', intensity: 'Baixa' });
  assert.ok(m.tacSnap && m.eng.shown); assert.ok(!('tacSnap' in live.publicMatch(m)) && !('eng' in live.publicMatch(m)));
  assert.ok(!/"tacSnap"|"shown"/.test(JSON.stringify(state(w, 'ana')))); assert.equal(state(w, 'ana').ext.opponent, null);
  for (const x of w.live.matches) { x.hg = 1; x.ag = 0; x.phase = 'finished'; }
  const shown = [...m.lineups[side]]; round.completeRound(w);
  // after the match: what he showed, and only that
  save('4-3-3', 'Normal', 'Normal');
  seen = state(w, 'ana').clubs.find(c => c.id === b.id);
  assert.equal(seen.formation, '3-4-3'); assert.equal(seen.mentality, 'Atacar'); assert.deepEqual(new Set(seen.lineup), new Set(shown));
  // the next time they meet the report still speaks of the match that was played
  let guard = 0; while (guard++ < 40 && rep(w, 'ana')?.oppId !== b.id) playRound(w);
  r = rep(w, 'ana'); assert.equal(r.oppId, b.id); save('5-4-1', 'Defender', 'Recuada'); assert.equal(rep(w, 'ana').formation, '4-3-3'); assert.equal(rep(w, 'ana').style.m.v, 'Normal');
  // a new coach at that club: what the old one did says nothing
  core.member(w, 'rui').clubId = null; w.members.push({ userId: 'eva', clubId: b.id, ready: false });
  assert.equal(rep(w, 'ana').basis, 'none');
});

test('V25 jogo antigo: sem registos funciona e começa a guardar; taça com um clube de outra divisão; sem jogo marcado', () => {
  let w = world(); const me = div(w, 4)[0]; give(w, 'ana', me); for (let k = 0; k < 3; k++) playRound(w);
  // a save from before V25: no lists, a tactic picked at random for the AI clubs, form letters in the table
  delete w.played; for (const c of w.clubs) { delete c.seen; c.formation = '4-4-2'; c.mentality = c.intensity = 'Normal'; c.tactics = { line: 'Subida', trap: false, tempo: 'Normal', width: 'Normal', pass: 'Misto', setp: {} }; }
  w = JSON.parse(JSON.stringify(w));
  let r = rep(w, 'ana');
  assert.equal(r.form.length, 3); assert.equal(r.form[0].opp, undefined); assert.equal(r.basis, 'pre'); assert.equal(r.atHome.p + r.away.p, 0);
  // the national cup: every division together
  if (!w.cupQueue.length) { w.cups.list.nacional.weeks = [w.round]; require('../server/features').queueCups(w); }
  assert.ok(w.cupQueue.length); const cup = w.cups.list[w.cupQueue[0]], far = div(w, 1)[0];
  cup.draw.pairs = cup.draw.pairs.map(p => ({ ...p })); const mine = cup.draw.pairs.find(p => p.home === me.id || p.away === me.id), his = cup.draw.pairs.find(p => p.home === far.id || p.away === far.id);
  if (mine !== his) { const slot = mine.home === me.id ? 'away' : 'home', old = mine[slot]; his[his.home === far.id ? 'home' : 'away'] = old; mine[slot] = far.id; }
  r = rep(w, 'ana'); assert.equal(r.oppId, far.id); assert.equal(r.div, 1); assert.equal(r.sameDiv, false); assert.ok(r.cup && r.stage); assert.equal(r.sectors[1].edge, 'them');
  playRound(w); assert.ok(w.played.list.every(g => g.cup)); assert.equal(w.played.from, 3);
  // out of the cup: no next match this week, no report and no error
  cup.weeks = [0, w.round]; cup.draw = null; cup.remaining = cup.remaining.filter(id => id !== me.id); if (cup.remaining.length % 2) cup.remaining.pop(); w.cupQueue = [cup.key]; require('../server/features').cupFixtures(w);
  assert.equal(rep(w, 'ana'), null); w.cupQueue = [];
  // a coach without a club
  core.member(w, 'ana').clubId = null; assert.equal(rep(w, 'ana'), null);
});

test('V25 fim da época: a última jornada fecha bem e a época nova começa com o que se viu na anterior', () => {
  const w = world(), me = div(w, 4)[0]; give(w, 'ana', me);
  let n = 0; while (w.season === 1998 && n++ < 60) { const r = rep(w, 'ana'); if (r) assert.equal(r.eleven.length, 11); playRound(w); }
  assert.equal(w.season, 1999); assert.equal(w.round, 0);
  const r = rep(w, 'ana'); assert.ok(r && r.old && r.basis === 'seen'); assert.equal(r.pos, null); assert.equal(r.meetings.length, 0); assert.equal(r.atHome.p, 0);
  assert.ok(w.clubs.every(c => c.seen.length <= scouting.SEEN_MAX)); playRound(w); assert.equal(w.played.season, 1999); assert.equal(w.played.list.length, 16);
  // no fixtures at all (a damaged or finished calendar)
  w.fixtures = [[], [], [], []]; w.cupQueue = []; assert.equal(scouting.report(w, me), null);
});

test('V25 estilos: cada clube da IA tem o seu, sempre o mesmo, e o onze bate certo com a formação', () => {
  const w = world(); give(w, 'ana', div(w, 4)[0]);
  const st = w.clubs.map(tactics.styleOf);
  assert.ok(new Set(st.map(s => s.k)).size >= 4, 'há variedade'); assert.ok(new Set(st.map(s => s.f)).size >= 3);
  assert.deepEqual(JSON.parse(JSON.stringify(w)).clubs.map(tactics.styleOf), st);
  const mine = core.club(w, core.member(w, 'ana').clubId), before = JSON.stringify([mine.formation, mine.mentality, mine.tactics]);
  for (let k = 0; k < 6; k++) { playRound(w); for (const t of w.clubs) if (t !== mine) { assert.equal(core.validateLineup(t, t.lineup), null, t.name); const f = tactics.styleOf(t).f; assert.ok([f, '4-4-2'].includes(t.formation)); } }
  assert.equal(JSON.stringify([mine.formation, mine.mentality, mine.tactics]), before, 'o clube do treinador não é tocado');
});

test('V25 sugestões: cada uma só aparece com a sua razão, sem repetir a mesma instrução, e o servidor aceita-a', () => {
  const w = world(), me = div(w, 4)[0]; give(w, 'ana', me); me.staff.assistant = 3; playRound(w);
  const opp = core.club(w, rep(w, 'ana').oppId);
  const tips = x => { opp.seen = [{ s: w.season, r: 0, by: null, f: '4-4-2', m: 'Normal', i: 'Normal', line: 'Normal', tempo: 'Normal', width: 'Normal', pass: 'Misto', ids: opp.lineup, ...x }]; return rep(w, 'ana').tips; };
  const kinds = { pressao: { i: 'Alta' }, ofensivos: { m: 'Atacar' }, 'linha-baixa': { line: 'Recuada' }, fechados: { m: 'Defender' }, normais: {} };
  for (const [kind, x] of Object.entries(kinds)) assert.deepEqual(new Set(tips(x).map(t => t.title)), new Set(scouting.TIPS.filter(t => t.kind === kind).map(t => t.title)), kind);
  const all = tips({ i: 'Alta', m: 'Atacar', line: 'Recuada' }); assert.equal(new Set(all.map(t => Object.keys(t.set)[0])).size, all.length, 'uma por instrução'); assert.ok(all.length <= 3);
  me.staff.assistant = 0; assert.ok(tips({ m: 'Atacar' }).length <= 1, 'sem analista, uma só');
  for (const x of scouting.TIPS) { assert.ok(x.gain > 0.15 && scouting.KINDS[x.kind]); for (const [k, v] of Object.entries(x.set)) assert.ok(tactics.OPTIONS[{ m: 'mentality', i: 'intensity' }[k] || k].includes(v)); }
});
