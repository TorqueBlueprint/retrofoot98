'use strict';
// V25: end-of-match summary. Sentences (each rule with a case that triggers it and one that does not), storage and old saves.
process.env.DATA_FILE = require('node:path').join(require('node:os').tmpdir(), `rf-sum-${process.pid}`, 'state.json');
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../server/core'), live = require('../server/live'), round = require('../server/round'), engine = require('../server/engine');
const sum = require('../server/summary');

// ---------------------------------------------------------------- sentences
const base = () => ({ hg: 0, ag: 0, pens: null, full: true, half: [[5, 5], [5, 5]], g: [], ev: [], pl: { home: [], away: [] },
  st: { pos: [50, 50], sh: [10, 10], on: [3, 3], far: [3, 3], xg: [1, 1], co: [4, 4], fo: [9, 9], pa: [60, 60], sv: [3, 3] } });
let tk = 0;
const goal = (s, m, x = {}) => ({ s, m, t: m * 60 + (tk++ % 5), p: 'x' + m, a: null, k: null, en: [90, 90], ...x });
/** A record from the home coach's side: goals give the score. */
function rec(goals, st = {}, more = {}) {
  const r = base(); r.g = goals; r.hg = goals.filter(g => g.s === 'home').length; r.ag = goals.length - r.hg;
  Object.assign(r.st, st); return Object.assign(r, more);
}
const text = (r, key, side = 'home') => sum.rules(r, side).find(x => x.key === key)?.text;
const H = 'home', A = 'away';
const CASES = {
  'red-me': [rec([goal(A, 60)], {}, { ev: [{ m: 34, t: 34 * 60, s: H, k: 'r' }] }), /menos um desde o minuto 34 e sofreste um golo depois/, rec([goal(A, 88)], {}, { ev: [{ m: 86, t: 86 * 60, s: H, k: 'r' }] })],
  'red-them': [rec([goal(H, 60)], {}, { ev: [{ m: 34, t: 34 * 60, s: A, k: 'yy' }] }), /Eles jogaram com menos um desde o minuto 34 e marcaste um golo/, rec([goal(H, 20)], {}, { ev: [{ m: 34, t: 34 * 60, s: A, k: 'yy' }] })],
  'red-them-wasted': [rec([goal(A, 20)], {}, { ev: [{ m: 34, t: 34 * 60, s: A, k: 'r' }] }), /não marcaste nenhum golo depois disso/, rec([goal(A, 20)], {}, { ev: [{ m: 34, t: 34 * 60, s: A, k: 'y' }] })],
  'late-conceded': [rec([goal(A, 78), goal(A, 88)]), /^Sofreste os dois golos depois do minuto 75\.$/, rec([goal(A, 70), goal(A, 74)])],
  comeback: [rec([goal(A, 10), goal(H, 30), goal(H, 60)]), /Deste a volta: estiveste a perder e ganhaste/, rec([goal(H, 10), goal(A, 30), goal(H, 60)])],
  'late-winner': [rec([goal(H, 10), goal(A, 30), goal(H, 87)]), /golo da vitória só chegou ao minuto 87/, rec([goal(H, 10), goal(A, 30), goal(H, 70)])],
  'lost-lead': [rec([goal(H, 10), goal(H, 20), goal(A, 30), goal(A, 60)]), /Estiveste a ganhar 2–0/, rec([goal(A, 10), goal(H, 30)])],
  'quick-two': [rec([goal(A, 30), goal(A, 34)]), /dois golos em 4 minutos, aos 30 e aos 34/, rec([goal(A, 30), goal(A, 40)])],
  far: [rec([goal(A, 30)], { sh: [15, 9], far: [10, 2] }), /Remataste mais \(15 contra 9\), mas 10 dos teus 15 remates foram de fora da área/, rec([goal(A, 30)], { sh: [15, 9], far: [6, 2] })],
  better: [rec([goal(H, 30)], { sh: [16, 7], xg: [2.3, 0.6] }), /16 remates contra 7 e mais perigo \(2,3 golos esperados contra 0,6\)/, rec([goal(H, 30)], { sh: [16, 7], xg: [0.8, 0.6] })],
  wayward: [rec([goal(A, 30)], { sh: [12, 6], on: [2, 3] }), /mas só 2 remates foram à baliza/, rec([goal(A, 30)], { sh: [12, 6], on: [5, 3] })],
  'fewer-won': [rec([goal(H, 30)], { sh: [4, 13] }), /menos remates do que eles: 4 contra 13/, rec([goal(H, 30)], { sh: [9, 12] })],
  'few-shots': [rec([goal(A, 30)], { sh: [4, 13] }), /Atacaste pouco: 4 remates contra 13/, rec([goal(H, 30)], { sh: [4, 13] })],
  faded: [rec([goal(A, 30)], { sh: [8, 10] }, { half: [[7, 5], [1, 5]] }), /só remataste 1 vez; na primeira parte tinham sido 7/, rec([goal(A, 30)], { sh: [10, 10] }, { half: [[7, 5], [3, 5]] })],
  waste: [rec([goal(H, 30), goal(A, 40)], { xg: [2.1, 1] }), /valiam cerca de 2,1 golos e marcaste um/, rec([goal(H, 30), goal(A, 40)], { xg: [1.5, 1] })],
  clinical: [rec([goal(H, 30), goal(H, 40)], { xg: [0.9, 1], on: [3, 3] }), /dois golos em 3 remates à baliza/, rec([goal(H, 30), goal(H, 40)], { xg: [1.8, 1] })],
  punished: [rec([goal(A, 30), goal(A, 50)], { on: [3, 2] }), /Eles precisaram de pouco: dois golos em 2 remates/, rec([goal(A, 30), goal(A, 50)], { on: [3, 6] })],
  'their-keeper': [rec([], { sv: [2, 6] }), /guarda-redes deles fez 6 defesas/, rec([], { sv: [2, 3] })],
  'my-keeper': [rec([goal(H, 30)], { sv: [6, 1] }), /fez 6 defesas e não sofreste golos/, rec([goal(A, 30)], { sv: [6, 1] })],
  sterile: [rec([goal(A, 30)], { pos: [61, 39], sh: [7, 10] }), /Tiveste mais bola \(61%\), mas remataste menos do que eles \(7 contra 10\)/, rec([goal(A, 30)], { pos: [53, 47], sh: [7, 10] })],
  counter: [rec([goal(H, 30)], { pos: [39, 61] }), /39% de posse/, rec([goal(A, 30)], { pos: [39, 61] })],
  'corners-against': [rec([goal(A, 20, { c: true }), goal(A, 60, { c: true })]), /dois golos na sequência de cantos/, rec([goal(A, 20, { c: true }), goal(A, 60)])],
  'corners-for': [rec([goal(H, 20, { c: true }), goal(H, 60, { c: true })]), /Marcaste dois golos na sequência de cantos/, rec([goal(H, 20, { c: true }), goal(H, 60)])],
  'heads-against': [rec([goal(A, 20, { k: 'head' }), goal(A, 60, { k: 'head' })]), /Sofreste dois golos de cabeça/, rec([goal(A, 20, { k: 'head' }), goal(A, 60)])],
  'heads-for': [rec([goal(H, 20, { k: 'head' }), goal(H, 60, { k: 'head' })]), /Marcaste dois golos de cabeça/, rec([goal(H, 20), goal(H, 60, { k: 'head' })])],
  'pens-against': [rec([goal(A, 20, { k: 'pen' })]), /foi de penálti/, rec([goal(A, 20, { k: 'pen' }), goal(A, 30), goal(A, 60)])],
  'sub-scored': [rec([goal(H, 70, { p: 'b' })], {}, { pl: { home: [['b', 'Rui Sá', 'A', 74, 60, 0, 1, 0]], away: [] } }), /Rui Sá saiu do banco e marcou/, rec([goal(H, 70, { p: 'b' })], {}, { pl: { home: [['b', 'Rui Sá', 'A', 74, 0, 0, 1, 0]], away: [] } })],
  'pen-missed': [rec([goal(A, 20)], {}, { ev: [{ m: 63, s: H, k: 'pm' }] }), /Falhaste um penálti ao minuto 63/, rec([goal(A, 20)], {}, { ev: [{ m: 63, s: A, k: 'pm' }] })],
  shootout: [rec([], {}, { pens: { home: 4, away: 3 } }), /passaste nos penáltis, por 4–3/, rec([])],
  even: [rec([]), /Jogo equilibrado/, rec([], { sh: [15, 8] })]
};
for (const [key, [yes, re, no]] of Object.entries(CASES)) test(`frase «${key}»: aparece só quando os números a dizem`, () => {
  assert.match(text(yes, key) || '', re);
  assert.equal(text(no, key), undefined);
});
test('every rule has a case', () => {
  const src = require('node:fs').readFileSync(require.resolve('../server/summary'), 'utf8');
  const keys = [...src.matchAll(/say\('([a-z-]+)'/g)].map(m => m[1]).filter(k => !k.startsWith('plain'));
  assert.deepEqual(keys.filter(k => !CASES[k]), []);
});
test('"equipa cansada" only when the legs were measured as tired at every one of those goals', () => {
  assert.match(text(rec([goal(A, 78, { en: [71, 90] }), goal(A, 88, { en: [68, 90] })]), 'late-conceded'), /, com a equipa cansada\.$/);
  assert.doesNotMatch(text(rec([goal(A, 78, { en: [85, 60] }), goal(A, 88, { en: [68, 60] })]), 'late-conceded'), /cansada/);
});
test('each coach reads the match from his own side, two or three sentences, one per subject', () => {
  const r = rec([goal(H, 10), goal(A, 50), goal(A, 88)], { sh: [5, 14] });
  assert.ok(sum.sentences(r, 'home').some(t => /Sofreste o último golo ao minuto 88/.test(t)));
  assert.ok(sum.sentences(r, 'away').some(t => /Deste a volta/.test(t)));
  for (const [yes] of Object.values(CASES)) for (const s of [H, A]) { const n = sum.sentences(yes, s).length; assert.ok(n >= 2 && n <= 3, String(n)); }
});
test('a match that was already running when the game was updated never talks about shot zones or unknown goals', () => {
  const r = rec([], { sh: [15, 9], far: [10, 2] }, { full: false }); r.ag = 2;      // two goals nobody logged
  const keys = sum.rules(r, 'home').map(x => x.key);
  for (const k of ['far', 'faded', 'late-conceded', 'quick-two', 'comeback']) assert.ok(!keys.includes(k), k);
});

// ---------------------------------------------------------------- a real round
function world(n = 1) {
  const w = core.createWorld({ name: 'Resumo', country: 'PT', type: 'local', startingDivision: 'all' }, 'c1');
  w.members[0].localName = 'Ana';
  const f = w.fixtures[3][0];
  w.members[0].clubId = f[0].home;
  if (n > 1) w.members.push({ userId: 'L2', owner: 'c1', localName: 'Rui', clubId: f[0].away, ready: false });
  round.ensureAll(w); return w;
}
function finish(w, m) {
  for (let k = 0; m.phase !== 'finished' && k < 500; k++) {
    if (m.phase === 'halftime') m.phase = 'second'; else if (m.phase === 'injury') m.phase = m.eng.half === 2 ? 'second' : 'first';
    live.stepMatch(w, m);
  }
  assert.equal(m.phase, 'finished');
}
/** Only the coach's match is played; the others end 0–0 (they are not under test). */
function playRound(w, before) {
  live.openRound(w);
  const mine = live.ownMatch(w, w.members[0].clubId);
  for (const m of w.live.matches) if (m === mine) { before?.(m); finish(w, m); } else { m.phase = 'finished'; m.minute = 90; }
  return mine;
}
const VIEW = (w, uid) => round.stateForWorld(w, { id: uid }, () => ({ name: 'x' }));

test('one round: the record matches the match, both coaches get theirs, the table effect and the season tally are right', () => {
  const w = world(2), m = playRound(w), f = m.eng.sum;
  assert.equal(f.goals.length, m.hg + m.ag);
  assert.equal(f.half.flat().reduce((a, b) => a + b, 0), m.shots.home + m.shots.away, 'every shot counted once');
  assert.ok(f.far[0] <= m.shots.home && f.far[1] <= m.shots.away);
  assert.equal(live.publicMatch(m).eng, undefined, 'the working facts are never sent');
  round.completeRound(w);
  const [a] = VIEW(w, 'c1').ext.recaps, [b] = VIEW(w, 'L2').ext.recaps;
  assert.equal(a.id, m.id); assert.equal(b.id, m.id); assert.equal(a.n, VIEW(w, 'c1').ext.lastRound.n);
  assert.deepEqual([a.hg, a.ag], [m.hg, m.ag]); assert.ok(a.say.home.length >= 2 && a.say.away.length >= 2);
  const table = w.clubs.filter(c => c.div === 4).sort(core.tableCmp(w)).map(c => c.id);
  assert.deepEqual(a.pos.home, [null, table.indexOf(m.home) + 1]);
  const all = [...a.pl.home, ...a.pl.away];
  assert.equal(all.length, 22 + m.substitutions.home + m.substitutions.away, 'substitutes included');
  assert.equal(a.mom.r, Math.max(...all.filter(p => !a.ev.some(e => e.p === p[0] && /^(r|yy)$/.test(e.k))).map(p => p[3])));
  const best = core.club(w, m[a.mom.s]).players.find(p => p.id === a.mom.id);
  assert.deepEqual(best.ms, { s: 1998, n: 1, r: a.mom.r, m: 1 });
  assert.ok(JSON.stringify(a).length < 4500, 'small record: ' + JSON.stringify(a).length);
});
test('only the last few matches are kept, and the ones of a coach who left go away', () => {
  const w = world(2);
  for (let i = 0; i < sum.KEEP + 3; i++) {
    live.openRound(w); for (const m of w.live.matches) { m.phase = 'finished'; m.minute = 90; }
    round.completeRound(w);
  }
  assert.equal(sum.view(w, 'c1').length, sum.KEEP); assert.equal(sum.view(w, 'L2').length, sum.KEEP);
  assert.ok(w.recaps.length <= sum.KEEP * 2);
  assert.ok(sum.view(w, 'c1')[0].n > sum.view(w, 'c1')[1].n, 'newest first');
  w.members = w.members.filter(x => x.userId !== 'L2');
  live.openRound(w); for (const m of w.live.matches) m.phase = 'finished'; round.completeRound(w);
  assert.ok(w.recaps.every(r => Object.values(r.who).includes('c1')));
});
test('an old save: no recaps yet, a match already running without the new facts, and one without an engine', () => {
  const w = world();
  assert.deepEqual(VIEW(w, 'c1').ext.recaps, []); assert.equal(VIEW(w, 'c1').ext.lastRound, null);
  const m = playRound(w, x => {
    for (let i = 0; i < 40; i++) { if (x.phase === 'injury') x.phase = 'first'; live.stepMatch(w, x); }
    delete x.eng.sum;                                           // saved by the previous version in the middle of the match
    x.hg++; x.events.push({ type: 'goal', side: 'home', minute: 12, tick: 700, text: 'GOLO de Zé! 1–0.', scorerId: x.lineups.home[9], assistId: null, playerId: x.lineups.home[9] });
  });
  assert.equal(m.eng.sum.full, false);
  assert.ok(m.eng.sum.goals.some(g => g.m === 12), 'goals from before the update are read from the commentary');
  const other = w.live.matches.find(x => x !== m); delete other.eng;
  round.completeRound(w);
  assert.equal(VIEW(w, 'c1').ext.recaps.length, 1);
});
test('cup tie on penalties, a red card, and a round without a match of your own', () => {
  const w = world(); w.cupQueue = ['nacional'];
  live.openRound(w); assert.ok(w.live.cup);
  const mine = live.ownMatch(w, w.members[0].clubId), side = live.ownSide(mine, w.members[0].clubId);
  for (const m of w.live.matches) { m.phase = 'finished'; m.minute = 90; if (m !== mine) m.hg = 1; }
  const e = mine.eng, s = side === 'home' ? 0 : 1, off = e.players.find(p => p.s === s && p.pos === 'M');
  sum.onEvent(mine, { type: 'red', side, minute: 30, tick: 1800, playerId: off.id, text: `Cartão vermelho para ${off.nm}.` });
  mine.rt = { [off.id]: 99, [e.players[1].id]: 70 };
  mine.pens = { home: side === 'home' ? 2 : 4, away: side === 'home' ? 4 : 2 };
  round.completeRound(w);
  const r = VIEW(w, 'c1').ext.recaps[0];
  assert.equal(r.round, null); assert.equal(r.cup.stage, '16-avos de final'); assert.deepEqual(r.pos, {}, 'a cup tie does not move the table');
  assert.ok(r.say[side].some(t => /ficaste de fora nos penáltis, por 2–4/.test(t)));
  assert.ok(r.say[side].some(t => /menos um desde o minuto 30 e não sofreste mais/.test(t)));
  assert.notEqual(r.mom.id, off.id, 'a player who was sent off is never the best on the pitch');
  // out of the cup: the next cup round has no match of his, so nothing new is his
  w.cupQueue = ['nacional']; live.openRound(w); assert.equal(live.ownMatch(w, w.members[0].clubId), undefined);
  for (const m of w.live.matches) { m.phase = 'finished'; m.hg = 1; } round.completeRound(w);
  const v = VIEW(w, 'c1').ext; assert.equal(v.recaps.length, 1); assert.notEqual(v.recaps[0].n, v.lastRound.n);
});
test('last round of the season: the final position is the one of the table that is about to be reset; the tally starts again', () => {
  const w = world(); w.round = 23; const id = w.members[0].clubId;
  for (const c of w.clubs) Object.assign(w.standings[c.id], { played: 23, pts: c.id === id ? 60 : 10, gf: 10, ga: 10 });
  const p = core.club(w, id).players[0]; p.ms = { s: 1997, n: 20, r: 1300, m: 4 };
  live.openRound(w); for (const m of w.live.matches) { m.phase = 'finished'; m.rt = Object.fromEntries([...m.lineups.home, ...m.lineups.away].map(x => [x, 66])); }
  round.completeRound(w);
  assert.equal(w.season, 1999);
  const r = VIEW(w, 'c1').ext.recaps[0], side = r.home === id ? 'home' : 'away';
  assert.deepEqual(r.pos[side], [1, 1]); assert.equal(r.round, 24); assert.equal(r.season, 1998);
  if (r.pl[side].some(x => x[0] === p.id)) assert.equal(p.ms.s, 1998);
});
test('a fault in the summary never holds the round', () => {
  const w = world(); live.openRound(w); for (const m of w.live.matches) m.phase = 'finished';
  live.ownMatch(w, w.members[0].clubId).eng.sum = { full: true, goals: 5 };
  const err = console.error; console.error = () => {};
  try { round.completeRound(w); } finally { console.error = err; }
  assert.equal(w.round, 1); assert.equal(w.stage, 'prepare');
});
test('own goal, corner goal and direct free kick are told apart', () => {
  const w = world(); live.openRound(w); const m = live.ownMatch(w, w.members[0].clubId), ros = engine.roster(m.eng);
  sum.feed(m, [[10, 0, 'cross', 3, 0, 1050, 0, 940, 340, 0, 0, 0, 0, 'corner'], [14, 0, 'header', 9, 0, 990, 340, 1060, 340, 0, 0, 0, 'goal']], ros);
  sum.onEvent(m, { type: 'goal', side: 'home', minute: 1, tick: 15, scorerId: ros[9].id, assistId: ros[3].id, text: 'GOLO de X de cabeça! 1–0.' });
  sum.feed(m, [[60, 0, 'shot', 14, 1, 250, 340, -15, 340, 0, 0, 0, 'goal', 'fk']], ros);
  sum.onEvent(m, { type: 'goal', side: 'away', minute: 2, tick: 66, scorerId: ros[14].id, assistId: null, text: 'GOLO de Y! 1–1.' });
  sum.onEvent(m, { type: 'goal', side: 'away', minute: 3, tick: 120, scorerId: null, assistId: null, text: 'Autogolo de Zé! 1–2' });
  sum.feed(m, [[200, 0, 'shot', 14, 1, 250, 340, -15, 340, 0, 0, 0, 'saved', 'fk'], [215, 0, 'shot', 15, 1, 100, 340, -15, 340, 0, 0, 0, 'goal']], ros);
  sum.onEvent(m, { type: 'goal', side: 'away', minute: 4, tick: 220, scorerId: ros[15].id, assistId: null, text: 'GOLO de W! 1–3.' });
  assert.equal(m.eng.sum.goals[3].k, null, 'a rebound is not a direct free kick');
  const [a, b, c] = m.eng.sum.goals;
  assert.equal(a.k, 'head'); assert.equal(a.c, true); assert.equal(b.k, 'free'); assert.equal(b.c, undefined); assert.equal(c.k, 'og'); assert.equal(c.n, 'Zé'); assert.equal(c.p, null);
  assert.deepEqual(m.eng.sum.far, [0, 2]); assert.equal(m.eng.sum.pl[ros[3].id].kp, 1);
});
