'use strict';
// V25: the opponent report. It tells a coach what he could know about the next opponent: the table, results, who is
// out, and how the side played in matches ALREADY PLAYED (`t.seen`, written at the end of each match). The saved tactic
// and line-up of another human coach are never read here, and maskRival() takes them out of the world sent to everybody else.
const core = require('./core'), youth = require('./youth'), tactics = require('./tactics'), features = require('./features');
const clamp = core.clamp;
const KEYS = ['m', 'i', 'line', 'tempo', 'width', 'pass'];
const SEEN_MAX = 5;
const human = (w, clubId) => w.members.find(m => m.clubId === clubId) || null;
const analyst = t => clamp(Number(t?.staff?.assistant) || 0, 0, 3);

// ---------------------------------------------------------------- what was seen
/** At kick-off: what both sides show on the pitch. Kept inside the engine state, which never leaves the server. */
function shown(teams) {
  return teams.map(t => ({ f: t.formation || '4-4-2', m: t.mentality || 'Normal', i: t.intensity || 'Normal', ...pickTac(t.tactics), ids: t.players.map(p => p.id) }));
}
const pickTac = x => ({ line: x?.line || 'Normal', tempo: x?.tempo || 'Normal', width: x?.width || 'Normal', pass: x?.pass || 'Misto', trap: !!x?.trap });
/** After the matches of a round (before the season or the round change): one entry per club, one result per match. */
function record(w) {
  if (!w.live?.matches) return;
  if (w.played?.season !== w.season) w.played = { season: w.season, from: w.round, list: [] };
  for (const m of w.live.matches) {
    w.played.list.push({ r: w.round, home: m.home, away: m.away, hg: m.hg, ag: m.ag, ...(m.cup ? { cup: m.cup } : {}), ...(m.pens ? { pens: [m.pens.home, m.pens.away] } : {}) });
    const sh = m.eng?.shown; if (!sh) continue;   // a match that was already under way in an older save
    ['home', 'away'].forEach((side, k) => {
      const t = core.club(w, m[side]); if (!t || !sh[k]) return;
      t.seen = [{ s: w.season, r: w.round, by: human(w, t.id)?.userId || null, ...sh[k] }, ...(Array.isArray(t.seen) ? t.seen : [])].slice(0, SEEN_MAX);
    });
  }
}
/** The matches that say something about the side as it is coached today (a new coach starts from a blank page). */
function seenOf(w, t) {
  const by = human(w, t.id)?.userId || null;
  return (Array.isArray(t.seen) ? t.seen : []).filter(x => x && (x.by || null) === by && Array.isArray(x.ids));
}
/** What other coaches receive of a club led by a human: last match's shape and eleven, never what is saved for the next. */
function maskRival(w, c, out) {
  for (const k of ['seen', 'tacticSlots', 'activeSlot', 'captainId', 'viceId']) delete out[k];
  if (!human(w, c.id)) return out;
  const last = seenOf(w, c)[0];
  out.formation = last?.f || null; out.mentality = last?.m || null; out.intensity = last?.i || null;
  out.lineup = last ? last.ids.filter(id => c.players.some(p => p.id === id)) : [];
  return out;
}

// ---------------------------------------------------------------- the next match
function nextFixture(w, t) {
  const cup = features.pendingCup(w);
  if (cup) { const g = cup.draw?.pairs.find(p => p.home === t.id || p.away === t.id); return g ? { ...g, cup: cup.name, stage: cup.draw.stage } : null; }
  return w.fixtures?.[t.div - 1]?.[w.round]?.find(g => g.home === t.id || g.away === t.id) || null;
}

// ---------------------------------------------------------------- results
function results(w, id) {
  const list = w.played?.season === w.season ? w.played.list : [];
  return list.filter(g => g.home === id || g.away === id).map(g => {
    const home = g.home === id, gf = home ? g.hg : g.ag, ga = home ? g.ag : g.hg;
    return { r: g.r, home, opp: home ? g.away : g.home, gf, ga, cup: g.cup || null, res: gf > ga ? 'V' : gf < ga ? 'D' : 'E', pens: g.pens ? (home ? g.pens : [g.pens[1], g.pens[0]]) : null };
  });
}
function tally(list) { const o = { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 }; for (const g of list) { o.p++; o[g.res === 'V' ? 'w' : g.res === 'E' ? 'd' : 'l']++; o.gf += g.gf; o.ga += g.ga; } return o; }

// ---------------------------------------------------------------- how they play
const mode = list => { const n = new Map(); list.forEach((v, i) => n.set(v, (n.get(v) || 0) + 1 - i * 0.01)); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; };   // most frequent; on a tie the most recent
/** The matches (or, before the first one, the AI club's known style) the report is based on. */
function basis(w, opp, level) {
  const seen = seenOf(w, opp).slice(0, 2 + level);
  if (seen.length) return { kind: 'seen', seen };
  if (human(w, opp.id)) return { kind: 'none', seen: [] };
  const st = tactics.styleOf(opp);
  return { kind: 'pre', seen: [{ f: tactics.fitFormation(opp, st.f), m: st.m, i: st.i, ...pickTac(st), ids: [] }] };
}
// an analyst reads the finer points; without one a coach only sees the obvious
const READ = { m: 0, i: 0, line: 0, width: 1, pass: 1, tempo: 2 };
function style(b, level) {
  const out = {};
  for (const k of KEYS) {
    if (!b.seen.length || level < READ[k]) { out[k] = null; continue; }
    const v = mode(b.seen.map(x => x[k])); out[k] = { v, n: b.seen.filter(x => x[k] === v).length };
  }
  return out;
}

