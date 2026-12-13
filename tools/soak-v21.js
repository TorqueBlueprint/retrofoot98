'use strict';
// V21 QA soak: whole seasons played through the real server modules (live engine included), with coaches that use
// every mechanic, checking the world's invariants after every step. Slow (about 2 minutes per season per world):
//   node tools/soak-v21.js [seasons=3] [seed=1] [worlds=PT,EN]
// Prints a JSON report (violations, which actions worked, balance numbers). Exit code 1 when an invariant broke.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DATA_FILE ||= path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-soak-')), 'state.json');
const core = require('../server/core'), live = require('../server/live'), round = require('../server/round');
const { youth, club, social, market, tactics, features, transfers } = round;
const inv = require('./qa-invariants');

const SEASONS = Number(process.argv[2] || 3), SEED = Number(process.argv[3] || 1);
const WORLDS = String(process.argv[4] || 'PT,EN').split(',');

// reproducible runs: the game's own dice (the match engine has its own seeded generator)
let rs = SEED >>> 0;
Math.random = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rnd = (n) => Math.floor(Math.random() * n), any = (a) => a[rnd(a.length)];

const report = { seasons: SEASONS, seed: SEED, violations: {}, actions: {}, worlds: {} };
const violation = (tag, msg) => { const k = `${tag}: ${msg.replace(/[0-9a-f]{18}/g, '#')}`; report.violations[k] = (report.violations[k] || 0) + 1; };
function act(name, fn) {
  const a = (report.actions[name] ||= { ok: 0, refused: {} });
  try { const r = fn(); if (r !== false) a.ok++; return r; } catch (e) {
    if (!(e instanceof Error) || /is not|Cannot read|undefined|NaN/.test(e.message)) violation('crash ' + name, String(e?.stack || e).split('\n').slice(0, 2).join(' | '));
    const k = String(e.message).replace(/[\d\s.]+/g, ' ').slice(0, 60); a.refused[k] = (a.refused[k] || 0) + 1; return undefined;
  }
}

