'use strict';
// RetroFoot '98 V13.2 · Escola de formação, potencial, evolução dos jovens e scouting (atributos escondidos).
const core = require('./core');
const clamp = core.clamp;
const ACADEMY_COST = [9000, 22000, 48000]; // to reach level 1, 2, 3
const isHuman = (w, clubId) => w.members.some(m => m.clubId === clubId);
const rnd = (a, b) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

function ensurePotential(p) {
  if (p.pot === undefined) p.pot = clamp(p.skill + (p.age < 21 ? Math.round(rnd(2, 10)) : p.age < 24 ? Math.round(rnd(0, 5)) : 0), p.skill, 50);
}
function ensureClub(w, t) {
  if (t.academy === undefined) t.academy = isHuman(w, t.id) ? 0 : Math.floor(Math.random() * 3);
  t.youth ||= [];
  for (const p of t.players) ensurePotential(p);
  // a coach who takes over a club gets this season's academy intake
  if (w.youthSeason && isHuman(w, t.id) && t.youthHumanSeason !== w.season) intake(w, t);
}
function ensureWorld(w) {
  w.scout ||= {};
  for (const t of w.clubs) ensureClub(w, t);
  if (!w.youthSeason) { w.youthSeason = w.season; for (const t of w.clubs) intake(w, t); }
}

// ---------------------------------------------------------------- academy intake
function youngster(w, t) {
  const names = require('./names');
  const pools = core.seed.RETRO_DB[t.nat]?.names || core.seed.RETRO_DB.PT.names;
  const used = new Set(w.clubs.flatMap(c => c.players.map(p => p.name)));
  const pos = ['G', 'D', 'D', 'M', 'M', 'M', 'A', 'A'][Math.floor(Math.random() * 8)];
  const divPower = { 1: 43, 2: 35, 3: 27, 4: 18 }[t.div] || 20;
  const skill = clamp(Math.round(divPower * 0.55 + rnd(-3, 4) + t.academy), 8, 30);
  // potential: most youngsters are ordinary; a few can become stars (better academy = better odds)
  let pot = Math.round(28 + t.academy * 3.5 + gauss() * 9 + (Math.random() < 0.06 + t.academy * 0.03 ? rnd(6, 12) : 0));
  pot = clamp(pot, skill + 2, 50);
  const off = pos === 'G' ? 0 : pos === 'D' ? 2 : pos === 'M' ? 3 : 5, j = () => Math.floor(Math.random() * 7 - 3);
  return {
    id: core.id(), name: names.randomName(pools, used), pos, nat: t.nat, age: 16 + Math.floor(Math.random() * 3), skill, pot, historical: false, youth: true,
    fitness: 100, morale: 75, wage: Math.max(5, Math.round(skill * skill * 0.02)), loan: null,
    stats: { speed: clamp(skill + off + j(), 1, 50), pass: clamp(skill + (pos === 'M' ? 6 : 0) + j(), 1, 50), shot: clamp(skill + (pos === 'A' ? 7 : -7) + j(), 1, 50), defense: clamp(skill + (pos === 'D' ? 7 : -5) + j(), 1, 50), keeping: clamp(skill + (pos === 'G' ? 7 : -22), 1, 50) }
  };
}
function intake(w, t) {
  if (isHuman(w, t.id)) t.youthHumanSeason = w.season;
  const n = 2 + t.academy;
  t.youth = Array.from({ length: n }, () => youngster(w, t));
  if (!isHuman(w, t.id)) { // AI clubs keep the best prospect if there is room
    const best = [...t.youth].sort((a, b) => b.pot - a.pot)[0];
    if (best && t.players.length < 23) { t.players.push(best); }
    t.youth = [];
  }
}
function upgradeAcademy(w, t) {
  if (t.academy >= 3) throw Error('A escola de formação já está no nível máximo.');
  const cost = ACADEMY_COST[t.academy];
  if (t.budget < cost + 600) throw Error('Saldo insuficiente para melhorar a formação.');
  t.budget -= cost; core.ledger(w, t, -cost, `Escola de formação: nível ${t.academy + 1}`);
  t.academy++;
  core.log(w, `🌱 ${t.name} melhorou a escola de formação para o nível ${t.academy}.`);
}
function promote(w, t, youthId) {
  const y = t.youth.find(x => x.id === youthId); if (!y) throw Error('Jovem não encontrado.');
  if (t.players.length >= 25) throw Error('Plantel cheio: liberta alguém primeiro.');
  t.youth = t.youth.filter(x => x !== y); delete y.youth; y.academy = true; t.players.push(y);
  setKnown(w, t.id, y.id, 3);
  core.log(w, `🌱 ${t.name} promoveu ${y.name} (${y.age} anos) da formação ao plantel principal.`);
}
function release(w, t, youthId) { t.youth = t.youth.filter(x => x.id !== youthId); }

