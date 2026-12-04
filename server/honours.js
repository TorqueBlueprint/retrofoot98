'use strict';
// RetroFoot '98 V13.2 · Épocas e prémios: quadro de honra, melhores marcadores, conquistas e ranking global entre mundos.
const core = require('./core');

const ACHIEVEMENTS = {
  'primeira-vitoria': { icon: '✅', name: 'Primeira vitória', text: 'Ganha o primeiro jogo.' },
  'goleada': { icon: '💥', name: 'Goleada', text: 'Ganha por 4 ou mais golos de diferença.' },
  'serie-5': { icon: '🔥', name: 'Em chamas', text: 'Ganha 5 jogos seguidos.' },
  'invencivel': { icon: '🛡', name: 'Invencível', text: '10 jogos seguidos sem perder.' },
  'subida': { icon: '⬆', name: 'Subida de divisão', text: 'Sobe de divisão.' },
  'campeao': { icon: '🏆', name: 'Campeão', text: 'Ganha um campeonato.' },
  'taca': { icon: '🥇', name: 'Taça na vitrina', text: 'Ganha uma taça.' },
  'dobradinha': { icon: '👑', name: 'Dobradinha', text: 'Campeão e vencedor de uma taça na mesma época.' },
  'leilao': { icon: '🔨', name: 'Martelo na mão', text: 'Ganha um leilão.' },
  'clausula': { icon: '💸', name: 'Assalto', text: 'Paga a cláusula de rescisão de um jogador.' },
  'craque-formado': { icon: '⭐', name: 'Fábrica de craques', text: 'Um jogador da tua formação chega a força 40.' },
  'estadio': { icon: '🏟', name: 'Casa nova', text: 'Amplia o estádio.' },
  'derby': { icon: '🔥', name: 'Rei da cidade', text: 'Ganha um dérbi.' },
  'rival': { icon: '⚔', name: 'Rivalidade', text: 'Ganha a outro treinador humano.' },
  'milionario': { icon: '💰', name: 'Cofre cheio', text: 'Chega a 100 000 contos de saldo.' },
  'sobrevivente': { icon: '🚑', name: 'Sobrevivente', text: 'Recupera de uma situação de falência sem seres despedido.' }
};

function unlock(w, member, key) {
  if (!member || !ACHIEVEMENTS[key]) return false;
  member.ach ||= {};
  if (member.ach[key]) return false;
  member.ach[key] = { season: w.season, round: w.round, at: Date.now() };
  const a = ACHIEVEMENTS[key];
  core.log(w, `${a.icon} Conquista desbloqueada: «${a.name}».`);
  return true;
}
const memberOfClub = (w, clubId) => w.members.find(m => m.clubId === clubId);

/** Goals of the round, for the top-scorer table. */
function recordScorers(w) {
  w.scorers ||= {};
  const s = (w.scorers[w.season] ||= {});
  for (const m of w.live?.matches || []) for (const e of m.events) {
    if (e.type !== 'goal' || !e.scorerId) continue;
    const club = core.club(w, e.side === 'home' ? m.home : m.away);
    const p = club?.players.find(x => x.id === e.scorerId);
    const rec = (s[e.scorerId] ||= { name: p?.name || '?', clubId: club?.id, goals: 0, cup: 0 });
    if (m.cup) rec.cup++; else rec.goals++;
    if (club) rec.clubId = club.id;
  }
}

/** After every round (league or cup): achievements driven by results and by the events modules emitted. */
function afterRound(w, results, events) {
  for (const r of results || []) for (const side of ['home', 'away']) {
    const mm = memberOfClub(w, r[side]); if (!mm) continue;
    const gf = side === 'home' ? r.hg : r.ag, ga = side === 'home' ? r.ag : r.hg;
    mm.unbeaten = gf >= ga ? (mm.unbeaten || 0) + 1 : 0;
    if (gf > ga) unlock(w, mm, 'primeira-vitoria');
    if (gf - ga >= 4) unlock(w, mm, 'goleada');
    if ((mm.streak || 0) >= 5) unlock(w, mm, 'serie-5');
    if (mm.unbeaten >= 10) unlock(w, mm, 'invencivel');
  }
  for (const ev of events || []) {
    if (ev.type === 'derby-win') unlock(w, memberOfClub(w, ev.clubId), 'derby');
    if (ev.type === 'rival-win') unlock(w, w.members.find(m => m.userId === ev.userId), 'rival');
    if (ev.type === 'academy-star') unlock(w, memberOfClub(w, ev.clubId), 'craque-formado');
    if (ev.type === 'stadium') unlock(w, memberOfClub(w, ev.clubId), 'estadio');
    if (ev.type === 'auction-win') unlock(w, memberOfClub(w, ev.clubId), 'leilao');
    if (ev.type === 'clause') unlock(w, memberOfClub(w, ev.clubId), 'clausula');
    if (ev.type === 'cup-win') unlock(w, memberOfClub(w, ev.clubId), 'taca');
    if (ev.type === 'administration') { const mm = memberOfClub(w, ev.clubId); if (mm) mm.inTrouble = w.season; }
  }
  for (const mm of w.members) {
    const t = mm.clubId && core.club(w, mm.clubId); if (!t) continue;
    if (t.budget >= 100000) unlock(w, mm, 'milionario');
    if (mm.inTrouble && t.budget > 0 && t.debtRounds === 0) { unlock(w, mm, 'sobrevivente'); mm.inTrouble = null; }
  }
}