// ---------------------------------------------------------------- a coach who uses everything
function pickEleven(t, formation) {
  const counts = core.FORMATIONS[formation], ids = [];
  for (const [i, pos] of ['G', 'D', 'M', 'A'].entries()) {
    const ps = t.players.filter((p) => p.pos === pos).sort((a, b) => ((a.injury > 0 || a.susp > 0) - (b.injury > 0 || b.susp > 0)) || b.skill - a.skill).slice(0, counts[i]);
    if (ps.length < counts[i]) return null;
    ids.push(...ps.map((p) => p.id));
  }
  return ids;
}
function coachTurn(w, uid) {
  const mm = core.member(w, uid), t = core.club(w, mm.clubId), T = transfers;
  const money = (name, fn) => {
    // every coin that moves in or out of a coach's club must be on the statement
    const mark = t.ledger?.[0], before = t.budget;
    const r = act(name, fn);
    const { sum, n } = inv.ledgerSince(t, mark);
    if (Math.abs(t.budget - before - sum) > n + 1) violation('extrato', `${name}: saldo mudou ${t.budget - before} mas o extrato diz ${sum}`);
    return r;
  };
  if (mm.offer && Math.random() < 0.5) { act('career.accept', () => features.careerAction(w, mm, 'accept')); return coachTurn(w, uid); }
  if (mm.offer && Math.random() < 0.3) act('career.reject', () => features.careerAction(w, mm, 'reject'));

  // tactics and line-up (as the /tactics route does)
  act('tactics', () => {
    const form = Math.random() < 0.25 ? any(Object.keys(core.FORMATIONS)) : t.formation;
    const ids = pickEleven(t, form) || pickEleven(t, t.formation); if (!ids) throw Error('sem onze possível');
    const prev = t.formation; t.formation = form;
    const err = core.validateLineup(t, ids); if (err) { t.formation = prev; throw Error(err); }
    t.lineup = ids; t.mentality = any(['Defender', 'Normal', 'Atacar']); t.intensity = any(['Baixa', 'Normal', 'Alta']);
    tactics.setAdvanced(t, { tactics: { line: any(tactics.OPTIONS.line), tempo: any(tactics.OPTIONS.tempo), width: any(tactics.OPTIONS.width), pass: any(tactics.OPTIONS.pass), trap: Math.random() < 0.3, setp: { pen: ids[10], corner: ids[6] } }, instructions: { [ids[9]]: { run: 1, shoot: 1, role: 'pl' }, [ids[2]]: { mark: true }, [ids[5]]: { px: 40, py: 50, adx: 10, ady: -8 } }, planB: { enabled: Math.random() < 0.5, when: any(tactics.OPTIONS.when), minute: 50 + rnd(30), set: { m: 'Atacar', i: 'Alta' } } });
    tactics.setSlots(t, [{ name: 'Casa', formation: t.formation, mentality: 'Atacar', intensity: 'Alta', tactics: t.tactics }, null, { name: 'Fora', formation: '5-4-1' }], core.FORMATIONS);
  });
  act('captain', () => { const a = any(t.players), b = any(t.players.filter((p) => p !== a)); features.setCaptains(t, a.id, b.id); });
  money('training', () => core.training(w, t, { focus: any(Object.keys(core.TRAINING_FOCUS)), group: any(['all', 'xi', 'reserve', 'posG', 'posD', 'posM', 'posA']), intensity: any(['Baixa', 'Normal', 'Alta']) }));
  if (Math.random() < 0.15) money('staff.hire', () => core.staffAction(w, t, any(Object.keys(core.STAFF_ROLES)), 'hire'));
  if (Math.random() < 0.03) money('staff.fire', () => core.staffAction(w, t, any(Object.keys(core.STAFF_ROLES)), 'fire'));
  if (t.players.reduce((a, p) => a + p.fitness, 0) / t.players.length < 88) money('physio.team', () => features.physio(w, t, { kind: 'team' }));
  for (const p of t.players.filter((x) => x.injury > 1)) if (Math.random() < 0.5) money('physio.treat', () => features.physio(w, t, { kind: 'treat', playerId: p.id }));
  for (let k = 0; k < 2; k++) money('scout', () => youth.scoutPlayer(w, t, any(any(w.clubs.filter((c) => c.id !== t.id)).players).id));
  if (w.round < 3 && !(t.sponsor?.season === w.season && !t.sponsor.auto)) act('sponsor', () => club.chooseSponsor(w, t, any(['fixo', 'objetivo', 'taca'])));
  if (Math.random() < 0.1) money('stadium.upgrade', () => club.upgradeStadium(w, t));
  if (Math.random() < 0.2) act('stadium.price', () => club.setPrice(t, any(['Barato', 'Normal', 'Caro'])));
  if (Math.random() < 0.05) money('academy.upgrade', () => youth.upgradeAcademy(w, t));
  if (t.youth?.length && t.players.length < 22 && Math.random() < 0.3) act('youth.promote', () => youth.promote(w, t, t.youth[0].id));
  if (t.youth?.length > 1 && Math.random() < 0.05) act('youth.release', () => youth.release(w, t, t.youth.at(-1).id));
  for (const p of t.players.filter((x) => !x.loan && x.contract <= 1)) if (Math.random() < 0.4) act('contract.renew', () => { const r = club.renew(w, t, p.id, club.wageDemand(p, 2), 2); if (!r.ok) throw Error('recusou'); });
  if (Math.random() < 0.15) act('clause.set', () => market.setClause(w, t, any(t.players).id, any(['Baixa', 'Normal', 'Alta'])));

  // market
  const bots = w.clubs.filter((c) => !core.owner(w, c.id));
  if (Math.random() < 0.6) money('offer.buy', () => {
    const seller = any(bots), p = any(seller.players.filter((x) => x.skill <= T.CAP[t.div])); if (!p) throw Error('sem alvo');
    const ask = T.askingPrice(w, seller, p);
    const o = T.buildOffer(w, t, { playerId: p.id, kind: 'buy', amount: Math.random() < 0.6 ? ask : Math.round(ask * 0.7), installments: Math.random() < 0.3 ? Math.round(ask * 0.3) : 0, sellOn: Math.random() < 0.3 ? 10 : 0 });
    w.offers.unshift(o); T.aiTurn(w, o);
    for (let k = 0; k < 4 && o.status === 'pending' && o.turn === 'buyer'; k++) T.respond(w, t, { offerId: o.id, decision: Math.random() < 0.7 ? 'accept' : 'counter', amount: Math.round(o.amount * 0.9) });
    if (o.status !== 'completed') throw Error('negócio falhou: ' + (o.note || o.status));
  });
  if (Math.random() < 0.25) money('offer.loan', () => {
    const seller = any(bots), p = any(seller.players.filter((x) => x.skill <= T.CAP[t.div] + 4 && !x.loan)); if (!p) throw Error('sem alvo');
    const o = T.buildOffer(w, t, { playerId: p.id, kind: 'loan', amount: Math.max(50, Math.round(core.valuation(p) * 0.05)), duration: any([4, 8, 12, 24]), wageShare: any([50, 75, 100]), option: Math.random() < 0.5 ? T.askingPrice(w, seller, p) : 0 });
    w.offers.unshift(o); T.aiTurn(w, o);
    for (let k = 0; k < 3 && o.status === 'pending' && o.turn === 'buyer'; k++) T.respond(w, t, { offerId: o.id, decision: 'accept' });
    if (o.status !== 'completed') throw Error('negócio falhou: ' + (o.note || o.status));
  });
  for (const o of w.offers.filter((x) => x.status === 'pending' && x.sellerId === t.id && x.turn === 'seller'))
    money('offer.respond', () => T.respond(w, t, { offerId: o.id, decision: any(['accept', 'accept', 'counter', 'reject']), amount: Math.round(o.amount * 1.15) }));
  for (const l of w.loans.filter((x) => x.borrowerId === t.id && x.option)) if (Math.random() < 0.3) money('loan.buy', () => T.exerciseOption(w, t, l.id));
  if (t.players.length < 23 && Math.random() < 0.3) money('free-agent', () => { const p = any(w.freeAgents.filter((x) => x.skill <= T.CAP[t.div])); if (!p) throw Error('sem agentes'); const r = T.signFree(w, t, p.id, p.ask); if (!r.ok) throw Error('recusou'); });
  if (Math.random() < 0.2) act('listing', () => { const p = any(t.players.filter((x) => !t.lineup.includes(x.id))); features.setListing(w, t, p.id, Math.round(core.valuation(p) * 1.1)); });
  if (Math.random() < 0.15) act('auction.create', () => { const p = any(t.players.filter((x) => !t.lineup.includes(x.id))); market.createAuction(w, t, p.id, Math.max(100, Math.round(core.valuation(p) * 0.5)), 1 + rnd(3)); });
  for (const a of (w.auctions || []).filter((x) => x.status === 'open' && x.sellerId !== t.id)) if (Math.random() < 0.3) act('auction.bid', () => market.bid(w, t, a.id, market.minNext(a)));
  for (const a of (w.auctions || []).filter((x) => x.status === 'open' && x.sellerId === t.id && !x.bidderId)) if (Math.random() < 0.1) act('auction.cancel', () => market.cancel(w, t, a.id));
  if (Math.random() < 0.06) money('clause.pay', () => { const c = any(bots), p = any(c.players.filter((x) => x.skill <= T.CAP[t.div])); if (!p) throw Error('sem alvo'); market.payClause(w, t, p.id); });
  if (t.players.length > 22 && Math.random() < 0.3) money('release', () => T.releasePlayer(w, t, any(t.players.filter((x) => !t.lineup.includes(x.id) && !x.loan)).id));
  if (Math.random() < 0.3) act('chat', () => { const last = w.chat?.find((x) => x.userId === uid); if (last) last.at -= 5000; social.chat(w, { id: uid, name: 'QA' }, 'Boa sorte! <b>teste</b>'); });
  // the views every screen is built from
  act('view', () => { const s = round.stateForWorld(w, { id: uid }, () => null); JSON.stringify(s); const bad = []; (function walk(v, p, d) { if (bad.length || d > 9 || v === null || typeof v !== 'object') { if (typeof v === 'number' && !Number.isFinite(v)) bad.push(p); return; } for (const k of Object.keys(v)) walk(v[k], p + '.' + k, d + 1); })(s, 'state', 0); if (bad.length) throw Error('NaN na vista: ' + bad[0]); });
}
// ---------------------------------------------------------------- one round, with the checks around it
function playRound(w, S, activeIds) {
  for (const uid of activeIds) coachTurn(w, uid);
  for (const v of inv.check(w)) violation('antes da ronda', v);
  const humanClubs = w.members.map((m) => core.club(w, m.clubId)).filter(Boolean);
  const marks = humanClubs.map((t) => ({ t, mark: t.ledger?.[0], budget: t.budget, pre: JSON.stringify([t.mentality, t.intensity, t.tactics]) }));
  const leagueRound = !w.cupQueue?.length, seasonBefore = w.season;
  const pre = leagueRound && w.round === 23 ? { table: [1, 2, 3, 4].map((d) => w.clubs.filter((c) => c.div === d).map((c) => c.id)), ages: new Map(w.clubs.flatMap((c) => c.players.map((p) => [p.id, p.age]))) } : null;
  live.openRound(w);
  for (const v of inv.check(w, { stage: 'live', strictSquads: true })) violation('pontapé de saída', v);
  const unfit = new Set(w.clubs.flatMap((c) => c.players.filter((p) => p.injury > 0 || p.susp > 0).map((p) => p.id)));
  for (const m of w.live.matches) {
    const mine = ['home', 'away'].filter((s) => activeIds.some((uid) => core.member(w, uid)?.clubId === m[s]));
    let g = 0, touched = false, subbed = false;
    while (m.phase !== 'finished' && g++ < 600) {
      for (const side of mine) {
        if (m.phase === 'halftime') act('live.continue', () => live.halfContinue(w, m, side));
        if (!touched && m.minute >= 25 && ['first', 'second'].includes(m.phase)) { touched = true; act('live.tactics', () => live.tacticalChange(w, m, side, { mentality: 'Atacar', intensity: 'Alta', line: 'Subida', tempo: 'Rápido', pass: 'Direto', trap: true })); }
        if (!subbed && m.minute >= 60 && ['first', 'second'].includes(m.phase)) {
          subbed = true;
          act('live.sub', () => { const t = core.club(w, m[side]); const out = t.players.find((p) => m.lineups[side].includes(p.id) && p.pos !== 'G' && t.players.some((q) => q.pos === p.pos && !m.lineups[side].includes(q.id) && !(q.injury > 0) && !(q.susp > 0))); if (!out) throw Error('sem suplente'); const inn = t.players.find((q) => q.pos === out.pos && !m.lineups[side].includes(q.id) && !(q.injury > 0) && !(q.susp > 0)); live.applySub(w, m, side, out.id, inn.id); });
        }
      }
      live.stepMatch(w, m, Date.now() + 1e9 + g * 1e6);
    }
    if (m.phase !== 'finished') violation('jogo', 'não chegou ao fim');
    // nobody who was injured or suspended at kick-off may have come on
    for (const side of ['home', 'away']) for (const id of [...m.lineups[side], ...m.subbedOut]) if (unfit.has(id)) S.unfitPlayed++;
    for (const k of ['hg', 'ag']) if (!Number.isInteger(m[k]) || m[k] < 0 || m[k] > 15) violation('jogo', `resultado ${m.hg}-${m.ag}`);
    for (const [pid, r] of Object.entries(m.rt || {})) if (!(r >= 10 && r <= 100)) violation('notas', `nota ${r}`);
    if (m.cup && m.hg === m.ag && !(m.pens && m.pens.home !== m.pens.away)) violation('taça', 'empate sem desempate por penáltis');
    S.matches++; S.goals += m.hg + m.ag; S.home += m.hg > m.ag; S.draw += m.hg === m.ag; S.away += m.hg < m.ag; S.homeGoals += m.hg;
    S.reds += m.events.filter((e) => e.type === 'red').length; S.injuries += m.injured.length;
    S.subsAI += ['home', 'away'].filter((s) => !core.owner(w, m[s])).reduce((a, s) => a + m.substitutions[s], 0);
  }
  for (const x of marks) if (JSON.stringify([x.t.mentality, x.t.intensity, x.t.tactics]) !== x.pre) violation('V19', `${x.t.name}: a tática do banco não voltou ao que estava`);
  const cupBefore = w.live.cup ? { key: w.live.cup, left: w.cups.list[w.live.cup].remaining.length } : null;
  round.completeRound(w);
  if (cupBefore && w.cups.season === seasonBefore && w.cups.list[cupBefore.key].remaining.length !== cupBefore.left / 2) violation('taça', 'a eliminatória não reduziu as equipas a metade');
  for (const x of marks) {
    if (!core.owner(w, x.t.id)) continue;   // sacked or moved during the round
    const { sum, n } = inv.ledgerSince(x.t, x.mark);
    if (Math.abs(x.t.budget - x.budget - sum) > n + 1) violation('extrato', `ronda: saldo do ${x.t.div}.ª div mudou ${Math.round(x.t.budget - x.budget)} mas o extrato soma ${sum}`);
  }
  if (w.season !== seasonBefore) seasonChecks(w, S, pre, seasonBefore);
  for (const v of inv.check(w)) violation('depois da ronda', v);
  return leagueRound;
}