/** Each league round: young players grow toward their potential, faster with a good coach and when they play. */
function develop(w) {
  for (const t of w.clubs) {
    const coach = t.staff?.coach || 0;
    for (const p of t.players) {
      ensurePotential(p);
      if (p.age > 23 || p.skill >= p.pot) continue;
      const plays = t.lineup.includes(p.id) ? 1.6 : 1;
      const chance = 0.05 * (p.pot - p.skill) / 6 * (1 + coach * 0.22) * plays * (p.age <= 19 ? 1.3 : 1);
      if (Math.random() < chance) {
        p.skill++;
        const keys = p.pos === 'G' ? ['keeping', 'speed'] : p.pos === 'D' ? ['defense', 'speed', 'pass'] : p.pos === 'M' ? ['pass', 'speed', 'shot'] : ['shot', 'speed', 'pass'];
        const k = keys[Math.floor(Math.random() * keys.length)]; p.stats[k] = clamp((p.stats[k] || p.skill) + 1, 1, 50);
        p.wage = Math.max(p.wage, Math.round(p.skill * p.skill * 0.03));
        if (p.academy && p.skill >= 40 && !p.starFlag) { p.starFlag = true; core.log(w, `⭐ ${p.name}, formado no ${t.name}, tornou-se um craque (força ${p.skill})!`); w._events?.push({ type: 'academy-star', clubId: t.id, playerId: p.id }); }
      }
    }
  }
}
/**
 * V22: one more year on a veteran. From 32 the level may drop (as before) and now the attributes the match engine reads
 * drop with it: they stayed at their peak, so a 35-year-old played like he was 28. The legs go first: pace starts to
 * fade at 30, whatever happens to the rest.
 */
function decline(p) {
  if (p.age < 30) return;
  const st = p.stats || {}, drop = (k, n) => { if (Number.isFinite(st[k])) st[k] = clamp(st[k] - n, 1, 50); };
  if (p.age >= 32 || Math.random() < 0.5) drop('speed', 1);
  if (p.age < 32 || Math.random() >= 0.6) return;
  const n = 1 + (p.age >= 34 ? 1 : 0);
  p.skill = Math.max(8, p.skill - n); p.pot = Math.min(p.pot ?? p.skill, p.skill);
  for (const k of ['speed', 'pass', 'shot', 'defense', 'keeping']) drop(k, n);
}
/** Season change: new intake, veterans decline. */
function newSeason(w) {
  if (w.youthSeason === w.season) return;
  w.youthSeason = w.season;
  for (const t of w.clubs) {
    for (const p of t.players) decline(p);
    intake(w, t);
  }
}

