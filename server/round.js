'use strict';
// RetroFoot '98 V13.2 · Fim de jornada (liga ou taça) e vista do mundo para cada treinador.
const game = require('./core'), live = require('./live'), features = require('./features'), tactics = require('./tactics'), market = require('./market');
const transfers = require('./transfers');
game.marketOpen = w => transfers.windowOpen(w);
const youth = require('./youth'), club = require('./club'), social = require('./social'), honours = require('./honours');
function ensureAll(w) { w.options ||= { speed: 'normal', windows: true }; features.ensureWorld(w); youth.ensureWorld(w); club.ensureWorld(w); transfers.ensureFreeAgents(w); }
game.onSeasonEnd = w => { const pre = { season: w.season, div: Object.fromEntries(w.clubs.map(c => [c.id, c.div])) }; club.evaluateSponsors(w, pre, w.cups?.list); honours.closeSeason(w, pre); };
function clauseView(w, me) { const out = {}; for (const c of w.clubs) for (const p of c.players) { const exact = market.clauseOf(w, c, p); const k = me ? youth.knowledge(w, me, c, p.id) : 1; out[p.id] = k >= 2 ? { v: exact } : { v: Math.round(exact / 5000) * 5000, approx: true }; } return out; }
function stateForWorld(w, u, account) {
  const snap = game.snapshot(w, u.id, account);
  const mm = game.member(w, u.id), me = mm?.clubId ? game.club(w, mm.clubId) : null;
  snap.clubs = youth.maskClubs(w, me);
  if (me) for (const c of snap.clubs) { if (c.id === me.id) continue; const real = game.club(w, c.id); c.players = c.players.map(p => { const rp = real.players.find(x => x.id === p.id); return rp ? { ...p, ...transfers.playerMarket(w, me, real, rp, { skill: p.skill, potKnown: p.known >= 3 }) } : p; }); }
  if (w.live && snap.live) Object.assign(snap.live, { cup: w.live.cup || null, cupName: w.live.cupName || null, cupStage: w.live.cupStage || null, quick: !!w.live.quick });
  let nextDerby = null;
  if (me && w.stage !== 'live') { const f = w.fixtures[me.div - 1]?.[w.round]?.find(g => g.home === me.id || g.away === me.id); if (f) nextDerby = social.derbyOf(w, game.club(w, f.home), game.club(w, f.away)); }
  return { ...snap, quick: !!w.quick, ext: { ...features.view(w, u.id), auctions: market.view(w), clauses: clauseView(w, me), youth: youth.view(w, me), club: club.view(w, me), social: social.view(w, u.id), ...honours.view(w, u.id), tacticOptions: tactics.OPTIONS, market: transfers.view(w, me), nextDerby, isHost: w.hostId === u.id } };
}
/**
 * V21: after the matches. Injuries heal one round at a time (those picked up today start counting next round), a
 * suspension is served by sitting out the club's match, and whoever was sent off today misses the club's next match.
 */
function recover(w) {
  const hurt = new Set(), sentOff = new Set(), playedToday = new Set();
  for (const m of w.live?.matches || []) {
    playedToday.add(m.home); playedToday.add(m.away);
    for (const id of m.injured || []) hurt.add(id);
    for (const p of m.eng?.players || []) if (p.off) sentOff.add(p.id);
    // also from the commentary, in case the engine state of a finished match was not kept in an old save
    for (const e of m.events || []) if (e.type === 'red' && e.playerId) sentOff.add(e.playerId);
  }
  for (const t of w.clubs) for (const p of t.players) {
    if (p.injury > 0 && !hurt.has(p.id)) p.injury--;
    if (p.susp > 0 && playedToday.has(t.id)) p.susp--;
    if (sentOff.has(p.id)) { p.susp = 1; if (game.owner(w, t.id)) game.log(w, `🟥 ${p.name} (${t.name}) foi expulso e falha o próximo jogo.`); }
  }
}
/** League round or cup round finished: standings, finances, careers, cups, auctions, youth, social, honours. */
function completeRound(w) {
  const outcomes = live.results(w); w._events = []; honours.recordScorers(w);
  recover(w);
  const label = w.live.cup ? `${w.live.cupName} · ${w.live.cupStage}` : `Jornada ${w.round + 1}`;
  social.finishRound(w, label); live.clearFrames(w);
  if (w.live.cup) features.finishCupRound(w, outcomes);
  else {
    const pre = features.preRoundSnapshot(w), season = w.season;
    game.advance(w, outcomes); game.duePayments(w);
    features.afterLeagueRound(w, outcomes, pre);
    club.afterLeagueRound(w, outcomes, pre, (a, b) => social.derbyOf(w, a, b) === 'Dérbi');
    youth.develop(w);
    transfers.afterLeagueRound(w);
    // (free agents age first: whoever is released by club.newSeason has already had his birthday in the squad)
    if (w.season !== season) { youth.newSeason(w); transfers.newSeason(w); club.newSeason(w); }
  }
  social.afterRound(w, outcomes);
  market.settle(w, buyer => w._events.push({ type: 'auction-win', clubId: buyer.id }));
  honours.afterRound(w, outcomes, w._events); delete w._events;
  return outcomes;
}
module.exports = { recover, transfers, ensureAll, stateForWorld, completeRound, youth, club, social, honours, market, tactics, features };