function seasonChecks(w, S, pre, season) {
  const hon = (w.honours || []).find((h) => h.season === season);
  if (!hon) violation('época', 'sem quadro de honra');
  for (const d of [1, 2, 3, 4]) {
    const champ = hon?.champions[d], c = core.club(w, champ);
    if (d > 1 && c && c.div !== d - 1) violation('época', `campeão da ${d}.ª não subiu`);
    if (pre) {
      const up = pre.table[d - 1].filter((id) => core.club(w, id).div === d - 1), down = pre.table[d - 1].filter((id) => core.club(w, id).div === d + 1);
      if (up.length !== (d > 1 ? 1 : 0) || down.length !== (d < 4 ? 1 : 0)) violation('época', `divisão ${d}: sobem ${up.length}, descem ${down.length}`);
    }
  }
  for (const key of ['nacional', 'liga']) if (!(w.cupHistory || []).some((h) => h.season === season && h.champion && h.name === features.CUPS[key].name)) violation('época', `${features.CUPS[key].name} sem vencedor`);
  if (pre) for (const c of w.clubs) for (const p of c.players) { const a = pre.ages.get(p.id); if (a !== undefined && p.age !== a + 1) violation('época', `idade de ${p.age} depois de ${a}`); }
  for (const c of w.clubs) for (const p of c.players) if (p.age >= 39) violation('época', `jogador com ${p.age} anos ainda no ativo`);
  if (w.round !== 0 || Object.values(w.standings).some((s) => s.played || s.pts)) violation('época', 'classificação não recomeçou do zero');
  S.seasons.push(snapshotBalance(w, season));
}