const out = p => (p.injury || 0) > 0 || (p.susp || 0) > 0;
function likelyEleven(b, opp, est, formation) {
  const counts = core.FORMATIONS[formation] || core.FORMATIONS['4-4-2'], last = b.seen[0]?.ids || [];
  const apps = id => b.seen.reduce((a, x, i) => a + (x.ids.includes(id) ? 1 - i * 0.1 : 0), 0);
  const free = opp.players.filter(p => !out(p)), pool = free.length >= 11 ? free : opp.players;
  const ids = [];
  ['G', 'D', 'M', 'A'].forEach((pos, i) => {
    const c = pool.filter(p => p.pos === pos).sort((x, y) => apps(y.id) - apps(x.id) || est(y) - est(x)).slice(0, counts[i]);
    // same left-to-right order as in the last match they played
    const at = id => { const k = last.indexOf(id); return k < 0 ? 99 : k; };
    ids.push(...c.sort((x, y) => at(x.id) - at(y.id)));
  });
  return ids;
}

const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const SECTORS = [['G', 'Baliza'], ['D', 'Defesa'], ['M', 'Meio-campo'], ['A', 'Ataque']];

// ---------------------------------------------------------------- suggestions
// Only answers that the match engine was seen to reward against that kind of side: `node tools/scout-exp.js check` plays
// each one against the AI styles of the same `kind`, and the ones that did not beat the plain tactic clearly are not here.
// `gain` = expected goals per match won by the change (engine of c97b8bc, mean of the runs). Best first within each kind. After a change to
// the engine run the tool again: take out the lines that stopped helping and reorder the rest.
const is = (c, k, v) => c.style[k]?.v === v;
const KINDS = {
  pressao: c => is(c, 'i', 'Alta'), ofensivos: c => is(c, 'm', 'Atacar'), 'linha-baixa': c => is(c, 'line', 'Recuada'), fechados: c => is(c, 'm', 'Defender'),
  normais: c => is(c, 'm', 'Normal') && is(c, 'i', 'Normal') && is(c, 'line', 'Normal')
};
const UP = { title: 'Sobe a linha defensiva', set: { line: 'Subida' } }, ATTACK = { title: 'Joga ao ataque', set: { m: 'Atacar' } };
const TIPS = [
  { kind: 'pressao', gain: 0.37, ...UP, why: 'Eles pressionam muito: com a linha subida a equipa fica mais junta e eles chegam menos vezes à tua baliza.' },
  { kind: 'pressao', gain: 0.30, title: 'Joga com calma', set: { tempo: 'Lento' }, why: 'Não te deixes apressar pela pressão deles: com ritmo lento escolhes melhor o passe e perdes menos bolas.' },
  { kind: 'ofensivos', gain: 0.45, ...UP, why: 'Eles atacam com muita gente: com a linha subida travas os ataques mais longe da tua baliza.' },
  { kind: 'ofensivos', gain: 0.44, ...ATTACK, why: 'Quando eles sobem deixam espaço atrás: com mais gente na frente aproveitas esse espaço.' },
  { kind: 'linha-baixa', gain: 0.35, ...ATTACK, why: 'Eles defendem recuados e deixam-te chegar perto da área: mete lá mais gente.' },
  { kind: 'linha-baixa', gain: 0.20, ...UP, why: 'Eles ficam lá atrás: sobe a equipa toda e defende mais longe da tua baliza.' },
  { kind: 'fechados', gain: 0.27, ...UP, why: 'Eles jogam à defesa e atacam com pouca gente: podes defender mais à frente.' },
  { kind: 'normais', gain: 0.36, ...ATTACK, why: 'É uma equipa equilibrada, que não arrisca muito: toma tu a iniciativa.' }
];
function suggest(c) {
  const used = new Set(), key = x => Object.keys(x.set)[0];
  return TIPS.filter(x => KINDS[x.kind](c)).sort((a, b) => b.gain - a.gain).filter(x => !used.has(key(x)) && used.add(key(x))).slice(0, 1 + c.level)
    .map(x => ({ id: `${x.kind}-${key(x)}`, title: x.title, why: x.why, set: { ...x.set } }));
}