// ---------------------------------------------------------------- scouting
function setKnown(w, clubId, pid, lvl) { const m = (w.scout[clubId] ||= {}); m[pid] = Math.max(m[pid] || 0, lvl); }
function knowledge(w, viewerClub, ownerClub, pid) {
  if (!viewerClub) return 1;
  if (viewerClub.id === ownerClub.id) return 3;
  const k = w.scout?.[viewerClub.id]?.[pid] || 0;
  return Math.max(k, ownerClub.div === viewerClub.div ? 1 : 0);
}
const scoutQuota = t => 2 + (t.staff?.scout || 0) * 2;
const scoutCost = t => Math.round(150 * (1 - (t.staff?.scout || 0) * 0.15));
function scoutPlayer(w, t, pid) {
  const owner = w.clubs.find(c => c.players.some(p => p.id === pid)); if (!owner) throw Error('Jogador não encontrado.');
  if (owner.id === t.id) throw Error('Já conheces os teus jogadores.');
  t.scoutUsed = t.scoutUsed?.round === w.roundsPlayed ? t.scoutUsed : { round: w.roundsPlayed, n: 0 };
  if (t.scoutUsed.n >= scoutQuota(t)) throw Error(`Os teus olheiros já fizeram ${scoutQuota(t)} relatórios nesta jornada. Contrata mais olheiros no Staff.`);
  const cost = scoutCost(t); if (t.budget < cost + 600) throw Error('Saldo insuficiente.');
  const cur = knowledge(w, t, owner, pid);
  if (cur >= 3) throw Error('Já tens o relatório completo deste jogador.');
  t.budget -= cost; core.ledger(w, t, -cost, 'Relatório de olheiro');
  t.scoutUsed.n++;
  setKnown(w, t.id, pid, Math.min(3, cur + 1 + Math.floor((t.staff?.scout || 0) / 2)));
  return { level: w.scout[t.id][pid] };
}
const stars = (pot) => clamp(Math.round((pot - 20) / 6), 1, 5);
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
/** The strength a viewer believes a player has (deterministic per viewer and player). */
function estimate(viewerClub, p, k) {
  if (k >= 3) return { range: 0, est: p.skill };
  const range = k === 2 ? 1 : k === 1 ? 3 : 6;
  const off = (hash((viewerClub?.id || '') + p.id) % (2 * range + 1)) - range;
  return { range, est: clamp(p.skill + off, 1, 50) };
}
/** Masks other clubs' squads for a viewer: what you see depends on your scouting. */
function maskClubs(w, viewerClub) {
  return w.clubs.map(c => {
    const mine = viewerClub && c.id === viewerClub.id;
    const out = { ...c };
    if (!mine) { delete out.tactics; delete out.instructions; delete out.planB; delete out.ledger; delete out.youth; delete out.scoutUsed; }
    if (!mine) require('./scouting').maskRival(w, c, out);   // V25: a human rival's saved tactic and eleven stay on the server
    out.players = c.players.map(p => {
      ensurePotential(p);
      const k = knowledge(w, viewerClub, c, p.id);
      if (k >= 3) return { ...p, known: 3, potStars: stars(p.pot), pot: mine ? p.pot : undefined };
      const { range, est } = estimate(viewerClub, p, k);
      return { ...p, skill: est, skillRange: [clamp(est - range, 1, 50), clamp(est + range, 1, 50)], stats: k >= 2 ? p.stats : null, pot: undefined, known: k, potStars: undefined, wage: k >= 1 ? p.wage : undefined };
    });
    return out;
  });
}
function view(w, t) {
  if (!t) return null;
  ensureClub(w, t);
  return { academy: t.academy, academyCost: ACADEMY_COST[t.academy] ?? null, youth: (t.youth || []).map(y => ({ ...y, potStars: stars(y.pot), pot: undefined })), quota: scoutQuota(t), used: t.scoutUsed?.round === w.roundsPlayed ? t.scoutUsed.n : 0, cost: scoutCost(t) };
}

module.exports = { decline, estimate, ensureWorld, ensureClub, upgradeAcademy, promote, release, develop, newSeason, scoutPlayer, maskClubs, knowledge, view, stars };