// ---------------------------------------------------------------- balance numbers
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const avg = (a) => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length * 10) / 10 : 0;
function snapshotBalance(w, season) {
  const out = { season, div: {} };
  for (const d of [1, 2, 3, 4]) {
    const cs = w.clubs.filter((c) => c.div === d), ai = cs.filter((c) => !core.owner(w, c.id)), ps = cs.flatMap((c) => c.players);
    out.div[d] = {
      budgetMin: Math.min(...ai.map((c) => c.budget)), budgetMedian: median(ai.map((c) => c.budget)), budgetMax: Math.max(...ai.map((c) => c.budget)), inDebt: ai.filter((c) => c.budget < 0).length,
      wageBillMedian: median(cs.map((c) => transfers.wageBill(c))), squad: avg(cs.map((c) => c.players.length)), skill: avg(ps.map((p) => p.skill)), xiSkill: avg(cs.map((c) => avg(c.lineup.map((id) => c.players.find((p) => p.id === id)?.skill || 0)))), age: avg(ps.map((p) => p.age)), valueMedian: median(ps.map((p) => core.valuation(p)))
    };
  }
  out.freeAgents = w.freeAgents.length; out.administrations = w.clubs.reduce((a, c) => a + (c.administrations || 0), 0);
  return out;
}

