"use strict";
const crypto = require("node:crypto");
const seed = require("../data/seed.json");
const FORMATIONS = {
  "4-4-2": [1, 4, 4, 2],
  "4-3-3": [1, 4, 3, 3],
  "4-5-1": [1, 4, 5, 1],
  "3-5-2": [1, 3, 5, 2],
  "5-3-2": [1, 5, 3, 2],
  "4-2-3-1": [1, 4, 5, 1],
  "3-4-3": [1, 3, 4, 3],
  "5-4-1": [1, 5, 4, 1],
  "4-2-4": [1, 4, 2, 4],
};
const TRANSFER_TAX = 0.05;
const DIV = { 1: { power: 43, budget: 115000 }, 2: { power: 35, budget: 42000 }, 3: { power: 27, budget: 13500 }, 4: { power: 18, budget: 4200 } };
const STAFF_ROLES = {
  coach: { label: "Treinador adjunto", fee: 950, wage: 92 },
  doctor: { label: "Médico", fee: 1000, wage: 90 },
  fitness: { label: "Preparador físico", fee: 800, wage: 82 },
  assistant: { label: "Analista tático", fee: 950, wage: 85 },
  psych: { label: "Psicólogo", fee: 650, wage: 68 },
  scout: { label: "Olheiro", fee: 850, wage: 75 },
};
const TRAINING_FOCUS = {
  balanced: { label: "Equilibrado", stats: ["speed", "pass", "shot", "defense", "keeping"] },
  attack: { label: "Ataque", stats: ["shot", "pass", "speed"] },
  defense: { label: "Defesa", stats: ["defense", "speed", "keeping"] },
  passing: { label: "Passe", stats: ["pass", "speed"] },
  fitness: { label: "Resistência", stats: ["speed"] },
};
const id = () => crypto.randomBytes(9).toString("hex");
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const number = (x, min, max) => (Number.isFinite(Number(x)) ? clamp(Math.round(Number(x)), min, max) : min);
// Security: lookups keyed by text from a request must only hit the table's own keys
// ("constructor", "__proto__", "toString"... would otherwise reach Object.prototype and turn money into NaN).
const own = (table, key) => typeof key === "string" && Object.hasOwn(table, key);
// Security: free text typed by players (chat, names): no control characters, no bidi overrides or zero-width marks.
const cleanText = (raw, max) =>
  String(raw ?? "")
    .normalize("NFC")
    .replace(/[\p{Cc}\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const names = require("./names");
function randomName(nat, used) {
  const s = seed.RETRO_DB[nat]?.names || seed.RETRO_DB.PT.names;
  return names.randomName(s, used);
}
function seedClub(name, nat, idx, patch = null) {
  const div = Math.floor(idx / 8) + 1;
  // every new game is a different season: the traditional clubs are a little stronger and richer,
  // but each club's squad strength and money vary at random, so the favourites change from game to game
  const tradition = (3.5 - (idx % 8)) * 0.6;
  const c = { power: Math.round(DIV[div].power + tradition + (Math.random() - 0.5) * 9), budget: Math.round(DIV[div].budget * (0.7 + Math.random() * 0.65 + tradition * 0.04) / 50) * 50 };
  let players = [];
  const used = new Set();
  // Optional user patch (data/patch.json): club rename and squad list. Default database is 100% fictional.
  const def = patch?.paises?.[nat]?.[name] || null;
  const limits = { G: 3, D: 8, M: 8, A: 6 };
  for (const pos of ["G", "D", "M", "A"])
    for (const e of (def?.jogadores || []).filter((x) => x.pos === pos).slice(0, limits[pos])) {
      const p = newPlayer(e.name, pos, nat, e.skill ?? c.power, false);
      if (e.skill) {
        p.skill = e.skill;
      }
      if (e.age) p.age = e.age;
      p.patch = true;
      used.add(e.name);
      players.push(p);
    }
  const targets = { G: 2, D: 6, M: 6, A: 5 };
  for (const pos of ["G", "D", "M", "A"])
    while (players.filter((p) => p.pos === pos).length < targets[pos]) players.push(newPlayer(randomName(nat, used), pos, nat, c.power, false));
  const team = {
    id: id(),
    name: def?.nome || name,
    baseName: name,
    nat,
    div,
    budget: c.budget,
    formation: "4-4-2",
    mentality: "Normal",
    intensity: "Normal",
    players,
    lineup: [],
    morale: 68,
    staff: {},
    trainingAt: -1,
  };
  autoLineup(team);
  return team;
}
function newPlayer(name, pos, nat, power, historical) {
  const skill = clamp(Math.round(power + (Math.random() - 0.5) * 8), 8, 50);
  let off = pos === "G" ? 0 : pos === "D" ? 2 : pos === "M" ? 3 : 5;
  return {
    id: id(),
    name,
    pos,
    nat,
    age: 18 + Math.floor(Math.random() * 15),
    skill,
    historical,
    fitness: 100,
    morale: 70,
    stats: {
      speed: clamp(skill + off + Math.floor(Math.random() * 7 - 3), 1, 50),
      pass: clamp(skill + (pos === "M" ? 7 : 0) + Math.floor(Math.random() * 7 - 3), 1, 50),
      shot: clamp(skill + (pos === "A" ? 8 : -8) + Math.floor(Math.random() * 7 - 3), 1, 50),
      defense: clamp(skill + (pos === "D" ? 8 : -5) + Math.floor(Math.random() * 7 - 3), 1, 50),
      keeping: clamp(skill + (pos === "G" ? 7 : -25), 1, 50),
    },
    wage: Math.max(7, Math.round(skill * skill * 0.038)),
    loan: null,
  };
}
function autoLineup(team) {
  const counts = FORMATIONS[team.formation] || FORMATIONS["4-4-2"];
  const out = [];
  for (const [i, pos] of ["G", "D", "M", "A"].entries())
    out.push(
      ...team.players
        .filter((p) => p.pos === pos)
        .sort((a, b) => b.skill - a.skill)
        .slice(0, counts[i])
        .map((p) => p.id),
    );
  team.lineup = out.slice(0, 11);
  return team.lineup;
}
function validateLineup(t, ids) {
  if (!Array.isArray(ids) || ids.length !== 11 || new Set(ids).size !== 11) return "Escolhe exatamente onze jogadores diferentes.";
  const picked = ids.map((pid) => t.players.find((p) => p.id === pid));
  if (picked.some((p) => !p)) return "O onze contém jogadores que não pertencem ao clube.";
  const counts = FORMATIONS[t.formation];
  if (!counts) return "Formação inválida.";
  for (const [i, pos] of ["G", "D", "M", "A"].entries())
    if (picked.filter((p) => p.pos === pos).length !== counts[i])
      return `A formação ${t.formation} exige ${counts[i]} jogador(es) na posição ${pos}.`;
  return null;
}
function fixtures(ids) {
  const a = [...ids],
    seven = [];
  let circle = a.slice();
  for (let r = 0; r < 7; r++) {
    const match = [];
    for (let i = 0; i < 4; i++) {
      const x = circle[i],
        y = circle[7 - i],
        swap = i === 0 ? r % 2 === 1 : i % 2 === 1;
      match.push({ home: swap ? y : x, away: swap ? x : y });
    }
    seven.push(match);
    circle = [circle[0], circle[7], ...circle.slice(1, 7)];
  }
  const mir = (s) => s.map((round) => round.map((g) => ({ home: g.away, away: g.home })));
  // V15: three full rounds of games (21) plus three more: everyone meets every rival 3 or 4 times (not 2 to 4),
  // and still plays 12 at home and 12 away
  return [...seven, ...mir(seven), ...seven.map((x) => x.map((y) => ({ ...y }))), ...mir(seven.slice(0, 3))];
}
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function makeFixtures(w) {
  // a new draw every season: the calendar (who plays whom and when) changes from game to game
  return [1, 2, 3, 4].map((d) => fixtures(shuffle(w.clubs.filter((c) => c.div === d).map((c) => c.id))));
}
function createWorld({ name, type, country, startingDivision, readyTimeoutMinutes }, hostId) {
  if (!Object.hasOwn(seed.RETRO_DB, country)) throw Error("País inválido.");
  if (!["public", "private", "local"].includes(type)) throw Error("Modo inválido.");
  if (!["4", "all"].includes(startingDivision)) throw Error("Divisão inicial inválida.");
  const patch = names.loadPatch();
  const teams = seed.RETRO_DB[country].clubs.split("|").map((club, i) => seedClub(club, country, i, patch));
  const w = {
    id: id(),
    name: cleanText(name, 55),
    type,
    code: type === "private" ? crypto.randomBytes(4).toString("hex").toUpperCase() : null,
    country,
    startingDivision,
    hostId,
    season: 1998,
    round: 0,
    stage: "prepare",
    roundsPlayed: 0,
    readyTimeoutMinutes,
    typeInfo: "",
    deadline: null,
    clubs: teams,
    fixtures: null,
    members: [],
    standings: {},
    lastResults: [],
    offers: [],
    loans: [],
    transferNews: [],
    history: [],
    createdAt: Date.now(),
    patchName: patch?.nome || null,
    options: { speed: "normal", windows: true },
  };
  if (!w.name || w.name.length < 3) throw Error("O nome precisa de pelo menos 3 letras.");
  w.fixtures = makeFixtures(w);
  for (const t of w.clubs) w.standings[t.id] = { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, pts: 0 };
  w.readyTimeoutMinutes = number(readyTimeoutMinutes, 0, 120);
  if (type !== "public") w.readyTimeoutMinutes = 0;
  w.members.push({ userId: hostId, clubId: null, ready: false });
  log(w, "Mundo criado. Escolhe um clube para começar.");
  return w;
}
function member(w, uid) {
  return w.members.find((m) => m.userId === uid);
}
function club(w, id) {
  return w.clubs.find((x) => x.id === id);
}
function owner(w, clubId) {
  return w.members.find((m) => m.clubId === clubId);
}
function log(w, text) {
  w.history.unshift({ at: Date.now(), season: w.season, round: w.round, text });
  w.history = w.history.slice(0, 100);
}
// V14: market value depends on strength, age, potential (if known) and the years left on the contract.
function valuation(p) {
  const age = p.age || 25;
  const ageK = age <= 19 ? 1.35 : age <= 21 ? 1.25 : age <= 24 ? 1.12 : age <= 28 ? 1 : age <= 30 ? 0.85 : age <= 32 ? 0.65 : 0.45;
  const potK = p.pot > p.skill && age <= 24 ? 1 + (p.pot - p.skill) * 0.035 : 1;
  const c = p.contract;
  const contractK = c === undefined ? 1 : c <= 0 ? 0.35 : c === 1 ? 0.72 : c === 2 ? 0.92 : 1;
  return Math.max(50, Math.round((p.skill * p.skill * 24 * ageK * potK * contractK) / 50) * 50);
}
function teamPower(t) {
  const players = t.lineup.map((id) => t.players.find((p) => p.id === id)).filter(Boolean);
  const chosen = players.length === 11 ? players : t.players.sort((a, b) => b.skill - a.skill).slice(0, 11);
  const base = chosen.reduce((s, p) => s + p.skill * (0.88 + (0.12 * (p.fitness || 80)) / 100), 0) / Math.max(1, chosen.length);
  return (
    base +
    (t.staff?.assistant || 0) * 0.18 +
    (t.mentality === "Atacar" ? 0.6 : t.mentality === "Defender" ? -0.15 : 0) +
    (t.intensity === "Alta" ? 0.8 : t.intensity === "Baixa" ? -0.5 : 0) +
    (t.morale - 65) * 0.035
  );
}
function poisson(lambda) {
  let lim = Math.exp(-lambda),
    p = 1,
    k = 0;
  do {
    k++;
    p *= Math.random();
  } while (p > lim && k < 12);
  return k - 1;
}
function game(home, away) {
  const diff = teamPower(home) - teamPower(away);
  const goalsH = clamp(poisson(clamp(1.23 + diff * 0.048 + 0.13, 0.18, 3.2)), 0, 7);
  const goalsA = clamp(poisson(clamp(1.13 - diff * 0.048, 0.18, 3.2)), 0, 7);
  const performers = (t) =>
    t.lineup
      .map((id) => t.players.find((p) => p.id === id))
      .filter(Boolean)
      .filter((p) => p.pos !== "G");
  const scorers = (t, goals) => {
    const p = performers(t);
    const s = [];
    for (let i = 0; i < goals; i++)
      if (p.length) {
        const weights = p.map((x) => Math.max(1, (x.stats.shot || x.skill) * ({ A: 2, M: 1.15, D: 0.3 }[x.pos] || 1)));
        let n = Math.random() * weights.reduce((a, b) => a + b, 0),
          j = 0;
        while (j < weights.length - 1 && (n -= weights[j]) > 0) j++;
        s.push(p[j].name);
      }
    return s;
  };
  return { home: home.id, away: away.id, hg: goalsH, ag: goalsA, scorersH: scorers(home, goalsH), scorersA: scorers(away, goalsA) };
}
const REST_RECOVERY = 0.45;
function finance(t, w) {
  const gate = { 1: 2500, 2: 1100, 3: 490, 4: 260 }[t.div];
  const wage = t.players.reduce((a, p) => a + p.wage, 0) + Object.entries(STAFF_ROLES).reduce((a, [k, r]) => a + (t.staff?.[k] || 0) * r.wage, 0);
  const loaned = t.players.filter((p) => p.loan);
  const share = loaned.reduce((a, p) => a + p.wage * (1 - p.loan.wageShare / 100), 0);
  const ownerShare = w.loans
    .filter((l) => l.ownerId === t.id)
    .reduce((a, l) => {
      const borrower = club(w, l.borrowerId),
        p = borrower?.players.find((x) => x.id === l.playerId);
      return a + (p?.wage || 0) * (1 - (p?.loan?.wageShare || 100) / 100);
    }, 0);
  t.budget = Math.round(t.budget + gate - wage + share - ownerShare);
  ledger(w, t, gate, "Bilheteira e patrocínios");
  ledger(w, t, -wage, "Salários do plantel e do staff");
  if (share) ledger(w, t, share, "Salários de jogadores emprestados (parte paga pelo outro clube)");
  if (ownerShare) ledger(w, t, -ownerShare, "Parte dos salários de jogadores cedidos");
  t.morale = clamp(t.morale + (t.staff?.psych || 0), 30, 100);
  // V22: the week between matches gives back part of what is missing (a flat +3 kept everybody at 100 because a match
  // cost nothing; the cost of playing is taken in round.recover). A regular starter settles around 90%.
  for (const p of t.players) {
    const f = p.fitness ?? 100;
    p.fitness = clamp(Math.round(f + Math.max(3, (100 - f) * REST_RECOVERY) + (t.staff?.fitness || 0) * 3), 45, 100);
  }
}
// Private worlds can be played (and tested) by a single coach; public worlds need at least two.
function ledger(w, t, amount, label) {
  if (!t || !amount || !Number.isFinite(amount) || !w.members?.some((m) => m.clubId === t.id)) return;
  (t.ledger ||= []).unshift({ s: w.season, j: w.round + 1, a: Math.round(amount), l: label });
  if (t.ledger.length > 80) t.ledger.length = 80;
}
function minCoaches(w) {
  return w.type === "public" ? 2 : 1;
}
function advance(w, providedResults = null) {
  if (w.members.filter((m) => m.clubId).length < minCoaches(w))
    throw Error("São necessários pelo menos dois treinadores para começar um mundo público.");
  const week = w.fixtures.map((div) => div[w.round]);
  const results = [];
  for (const round of week)
    for (const f of round) {
      const h = club(w, f.home),
        a = club(w, f.away);
      const r = providedResults?.find((x) => x.home === h.id && x.away === a.id) || game(h, a);
      results.push(r);
      const sh = w.standings[h.id],
        sa = w.standings[a.id];
      sh.played++;
      sa.played++;
      sh.gf += r.hg;
      sh.ga += r.ag;
      sa.gf += r.ag;
      sa.ga += r.hg;
      // V16: last 5 league results (V/E/D) for the opponent report
      sh.form = ((sh.form || '') + (r.hg > r.ag ? 'V' : r.hg < r.ag ? 'D' : 'E')).slice(-5);
      sa.form = ((sa.form || '') + (r.ag > r.hg ? 'V' : r.ag < r.hg ? 'D' : 'E')).slice(-5);
      if (r.hg > r.ag) {
        sh.won++;
        sh.pts += 3;
        sa.lost++;
        h.morale = clamp(h.morale + 2, 30, 100);
        a.morale = clamp(a.morale - 2, 30, 100);
      } else if (r.hg < r.ag) {
        sa.won++;
        sa.pts += 3;
        sh.lost++;
        a.morale = clamp(a.morale + 2, 30, 100);
        h.morale = clamp(h.morale - 2, 30, 100);
      } else {
        sh.drawn++;
        sa.drawn++;
        sh.pts++;
        sa.pts++;
      }
    }
  for (const t of w.clubs) finance(t, w);
  const roundNumber = w.round + 1;
  w.lastResults = results;
  w.roundsPlayed++;
  w.round++;
  for (const m of w.members) m.ready = false;
  w.deadline = null;
  w.stage = "prepare";
  w.live = null;
  log(w, `Terminada a jornada ${roundNumber}: ${results.length} partidas disputadas.`);
  // AI clubs transact only with AI clubs so that human squads are never changed without consent.
  if (w.round % 2 === 0 && module.exports.marketOpen?.(w) !== false) aiTrade(w);
  for (const l of [...w.loans]) if (l.dueAt <= w.roundsPlayed) endLoan(w, l);
  if (w.round >= 24) nextSeason(w);
  return results;
}
function aiTrade(w) {
  const bots = w.clubs.filter((t) => !owner(w, t.id));
  for (let attempt = 0; attempt < 3; attempt++) {
    const buyer = pick(bots),
      seller = pick(bots);
    if (!buyer || !seller || buyer.id === seller.id) continue;
    // V21: the line where the buyer is shortest for a full squad (counting heads always gave "goalkeeper",
    // so AI clubs almost never traded with each other)
    const full = { G: 2, D: 6, M: 6, A: 5 };
    const short = (x) => buyer.players.filter((p) => p.pos === x).length - full[x];
    const pos = ["G", "D", "M", "A"].sort((a, b) => short(a) - short(b))[0];
    // V21: a full buyer, a short seller or a player on loan can never be part of an AI deal
    if (buyer.players.length >= 25 || seller.players.length <= 14) continue;
    const options = seller.players.filter(
      (p) =>
        p.pos === pos &&
        !p.loan &&
        seller.players.filter((q) => q.pos === pos).length > { G: 2, D: 5, M: 5, A: 3 }[pos] &&
        p.skill <= { 1: 50, 2: 43, 3: 35, 4: 27 }[buyer.div],
    );
    if (!options.length) continue;
    const p = pick(options),
      cost = Math.round(valuation(p) * 0.65);
    if (buyer.budget < cost + 1400) continue;
    // V21: a refused deal (any rule in transfer) is just skipped: an error here used to stop the whole round
    try { transfer(w, seller, buyer, p, cost, 0); } catch { continue; }
    log(w, `IA: ${p.name} transferido do ${seller.name} para o ${buyer.name} por ${cost.toLocaleString("pt-PT")} contos.`);
    return;
  }
}
function nextSeason(w) {
  if (module.exports.onSeasonEnd) module.exports.onSeasonEnd(w);
  const byDiv = (d) =>
    w.clubs
      .filter((c) => c.div === d)
      .sort(tableCmp(w));
  const groups = [1, 2, 3, 4].map(byDiv);
  for (let d = 0; d < 3; d++) {
    groups[d].at(-1).div = d + 2;
    groups[d + 1][0].div = d + 1;
  }
  w.season++;
  w.round = 0;
  w.fixtures = makeFixtures(w);
  for (const c of w.clubs) {
    w.standings[c.id] = { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, pts: 0 };
    for (const p of c.players) {
      p.age++;
      p.fitness = 100;
      p.morale = 72;
      p.seasonGrowth = 0;
      p.seasonStats = 0;
    }
    retirements(w, c);
    autoLineup(c);
  }
  ensureSquads(w);
  log(w, `Começou a época ${w.season}/${String(w.season + 1).slice(-2)} com subidas e descidas.`);
}
// ---------------------------------------------------------------- V15: retirements and squad minimums
const SQUAD_MIN = { G: 2, D: 4, M: 4, A: 2 };
/** Players of 34 and over may hang up their boots at the start of a season (all of them by 38). */
function retirements(w, c) {
  const gone = c.players.filter((p) => !p.loan && p.age >= 34 && Math.random() < Math.min(1, (p.age - 33) * 0.22));
  if (!gone.length) return;
  c.players = c.players.filter((p) => !gone.includes(p));
  if (owner(w, c.id)) log(w, `👋 ${gone.map((p) => `${p.name} (${p.age})`).join(', ')} terminou a carreira no ${c.name}.`);
}
/** A youth-team player steps up where a squad is short (no club is ever left without a goalkeeper). */
function youthCallUp(w, c, pos) {
  const used = new Set(c.players.map((p) => p.name));
  const p = newPlayer(randomName(c.nat || w.country || "PT", used), pos, c.nat || w.country || "PT", Math.max(8, (DIV[c.div]?.power || 25) - 8), false);
  p.age = 17 + Math.floor(Math.random() * 3); p.contract = 3;
  p.pot = clamp(p.skill + 2 + Math.floor(Math.random() * 9), p.skill, 50);   // V21: known from the start (it used to appear only when the save was loaded)
  // V22: a coach's club gets him for nothing, so (like a free agent) AI clubs pay little for him this season and the
  // next, and not the full value for two more (transfers.aiWorth): selling down to 14 players every round and cashing in
  // the boys who filled the gaps was free money
  if (owner(w, c.id)) { p.freeSigned = w.season; p.callUp = true; }
  c.players.push(p);
  if (owner(w, c.id)) log(w, `🌱 ${p.name} (${pos}, ${p.age} anos) subiu da formação para o plantel do ${c.name}.`);
  return p;
}
function ensureSquads(w) {
  for (const c of w.clubs) {
    const human = !!owner(w, c.id);
    for (const [pos, n] of Object.entries(SQUAD_MIN)) {
      const need = human ? (pos === "G" ? 1 : 0) : n;   // coaches manage their own squads; never without a keeper
      while (c.players.filter((p) => p.pos === pos && !p.loan).length < need && c.players.length < 25) youthCallUp(w, c, pos);
    }
    while (c.players.length < 16) youthCallUp(w, c, ["D", "M", "A", "D", "M"][c.players.length % 5]);
    if (human) ensureCanPlay(w, c);
    // V21: an AI club that inherited a coach's formation it cannot fill (5-4-1 with four defenders) played with ten
    else if (validateLineup(c, autoLineup(c))) { c.formation = "4-4-2"; autoLineup(c); }
  }
}
/** V21: formations this squad can fill, position by position. */
function fieldable(t) {
  const have = (pos) => t.players.filter((p) => p.pos === pos).length;
  return Object.keys(FORMATIONS).filter((f) => ["G", "D", "M", "A"].every((pos, i) => have(pos) >= FORMATIONS[f][i]));
}
/**
 * V21: a coach's club must always be able to start the next match (a squad sold down to two defenders used to block
 * READY for ever, and with it the whole world). Order: keep his eleven; fill the gaps; change to a formation the
 * squad can fill; as a last resort the youth team completes a 4-4-2.
 */
function ensureCanPlay(w, t) {
  repairLineup(w, t);
  if (!validateLineup(t, t.lineup)) return t.lineup;
  let options = fieldable(t);
  if (!options.length) {
    for (const [pos, n] of Object.entries({ G: 1, D: 4, M: 4, A: 2 })) while (t.players.filter((p) => p.pos === pos).length < n) youthCallUp(w, t, pos);
    options = fieldable(t);
  }
  if (!options.includes(t.formation)) {
    t.formation = options.includes("4-4-2") ? "4-4-2" : options[0];
    log(w, `📋 ${t.name}: sem jogadores para a formação escolhida, a equipa passa a jogar em ${t.formation}.`);
  }
  autoLineup(t);
  return t.lineup;
}
function transfer(w, seller, buyer, p, amount, sellOn = 0, fullAmount = amount) {
  if (!seller || !buyer || !seller.players.some((x) => x.id === p.id)) throw Error("O jogador já não está disponível.");
  if (seller.players.length <= 14) throw Error("O clube vendedor tem poucos jogadores.");
  if (buyer.players.length >= 25) throw Error("Plantel comprador está cheio.");
  if (buyer.budget < amount + 600) throw Error("Saldo insuficiente; mantém uma reserva mínima.");
  if (p.skill > { 1: 50, 2: 43, 3: 35, 4: 27 }[buyer.div]) throw Error("O jogador excede o limite de força da divisão.");
  if (p.loan) throw Error("Jogador emprestado não está disponível para venda.");
  seller.players = seller.players.filter((x) => x.id !== p.id);
  buyer.players.push(p);
  buyer.budget -= amount;
  seller.budget += amount;
  ledger(w, buyer, -amount, "Compra: " + p.name);
  ledger(w, seller, amount, "Venda: " + p.name);
  const prior = p.sellOn;
  const origin = prior && club(w, prior.origin);
  if (origin && origin.id !== seller.id) {
    const percent = clamp(prior.percent, 0, 25),
      cut = Math.round((fullAmount * percent) / 100);
    seller.budget -= cut;
    origin.budget += cut;
    ledger(w, seller, -cut, "Cláusula de futura venda: " + p.name);
    ledger(w, origin, cut, "Cláusula de futura venda: " + p.name);
    log(w, `Cláusula de venda: ${origin.name} recebeu ${cut} contos pela transferência de ${p.name}.`);
  }
  p.sellOn = sellOn ? { origin: seller.id, percent: sellOn } : null;
  p.morale = 75;
  if (owner(w, seller.id) || owner(w, buyer.id)) {
    const tax = owner(w, seller.id) ? Math.round(fullAmount * TRANSFER_TAX) : 0;
    if (tax) {
      seller.budget -= tax;
      ledger(w, seller, -tax, `Taxa de transferência (${Math.round(TRANSFER_TAX * 100)}%): ${p.name}`);
    }
    if (owner(w, buyer.id)) p.noResaleUntil = (w.roundsPlayed || 0) + 6;
  }
  // V22: what a coach paid and when: for a season AI clubs will not pay him more than that plus 10% (transfers.aiWorth)
  if (owner(w, buyer.id)) p.paid = { a: Math.round(fullAmount), at: w.roundsPlayed || 0 };
  else delete p.paid;
  delete p.callUp;
  repairLineup(w, seller);
  repairLineup(w, buyer);
}
// Human coaches keep their own eleven: only the departed player is replaced. AI clubs pick the best eleven.
function repairLineup(w, t) {
  if (!owner(w, t.id)) return autoLineup(t);
  t.lineup = (t.lineup || []).filter((id) => t.players.some((p) => p.id === id));
  if (!validateLineup(t, t.lineup)) return t.lineup;
  const counts = FORMATIONS[t.formation] || FORMATIONS["4-4-2"];
  for (const [i, pos] of ["G", "D", "M", "A"].entries()) {
    let have = t.lineup.filter((id) => t.players.find((p) => p.id === id)?.pos === pos).length;
    const bench = t.players.filter((p) => p.pos === pos && !t.lineup.includes(p.id)).sort((a, b) => b.skill - a.skill);
    while (have < counts[i] && bench.length) {
      t.lineup.push(bench.shift().id);
      have++;
    }
  }
  if (validateLineup(t, t.lineup)) autoLineup(t);
  return t.lineup;
}
function fulfill(w, o) {
  const buyer = club(w, o.buyerId),
    seller = club(w, o.sellerId),
    p = seller?.players.find((p) => p.id === o.playerId);
  if (!p) throw Error("Jogador já indisponível.");
  if (o.kind === "buy") {
    transfer(w, seller, buyer, p, o.amount - o.installments, o.sellOn, o.amount); // A parte restante é paga na jornada +3.
    if (o.installments) {
      const later = Math.round(o.installments);
      w.transferNews.unshift({ type: "instalment", buyer: buyer.id, seller: seller.id, amount: later, due: w.roundsPlayed + 3, player: p.name });
    }
  } else {
    if (p.loan) throw Error("Jogador já emprestado.");
    if (buyer.players.length >= 25 || seller.players.length <= 14) throw Error("Plantel indisponível.");
    if (buyer.budget < o.amount + 300) throw Error("Saldo insuficiente.");
    buyer.budget -= o.amount;
    seller.budget += o.amount;
    // V21: the loan fee was missing from both clubs' statements
    ledger(w, buyer, -o.amount, "Taxa de empréstimo: " + p.name);
    ledger(w, seller, o.amount, "Taxa de empréstimo recebida: " + p.name);
    seller.players = seller.players.filter((x) => x.id !== p.id);
    buyer.players.push(p);
    p.loan = { owner: seller.id, borrower: buyer.id, wageShare: o.wageShare };
    w.loans.push({ id: id(), playerId: p.id, ownerId: seller.id, borrowerId: buyer.id, dueAt: w.roundsPlayed + o.duration, option: o.option || 0 });
    repairLineup(w, seller);
    repairLineup(w, buyer);
  }
  log(w, `${p.name}: ${seller.name} → ${buyer.name} (${o.kind === "buy" ? "compra" : "empréstimo"}; ${o.amount.toLocaleString("pt-PT")} contos).`);
}
function endLoan(w, l) {
  const ownerClub = club(w, l.ownerId),
    borrower = club(w, l.borrowerId),
    p = borrower?.players.find((p) => p.id === l.playerId);
  if (p) {
    borrower.players = borrower.players.filter((x) => x.id !== p.id);
    ownerClub.players.push(p);
    p.loan = null;
    repairLineup(w, borrower);
    repairLineup(w, ownerClub);
    log(w, `${p.name} regressou ao ${ownerClub.name} no fim do empréstimo.`);
  }
  w.loans = w.loans.filter((x) => x.id !== l.id);
}
function duePayments(w) {
  for (const p of [...w.transferNews])
    if (p.type === "instalment" && p.due <= w.roundsPlayed) {
      const b = club(w, p.buyer),
        s = club(w, p.seller);
      b.budget -= p.amount;
      s.budget += p.amount;
      ledger(w, b, -p.amount, "Prestação: " + p.player);
      ledger(w, s, p.amount, "Prestação recebida: " + p.player);
      log(w, `Prestação paga por ${p.player}: ${p.amount} contos.`);
      w.transferNews.splice(w.transferNews.indexOf(p), 1);
    }
}
function staffAction(w, t, role, kind) {
  if (!own(STAFF_ROLES, role)) throw Error("Função de staff inválida.");
  const info = STAFF_ROLES[role];
  t.staff ||= {};
  const level = t.staff[role] || 0;
  if (kind === "hire") {
    if (level >= 3) throw Error("Staff já está no nível máximo.");
    const cost = Math.round(info.fee * (1 + level * 0.55));
    if (t.budget < cost + 600 + info.wage) throw Error("Saldo insuficiente para contratar staff e manter reserva.");
    t.budget -= cost;
    ledger(w, t, -cost, "Contratação: " + info.label);
    t.staff[role] = level + 1;
    log(w, `${t.name} contratou ${info.label} (nível ${level + 1}) por ${cost} contos.`);
    return;
  }
  if (kind === "fire") {
    if (!level) throw Error("Não existe staff para despedir.");
    t.staff[role] = level - 1;
    log(w, `${t.name} reduziu o staff: ${info.label} para nível ${level - 1}.`);
    return;
  }
  throw Error("Ação inválida de staff.");
}
const TRAIN_STAT_OVER = 10, TRAIN_STATS_SEASON = 4;
function training(w, t, { focus, group, intensity }) {
  if (t.trainingAt === w.roundsPlayed) throw Error("Já treinaste nesta jornada.");
  if (!own(TRAINING_FOCUS, focus)) throw Error("Objetivo de treino inválido.");
  if (!["all", "xi", "reserve", "posG", "posD", "posM", "posA"].includes(group)) throw Error("Grupo de treino inválido.");
  if (!["Baixa", "Normal", "Alta"].includes(intensity)) throw Error("Intensidade de treino inválida.");
  let players =
    group === "all"
      ? t.players
      : group === "xi"
        ? t.players.filter((p) => t.lineup.includes(p.id))
        : group === "reserve"
          ? t.players.filter((p) => !t.lineup.includes(p.id))
          : t.players.filter((p) => p.pos === group.slice(3));
  if (!players.length) throw Error("Não existem jogadores neste grupo.");
  const cost = Math.round(70 + players.length * { Baixa: 15, Normal: 23, Alta: 32 }[intensity]);
  if (t.budget < cost + 600) throw Error("Saldo insuficiente para executar o treino.");
  const boost = { Baixa: 0.78, Normal: 1, Alta: 1.35 }[intensity],
    coach = t.staff?.coach || 0,
    fitness = t.staff?.fitness || 0;
  let gained = 0,
    ratings = 0;
  for (const p of players) {
    const attrs = TRAINING_FOCUS[focus].stats;
    for (const attr of attrs) {
      const value = p.stats[attr] || 0;
      // V22: an attribute cannot run away from the player's level (it went up for ever, to 50), and a season of
      // training adds at most TRAIN_STATS_SEASON points to one player; age takes them back later (youth.decline)
      if (value >= Math.min(50, p.skill + TRAIN_STAT_OVER) || (p.seasonStats || 0) >= TRAIN_STATS_SEASON) continue;
      if (Math.random() < 0.14 * boost * (1 + coach * 0.22)) ((p.stats[attr] = value + 1), (p.seasonStats = (p.seasonStats || 0) + 1), gained++);
    }
    if (p.skill < 50 && (p.seasonGrowth || 0) < 3 && Math.random() < 0.055 * boost * (1 + coach * 0.24)) {
      p.skill++;
      p.seasonGrowth = (p.seasonGrowth || 0) + 1;
      ratings++;
    }
    p.fitness = clamp((p.fitness ?? 100) - { Baixa: 2, Normal: 5, Alta: 9 }[intensity] + fitness * 2, 45, 100);
    if (focus === "fitness") p.fitness = clamp(p.fitness + 2, 45, 100);
  }
  t.budget -= cost;
  ledger(w, t, -cost, "Treino");
  t.trainingAt = w.roundsPlayed;
  log(w, `${t.name} realizou treino (${TRAINING_FOCUS[focus].label}) e melhorou ${gained} atributos e ${ratings} pontos de força.`);
  return { cost, players: players.length, attributes: gained, ratings };
}
function snapshot(w, uid, account) {
  return {
    id: w.id,
    revision: w.revision || 0,
    name: w.name,
    type: w.type,
    inviteCode: w.type === "private" ? w.code : null,
    country: w.country,
    startingDivision: w.startingDivision,
    mode: w.mode,
    season: w.season,
    round: w.round,
    roundsPlayed: w.roundsPlayed,
    deadline: w.deadline,
    readyTimeoutMinutes: w.readyTimeoutMinutes,
    hostId: w.hostId,
    stage: w.stage || "prepare",
    live: w.live ? { startedAt: w.live.startedAt, matches: w.live.matches.map((m) => ({ ...m, roll: null, eng: undefined, tacSnap: undefined })) } : null,
    me: uid,
    members: w.members.map((m) => ({ ...m, offer: m.userId === uid ? m.offer : undefined, name: m.localName || account(m.userId)?.name || "Treinador" })),
    options: w.options || { speed: "normal", windows: true },
    clubs: w.clubs,
    fixtures: w.fixtures.map((x) => x[w.round] || []),
    standings: w.standings,
    results: w.lastResults,
    offers: w.offers.filter((x) => {
      const me = member(w, uid);
      return [x.buyerId, x.sellerId].includes(me?.clubId);
    }),
    loans: w.loans,
    history: w.history.slice(0, 30),
    formations: FORMATIONS,
    staffRoles: STAFF_ROLES,
    trainingFocus: TRAINING_FOCUS,
  };
}
/** The one league-table order used everywhere: points, goal difference, goals scored, then name. */
function tableCmp(w) {
  return (a, b) => {
    const x = w.standings[a.id] || { pts: 0, gf: 0, ga: 0 }, y = w.standings[b.id] || { pts: 0, gf: 0, ga: 0 };
    return y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || String(a.name).localeCompare(String(b.name));
  };
}
module.exports = {
  tableCmp,
  ensureSquads,
  ensureCanPlay,
  SQUAD_MIN,
  ledger,
  transfer,
  repairLineup,
  newPlayer,
  TRANSFER_TAX,
  minCoaches,
  seed,
  FORMATIONS,
  STAFF_ROLES,
  TRAINING_FOCUS,
  staffAction,
  training,
  id,
  clamp,
  number,
  own,
  cleanText,
  createWorld,
  member,
  club,
  owner,
  autoLineup,
  validateLineup,
  valuation,
  advance,
  fulfill,
  duePayments,
  snapshot,
  log,
};