/** Season over (called with the final table, before divisions change). */
function closeSeason(w, pre) {
  const season = pre.season;
  const table = d => w.clubs.filter(c => (pre.div[c.id] || c.div) === d).sort((a, b) => { const x = w.standings[a.id], y = w.standings[b.id]; return y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf; });
  const champions = {}; for (const d of [1, 2, 3, 4]) champions[d] = table(d)[0]?.id;
  const sc = Object.entries(w.scorers?.[season] || {}).map(([id, r]) => ({ id, ...r })).sort((a, b) => b.goals - a.goals)[0] || null;
  const cups = Object.fromEntries(Object.values(w.cups?.list || {}).filter(c => c.season === season).map(c => [c.key, c.champion]));
  const coaches = w.members.filter(m => m.clubId).map(m => ({ userId: m.userId, rep: m.rep ?? 55, clubId: m.clubId }));
  const coach = coaches.sort((a, b) => b.rep - a.rep)[0] || null;
  w.honours ||= [];
  w.honours.unshift({ season, champions, cups, topScorer: sc && { name: sc.name, clubId: sc.clubId, goals: sc.goals }, coachOfYear: coach });
  w.honours = w.honours.slice(0, 30);
  for (const d of [1, 2, 3, 4]) { const mm = memberOfClub(w, champions[d]); if (mm) { unlock(w, mm, 'campeao'); if (Object.values(cups).includes(champions[d])) unlock(w, mm, 'dobradinha'); } }
  for (const mm of w.members) if (mm.clubId && pre.div[mm.clubId] && core.club(w, mm.clubId).div < pre.div[mm.clubId]) unlock(w, mm, 'subida');
  core.log(w, `📜 Quadro de honra ${season}/${String(season + 1).slice(-2)}: campeão ${core.club(w, champions[1])?.name}${sc ? ` · melhor marcador ${sc.name} (${sc.goals} golos)` : ''}.`);
}

/** Global ranking across every world of this server. */
function ranking(db) {
  const rows = new Map();
  for (const w of db.worlds) for (const m of w.members) {
    const acc = db.accounts.find(a => a.id === m.userId); if (!acc) continue;
    const r = rows.get(acc.id) || { userId: acc.id, name: acc.name, points: 0, titles: 0, cups: 0, wins: 0, played: 0, ach: new Set(), rep: 0, worlds: 0 };
    r.worlds++; r.wins += m.wins || 0; r.played += m.played || 0; r.rep = Math.max(r.rep, m.rep ?? 55);
    for (const t of m.trophies || []) { if (/^Campeão/.test(t)) r.titles++; else r.cups++; }
    for (const k of Object.keys(m.ach || {})) r.ach.add(k);
    rows.set(acc.id, r);
  }
  return [...rows.values()].map(r => ({ ...r, ach: r.ach.size, points: r.titles * 30 + r.cups * 20 + r.wins * 2 + r.ach.size * 5 + Math.round(r.rep / 5) })).sort((a, b) => b.points - a.points);
}

function view(w, uid) {
  const mm = w.members.find(m => m.userId === uid);
  const season = w.season;
  const scorers = Object.entries(w.scorers?.[season] || {}).map(([id, r]) => ({ id, ...r })).sort((a, b) => b.goals - a.goals || b.cup - a.cup).slice(0, 15);
  return { honours: w.honours || [], scorers, achievements: Object.entries(ACHIEVEMENTS).map(([k, a]) => ({ key: k, ...a, unlocked: mm?.ach?.[k] || null })) };
}

module.exports = { ACHIEVEMENTS, unlock, recordScorers, afterRound, closeSeason, ranking, view };