// ---------------------------------------------------------------- run
for (const [i, country] of WORLDS.entries()) {
  const started = Date.now();
  const active = i === 0;   // first world: two coaches doing everything; the others: one coach who never touches anything
  const w = core.createWorld({ name: 'Soak ' + country, type: active ? 'private' : 'local', country, startingDivision: 'all' }, 'u1');
  if (!active) { w.mode = 'career'; w.options = { speedX: 2, windows: false }; }
  round.ensureAll(w);
  w.members[0].clubId = w.clubs.filter((c) => c.div === 4)[2].id;
  if (active) w.members.push({ userId: 'u2', clubId: w.clubs.filter((c) => c.div === 1)[3].id, ready: false });
  round.ensureAll(w);
  if (active) core.club(w, w.members[0].clubId).budget += 150000;   // a rich coach reaches the expensive mechanics
  const S = { matches: 0, goals: 0, home: 0, draw: 0, away: 0, homeGoals: 0, reds: 0, injuries: 0, subsAI: 0, unfitPlayed: 0, seasons: [], points: [], fees: [], start: snapshotBalance(w, 'início') };
  const feeRe = /por ([\d\s. ]+) contos/;
  let seenLog = w.history[0], guard = 0;
  while (w.season < 1998 + SEASONS && guard++ < SEASONS * 40) {
    const final = !w.cupQueue?.length && w.round === 23;
    let table = null;
    if (final) table = () => [1, 2, 3, 4].map((d) => w.clubs.filter((c) => c.div === d).map((c) => w.standings[c.id].pts).sort((a, b) => b - a));
    const stBefore = final ? JSON.parse(JSON.stringify(w.standings)) : null, divBefore = final ? Object.fromEntries(w.clubs.map((c) => [c.id, c.div])) : null;
    // the final table is read from the honours entry's season; points spread is taken from results applied to the pre-round table
    playRound(w, S, active ? ['u1', 'u2'] : []);
    if (final && w.lastResults) {
      for (const r of w.lastResults) { const h = stBefore[r.home], a = stBefore[r.away]; if (r.hg > r.ag) h.pts += 3; else if (r.hg < r.ag) a.pts += 3; else { h.pts++; a.pts++; } }
      S.points.push([1, 2, 3, 4].map((d) => Object.keys(divBefore).filter((id) => divBefore[id] === d).map((id) => stBefore[id].pts).sort((a, b) => b - a)));
    }
    for (const h of w.history) { if (h === seenLog) break; const m = /^(IA:|🔨 Vendido|💥|💰 .* foi vendido)/.test(h.text) && feeRe.exec(h.text); if (m) S.fees.push(Number(m[1].replace(/[^\d]/g, ''))); }
    seenLog = w.history[0];
    // a save in the middle of everything must load back to the same world
    // (the first screen a coach opens gives a newly taken club its academy intake: do that before saving, as the server does)
    if (guard % 11 === 0) { for (const m of w.members) round.stateForWorld(w, { id: m.userId }, () => null); const text = JSON.stringify(w), back = JSON.parse(text); round.ensureAll(back); if (JSON.stringify(back) !== text) violation('gravação', 'o mundo muda ao ser gravado e carregado'); }
  }
  if (w.season < 1998 + SEASONS) violation('mundo', 'não avançou até ao fim');
  report.worlds[country] = {
    minutes: Math.round((Date.now() - started) / 6000) / 10, rounds: guard, matches: S.matches,
    goalsPerMatch: Math.round(S.goals / S.matches * 100) / 100, homeWin: Math.round(S.home / S.matches * 1000) / 10, draw: Math.round(S.draw / S.matches * 1000) / 10, awayWin: Math.round(S.away / S.matches * 1000) / 10, homeGoalShare: Math.round(S.homeGoals / S.goals * 1000) / 10,
    redsPerMatch: Math.round(S.reds / S.matches * 100) / 100, injuriesPerMatch: Math.round(S.injuries / S.matches * 100) / 100, aiSubsPerTeam: Math.round(S.subsAI / S.matches / 2 * 100) / 100, unfitPlayed: S.unfitPlayed,
    pointsBySeason: S.points, transfers: { n: S.fees.length, median: median(S.fees), max: Math.max(0, ...S.fees) }, start: S.start, seasons: S.seasons,
    coaches: w.members.map((m) => ({ club: core.club(w, m.clubId)?.name, div: core.club(w, m.clubId)?.div, budget: core.club(w, m.clubId)?.budget, rep: m.rep, played: m.played, wins: m.wins, dismissals: m.dismissals, trophies: m.trophies?.length, ach: Object.keys(m.ach || {}).length }))
  };
}
console.log(JSON.stringify(report, null, 1));
process.exit(Object.keys(report.violations).length ? 1 : 0);