/** The report for the coach of club `t`; null when there is no next match. */
function report(w, t) {
  if (!t || w.stage === 'live') return null;
  const g = nextFixture(w, t); if (!g) return null;
  const opp = core.club(w, g.home === t.id ? g.away : g.home); if (!opp) return null;
  const level = analyst(t), b = basis(w, opp, level), rival = human(w, opp.id);
  const know = p => youth.knowledge(w, t, opp, p.id);
  const est = p => youth.estimate(t, p, know(p)).est;
  const range = p => { const e = youth.estimate(t, p, know(p)); return [clamp(e.est - e.range, 1, 50), clamp(e.est + e.range, 1, 50)]; };
  const formation = b.seen.length ? mode(b.seen.map(x => x.f)) : null;
  const xi = likelyEleven(b, opp, est, formation || '4-4-2');
  const st = w.standings?.[opp.id] || {}, table = w.clubs.filter(c => c.div === opp.div).sort(core.tableCmp(w));
  const all = results(w, opp.id), since = w.played?.season === w.season ? w.played.from : w.round;
  // a save from before V25 has no list of results yet: the league form letters are still there
  const form = all.length ? all.slice(-5).map(x => ({ res: x.res, gf: x.gf, ga: x.ga, home: x.home, opp: x.opp, cup: !!x.cup })) : String(st.form || '').split('').filter(c => 'VED'.includes(c)).map(res => ({ res }));

  // ---- sectors: their likely eleven against ours. The margin of error shrinks with the analyst.
  const mine = require('./live').kickoffPlan(t).ids.map(id => t.players.find(p => p.id === id)).filter(Boolean);
  const half = [3, 2, 1, 0][level];
  const sectors = SECTORS.map(([pos, name]) => {
    const us = mean(mine.filter(p => p.pos === pos).map(p => p.skill)), them = mean(xi.filter(p => p.pos === pos).map(est)), d = them - us;
    return { pos, name, us: Math.round(us), them: [Math.round(them) - half, Math.round(them) + half], edge: d > 2 + half / 2 ? 'them' : d < -2 - half / 2 ? 'us' : 'even' };
  });

  const goals = w.scorers?.[w.season] || {};
  const danger = xi.filter(p => p.pos !== 'G').map(p => {
    const gl = goals[p.id] ? goals[p.id].goals + (goals[p.id].cup || 0) : 0, fm = Array.isArray(p.form) ? p.form : [], avg = fm.length ? mean(fm.map(x => x.r)) / 10 : null;
    return { p, gl, avg, score: est(p) + gl * 1.6 + (avg ? (avg - 6.5) * 3 : 0) + (p.pos === 'A' ? 3 : p.pos === 'M' ? 1 : -2) };
  }).sort((x, y) => y.score - x.score).slice(0, level ? 3 : 2).map(({ p, gl, avg }) => {
    const why = [], best = Math.max(...xi.filter(q => q.pos !== 'G').map(est)), s = know(p) >= 2 ? p.stats : null;
    if (gl) why.push(`${gl} ${gl === 1 ? 'golo' : 'golos'} nesta época`);
    if (avg && avg >= 6.9) why.push(`nota média ${avg.toFixed(1).replace('.', ',')} nos últimos jogos`);
    if (est(p) >= best) why.push('parece ser o mais forte da equipa');
    if (s && s.speed >= p.skill + 5) why.push(`muito rápido (velocidade ${s.speed})`);
    if (s && s.shot >= p.skill + 8) why.push(`remata bem (remate ${s.shot})`);
    if (!why.length) why.push(p.pos === 'A' ? 'é a principal referência no ataque' : p.pos === 'M' ? 'é por ele que passa o jogo' : 'é o melhor da defesa');
    return { id: p.id, name: p.name, pos: p.pos, skill: range(p), why: why.slice(0, 2).join(' e ') };
  });

  const sty = style(b, level);
  return {
    oppId: opp.id, home: g.home === t.id, cup: g.cup || null, stage: g.stage || null, level, coach: rival ? (rival.localName || null) : null, human: !!rival,
    basis: b.kind, matches: b.kind === 'seen' ? b.seen.length : 0, old: b.kind === 'seen' && b.seen[0].s !== w.season,
    div: opp.div, sameDiv: opp.div === t.div, pos: st.played ? table.findIndex(c => c.id === opp.id) + 1 : null, played: st.played || 0, pts: st.pts || 0, gf: st.gf || 0, ga: st.ga || 0,
    form, since, atHome: tally(all.filter(x => x.home)), away: tally(all.filter(x => !x.home)),
    meetings: all.filter(x => x.opp === t.id).map(x => ({ r: x.r, cup: x.cup ? features.CUPS[x.cup]?.name || 'Taça' : null, home: !x.home, gf: x.ga, ga: x.gf, pens: x.pens ? [x.pens[1], x.pens[0]] : null })),
    formation, formationN: formation ? b.seen.filter(x => x.f === formation).length : 0, style: sty,
    eleven: xi.map(p => ({ id: p.id, name: p.name, pos: p.pos, skill: range(p) })),
    danger, sectors,
    out: opp.players.filter(out).map(p => ({ id: p.id, name: p.name, pos: p.pos, why: p.injury > 0 ? 'injury' : 'susp', n: p.injury > 0 ? p.injury : p.susp })),
    tips: suggest({ level, style: sty })
  };
}
module.exports = { TIPS, KINDS, shown, record, seenOf, maskRival, nextFixture, report, analyst, SEEN_MAX };
