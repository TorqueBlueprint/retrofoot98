/* RetroFoot '98 · servidor a correr no navegador (gerado por tools/build-web.js, não editar) */
(function () {
'use strict';
const SOURCES = {
"server/backup.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// RetroFoot '98 V25 · a career in a file: what goes into the copy and, above all, what is accepted back.
// The file is untrusted input (anyone can edit or invent one). Nothing here touches the saves: write() and read()
// only build and check objects; index.js stores the result, and takes it back out if it cannot be stored.
//  - only one-player careers between two rounds; account ids, sessions and passwords are never written nor read;
//  - every string in the file loses the characters that could open a tag or an attribute, on top of esc() in the screens;
//  - known fields must have the right type and range (SHAPE); unknown ones are kept (the game grows) but only as plain data;
//  - before it is accepted, the career has to produce its screens and kick off a round on a throwaway copy.
const core = require('./core'), live = require('./live'), features = require('./features'), tactics = require('./tactics'), round = require('./round');

const FORMAT = 'retrofoot98-career', VERSION = 1;
const MAX_TEXT = 8 * 1024 * 1024;   // the JSON text (the same as MAX_JSON in public/js/backup-file.js)
const MAX_NODES = 600000, MAX_DEPTH = 14, MAX_STRING = 2000, MAX_LIST = 5000;
const HOST = '@anfitriao';          // stands for the account that owns the career, which is another one on another computer
const MSG = {
  foreign: 'Este ficheiro não é uma cópia de carreira do RetroFoot.',
  broken: 'O ficheiro está danificado e não dá para o abrir. Usa outra cópia.',
  newer: 'Esta cópia foi feita com uma versão mais recente do jogo. Recarrega a página para atualizar o jogo e tenta outra vez.',
  online: 'Só se podem carregar carreiras de um jogador.',
  live: 'A jornada está a decorrer. Acaba-a primeiro e guarda a cópia a seguir.',
  big: 'O ficheiro é demasiado grande para ser uma cópia de carreira.'
};
/** An error with a message for the player. `why` is only for tests and the console: where the check failed. */
const bad = (k, why = '') => Object.assign(new Error(MSG[k]), { code: k === 'live' ? 409 : k === 'big' ? 413 : 400, kind: k, why });
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------- plain data only
const PROTO = new Set(['__proto__', 'constructor', 'prototype']);
const NATIVE = new Set(Object.getOwnPropertyNames(Object.prototype));   // "toString"... must not be used as a table key either
const SECRET = /^(accounts?|sessions?|passwords?|hash|salt|tokens?|cookies?|email)$/i;
// < > " ` cannot survive in any text of a loaded career; control characters and direction overrides go too
const LOOKALIKE = { '<': '‹', '>': '›', '"': '”', '`': '´' };
const tame = s => s.replace(/[<>"`]/g, c => LOOKALIKE[c]).replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, ' ');
/** A new object with the same plain data: size limits, no prototype keys, no secrets, tame text, ids swapped by `swap`. */
function plain(value, swap) {
  let nodes = 0;
  const text = s => { if (s.length > MAX_STRING) throw bad('broken', 'texto enorme'); return swap(tame(s)); };
  const walk = (v, depth) => {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) throw bad('broken', 'demasiados dados');
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'string') return text(v);
    if (typeof v === 'number') { if (!Number.isFinite(v) || Math.abs(v) > 1e13) throw bad('broken', 'número'); return v; }
    if (Array.isArray(v)) { if (v.length > MAX_LIST) throw bad('broken', 'lista enorme'); return v.map(x => walk(x, depth + 1)); }
    const keys = Object.keys(v); if (keys.length > MAX_LIST) throw bad('broken', 'lista enorme');
    const out = {};
    for (const k of keys) {
      if (PROTO.has(k)) throw bad('broken', 'chave ' + k);
      if (k.length > 90) throw bad('broken', 'chave enorme');
      if (SECRET.test(k)) continue;
      const key = text(k); if (PROTO.has(key)) throw bad('broken', 'chave ' + key);
      out[key] = walk(v[k], depth + 1);
    }
    return out;
  };
  return walk(value, 0);
}
/** Swaps one user id for another, alone or inside a pair ("id|id": the head-to-head records, whose halves are sorted). */
const swapper = (from, to) => s => s === from ? to : s.includes('|') && s.split('|').includes(from) ? s.split('|').map(x => x === from ? to : x).sort().join('|') : s;

// ---------------------------------------------------------------- the shape of a career
// Each rule gets (value, path). A missing or null field is fine (old saves) unless it is wrapped in must().
const no = (path, v) => { throw bad('broken', `${path} = ${String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 60)}`); };
const opt = f => (v, p) => { if (v !== undefined && v !== null) f(v, p); };
const must = f => (v, p) => { if (v === undefined || v === null) no(p, v); f(v, p); };
const num = (min = -1e13, max = 1e13) => opt((v, p) => { if (typeof v !== 'number' || v < min || v > max) no(p, v); });
const int = (min, max) => opt((v, p) => { if (!Number.isInteger(v) || v < min || v > max) no(p, v); });
const bool = opt((v, p) => { if (typeof v !== 'boolean') no(p, v); });
const str = (max = 200) => opt((v, p) => { if (typeof v !== 'string' || v.length > max) no(p, v); });
const word = opt((v, p) => { if (typeof v !== 'string' || v.length > 60 || NATIVE.has(v)) no(p, v); });   // used to look things up
const oneOf = list => opt((v, p) => { if (!list.includes(v)) no(p, v); });
const ID = /^[A-Za-z]?[0-9a-f]{6,64}$/;
const id = opt((v, p) => { if (typeof v !== 'string' || !ID.test(v)) no(p, v); });
const list = (f, max) => opt((v, p) => { if (!Array.isArray(v) || v.length > max) no(p, v); v.forEach((x, i) => f(x, `${p}[${i}]`)); });
const obj = fields => opt((v, p) => { if (!isObj(v)) no(p, v); for (const k in fields) fields[k](v[k], `${p}.${k}`); });
const map = (f, key = ID) => opt((v, p) => { if (!isObj(v)) no(p, v); for (const k of Object.keys(v)) { if (!key.test(k) || NATIVE.has(k)) no(p + ' chave', k); f(v[k], `${p}.${k}`); } });

const O = tactics.OPTIONS, YEAR = int(1900, 9999), ROUND = int(-1, 1e6), N = num(), COUNT = int(0, 1e6), POS = oneOf(['G', 'D', 'M', 'A']);
const FORMATION = oneOf(Object.keys(core.FORMATIONS));
const STATS = obj({ speed: must(num(0, 99)), pass: must(num(0, 99)), shot: must(num(0, 99)), defense: must(num(0, 99)), keeping: must(num(0, 99)) });
const PLAYER = must(obj({
  id: must(id), name: must(str(60)), pos: must(POS), nat: word, skill: must(num(1, 99)), pot: num(0, 99), age: must(int(10, 70)), wage: num(0), baseWage: num(0), stats: STATS,
  fitness: num(0, 100), morale: num(0, 100), injury: int(0, 100), susp: int(0, 100), contract: int(0, 20), listPrice: num(0), ask: num(0),
  form: list(must(obj({ r: must(num(0, 100)), g: COUNT, a: COUNT })), 20), loan: obj({ owner: must(id), borrower: id, wageShare: num(0, 100) }), sellOn: obj({ origin: id, percent: num(0, 100) }), paid: obj({ a: N, at: ROUND }),
  clauseLevel: word, freeSigned: N, freeSince: N, noResaleUntil: N, protectedUntil: N, releasedBy: id, releasedUntil: N, renewSeason: N, renewTries: N, seasonGrowth: N, seasonStats: N,
  academy: bool, youth: bool, unhappy: bool, historical: bool, tries: map(N, /^[\w-]{1,64}$/)
}));
const TACTICS = obj({ line: oneOf(O.line), tempo: oneOf(O.tempo), width: oneOf(O.width), pass: oneOf(O.pass), trap: bool, cornerCB: bool, setp: map(id, /^[a-z]{1,12}$/i) });
const PLAN_B = obj({ enabled: bool, minute: num(0, 130), when: oneOf(O.when), set: obj({ m: oneOf(O.mentality), i: oneOf(O.intensity), line: oneOf(O.line), tempo: oneOf(O.tempo), width: oneOf(O.width), pass: oneOf(O.pass) }) });
const INSTRUCTIONS = map(must(obj({ adx: N, ady: N, px: N, py: N, run: N, shoot: N, mark: bool, stay: bool, role: word })));
const CLUB = must(obj({
  id: must(id), name: must(str(60)), baseName: str(60), nat: word, div: must(int(1, 4)), budget: must(N), morale: num(0, 100), formation: must(FORMATION), mentality: oneOf(O.mentality), intensity: oneOf(O.intensity),
  players: must(list(PLAYER, 60)), youth: list(PLAYER, 40), lineup: must(list(must(id), 11)), captainId: id, viceId: id, academy: int(0, 3), debtRounds: COUNT, administrations: COUNT, trainingAt: N, lastCrowd: N, youthHumanSeason: N,
  ledger: list(must(obj({ a: must(N), j: N, l: str(200), s: N })), 500), staff: map(int(0, 5), new RegExp(`^(${Object.keys(core.STAFF_ROLES).join('|')})$`)),
  stadium: obj({ level: must(int(1, 5)), price: oneOf(['Barato', 'Normal', 'Caro']), build: obj({ to: must(int(1, 5)), ready: must(N) }) }), scoutUsed: obj({ n: N, round: N }),
  sponsor: obj({ kind: word, name: str(80), text: str(300), season: N, perRound: N, bonus: N, auto: bool, goal: obj({ key: word, label: str(120) }) }),
  tactics: TACTICS, instructions: INSTRUCTIONS, planB: PLAN_B, activeSlot: int(0, 2), tacticSlots: list(obj({ name: str(60), formation: FORMATION, mentality: oneOf(O.mentality), intensity: oneOf(O.intensity), tactics: TACTICS, instructions: INSTRUCTIONS, planB: PLAN_B }), 3)
}));
const PENS = obj({ home: must(COUNT), away: must(COUNT) });
const GAME = must(obj({ home: must(id), away: must(id), hg: COUNT, ag: COUNT, pens: PENS, winner: id, cup: word, scorersH: list(str(300), 50), scorersA: list(str(300), 50) }));
const CUP = must(obj({ key: word, name: must(str(60)), season: must(YEAR), champion: id, runnerUp: id, remaining: must(list(must(id), 64)), weeks: must(list(must(COUNT), 20)), draw: obj({ stage: must(str(60)), size: COUNT, pairs: must(list(GAME, 32)) }), rounds: list(must(obj({ stage: str(60), games: must(list(GAME, 32)) })), 20) }));
const MEMBER = must(obj({
  userId: must(id), owner: id, localName: str(60), clubId: id, ready: bool, offer: obj({ clubId: must(id), expires: N }), lastOffer: N, firedSeason: N, rep: num(0, 100), played: COUNT, wins: COUNT, draws: COUNT, losses: COUNT, dismissals: COUNT, streak: N, unbeaten: N,
  trophies: list(must(str(120)), 500), career: list(must(obj({ season: N, round: N, text: str(300) })), 200), ach: map(must(obj({ at: N, round: N, season: N })), /^[\w-]{1,60}$/)
}));
const SHAPE = must(obj({
  id: must(id), name: must(str(60)), country: must(oneOf(Object.keys(core.seed.RETRO_DB))), startingDivision: must(oneOf(['4', 'all'])), mode: oneOf(['career', 'free']), hostId: must(id), season: must(YEAR), round: must(int(0, 23)), roundsPlayed: must(COUNT), revision: COUNT,
  createdAt: N, youthSeason: N, readyTimeoutMinutes: N, quick: bool, patchName: str(200), highlightsLabel: str(120), options: obj({ speed: word, speedX: num(0.5, 6), windows: bool }),
  clubs: must(list(CLUB, 32)), members: must(list(MEMBER, 8)), freeAgents: list(PLAYER, 500),
  fixtures: must(list(must(list(must(list(must(obj({ home: must(id), away: must(id) })), 8)), 24)), 4)),
  standings: must(map(must(obj({ played: must(COUNT), won: must(COUNT), drawn: must(COUNT), lost: must(COUNT), gf: must(COUNT), ga: must(COUNT), pts: must(int(-200, 200)), form: str(40) })))),
  lastResults: must(list(GAME, 32)), lastCupResults: obj({ name: str(60), stage: str(60), games: must(list(GAME, 32)) }),
  offers: must(list(must(obj({ id: must(id), playerId: must(id), playerName: str(60), buyerId: must(id), sellerId: must(id), kind: word, status: word, turn: word, amount: N, ask: N, maxPay: N, option: N, installments: N, sellOn: N, wageShare: N, duration: N, rounds: N, expires: N, createdRound: N, ai: bool, note: str(300) })), 300)),
  loans: must(list(must(obj({ id: must(id), playerId: must(id), borrowerId: must(id), ownerId: must(id), dueAt: N, option: N })), 500)),
  auctions: list(must(obj({ id: must(id), playerId: must(id), playerName: str(60), sellerId: must(id), bidderId: id, pos: POS, status: word, age: N, skill: N, bid: N, start: N, reserve: N, aiLimit: N, endsAt: N, createdAt: N, bids: list(must(obj({ clubId: id, amount: N, at: N, ai: bool })), 200) })), 300),
  transferNews: list(() => {}, 500), history: must(list(must(obj({ at: N, season: must(YEAR), round: must(N), text: must(str(600)) })), 300)), cupQueue: list(must(oneOf(Object.keys(features.CUPS))), 10),
  cups: obj({ season: must(YEAR), list: must(map(CUP, new RegExp(`^(${Object.keys(features.CUPS).join('|')})$`))) }), cupHistory: list(must(obj({ season: N, name: str(60), champion: id, runnerUp: id })), 200),
  scout: map(must(map(num(0, 9)))), scorers: map(must(map(must(obj({ name: str(60), clubId: id, goals: COUNT, cup: COUNT })))), /^\d{4}$/),
  h2h: map(must(obj({ games: COUNT, draws: COUNT, wins: map(COUNT), goals: map(COUNT) })), /^[A-Za-z]?[0-9a-f]{6,64}\|[A-Za-z]?[0-9a-f]{6,64}$/),
  honours: list(must(obj({ season: must(YEAR), champions: map(id, /^[1-4]$/), topScorer: obj({ name: str(60), clubId: id, goals: COUNT }), coachOfYear: obj({}) })), 500)
}));

/** Rules between fields: who is who, and nothing pointing outside the career. */
function related(w) {
  const clubs = new Set(w.clubs.map(c => c.id)), say = m => { throw bad('broken', m); };
  if (w.clubs.length !== 32 || clubs.size !== 32) say('clubes');
  for (const d of [1, 2, 3, 4]) if (w.clubs.filter(c => c.div === d).length !== 8) say('divisões');
  const seen = new Set();
  for (const p of [...w.clubs.flatMap(c => [...c.players, ...(c.youth || [])]), ...(w.freeAgents || [])]) { if (seen.has(p.id)) say('jogador repetido'); seen.add(p.id); }
  for (const c of w.clubs) { if (c.players.length < 1) say('plantel vazio'); if (!w.standings[c.id]) say('classificação'); }
  if (w.fixtures.length !== 4 || w.fixtures.some(d => d.length !== 24 || d.some(r => r.some(g => !clubs.has(g.home) || !clubs.has(g.away) || g.home === g.away)))) say('calendário');
  for (const c of Object.values(w.cups?.list || {})) if (c.remaining.some(x => !clubs.has(x)) || c.draw?.pairs.some(g => !clubs.has(g.home) || !clubs.has(g.away))) say('taça');
  const users = new Set(w.members.map(m => m.userId)), taken = w.members.map(m => m.clubId).filter(Boolean);
  if (users.size !== w.members.length || !users.has(w.hostId)) say('treinadores');
  if (new Set(taken).size !== taken.length || taken.some(x => !clubs.has(x))) say('clube do treinador');
}
/** The last test, on a throwaway copy: the career opens for every coach, enters the list and the ranking, and kicks off. */
function rehearse(w) {
  try {
    const c = JSON.parse(JSON.stringify(w)); round.ensureAll(c);
    for (const m of c.members) JSON.stringify(round.stateForWorld(c, { id: m.userId }, () => null));
    round.honours.ranking({ accounts: [{ id: c.hostId, name: '' }], worlds: [c] });
    if (c.members.every(m => m.clubId)) live.openRound(c);
  } catch (e) { throw bad('broken', 'ensaio: ' + e.message); }
}

// ---------------------------------------------------------------- write and read
/** The JSON text of a copy of this career. It is read back before it is handed over: a copy that would not load is no copy. */
function write(w, { game = '', now = Date.now() } = {}) {
  if (w.type !== 'local') throw bad('online');
  if (w.stage === 'live' || w.live) throw bad('live');
  const { chat, code, ...rest } = w;   // the chat and the invitation code belong to online worlds
  const world = plain(JSON.parse(JSON.stringify(rest)), swapper(w.hostId, HOST));
  const text = JSON.stringify({ format: FORMAT, v: VERSION, game: String(game), savedAt: now, world });
  try { read(text, { id: w.hostId }); } catch (e) { throw Object.assign(new Error('Não foi possível fazer a cópia desta carreira.'), { code: 409, kind: 'unsafe', why: e.why || e.message }); }
  return text;
}
/** Text of a copy → { world, savedAt }, with the career belonging to `account`. Throws with a message for the player. */
function read(text, account) {
  if (typeof text !== 'string' || text.length > MAX_TEXT) throw bad('big');
  let v; try { v = JSON.parse(text); } catch { throw bad('broken', 'JSON'); }
  if (!isObj(v) || v.format !== FORMAT) throw bad('foreign');
  if (!Number.isInteger(v.v) || v.v < 1) throw bad('broken', 'versão');
  if (v.v > VERSION) throw bad('newer');
  if (!isObj(v.world)) throw bad('broken', 'sem carreira');
  if (v.world.type !== 'local') throw bad('online');
  if ((v.world.stage || 'prepare') !== 'prepare' || v.world.live) throw bad('broken', 'jornada a meio');
  const w = plain(v.world, swapper(HOST, account.id));
  if (w.hostId !== account.id) throw bad('broken', 'anfitrião');
  delete w.chat;
  Object.assign(w, { type: 'local', code: null, stage: 'prepare', live: null, deadline: null });
  if (Array.isArray(w.members)) for (const m of w.members) if (isObj(m)) { m.ready = false; if (m.userId === w.hostId) delete m.owner; else m.owner = account.id; }
  SHAPE(w, 'carreira'); related(w); rehearse(w);
  const at = Number(v.savedAt);
  return { world: w, savedAt: Number.isFinite(at) && at > 0 && at < 8.64e15 ? at : null };
}
/** What the player sees before saying yes. Taken from the career itself, not from what the file says about it. */
function summary(w, account = null) {
  const host = w.members.find(m => m.userId === w.hostId), club = w.clubs.find(c => c.id === host?.clubId);
  return { career: w.name, coach: host?.localName || (account && !account.local ? account.name : '') || 'Treinador', others: w.members.filter(m => m !== host).map(m => m.localName || 'Treinador'), club: club?.name || null, div: club?.div || null, season: w.season, round: w.round, mode: w.mode || null };
}
/** A free name for the second copy of a career: "Jogo 2026 (cópia)", "Jogo 2026 (cópia 2)"... */
function copyName(name, taken) {
  const base = name.replace(/ \(cópia(?: \d+)?\)$/, '');
  for (let k = 1; ; k++) { const end = k === 1 ? ' (cópia)' : ` (cópia ${k})`, n = base.slice(0, 55 - end.length).trimEnd() + end; if (!taken.has(n)) return n; }
}
module.exports = { FORMAT, VERSION, MAX_TEXT, HOST, MSG, write, read, summary, copyName };

},
"server/club.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// RetroFoot '98 V13.2 · Finanças com consequências: estádio, bilhetes, patrocínios por objetivos, contratos e falência.
const core = require('./core');
const clamp = core.clamp;
const CAPACITY = [0, 6000, 12000, 22000, 35000, 52000];
const BUILD_COST = [0, 0, 16000, 36000, 72000, 135000];
const POP = { 1: 27000, 2: 13000, 3: 6000, 4: 2800 };
const PRICE = { Barato: { k: 0.75, demand: 1.3, morale: 1 }, Normal: { k: 1, demand: 1, morale: 0 }, Caro: { k: 1.4, demand: 0.72, morale: -1 } };
const SPONSOR_BASE = { 1: 900, 2: 450, 3: 230, 4: 130 };
const DEBT_LIMIT = { 1: -20000, 2: -10000, 3: -5000, 4: -2500 };
const isHuman = (w, id) => w.members.some(m => m.clubId === id);

function ensureClub(w, t) {
  if (!t.stadium) t.stadium = { level: { 1: 4, 2: 3, 3: 2, 4: 1 }[t.div] || 1, build: null, price: 'Normal' };
  for (const p of t.players) if (p.contract === undefined) p.contract = 1 + Math.floor(Math.random() * 4);
  t.debtRounds ??= 0;
}
function ensureWorld(w) { for (const t of w.clubs) ensureClub(w, t); }

// ---------------------------------------------------------------- stadium & tickets
const capacity = t => Math.round(CAPACITY[t.stadium.level] * (t.stadium.build ? 0.8 : 1));
function attendance(w, home, away, derby) {
  const st = w.standings[home.id] || {};
  const table = w.clubs.filter(c => c.div === home.div).sort((a, b) => (w.standings[b.id]?.pts || 0) - (w.standings[a.id]?.pts || 0));
  const pos = table.findIndex(c => c.id === home.id);
  const form = 0.85 + (1 - pos / Math.max(1, table.length - 1)) * 0.3;
  const demand = POP[home.div] * (0.55 + (home.morale || 68) / 160) * form * PRICE[home.stadium.price || 'Normal'].demand * (derby ? 1.5 : 1) * (away.div < home.div ? 1.3 : 1) * (st.played ? 1 : 1.1);
  return Math.round(Math.min(capacity(home), demand * (0.9 + Math.random() * 0.2)));
}
function matchday(w, home, away, derby) {
  const fans = attendance(w, home, away, derby);
  const price = { 1: 0.14, 2: 0.13, 3: 0.12, 4: 0.11 }[home.div] * PRICE[home.stadium.price || 'Normal'].k;
  const revenue = Math.round(fans * price);
  home.budget += revenue; core.ledger(w, home, revenue, `Bilheteira vs ${away.name} (${fans.toLocaleString('pt-PT')} espetadores)`);
  home.morale = clamp(home.morale + PRICE[home.stadium.price || 'Normal'].morale * 0.5, 30, 100);
  home.lastCrowd = fans;
  return fans;
}
function upgradeStadium(w, t) {
  if (t.stadium.build) throw Error('Já há uma obra em curso.');
  if (t.stadium.level >= 5) throw Error('O estádio já está no tamanho máximo.');
  const cost = BUILD_COST[t.stadium.level + 1];
  if (t.budget < cost + 600) throw Error(`Precisas de ${cost.toLocaleString('pt-PT')} contos (mais a reserva mínima).`);
  t.budget -= cost; core.ledger(w, t, -cost, `Obras: ampliação do estádio para ${CAPACITY[t.stadium.level + 1].toLocaleString('pt-PT')} lugares`);
  t.stadium.build = { to: t.stadium.level + 1, ready: w.roundsPlayed + 4 };
  core.log(w, `🏗 ${t.name} começou a ampliar o estádio (pronto em 4 jornadas).`);
}
function setPrice(t, price) { if (!core.own(PRICE, price)) throw Error('Preço inválido.'); t.stadium.price = price; }

// ---------------------------------------------------------------- sponsors
function sponsorOffers(w, t) {
  const b = SPONSOR_BASE[t.div];
  const goal = t.div > 1 ? { key: 'promote', label: 'Subir de divisão' } : { key: 'top3', label: 'Acabar no top 3' };
  return [
    { kind: 'fixo', name: 'Seguros Atlântico', perRound: b, bonus: 0, text: 'Pagamento fixo por jornada, sem objetivos.' },
    { kind: 'objetivo', name: 'Banco Lusitano', perRound: Math.round(b * 0.55), bonus: Math.round(b * 22), goal, text: `Menos dinheiro por jornada; prémio grande no fim da época se cumprires: ${goal.label}.` },
    { kind: 'taca', name: 'Cervejas Estrela', perRound: Math.round(b * 0.75), bonus: Math.round(b * 11), goal: { key: 'cupqf', label: 'Chegar aos quartos da Taça Nacional' }, text: 'Prémio se chegares aos quartos de final da Taça Nacional.' }
  ];
}
function chooseSponsor(w, t, kind) {
  if (t.sponsor?.season === w.season && !t.sponsor.auto) throw Error('Já tens patrocinador nesta época.');
  if (w.round >= 3) throw Error('As propostas de patrocínio só se aceitam até à jornada 3. Na próxima época há novas propostas.');
  const o = sponsorOffers(w, t).find(x => x.kind === kind); if (!o) throw Error('Proposta inválida.');
  t.sponsor = { ...o, season: w.season };
  core.log(w, `🤝 ${t.name} assinou com o patrocinador ${o.name}.`);
}

// ---------------------------------------------------------------- contracts
function wageDemand(p, years) {
  const base = Math.max(p.wage, p.skill * p.skill * 0.04 * (p.age < 30 ? 1.1 : 0.9) * (1.15 - (p.morale ?? 70) / 400));
  return Math.round(base * (1 + 0.06 * (years - 1)));
}
function renew(w, t, playerId, wage, years) {
  const p = t.players.find(x => x.id === playerId); if (!p) throw Error('Jogador inválido.');
  years = clamp(Number(years) | 0, 1, 4); wage = Math.round(Number(wage));
  if (p.loan) throw Error('Jogador emprestado: o contrato é com o clube dele.');   // V21
  if (p.contract >= 3) throw Error('O contrato ainda é longo; renova mais perto do fim.');
  p.renewTries = p.renewSeason === w.season ? (p.renewTries || 0) : 0; p.renewSeason = w.season;
  if (p.renewTries >= 3) throw Error(`${p.name} já não quer negociar esta época.`);
  const ask = wageDemand(p, years);
  if (!Number.isFinite(wage) || !(wage > 0)) throw Error('Indica um salário.');
  if (wage > Math.max(ask * 3, ask + 50)) throw Error(`Isso é muito mais do que ${p.name} pede (${ask} por jornada).`);
  p.renewTries++;
  if (wage < ask * (0.9 + Math.random() * 0.08)) { p.morale = clamp((p.morale ?? 70) - 3, 20, 100); return { ok: false, ask }; }
  p.wage = wage; p.baseWage = wage; p.contract = years; p.morale = clamp((p.morale ?? 70) + 4, 20, 100);
  core.log(w, `✍ ${p.name} renovou com o ${t.name} por ${years} época(s).`);
  return { ok: true, ask };
}

// ---------------------------------------------------------------- per-round hook
function afterLeagueRound(w, results, pre, derbyOf) {
  for (const t of w.clubs) ensureClub(w, t);
  for (const r of results) {
    const h = core.club(w, r.home), a = core.club(w, r.away);
    if (h && a) matchday(w, h, a, derbyOf?.(h, a));
  }
  for (const t of w.clubs) {
    // the old flat gate was paid by core.finance; with stadiums the club only earns at home
    const flat = { 1: 2500, 2: 1100, 3: 490, 4: 260 }[pre.div[t.id] || t.div];
    t.budget -= flat;
    // V21: the statement shows only the real gate: the flat line written by core.finance is taken out again
    // (it used to stay, followed by a correction line, on every round of the coach's statement)
    const k = (t.ledger || []).findIndex(l => l.l === 'Bilheteira e patrocínios');
    if (k >= 0 && k < 12 && t.ledger[k].a === flat) t.ledger.splice(k, 1); else core.ledger(w, t, -flat, '(acerto: receita fixa substituída pela bilheteira real)');
    // sponsor
    // V21: the last round of a season is still paid by that season's sponsor (a coach used to lose that payment,
    // because the season number has already changed when this runs)
    if (pre.season !== undefined && pre.season !== w.season && t.sponsor?.season === pre.season) { t.budget += t.sponsor.perRound; core.ledger(w, t, t.sponsor.perRound, `Patrocínio: ${t.sponsor.name || 'patrocinador'}`); }
    if (!t.sponsor || t.sponsor.season !== w.season) { if (w.round >= 3 || !isHuman(w, t.id)) t.sponsor = { ...sponsorOffers(w, t)[0], season: w.season, auto: true }; }
    if (t.sponsor?.season === w.season) { t.budget += t.sponsor.perRound; core.ledger(w, t, t.sponsor.perRound, `Patrocínio: ${t.sponsor.name || 'patrocinador'}`); }
    // stadium upkeep and construction
    const upkeep = t.stadium.level * 55; t.budget -= upkeep; core.ledger(w, t, -upkeep, 'Manutenção do estádio');
    if (t.stadium.build && t.stadium.build.ready <= w.roundsPlayed) { t.stadium.level = t.stadium.build.to; t.stadium.build = null; core.log(w, `🏟 O novo estádio do ${t.name} está pronto: ${CAPACITY[t.stadium.level].toLocaleString('pt-PT')} lugares.`); w._events?.push({ type: 'stadium', clubId: t.id, level: t.stadium.level }); }
    // debt: interest and administration
    if (t.budget < 0) { const interest = Math.round(-t.budget * 0.03) + 40; t.budget -= interest; core.ledger(w, t, -interest, 'Juros da dívida'); }
    if (t.budget < DEBT_LIMIT[t.div]) t.debtRounds++; else t.debtRounds = 0;
    if (t.debtRounds === 2 && isHuman(w, t.id)) core.log(w, `⚠ O ${t.name} está em risco de falência: a direção exige que equilibres as contas já.`);
    if (t.debtRounds >= 3) administration(w, t);
  }
}
function administration(w, t) {
  t.debtRounds = 0;
  const best = [...t.players].filter(p => !p.loan).sort((a, b) => core.valuation(b) - core.valuation(a))[0];
  const buyers = w.clubs.filter(c => c.id !== t.id && !isHuman(w, c.id) && c.players.length < 25 && best && best.skill <= ({ 1: 50, 2: 43, 3: 35, 4: 27 }[c.div]) && c.budget > core.valuation(best) * 0.6 + 1000);
  if (best && buyers.length) { const b = buyers[Math.floor(Math.random() * buyers.length)]; try { core.transfer(w, t, b, best, Math.round(core.valuation(best) * 0.6)); } catch { /* ignore */ } }
  if (w.standings[t.id]) w.standings[t.id].pts -= 6;
  t.morale = clamp(t.morale - 10, 30, 100);
  t.administrations = (t.administrations || 0) + 1;
  core.log(w, `🚨 ${t.name} entrou em insolvência: venda forçada de ${best?.name || 'jogadores'} e 6 pontos de penalização.`);
  w._events?.push({ type: 'administration', clubId: t.id });
}
/** Season change: contracts run down; human clubs lose players they did not renew. */
function newSeason(w) {
  if (w.clubSeason === w.season) return;
  w.clubSeason = w.season;
  require('./transfers').aiSeasonClearOut(w);
  for (const t of w.clubs) {
    ensureClub(w, t);
    for (const p of [...t.players]) {
      if (p.loan) continue; // loaned players belong to another club
      p.contract = (p.contract ?? 2) - 1;
      if (p.contract > 0) continue;
      if (!isHuman(w, t.id) || t.players.length <= 16) { p.contract = 1 + Math.floor(Math.random() * 3); continue; }
      t.players = t.players.filter(x => x !== p);
      t.lineup = t.lineup.filter(id => id !== p.id);
      require('./transfers').seasonRelease(w, t, p);
      core.log(w, `👋 ${p.name} terminou contrato e saiu do ${t.name} a custo zero (agora é agente livre).`);
    }
    if (t.lineup.length !== 11) core.autoLineup(t);
    // sponsor objectives of the season that just ended
    const s = t.sponsor;
    if (s && s.season === w.season - 1 && s.bonus && s.met) { t.budget += s.bonus; core.ledger(w, t, s.bonus, `Prémio do patrocinador (${s.goal.label})`); core.log(w, `🤝 ${t.name} cumpriu o objetivo do patrocinador e recebeu ${s.bonus.toLocaleString('pt-PT')} contos.`); }
  }
}
/** Called before the season rolls over: evaluates sponsor objectives with the final table. */
function evaluateSponsors(w, finalDiv, cups) {
  for (const t of w.clubs) {
    const s = t.sponsor; if (!s?.goal || s.season !== w.season) continue;
    const table = w.clubs.filter(c => c.div === t.div).sort(core.tableCmp(w));
    const pos = table.findIndex(c => c.id === t.id);
    if (s.goal.key === 'promote') s.met = pos === 0;
    if (s.goal.key === 'top3') s.met = pos <= 2;
    if (s.goal.key === 'cupqf') s.met = !!cups?.nacional?.rounds?.some(r => r.games.length <= 4 && r.games.some(g => g.home === t.id || g.away === t.id));
  }
}
function view(w, t) {
  if (!t) return null; ensureClub(w, t);
  return {
    stadium: { ...t.stadium, capacity: capacity(t), next: t.stadium.level < 5 ? { capacity: CAPACITY[t.stadium.level + 1], cost: BUILD_COST[t.stadium.level + 1] } : null, lastCrowd: t.lastCrowd || 0, upkeep: t.stadium.level * 55 },
    sponsor: t.sponsor?.season === w.season ? t.sponsor : null, sponsorOffers: t.sponsor?.season === w.season && !(t.sponsor.auto && w.round < 3) ? [] : sponsorOffers(w, t),
    debt: { rounds: t.debtRounds, limit: DEBT_LIMIT[t.div], administrations: t.administrations || 0 },
    contracts: t.players.map(p => ({ id: p.id, contract: p.contract, wage: p.wage, ask: wageDemand(p, 2), tries: p.renewSeason === w.season ? p.renewTries || 0 : 0 }))
  };
}

module.exports = { ensureWorld, ensureClub, afterLeagueRound, newSeason, evaluateSponsors, upgradeStadium, setPrice, chooseSponsor, renew, view, matchday, wageDemand, CAPACITY };

},
"server/core.js": function (module, exports, require, __dirname, __filename) {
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

},
"server/engine.js": function (module, exports, require, __dirname, __filename) {
'use strict';
/*
 * RetroFoot '98 · Motor de jogo 2D (V13)
 * ---------------------------------------------------------------
 * 22 jogadores e a bola existem num campo de 105 x 68 metros.
 * Cada jogador decide (passar, conduzir, rematar, cruzar, desarmar,
 * marcar, desmarcar-se) com base nos atributos, na posição e nas
 * instruções da equipa. Os golos nascem do que acontece no campo.
 *
 * Tempo: 1 tick = 0,1 s de jogo simulado. O relógio do jogo corre
 * CLOCK vezes mais depressa do que a simulação (um jogo de
 * 90 minutos vê-se em poucos minutos).
 *
 * O estado é 100% serializável (JSON) e usa um gerador aleatório
 * com semente, para que uma partida possa ser retomada após reiniciar
 * o servidor e para que os testes sejam reprodutíveis.
 */

const W = 105, H = 68, CY = H / 2;
const GOAL_HALF = 3.66, GOAL_H = 2.44;
const NET_D = 2.0;    // depth of the net behind the goal line (the 2D and 3D goals are 2 m deep at the ground)
const DT = 0.1;                 // seconds of simulated play per tick
const CLOCK = 10;               // game seconds per simulated second
const TICKS_PER_MIN = 60 / (DT * CLOCK); // 60
const BOX_D = 16.5, BOX_HALF = 20.16;
const GRAV = 9.8;
const ROLL = 1.7; // rolling deceleration m/s²

// ---------------------------------------------------------------- formations
// [x, y] in the team's own frame: x 0 = own goal line, 1 = opponent goal line; y 0..1 across.
// Order inside each line matters only for shirt numbers.
const F = {
  '4-4-2': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.45, .13, 'WM'], [.41, .38, 'CM'], [.41, .62, 'CM'], [.45, .87, 'WM']], A: [[.64, .40, 'ST'], [.64, .60, 'ST']] },
  '4-3-3': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.42, .30, 'CM'], [.36, .50, 'DM'], [.42, .70, 'CM']], A: [[.56, .2, 'W'], [.66, .50, 'ST'], [.56, .8, 'W']] },
  '4-5-1': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.45, .11, 'WM'], [.42, .33, 'CM'], [.36, .50, 'DM'], [.42, .67, 'CM'], [.45, .89, 'WM']], A: [[.66, .50, 'ST']] },
  '3-5-2': { D: [[.20, .27, 'CB'], [.17, .50, 'CB'], [.20, .73, 'CB']], M: [[.44, .08, 'WB'], [.42, .35, 'CM'], [.36, .50, 'DM'], [.42, .65, 'CM'], [.44, .92, 'WB']], A: [[.64, .40, 'ST'], [.64, .60, 'ST']] },
  '5-3-2': { D: [[.27, .08, 'WB'], [.19, .30, 'CB'], [.16, .50, 'CB'], [.19, .70, 'CB'], [.27, .92, 'WB']], M: [[.42, .30, 'CM'], [.39, .50, 'CM'], [.42, .70, 'CM']], A: [[.64, .40, 'ST'], [.64, .60, 'ST']] },
  '4-2-3-1': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.36, .38, 'DM'], [.36, .62, 'DM'], [.53, .14, 'W'], [.54, .50, 'AM'], [.53, .86, 'W']], A: [[.68, .50, 'ST']] },
  '3-4-3': { D: [[.20, .27, 'CB'], [.17, .50, 'CB'], [.20, .73, 'CB']], M: [[.44, .10, 'WM'], [.41, .38, 'CM'], [.41, .62, 'CM'], [.44, .90, 'WM']], A: [[.56, .22, 'W'], [.66, .50, 'ST'], [.56, .78, 'W']] },
  '5-4-1': { D: [[.27, .08, 'WB'], [.19, .30, 'CB'], [.16, .50, 'CB'], [.19, .70, 'CB'], [.27, .92, 'WB']], M: [[.44, .12, 'WM'], [.40, .38, 'CM'], [.40, .62, 'CM'], [.44, .88, 'WM']], A: [[.64, .50, 'ST']] },
  '4-2-4': { D: [[.22, .12, 'FB'], [.19, .37, 'CB'], [.19, .63, 'CB'], [.22, .88, 'FB']], M: [[.40, .38, 'CM'], [.40, .62, 'CM']], A: [[.60, .12, 'W'], [.65, .38, 'ST'], [.65, .62, 'ST'], [.60, .88, 'W']] }
};

// ---------------------------------------------------------------- helpers
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const hyp = (x, y) => Math.sqrt(x * x + y * y);
const r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100;

function rnd(e) { // mulberry32, state kept in e.rng
  let a = (e.rng = (e.rng + 0x6D2B79F5) | 0);
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function gauss(e) { return (rnd(e) + rnd(e) + rnd(e) - 1.5) * 1.15; }
const dirOf = (e, s) => (e.half === 1 ? 1 : -1) * (s === 0 ? 1 : -1);
const fx = (e, s, x) => dirOf(e, s) > 0 ? x / W : 1 - x / W;
const fy = (e, s, y) => dirOf(e, s) > 0 ? y / H : 1 - y / H;
const wx = (e, s, f) => dirOf(e, s) > 0 ? f * W : W - f * W;
const wy = (e, s, f) => dirOf(e, s) > 0 ? f * H : H - f * H;
const goalX = (e, s) => dirOf(e, s) > 0 ? W : 0;   // goal that side s attacks
const ownGoalX = (e, s) => dirOf(e, s) > 0 ? 0 : W;
const other = s => 1 - s;
const live = p => p && !p.off;

function shortName(name) { const parts = String(name || '').split(' '); return parts.length > 1 ? parts.slice(-1)[0] : parts[0]; }

function attrsOf(pl) {
  const st = pl.stats || {}, sk = pl.skill || 25;
  const n = v => clamp((v ?? sk) / 50, 0.05, 1);
  return { spd: n(st.speed), pas: n(st.pass), sho: n(st.shot), def: n(st.defense), kee: n(st.keeping), sk: n(sk) };
}

const dbg = (e, k, n = 1) => { if (e.dbg) e.dbg[k] = (e.dbg[k] || 0) + n; };

// ---------------------------------------------------------------- setup
const TAC_DEFAULT = { m: 'Normal', i: 'Normal', line: 'Normal', trap: false, tempo: 'Normal', width: 'Normal', pass: 'Misto', cornerCB: false, setp: {} };
function makeTac(t) {
  const x = t.tactics || {};
  return { ...TAC_DEFAULT, m: t.mentality || 'Normal', i: t.intensity || 'Normal', line: x.line || 'Normal', trap: !!x.trap, tempo: x.tempo || 'Normal', width: x.width || 'Normal', pass: x.pass || 'Misto', cornerCB: !!x.cornerCB, setp: { ...(x.setp || {}) } };
}
// tactic-board position (board %) → engine shape fractions: the board's defence row (72%) is 0.2, attack row (20%) is 0.65
function boardToShape(px, py) { return { x: clamp(0.2 + (72 - py) * 0.00865, 0.08, 0.8), y: clamp((px - 4) / 92, 0.05, 0.95) }; }
// tactic-board arrow (board %) → shape shift when the team has the ball (older saves: steps mx/my)
function arrowShape(ins) {
  let adx = Number(ins?.adx) || 0, ady = Number(ins?.ady) || 0;
  if (!adx && !ady && (ins?.mx || ins?.my)) { adx = clamp(ins.my | 0, -2, 2) * 12; ady = -clamp(ins.mx | 0, -2, 2) * 8; }
  return { ax: clamp(-ady * 0.00865, -0.4, 0.4), ay: clamp(adx / 92, -0.5, 0.5) };
}
function makePlayer(e, side, slot, pl, num, ins) {
  if (slot.pos !== 'G' && Number.isFinite(ins?.px) && Number.isFinite(ins?.py)) { const b = boardToShape(ins.px, ins.py); slot = { ...slot, x: b.x, y: b.y }; }
  return {
    ins: { run: ins?.run | 0, mark: !!ins?.mark, shoot: ins?.shoot | 0, stay: !!ins?.stay, ...arrowShape(ins) },
    id: pl.id, nm: shortName(pl.name), s: side, k: slot.k, pos: slot.pos, role: slot.role, sx: slot.x, sy: slot.y,
    x: 0, y: 0, vx: 0, vy: 0, en: clamp((pl.fitness ?? 100) / 100, 0.5, 1), yc: 0, off: false, inj: false,
    cd: 0, tk: 0, run: 0, rx: 0, ry: 0, num, a: attrsOf(pl),
    // V17 off-ball state: smoothed target (gx, gy) and the tick it was last used (gt), zonal mark id (mk),
    // side a team-mate slid to open a passing lane (ls). Declared here so every player has the same shape.
    gx: 0, gy: 0, gt: -9, mk: null, ls: 0,
    // V25: on the ground after a parry until this tick; a second ball won in front of goal is hit at once until this one
    down: 0, snap: 0
  };
}

/** Build slot list for a team from formation + lineup (players array resolved). */
function slotsFor(formation, lineupPlayers) {
  const layout = F[formation] || F['4-4-2'];
  const slots = []; let k = 0;
  const gk = lineupPlayers.filter(p => p.pos === 'G');
  for (const p of gk.slice(0, 1)) slots.push({ p, k: k++, pos: 'G', role: 'GK', x: .02, y: .5 });
  for (const pos of ['D', 'M', 'A']) {
    const ps = lineupPlayers.filter(p => p.pos === pos), spots = layout[pos] || [];
    ps.forEach((p, i) => {
      const sp = spots[i] || [pos === 'D' ? .2 : pos === 'M' ? .42 : .65, (i + 1) / (ps.length + 1), pos === 'D' ? 'CB' : pos === 'M' ? 'CM' : 'ST'];
      slots.push({ p, k: k++, pos, role: sp[2], x: sp[0], y: sp[1] });
    });
  }
  return slots;
}

/**
 * Create the engine state for a match.
 * teams: [{formation, mentality, intensity, players:[club player objects in lineup order]}, {...}]
 */
function create(teams, seed) {
  const e = {
    v: 13, tick: 0, clock: 0, half: 1, rng: (seed >>> 0) || 1, kickoffSide: 0,
    players: [], ball: { x: W / 2, y: CY, z: 0, vx: 0, vy: 0, vz: 0, own: -1, last: 0, lastP: -1 },
    restart: null, flight: null, shot: null, poss: 0, lastPass: null, prevPass: null,
    tac: teams.map(makeTac),
    form: teams.map(t => t.formation || '4-4-2'),
    spirit: teams.map(t => clamp(t.spirit || 1, 0.85, 1.15)), derby: !!teams[0]?.derby,
    ticksPoss: [0, 0], pressPrev: [[], []], acc: 0, celebrate: 0, nextNum: [12, 12],
    // V15: average strength of each eleven (the better side creates and finishes better) and home ground
    str: teams.map(t => { const ps = (t.players || []).filter(Boolean); return ps.length ? ps.reduce((a, p) => a + (p.skill || 20), 0) / ps.length : 20; }),
    neutral: !!teams[0]?.neutral
  };
  teams.forEach((t, s) => {
    for (const slot of slotsFor(t.formation, t.players)) e.players.push(makePlayer(e, s, slot, slot.p, slot.k + 1, t.instructions?.[slot.p.id]));
  });
  // V22: the referee of the match: how readily he blows for a foul (strict) and reaches for a card (cards), the same
  // man for the whole match; the live layer may appoint one (teams[0].referee). Stoppages (game seconds, per half)
  // feed the added time he gives at the end of each half (addT, whole minutes, set when the 45/90 is reached).
  const rf = teams[0]?.referee;
  e.ref = { strict: r2(clamp(Number(rf?.strict) || 1 + gauss(e) * 0.3, 0.65, 1.4)), cards: r2(clamp(Number(rf?.cards) || 1 + gauss(e) * 0.3, 0.65, 1.4)) };
  e.stop = [0, 0]; e.addT = [null, null]; e.gs = [0, 0]; e.fat = [1, 1];
  pickMarkTargets(e);
  setupKickoff(e, 0);
  return e;
}

/** Man-marking: each side's markers follow the opponent's most dangerous outfield player. */
function pickMarkTargets(e) {
  for (const s of [0, 1]) {
    const opp = e.players.filter(p => p.s !== s && !p.off && p.pos !== 'G').sort((a, b) => (b.pos === 'A') - (a.pos === 'A') || (b.a.sho + b.a.sk) - (a.a.sho + a.a.sk));
    e.players.filter(p => p.s === s && p.ins?.mark).forEach((p, i) => { p.markId = opp[i]?.id || null; });
  }
}
const TEMPO = { Lento: 1.45, Normal: 1, 'Rápido': 0.62 };

// ---------------------------------------------------------------- shape & targets
function teamPlayers(e, s) { return e.players.filter(p => p.s === s && !p.off); }

function offsideLine(e, s) { // frame x of the second-last defender of the opponent (in s's frame)
  const xs = e.players.filter(p => p.s !== s && !p.off).map(p => fx(e, s, p.x)).sort((a, b) => b - a);
  return Math.max(xs[1] ?? 0.5, 0.5);
}

function shapeTarget(e, p, ballF, ballFY, inPoss, offLine) {
  const t = e.tac[p.s];
  const ms = (t.m === 'Atacar' ? 0.09 : t.m === 'Defender' ? -0.1 : 0) + (e.gs ? e.gs[p.s] * 0.04 : 0); // V22: + game state
  const press = t.i === 'Alta' ? 0.04 : t.i === 'Baixa' ? -0.03 : 0;
  const line = (t.line === 'Subida' ? 0.075 : t.line === 'Recuada' ? -0.065 : 0) + (t.trap ? 0 : 0);
  let tx, ty;
  if (p.pos === 'G') {
    return null;
  } else if (inPoss) {
    tx = p.sx * 0.95 + 0.04 + (ballF - 0.35) * 0.55 + ms;
    if (p.pos === 'A') tx += 0.03;
    if (t.m === 'Atacar' && (p.role === 'FB' || p.role === 'WB')) tx += 0.1;
    if (t.m === 'Atacar' && (p.role === 'CM' || p.role === 'DM')) tx += 0.04;
    if (t.m === 'Defender' && p.pos === 'D') tx -= 0.05;
    if (t.m === 'Defender' && (p.role === 'DM' || p.role === 'CM')) tx -= 0.04;
    if (p.pos === 'D') tx += line * 0.6;
    if (p.ins?.stay) tx = Math.min(tx, p.sx * 0.95 + 0.04 + (ballF - 0.35) * 0.3);
    if (p.ins?.run > 0 && p.pos !== 'D') tx += 0.04;
    const spread = t.width === 'Largo' ? 1.38 : t.width === 'Estreito' ? 0.95 : 1.2;
    ty = 0.5 + (p.sy - 0.5) * spread + (ballFY - 0.5) * 0.18;
    // tactic-board arrows: forward/back and to the sides when the team has the ball
    if (p.ins?.ax) tx += p.ins.ax;
    if (p.ins?.ay) ty += p.ins.ay;
    // V17: centre-forwards stretch the play: once the ball is out of the first phase they play on the
    // shoulder of the last defender (a few metres onside) instead of dropping 10+ m short of the line.
    if (p.role === 'ST' && !p.ins?.stay && ballF > 0.3) tx = Math.max(tx, offLine - 0.03); // V22: 3 m onside (was 4)
    // V17: the ball-side full-back / wing-back supports an attack down his flank from ~15-20 m behind the
    // ball (ready to overlap) instead of staying ~30 m back.
    if ((p.role === 'FB' || p.role === 'WB') && !p.ins?.stay && t.m !== 'Defender' && ballF > 0.55 && (p.sy - 0.5) * (ballFY - 0.5) > 0 && Math.abs(ballFY - 0.5) > 0.15)
      tx = Math.max(tx, ballF - (p.role === 'WB' ? 0.14 : 0.18));
    tx = Math.min(tx, Math.max(offLine + (p.pos === 'A' ? 0.008 : -0.01), ballF - 0.02)); // V22: a forward may stray a step offside
  } else {
    const wing = p.role === 'W';            // wingers track back into midfield
    // V17: the defending block is built around ONE common back line. Every defender (full-backs and
    // wing-backs included) takes the same depth instead of his own formation depth, so the line is
    // flat and steps up / drops off together with the ball.
    const DEF_SX = 0.19;
    const lineX = Math.max(Math.min(0.1 + DEF_SX * 0.6 + (ballF - 0.5) * 0.36 + ms * 0.8 + press + line, Math.max(0.07, ballF - 0.04)), 0.095);
    const sx = p.pos === 'D' ? DEF_SX : wing ? Math.min(p.sx, 0.47) : p.sx;
    tx = 0.1 + sx * 0.6 + (ballF - 0.5) * 0.36 + ms * 0.8 + press;
    if (p.pos === 'A' && !wing) tx += t.m === 'Defender' ? 0.01 : 0.07;
    if (p.pos === 'D') tx = lineX;
    else if (p.pos === 'M') tx += line * 0.5;
    // V17: vertical compactness: midfield screens 7-14 m in front of the back line and the forwards
    // stay within ~30 m of it, so the block is ~30-35 m deep instead of ~41 m.
    if (p.pos === 'M') tx = clamp(tx, lineX + 0.065, lineX + 0.135);
    else if (p.pos === 'A') tx = Math.min(tx, lineX + (wing ? 0.2 : 0.29));
    // never collapse onto the goal line: hold the edge of the six-yard box / penalty spot area
    tx = Math.max(tx, p.pos === 'D' ? 0.095 : p.pos === 'M' ? 0.15 : 0.25);
    const width = t.m === 'Defender' ? 0.6 : t.m === 'Atacar' ? 0.8 : 0.72;
    // V17: the whole block slides towards the ball (horizontal shift) and the defender on the far
    // side tucks in to cover the centre-backs (balance) instead of marking empty space on his wing.
    const farSide = (p.sy - 0.5) * (ballFY - 0.5) < 0 && Math.abs(ballFY - 0.5) > 0.12;
    const tuck = farSide && (p.pos === 'D' || p.role === 'WM' || wing) ? 0.72 : 1;
    ty = 0.5 + (p.sy - 0.5) * (wing ? width * 0.92 : width) * tuck + (ballFY - 0.5) * (p.pos === 'A' ? 0.38 : 0.46);
  }
  return { x: wx(e, p.s, clamp(tx, 0.03, 0.96)), y: wy(e, p.s, clamp(ty, 0.04, 0.96)) };
}

function keeperTarget(e, p) {
  const gx = ownGoalX(e, p.s), b = e.ball;
  // V17: the keeper stands on the bisector of the angle between the ball and the two posts (the line
  // that halves the shooting angle), not on the line to the centre of the goal.
  const a1 = Math.atan2(CY - GOAL_HALF - b.y, gx - b.x), a2 = Math.atan2(CY + GOAL_HALF - b.y, gx - b.x);
  let am = (a1 + a2) / 2; if (Math.abs(a1 - a2) > Math.PI) am += Math.PI;
  const ux = Math.cos(am), uy = Math.sin(am);                    // from the ball towards the goal
  const dx = b.x - gx, dy = b.y - CY, d = hyp(dx, dy) || 1;
  let off = clamp(d * 0.11, 0.8, 5.5);
  // V17: sweeper-keeper: with the ball far away (> 35 m) he leaves his line to stay within ~18 m of
  // his last outfield man, up to the edge of the box, so balls played in behind a high line are his.
  if (d > 35) {
    let last = W;
    for (const q of e.players) if (q.s === p.s && !q.off && q.pos !== 'G') last = Math.min(last, Math.abs(q.x - gx));
    off = clamp(Math.max(off, last - 18), off, Math.min(BOX_D - 2, off + (d - 35) * 0.5));
  }
  // the point on the bisector 'off' metres out from the goal line (never beyond the ball)
  const x = gx + Math.sign(dx || 1) * Math.min(off, Math.abs(dx));
  let y = b.y + (x - b.x) * (Math.abs(ux) > 0.05 ? uy / ux : 0);
  y = clamp(y, CY - GOAL_HALF - 1.2, CY + GOAL_HALF + 1.2);
  return { x, y };
}

// V21: a keeper does not shuffle after every metre the ball travels. He holds his spot until his ideal position has
// drifted away by a margin that grows with the distance of the ball (a step when it is near his box, ~2 m (6.5 ft)
// when it is in the other half), then goes there — at a walk when the ball is far — and sets again.
function keeperMove(e, p, urgency) {
  const kt = keeperTarget(e, p), d = hyp(kt.x - p.x, kt.y - p.y);
  const far = hyp(e.ball.x - ownGoalX(e, p.s), e.ball.y - CY);
  const tol = clamp((far - 14) * 0.07, 0.25, 3);
  if (p.kset && d > tol) p.kset = false;
  else if (!p.kset && d < Math.max(0.2, tol * 0.3)) p.kset = true;
  if (p.kset) moveTo(e, p, p.x, p.y, urgency);
  else moveTo(e, p, kt.x, kt.y, urgency * clamp(1.5 - far / 40, 0.4, 1) * (e.poss === p.s ? 0.55 : 1));   // no hurry when his team has it
}

// V17: how open the passing lane from the carrier to (x1, y1) is: distance (m, capped at 9) from the line
// segment to the nearest opponent
function laneClear(e, c, x1, y1) {
  const lx = x1 - c.x, ly = y1 - c.y, L = lx * lx + ly * ly || 1;
  let m = 9;
  for (const o of e.players) {
    if (o.s === c.s || o.off) continue;
    const t = clamp(((o.x - c.x) * lx + (o.y - c.y) * ly) / L, 0, 1), d = hyp(o.x - c.x - t * lx, o.y - c.y - t * ly);
    if (d < m) m = d;
  }
  return m;
}
function lerpN(a, b, t) { return a + (b - a) * t; }
function maxSpeed(p) { return (5.4 + 2.8 * p.a.spd) * (0.55 + 0.45 * p.en) * (p.inj ? 0.45 : 1); }

function moveTo(e, p, tx, ty, urgency, acc = 8) {
  const dx = tx - p.x, dy = ty - p.y, d = hyp(dx, dy);
  const vmax = maxSpeed(p) * urgency;
  const sp = Math.min(vmax, d * 2.2);
  const dvx = (d > 0.01 ? dx / d * sp : 0) - p.vx, dvy = (d > 0.01 ? dy / d * sp : 0) - p.vy;
  const dv = hyp(dvx, dvy), amax = acc * DT;
  const k = dv > amax ? amax / dv : 1;
  p.vx += dvx * k; p.vy += dvy * k;
}

// ---------------------------------------------------------------- evaluation
/** Threat of having the ball at (x,y) for side s, in "goal probability" units (xT-like). */
function threat(e, s, x, y) {
  const gx = goalX(e, s), d = hyp(gx - x, y - CY);
  const ang = goalAngle(gx, x, y);
  return 0.3 * Math.exp(-d / 15) * (0.45 + 0.55 * clamp(ang / 0.5, 0, 1)) + 0.003;
}
/** V14.4: is a dangerous move under way? The referee does not blow for half-time or full-time during one
 *  (shot in flight, ball still travelling into the goal, celebration, corner or free kick near the box,
 *  or an attack within 30 m of goal). The live layer gives it at most MAX_EXTRA game seconds. */
const MAX_EXTRA = 540; // V22: up to 7 minutes of added time, then the move under way
function dangerous(e) {
  // V22: the added time is still being played
  { const h = e.half - 1, add = e.addT ? e.addT[h] : null; if (add && e.clock < (h ? 5400 : 2700) + add * 60) return true; }
  if (e.shot || e.ghost || e.celebrate > 0) return true;
  const b = e.ball, r = e.restart;
  if (r) {
    if (r.type === 'corner' || r.type === 'penalty') return true;
    if (r.type === 'freekick') return hyp(goalX(e, r.side) - r.x, r.y - CY) < 30;
    return false;
  }
  const carrier = b.own >= 0 ? e.players[b.own] : null;
  const side = carrier ? carrier.s : e.flight ? e.flight.side : null;
  if (side === null || side === undefined) return Math.min(hyp(b.x, b.y - CY), hyp(W - b.x, b.y - CY)) < 20;
  return hyp(goalX(e, side) - b.x, b.y - CY) < 30;
}
function goalAngle(gx, x, y) { // angle subtended by the goal mouth
  const a1 = Math.atan2(CY - GOAL_HALF - y, Math.abs(gx - x)), a2 = Math.atan2(CY + GOAL_HALF - y, Math.abs(gx - x));
  return Math.abs(a2 - a1);
}
function baseXG(e, s, x, y) {
  const gx = goalX(e, s), d = hyp(gx - x, y - CY), ang = goalAngle(gx, x, y);
  if (d > 40) return 0.002;
  // V22: outside the box the chance falls away faster (a shot from 22 m goes in about 1 time in 25, from 28 m 1 in 50)
  return clamp(0.97 * Math.exp(-d / 7 - Math.max(0, d - 16) / 10) * (0.3 + 0.7 * clamp(ang / 0.7, 0, 1)) + 0.003, 0.002, 0.8);
}
/** V24: where a free ball will be over the next 3 seconds (flight, bounce, roll), inside the pitch. */
function ballPath(b) {
  const out = []; let { x, y, z, vx, vy, vz } = b;
  for (let t = 0; t <= 3.01; t += 0.2) {
    out.push({ t, x: clamp(x, 0.5, W - 0.5), y: clamp(y, 0.5, H - 0.5), z });
    x += vx * 0.2; y += vy * 0.2;
    if (z > 0 || vz > 0) { vz -= GRAV * 0.2; z += vz * 0.2; if (z <= 0) { z = 0; vz = Math.abs(vz) > 2.5 ? -vz * 0.4 : 0; vx *= 0.75; vy *= 0.75; } }
    else { const v = hyp(vx, vy), k = v > 0 ? Math.max(0, v - ROLL * 0.2) / v : 0; vx *= k; vy *= k; }
  }
  return out;
}
function nearestOpp(e, p, x = p.x, y = p.y) {
  let best = null, bd = 1e9;
  for (const o of e.players) { if (o.s === p.s || o.off) continue; const d = hyp(o.x - x, o.y - y); if (d < bd) { bd = d; best = o; } }
  return { o: best, d: bd };
}
/** Opponents standing in the shooting lane (bodies between ball and goal). */
function laneCrowd(e, s, x, y) {
  const gx = goalX(e, s), dx = gx - x, dy = CY - y, L2 = dx * dx + dy * dy;
  let n = 0;
  for (const o of e.players) {
    if (o.s === s || o.off || o.pos === 'G') continue;
    const u = ((o.x - x) * dx + (o.y - y) * dy) / L2;
    if (u < 0.03 || u > 1) continue;
    const dl = hyp(o.x - (x + dx * u), o.y - (y + dy * u));
    if (dl < 1.2 + u * 2.2) n += dl < 1.2 ? 1 : 0.5;
  }
  return n;
}
function pressureOn(e, p) { const n = nearestOpp(e, p); return clamp(1 - (n.d - 0.8) / 4.5, 0, 1); }

/** Probability that a ball sent from (x0,y0) to (x1,y1) at speed v reaches its destination. */
function laneSafety(e, s, x0, y0, x1, y1, v, lofted) {
  const dx = x1 - x0, dy = y1 - y0, L = hyp(dx, dy) || 0.01;
  let safe = 1;
  for (const o of e.players) {
    if (o.s === s || o.off) continue;
    const ux = o.x - x0, uy = o.y - y0;
    const u = clamp((ux * dx + uy * dy) / (L * L), 0, 1);
    if (lofted && u > 0.18 && u < 0.85) continue;
    const px = x0 + dx * u, py = y0 + dy * u, dl = hyp(o.x - px, o.y - py);
    const reach = 0.8 + 0.7 * o.a.def + (o.pos === 'G' ? 1.2 : 0);
    const tb = (u * L) / v + 0.05;
    const to = Math.max(0, dl - reach) / maxSpeed(o) + 0.28;
    let pi = to < tb ? clamp(0.35 + (tb - to) * 1.3, 0, 0.92) : 0.25 * Math.exp(-(to - tb) * 4);
    if (u > 0.85 && !lofted) pi *= 0.8;
    safe *= 1 - pi;
  }
  return safe;
}

// ---------------------------------------------------------------- action stream (V16)
// Every ball action is recorded at the exact moment it happens, so the 3D view does not have to guess a kick from
// the positions. One action is a compact array (positions, heights and speeds in decimetres, like the frames):
//   [tick, f, kind, player, side, x0, y0, x1, y1, apex, speed, curve, outcome, restart]
// tick+f: the moment on the frame timeline = (tick - 1) + f, i.e. f is the fraction of the way from frame tick-1 to
// frame tick (decisions are taken on the state of frame tick-1, so a kick has f = 0; a touch found after the ball
// moved has the fraction of the step at which the ball reached the player). kind: pass long through cross clear
// throw | shot header volley pen | save block int ctrl tackle dribble. x0,y0: ball at the action; x1,y1: target of a
// kick or shot (with the execution error already in), else where the ball is sent / the player who got it. apex:
// highest point of the ball's flight (0 = along the ground); for ctrl, int and save it is the height of the ball at
// the touch. speed: horizontal launch speed. curve: sign of the swerve (the engine has none yet: always 0).
// outcome: shots goal|saved|off|blocked (decided by the engine when the ball is struck); save
// (catch|parry|claim).(left|right|centre).(high|mid|low) from the keeper's point of view; tackle won|won.loose|
// won.out|foul|lost; dribble beat; block corner|loose; header (as a clearance) clear|corner|knock; ctrl/int heavy
// (heavy first touch) or gk (keeper gathers). restart: kickoff corner fk gk throw pen when the action takes (or
// follows straight from) a set piece. Trailing empty fields are left out.
const ACT_FIELDS = ['tick', 'f', 'kind', 'player', 'side', 'x0', 'y0', 'x1', 'y1', 'apex', 'speed', 'curve', 'outcome', 'restart'];
const ACT_MAX = 4000; // safety cap when nobody drains the queue (tools that run the engine on their own)
const dm = v => Math.round(v * 10);
function actQ(e) {
  if (!e.actq) Object.defineProperty(e, 'actq', { value: [], writable: true, enumerable: false, configurable: true });
  return e.actq;
}
function act(e, kind, p, f, x0, y0, x1, y1, apex, speed, outcome, restart) {
  const q = actQ(e);
  let ff = clamp(Number.isFinite(f) ? f : 0, 0, 1);
  if (q.lt === e.tick && ff < q.lf) ff = q.lf; // never earlier than an action already recorded in this tick
  q.lt = e.tick; q.lf = ff;
  const a = [e.tick, Math.round(ff * 100) / 100, kind, p ? e.players.indexOf(p) : -1, p ? p.s : -1, dm(x0), dm(y0), dm(x1), dm(y1), dm(apex || 0), dm(speed || 0), 0, outcome || 0, restart || 0];
  while (a.length > 11 && !a[a.length - 1]) a.pop();
  q.push(a);
  if (q.length > ACT_MAX) q.splice(0, q.length - ACT_MAX);
}
/** Actions recorded since the last call (the live layer stores them next to the frames). */
function drainActions(e) { const q = e.actq; return q && q.length ? q.splice(0) : []; }
// set piece being taken: the taker's next kick or shot carries it (a short goal kick is played a few ticks later)
const RS_KIND = { kickoff: 'kickoff', corner: 'corner', freekick: 'fk', goalkick: 'gk', throw: 'throw', penalty: 'pen' };
function restartOf(e, p) {
  const r = e.rsTaker; e.rsTaker = null;
  return r && r.p === e.players.indexOf(p) && e.tick - r.tick <= 60 ? r.type : 0;
}
// fraction of this tick's step at which the ball (from bx0,by0 to its position now) came within reach of p
function contactFrac(e, p, bx0, by0, reach) {
  const b = e.ball, px0 = p.x - p.vx * DT, py0 = p.y - p.vy * DT;
  const d0x = bx0 - px0, d0y = by0 - py0, ddx = (b.x - p.x) - d0x, ddy = (b.y - p.y) - d0y;
  const c = d0x * d0x + d0y * d0y - reach * reach;
  if (c <= 0) return 0;
  const a = ddx * ddx + ddy * ddy, bq = 2 * (d0x * ddx + d0y * ddy), disc = bq * bq - 4 * a * c;
  if (a < 1e-9 || disc < 0) return 1;
  return clamp((-bq - Math.sqrt(disc)) / (2 * a), 0, 1);
}
// an action that sends the ball out of play (a deflection for a corner): the end point is where the ball is seen going
function actOut(e, kind, p, f, x0, y0, apex, outcome) {
  const g = e.ghost, b = e.ball;
  act(e, kind, p, f, x0, y0, g ? g.x + g.vx * 0.5 : b.x, g ? g.y + g.vy * 0.5 : b.y, g && kind !== 'save' ? apexOf(g.z, g.vz) : apex, g ? hyp(g.vx, g.vy) : 0, outcome);
}
const apexOf = (z0, vz) => z0 + (vz > 0 ? vz * vz / (2 * GRAV) : 0);

// ---------------------------------------------------------------- ball actions
function release(e, p) { e.ball.own = -1; p.cd = 0; }

// V17 (out of play): a kick may only leave the pitch for a reason. `forTouch` marks the one kick that is aimed out
// on purpose (a clearance into touch under pressure); every other target is kept inside the pitch.
function kickBall(e, p, tx, ty, kind, receiver, forTouch) {
  const b = e.ball;
  if (!forTouch) { tx = clamp(tx, 1.5, W - 1.5); ty = clamp(ty, 1.5, H - 1.5); } // nobody aims at the stands
  const d = hyp(tx - b.x, ty - b.y) || 0.1;
  const pres = pressureOn(e, p);
  // execution error grows with distance, pressure and low passing ability
  const err = (0.025 + 0.11 * (1 - p.a.pas)) * (1 + pres * 0.9) * (kind === 'cross' ? 1.35 : 1) * (1.35 - 0.35 * p.en);
  const ang = Math.atan2(ty - b.y, tx - b.x) + gauss(e) * err;
  // V15: now and then a pass is simply overhit (runs past everyone and often out of play).
  // V17: the overrun is a few metres (more under pressure), not a multiple of the distance: a 50 m goal kick
  // hit "1.8x" flew 90 m and out over the far line, and a corner cleared the far touchline.
  const over = kind !== 'clear' && kind !== 'throw' && rnd(e) < err * 1.1 ? Math.min(d * (0.5 + rnd(e) * 0.6), 5 + rnd(e) * 6 + pres * 8) : 0;
  const dd = d * (1 + gauss(e) * err * 0.8) + over;
  let ex = b.x + Math.cos(ang) * dd, ey = b.y + Math.sin(ang) * dd;
  // V17: without pressure a player does not miskick the ball out of play: only a weak or tired passer may still
  // put an unhurried ball out (a realistic bad pass); otherwise the landing point stays a little inside the lines.
  if (!forTouch && pres < 0.25) {
    const outX = ex < 0 || ex > W, outY = ey < 0 || ey > H;
    const sloppy = clamp((1 - p.a.pas) * 0.35 + (1 - p.en) * 0.5, 0, 0.4);
    if ((outX || outY) && rnd(e) >= sloppy) {
      const m = 2 + Math.min(6, dd * 0.06); // keep room for the bounce / roll of the ball
      if (!(outX && Math.abs(ey - CY) < GOAL_HALF + 1)) { ex = clamp(ex, m, W - m); ey = clamp(ey, m, H - m); }
    }
  }
  const lofted = kind === 'cross' || kind === 'long' || kind === 'clear' || (kind === 'pass' && d > 30) || kind === 'throw-high';
  if (lofted) {
    let T = clamp(dd / (kind === 'clear' ? 22 : 19), 0.7, 2.3), vz = GRAV * T / 2;
    // V25: a cross reaches its target at head height (it used to come down there: at head height it was still 4 m short,
    // so half of them went past everybody who had run to the spot)
    if (kind === 'cross') { T = Math.round(T / DT) * DT; vz = (CROSS_Z - 0.2) / T + GRAV * (T + DT) / 2; }
    b.vx = (ex - b.x) / T; b.vy = (ey - b.y) / T; b.vz = vz; b.z = 0.2; e._T = Math.round(T / DT);
  } else {
    const arrive = (kind === 'through' ? 6 : 9) + dd * 0.2, a = ROLL;
    const v0 = clamp(Math.sqrt(arrive * arrive + 2 * a * dd), 8, 30);
    b.vx = Math.cos(ang) * v0; b.vy = Math.sin(ang) * v0; b.vz = 0; b.z = 0;
  }
  b.own = -1; b.last = p.s; b.lastP = e.players.indexOf(p); e.touch = 'site1';
  dbg(e, 'kick_' + kind);
  {
    const ak = kind === 'throw-high' ? 'throw' : kind === 'pass' && lofted ? 'long' : kind;
    act(e, ak, p, 0, b.x, b.y, ex, ey, lofted ? apexOf(b.z, b.vz) : 0, hyp(b.vx, b.vy), 0, restartOf(e, p));
  }
  e.flight = { kind, from: e.players.indexOf(p), to: receiver ? e.players.indexOf(receiver) : -1, tx: ex, ty: ey, side: p.s, t: 0, lofted, T: lofted ? e._T : 0 };
  if (kind === 'cross') e.flight.gk = keeperComes(e, p.s, ex, ey, e._T * DT);
  e.prevPass = e.lastPass; e.lastPass = { from: e.players.indexOf(p), side: p.s, tick: e.tick };
  if (['pass', 'through', 'cross', 'long', 'throw', 'throw-high'].includes(kind)) e.m.passes[sideKey(p.s)]++;
  p.cd = 4;
}

// V24: for the first 4 s after winning the ball a side plays forward at once, while the other one is out of shape
const BREAK_T = 40, CROSS_BLOCK = 1;
// V25
const CROSS_Z = 2,     // m: height at which a cross reaches its target
      LOCK_T = 6,      // ticks in which the man who headed, punched or blocked the ball away cannot play it again himself
      SNAP_T = 12, SNAP_CD = 2, SNAP_K = 1.5; // second ball in front of goal: for SNAP_T ticks he shoots more readily (SNAP_K), after SNAP_CD ticks at most
function onBreak(e, s) { return e.poss === s && e.tick - (e.brkAt ?? -99) < BREAK_T; }
function gainControl(e, p, how) {
  const b = e.ball, idx = e.players.indexOf(p), prevSide = b.last;
  const f = e.flight;
  if (f && f.side === p.s && f.kind !== 'clear' && f.kind !== 'shot' && f.from !== idx) { e.m.accuratePasses[sideKey(p.s)]++; dbg(e, 'ok_' + f.kind); }
  if (f && f.side !== p.s) { dbg(e, 'int_' + f.kind); dbg(e, 's' + f.side + '_lost_int'); }
  if (!(f && f.side === p.s) && prevSide !== p.s) { e.lastPass = null; e.prevPass = null; }
  if (e.poss !== p.s && p.pos !== 'G') e.brkAt = e.tick;   // V24: the ball has changed hands in play: a break is on
  e.lastRecv = f ? (f.side === p.s ? f.kind : 'int') : 'loose';
  e.flight = null;
  if (e.rsTaker && e.rsTaker.p !== idx) e.rsTaker = null;
  b.own = idx; b.last = p.s; b.lastP = idx; e.touch = 'site2'; b.z = 0; b.vz = 0; b.vx = p.vx; b.vy = p.vy;
  e.poss = p.s; p.gotAt = e.tick;
  // V22: late on, the side chasing the game plays quicker and the side protecting a lead takes its time on the ball
  p.cd = Math.round((1 + Math.floor(rnd(e) * 3) + Math.round((1 - p.a.pas) * 3)) * (onBreak(e, p.s) ? 0.6 : 1) * (TEMPO[e.tac[p.s].tempo] || 1) * (1 - 0.18 * (e.gs ? e.gs[p.s] : 0)));
  // V25: a second ball won in front of goal is hit before the defence is set again
  if (!(f && f.side === p.s) && p.pos !== 'G' && fx(e, p.s, b.x) > 0.75 && Math.abs(b.y - CY) < 16) { p.snap = e.tick + SNAP_T; p.cd = Math.min(p.cd, SNAP_CD); }
  // header from a cross inside the box → immediate attempt
  if (how === 'header') { p.cd = 0; p.headerChance = true; }
}

// V21: a keeper with the ball in his hands keeps it for 3.5-5 s (longer when he went down for it: he has to get up)
// before he plays it, as keepers do; before, it left his hands ~1 s after the catch
// V22: a little longer when his side is protecting a lead late in the game
function keeperHold(e, p, extra) { p.cd = 32 + extra + Math.floor(rnd(e) * 14) + Math.round(Math.max(0, -(e.gs ? e.gs[p.s] : 0)) * 16); p.holdTill = e.tick + p.cd; }

// ---------------------------------------------------------------- carrier decision
function decide(e, p) {
  const s = p.s, b = e.ball, t = e.tac[s];
  const gs = e.gs ? e.gs[s] : 0; // V22 game state: > 0 chasing the game late, < 0 protecting a lead
  const att = (t.m === 'Atacar' ? 1.08 : t.m === 'Defender' ? 0.9 : 1) * (1 + 0.06 * gs);
  const risk = (t.m === 'Atacar' ? 1.0 : t.m === 'Defender' ? 0.85 : 1) * (1 + 0.1 * gs);
  const shootBias = (t.m === 'Atacar' ? 1.7 : t.m === 'Defender' ? 0.72 : 1) * (p.ins?.shoot > 0 ? 1.3 : p.ins?.shoot < 0 ? 0.65 : 1) * (1 + 0.25 * Math.max(0, gs));
  const direct = t.pass === 'Direto', short = t.pass === 'Curto';
  const ot = e.tac[other(s)];
  // a deep, compact block (Defender) closes shooting lanes; an opponent pushed up (Atacar) leaves space behind
  const block = ot.m === 'Defender' ? 0.74 : ot.m === 'Atacar' ? 1.14 : 1;
  const behind = (ot.m === 'Atacar' ? 1.2 : ot.m === 'Defender' ? 0.8 : 1) * (ot.line === 'Subida' ? 1.12 : ot.line === 'Recuada' ? 0.88 : 1);
  const pres = pressureOn(e, p);
  const pressK = ot.i === 'Alta' ? 1.5 : ot.i === 'Baixa' ? 0.55 : 1;
  const noise = 0.18 + 0.4 * (1 - (p.a.pas + p.a.sk) / 2) + (t.tempo === 'Rápido' ? 0.12 : t.tempo === 'Lento' ? -0.05 : 0) + pres * 0.22 * pressK - (short ? 0.04 : 0) + (direct ? 0.05 : 0);
  const opts = [], brk = onBreak(e, s);
  const lossCost = (x, y) => threat(e, other(s), x, y) * 0.85;
  const curF = fx(e, s, p.x);
  // V22: keeping the ball has a value of its own (a safe pass to a free man recycles the attack instead of forcing
  // it): more for a short-passing side, for the better eleven (it can afford patience) and for a side ahead late on
  const patience = KEEP_V * (short ? 1.5 : direct ? 0.55 : 1) * Math.pow(strK(e, s), 4) * (1 - 0.6 * Math.min(0, gs)) * (t.tempo === 'Lento' ? 1.2 : 1) * (curF < 0.6 ? PAT_OWN : 1);

  // shoot
  if (p.pos !== 'G') {
    let xg = baseXG(e, s, b.x, b.y);
    if (p.headerChance) xg *= 0.75;
    if (xg > (t.m === 'Atacar' ? 0.008 : t.m === 'Defender' ? 0.02 : 0.012)) {
      const crowd = laneCrowd(e, s, b.x, b.y);
      const adj = xg * (0.8 + 0.6 * p.a.sho) * (1 - pres * 0.3) * Math.max(0.45, 1 - 0.09 * crowd);
      // V22: from long range a player would rather keep the move going, the more so with bodies in the way: the shot
      // from 25-30 m is the exception (a player told to shoot on sight still takes it on)
      const dG = hyp(goalX(e, s) - b.x, CY - b.y), snap = (p.snap || 0) > e.tick, far = p.headerChance || snap || p.ins?.shoot > 0 ? 1 : clamp(1 - (dG - LONG_D) / 16, 0.3, 1) * (dG > LONG_D ? Math.max(0.5, 1 - 0.2 * crowd) : 1);
      opts.push({ k: 'shoot', ev: adj * far * (snap ? SNAP_K : 1) * (dG > 17 ? SHOOT_K : 1.2) * block * (1.3 + 0.35 * p.a.sho) * (xg > 0.06 ? shootBias : Math.pow(shootBias, 0.8)) + (p.headerChance ? 0.2 : 0) });
    }
  }
  p.headerChance = false;
  // passes
  for (const q of e.players) {
    if (q.s !== s || q === p || q.off || q.inj) continue;
    const dist = hyp(q.x - b.x, q.y - b.y);
    if (dist < 4 || dist > 55) continue;
    if (q.pos === 'G' && (pres < 0.6 || fx(e, s, q.x) > 0.2)) continue;
    const T = dist / 15;
    let rx = q.x + q.vx * T * 0.6, ry = q.y + q.vy * T * 0.6;
    rx = clamp(rx, 1, W - 1); ry = clamp(ry, 1, H - 1);
    const qF = fx(e, s, rx);
    // V22: offside is judged where the receiver STANDS when the ball is played (beyond the second-last defender and
    // the ball, in the other half; level is onside), not where he will receive it: a run from an onside position is fair
    const qNow = fx(e, s, q.x);
    const offside = qNow > offsideLine(e, s) + 0.002 && qNow > curF && qNow > 0.5;
    if (offside && rnd(e) < 0.03 + 0.15 * p.a.pas) continue; // sometimes seen (V22: less often, now that only men really offside count)
    const lofted = dist > 30;
    const v = lofted ? 19 : clamp(10 + dist * 0.3, 10, 26);
    let safe = laneSafety(e, s, b.x, b.y, rx, ry, v, lofted);
    safe *= clamp(1.05 - dist / (75 + 70 * p.a.pas), 0.25, 1);
    const recvPress = clamp(1 - (nearestOpp(e, q, rx, ry).d - 1) / 6, 0, 1);
    if (lofted) safe *= 0.9 - 0.3 * recvPress; // V22: a long ball to a marked man is a duel in the air
    const gain = threat(e, s, rx, ry) * (1 - recvPress * 0.4);
    let style = 1;
    if (direct) style = qF > curF + 0.08 ? 1.3 : qF < curF ? 0.7 : 1;
    if (short) style = dist > 26 ? 0.45 : dist < 16 ? 1.15 : 1;
    const ev0 = safe * gain * (qF > curF ? att * (brk ? 1.25 : 1) : 1) - (1 - safe) * lossCost((b.x + rx) / 2, (b.y + ry) / 2) * (1 / risk);
    let ev = ev0 >= 0 ? ev0 * style : ev0 / style;
    if (q.pos !== 'G') ev += patience * safe * safe * (1 - recvPress);
    // V22 cut-back: from the byline inside the box the ball is pulled back to a man arriving around the penalty spot
    if (curF > 0.88 && Math.abs(b.y - CY) > 6 && qF < curF && ev > 0 && Math.abs(ry - CY) < 9 && Math.abs(rx - goalX(e, s)) > 5 && Math.abs(rx - goalX(e, s)) < 17) ev *= 1.6;
    opts.push({ k: 'pass', q, rx, ry, ev, offside, lofted });
    // through ball into space for forward runners
    if ((q.pos === 'A' || q.role === 'W' || q.role === 'AM' || q.run > 0) && qF > curF + 0.05) {
      const lead = 5 + 6 * q.a.spd;
      const d = dirOf(e, s);
      let tx = clamp(q.x + d * lead, 2, W - 2), ty = clamp(q.y + (CY - q.y) * 0.12, 3, H - 3);
      if (Math.abs(tx - goalX(e, s)) < 6) tx = goalX(e, s) - d * 6;
      const tqd = hyp(tx - q.x, ty - q.y) / maxSpeed(q);
      const no = nearestOpp(e, q, tx, ty);
      const tod = no.o ? Math.max(0, no.d - 1) / maxSpeed(no.o) + 0.2 : 9;
      if (tqd < tod + 0.4) {
        const dd = hyp(tx - b.x, ty - b.y);
        let s2 = laneSafety(e, s, b.x, b.y, tx, ty, clamp(8 + dd * 0.3, 9, 24), false) * clamp(1.05 - dd / (70 + 70 * p.a.pas), 0.25, 1) * (0.55 + 0.4 * p.a.pas);
        const g2 = threat(e, s, tx, ty);
        opts.push({ k: 'through', q, rx: tx, ry: ty, ev: (s2 * g2 * att * 1.05 * behind - (1 - s2) * lossCost(tx, ty) * 0.6 / risk) * (direct ? 1.3 : short ? 0.8 : 1), offside });
      }
    }
    // cross from wide areas into the box
    const wide = Math.abs(b.y - CY) > 15 && curF > 0.72;
    const inBox = Math.abs(q.x - goalX(e, s)) < BOX_D && Math.abs(q.y - CY) < 11;
    if (wide && inBox && q.pos !== 'G') {
      let nd = 0; for (const o of e.players) if (o.s !== s && !o.off && hyp(o.x - q.x, o.y - q.y) < 3.2) nd++;
      const win = clamp(0.62 / (1 + nd * 0.7) * (0.7 + 0.5 * q.a.sk), 0.05, 0.8);
      const hx = baseXG(e, s, q.x, q.y) * 0.62;
      opts.push({ k: 'cross', q, rx: q.x + (goalX(e, s) - q.x) * 0.15, ry: q.y, ev: (win * hx * 1.05 * att + 0.004) * CROSS_K * (t.width === 'Largo' ? 1.3 : t.width === 'Estreito' ? 0.7 : 1) });
    }
  }
  // dribble / carry
  {
    const d = dirOf(e, s);
    const nx = clamp(b.x + d * 4, 1, W - 1), ny = b.y;
    const near = nearestOpp(e, p);
    const keep = clamp(0.3 + 0.12 * near.d + 0.25 * (p.a.sk + p.a.spd) / 2, 0.08, 0.97);
    const ev = keep * threat(e, s, nx, ny) * 1.02 - (1 - keep) * lossCost(b.x, b.y) / risk;
    opts.push({ k: 'carry', ev });
  }
  // clearance under heavy pressure in own third
  if (curF < 0.3 && pres > 0.55) opts.push({ k: 'clear', ev: 0.0015 });
  // V14.4: the keeper cannot hold the ball for ever (he cannot carry it either): after ~3 s he must play it —
  // the best pass, or a long kick upfield when no pass is safe. This stopped matches with the keeper frozen on the ball.
  if (p.pos === 'G' && e.tick - (p.gotAt ?? e.tick) > 30) {
    for (let i = opts.length - 1; i >= 0; i--) if (opts[i].k === 'carry') opts.splice(i, 1);
    opts.push({ k: 'clear', ev: -0.0001 });
    // V21: from his hands, he would rather throw it to an unmarked team-mate than kick it long (two times in three)
    if (e.tick - p.holdTill < 40 && rnd(e) < 0.66) for (const o of opts) if (o.k === 'pass' && !o.offside && o.ev < 0.0003 && nearestOpp(e, o.q, o.rx, o.ry).d > 8 && laneClear(e, p, o.rx, o.ry) > 5) o.ev = 0.0003;
  }
  for (const o of opts) o.score = o.ev * (1 + gauss(e) * noise);
  opts.sort((a, b2) => b2.score - a.score);
  return opts[0];
}

function execute(e, p, o) {
  const s = p.s;
  dbg(e, 'opt_' + (o ? o.k : 'none')); dbg(e, 's' + s + '_opt_' + (o ? o.k : 'none'));
  if (!o || o.k === 'carry') { p.cd = Math.max(1, Math.round((3 + Math.floor(rnd(e) * 3)) * (TEMPO[e.tac[s].tempo] || 1))); return; }
  if (o.k === 'shoot') return shoot(e, p, false);
  if (o.k === 'clear') {
    const d = dirOf(e, s), pres = pressureOn(e, p), wide = Math.abs(p.y - CY) > 14;
    // V15: about a third of clearances are hit for touch (the safe option), the rest up the pitch.
    // V17: only an outfield player who is really hurried puts it into touch: from a wide position under pressure,
    // seldom from the middle (only with an opponent right on top of him, otherwise he hits it upfield). A keeper
    // (who clears after holding the ball too long, nobody near him) never kicks it out: he hits it long, inside
    // the pitch. Upfield clearances aim well inside the lines.
    const toTouch = p.pos !== 'G' && (wide ? pres > 0.55 && rnd(e) < 0.55 : pres > 0.8 && rnd(e) < 0.3);
    const ty = toTouch ? (p.y < CY ? -6 : H + 6) : clamp(p.y + (rnd(e) - 0.5) * 40, 8, H - 8);
    return kickBall(e, p, clamp(p.x + d * (toTouch ? 15 + rnd(e) * 20 : 35 + rnd(e) * 20), 3, W - 3), ty, 'clear', null, toTouch);
  }
  if (o.offside && rnd(e) < 0.92) { // flag goes up when the ball is played
    return offsideCall(e, p, o.q);
  }
  const kind = o.k === 'pass' ? (o.lofted ? 'long' : 'pass') : o.k;
  // offside trap: defenders step up as the ball is played forward to a runner near the line
  let beat = false;
  if (o.q && e.tac[other(s)].trap && (kind === 'through' || kind === 'pass' || kind === 'long')) {
    const qF = fx(e, s, o.q.x), line = offsideLine(e, s);
    if (qF > fx(e, s, p.x) && qF > 0.5 && line - qF < 0.03) {
      // V15: the trap is a gamble: it catches fewer runners, and a runner who beats it is clean through on goal
      const r = rnd(e), catchP = 0.18 * (line - qF < 0.01 ? 1.3 : 0.8);
      if (r < catchP) { dbg(e, 'trap_caught'); return offsideCall(e, p, o.q); }
      if (r < catchP + 0.3 * (0.6 + 0.6 * p.a.pas) * (0.5 + o.q.a.spd)) { beat = true; o.q.brk = e.tick + 10; dbg(e, 'trap_beaten'); }
    }
  }
  // V15: a high line leaves space behind: a through ball against it can put the runner clean through
  if (!beat && o.q && kind === 'through' && e.tac[other(s)].line === 'Subida' && rnd(e) < 0.5) o.q.brk = e.tick + 10;
  kickBall(e, p, o.rx, o.ry, kind, o.q);
  if (kind === 'cross' && e.flight) {   // V24: the man in front of him gets a leg to the cross: most corners start like this
    const v = hyp(e.ball.vx, e.ball.vy) || 1; let bk = null, bd = 4.5;
    for (const q of e.players) {
      if (q.s === s || q.off || q.pos === 'G') continue;
      const dx = q.x - p.x, dy = q.y - p.y, al = (dx * e.ball.vx + dy * e.ball.vy) / v, off = Math.abs(dx * e.ball.vy - dy * e.ball.vx) / v;
      if (al > 0.4 && al < bd && off < 1.7) { bd = al; bk = q; }
    }
    if (bk && rnd(e) < CROSS_BLOCK * (0.7 + 0.6 * bk.a.def)) { e.flight.bk = e.players.indexOf(bk); e.flight.bd = bd / v; }
  }
  if (beat && e.flight) e.flight.beat = true;
  if (o.q) { o.q.run = 0; }
}

// ---------------------------------------------------------------- crosses
/** The cross arrives: keeper claim, defensive header or attacking header. */
// V24: a cross stopped on its way out: behind for a corner, into touch, or loose near the corner of the box
function blockCross(e) {
  const f = e.flight, b = e.ball, q = e.players[f.bk], s = f.side, gx = goalX(e, s), x = b.x, y = b.y, z = b.z, u = rnd(e);
  if (q.off || x < 0.5 || x > W - 0.5 || y < 0.5 || y > H - 0.5) { f.bk = null; return; }
  e.flight = null; b.last = q.s; b.lastP = e.players.indexOf(q); e.touch = 'site11'; e.lock = e.tick + LOCK_T;
  dbg(e, 'cross_blocked');
  if (u < 0.55) { cornerOff(e, s, gx, y); actOut(e, 'block', q, 1, x, y, z, 'corner'); return; }
  const d = dirOf(e, s), out = y < CY ? -1 : 1;
  if (u < 0.75) { b.vx = -d * (1 + rnd(e) * 3); b.vy = out * (8 + rnd(e) * 3); } else { b.vx = -d * (2 + rnd(e) * 5); b.vy = -out * rnd(e) * 5; }
  b.vz = 1.5;
  act(e, 'block', q, 1, x, y, x + b.vx * 0.6, y + b.vy * 0.6, z, hyp(b.vx, b.vy), 'loose');
}
// V25
const DUEL_R = 2.2,                      // m: who is near enough to jump for a cross
      HDR_CORNER = 0.56, HDR_V = 10.5,   // defensive headers behind for a corner; speed of the others (m/s, +0-8)
      CLAIM_R = 2.2, CLAIM_P = 0.45, CLAIM_K = 0.4, CLAIM_CROWD = 0.4, // the keeper comes for a cross: reach, chance, his skill, with attackers there
      PUNCH_P = 0.45;                    // ...and punches instead of catching with attackers around him
/** V25: the keeper decides as the cross is struck: he comes for one dropping near his six-yard box that he can reach,
 *  seldom when attackers are waiting there. */
function keeperComes(e, s, tx, ty, T) {
  const gx = goalX(e, s), gk = e.players.find(p => p.s !== s && p.pos === 'G' && !p.off);
  if (!gk || Math.abs(tx - gx) > 8 || Math.abs(ty - CY) > 10 || hyp(gk.x - tx, gk.y - ty) - 1 > maxSpeed(gk) * (T - 0.5)) return -1;
  const crowd = e.players.some(p => p.s === s && !p.off && hyp(p.x - tx, p.y - ty) < 4);
  return rnd(e) < (CLAIM_P + CLAIM_K * gk.a.kee) * (crowd ? CLAIM_CROWD : 1) ? e.players.indexOf(gk) : -1;
}
/** V25: with attackers around him the keeper punches: the ball drops around the edge of the box, away from the middle. */
function punch(e, gk, lx, ly) {
  const b = e.ball, d = dirOf(e, gk.s), bz = b.z, side = ly < CY - 1 ? -1 : ly > CY + 1 ? 1 : rnd(e) < 0.5 ? -1 : 1;
  gk.x = lx - d * 0.3; gk.y = ly; e.flight = null;
  b.vx = d * (7 + rnd(e) * 4); b.vy = side * rnd(e) * 6; b.vz = 4.5; b.z = Math.max(bz, 1.8);
  b.last = gk.s; b.lastP = e.players.indexOf(gk); e.touch = 'site13'; gk.down = e.tick + LOCK_T; dbg(e, 'cross_punch');
  act(e, 'save', gk, 1, lx, ly, lx + b.vx * 1.2, ly + b.vy * 1.2, bz, hyp(b.vx, b.vy), 'parry.centre.high');
}
function aerialDuel(e) {
  const f = e.flight, b = e.ball, s = f.side;
  // FIX (goal not given): a cross already over the goal line is out of play (checkOut decides: goal, goal kick or
  // corner); the keeper must not claim it behind his line
  if (b.x < 0 || b.x > W) return;
  const gx = goalX(e, s), lx = b.x, ly = b.y;
  const near = (side, r) => e.players.filter(p => p.s === side && !p.off && !p.inj && hyp(p.x - lx, p.y - ly) < r);
  const gk = e.players.find(p => p.s !== s && p.pos === 'G' && !p.off);
  // keeper comes for crosses dropping in the six-yard area
  // V25: only when he set off for it as the ball was struck (keeperComes) and got there: he is no longer put on a ball metres away
  if (gk && f.gk === e.players.indexOf(gk) && hyp(gk.x - lx, gk.y - ly) < CLAIM_R) {
    if (near(s, 2.5).length && rnd(e) < PUNCH_P) { punch(e, gk, lx, ly); return; }
    gk.x = lx; gk.y = ly; dbg(e, 'cross_gk'); act(e, 'save', gk, 1, lx, ly, lx, ly, b.z, 0, 'claim.centre.high'); gainControl(e, gk); keeperHold(e, gk, 0); return;
  }
  const atk = near(s, DUEL_R), def = near(other(s), DUEL_R).filter(p => p.pos !== 'G');
  if (!atk.length && !def.length) { f.kind = 'cross-loose'; return; } // nobody there: drops loose
  const A = atk.reduce((m, p) => Math.max(m, 0.5 * p.a.sk + 0.3 * p.a.spd + 0.2 + (p.pos === 'A' ? 0.08 : 0)), 0);
  const D = def.reduce((m, p) => m + 0.6 * p.a.def + 0.25 + (p.pos === 'D' ? 0.08 : 0), 0) * AIR_D; // V22: defenders win most crosses
  const pa = atk.length ? A / (A + D) : 0;
  if (rnd(e) < pa) {
    const p = atk.sort((a, c) => hyp(a.x - lx, a.y - ly) - hyp(c.x - lx, c.y - ly))[0];
    dbg(e, 'cross_att');
    p.x = lx - dirOf(e, s) * 0.3; p.y = ly;
    if (rnd(e) < 0.66) { gainControl(e, p, 'header'); p.wasHeader = true; shoot(e, p, false); }
    else { // knock down / nod across
      e.flight = null; b.vz = 0; b.z = clamp(b.z, 1, 2.2); const ang = rnd(e) * Math.PI * 2; b.vx = Math.cos(ang) * 4; b.vy = Math.sin(ang) * 4; b.last = s; b.lastP = e.players.indexOf(p); e.touch = 'site3'; e.lock = e.tick + LOCK_T;
      act(e, 'header', p, 1, lx, ly, lx + b.vx * 0.45, ly + b.vy * 0.45, b.z, 4, 'knock');
    }
    return;
  }
  const d0 = def.length ? def.sort((a, c) => hyp(a.x - lx, a.y - ly) - hyp(c.x - lx, c.y - ly))[0] : null;
  dbg(e, 'cross_def');
  if (!d0) { f.kind = 'cross-loose'; return; }
  e.flight = null; b.last = d0.s; b.lastP = e.players.indexOf(d0); e.touch = 'site4'; e.lock = e.tick + LOCK_T;
  if (rnd(e) < HDR_CORNER) { cornerOff(e, s, gx, ly); actOut(e, 'header', d0, 1, lx, ly, 1.9, 'corner'); return; }
  const d = dirOf(e, d0.s); b.vx = d * (HDR_V + rnd(e) * 8); b.vy = (rnd(e) - 0.5) * 14; b.vz = 5; b.z = 1.8;
  act(e, 'header', d0, 1, lx, ly, lx + b.vx * 1.2, ly + b.vy * 1.2, apexOf(1.8, 5), hyp(b.vx, b.vy), 'clear');
}

// ---------------------------------------------------------------- shooting
// V22: finishing retuned to real conversion by distance (about 1 shot in 9, long shots seldom go in); the goals now
// come from more shots, more of them inside the box, and many more are blocked on the way
const GOAL_K = 1.29,
      HOME_K = [1.12, 0.92], STR_EXP = 0.45;
const LONG_D = 20.5,     // m: beyond this a shot is a long shot (taken less and less often)
      KEEP_V = 0.0012, // value of a safe pass to a free man (possession), in threat units
      CROSS_K = 2.0,   // readiness to cross from wide
      AIR_D = 1.15,   // weight of the defenders in an aerial duel
      SHOOT_K = 1.55,  // readiness to try from outside the box (17 m and more) although it seldom goes in
      BLOCK_K = 4;   // readiness of defenders to throw themselves in front of a shot
// V25
const STR_FIN = 0.7,                    // weight of the gap in strength in the finishing: with more shots the better side already gains more
      HEAD_XG = 0.55, HEAD_BLK = 0.4,   // a header against a shot from the same place: chance of a goal, of being blocked
      ON_BASE = 0.2,                    // base chance of a shot being on target
      PAT_OWN = 0.7,                    // value of keeping the ball before the last 40% of the pitch (they get forward sooner)
      GK_LONG = 0.7,                    // goal kicks hit long
      GK_WAIT = 12, GK_LOOK = 10, KO_WAIT = 56, // ticks: pause before a goal kick, the keeper's look up, the kick-off after a goal
      FOLLOW_T = 25, FOLLOW_N = 2;      // ticks and men that follow a shot in for the rebound
function homeK(e, s) { return e.neutral ? 1 : HOME_K[s]; }
function strK(e, s) { const a = e.str?.[s] || 20, b = e.str?.[other(s)] || 20; return clamp(Math.pow(a / b, STR_EXP), 0.55, 1.8); }
function shoot(e, p, penalty, freeKick) {
  const s = p.s, b = e.ball, gx = goalX(e, s), side = sideKey(s);
  const keeper = e.players.find(q => q.s !== s && q.pos === 'G' && !q.off);
  const pres = penalty ? 0 : pressureOn(e, p);
  const header = !!p.wasHeader; p.wasHeader = false;
  const volley = !header && !penalty && b.z > 0.5;
  const crowd = penalty || freeKick ? 0 : laneCrowd(e, s, b.x, b.y);
  let xg = penalty ? 0.76 : baseXG(e, s, b.x, b.y) * (header ? HEAD_XG : 1) * (freeKick ? 0.5 : 1) * (1 - pres * 0.3) * Math.max(0.45, 1 - 0.09 * crowd);
  const raw = xg;
  // mentality: attacking sides commit more bodies forward (better chances, more exposed at the back)
  const MA = { Atacar: 1.2, Normal: 1, Defender: 0.86 }, MD = { Atacar: 1.12, Normal: 1, Defender: 0.74 };
  let adj = xg * (1.1 + 0.65 * p.a.sho) * (0.82 + 0.18 * p.en) * (keeper ? 1.4 - 0.44 * keeper.a.kee : 1.6) * (MA[e.tac[s].m] || 1) * (MD[e.tac[other(s)].m] || 1) * ((e.spirit?.[s] || 1) / (e.spirit?.[other(s)] || 1)) * (e.tac[s].width === 'Estreito' ? 0.93 : 1);
  // V15: finishing tuned to real goal rates, plus home ground and the gap in quality between the two elevens
  adj *= GOAL_K * homeK(e, s) * Math.pow(strK(e, s), STR_FIN);
  // V22: tired legs leave space (the defending side's average energy), and so does a side that has thrown men forward
  // to chase the game; a side sitting on its lead gives less away
  if (!penalty) { const gd = e.gs ? e.gs[other(s)] : 0; adj *= (1 + 0.8 * (1 - (e.fat ? e.fat[other(s)] : 1))) * (1 + (gd > 0 ? 0.12 : 0.07) * gd) * (1 + 0.06 * (e.gs ? e.gs[s] : 0)); }
  if ((p.brk || 0) > e.tick) adj *= 1.8; // through on goal after beating an offside trap
  { const dt = e.tac[other(s)]; if (dt.line === 'Subida') adj *= 1.12; if (dt.trap) adj *= 1.12; } // space left behind a high line
  if (penalty) adj = clamp(0.74 + 0.2 * p.a.sho - (keeper ? 0.12 * keeper.a.kee : 0), 0.6, 0.9); // V22: about 3 in 4 go in (was ~62%)
  adj = clamp(adj, 0.003, 0.9);
  // block by defenders in the shooting lane
  let blocked = null;
  if (!penalty && !freeKick) {
    for (const o of e.players) {
      if (o.s === s || o.off || o.pos === 'G') continue;
      const dx = gx - b.x, dy = CY - b.y, L = hyp(dx, dy);
      const u = ((o.x - b.x) * dx + (o.y - b.y) * dy) / (L * L);
      if (u < 0.02 || u > 0.93) continue;
      const dl = hyp(o.x - (b.x + dx * u), o.y - (b.y + dy * u));
      const reach = 2.3 + (u < 0.3 ? 0.4 : 0);
      if (dl < reach && rnd(e) < (0.15 + 0.2 * o.a.def) * (u < 0.5 ? 1.2 : 0.8) * BLOCK_K * (header ? HEAD_BLK : 1) + (e.tac[o.s].m === 'Defender' ? 0.08 : 0)) { blocked = o; break; }
    }
  }
  const pOn = clamp(adj + ON_BASE + 0.22 * p.a.sho - 0.12 * pres, adj + 0.06, 0.9); // V22: about 1 shot in 3 on target
  const r = rnd(e);
  let outcome = blocked ? 'blocked' : r < adj ? 'goal' : r < pOn ? 'saved' : 'off';
  if (outcome === 'saved' && !keeper) outcome = 'goal'; // keeper sent off: nobody in goal
  // V21: a free kick that was not going in often dies on the wall (about one in three of them)
  let wallHit = false;
  if (freeKick && freeKick.wall && outcome !== 'goal') {
    const set = freeKick.wall.map(w => e.players[w.i]).filter((q, k) => live(q) && hyp(q.x - freeKick.wall[k].x, q.y - freeKick.wall[k].y) < 1);
    if (set.length && rnd(e) < 0.16 + 0.03 * set.length) { blocked = set[Math.floor(rnd(e) * set.length)]; outcome = 'blocked'; wallHit = true; }
  }
  dbg(e, 'out_' + outcome);
  e.m.shots[side]++;
  { const dd = Math.round(hyp(gx - b.x, CY - b.y) / 5) * 5; dbg(e, 'shotd_' + dd); dbg(e, 's' + s + '_shotd_' + dd); dbg(e, 'shot_' + (penalty ? 'pen' : freeKick ? 'fk' : header ? 'head' : 'open')); }
  e.m.xg[side] = Math.round((e.m.xg[side] + Math.min(0.95, raw * 1.3)) * 100) / 100;
  if (outcome === 'goal' || outcome === 'saved') e.m.shotsOnTarget[side]++;
  // ball trajectory toward a target consistent with the outcome
  const kSide = keeper ? (keeper.y > CY ? -1 : 1) : (rnd(e) < 0.5 ? -1 : 1);
  // FIX (goal not given): goal / wide / over are decided where the ball CROSSES THE GOAL LINE (yl, tz), not at the
  // aim point 1.5 m behind it. Before, ty/tz were set at that aim point, so an angled shot from the far side could
  // pass through the goal mouth on its way to a "wide" target (and a "goal" from a tight angle could cross the line
  // beside the post), and a lob "over" could still be under the bar at the line.
  let ty, tz = 0, yl = null;
  if (outcome === 'goal') { yl = CY + kSide * (1.2 + rnd(e) * 2.2); tz = rnd(e) < 0.3 ? 1 + rnd(e) * 1.2 : 0; }
  else if (outcome === 'saved') {
    // V21: a saved shot comes at the keeper (he stands and catches or blocks it) or up to ~2.5 m (8 ft) to one side
    // (a dive), along the ground or at any height under the bar; before, all were within a step, low or at 1.2 m
    const u = rnd(e) - 0.5, r = rnd(e), o = Math.abs(u) < 0.28 ? u * 3 : Math.sign(u) * (1.1 + (Math.abs(u) - 0.28) * 6.4);
    tz = r < 0.4 ? 0 : 0.5 + (r - 0.4) * 2.7;
    // the path passes that far beside him at his own depth (not at the aim point behind the line: an angled shot
    // was metres away from him there), and stays between the posts
    if (keeper && Math.abs(keeper.x - b.x) > 1 && Math.abs(gx - b.x) > Math.abs(gx - keeper.x)) yl = clamp(b.y + (keeper.y + o - b.y) * (gx - b.x) / (keeper.x - b.x), CY - GOAL_HALF + 0.3, CY + GOAL_HALF - 0.3);
    else ty = keeper ? keeper.y + o : CY;
  }
  else if (outcome === 'off') { const over = rnd(e) < 0.45 || (Math.abs(gx - b.x) < 1.5 && Math.abs(b.y - CY) < GOAL_HALF + 0.5); yl = over ? CY + (rnd(e) - 0.5) * 6 : CY + (rnd(e) < 0.5 ? -1 : 1) * (GOAL_HALF + 0.5 + rnd(e) * 4); tz = over ? 3.4 + rnd(e) * 1.8 : 0.4; e._over = over; } // V22: on the line between the posts a miss can only go over
  else { ty = blocked.y; if (wallHit) tz = 0.9; }
  const tx = outcome === 'blocked' ? blocked.x : gx + (gx > W / 2 ? 1.5 : -1.5);
  // carry the line point on to the aim point behind the line (straight path from the ball)
  if (yl !== null) { const k = Math.abs(gx - b.x) > 0.3 ? (tx - b.x) / (gx - b.x) : 1; ty = b.y + (yl - b.y) * k; }
  let v = penalty ? 24 : header ? 16 + 6 * p.a.sho : 21 + 9 * p.a.sho; // V25: a header is slower than a shot
  const d = hyp(tx - b.x, ty - b.y) || 1;
  // height tz is reached at the goal line (for goal / off), at the aim point otherwise
  const dz = yl !== null ? Math.max(0.5, Math.min(d, d * Math.abs(gx - b.x) / (Math.abs(tx - b.x) || 1))) : d;
  // V23: lifted from right in front of goal the ball went up like a rocket (70 m high) to clear the bar: there it is a slower, steep shot
  if (tz > 0) v = Math.min(v, dz * 13 / tz);
  b.vx = (tx - b.x) / d * v; b.vy = (ty - b.y) / d * v; b.z = header ? clamp(b.z, 1.5, 2.3) : 0.15;
  b.vz = tz > 0 ? (tz + GRAV * (dz / v) * (dz / v) / 2) / (dz / v) : 0.6;
  // V25: a header leaves from the head (it started on the grass), up or down to the same point on the line
  if (header) { const t = Math.max(0.15, dz / v); b.vz = Math.max(-6, (Math.max(tz, 0.2) - b.z + GRAV * t * (t + DT) / 2) / t); }
  b.own = -1; b.last = s; b.lastP = e.players.indexOf(p); e.touch = 'site5';
  e.flight = null;
  { const lim = Math.max(offsideLine(e, s), fx(e, s, b.x)) + 0.002, c = [];
    if (FOLLOW_N && !penalty) e.players.forEach((q, i) => { const f = fx(e, s, q.x); if (q.s === s && q !== p && !q.off && !q.inj && q.pos !== 'G' && q.pos !== 'D' && f > 0.72 && f <= lim && Math.abs(q.y - CY) < 22) c.push({ i, d: hyp(gx - q.x, CY - q.y) }); });
    e.reb = { t: e.tick, p: c.sort((a, z) => a.d - z.d).slice(0, FOLLOW_N).map(o => o.i) }; }
  // distance along the path at which the outcome happens (block point, save point or goal line)
  const ux = (tx - b.x) / d, uy = (ty - b.y) / d;
  // never further than the aim point: a shot from on the goal line has ux≈0 and would otherwise wait forever
  let rd = Math.min(d, Math.abs((gx - b.x) / (ux || 1e-6)));
  if (outcome === 'blocked') rd = Math.max(0.5, (blocked.x - b.x) * ux + (blocked.y - b.y) * uy);
  if (outcome === 'saved' && keeper) rd = Math.max(0.5, Math.min(rd - 0.3, (keeper.x - b.x) * ux + (keeper.y - b.y) * uy));
  e.shot = { outcome, shooter: e.players.indexOf(p), side: s, keeper: keeper ? e.players.indexOf(keeper) : -1, blocker: blocked ? e.players.indexOf(blocked) : -1, tx, ty, penalty: !!penalty, header, wall: wallHit, over: outcome === 'off' && !!e._over, xg: raw, x0: b.x, y0: b.y, ux, uy, rd };
  { const rs = restartOf(e, p); act(e, penalty ? 'pen' : header ? 'header' : volley ? 'volley' : 'shot', p, e._actF ?? (header ? 1 : 0), b.x, b.y, tx, ty, apexOf(b.z, b.vz), v, outcome, freeKick ? 'fk' : penalty ? 'pen' : rs); }
  p.cd = 6;
}

// V25: ticks a keeper is on the ground after a parry; share of saves held (plus his skill), parries and blocks that go behind
const GK_DOWN = 9, HOLD_P = 0.4, PARRY_C = 0.7, BLOCK_C = 0.52;
function resolveShot(e) {
  const sh = e.shot, b = e.ball, p = e.players[sh.shooter], s = sh.side, side = sideKey(s), gk = e.players[sh.keeper];
  const gx = goalX(e, s);
  const travelled = (b.x - sh.x0) * sh.ux + (b.y - sh.y0) * sh.uy;
  // the ball can also die before reaching the point (slowed by the ground): resolve it where it is
  if (travelled < sh.rd && hyp(b.vx, b.vy) > 0.6) return false;
  // the moment of the touch inside this tick: the point where the ball crossed sh.rd on this step
  const step = hyp(b.vx, b.vy) * DT, fr = travelled < sh.rd ? 1 : clamp(1 - (travelled - sh.rd) / (step || 1), 0, 1);
  if (travelled < sh.rd) sh.rd = Math.max(0, travelled);
  // put the ball exactly at the resolution point (no tunnelling through players/lines)
  b.x = sh.x0 + sh.ux * sh.rd; b.y = sh.y0 + sh.uy * sh.rd;
  if (sh.outcome === 'blocked') {
    const bl = e.players[sh.blocker];
    event(e, 'shot', sh.wall ? `Livre de ${p.nm} bate na barreira.` : `Remate de ${p.nm} bloqueado por ${bl.nm}.`, s, p, false, 'block');
    e.shot = null;
    const bx = b.x, by = b.y, bz = b.z;
    if (rnd(e) < (sh.wall ? 0.25 : BLOCK_C)) { cornerOff(e, s, gx, b.y); actOut(e, 'block', bl, fr, bx, by, bz, 'corner'); return true; }
    const away = gx > W / 2 ? Math.PI : 0, ang = away + (rnd(e) - 0.5) * 2.6;
    b.vx = Math.cos(ang) * 7; b.vy = Math.sin(ang) * 7; b.vz = 2; b.last = bl.s; b.lastP = sh.blocker; e.touch = 'site6'; e.lock = e.tick + LOCK_T;
    act(e, 'block', bl, fr, bx, by, bx + b.vx * 0.6, by + b.vy * 0.6, apexOf(bz, 2), 7, 'loose');
    return true;
  }
  if (sh.outcome === 'saved' && (!gk || gk.off)) sh.outcome = 'goal';
  if (sh.outcome === 'saved') {
    const hold = rnd(e) < HOLD_P + 0.42 * gk.a.kee;
    e.shot = null;
    if (sh.penalty) event(e, 'penalty-miss', `Penálti defendido por ${gk.nm}! ${p.nm} não marca.`, s, p, false, 'save');
    else event(e, 'shot', `Defesa de ${gk.nm} a remate de ${p.nm}.`, s, p, false, 'save');
    // how the keeper makes the save, from his own point of view (he faces the pitch): to his left or right, high or low
    const lat = (b.y - gk.y) * dirOf(e, gk.s), bz = b.z, bx = b.x, by = b.y;
    const how = `${Math.abs(lat) < 0.9 ? 'centre' : lat > 0 ? 'right' : 'left'}.${bz > 1.5 ? 'high' : bz < 0.5 ? 'low' : 'mid'}`;
    gk.x = clamp(b.x, 0.3, W - 0.3); gk.y = b.y;
    if (hold) { act(e, 'save', gk, fr, bx, by, gk.x, gk.y, bz, 0, 'catch.' + how); b.last = gk.s; gainControl(e, gk); keeperHold(e, gk, Math.abs(lat) >= 0.9 || bz < 0.5 ? 20 : 0); e.lastPass = null; return true; }
    // parry: corner or loose ball
    b.last = gk.s; b.lastP = sh.keeper; e.touch = 'site7'; gk.down = e.tick + GK_DOWN;
    if (rnd(e) < PARRY_C) { cornerOff(e, s, gx, b.y); actOut(e, 'save', gk, fr, bx, by, bz, 'parry.' + how); }
    else { const d = dirOf(e, s); b.vx = -d * (4 + rnd(e) * 5); b.vy = (rnd(e) - 0.5) * 14; b.vz = 1.5; b.x = clamp(b.x, 1.2, W - 1.2); act(e, 'save', gk, fr, bx, by, b.x + b.vx * 0.6, b.y + b.vy * 0.6, bz, hyp(b.vx, b.vy), 'parry.' + how); }
    return true;
  }
  // goal / off target: the ball has reached the goal line
  b.x = gx + (gx > W / 2 ? 0.6 : -0.6);
  e.shot = null;
  if (sh.outcome === 'goal') { e._goalXg = sh.xg; scoreGoal(e, s, p, sh.penalty, sh.header); return true; }
  if (sh.penalty) event(e, 'penalty-miss', `Penálti falhado por ${p.nm}!`, s, p, false, sh.over ? 'over' : 'wide');
  else event(e, 'shot', `${p.nm} remata ${sh.over ? 'por cima da barra' : 'ao lado'}.`, s, p, false, sh.over ? 'over' : 'wide');
  setRestart(e, 'goalkick', other(s));
  return true;
}

function scoreGoal(e, s, scorer, penalty, header, ownGoal) {
  const m = e.m;
  if (s === 0) m.hg++; else m.ag++;
  dbg(e, 's' + s + '_g_' + (penalty ? 'pen' : header ? 'head' : ownGoal ? 'og' : e.lastRecv));
  if (e.dbgGoals) e.dbgGoals.push({ tick: e.tick, kind: penalty ? 'pen' : header ? 'head' : ownGoal ? 'og' : e.lastRecv, side: s });
  let assist = '';
  const lp = e.lastPass;
  if (!penalty && !ownGoal && lp && lp.side === s && lp.from !== e.players.indexOf(scorer) && e.tick - lp.tick < 60) assist = ` Assistência de ${e.players[lp.from].nm}.`;
  const text = ownGoal ? `Autogolo de ${scorer.nm}! ${m.hg}–${m.ag}` : `${penalty ? 'PENÁLTI! ' : ''}GOLO de ${scorer.nm}${header ? ' de cabeça' : ''}! ${m.hg}–${m.ag}.${assist}`;
  event(e, 'goal', text, s, ownGoal ? null : scorer);
  { const ev = e.m.events[e.m.events.length - 1]; ev.xg = penalty ? 0.76 : ownGoal ? null : (e._goalXg ?? null); ev.scorerId = ownGoal ? null : scorer.id; ev.assistId = assist ? e.players[lp.from].id : null; e._goalXg = null; }
  startGhost(e);
  e.ball.vx *= 0.15; e.ball.vy *= 0.15; e.ball.vz = 0; e.ball.z = Math.min(e.ball.z, 1);
  e.celebrate = 25; refOf(e); e.stop[e.half - 1] += 45;
  e.restart = { type: 'kickoff', side: other(s), x: W / 2, y: CY, taker: -1, wait: KO_WAIT };   // V23: time to celebrate and to walk back
  e.lastPass = null;
}

// ---------------------------------------------------------------- restarts
// V14.1: when the ball goes dead (out, goal, save) it keeps travelling on screen for a moment, so the
// viewer sees it cross the line or hit the net. This "ghost" is only drawn: the game logic is unchanged.
function startGhost(e) {
  const b = e.ball;
  if (b.own >= 0) return;
  e.ghost = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, t: 14 };
  e.ghost.inNet = inNetBox(b.x, b.y, b.z); // a goal: the ball is already in the net
}
// inside the volume of either net (behind the goal line, between the posts, under the bar, up to the back net)
function inNetBox(x, y, z) {
  const beyond = x < W / 2 ? -x : x - W;
  return beyond > 0 && beyond <= NET_D + 0.2 && Math.abs(y - CY) < GOAL_HALF && z < GOAL_H;
}
function stepGhost(e) {
  const g = e.ghost; if (!g) return;
  if (!e.restart || --g.t <= 0) { e.ghost = null; return; }
  const ox = g.x, oy = g.y, oz = g.z;
  g.x += g.vx * DT; g.y += g.vy * DT;
  if (g.z > 0 || g.vz > 0) { g.vz -= GRAV * DT; g.z += g.vz * DT; if (g.z <= 0) { g.z = 0; g.vz = Math.abs(g.vz) > 2.5 ? -g.vz * 0.4 : 0; g.vx *= 0.7; g.vy *= 0.7; } }
  else { const v = hyp(g.vx, g.vy); if (v > 0) { const nv = Math.max(0, v - ROLL * 2 * DT); g.vx *= nv / v; g.vy *= nv / v; } }
  // inside the goal: the net stops the ball
  // FIX (goal not given): this used to catch ANY ball behind the line between the posts, so a shot wide of the post
  // or over the bar (and a parry or block going out for a corner) was pulled into the net on screen with no goal.
  // Only a ball that went in through the goal mouth (a goal) is held by the net; any other ball hitting the net
  // from outside drops onto the roof or bounces off the side netting.
  if (!g.inNet) {
    // test the step in short pieces: a fast ball moves 1–3 m per tick and could skip through a corner of the net
    const n = Math.max(1, Math.ceil(hyp(g.x - ox, g.y - oy) / 0.25));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      if (!inNetBox(ox + (g.x - ox) * t, oy + (g.y - oy) * t, oz + (g.z - oz) * t)) continue;
      // stop at the last point outside the net and react to the face it hit
      const t0 = (k - 1) / n, px = ox + (g.x - ox) * t0, py = oy + (g.y - oy) * t0, pz = oz + (g.z - oz) * t0;
      g.x = px; g.y = py;
      if (pz >= GOAL_H - 0.05) { g.z = GOAL_H + 0.11; g.vz = 0; g.vx *= 0.8; g.vy *= 0.8; }                    // onto the roof
      else if (Math.abs(py - CY) >= GOAL_HALF) { g.y = CY + Math.sign(py - CY) * (GOAL_HALF + 0.05); g.vy *= -0.25; g.vx *= 0.5; } // side netting
      else { g.vx *= -0.3; g.vy *= 0.3; }                                                                  // the frame / back of the net
      break;
    }
  }
  for (const line of [0, W]) {
    const beyond = line === 0 ? -g.x : g.x - W;
    if (g.inNet && beyond > 0 && Math.abs(g.y - CY) < GOAL_HALF && g.z < GOAL_H) {
      if (beyond > NET_D - 0.2) { g.x = line === 0 ? -(NET_D - 0.2) : W + NET_D - 0.2; g.vx *= -0.15; g.vy *= 0.3; g.vz = Math.min(g.vz, 0); }
    }
  }
  // past the advertising boards the ball stops
  g.x = clamp(g.x, -4, W + 4); g.y = clamp(g.y, -4, H + 4);
}

// A deflection that gives a corner: the ball really goes out over the goal line on the side of that corner flag
// (otherwise the ball seen on screen could leave on one side and the corner be taken on the other).
function cornerOff(e, side, goalLineX, nearY) {
  const b = e.ball, cy = nearY < CY ? 0 : H;
  b.x = clamp(b.x, 0.5, W - 0.5);
  b.vx = (goalLineX > W / 2 ? 1 : -1) * (7 + rnd(e) * 4);
  b.vy = (cy === 0 ? -1 : 1) * (2 + rnd(e) * 4);
  b.vz = 2.5 + rnd(e) * 2;
  // FIX (goal not given): a parry / block / header in front of the goal used to fly straight back over the goal
  // line between the posts (into the net on screen) before the corner. Send it out past the post on the corner's side.
  if (Math.abs(b.y - CY) < GOAL_HALF + 1.5) {
    const out = goalLineX > W / 2 ? 1 : -1, sp = hyp(b.vx, b.vy);
    const tx = goalLineX + out * 1.0, ty = CY + (cy === 0 ? -1 : 1) * (GOAL_HALF + 0.8 + rnd(e) * 2);
    const dl = hyp(tx - b.x, ty - b.y) || 1;
    b.vx = (tx - b.x) / dl * sp; b.vy = (ty - b.y) / dl * sp;
  }
  setRestart(e, 'corner', side, goalLineX, cy);
}
function setRestart(e, type, side, x, y, info) {
  const b = e.ball;
  startGhost(e);
  b.own = -1; b.vx = b.vy = b.vz = 0; b.z = 0;
  e.flight = null;
  let rx = x ?? b.x, ry = y ?? b.y;
  if (type === 'throw') { ry = ry < CY ? 0.3 : H - 0.3; rx = clamp(rx, 1, W - 1); }
  if (type === 'goalkick') { rx = ownGoalX(e, side) + dirOf(e, side) * 5.5; ry = CY + (rnd(e) - 0.5) * 8; }
  if (type === 'corner') { rx = goalX(e, side) + (goalX(e, side) > W / 2 ? -0.4 : 0.4); ry = ry < CY ? 0.4 : H - 0.4; }
  if (type === 'penalty') { rx = goalX(e, side) - dirOf(e, side) * 11; ry = CY; }
  if (type === 'kickoff') { rx = W / 2; ry = CY; }
  b.x = rx; b.y = ry;
  const wait = { throw: 9, goalkick: GK_WAIT, corner: 16, freekick: 12, penalty: 22, kickoff: 18 }[type] || 10;
  e.restart = { type, side, x: rx, y: ry, taker: -1, wait };
  // V22: a side protecting a lead late in the game is in no hurry to restart
  if (type !== 'corner' && type !== 'penalty' && e.gs && e.gs[side] < 0) e.restart.wait += Math.round(-e.gs[side] * 14);
  if (type === 'corner') cornerRoutine(e, e.restart);
  if (info) Object.assign(e.restart, info);
  if (type === 'freekick') planFreeKick(e, e.restart);
  else if (type === 'penalty' && e.restart.foul) e.restart.wait = 36; // V21: the foul is seen (fall, whistle, card) before the spot kick
  if (type === 'corner') e.m.corners[sideKey(side)]++;
}

// ---------------------------------------------------------------- free kicks (V21)
// A foul leaves a scene the viewer can read: the fouled player stays down for a moment, the fouler stands (longer when
// he is booked), everybody walks to his place and the opponents retreat 9.15 m (10 yd). A direct free kick within 30 m
// of goal gets a wall of 2-5 men on the line ball → near post, the keeper covers the other side, the rest of both teams
// line up in the box, and the kick waits until the wall is set.
const FK_DIST = 9.15, FK_NEAR = 30, FK_DOWN = 38, FK_STAND = 10, FK_BOOKED = 46, FK_SENT = 50; // metres; match ticks
function planFreeKick(e, r) {
  if (!r.foul) return;                                   // offside: indirect, taken quickly as before
  r.wait = 24;
  const s = r.side, ds = other(s), gx = goalX(e, s), dG = hyp(gx - r.x, CY - r.y);
  if (dG > FK_NEAR) return;
  const depth = Math.abs(gx - r.x), offY = Math.abs(r.y - CY);
  // a shooting position: inside a cone in front of the goal (from wide of it the ball is crossed)
  r.shoot = offY <= depth * 0.75 + 4;
  let n = dG <= 21.5 ? 5 : dG <= 25 ? 4 : dG <= 28 ? 3 : 2;
  if (!r.shoot) n = 2; else if (offY > 13) n = Math.max(2, n - 1);
  // the wall: 9.15 m from the ball, first man just outside the line to the near post, the others towards the far post
  const near = r.y >= CY ? 1 : -1, px = gx, py = CY + near * GOAL_HALF;
  const dP = hyp(px - r.x, py - r.y) || 1, ux = (px - r.x) / dP, uy = (py - r.y) / dP;
  let nx = -uy, ny = ux; if (ny * near > 0) { nx = -nx; ny = -ny; }   // across the line, pointing to the far post
  const dist = Math.min(FK_DIST + 0.1, dP - 0.5), cx = r.x + ux * dist, cy = r.y + uy * dist;
  const spots = [];
  for (let k = 0; k < n; k++) spots.push({ x: clamp(cx + nx * (k * 0.7 - 0.4), 0.3, W - 0.3), y: cy + ny * (k * 0.7 - 0.4) });
  // who: the men nearest to it, midfielders and forwards before defenders (these mark in the box); never the booked man
  const mx = cx + nx * n * 0.3, my = cy + ny * n * 0.3;
  const men = e.players.map((p, i) => ({ p, i })).filter(o => o.p.s === ds && !o.p.off && !o.p.inj && o.p.pos !== 'G' && !(r.foul.card && o.i === r.foul.d))
    .sort((a, c) => hyp(a.p.x - mx, a.p.y - my) + (a.p.pos === 'D' ? 9 : 0) - hyp(c.p.x - mx, c.p.y - my) - (c.p.pos === 'D' ? 9 : 0)).slice(0, n);
  // side by side in the order they already stand in, so nobody crosses a team-mate on the way
  men.sort((a, c) => (a.p.x * nx + a.p.y * ny) - (c.p.x * nx + c.p.y * ny));
  r.wall = men.map((o, k) => ({ i: o.i, x: spots[k].x, y: spots[k].y }));
  r.near = near;
  // both teams line up in the box a little behind the wall (depth from the goal line)
  r.line = clamp(Math.abs(gx - cx) - 2.5, 5.5, 15);
  if (r.shoot) r.tk = { x: r.x - ux * 0.7, y: r.y - uy * 0.7 };       // the taker stands behind the ball, facing the goal
  r.wait = 40;
}
// the wall is set when every man of it (still on the pitch) stands on his spot
function wallSet(e, r) {
  return r.wall.every(w => { const p = e.players[w.i]; return !live(p) || hyp(p.x - w.x, p.y - w.y) < 0.45; });
}
// nobody of the defending side within 9.15 m of the ball: a target inside the circle is pushed out to its edge
function keepDistance(r, t) {
  const dd = hyp(t.x - r.x, t.y - r.y);
  if (dd >= FK_DIST + 0.35) return t;
  const k = (FK_DIST + 0.45) / (dd || 1), ax = dd ? t.x - r.x : 1, ay = dd ? t.y - r.y : 0;
  return { x: clamp(r.x + ax * k, 0.5, W - 0.5), y: clamp(r.y + ay * k, 0.5, H - 0.5) };
}
// the way there never goes through the circle: a man inside it leaves by the shortest way, a man whose path would
// cut across it goes round its edge (a wall man may stand right on the edge: `slack`)
function roundBall(r, p, t, slack = -0.2) {
  const dp = hyp(p.x - r.x, p.y - r.y);
  if (dp < FK_DIST - slack) return keepDistance(r, { x: p.x, y: p.y });
  const dx = t.x - p.x, dy = t.y - p.y, L2 = dx * dx + dy * dy;
  if (L2 < 0.25) return t;
  const u = clamp(((r.x - p.x) * dx + (r.y - p.y) * dy) / L2, 0, 1);
  if (hyp(p.x + dx * u - r.x, p.y + dy * u - r.y) >= FK_DIST - 0.05) return t;
  const a0 = Math.atan2(p.y - r.y, p.x - r.x), a1 = Math.atan2(t.y - r.y, t.x - r.x);
  const da = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)), a = a0 + Math.sign(da || 1) * Math.min(Math.abs(da), 0.3), rr = Math.max(dp, FK_DIST + 0.6);
  return { x: clamp(r.x + Math.cos(a) * rr, 0.5, W - 0.5), y: clamp(r.y + Math.sin(a) * rr, 0.5, H - 0.5) };
}

// V22 corner routines: swung to the near post, to the far post or onto the penalty spot, or played short to a
// team-mate who comes to the corner (rt; sh = index of that team-mate)
function cornerRoutine(e, r) {
  const u = rnd(e);
  r.rt = u < 0.36 ? 'near' : u < 0.7 ? 'far' : u < 0.85 ? 'centre' : 'short';
  if (r.rt !== 'short') return;
  let best = -1, bd = 1e9;
  e.players.forEach((p, i) => {
    if (p.s !== r.side || p.off || p.inj || p.pos === 'G' || p.pos === 'A' || p.role === 'CB') return;
    const d = hyp(p.x - r.x, p.y - r.y); if (d < bd) { bd = d; best = i; }
  });
  r.sh = best; if (best < 0) r.rt = 'near';
}

function chooseTaker(e) {
  const r = e.restart, ps = teamPlayers(e, r.side).filter(p => !p.inj);
  const chosen = e.tac[r.side]?.setp?.[r.type === 'freekick' ? 'fk' : r.type === 'penalty' ? 'pen' : r.type];
  if (chosen && ['corner', 'freekick', 'penalty'].includes(r.type)) { const c = ps.find(p => p.id === chosen); if (c) return c; }
  if (r.type === 'goalkick') return ps.find(p => p.pos === 'G') || ps[0];
  if (r.type === 'penalty') return ps.filter(p => p.pos !== 'G').sort((a, b) => b.a.sho - a.a.sho)[0];
  if (r.type === 'kickoff') return ps.filter(p => p.pos === 'A' || p.pos === 'M').sort((a, b) => hyp(a.x - r.x, a.y - r.y) - hyp(b.x - r.x, b.y - r.y))[0] || ps[0];
  if (r.type === 'corner') return ps.filter(p => p.pos === 'M' || p.role === 'W' || p.role === 'FB').sort((a, b) => b.a.pas - a.a.pas)[0] || ps[0];
  // V21: a free kick in a shooting position is taken by the best striker of the ball among those near enough;
  // the player who was fouled (on the ground) leaves the kick to a team-mate when one is close
  const down = r.foul ? e.players[r.foul.c] : null, dT = p => hyp(p.x - r.x, p.y - r.y);
  if (r.type === 'freekick' && r.wall && r.shoot) return ps.filter(p => p.pos !== 'G' && dT(p) < 40).sort((a, b) => b.a.sho - a.a.sho)[0] || ps[0];
  return ps.filter(p => p.pos !== 'G').sort((a, b) => dT(a) + (a === down ? 14 : 0) - dT(b) - (b === down ? 14 : 0))[0] || ps[0];
}

function setupKickoff(e, side) {
  for (const p of e.players) {
    if (p.off) continue;
    let f, g;
    if (p.pos === 'G') { f = 0.02; g = 0.5; } else { f = Math.min(p.sx * 0.8, 0.47); g = p.sy; }
    p.x = wx(e, p.s, f); p.y = wy(e, p.s, g); p.vx = p.vy = 0;
  }
  e.ball.x = W / 2; e.ball.y = CY; e.ball.z = 0; e.ball.vx = e.ball.vy = e.ball.vz = 0; e.ball.own = -1;
  e.restart = { type: 'kickoff', side, x: W / 2, y: CY, taker: -1, wait: 12 };
}

function restartPositions(e, p, r, i) {
  // where off-ball players stand while the ball is dead
  const ownBox = ownGoalX(e, p.s), oppBox = goalX(e, p.s), d = dirOf(e, p.s);
  if (r.type === 'kickoff') {
    const f = p.pos === 'G' ? 0.02 : Math.min(p.sx * 0.8, 0.47);
    return { x: wx(e, p.s, f), y: wy(e, p.s, p.pos === 'G' ? 0.5 : p.sy) };
  }
  if (r.type === 'corner') {
    if (p.s === r.side) {
      if (r.rt === 'short' && i === r.sh && i !== r.taker) return { x: r.x - d * 5.5, y: r.y + (r.y < CY ? 8 : -8) };
      if (p.pos === 'A' || (p.role === 'CB' && (p.k % 2 === 1 || e.tac[p.s].cornerCB)) || p.role === 'AM' || (p.role === 'CM' && p.k % 2 === 0))
        return { x: oppBox - d * (6 + (p.k % 4) * 2.5), y: CY + ((p.k * 37) % 17 - 8) };
      return null;
    }
    if (p.pos === 'D' || p.role === 'DM' || p.role === 'CM') return { x: ownBox + d * (3 + (p.k % 3) * 3), y: CY + ((p.k * 29) % 19 - 9) };
    return null;
  }
  if (r.type === 'penalty') {
    if (p.pos === 'G') return null;
    const bx = goalX(e, r.side) - dirOf(e, r.side) * 19;
    return { x: bx + (p.s === r.side ? -dirOf(e, r.side) * 2 : 0), y: CY + ((p.k * 31) % 30 - 15) };
  }
  if (r.type === 'goalkick' && p.s !== r.side) { // opponents wait outside the box
    const gx = ownGoalX(e, r.side), out = gx > W / 2 ? -1 : 1;
    if (Math.abs(p.x - gx) < BOX_D + 3 && Math.abs(p.y - CY) < BOX_HALF + 2) return { x: gx + out * (BOX_D + 4), y: p.y };
    return null;
  }
  if (r.type === 'freekick' && r.wall) {
    // V21: close direct free kick: the wall, and both teams lined up in the box behind it
    const w = r.wall.find(q => q.i === i);
    if (w) return { x: w.x, y: w.y, wall: true };
    if (p.pos === 'G') return p.s === r.side || !r.shoot ? null : { x: ownBox + d * 1.0, y: CY - r.near * 1.3 };   // the keeper takes the side the wall leaves open
    const dgx = goalX(e, r.side), dd = dirOf(e, r.side);
    if (p.s !== r.side) {
      if (p.pos === 'D' || p.role === 'DM') return keepDistance(r, { x: dgx - dd * r.line, y: CY + ((p.k * 29) % 19 - 9) });
      return null;
    }
    if (p.pos === 'A' || p.role === 'AM' || (p.role === 'CB' && (p.k % 2 === 1 || e.tac[p.s].cornerCB)) || (p.role === 'CM' && p.k % 2 === 0)) {
      // on the last line, a step onside
      const f = Math.min(fx(e, p.s, dgx - dd * (r.line + 1)), offsideLine(e, p.s) - 0.008);
      return { x: wx(e, p.s, f), y: CY + ((p.k * 37) % 17 - 8) };
    }
  }
  return null;
}

function takeRestart(e, p) {
  const r = e.restart, b = e.ball;
  e.restart = null; e.ghost = null;
  b.x = r.x; b.y = r.y; b.own = -1;
  p.x = r.tk ? r.tk.x : r.x - dirOf(e, p.s) * 0.6; p.y = r.tk ? r.tk.y : r.y;
  gainControl(e, p);
  e.flight = null;
  e.rsTaker = { p: e.players.indexOf(p), type: RS_KIND[r.type] || r.type, tick: e.tick };
  if (r.type === 'penalty') return shoot(e, p, true);
  if (r.type === 'freekick') {
    const xg = baseXG(e, p.s, r.x, r.y);
    if (xg > 0.02 && hyp(goalX(e, p.s) - r.x, CY - r.y) < 27 && rnd(e) < 0.4 + p.a.sho * 0.3) return shoot(e, p, false, r.wall ? r : true); // V22: 27 m, 0.4 (was 30 m, 0.6)
    if (r.wall) {
      // V21: from further out some are still struck at goal over the wall; the others are crossed into the box
      if (r.shoot && rnd(e) < 0.06 + p.a.sho * 0.14) return shoot(e, p, false, r);
      const gx = goalX(e, p.s), tgt = teamPlayers(e, p.s).filter(q => q !== p && Math.abs(q.x - gx) < 18 && Math.abs(q.y - CY) < 14);
      const q = tgt.length && rnd(e) < 0.8 ? tgt[Math.floor(rnd(e) * tgt.length)] : null;
      if (q) return kickBall(e, p, q.x, q.y, 'cross', q);
    }
  }
  if (r.type === 'corner') {
    const gx = goalX(e, p.s), d = dirOf(e, p.s), nr = r.y < CY ? -1 : 1, sh = e.players[r.sh];
    if (r.rt === 'short' && sh !== p && live(sh) && hyp(sh.x - r.x, sh.y - r.y) < 14) return kickBall(e, p, sh.x, sh.y, 'pass', sh);
    // V22: the delivery goes to a zone and the nearest man in the box attacks it
    const zone = r.rt === 'far' ? { x: gx - d * 6.5, y: CY - nr * 5 } : r.rt === 'centre' ? { x: gx - d * 10, y: CY + nr } : { x: gx - d * 5, y: CY + nr * 4.5 };
    const tgt = teamPlayers(e, p.s).filter(q => q !== p && Math.abs(q.x - gx) < 15 && Math.abs(q.y - CY) < 12).sort((a, c) => hyp(a.x - zone.x, a.y - zone.y) - hyp(c.x - zone.x, c.y - zone.y));
    const q = tgt.length ? tgt[tgt.length > 1 && rnd(e) < 0.3 ? 1 : 0] : null;
    if (q) return kickBall(e, p, lerpN(q.x, zone.x, 0.7), lerpN(q.y, zone.y, 0.7), 'cross', q);
  }
  if (r.type === 'kickoff') {
    const mates = teamPlayers(e, p.s).filter(q => q !== p && q.pos !== 'G').sort((a, b2) => hyp(a.x - p.x, a.y - p.y) - hyp(b2.x - p.x, b2.y - p.y));
    if (mates[0]) return kickBall(e, p, mates[0].x, mates[0].y, 'pass', mates[0]);
  }
  if (r.type === 'throw') {
    const o = decide(e, p);
    if (o && o.q && hyp(o.rx - p.x, o.ry - p.y) < 25) return kickBall(e, p, o.rx, o.ry, 'throw', o.q);
    const mates = teamPlayers(e, p.s).filter(q => q !== p && q.pos !== 'G').sort((a, b2) => hyp(a.x - p.x, a.y - p.y) - hyp(b2.x - p.x, b2.y - p.y));
    return kickBall(e, p, mates[0].x, mates[0].y, 'throw', mates[0]);
  }
  if (r.type === 'goalkick') {
    const t = e.tac[p.s];
    const longProb = t.m === 'Defender' ? 0.75 : t.m === 'Atacar' ? 0.35 : GK_LONG;
    if (rnd(e) < longProb) {
      const fw = teamPlayers(e, p.s).filter(q => q.pos === 'A' || q.pos === 'M');
      const q = fw[Math.floor(rnd(e) * fw.length)];
      if (q) return kickBall(e, p, q.x, q.y, 'long', q);
    }
  }
  p.cd = 3; // short option chosen by the normal decision on the next ticks
}

/**
 * V22: what the replay graphic needs, measured on the tick the ball is played (decimetres, pitch coordinates):
 * line = x of the offside line (second-last opponent, never behind halfway), ax/ay = the attacker, def = index of that
 * opponent, att/pas = attacker and passer, dir = attacking direction (+1 towards x = W), m = how far the attacker is
 * beyond the line (negative when the flag went up for the run he was making, not for where he stood).
 */
function offsideData(e, passer, receiver) {
  const s = passer.s, d = dirOf(e, s);
  const opp = e.players.filter(p => p.s !== s && !p.off).sort((a, b) => fx(e, s, b.x) - fx(e, s, a.x));
  const lineF = offsideLine(e, s), line = d > 0 ? lineF * W : (1 - lineF) * W;
  const def = opp[1] && fx(e, s, opp[1].x) >= 0.5 ? e.players.indexOf(opp[1]) : -1; // -1: the halfway line is the limit
  return { line: dm(line), ax: dm(receiver.x), ay: dm(receiver.y), def, att: e.players.indexOf(receiver), pas: e.players.indexOf(passer), dir: d, m: dm((receiver.x - line) * d) };
}
function offsideCall(e, passer, receiver) {
  e.m.offsides[sideKey(passer.s)]++;
  event(e, 'offside', `Fora de jogo de ${receiver.nm}.`, passer.s, receiver, true, 'offside');
  e.m.events[e.m.events.length - 1].off = offsideData(e, passer, receiver);
  setRestart(e, 'freekick', other(passer.s), receiver.x, receiver.y);
}

// ---------------------------------------------------------------- fouls & tackles
function tackle(e, d, c) {
  dbg(e, 'tackle');
  d.tk = 8 + Math.floor(rnd(e) * 4);
  const t = e.tac[d.s];
  // V22: a strict referee blows for more of the contacts, a lenient one lets them go; a booked player holds back
  const foulBase = (t.i === 'Alta' ? 0.46 : t.i === 'Baixa' ? 0.26 : 0.36) * (1.25 - 0.45 * d.a.def) * (d.manMark ? 1.45 : 1) * (e.derby ? 1.25 : 1) * refOf(e).strict * (d.yc ? 0.6 : 1);
  const drib = (c.a.sk + c.a.spd + c.a.pas) / 3;
  const strGap = ((e.str?.[d.s] || 20) - (e.str?.[c.s] || 20)) * 0.007 + (e.neutral ? 0 : d.s === 0 ? 0.02 : -0.02);
  const pSucc = clamp(0.31 + ((e.spirit?.[d.s] || 1) - (e.spirit?.[c.s] || 1)) * 0.8 + 0.5 * (d.a.def - drib) + 0.3 * (d.en - c.en) + (t.i === 'Alta' ? 0.06 : t.i === 'Baixa' ? -0.03 : 0) + strGap, 0.1, 0.8);
  const r = rnd(e);
  if (r < pSucc) {
    dbg(e, 'tackle_won'); dbg(e, 's' + c.s + '_lost_tackle');
    const nearLine = c.y < 10 || c.y > H - 10, b = e.ball, bx = b.x, by = b.y;
    e.rsTaker = null;
    // V24: near his own goal line a defender gets it behind, the safe way out
    if (fx(e, c.s, c.x) > 0.86 && rnd(e) < 0.6) { b.last = d.s; b.lastP = e.players.indexOf(d); e.touch = 'site12'; act(e, 'tackle', d, 0, bx, by, goalX(e, c.s), by, 0, 8, 'won.out'); cornerOff(e, c.s, goalX(e, c.s), by); return; }
    if (rnd(e) < (nearLine ? 0.3 : 0.5)) { gainControl(e, d); d.cd = 3; act(e, 'tackle', d, 0, bx, by, bx, by, 0, 0, 'won'); }
    else if (nearLine && rnd(e) < 0.75) { b.own = -1; b.vx = (rnd(e) - 0.5) * 3; b.vy = (c.y < CY ? -1 : 1) * (6 + rnd(e) * 3); b.last = d.s; b.lastP = e.players.indexOf(d); e.touch = 'site8b'; e.flight = null; act(e, 'tackle', d, 0, bx, by, bx + b.vx * 0.6, by + b.vy * 0.6, 0, hyp(b.vx, b.vy), 'won.out'); }
    else { b.own = -1; const ang = rnd(e) * Math.PI * 2; b.vx = Math.cos(ang) * 4 + d.vx; b.vy = Math.sin(ang) * 4 + d.vy; b.last = d.s; b.lastP = e.players.indexOf(d); e.touch = 'site8'; e.flight = null; act(e, 'tackle', d, 0, bx, by, bx + b.vx * 0.6, by + b.vy * 0.6, 0, hyp(b.vx, b.vy), 'won.loose'); }
    return;
  }
  if (r < pSucc + (foulBase + 0.05) * (inOwnBox(e, d) ? 0.36 : 1)) { // V25: 0.36 (was 0.6): more balls are fought for in the box; penalties stay near 0.3 a match
    const b = e.ball;
    if (advantage(e, d, c)) { c.tk = 8; act(e, 'tackle', d, 0, b.x, b.y, b.x, b.y, 0, 0, 'lost'); act(e, 'dribble', c, 0, b.x, b.y, b.x + c.vx * 0.6, b.y + c.vy * 0.6, 0, hyp(c.vx, c.vy), 'beat'); }
    else { act(e, 'tackle', d, 0, b.x, b.y, c.x, c.y, 0, 0, 'foul'); foul(e, d, c); }
  }
  else { c.tk = 3; const b = e.ball; act(e, 'tackle', d, 0, b.x, b.y, b.x, b.y, 0, 0, 'lost'); act(e, 'dribble', c, 0, b.x, b.y, b.x + c.vx * 0.6, b.y + c.vy * 0.6, 0, hyp(c.vx, c.vy), 'beat'); } // carrier beats the tackle; small immunity
}

// V21 (advantage): the fouled player rides the challenge in the other half with nobody else near him to stop the
// attack: the referee lets play go on (the foul is counted and reported, no free kick, no card).
function advantage(e, d, c) {
  if (fx(e, c.s, c.x) < 0.55 || inOwnBox(e, d)) return false;
  for (const o of e.players) if (o.s === d.s && !o.off && o !== d && o.pos !== 'G' && hyp(o.x - c.x, o.y - c.y) < 8) return false;
  if (rnd(e) > 0.4 / refOf(e).strict) return false; // V22: a lenient referee plays more advantage
  e.m.fouls[sideKey(d.s)]++;
  event(e, 'foul', `Falta de ${d.nm} sobre ${c.nm}: o árbitro dá a lei da vantagem.`, c.s, c);
  return true;
}

function foul(e, d, c) {
  const m = e.m, side = sideKey(d.s);
  m.fouls[side]++;
  const t = e.tac[d.s];
  const inBox = Math.abs(c.x - ownGoalX(e, d.s)) < BOX_D && Math.abs(c.y - CY) < BOX_HALF;
  event(e, 'foul', `${inBox ? 'Penálti! ' : ''}Falta de ${d.nm} sobre ${c.nm}.`, c.s, c, true, 'foul'); // quiet: used by the 3D view (the player falls, caption)
  const ev0 = m.events.length;
  // V22: the referee's own readiness to book; a third foul by the same player is persistent fouling, a foul that
  // stops a break in the other half is tactical; a second yellow is not given lightly
  d.fl = (d.fl || 0) + 1;
  const brk = fx(e, c.s, c.x) > 0.5 && !e.players.some(o => o.s === d.s && !o.off && o !== d && o.pos !== 'G' && hyp(o.x - c.x, o.y - c.y) < 10);
  const card = rnd(e) < ((t.i === 'Alta' ? 0.22 : 0.17) + (inBox ? 0.08 : 0) + (d.fl >= 3 ? 0.12 : 0) + (brk ? 0.2 : 0)) * refOf(e).cards * (d.yc ? 0.55 : 1);
  e.stop[e.half - 1] += 5;
  if (rnd(e) < 0.004 * refOf(e).cards) sendOff(e, d, `Cartão vermelho direto para ${d.nm}! Falta grave sobre ${c.nm}.`);
  else if (card) {
    d.yc++;
    if (d.yc >= 2) sendOff(e, d, `Segundo amarelo para ${d.nm} — expulso!`);
    else { e.stop[e.half - 1] += 20; event(e, 'card', `Cartão amarelo para ${d.nm} (falta sobre ${c.nm}).`, d.s, d, false, 'card'); }
  }
  if (rnd(e) < 0.035 && !c.inj) e.pendingInjury = e.players.indexOf(c);
  // V21: who fouled whom and whether a card came out (index of the two players, tick of the foul)
  const booked = m.events.slice(ev0).some(v => v.type === 'card' || v.type === 'red');
  c.vx = c.vy = 0; d.vx = d.vy = 0;
  setRestart(e, inBox ? 'penalty' : 'freekick', c.s, c.x, c.y, { foul: { d: e.players.indexOf(d), c: e.players.indexOf(c), t: e.tick, card: booked } });
  if (inBox) event(e, 'penalty-award', `Penálti para o ${e.teamNames[c.s]}! Falta de ${d.nm} sobre ${c.nm}.`, c.s, c, true);
}

const REF_DEFAULT = { strict: 1, cards: 1 };
function refOf(e) { if (!e.stop) { e.stop = [0, 0]; e.addT = [null, null]; e.gs = [0, 0]; } return e.ref || REF_DEFAULT; } // matches saved before V22

function sendOff(e, p, text) {
  e.stop[e.half - 1] += 30;
  p.off = true; p.vx = p.vy = 0; p.offT = e.tick; // V21: still drawn for a moment (see frame): the red card is shown to someone
  event(e, 'red', text, p.s, p, false, 'red');
  if (e.ball.own === e.players.indexOf(p)) e.ball.own = -1;
}

// ---------------------------------------------------------------- events
function sideKey(s) { return s === 0 ? 'home' : 'away'; }
function minuteLabel(e) { const base = e.half === 1 ? 0 : 45; return Math.min(base + 45, Math.floor((e.clock - (e.half === 1 ? 0 : 2700)) / 60) + base + 1); }
function event(e, type, text, s, p, quiet, res) {
  const m = e.m;
  // tick = exact engine moment, so the browser shows commentary when the pitch reaches that moment
  m.events.push({ minute: minuteLabel(e), tick: e.tick, type, text, side: s === undefined ? undefined : sideKey(s), playerId: p?.id || null, quiet: !!quiet, res: res || (type === 'goal' ? 'goal' : undefined) });
  if (m.events.length > 80) m.events.shift();
}

// ---------------------------------------------------------------- main tick
function tick(e, m) {
  if (e.m !== m) Object.defineProperty(e, 'm', { value: m, writable: true, enumerable: false, configurable: true });
  e.tick++;
  const b = e.ball;
  // ---------- clock
  e.clock += DT * CLOCK;
  if (e.celebrate > 0) e.celebrate--;
  const ref = refOf(e);
  if (e.tick === 1 && e.ref) event(e, 'whistle', ref.strict > 1.15 ? 'O árbitro de hoje é rigoroso: apita ao mínimo contacto.' : ref.strict < 0.87 ? 'O árbitro de hoje gosta de deixar jogar.' : 'O árbitro de hoje tem um critério equilibrado.');
  gameState(e, m);
  { // V22 added time: announced when the 45 / 90 minutes are up, from the stoppages of the half
    const h = e.half - 1;
    if (e.addT[h] === null && e.clock >= (h ? 5400 : 2700)) {
      const n = clamp(Math.round(((h ? 60 : 25) + e.stop[h]) / 60), 1, h ? 7 : 4);
      e.addT[h] = n; event(e, 'whistle', `O árbitro dá mais ${n} minuto${n > 1 ? 's' : ''} de compensação.`);
    }
  }

  // ---------- dead ball handling
  stepGhost(e);
  if (e.restart) {
    const r = e.restart;
    if (r.taker < 0 || !live(e.players[r.taker])) { const tk = chooseTaker(e); r.taker = tk ? e.players.indexOf(tk) : -1; }
    const taker = e.players[r.taker];
    r.wait--;
    // V23: after a goal the ball stayed in the net until the very tick of the kick-off, 50 m away: it is back on the spot ~2 s before
    if (r.type === 'kickoff' && r.wait === 20 && Math.abs(b.x - r.x) > 1) { e.ghost = null; b.x = r.x; b.y = r.y; b.z = 0; b.vx = b.vy = b.vz = 0; b.own = -1; }
    if (taker) {
      const sx = r.tk ? r.tk.x : r.x - (r.type === 'corner' ? 0 : dirOf(e, taker.s) * 0.6), sy = r.tk ? r.tk.y : r.y;
      // V21: a fouled taker gets up first; nobody sprints to a free kick that waits for the wall
      if (r.foul && r.taker === r.foul.c && e.tick - r.foul.t < FK_DOWN) taker.vx = taker.vy = 0;
      else moveTo(e, taker, sx, sy, r.wall ? 0.75 : 1);
      // V18: throw-ins and corners have a set moment — the taker gets there, stops, picks his target — before the ball
      // is played (the 3D shows him at the flag / on the line instead of the ball already being in the box)
      const there = hyp(taker.x - sx, taker.y - sy) < 1.2;
      r.held = there ? (r.held || 0) + 1 : 0;
      const HOLD = { throw: 22, corner: 20, freekick: r.wall ? 24 : 16, goalkick: GK_LOOK }[r.type] || 0;
      // V21: the kick waits for the wall (up to ~6 s more), then for a still moment with everybody in place
      let ready = !r.wall || r.wait < -60 || (wallSet(e, r) ? (r.set = (r.set || 0) + 1) : (r.set = 0)) >= 10;
      // ...and for the opponents to be 9.15 m away (the referee does not wait for ever: ~4 s)
      if (ready && r.type === 'freekick' && r.wait <= 0 && r.wait > -40) ready = !e.players.some(q => q.s !== r.side && !q.off && q.pos !== 'G' && hyp(q.x - r.x, q.y - r.y) < FK_DIST - 0.15);
      if (r.wait <= 0 && e.celebrate <= 0 && there && r.held >= HOLD && ready) takeRestart(e, taker);
      // V21: never from a distance — corners used to be "taken" with the taker still 12–32 m away once the patience ran out.
      // Out of patience he takes it as soon as he is there; only after ~14 s is he put on the ball
      else if (r.wait < -25 - HOLD - (r.wall ? 60 : 0)) {
        // V23: late or not, he stops and looks up first (a taker with a long way to the flag used to hit it on the run)
        if (there) { if (r.held >= Math.min(HOLD, 9)) takeRestart(e, taker); }
        else if (r.wait < -140) { taker.x = sx; taker.y = sy; taker.vx = taker.vy = 0; takeRestart(e, taker); }
      }
    }
  }

  // ---------- possession bookkeeping
  const carrier = b.own >= 0 ? e.players[b.own] : null;
  if (carrier && carrier.off) b.own = -1;
  const possSide = carrier ? carrier.s : e.flight ? e.flight.side : b.last;
  // V16: when the ball changes hands everybody reacts for a few seconds (transition); otherwise players far from it save their legs
  if (possSide !== e.possPrev) { e.possPrev = possSide; e.possAt = e.tick; }
  const transition = e.tick - (e.possAt || 0) < 30;
  e.poss = possSide;
  if (!e.restart) e.ticksPoss[possSide]++;

  // ---------- targets for everyone
  const ballF = [fx(e, 0, b.x), fx(e, 1, b.x)], ballFY = [fy(e, 0, b.y), fy(e, 1, b.y)];
  const offL = [offsideLine(e, 0), offsideLine(e, 1)];
  // chasers for loose balls (one per team; keeper if the ball is in his area)
  const chaser = [-1, -1], chase = [null, null];
  if (!carrier && !e.restart && !e.shot && (!e.flight || e.flight.kind === 'cross-loose' || e.flight.kind === 'clear' || e.flight.t > 8)) {
    // V24: both sides attack a loose or cleared ball where it can be won first, not where it is now (they ran after it and
    // a clearance rolled for four seconds with nobody near it)
    const path = ballPath(b), px = b.x + b.vx * 0.35, py = b.y + b.vy * 0.35;
    for (const s of [0, 1]) {
      let best = -1, bt = 1e9;
      e.players.forEach((p, i) => {
        if (p.s !== s || p.off || p.down > e.tick) return;
        if (p.pos === 'G' && !(Math.abs(px - ownGoalX(e, s)) < BOX_D && Math.abs(py - CY) < BOX_HALF)) return;
        const v = maxSpeed(p); let k = 0;
        while (k < path.length - 1 && (path[k].z > 2.2 || hyp(p.x - path[k].x, p.y - path[k].y) - 1 > v * path[k].t)) k++;
        const q = path[k], tt = Math.max(q.t, hyp(p.x - q.x, p.y - q.y) / v);
        if (tt < bt) { bt = tt; best = i; chase[s] = q; }
      });
      chaser[s] = best;
    }
  }
  // the defending side attacks the landing point of passes and crosses
  let interceptor = -1;
  if (e.flight && !e.restart && e.flight.kind !== 'clear' && !e.flight.beat) {
    const f = e.flight, ds = other(f.side);
    let bt = 1e9;
    e.players.forEach((p, i) => {
      if (p.s !== ds || p.off) return;
      if (p.pos === 'G' && (f.kind === 'cross' || !(Math.abs(f.tx - ownGoalX(e, ds)) < 7 && Math.abs(f.ty - CY) < 10))) return;
      const tt = hyp(p.x - f.tx, p.y - f.ty) / maxSpeed(p);
      if (tt < bt) { bt = tt; interceptor = i; }
    });
    if (bt > 1.4) interceptor = -1;
  }
  // V25: the forwards and the runners who were onside follow the shot in, and stay there for the rebound
  const follow = e.reb && !e.restart && e.tick - e.reb.t < FOLLOW_T && (e.shot || !carrier) ? e.reb : null;
  // pressers against the carrier
  const pressers = new Set();
  if (carrier && !e.restart) {
    const ds = other(carrier.s), t = e.tac[ds];
    const cf = fx(e, ds, carrier.x); // carrier position in the defending side's frame (0 = own goal)
    // V15: low intensity still closes the ball down with one player everywhere (two near its own goal)
    let n = t.i === 'Alta' ? (cf > 0.45 ? 3 : 2) : t.i === 'Baixa' ? (cf < 0.4 ? 2 : 1) : (cf < 0.45 ? 2 : 1);
    if (e.gs[ds] > 0.5 && n < 3) n++; // V22: chasing the game late, or a man up: one more man closes the ball down
    if (carrier.pos === 'G' && inOwnBox(e, carrier)) n = 0; // a keeper holding the ball is not challenged
    const cand = [];
    // V17: hysteresis: a player already pressing keeps the job unless a team-mate is clearly (2 m)
    // closer, so the pressing player does not flip between two team-mates every tick (jitter).
    e.players.forEach((p, i) => { if (p.s === ds && !p.off && p.pos !== 'G') cand.push({ i, d: hyp(p.x - carrier.x, p.y - carrier.y) - (e.pressPrev?.[ds]?.includes(i) ? 2 : 0) }); });
    cand.sort((a, c) => a.d - c.d);
    cand.slice(0, n).forEach(o => pressers.add(o.i));
    (e.pressPrev || (e.pressPrev = [[], []]))[ds] = cand.slice(0, n).map(o => o.i);
  }
  // marking assignments for the defending team
  const marks = new Map();
  if (carrier && !e.restart) {
    const ds = other(carrier.s);
    const attackers = e.players.filter(p => p.s === carrier.s && !p.off && p !== carrier && p.pos !== 'G');
    const taken = new Set();
    // man-markers first: they follow their target wherever he goes
    e.players.forEach((p, i) => {
      if (p.s !== ds || p.off || !p.markId || pressers.has(i)) return;
      const tgt = attackers.find(a => a.id === p.markId);
      if (tgt) { taken.add(tgt); marks.set(i, tgt); p.manMark = true; } else p.manMark = false;
    });
    const defenders = e.players.map((p, i) => ({ p, i })).filter(o => o.p.s === ds && !o.p.off && o.p.pos !== 'G' && !pressers.has(o.i) && !marks.has(o.i));
    // V17: zonal marking, most dangerous attacker first. Attackers are taken in order of how close they
    // are to our goal and each one is picked up by the free defender whose zone (shape spot) is nearest.
    // A defender keeps the man he already had while that man stays in reach (hysteresis: no swapping of
    // marks every tick, which made defenders zig-zag). Before, each defender grabbed the nearest attacker
    // in list order, so the forward in the box was often left free while a defender marked a midfielder.
    const spot = new Map(defenders.map(o => [o.i, shapeTarget(e, o.p, ballF[ds], ballFY[ds], false, offL[ds])]));
    const og = ownGoalX(e, ds), free = new Set(defenders.map(o => o.i));
    const danger = attackers.filter(a => !taken.has(a)).sort((a, c) => hyp(a.x - og, a.y - CY) - hyp(c.x - og, c.y - CY));
    for (const a of danger) {
      const deep = fx(e, ds, a.x) < 0.36; // in our defensive third every runner is picked up
      let best = -1, bd = deep ? 12.5 : 9.5;
      const aF = fx(e, ds, a.x);
      for (const i of free) {
        const p = e.players[i], st = spot.get(i);
        // distance from the defender's zone, measured half from his spot and half from where he is now
        let d = hyp(a.x - (st.x + p.x) / 2, a.y - (st.y + p.y) / 2);
        // a man in our third is picked up by a defender who is goal-side of him, not by a midfielder
        // he has already run past (that one could only chase him from behind)
        const behind = fx(e, ds, p.x) > aF + 0.02;
        if (deep && behind) d += 5;
        if (p.mk === a.id && !(deep && behind)) d -= 3;
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) { free.delete(best); taken.add(a); marks.set(best, a); }
    }
    for (const o of defenders) o.p.mk = marks.get(o.i)?.id ?? null;
  }

  const carrierPres = carrier && !e.restart ? pressureOn(e, carrier) : 1;
  // V17: the two midfielders closest to the carrier are his supporting options (see the off-ball code)
  const supporters = new Set();
  if (carrier && !e.restart) e.players.map((p, i) => ({ p, i, d: hyp(p.x - carrier.x, p.y - carrier.y) }))
    .filter(o => o.p.s === carrier.s && !o.p.off && o.p !== carrier && o.p.pos === 'M' && o.p.role !== 'WB' && o.d < 36)
    .sort((a, c) => a.d - c.d).slice(0, 2).forEach(o => supporters.add(o.i));
  e.players.forEach((p, i) => {
    if (p.off) { p.vx = p.vy = 0; return; }
    if (p.cd > 0) p.cd--; if (p.tk > 0) p.tk--; if (p.run > 0) p.run--;
    if (e.restart && e.restart.taker === i) { /* already moved */ }
    else if (b.own === i) { /* carrier handled below */ }
    else if (e.restart) {
      const r = e.restart, fk = r.type === 'freekick', fl = r.foul, since = fl ? e.tick - fl.t : 99;
      const rp = restartPositions(e, p, r, i);
      // V21: after a foul the fouled player stays down for a moment and the fouler stands (longer when he is booked)
      if (fl && ((i === fl.c && since < FK_DOWN) || (i === fl.d && since < (fl.card ? FK_BOOKED : FK_STAND)))) { p.vx = p.vy = 0; }
      else if (p.pos === 'G' && !rp && r.type !== 'goalkick') keeperMove(e, p, 0.6);
      else if (rp) {
        // V21: nobody of the defending side cuts across the 9.15 m circle on his way (a wall man stands on its edge)
        const t = rp.wall ? (hyp(p.x - rp.x, p.y - rp.y) > 1.5 ? roundBall(r, p, rp, 0.4) : rp) : fk && p.s !== r.side && p.pos !== 'G' ? roundBall(r, p, rp) : rp;
        moveTo(e, p, t.x, t.y, rp.wall ? 1 : 0.8);
      } else if (p.pos === 'G') keeperMove(e, p, 0.6);
      else {
        let st = shapeTarget(e, p, ballF[p.s], ballFY[p.s], r.side === p.s, offL[p.s]);
        // V21: free kick: opponents retreat 9.15 m and stay there (their place in the shape is moved out of the circle)
        const out = fk && p.s !== r.side && p.pos !== 'G';
        if (out) st = roundBall(r, p, keepDistance(r, st));
        moveTo(e, p, st.x, st.y, out && hyp(p.x - r.x, p.y - r.y) < FK_DIST ? 0.9 : fl ? 0.5 : 0.6);
      }
    } else if (e.shot && p.pos === 'G' && i === e.shot.keeper) {
      // keeper reacts to the shot. V21: he sets his feet where he stands (no retreat to his line while the ball flies,
      // from where he jumped back out to the save point): a step towards a ball he will not reach, none before a
      // save — the save itself (a catch in front of him or a dive) takes him to the ball
      const sh = e.shot;
      if (sh.outcome === 'saved') moveTo(e, p, p.x, p.y, 1.6);
      else moveTo(e, p, p.x, clamp(p.y + (sh.ty > p.y ? 1.4 : -1.4), CY - GOAL_HALF - 0.5, CY + GOAL_HALF + 0.5), 1.6);
    } else if (e.flight && (e.flight.to === i || e.flight.gk === i)) {
      moveTo(e, p, e.flight.tx, e.flight.ty, 1);
    } else if (interceptor === i) {
      moveTo(e, p, e.flight.tx, e.flight.ty, 1);
    } else if (chaser[p.s] === i) {
      moveTo(e, p, chase[p.s].x, chase[p.s].y, 1);
    } else if (follow && follow.p.includes(i)) {
      const n = follow.p.indexOf(i), gx = goalX(e, p.s), d = dirOf(e, p.s);
      moveTo(e, p, gx - d * (6 + n * 3), CY + clamp((p.y - CY) * 0.7, -7, 7), 0.95);
    } else if (p.pos === 'G') {
      if (p.down > e.tick) p.vx = p.vy = 0; else keeperMove(e, p, 0.7);
    } else if (pressers.has(i) && carrier) {
      const gx = ownGoalX(e, p.s), dx = gx - carrier.x, dy = CY - carrier.y, d = hyp(dx, dy) || 1;
      moveTo(e, p, carrier.x + dx / d * 0.7, carrier.y + dy / d * 0.7, 1);
      if (!p.tk && !carrier.tk && hyp(p.x - carrier.x, p.y - carrier.y) < 1.9 && rnd(e) < (e.tac[p.s].i === 'Alta' ? 0.56 : e.tac[p.s].i === 'Baixa' ? 0.22 : 0.36) * (inOwnBox(e, p) ? 0.55 : 1) * (p.yc ? 0.8 : 1)) tackle(e, p, carrier);
    } else {
      const inPoss = possSide === p.s;
      let st = shapeTarget(e, p, ballF[p.s], ballFY[p.s], inPoss, offL[p.s]);
      const tt = e.tac[p.s];
      let urg = 0.62 + (tt.i === 'Alta' ? 0.08 : tt.i === 'Baixa' ? -0.07 : 0);
      // transition: after losing the ball, players caught upfield recover at different speeds
      if (!inPoss && fx(e, p.s, p.x) > ballF[p.s]) urg += tt.m === 'Defender' ? 0.25 : tt.m === 'Atacar' ? -0.08 : 0.1;
      let deepMark = false; // V17: marking a man in our defensive third: never slowed to a jog below
      if (!inPoss && marks.has(i)) {
        const a = marks.get(i), gx = ownGoalX(e, p.s), dx = gx - a.x, dy = CY - a.y, d = hyp(dx, dy) || 1;
        // V17: inside our defensive third a runner near the ball is marked tightly (goal-side, ~1.3 m);
        // further up the pitch the marking stays loose/zonal as before.
        // (with the ball more than 30 m away the man is only shadowed, ~60%, at a jog)
        const near = hyp(b.x - a.x, b.y - a.y) < 30, deep = !p.manMark && fx(e, p.s, a.x) < 0.33, gs = deep ? (near ? 1.3 : 1.6) : 2.1;
        let mx = a.x + dx / d * gs, my = a.y + dy / d * gs;
        let tight = p.manMark ? 0.84 : clamp(1 - Math.abs(fx(e, p.s, a.x) - fx(e, p.s, b.x)) * 1.6 + (tt.m === 'Defender' ? 0.15 : 0), 0.25, 0.92);
        if (deep) { tight = Math.max(tight, near ? 0.93 : 0.6); deepMark = near; }
        // V17: a zonal defender does not follow a man deep into midfield and break the back line: he
        // steps out at most ~6 m in front of the line (the midfield screen picks the man up there).
        // With the ball far away (> 25 m) he does not drop off either: the line holds (within ~2-3 m) and
        // the man behind it is left offside / to the keeper.
        if (p.pos === 'D' && !p.manMark) {
          const lf = fx(e, p.s, st.x), far = hyp(b.x - p.x, b.y - p.y) > 25;
          mx = wx(e, p.s, clamp(fx(e, p.s, mx), far ? lf - 0.02 : 0, lf + (far ? 0.03 : 0.055)));
        }
        st = { x: st.x * (1 - tight) + mx * tight, y: st.y * (1 - tight) + my * tight }; urg = Math.max(urg, 0.85);
      }
      let overlap = false; // V17: an overlapping full-back (or a forward retaking the last line) is not slowed to a jog below
      if (inPoss && carrier) {
        const cF = fx(e, p.s, carrier.x);
        // forward runs in behind
        const runP = (tt.m === 'Atacar' ? 0.022 : tt.m === 'Defender' ? 0.007 : 0.014) * (1 + 0.6 * e.gs[p.s]) * (p.ins?.run > 0 ? 2.2 : p.ins?.run < 0 ? 0 : 1) * (tt.pass === 'Direto' ? 1.25 : 1) * (onBreak(e, p.s) ? 2.5 : 1);
        const runner = !p.ins?.stay && (p.ins?.run > 0 || p.pos === 'A' || (tt.m !== 'Defender' && (p.role === 'W' || p.role === 'AM')) || (tt.m === 'Atacar' && (p.role === 'WB' || p.role === 'FB' || p.role === 'CM')));
        // V17: runs are timed on the last defender: the runner starts from an onside position, and only
        // when the carrier is facing play with a moment on the ball (not under heavy pressure) and is not
        // the keeper, so the run can actually be found instead of drifting offside.
        if (p.run === 0 && runner && ballF[p.s] > 0.4 && carrier.pos !== 'G' && fx(e, p.s, p.x) <= offL[p.s] + 0.015 && carrierPres < 0.75 && rnd(e) < runP) {
          p.run = 14 + Math.floor(rnd(e) * 8);
          p.rx = wx(e, p.s, clamp(offL[p.s] + 0.07, 0, 0.93)); p.ry = clamp(p.y + (CY - p.y) * 0.25 + (rnd(e) - 0.5) * 8, 4, H - 4);
        }
        if (p.run > 0) { st = { x: p.rx, y: p.ry }; urg = 1; }
        else {
          // V17: a centre-forward more than 6 m short of the last defender gets back up onto his shoulder
          // at a steady run (not a walk) to stretch the opposing line again.
          if (p.role === 'ST' && !p.ins?.stay && cF > 0.3 && offL[p.s] - fx(e, p.s, p.x) > 0.06) overlap = true;
          // V17: full-back overlap: when the wide player on his side has the ball in the opponents' half,
          // the full-back / wing-back goes round the outside of him (unless told to stay or the team is
          // defending). The full-back on the far side stays back and tucks in to keep the balance.
          const wide = carrier.role === 'W' || carrier.role === 'WM' || carrier.role === 'WB' || Math.abs(carrier.y - CY) > 20;
          const sameSide = (p.y - CY) * (carrier.y - CY) > 0;
          if ((p.role === 'FB' || p.role === 'WB') && wide && carrier.pos !== 'D' && !p.ins?.stay && tt.m !== 'Defender' && cF > 0.5 && p.en > 0.55) {
            if (sameSide) {
              const tF = Math.min(cF + 0.06, offL[p.s] - 0.01), edge = carrier.y < CY ? 3.5 : H - 3.5;
              st = { x: wx(e, p.s, Math.max(tF, fx(e, p.s, st.x))), y: Math.abs(carrier.y - CY) > 27 ? lerpN(carrier.y, CY, 0.25) : edge };
              urg = Math.max(urg, 0.85); overlap = true;
            } else st = { x: st.x, y: lerpN(st.y, CY, 0.3) };
          }
          // V17: the ball-side full-back pushing up to support (target well ahead of him) runs near the play
          if ((p.role === 'FB' || p.role === 'WB') && !overlap && fx(e, p.s, st.x) - fx(e, p.s, p.x) > 0.1 && cF > 0.55 && (p.y - CY) * (carrier.y - CY) > 0) urg = Math.max(urg, 0.62);
          // V17: support play: the two midfielders nearest the ball come to ~12-14 m of the carrier
          // (instead of ~20 m), keeping their side of the pitch, so the carrier always has a short option.
          const dc0 = hyp(st.x - carrier.x, st.y - carrier.y);
          if (supporters.has(i) && dc0 > 13 && dc0 < 36) {
            const k = 0.7, tgt = 12 / dc0;
            st = { x: lerpN(st.x, carrier.x + (st.x - carrier.x) * tgt, k), y: lerpN(st.y, carrier.y + (st.y - carrier.y) * tgt, k) };
          }
          // V17: passing angles: a team-mate within passing range whose line to the carrier is blocked by
          // an opponent slides 3.5 m sideways to the side that opens the lane (and keeps that side for a
          // while instead of flipping every tick).
          const dl = hyp(st.x - carrier.x, st.y - carrier.y);
          if (dl > 5 && dl < 30) {
            const ux = (st.x - carrier.x) / dl, uy = (st.y - carrier.y) / dl;
            const c0 = laneClear(e, carrier, st.x, st.y);
            if (c0 < 2 || p.ls) {
              // the two candidate spots, 3.5 m either side of the line to the carrier
              const xa = st.x + uy * 3.5, ya = clamp(st.y - ux * 3.5, 1, H - 1), xb = st.x - uy * 3.5, yb = clamp(st.y + ux * 3.5, 1, H - 1);
              const va = laneClear(e, carrier, xa, ya) + (p.ls === -1 ? 0.8 : 0), vb = laneClear(e, carrier, xb, yb) + (p.ls === 1 ? 0.8 : 0);
              const sg = va > vb ? -1 : 1, bv = Math.max(va, vb);
              if (bv > c0 + 0.5 || (p.ls && sg === p.ls && c0 < 3)) { st = sg < 0 ? { x: xa, y: ya } : { x: xb, y: yb }; p.ls = sg; } else p.ls = 0;
            }
          } else p.ls = 0;
        }
        // make space: avoid standing on top of the carrier
        const dc = hyp(p.x - carrier.x, p.y - carrier.y);
        if (dc < 7) { st = { x: st.x + (p.x - carrier.x) * 0.8, y: st.y + (p.y - carrier.y) * 0.8 }; }
      }
      // V17: near the ball only the men marking someone go flat out; the others close the space at a
      // run (before, every defender within 12 m sprinted: 38% of near-ball time was spent sprinting).
      if (!inPoss && hyp(p.x - b.x, p.y - b.y) < 12) urg = marks.has(i) ? 0.92 : Math.max(urg, 0.78);
      // V16: far from the ball (and not on a run, not in a transition) players jog or walk into position instead of running
      // (V17: an overlapping full-back, a forward retaking the line or a man marking in our third keeps a steady run)
      if (!transition && p.run === 0 && !(p.manMark && !inPoss)) {
        const db = hyp(p.x - b.x, p.y - b.y);
        // V17: the back line moves as one unit: a defender far from the ball is slowed less than other
        // players (that made the far full-back lag a few metres behind when the line stepped up).
        // (only with the ball in our half: with the ball far upfield the defenders may still jog back)
        const lineMan = p.pos === 'D' && !inPoss && !marks.has(i) && ballF[p.s] < 0.5;
        // A defender more than 4 m off the line (e.g. a full-back back from an attack) runs to rejoin it.
        const awayFromLine = lineMan && hyp(st.x - p.x, st.y - p.y) > 4;
        if (db > 18) urg = Math.min(urg, overlap || deepMark ? 0.58 : awayFromLine ? 0.58 : lerpN(0.62, lineMan ? 0.5 : 0.4, Math.min(1, (db - 18) / 14)));
      }
      // V17: after losing the ball the players far from it recover at a strong run, not a flat sprint
      // (only those near the ball or behind it need to sprint back).
      if (transition && !inPoss && p.run === 0 && hyp(p.x - b.x, p.y - b.y) > 30) urg = Math.min(urg, p.pos === 'A' ? 0.62 : 0.74);
      // the opposing keeper has the ball: get out of his box and let him play it
      if (!inPoss && carrier && carrier.pos === 'G' && inOwnBox(e, carrier)) {
        const gx = ownGoalX(e, carrier.s), out = gx > W / 2 ? -1 : 1;
        if (Math.abs(st.x - gx) < BOX_D + 3 && Math.abs(st.y - CY) < BOX_HALF + 2) st = { x: gx + out * (BOX_D + 3), y: st.y };
        urg = Math.max(urg, 0.7);
      }
      // V17: smooth movement. The positional target is low-pass filtered (~0.4 s near the ball, ~1 s far
      // from it) so that small target changes (ball rolling, marks/lane updates) do not make a player
      // zig-zag or stop-start. Runs in behind, marking a moving man (no lag allowed there) and big target
      // jumps (> 12 m, e.g. a new phase of play) are followed directly.
      if (!inPoss) p.ls = 0;
      if (p.run > 0 || (!inPoss && marks.has(i)) || p.gt !== e.tick - 1 || hyp(st.x - p.gx, st.y - p.gy) > 12) { p.gx = st.x; p.gy = st.y; }
      else { const db = hyp(p.x - b.x, p.y - b.y), k = transition || db < 15 || (p.pos === 'D' && !inPoss) ? 0.25 : db > 28 ? 0.1 : 0.17; p.gx += (st.x - p.gx) * k; p.gy += (st.y - p.gy) * k; }
      p.gt = e.tick;
      // far from the play there is no need for explosive starts/stops: gentler acceleration (5 m/s²)
      moveTo(e, p, p.gx, p.gy, urg, !transition && p.run === 0 && !overlap && !(p.pos === 'D' && !inPoss) && hyp(p.x - b.x, p.y - b.y) > 25 ? 5 : 8);
    }
  });

  // ---------- carrier: dribble + decision
  if (b.own >= 0 && !e.restart) {
    const p = e.players[b.own];
    const s = p.s, d = dirOf(e, s);
    // dribble direction: forward, away from opponents, back inside the pitch
    let dx = d, dy = (CY - p.y) * 0.006;
    if (fx(e, s, p.x) > 0.8) dy += (CY - p.y) * 0.03;
    for (const o of e.players) {
      if (o.s === s || o.off) continue;
      const ox = p.x - o.x, oy = p.y - o.y, dd = hyp(ox, oy);
      if (dd < 7 && dd > 0.01) { dx += ox / (dd * dd) * 3.2; dy += oy / (dd * dd) * 3.2; }
    }
    if (p.y < 1.5) dy += 0.6; if (p.y > H - 1.5) dy -= 0.6;
    const n = hyp(dx, dy) || 1;
    const sp = p.pos === 'G' ? 0 : onBreak(e, s) ? 1 : 0.9;
    moveTo(e, p, p.x + dx / n * 6, p.y + dy / n * 6, sp);
    if (p.cd <= 0 || (pressureOn(e, p) > 0.8 && p.cd > 1 && !(e.tick < p.holdTill) && rnd(e) < 0.4)) execute(e, p, decide(e, p));
  }

  // ---------- integrate player positions
  for (const p of e.players) {
    if (p.off) continue;
    p.x = clamp(p.x + p.vx * DT, -2, W + 2); p.y = clamp(p.y + p.vy * DT, -2, H + 2);
  }
  // bodies do not go through each other: players closer than ~0.9 m are pushed apart
  const wl = e.restart?.wall; // V21: the men of a wall stand shoulder to shoulder
  for (let i = 0; i < e.players.length; i++) {
    const p = e.players[i]; if (p.off) continue;
    for (let j = i + 1; j < e.players.length; j++) {
      const q = e.players[j], dx = q.x - p.x; if (dx >= 0.9 || dx <= -0.9 || q.off) continue; // V25: most pairs are far apart
      const dy = q.y - p.y, d = hyp(dx, dy);
      if (d >= 0.9) continue;
      if (wl && d >= 0.6 && wl.some(w => w.i === i) && wl.some(w => w.i === j)) continue;
      const nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0, push = (0.9 - d) / 2;
      // the player with the ball holds his line a little better
      const kp = b.own === i ? 0.4 : b.own === j ? 1.6 : 1;
      p.x -= nx * push * kp; p.y -= ny * push * kp; q.x += nx * push * (2 - kp); q.y += ny * push * (2 - kp);
    }
  }
  const en = [0, 0, 0, 0];
  for (const p of e.players) {
    if (p.off) continue;
    if (p.pos !== 'G') { en[p.s] += p.en; en[2 + p.s]++; }
    const sp = hyp(p.vx, p.vy);
    const ti = (e.tac[p.s].i === 'Alta' ? 1.8 : e.tac[p.s].i === 'Baixa' ? 0.65 : 1) * (e.tac[p.s].tempo === 'Rápido' ? 1.12 : e.tac[p.s].tempo === 'Lento' ? 0.92 : 1);
    p.en = clamp(p.en - DT * (CLOCK / 12) * (0.00022 + 0.00112 * (sp / 8) * (sp / 8)) * ti * (1.25 - 0.45 * p.a.sk), 0.25, 1);
  }
  e.fat = [en[2] ? en[0] / en[2] : 1, en[3] ? en[1] / en[3] : 1]; // V22: average energy of each side's outfield players

  // ---------- ball physics
  if (b.own >= 0) {
    const p = e.players[b.own], sp = hyp(p.vx, p.vy) || 1;
    // FIX (goal not given): a player on the ball (mostly a keeper backing off after a catch) could carry it over a
    // goal line between the posts, into the net on screen, with nothing happening. Keep a carrier in front of the line there.
    if (Math.abs(p.y - CY) < GOAL_HALF + 1) p.x = clamp(p.x, 0.6, W - 0.6);
    b.x = p.x + p.vx / sp * 0.55; b.y = p.y + p.vy / sp * 0.55; b.z = 0; b.vx = p.vx; b.vy = p.vy;
    // FIX: the "carried over a line" check below only ran on the tick the ball was won, so a player could keep
    // dribbling behind the goal line (and shoot from there along the net). Check it on every carrying tick too.
    if (!e.restart && !e.shot) carriedOut(e);
  } else if (!e.restart) {
    const bx0 = b.x, by0 = b.y;
    b.x += b.vx * DT; b.y += b.vy * DT;
    if (b.z > 0 || b.vz > 0) {
      b.vz -= GRAV * DT; b.z += b.vz * DT;
      if (b.z <= 0) { b.z = 0; b.vz = Math.abs(b.vz) > 2.5 ? -b.vz * 0.4 : 0; b.vx *= 0.75; b.vy *= 0.75; }
    } else {
      const v = hyp(b.vx, b.vy);
      if (v > 0) { const nv = Math.max(0, v - ROLL * DT); b.vx *= nv / v; b.vy *= nv / v; }
    }
    if (e.flight) e.flight.t++;
    if (e.flight && e.flight.bk != null && (e.flight.t + 0.5) * DT >= e.flight.bd) blockCross(e);
    else if (e.flight && e.flight.kind === 'cross' && e.flight.t >= e.flight.T) aerialDuel(e);
    if (e.shot) resolveShot(e);
    // V17: the aerial duel may already have put the ball out (corner): then nobody plays it. V23: or given it to somebody (the
    // keeper claiming a cross): it was won again in the same tick, which wiped his hold, and the ball left his hands at once
    else if (!e.restart && b.own < 0) {
      // control / interception
      let best = -1, bd = 1e9;
      // FIX (goal not given): a ball that has already crossed a goal line is out of play (a goal between the posts):
      // nobody may control it any more, else a keeper within reach "caught" it behind his line and no goal was given.
      // V17: the same for a ball over a touchline — it is dead and nobody should be blamed for the restart
      const overLine = b.x < 0 || b.x > W || b.y < 0 || b.y > H;
      e.players.forEach((p, i) => {
        if (overLine || p.off || p.down > e.tick || (i === b.lastP && e.lock > e.tick) || (e.flight && e.flight.from === i && e.flight.t < 4)) return;
        const d = hyp(p.x - b.x, p.y - b.y), reach = p.pos === 'G' && inOwnBox(e, p) ? 1.6 : 1.05;
        const headH = b.z > 1.0 && b.z < 2.6;
        if (d > reach || b.z > (p.pos === 'G' && inOwnBox(e, p) ? 2.7 : 2.6)) return;
        let pr = 1;
        const v = hyp(b.vx, b.vy);
        const air = e.flight && e.flight.lofted && e.flight.kind !== 'cross'; // V22: a long ball is a duel when a marker is there
        if (e.flight && e.flight.side !== p.s) pr = (0.2 + 0.45 * p.a.def) * clamp(1.45 - v / 22, 0.3, 1) * (headH ? 0.75 : 1) * (air ? 1.7 : 1);
        else if (e.flight && e.flight.to !== i) pr = 0.6;
        else if (air && nearestOpp(e, p).d < 1.6) pr = 0.6;
        if (p.pos === 'G' && inOwnBox(e, p) && e.flight && e.flight.side !== p.s) pr = 0.55 + 0.4 * p.a.kee;
        if (rnd(e) < pr && d < bd) { bd = d; best = i; }
      });
      if (best >= 0) {
        const p = e.players[best];
        const f = e.flight;
        const header = b.z > 1.0 && f && f.kind === 'cross' && f.side === p.s && Math.abs(p.x - goalX(e, p.s)) < BOX_D + 1;
        const defHeader = b.z > 1.0 && f && f.side !== p.s && p.pos !== 'G';
        const fr = contactFrac(e, p, bx0, by0, p.pos === 'G' && inOwnBox(e, p) ? 1.6 : 1.05), cx = b.x, cy = b.y, cz = b.z;
        const opp = !!(f && f.side !== p.s);
        if (defHeader && inOwnBox(e, p) && rnd(e) < 0.42) { b.x = p.x; b.y = p.y; cornerOff(e, other(p.s), ownGoalX(e, p.s), p.y); actOut(e, 'header', p, fr, cx, cy, cz, 'corner'); }
        else if (defHeader) { // defensive header / clearance
          const d = dirOf(e, p.s); b.vx = d * (8 + rnd(e) * 8); b.vy = (rnd(e) - 0.5) * 12; b.vz = 4; b.last = p.s; b.lastP = best; e.touch = 'site9'; e.lock = e.tick + LOCK_T; e.flight = null;
          act(e, 'header', p, fr, cx, cy, cx + b.vx * 0.9, cy + b.vy * 0.9, apexOf(cz, 4), hyp(b.vx, b.vy), 'clear');
        } else if (opp && p.pos !== 'G' && fx(e, p.s, p.x) < 0.13 && pressureOn(e, p) > 0.3 && rnd(e) < 0.2) { b.last = p.s; b.lastP = best; cornerOff(e, other(p.s), ownGoalX(e, p.s), p.y); actOut(e, 'block', p, fr, cx, cy, cz, 'corner');   // V24: hurried in front of goal, he puts it behind
        } else if (header) { gainControl(e, p, 'header'); p.wasHeader = true; e._actF = fr; shoot(e, p, false); e._actF = undefined; }
        else {
          const v = hyp(b.vx, b.vy), pres = pressureOn(e, p);
          const miss = p.pos === 'G' ? 0.02 : clamp((v - 9) / 40 + pres * 0.12, 0, 0.4) * (1.25 - p.a.sk) * (b.z > 0.6 ? 1.4 : 1);
          if (rnd(e) < miss) { // heavy first touch: ball bounces away
            let ang = Math.atan2(b.vy, b.vx) + (rnd(e) - 0.5) * 2.2; const sp = 3 + rnd(e) * 4;
            if (inOwnBox(e, p)) ang = (ownGoalX(e, p.s) > W / 2 ? Math.PI : 0) + (rnd(e) - 0.5) * 2.4; // never back into his own net
            b.vx = Math.cos(ang) * sp; b.vy = Math.sin(ang) * sp; b.vz = 0; b.last = p.s; b.lastP = best; e.touch = 'site10'; e.flight = null; dbg(e, 'miscontrol');
            act(e, opp ? 'int' : 'ctrl', p, fr, cx, cy, cx + b.vx * 0.6, cy + b.vy * 0.6, cz, sp, 'heavy');
          } else { act(e, opp ? 'int' : 'ctrl', p, fr, cx, cy, p.x, p.y, cz, v, p.pos === 'G' && opp ? 'gk' : 0); gainControl(e, p); if (p.pos === 'G' && opp && inOwnBox(e, p)) keeperHold(e, p, 0); }
        }
      }
    }
    // out of play
    if (!e.restart && !e.shot && e.ball.own < 0) checkOut(e);
    else if (!e.restart && !e.shot && e.ball.own >= 0) {
      carriedOut(e);
    }
  }

  // ---------- pending injury: reported to the live layer
  if (e.pendingInjury !== undefined && e.pendingInjury !== null) {
    const p = e.players[e.pendingInjury]; e.pendingInjury = null;
    if (p && !p.off) { p.inj = true; e.injuryNow = p.id; refOf(e); e.stop[e.half - 1] += 60; }
  }

  if (e.dbg) { if (e.restart) dbg(e, 't_dead'); else { dbg(e, 't_live'); const cf = carrier ? fx(e, carrier.s, b.x) : -1; if (cf > 0.66) { dbg(e, 't_f3'); dbg(e, 's' + carrier.s + '_f3'); } if (cf > 0.84 && Math.abs(b.y - CY) < BOX_HALF) { dbg(e, 't_box'); dbg(e, 's' + carrier.s + '_box'); } if (!carrier && !e.flight) dbg(e, 't_loose'); if (e.flight) dbg(e, 't_flight'); } if (e.restart) dbg(e, 'rs_' + e.restart.type, 1 / 10); }
  // ---------- stats sampled per tick
  const col = clamp(Math.floor((e.half === 1 ? b.x : W - b.x) / W * 12), 0, 11), row = clamp(Math.floor((e.half === 1 ? b.y : H - b.y) / H * 8), 0, 7);
  m.heatmap[row * 12 + col]++;
  const tot = e.ticksPoss[0] + e.ticksPoss[1];
  if (tot) { m.possession.home = Math.round(e.ticksPoss[0] / tot * 100); m.possession.away = 100 - m.possession.home; }
}

// V15: a player running with the ball over a line has taken it out of play
// V22 game state: what the score and the clock ask of each side in the last half hour (e.gs[s], -1..1). A side that
// is losing pushes on (block higher, quicker and riskier play, more runs), a side that is winning sits a little
// deeper and takes its time; level late on, the clearly better eleven goes for it, and in a cup tie the weaker one
// settles for penalties. A side with fewer men on the pitch drops deeper. Tactics still set the base behaviour.
function gameState(e, m) {
  const late = clamp((e.clock / 60 - 60) / 20, 0, 1), n = [0, 0];
  for (const p of e.players) if (!p.off) n[p.s]++;
  for (const s of [0, 1]) {
    const diff = s === 0 ? m.hg - m.ag : m.ag - m.hg, k = strK(e, s);
    let g = diff < 0 ? late * (diff <= -3 ? 0.35 : 1) : diff > 0 ? -late * (diff === 1 ? 0.7 : 0.4) : k > 1.04 ? 0.4 * late : m.cup && k < 0.96 ? -0.4 * late : 0;
    g -= 0.35 * clamp(n[other(s)] - n[s], -1, 2);
    e.gs[s] = clamp(g, -1, 1);
  }
}

function carriedOut(e) {
  const b = e.ball;
  if (b.y < -0.4 || b.y > H + 0.4 || ((b.x < -0.4 || b.x > W + 0.4) && Math.abs(b.y - CY) > GOAL_HALF)) {
    const p = e.players[b.own]; b.last = p.s; b.lastP = b.own; b.own = -1; checkOut(e);
  }
}
function inOwnBox(e, p) { return Math.abs(p.x - ownGoalX(e, p.s)) < BOX_D && Math.abs(p.y - CY) < BOX_HALF; }

function checkOut(e) {
  const b = e.ball;
  if (b.y < 0 || b.y > H) { setRestart(e, 'throw', other(b.last), b.x, b.y); return; }
  if (b.x < 0 || b.x > W) {
    const goalEnd = b.x > W ? W : 0;
    // which team attacks this end?
    const attacker = goalX(e, 0) === goalEnd ? 0 : 1;
    if (Math.abs(b.y - CY) < GOAL_HALF && b.z < GOAL_H) {
      const lp = e.players[b.lastP];
      if (lp && lp.s !== attacker) { dbg(e, 'og_' + e.touch + '_' + (e.flight ? e.flight.kind : 'nf')); scoreGoal(e, attacker, lp, false, false, true); }
      else if (lp) scoreGoal(e, attacker, lp, false, false, false);
      return;
    }
    if (b.last === attacker) setRestart(e, 'goalkick', other(attacker));
    else setRestart(e, 'corner', attacker, goalEnd, b.y);
  }
}

// ---------------------------------------------------------------- live-layer API
function halfTime(e) {
  e.half = 2;
  e.clock = 2700;
  e.flight = null; e.shot = null; e.celebrate = 0;
  setupKickoff(e, other(e.kickoffSide));
}

function substitute(e, side, outId, pl) {
  const p = e.players.find(q => q.s === side && q.id === outId);
  if (!p) return;
  const fresh = makePlayer(e, side, { k: p.k, pos: p.pos, role: p.role, x: p.sx, y: p.sy }, pl, e.nextNum[side]++);
  fresh.x = W / 2 + (side === 0 ? -3 : 3); fresh.y = e.half === 1 ? -1 : -1; fresh.yc = 0;
  const idx = e.players.indexOf(p);
  if (e.ball.own === idx) e.ball.own = -1;
  e.players[idx] = fresh; refOf(e); e.stop[e.half - 1] += 30;
}

function setTactics(e, side, a, b) {
  const cur = e.tac[side] || { ...TAC_DEFAULT };
  if (a && typeof a === 'object') e.tac[side] = { ...cur, ...a, setp: { ...cur.setp, ...(a.setp || {}) } };
  else e.tac[side] = { ...cur, m: a, i: b };
}

/** Compact frame for the browser: integers in decimetres. */
function frame(e) {
  const g = e.ghost, b = g || e.ball;
  const out = [e.tick, Math.floor(e.clock), Math.round(b.x * 10), Math.round(b.y * 10), Math.round(b.z * 10), g ? -1 : e.ball.own, e.m?.hg || 0, e.m?.ag || 0];
  for (const p of e.players) { if (p.off && !(p.offT && e.tick - p.offT < FK_SENT)) out.push(-99, -99); else out.push(Math.round(p.x * 10), Math.round(p.y * 10)); }
  return out;
}
function roster(e) { return e.players.map(p => ({ id: p.id, s: p.s, n: p.num, pos: p.pos, nm: p.nm, off: p.off, inj: p.inj, yc: p.yc })); }
function energies(e) { return Object.fromEntries(e.players.map(p => [p.id, Math.round(p.en * 100)])); }

module.exports = { ACT_FIELDS, drainActions, dangerous, MAX_EXTRA, minuteLabel, create, tick, halfTime, substitute, setTactics, frame, roster, energies, TICKS_PER_MIN, DT, CLOCK, W, H, F, baseXG };

},
"server/features.js": function (module, exports, require, __dirname, __filename) {
'use strict';
/*
 * RetroFoot '98 V13 · Funcionalidades da versão solo agora no multiplayer:
 *  - Taças (Taça Nacional com os 32 clubes e Taça da Liga com a 1.ª e 2.ª divisão), jogadas em 2D ao vivo
 *  - Carreira: reputação do treinador, despedimentos e propostas de emprego
 *  - Capitão e subcapitão (liderança dá um pequeno impulso à equipa)
 *  - Fisioterapia (recuperação física e tratamento de lesões)
 *  - Anúncios de venda (clubes da IA podem comprar; outros treinadores veem o anúncio)
 *  - Extrato financeiro por clube
 */
const core = require('./core');
const clamp = core.clamp;

// ---------------------------------------------------------------- cups
const CUPS = {
  nacional: { name: 'Taça Nacional', short: 'Taça', weeks: [3, 8, 13, 18, 23], entrants: w => w.clubs.map(c => c.id),
    prize: { 32: 350, 16: 700, 8: 1500, 4: 3000 }, winner: 9000, runnerUp: 3000 },
  liga: { name: 'Taça da Liga', short: 'Taça da Liga', weeks: [6, 11, 16, 21], entrants: w => w.clubs.filter(c => c.div <= 2).map(c => c.id),
    prize: { 16: 900, 8: 1800, 4: 3600 }, winner: 12000, runnerUp: 4200 }
};
const stageName = n => n >= 32 ? '16-avos de final' : n === 16 ? 'Oitavos de final' : n === 8 ? 'Quartos de final' : n === 4 ? 'Meias-finais' : n === 2 ? 'Final' : 'Concluída';
function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/** Weeks for the stages still to play; squeezes them in when a cup starts mid-season. */
function scheduleWeeks(preferred, stages, fromRound) {
  const left = preferred.filter(x => x > fromRound);
  if (left.length >= stages) return left.slice(0, stages);
  const out = [], start = fromRound + 1, end = 23, step = Math.max(1, Math.floor((end - start) / Math.max(1, stages)));
  for (let i = 0; i < stages; i++) out.push(Math.min(end, start + i * step));
  return out;
}
function newCup(w, key) {
  const def = CUPS[key], ids = shuffle(def.entrants(w));
  const stages = Math.round(Math.log2(ids.length));
  return { key, name: def.name, season: w.season, remaining: ids, rounds: [], champion: null, runnerUp: null, weeks: scheduleWeeks(def.weeks, stages, w.round), draw: null };
}
function ensureCups(w) {
  if (!w.cups || w.cups.season !== w.season) {
    if (w.cups) (w.cupHistory ||= []).unshift(...Object.values(w.cups.list || {}).filter(c => c.champion).map(c => ({ season: c.season, name: c.name, champion: c.champion, runnerUp: c.runnerUp })));
    if (w.cupHistory) w.cupHistory = w.cupHistory.slice(0, 20);
    w.cups = { season: w.season, list: { nacional: newCup(w, 'nacional'), liga: newCup(w, 'liga') } };
    w.cupQueue = [];
  }
  w.cupQueue ||= [];
}
function drawCup(cup) {
  const ids = shuffle(cup.remaining), pairs = [];
  for (let i = 0; i + 1 < ids.length; i += 2) pairs.push({ home: ids[i], away: ids[i + 1] });
  cup.draw = { stage: stageName(cup.remaining.length), size: cup.remaining.length, pairs };
  return cup.draw;
}
/** After a league round: queue the cup rounds scheduled for this week. */
function queueCups(w) {
  ensureCups(w);
  const played = w.round; // jornadas already played this season
  for (const cup of Object.values(w.cups.list)) {
    if (cup.champion || cup.remaining.length < 2) continue;
    const stageIdx = cup.rounds.length;
    if (cup.weeks[stageIdx] === played && !w.cupQueue.includes(cup.key)) {
      drawCup(cup); w.cupQueue.push(cup.key);
      core.log(w, `${cup.name}: sorteio dos ${cup.draw.stage} — a próxima ronda é de taça.`);
    }
  }
}
function pendingCup(w) { const k = w.cupQueue?.[0]; return k ? w.cups?.list?.[k] : null; }
/** Called by live.openRound when the next round is a cup round. */
function cupFixtures(w) { const cup = pendingCup(w); if (!cup) return null; if (!cup.draw) drawCup(cup); return { cup, pairs: cup.draw.pairs }; }

function finishCupRound(w, outcomes) {
  const cup = pendingCup(w), def = CUPS[cup.key];
  const games = [];
  const winners = [];
  for (const r of outcomes) {
    const winner = r.hg > r.ag ? r.home : r.ag > r.hg ? r.away : (r.pens && r.pens.home > r.pens.away ? r.home : r.away);
    const loser = winner === r.home ? r.away : r.home;
    games.push({ home: r.home, away: r.away, hg: r.hg, ag: r.ag, pens: r.pens || null, winner });
    winners.push(winner);
    const h = core.club(w, r.home), wc = core.club(w, winner), lc = core.club(w, loser);
    const gate = { 1: 1300, 2: 600, 3: 280, 4: 150 }[h.div] || 200;
    money(w, h, gate, `${cup.name}: bilheteira`);
    if (wc) wc.morale = clamp(wc.morale + 2, 30, 100);
    if (lc) lc.morale = clamp(lc.morale - 1, 30, 100);
    const stagePrize = def.prize[cup.remaining.length];
    if (stagePrize && wc && cup.remaining.length > 2) money(w, wc, stagePrize, `${cup.name}: apuramento (${stageName(cup.remaining.length)})`);
  }
  cup.rounds.push({ stage: stageName(cup.remaining.length), games });
  const finalRound = cup.remaining.length === 2;
  cup.remaining = winners; cup.draw = null;
  if (finalRound && winners.length === 1) {
    cup.champion = winners[0];
    const g = games[0]; cup.runnerUp = g.winner === g.home ? g.away : g.home;
    const champ = core.club(w, cup.champion), ru = core.club(w, cup.runnerUp);
    money(w, champ, def.winner, `${cup.name}: prémio de vencedor`);
    money(w, ru, def.runnerUp, `${cup.name}: prémio de finalista`);
    core.log(w, `🏆 ${champ.name} venceu a ${cup.name} ${w.season}/${String(w.season + 1).slice(-2)}!`);
    w._events?.push({ type: 'cup-win', clubId: champ.id });
    const mm = w.members.find(m => m.clubId === champ.id); if (mm) { careerEvent(w, mm, `Venceu a ${cup.name} com o ${champ.name}`); mm.rep = clamp((mm.rep ?? 55) + 8, 0, 100); (mm.trophies ||= []).push(`${cup.name} ${w.season}/${String(w.season + 1).slice(-2)}`); }
  } else core.log(w, `${cup.name}: ${stageName(games.length * 2)} concluídos. Seguem ${winners.length} equipas.`);
  w.lastCupResults = { name: cup.name, stage: stageName(games.length * 2), games };
  w.cupQueue.shift();
  w.stage = 'prepare'; w.live = null; w.deadline = null;
  for (const m of w.members) m.ready = false;
}

// ---------------------------------------------------------------- money / ledger
function money(w, t, amount, label) {
  if (!t || !amount) return;
  t.budget = Math.round(t.budget + amount);
  core.ledger(w, t, amount, label);
}

// ---------------------------------------------------------------- career
function ensureMember(m) {
  m.rep ??= 55; m.played ??= 0; m.wins ??= 0; m.draws ??= 0; m.losses ??= 0; m.streak ??= 0; m.career ||= []; m.dismissals ??= 0; m.trophies ||= [];
}
function careerEvent(w, m, text) { ensureMember(m); m.career.unshift({ season: w.season, round: w.round, text }); m.career = m.career.slice(0, 40); }
function teamStrength(t) { const xi = t.lineup.map(id => t.players.find(p => p.id === id)).filter(Boolean); const ps = xi.length === 11 ? xi : [...t.players].sort((a, b) => b.skill - a.skill).slice(0, 11); return ps.reduce((s, p) => s + p.skill, 0) / Math.max(1, ps.length); }

function afterLeagueRound(w, results, pre) {
  // reputation from the result of each human club
  for (const m of w.members) {
    if (!m.clubId) continue; ensureMember(m);
    const r = results.find(x => x.home === m.clubId || x.away === m.clubId); if (!r) continue;
    const home = r.home === m.clubId, gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
    const t = core.club(w, m.clubId), o = core.club(w, home ? r.away : r.home);
    const gap = teamStrength(t) - teamStrength(o);
    m.played++; let d;
    if (gf > ga) { m.wins++; m.streak = Math.max(1, m.streak + 1); d = 3 + (gap < -4 ? 2 : 0) + (m.streak >= 4 ? 1 : 0); }
    else if (gf === ga) { m.draws++; m.streak = 0; d = gap > 6 ? -2 : 1; }
    else { m.losses++; m.streak = Math.min(-1, m.streak - 1); d = -5 - (gap > 6 ? 2 : 0) - (m.streak <= -3 ? 2 : 0); }
    m.rep = clamp(m.rep + d, 0, 100);
    if (m.offer && m.offer.expires <= w.roundsPlayed) { careerEvent(w, m, `A proposta do ${core.club(w, m.offer.clubId)?.name} expirou`); m.offer = null; }
    // dismissal
    if (w.mode !== 'free' && m.played >= 6 && m.rep <= 18 && m.firedSeason !== w.season) {
      const options = w.clubs.filter(c => c.div === 4 && !w.members.some(x => x.clubId === c.id)).sort((a, b) => teamStrength(a) - teamStrength(b));
      if (options.length) {
        const next = options[0];
        careerEvent(w, m, `Despedido do ${t.name} pela direção`);
        core.log(w, `❌ O treinador do ${t.name} foi despedido após maus resultados e recomeça no ${next.name} (4.ª Divisão).`);
        m.clubId = next.id; m.rep = 40; m.dismissals++; m.firedSeason = w.season; m.offer = null; m.ready = false;
        careerEvent(w, m, `Contratado pelo ${next.name}`);
        continue;
      }
    }
    // job offers for successful coaches
    const rate = m.wins / Math.max(1, m.played);
    if (!m.offer && m.rep >= 78 && m.played >= 10 && rate >= 0.5 && (w.roundsPlayed - (m.lastOffer || -99)) >= 4 && Math.random() < 0.18) {
      const free = w.clubs.filter(c => c.id !== t.id && !w.members.some(x => x.clubId === c.id));
      const up = free.filter(c => c.div === Math.max(1, t.div - 1) && (t.div > 1 || teamStrength(c) > teamStrength(t) + 2)).sort((a, b) => teamStrength(b) - teamStrength(a));
      const target = up[0];
      if (target) {
        m.offer = { clubId: target.id, expires: w.roundsPlayed + 3 }; m.lastOffer = w.roundsPlayed;
        careerEvent(w, m, `Recebeu uma proposta do ${target.name} (${target.div}.ª Divisão)`);
        core.log(w, `📨 O ${target.name} quer contratar o treinador do ${t.name}.`);
      }
    }
  }
  // end of season: promotions, relegations and titles
  if (pre && pre.season !== w.season) {
    // champions from the final table (the honours entry written when the season closed), not from before round 24
    const hon = (w.honours || []).find(h => h.season === pre.season);
    const champs = hon ? Object.values(hon.champions) : [];
    for (const m of w.members) {
      if (!m.clubId) continue; ensureMember(m);
      const t = core.club(w, m.clubId), before = pre.div[m.clubId];
      if (before && t.div < before) { m.rep = clamp(m.rep + 10, 0, 100); careerEvent(w, m, `Subiu à ${t.div}.ª Divisão com o ${t.name}`); }
      if (before && t.div > before) { m.rep = clamp(m.rep - 10, 0, 100); careerEvent(w, m, `Desceu à ${t.div}.ª Divisão com o ${t.name}`); }
      if (champs.includes(m.clubId)) { m.rep = clamp(m.rep + 8, 0, 100); careerEvent(w, m, `Campeão da ${before}.ª Divisão com o ${t.name}`); m.trophies.push(`Campeão ${before}.ª Divisão ${pre.season}/${String(pre.season + 1).slice(-2)}`); }
    }
    ensureCups(w);
  }
  randomWorldEvents(w);
  aiSpending(w);
  // sale listings: AI clubs may buy listed players
  aiBuyListed(w);
  queueCups(w);
}
// Things that happen around the league, different in every game: investors, revelations, serious injuries, star wanting to leave.
// V15: AI clubs spend surplus money (works, academy, staff) instead of hoarding it, so the world does not inflate
const AI_BASE = { 1: 115000, 2: 42000, 3: 13500, 4: 4200 };
function aiSpending(w) {
  for (const c of w.clubs) {
    if (w.members.some(m => m.clubId === c.id)) continue;
    const extra = c.budget - AI_BASE[c.div] * 1.5;
    if (extra > 0) c.budget -= Math.round(extra * 0.04);
  }
}
function randomWorldEvents(w) {
  if (Math.random() > 0.45) return;
  const ai = w.clubs.filter(c => !w.members.some(m => m.clubId === c.id));
  if (!ai.length) return;
  const anyOf = a => a[Math.floor(Math.random() * a.length)];
  const t = anyOf(ai), r = Math.random();
  if (r < 0.25 && t.budget < AI_BASE[t.div]) {  // investors only come to clubs that need the money
    const cash = Math.round((t.div === 1 ? 15000 : t.div === 2 ? 6000 : t.div === 3 ? 2500 : 1000) * (0.6 + Math.random()) / 50) * 50;
    t.budget += cash;
    core.log(w, `💰 Um investidor entrou no ${t.name} e meteu ${cash.toLocaleString('pt-PT')} contos no clube. Vai ao mercado.`);
  } else if (r < 0.5) {
    const young = t.players.filter(p => p.age <= 21 && p.skill < 48);
    const p = anyOf(young.length ? young : t.players); if (!p) return;
    const jump = 3 + Math.floor(Math.random() * 4);
    p.skill = clamp(p.skill + jump, 1, 50);
    if (p.stats) for (const k of Object.keys(p.stats)) p.stats[k] = clamp(p.stats[k] + Math.round(jump * 0.8), 1, 50);
    core.log(w, `⭐ ${p.name} (${p.age} anos), do ${t.name}, está a ser a revelação da época. Os grandes já perguntam por ele.`);
  } else if (r < 0.72) {
    const p = [...t.players].sort((a, b) => b.skill - a.skill)[Math.floor(Math.random() * 3)]; if (!p || p.injury > 0) return;
    p.injury = 3 + Math.floor(Math.random() * 5);
    core.log(w, `🚑 ${p.name}, uma das figuras do ${t.name}, lesionou-se com gravidade e fica ${p.injury} jornadas de fora.`);
  } else {
    const p = [...t.players].sort((a, b) => b.skill - a.skill)[0]; if (!p || p.unhappy) return;
    p.unhappy = true;
    core.log(w, `📢 ${p.name} quer sair do ${t.name} e o clube aceita negociar abaixo do valor.`);
  }
}
function preRoundSnapshot(w) {
  return { season: w.season, div: Object.fromEntries(w.clubs.map(c => [c.id, c.div])) };
}
function careerAction(w, mm, action) {
  ensureMember(mm);
  if (!mm.offer) throw Error('Não tens nenhuma proposta pendente.');
  const target = core.club(w, mm.offer.clubId);
  if (action === 'reject') { careerEvent(w, mm, `Recusou a proposta do ${target?.name}`); mm.offer = null; return; }
  if (action !== 'accept') throw Error('Ação inválida.');
  if (!target || w.members.some(x => x.clubId === target.id)) { mm.offer = null; throw Error('O clube já não está disponível.'); }
  const prev = core.club(w, mm.clubId);
  mm.clubId = target.id; mm.offer = null; mm.rep = clamp(mm.rep + 2, 0, 100);
  careerEvent(w, mm, `Saiu do ${prev?.name} e assinou pelo ${target.name}`);
  core.log(w, `✍ Mudança de treinador: deixou o ${prev?.name} e é o novo treinador do ${target.name}.`);
}

// ---------------------------------------------------------------- captains
function leadership(p) { return clamp(Math.round(p.skill * 0.55 + (p.age - 17) * 1.3 + ((p.morale ?? 70) - 70) * 0.1), 1, 50); }
function ensureCaptains(t) {
  const ranked = [...t.players].sort((a, b) => leadership(b) - leadership(a));
  if (!t.players.some(p => p.id === t.captainId)) t.captainId = ranked[0]?.id || null;
  if (t.viceId === t.captainId || !t.players.some(p => p.id === t.viceId)) t.viceId = ranked.find(p => p.id !== t.captainId)?.id || null;
}
function setCaptains(t, captainId, viceId) {
  if (!t.players.some(p => p.id === captainId) || !t.players.some(p => p.id === viceId)) throw Error('Jogador inválido.');
  if (captainId === viceId) throw Error('O capitão e o subcapitão têm de ser jogadores diferentes.');
  t.captainId = captainId; t.viceId = viceId;
}
/** Team spirit used by the match engine: club morale plus the captain's leadership (≈ ±7%). */
function spirit(t, lineupIds) {
  ensureCaptains(t);
  const c = lineupIds.includes(t.captainId) ? t.players.find(p => p.id === t.captainId) : lineupIds.includes(t.viceId) ? t.players.find(p => p.id === t.viceId) : null;
  return 1 + ((t.morale ?? 68) - 68) / 600 + (c ? (leadership(c) - 25) / 500 : -0.01);
}

// ---------------------------------------------------------------- physio
const doctor = t => t.staff?.doctor || 0;
const physioCost = t => Math.round(950 * (1 - doctor(t) * 0.2));
const treatCost = (t, p) => Math.round((320 + (p.injury || 0) * 280) * (1 - doctor(t) * 0.2));
function physio(w, t, { kind, playerId }) {
  if (kind === 'team') {
    if (t.physioAt === w.roundsPlayed) throw Error('A fisioterapia do plantel já foi feita nesta jornada.');
    const cost = physioCost(t); if (t.budget < cost + 600) throw Error('Saldo insuficiente para a fisioterapia.');
    const gain = 10 + doctor(t) * 4;
    for (const p of t.players) p.fitness = clamp((p.fitness ?? 100) + gain, 0, 100);
    money(w, t, -cost, 'Fisioterapia do plantel');
    t.physioAt = w.roundsPlayed;
    return { gain, cost };
  }
  if (kind === 'treat') {
    const p = t.players.find(x => x.id === playerId); if (!p || !(p.injury > 0)) throw Error('Esse jogador não está lesionado.');
    const cost = treatCost(t, p); if (t.budget < cost + 600) throw Error('Saldo insuficiente para o tratamento.');
    p.injury = Math.max(0, p.injury - 1 - Math.floor(doctor(t) / 2)); p.fitness = clamp((p.fitness ?? 100) + 8, 0, 100);
    money(w, t, -cost, `Tratamento médico: ${p.name}`);
    return { cost, injury: p.injury };
  }
  throw Error('Ação de fisioterapia inválida.');
}

// ---------------------------------------------------------------- sale listings
function setListing(w, t, playerId, price) {
  const p = t.players.find(x => x.id === playerId); if (!p) throw Error('Jogador inválido.');
  if (p.loan) throw Error('Um jogador emprestado não pode ser posto à venda.');
  if ((w.auctions || []).some(a => a.status === 'open' && a.playerId === p.id)) throw Error('Este jogador está em leilão.');
  const n = Number(price);
  if (!n) { p.listPrice = null; return; }
  if (!Number.isFinite(n) || n < 50 || n > 99999999) throw Error('Indica um preço válido.');
  p.listPrice = Math.round(n);
  core.log(w, `📢 ${t.name} colocou ${p.name} à venda por ${p.listPrice.toLocaleString('pt-PT')} contos.`);
}
function aiBuyListed(w) {
  if (!require('./transfers').windowOpen(w)) return;
  const caps = { 1: 50, 2: 43, 3: 35, 4: 27 };
  for (const t of w.clubs) {
    if (!w.members.some(m => m.clubId === t.id)) continue;
    for (const p of [...t.players]) {
      if (!p.listPrice || p.loan || t.players.length <= 14) continue;
      // V21: a player bought a moment ago is not resold at once, and no AI club pays far above what he is worth
      // (a price of twice the value still found a buyer about one round in nine)
      if ((p.noResaleUntil || 0) > w.roundsPlayed) continue;
      // V22: priced by what he is really worth to them (transfers.aiWorth): never more than 5% over it, and the
      // closer to that limit the longer it takes (up to 115% was bought two rounds in three)
      const T = require('./transfers'), value = T.aiWorth(w, p);
      if (Math.random() >= T.listedChance(value, p.listPrice)) continue;
      const buyers = w.clubs.filter(c => !w.members.some(m => m.clubId === c.id) && c.id !== t.id && p.skill <= caps[c.div] && c.budget >= p.listPrice + 1400 && c.players.length < 25);
      const buyer = buyers[Math.floor(Math.random() * buyers.length)]; if (!buyer) continue;
      const price = p.listPrice;
      try { core.transfer(w, t, buyer, p, price); p.wage = Math.max(p.wage, require('./transfers').wageDemand(p, buyer, t)); p.listPrice = null; core.log(w, `💰 ${p.name} foi vendido pelo ${t.name} ao ${buyer.name} por ${price.toLocaleString('pt-PT')} contos.`); } catch { /* conditions changed */ }
    }
  }
}

// ---------------------------------------------------------------- public view
function view(w, uid) {
  ensureCups(w);
  const mm = w.members.find(m => m.userId === uid); if (mm) ensureMember(mm);
  const t = mm?.clubId ? core.club(w, mm.clubId) : null; if (t) ensureCaptains(t);
  return {
    cups: Object.values(w.cups.list).map(c => ({ key: c.key, name: c.name, champion: c.champion, runnerUp: c.runnerUp, remaining: c.remaining, rounds: c.rounds, weeks: c.weeks, draw: c.draw, stage: stageName(c.remaining.length) })),
    cupQueue: w.cupQueue, cupHistory: w.cupHistory || [], lastCupResults: w.lastCupResults || null,
    career: mm ? { rep: mm.rep, played: mm.played, wins: mm.wins, draws: mm.draws, losses: mm.losses, streak: mm.streak, career: mm.career, dismissals: mm.dismissals, trophies: mm.trophies, offer: mm.offer } : null,
    coaches: w.members.map(m => ({ userId: m.userId, clubId: m.clubId, rep: m.rep ?? 55, played: m.played || 0, wins: m.wins || 0, trophies: (m.trophies || []).length })),
    leadership: t ? Object.fromEntries(t.players.map(p => [p.id, leadership(p)])) : {},
    physio: t ? { cost: physioCost(t), done: t.physioAt === w.roundsPlayed, treat: Object.fromEntries(t.players.filter(p => p.injury > 0).map(p => [p.id, treatCost(t, p)])) } : null,
    ledger: t?.ledger || []
  };
}

function ensureWorld(w) { ensureCups(w); for (const m of w.members) ensureMember(m); }

module.exports = { CUPS, ensureWorld, ensureCups, queueCups, pendingCup, cupFixtures, finishCupRound, afterLeagueRound, preRoundSnapshot, careerAction, setCaptains, ensureCaptains, spirit, leadership, physio, setListing, view, stageName, money };

},
"server/honours.js": function (module, exports, require, __dirname, __filename) {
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
  const table = d => w.clubs.filter(c => (pre.div[c.id] || c.div) === d).sort(core.tableCmp(w));
  const champions = {}; for (const d of [1, 2, 3, 4]) champions[d] = table(d)[0]?.id;
  const sc = Object.entries(w.scorers?.[season] || {}).map(([id, r]) => ({ id, ...r })).sort((a, b) => b.goals - a.goals)[0] || null;
  const cups = Object.fromEntries(Object.values(w.cups?.list || {}).filter(c => c.season === season).map(c => [c.key, c.champion]));
  const coaches = w.members.filter(m => m.clubId).map(m => ({ userId: m.userId, rep: m.rep ?? 55, clubId: m.clubId }));
  const coach = coaches.sort((a, b) => b.rep - a.rep)[0] || null;
  w.honours ||= [];
  w.honours.unshift({ season, champions, cups, topScorer: sc && { name: sc.name, clubId: sc.clubId, goals: sc.goals }, coachOfYear: coach });
  w.honours = w.honours.slice(0, 30);
  for (const d of [1, 2, 3, 4]) { const mm = memberOfClub(w, champions[d]); if (mm) { unlock(w, mm, 'campeao'); if (Object.values(cups).includes(champions[d])) unlock(w, mm, 'dobradinha'); } }
  // promotion: winner of every division below the first (divisions only change after this, so judge by the table)
  for (const d of [2, 3, 4]) { const mm = memberOfClub(w, champions[d]); if (mm) unlock(w, mm, 'subida'); }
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

},
"server/index.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// RetroFoot '98 V14 · servidor HTTP (sem dependências).
// Um jogador (no mesmo PC, com amigos à vez) e online (mundos privados e públicos) usam o mesmo servidor.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const game = require('./core');
const live = require('./live');
const features = require('./features');
const tactics = require('./tactics');
const market = require('./market');
const round = require('./round');
const backup = require('./backup');   // V25: a career saved to a file and loaded back
const { youth, club, social, honours, transfers } = round;
const VERSION = require('../package.json').version;

const PORT = Number(process.env.PORT || 3210);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_FILE = path.resolve(process.env.DATA_FILE || path.join(__dirname, '../data/state.json'));
const ROOT = path.resolve(__dirname, '../public');
let ROOT_REAL = ROOT; try { ROOT_REAL = fs.realpathSync ? fs.realpathSync(ROOT) : ROOT; } catch { /* the browser build has no public/ folder */ }
const empty = () => ({ accounts: [], sessions: [], worlds: [] });

// V15: a save broken by a crash or power cut no longer stops the game: fall back to the backup (or the last temp file)
const BACKUP = DATA_FILE.replace(/\.json$/, '') + '.bak.json';
// Security/robustness: a save that is valid JSON but not a game save (null, "x", worlds without clubs...) is treated
// like a broken file instead of crashing the server at start.
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
function validDB(v) {
  if (!isObj(v)) return false;
  for (const k of ['accounts', 'sessions', 'worlds']) if (v[k] !== undefined && !Array.isArray(v[k])) return false;
  return (v.worlds || []).every(w => isObj(w) && Array.isArray(w.members) && Array.isArray(w.clubs) && w.clubs.every(c => isObj(c) && Array.isArray(c.players)));
}
let brokenMain = false;   // the main save was unreadable: do not copy it over the good backup on the next save
function loadDB() {
  let firstErr = null;
  for (const f of [DATA_FILE, BACKUP, DATA_FILE + '.tmp']) {
    try {
      const v = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (!validDB(v)) throw Object.assign(new Error('A gravação não tem o formato esperado.'), { code: 'EBADSHAPE' });
      if (f !== DATA_FILE) console.warn(`Gravação principal ilegível: recuperada a partir de ${path.basename(f)}.`);
      return v;
    } catch (e) {
      if (f !== DATA_FILE) continue;
      if (e.code === 'ENOENT') { if (!fs.existsSync(BACKUP)) return empty(); continue; }
      firstErr = e; brokenMain = true;
      // keep the broken file aside (never overwrite it) before trying the backup
      try { fs.copyFileSync(DATA_FILE, DATA_FILE.replace(/\.json$/, '') + '.estragado-' + Date.now() + '.json'); } catch { /* ignore */ }
    }
  }
  if (firstErr) console.error('Não foi possível ler a gravação; foi guardada uma cópia e o jogo começa vazio.', firstErr.message);
  return empty();
}
let db = loadDB();
for (const k of ['accounts', 'sessions', 'worlds']) db[k] ||= [];

// V13: saves from older versions contained real 1998/99 footballers. Rename them once (stats are kept).
(function anonymiseOldSaves() {
  const names = require('./names'); let renamed = 0;
  for (const w of db.worlds) for (const t of w.clubs || []) {
    const used = new Set(t.players.map(p => p.name));
    const pools = game.seed.RETRO_DB[t.nat]?.names || game.seed.RETRO_DB.PT.names;
    for (const p of t.players) {
      if (!p.historical || p.patch) continue;
      p.name = names.randomName(pools, used); p.historical = false; renamed++;
      for (const o of w.offers || []) if (o.playerId === p.id) o.playerName = p.name;
    }
  }
  if (renamed) { try { fs.copyFileSync(DATA_FILE, DATA_FILE.replace(/\.json$/, '') + '.antes-v13.json'); } catch { /* first run */ } console.log(`V13: ${renamed} jogadores reais renomeados para nomes fictícios.`); save(); }
})();

const streams = new Map();
const lobbyStreams = new Set();
let lastBackup = 0;
function save() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const temp = DATA_FILE + '.tmp', text = JSON.stringify(db);
  // write the whole file and flush it to the disk before it replaces the old one
  if (fs.openSync && fs.fsyncSync) { const fd = fs.openSync(temp, 'w', 0o600); try { fs.writeSync(fd, text, null, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
  else fs.writeFileSync(temp, text, 'utf8');
  // a backup copy every few minutes (the previous good save)
  if (!brokenMain && Date.now() - lastBackup > 180000 && fs.existsSync(DATA_FILE)) { try { fs.copyFileSync(DATA_FILE, BACKUP); lastBackup = Date.now(); } catch { /* ignore */ } }
  // Windows: an antivirus holding the file makes the rename fail for a moment; try again
  for (let k = 0; ; k++) {
    try { fs.renameSync(temp, DATA_FILE); brokenMain = false; break; }
    catch (e) { if (k >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; const until = Date.now() + 40 * (k + 1); while (Date.now() < until) { /* short wait */ } }
  }
}
function send(res, code, data, headers = {}) { if (res.writableEnded) return; res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers }); res.end(JSON.stringify(data)); }
const fail = (code, message) => { const e = new Error(message); e.code = code; throw e; };
const cookieToken = req => { const v = String(req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('sid='))?.slice(4); return v && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : undefined; };
// Security: the save file keeps only a SHA-256 of each session token, so a leaked state.json / backup does not hand
// out live sessions. (The in-browser build has no createHash: there the token never leaves the page anyway.)
// Sessions written by older versions (plain token) still work until they expire.
const tokenKey = t => crypto.createHash ? 'h:' + crypto.createHash('sha256').update(String(t)).digest('hex') : String(t);
const SESSION_MS = 30 * 86400 * 1000;
function findSession(token) {
  if (!token) return null;
  const key = tokenKey(token), now = Date.now();
  return db.sessions.find(s => s.expires > now && (s.token === key || (s.token === token && !String(s.token).startsWith('h:')))) || null;
}
function requireUser(req) {
  const session = findSession(cookieToken(req));
  if (!session) fail(401, 'Inicia sessão para continuar.');
  const user = db.accounts.find(u => u.id === session.userId);
  if (!user) fail(401, 'Sessão inválida.');
  return user;
}
const pubAccount = user => ({ id: user.id, name: user.name, local: !!user.local });
// Secure cookies when the page is served over HTTPS: SECURE_COOKIE=1, or a local tunnel/proxy (Cloudflare) saying so.
const viaHttps = req => process.env.SECURE_COOKIE === '1' || (isLoopback(req) && (/^https$/i.test(String(req.headers['x-forwarded-proto'] || '')) || /"scheme":"https"/.test(String(req.headers['cf-visitor'] || ''))));
const cookieFlags = req => `HttpOnly; SameSite=Lax; Path=/${viaHttps(req) ? '; Secure' : ''}`;
function createSession(user, res, req) {
  const token = crypto.randomBytes(32).toString('hex'), now = Date.now();
  // a fresh token on every login (no session fixation); at most 10 open sessions per account
  const mine = db.sessions.filter(s => s.userId === user.id && s.expires > now);
  const drop = new Set(mine.slice(0, Math.max(0, mine.length - 9)));
  db.sessions = db.sessions.filter(s => s.expires > now && !drop.has(s));
  db.sessions.push({ token: tokenKey(token), userId: user.id, expires: now + SESSION_MS });
  db.sessions = db.sessions.slice(-10000);
  res.setHeader('Set-Cookie', `sid=${token}; ${cookieFlags(req)}; Max-Age=${SESSION_MS / 1000}`);
}
// Security: JSON bodies — 64 KB at most (413 before reading when Content-Length says so), UTF-8 safe, objects only,
// and keys that could reach an object's prototype (__proto__, constructor, prototype) are dropped at any depth.
const MAX_BODY = 65536;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
/** The body of a request as text, `max` bytes at most (413 before reading when Content-Length says so). */
function readText(req, max) {
  return new Promise((resolve, reject) => {
    const tooBig = () => Object.assign(new Error('Pedido demasiado grande.'), { code: 413 });
    if (Number(req.headers['content-length'] || 0) > max) { reject(tooBig()); return; }
    const chunks = []; let size = 0, done = false;
    req.on('data', x => { if (done) return; size += x.length; if (size > max) { done = true; reject(tooBig()); return; } chunks.push(x); });
    req.on('end', () => {
      if (done) return; done = true;
      resolve(chunks.every(c => typeof c === 'string') ? chunks.join('') : Buffer.concat(chunks.map(c => typeof c === 'string' ? Buffer.from(c) : c)).toString('utf8'));
    });
    req.on('error', e => { if (!done) { done = true; reject(e); } });
  });
}
async function readJSON(req) {
  const text = await readText(req, MAX_BODY);
  let v; try { v = JSON.parse(text || '{}', (k, val) => BAD_KEYS.has(k) ? undefined : val); } catch { fail(400, 'JSON inválido.'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(400, 'Pedido inválido.');
  return v;
}
function clientEvent(wid, revision) { const set = streams.get(wid); if (!set) return; for (const res of [...set]) { if (res.destroyed) { set.delete(res); continue; } res.write(`event: update\ndata: ${JSON.stringify({ revision, when: Date.now() })}\n\n`); } }
function lobbyEvent() { for (const res of [...lobbyStreams]) { if (res.destroyed) { lobbyStreams.delete(res); continue; } res.write(`event: update\ndata: ${JSON.stringify({ when: Date.now() })}\n\n`); } }
// Security: live-update streams are capped (per session and in total) so nobody can hold thousands of sockets open.
const streamCount = new Map(); let streamTotal = 0;
const MAX_STREAMS_PER_SESSION = 6, MAX_STREAMS = 2000;
function attachStream(req, res, set, rev) {
  const owner = 's:' + (cookieToken(req) || clientIp(req));
  if (streamTotal >= MAX_STREAMS || (streamCount.get(owner) || 0) >= MAX_STREAMS_PER_SESSION) fail(429, 'Demasiadas ligações abertas. Fecha outros separadores do jogo.');
  streamCount.set(owner, (streamCount.get(owner) || 0) + 1); streamTotal++;
  let closed = false;
  const release = () => { if (closed) return; closed = true; streamTotal--; const n = (streamCount.get(owner) || 1) - 1; if (n > 0) streamCount.set(owner, n); else streamCount.delete(owner); };
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write(`retry: 2500\nevent: connected\ndata: ${JSON.stringify({ revision: rev ?? null })}\n\n`);
  set.add(res);
  const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': heartbeat\n\n'); }, 15000);
  req.on('close', () => { clearInterval(heartbeat); set.delete(res); release(); });
}
function commit(w) { if (w) w.revision = (Number(w.revision) || 0) + 1; save(); if (w) clientEvent(w.id, w.revision); lobbyEvent(); }
const capacityOf = w => w.type === 'local' ? 8 : w.startingDivision === '4' ? 8 : 32;
function worldSummary(w, user) {
  const mine = !!game.member(w, user.id) || w.members.some(m => m.owner === user.id);
  if (!mine && w.type !== 'public') return null;
  return { id: w.id, name: w.name, country: w.country, type: w.type, season: w.season, round: w.round, startingDivision: w.startingDivision, mode: w.mode, players: w.members.length, ready: w.members.filter(x => x.ready).length, capacity: capacityOf(w), mine, quick: !!w.quick, stage: w.stage, host: w.hostId === user.id, createdAt: w.createdAt };
}
// Security (CSRF): state-changing requests must come from this site. Origin (or, without it, Referer) must match the
// Host; browsers that send Sec-Fetch-Site must not say cross-site; and a body must be JSON (a cross-site HTML form
// can only send form/text bodies). The session cookie is also SameSite=Lax.
const sameHost = (v, req) => { try { return new URL(v).host === req.headers.host; } catch { return false; } };
function sameOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && !['same-origin', 'none'].includes(site)) return false;
  if (req.headers.origin) return sameHost(req.headers.origin, req);
  if (req.headers.referer) return sameHost(req.headers.referer, req);
  return true;
}
const jsonBody = req => { const ct = req.headers['content-type']; return !ct || /^application\/json\s*(;|$)/i.test(String(ct)); };

// "Um jogador" sem conta: só para quem abre o jogo no próprio PC (http://localhost). Pedidos que chegam por um
// túnel (Cloudflare) ou proxy trazem cabeçalhos de reencaminhamento e outro Host, e nunca entram como convidado.
function isLoopback(req) { const addr = req.socket?.remoteAddress || ''; return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'; }
// behind the Cloudflare tunnel every visitor arrives from 127.0.0.1: use the visitor address the tunnel passes on
const clientIp = req => isLoopback(req) && req.headers['cf-connecting-ip'] ? String(req.headers['cf-connecting-ip']).slice(0, 64) : String(req.socket?.remoteAddress || '?');
function isLocalRequest(req) {
  const loop = isLoopback(req);
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  const forwarded = ['x-forwarded-for', 'cf-connecting-ip', 'x-real-ip', 'forwarded', 'cf-ray'].some(h => req.headers[h]);
  return loop && ['localhost', '127.0.0.1', '[::1]'].includes(host) && !forwarded && process.env.NO_LOCAL_GUEST !== '1';
}

// Besides coming from the PC itself, the guest needs a secret written in the server folder and opened by
// INICIAR_WINDOWS.bat (the address with #local=...). A TCP tunnel to this PC therefore cannot use it.
const TOKEN_FILE = path.join(path.dirname(DATA_FILE), 'local-token.txt');
let LOCAL_TOKEN;
try { LOCAL_TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch { /* first run */ }
if (!LOCAL_TOKEN || LOCAL_TOKEN.length < 20) { LOCAL_TOKEN = crypto.randomBytes(18).toString('hex'); fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true }); fs.writeFileSync(TOKEN_FILE, LOCAL_TOKEN, { mode: 0o600 }); }
const WEB_MODE = process.env.WEB_MODE === '1'; // the browser-only build (GitHub Pages): the "server" runs inside the page
const tokenOk = t => WEB_MODE || typeof t === 'string' && t.length === LOCAL_TOKEN.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(LOCAL_TOKEN));

// Each logged-in browser has its own limit: a Cloudflare tunnel proxies every friend via the same local IP.
const rates = new Map();
/** Fixed-window counter: true while `key` has made at most `max` hits in the last `windowMs`. */
function hit(key, max, windowMs, count = true) {
  const now = Date.now(); let v = rates.get(key);
  if (!v || now - v.at > windowMs) { v = { at: now, n: 0, win: windowMs }; rates.set(key, v); }
  if (count) v.n++;
  if (rates.size > 20000) for (const [k, x] of rates) if (now - x.at > (x.win || 60000)) rates.delete(k);
  return v.n <= max;
}
function rateLimit(req) {
  const p = String(req.url || '');
  const auth = p.startsWith('/api/login') || p.startsWith('/api/register') || p.startsWith('/api/guest');
  const ip = clientIp(req), token = cookieToken(req);
  // Security: only a real session gets its own budget; random cookies fall back to the address (no bypass, no memory flood)
  const key = auth ? 'auth:' + ip : token && findSession(token) ? 'session:' + tokenKey(token) : 'guest:' + ip;
  if (!hit(key, auth ? 12 : 1500, 60000)) fail(429, 'Demasiados pedidos. Aguarda um pouco.');
  if (!auth && !hit('ip:' + ip, 20000, 60000)) fail(429, 'Demasiados pedidos. Aguarda um pouco.');
}
// Security: brute force on one account from many addresses — after 10 wrong passwords the name is locked for 15 min.
const LOGIN_FAILS = 10, LOGIN_LOCK_MS = 15 * 60000;
const loginKey = name => 'login:' + String(name).normalize('NFKC').toLowerCase().slice(0, 64);
// a hash computed for unknown names too, so the answer time does not reveal which names exist
const DUMMY_SALT = crypto.randomBytes(16).toString('hex');

// ---------------------------------------------------------------- acting coach (local worlds: several coaches on one PC)
/** Devolve o "utilizador" que age neste mundo: a própria conta ou um dos treinadores locais desta conta. */
function actingUser(req, user, w) {
  const want = String(req.headers['x-rf-coach'] || '');
  if (want && want !== user.id) {
    const m = w.members.find(x => x.userId === want && x.owner === user.id);
    if (m) return { id: m.userId, name: m.localName, ownerId: user.id };
  }
  return user;
}
function getWorld(user, id) {
  const w = db.worlds.find(x => x.id === id);
  if (!w) fail(404, 'Mundo não encontrado.');
  if (!game.member(w, user.id) && !w.members.some(m => m.owner === user.id)) fail(403, 'Não pertences a este mundo.');
  return w;
}
function accountName(id) { return db.accounts.find(a => a.id === id); }
function stateForWorld(w, u, owner) {
  const s = round.stateForWorld(w, u, accountName);
  const ownerId = owner?.id || u.ownerId || u.id;
  s.localCoaches = w.members.filter(m => m.userId === ownerId || m.owner === ownerId).map(m => ({ userId: m.userId, name: m.localName || accountName(m.userId)?.name || 'Treinador', clubId: m.clubId, ready: m.ready }));
  s.actingAs = u.id;
  return s;
}
function requirePlanning(w, u) {
  if (w.stage === 'live') fail(409, 'A jornada está a decorrer. Espera pelo fim das partidas.');
  const member = game.member(w, u.id);
  if (!member?.clubId) fail(400, 'Escolhe primeiro um clube.');
  if (member.ready) fail(409, 'Retira o READY antes de fazer alterações.');
  return { member, team: game.club(w, member.clubId) };
}
function advanceIfReady(w) {
  const assigned = w.members.filter(m => m.clubId);
  // on one PC every coach must have picked a club before the first round
  if (w.type === 'local' && w.members.some(m => !m.clubId)) return false;
  if (assigned.length >= game.minCoaches(w) && assigned.every(m => m.ready)) { live.openRound(w); return true; }
  return false;
}
const ensureAll = round.ensureAll, completeRound = round.completeRound;
for (const w of db.worlds) ensureAll(w);
/** Career mode: nobody knows the new coaches, so each one gets a random 4th-division club (all different). */
function drawCareerClubs(w) {
  const first = w.history.find(n => /Escolhe um clube para começar/.test(n.text || ''));
  if (first) first.text = 'Mundo criado. Na carreira os clubes da 4.ª Divisão são tirados à sorte.';
  const free = w.clubs.filter(c => c.div === 4 && !w.members.some(mm => mm.clubId === c.id));
  for (const mm of w.members) {
    if (mm.clubId || !free.length) continue;
    const t = free.splice(Math.floor(Math.random() * free.length), 1)[0];
    mm.clubId = t.id;
    game.log(w, `Sorteio: ${mm.localName || 'o treinador'} vai treinar o ${t.name}.`);
  }
}
const cleanName = (raw, min = 3, max = 24) => { const name = String(raw || '').normalize('NFKC').trim().replace(/\s+/g, ' '); if (name.length < min || name.length > max || !/^[-\p{L}\p{N}_ .']+$/u.test(name)) fail(400, `Nome: ${min} a ${max} letras, números ou espaços.`); return name; };

const WORLD_ROUTES = 'stream|revision|live-frames|live-frame|club|tactics|ready|staff|training|offers|respond|loan-buy|live-continue|live-sub|live-tactics|live-skip|captain|physio|listing|career|auction|clause|academy|youth|scout|stadium|sponsor|contract|chat|highlights|quick|options|coach-add|coach-remove|delete|free-agent|release|rename-club';

// ---------------------------------------------------------------- V25: a copy of a career in a file
// Only for one-player careers, and only in the browser build or for the local player on the PC where the game is
// installed (nobody else may send bodies this big). The rules of what is accepted live in backup.js.
//   GET  /api/backup/save?id=         the text of the copy
//   POST /api/backup/check            what a copy holds; nothing is stored
//   POST /api/backup/load?as=         new | replace | both; the answer comes only after the save is on the disk (or in IndexedDB)
async function backupApi(req, res, url, account) {
  if (!WEB_MODE && !(account.local && isLocalRequest(req))) fail(403, 'As cópias de carreiras só existem no modo um jogador, no PC onde o jogo está instalado.');
  if (!hit('backup:' + account.id, 120, 3600000)) fail(429, 'Demasiadas cópias seguidas. Aguarda um pouco.');
  const act = url.pathname.slice('/api/backup/'.length);
  const explain = e => { if (e.why) console.warn('Cópia de carreira recusada:', e.why); throw e; };
  if (act === 'save' && req.method === 'GET') {
    const w = getWorld(account, String(url.searchParams.get('id') || ''));
    if (w.hostId !== account.id) fail(403, 'Só quem criou a carreira pode guardar uma cópia.');
    let text; try { text = backup.write(w, { game: VERSION }); } catch (e) { explain(e); }
    return send(res, 200, { text, ...backup.summary(w, account) });
  }
  if (!['check', 'load'].includes(act)) fail(404, 'Rota não encontrada.');
  if (req.method !== 'POST') fail(405, 'Método inválido.');
  const text = await readText(req, backup.MAX_TEXT);
  let copy; try { copy = backup.read(text, account); } catch (e) { explain(e); }
  const w = copy.world, same = db.worlds.find(x => x.id === w.id), mine = same && same.type === 'local' && same.hostId === account.id ? same : null;
  const here = mine && { name: mine.name, season: mine.season, round: mine.round, live: mine.stage === 'live' };
  if (act === 'check') return send(res, 200, { ...backup.summary(w, account), savedAt: copy.savedAt, exists: here });
  const as = url.searchParams.get('as') || 'new';
  if (!['new', 'replace', 'both'].includes(as)) fail(400, 'Pedido inválido.');
  if (as === 'new' && mine) fail(409, 'Já tens esta carreira. Escolhe se a queres substituir ou guardar as duas.');
  if (as === 'replace' && !mine) fail(409, 'A carreira que ias substituir já não existe. Tenta carregar a cópia outra vez.');
  if (as === 'replace' && mine.stage === 'live') fail(409, 'A jornada dessa carreira está a decorrer. Acaba-a primeiro ou escolhe guardar as duas.');
  if (as !== 'replace') {
    if (db.worlds.length >= 150) fail(409, 'Limite de mundos atingido nesta instalação.');
    if (!account.local && db.worlds.filter(x => x.hostId === account.id).length >= 6) fail(409, 'Já tens 6 mundos criados. Apaga um antes de carregar outro.');
    if (same) w.id = game.id();
    if (as === 'both') w.name = backup.copyName(w.name, new Set(db.worlds.map(x => x.name)));
  }
  ensureAll(w);
  const before = db.worlds;
  db.worlds = as === 'replace' ? before.map(x => x === mine ? w : x) : [...before, w];
  let stored = true;
  try { commit(w); if (fs.persisted) stored = await fs.persisted(); }
  catch (e) {
    // it did not fit: take it out (or put the old one back), so that the careers that were here go on being saved
    db.worlds = as === 'replace' ? db.worlds.map(x => x === w ? mine : x) : db.worlds.filter(x => x !== w);
    console.error('Cópia não guardada:', e);
    try { commit(); } catch { /* the disk is still full: what was saved before is untouched */ }
    fail(507, `${e.name === 'QuotaExceededError' || e.code === 'ENOSPC' ? 'Não há espaço para guardar esta carreira' : 'Não foi possível guardar esta carreira'}. Nada mudou: as carreiras que já tinhas estão intactas.`);
  }
  return send(res, 200, { id: w.id, name: w.name, season: w.season, round: w.round, savedAt: copy.savedAt, stored });
}

async function api(req, res, url) {
  rateLimit(req);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (!sameOrigin(req)) fail(403, 'Origem não permitida.');
    if (!jsonBody(req)) fail(415, 'Os pedidos têm de ser enviados em JSON.');
  }
  const p = url.pathname;
  if (p === '/api/config' && req.method === 'GET') return send(res, 200, { version: VERSION, localGuest: isLocalRequest(req), web: WEB_MODE, backup: WEB_MODE || isLocalRequest(req), speedRange: [0.5, 6] });
  if (p === '/api/me' && req.method === 'GET') { let me = null; try { me = pubAccount(requireUser(req)); } catch { /* not signed in */ } return send(res, 200, { user: me }); }
  if (p === '/api/guest' && req.method === 'POST') {
    if (!isLocalRequest(req)) fail(403, 'O modo sem conta só funciona no PC onde o jogo está instalado. Cria uma conta para jogar online.');
    const gb = await readJSON(req);
    if (!tokenOk(gb?.token)) fail(403, 'Para jogar sem conta abre o jogo pelo INICIAR_WINDOWS.bat (ou pelo endereço que aparece na janela do servidor).');
    let u = db.accounts.find(x => x.local);
    if (!u) { u = { id: game.id(), name: 'Jogador local', local: true, salt: '', hash: '' }; db.accounts.push(u); }
    createSession(u, res, req); commit(); return send(res, 200, { user: pubAccount(u) });
  }
  if (p === '/api/register' && req.method === 'POST') {
    const body = await readJSON(req), name = cleanName(body.name);
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8 || password.length > 128) fail(400, 'Palavra-passe: pelo menos 8 caracteres (máximo 128).');
    if (db.accounts.some(x => x.name.normalize('NFKC').toLowerCase() === name.toLowerCase())) fail(409, 'Nome já registado.');
    // Security: account creation is limited per address (20 a day) and in total
    if (!hit('register:' + clientIp(req), 20, 86400000)) fail(429, 'Demasiadas contas criadas a partir deste endereço. Tenta amanhã.');
    if (db.accounts.length >= 20000) fail(409, 'Limite de contas atingido nesta instalação.');
    const salt = crypto.randomBytes(16).toString('hex'), hash = crypto.scryptSync(password, salt, 64).toString('hex'), u = { id: game.id(), name, salt, hash };
    db.accounts.push(u); createSession(u, res, req); commit(); return send(res, 201, { user: pubAccount(u) });
  }
  if (p === '/api/login' && req.method === 'POST') {
    const body = await readJSON(req);
    const name = typeof body.name === 'string' ? body.name.normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, 64) : '';
    const password = typeof body.password === 'string' ? body.password.slice(0, 1024) : '';
    const lock = loginKey(name);
    if (!hit(lock, LOGIN_FAILS - 1, LOGIN_LOCK_MS, false)) fail(429, 'Demasiadas tentativas falhadas para esta conta. Tenta daqui a 15 minutos.');
    const u = db.accounts.find(x => !x.local && x.salt && x.name.normalize('NFKC').toLowerCase() === name.toLowerCase());
    const stored = u ? Buffer.from(u.hash, 'hex') : null;
    const attempt = crypto.scryptSync(password, u ? u.salt : DUMMY_SALT, 64);
    const good = !!u && password.length <= 128 && stored.length === attempt.length && crypto.timingSafeEqual(attempt, stored);
    if (!good) { hit(lock, LOGIN_FAILS, LOGIN_LOCK_MS); fail(401, 'Credenciais incorretas.'); }
    rates.delete(lock);
    createSession(u, res, req); commit(); return send(res, 200, { user: pubAccount(u) });
  }
  if (p === '/api/logout' && req.method === 'POST') {
    const s = findSession(cookieToken(req)); if (s) db.sessions = db.sessions.filter(x => x !== s);
    res.setHeader('Set-Cookie', `sid=; ${cookieFlags(req)}; Max-Age=0`); commit(); return send(res, 200, { ok: true });
  }
  const account = requireUser(req);
  if (p === '/api/worlds' && req.method === 'GET') return send(res, 200, { worlds: db.worlds.map(w => worldSummary(w, account)).filter(Boolean) });
  if (p === '/api/ranking' && req.method === 'GET') { const rows = honours.ranking(db); return send(res, 200, { rows: rows.slice(0, 50), me: rows.findIndex(r => r.userId === account.id) + 1 }); }
  if (p === '/api/worlds/stream' && req.method === 'GET') { attachStream(req, res, lobbyStreams); return; }
  if (p === '/api/worlds' && req.method === 'POST') {
    const b = await readJSON(req);
    if (!b || typeof b !== 'object') fail(400, 'Pedido inválido.');
    if (db.worlds.length >= 150) fail(409, 'Limite de mundos atingido nesta instalação.');
    // Security: creating a world builds 32 squads and the fixtures: at most 20 per account per hour
    if (!hit('create-world:' + account.id, 20, 3600000)) fail(429, 'Criaste demasiados mundos seguidos. Aguarda um pouco.');
    if (!account.local && db.worlds.filter(x => x.hostId === account.id).length >= 6) fail(409, 'Já tens 6 mundos criados. Apaga um antes de criar outro.');
    const type = ['public', 'private', 'local'].includes(b.type) ? b.type : 'private';
    if (account.local && type !== 'local') fail(403, 'Para jogar online cria uma conta (o jogador local só joga no modo um jogador).');
    let world;
    try { world = game.createWorld({ name: b.name, type, country: b.country || 'PT', startingDivision: type === 'local' ? (b.mode === 'career' ? '4' : 'all') : (b.startingDivision || '4'), readyTimeoutMinutes: b.readyTimeoutMinutes || 0 }, account.id); } catch (e) { fail(400, e.message); }
    if (type === 'local') world.mode = b.mode === 'career' ? 'career' : 'free';
    world.options = { speedX: 2, windows: b.windows !== false && b.windows !== 'false' };
    if (b.quick === true || b.quick === 'on' || b.quick === 'true') world.quick = true;
    if (type === 'local') {
      world.members[0].localName = cleanName(b.coachName || account.name);
      const extra = Array.isArray(b.coaches) ? b.coaches.slice(0, 7) : [];
      for (const n of extra) if (String(n || '').trim()) world.members.push({ userId: 'L' + game.id(), owner: account.id, localName: cleanName(n), clubId: null, ready: false });
    }
    if (world.mode === 'career') drawCareerClubs(world);
    ensureAll(world); db.worlds.push(world); commit(world); return send(res, 201, { id: world.id });
  }
  if (p === '/api/worlds/join' && req.method === 'POST') {
    const b = await readJSON(req);
    if (account.local) fail(403, 'Cria uma conta para entrar em mundos online.');
    const w = db.worlds.find(x => x.type !== 'local' && (x.id === String(b.id || '') || x.code === String(b.code || '').toUpperCase()));
    if (!w) fail(404, 'Mundo ou código não encontrado.');
    if (w.type === 'private' && String(b.code || '').toUpperCase() !== w.code) fail(403, 'Código de convite inválido.');
    if (game.member(w, account.id)) return send(res, 200, { id: w.id });
    if (w.members.length >= capacityOf(w)) fail(409, 'Este mundo está cheio.');
    w.members.push({ userId: account.id, clubId: null, ready: false }); ensureAll(w);
    game.log(w, `${account.name} entrou no mundo.`); commit(w); return send(res, 200, { id: w.id });
  }
  if (p.startsWith('/api/backup/')) return backupApi(req, res, url, account);
  const m = p.match(new RegExp(`^/api/worlds/([a-f0-9]+)(?:/(${WORLD_ROUTES}))?$`));
  if (!m) fail(404, 'Rota não encontrada.');
  const w = getWorld(account, m[1]), act = m[2] || '';
  const u = actingUser(req, account, w);
  if (act === '' && req.method === 'GET') return send(res, 200, stateForWorld(w, u, account));
  if (act === 'revision' && req.method === 'GET') return send(res, 200, { revision: w.revision || 0, roundsPlayed: w.roundsPlayed, stage: w.stage });
  // Compact live snapshots: the full world is not downloaded every half second.
  if (act === 'live-frame' && req.method === 'GET') {
    if (w.stage !== 'live' || !w.live) return send(res, 200, { stage: w.stage, revision: w.revision || 0, roundsPlayed: w.roundsPlayed });
    const clubId = game.member(w, u.id)?.clubId, match = clubId ? live.ownMatch(w, clubId) : null;
    return send(res, 200, { stage: 'live', revision: w.revision || 0, roundsPlayed: w.roundsPlayed, serverNow: Date.now(), match: live.publicMatch(match) || null, scores: w.live.matches.map(g => ({ id: g.id, minute: g.minute, phase: g.phase, hg: g.hg, ag: g.ag, pens: g.pens || null })) });
  }
  // Position frames of a match (the coach's own one, or any match with ?match=).
  if (act === 'live-frames' && req.method === 'GET') {
    if (w.stage !== 'live' || !w.live) return send(res, 200, { stage: w.stage, frames: [] });
    const wanted = url.searchParams.get('match');
    const clubId = game.member(w, u.id)?.clubId;
    const match = wanted ? w.live.matches.find(x => x.id === wanted) : clubId ? live.ownMatch(w, clubId) : null;
    if (!match) return send(res, 200, { stage: 'live', frames: [] });
    return send(res, 200, { matchId: match.id, ...live.framesSince(match, Number(url.searchParams.get('since') || 0), w) });
  }
  if (act === 'highlights' && req.method === 'GET') return send(res, 200, social.highlights(w, url.searchParams.get('id')));
  if (act === 'stream' && req.method === 'GET') { if (!streams.has(w.id)) streams.set(w.id, new Set()); attachStream(req, res, streams.get(w.id), w.revision || 0); return; }
  if (req.method !== 'POST') fail(405, 'Método inválido.');
  const b = await readJSON(req);
  if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, 'Pedido inválido.');
  const isHost = w.hostId === account.id;
  const ok = (extra = {}) => { commit(w); return send(res, 200, { ok: true, ...extra }); };
  const guard = fn => { try { return fn(); } catch (e) { if (e.code) throw e; fail(409, e.message); } };

  // ---- world management (host)
  if (act === 'options') {
    if (!isHost) fail(403, 'Só o criador do mundo pode mudar as opções.');
    w.options ||= {};
    if (b.speedX !== undefined) {
      const v = Math.round(Number(b.speedX) * 4) / 4;
      if (!(v >= 0.5 && v <= live.MAX_SPEED)) fail(400, `Velocidade entre 0,5x e ${live.MAX_SPEED}x.`);
      w.options.speedX = v;
      if (Object.keys(b).length === 1) return ok(); // the slider during a match: no news item
    }
    if (w.stage === 'live') fail(409, 'Espera pelo fim da jornada.');
    if (b.speed !== undefined) { if (!['cinema', 'normal', 'rapido'].includes(b.speed)) fail(400, 'Velocidade inválida.'); w.options.speed = b.speed; }
    if (b.windows !== undefined) w.options.windows = !!b.windows;
    if (b.quick !== undefined) w.quick = !!b.quick;
    game.log(w, `⚙ Opções do mundo atualizadas${w.quick ? ' (modo rápido)' : ''}${w.options.windows === false ? ' (mercado sempre aberto)' : ''}.`);
    return ok();
  }
  if (act === 'rename-club') {
    // V15: the clubs have made-up names; whoever created the world can rename them (real names included, privately)
    if (!isHost) fail(403, 'Só o criador do mundo pode mudar os nomes dos clubes.');
    if (w.stage === 'live') fail(409, 'Espera pelo fim da jornada.');
    const t = game.club(w, String(b.clubId || '')); if (!t) fail(404, 'Clube inválido.');
    const name = game.cleanText(b.name, 60).replace(/[<>]/g, '').trim();
    if (!name) { t.name = t.baseName || t.name; return ok(); }   // empty: back to the original made-up name
    if (name.length < 2 || name.length > 26) fail(400, 'O nome tem de ter entre 2 e 26 letras.');
    if (w.clubs.some(c => c !== t && c.name.toLowerCase() === name.toLowerCase())) fail(409, 'Já há um clube com esse nome.');
    t.name = name;
    return ok();
  }
  if (act === 'quick') {
    if (!isHost) fail(403, 'Só o criador do mundo pode mudar o modo de jogo.');
    if (w.stage === 'live') fail(409, 'Espera pelo fim da jornada.');
    w.quick = !!b.enabled;
    game.log(w, w.quick ? '⚡ Modo rápido ativado: as jornadas jogam-se em segundos.' : '🎮 Modo de jogo normal: voltas a ver os teus jogos ao vivo.');
    return ok();
  }
  if (act === 'coach-add') {
    if (w.type !== 'local' || !isHost) fail(403, 'Só nos mundos de um jogador podes juntar amigos no mesmo PC.');
    if (w.stage === 'live') fail(409, 'Espera pelo fim da jornada.');
    if (w.members.length >= 8) fail(409, 'Máximo de 8 treinadores no mesmo PC.');
    const name = cleanName(b.name);
    if (w.members.some(x => (x.localName || '').toLowerCase() === name.toLowerCase())) fail(409, 'Já existe um treinador com esse nome.');
    const mm = { userId: 'L' + game.id(), owner: account.id, localName: name, clubId: null, ready: false };
    w.members.push(mm); game.log(w, `👥 ${name} juntou-se ao jogo neste PC.`);
    if (w.mode === 'career') drawCareerClubs(w);
    ensureAll(w);
    return ok({ userId: mm.userId });
  }
  if (act === 'coach-remove') {
    if (w.type !== 'local' || !isHost) fail(403, 'Ação inválida.');
    if (w.stage === 'live') fail(409, 'Espera pelo fim da jornada.');
    const mm = w.members.find(x => x.userId === String(b.userId || '') && x.owner === account.id);
    if (!mm) fail(404, 'Treinador não encontrado.');
    w.members = w.members.filter(x => x !== mm); game.log(w, `👋 ${mm.localName} saiu do jogo.`);
    return ok();
  }
  if (act === 'delete') {
    if (!isHost) fail(403, 'Só o criador pode apagar o mundo.');
    if (w.type !== 'local' && w.members.length > 1) fail(409, 'Este mundo tem outros treinadores: não pode ser apagado.');
    db.worlds = db.worlds.filter(x => x !== w); streams.delete(w.id); commit(); return send(res, 200, { ok: true });
  }

  // ---- live match
  // V15: "Saltar" — the coach has no match to play (or his is over): the matches without human coaches run to the end fast
  if (act === 'live-skip') {
    if (w.stage !== 'live' || !w.live) fail(409, 'Não há partida em curso.');
    const mm = game.member(w, u.id), own = mm?.clubId ? live.ownMatch(w, mm.clubId) : null;
    if (own && own.phase !== 'finished') fail(409, 'O teu jogo ainda está a decorrer.');
    live.skipRound(w);
    return ok();
  }
  if (['live-continue', 'live-sub', 'live-tactics'].includes(act)) {
    if (w.stage !== 'live') fail(409, 'Não há partida em curso.');
    const mm = game.member(w, u.id), match = mm?.clubId ? live.ownMatch(w, mm.clubId) : null;
    if (!match) fail(403, 'Não tens um encontro ativo.');
    const side = live.ownSide(match, mm.clubId);
    let result;
    try {
      if (act === 'live-continue') live.halfContinue(w, match, side);
      if (act === 'live-sub') { if (!['first', 'second', 'halftime', 'injury'].includes(match.phase)) fail(409, 'Não podes substituir nesta fase.'); result = live.applySub(w, match, side, String(b.outId || ''), String(b.inId || '')); }
      if (act === 'live-tactics') live.tacticalChange(w, match, side, b);
    } catch (e) { if (e.code) throw e; fail(409, e.message); }
    return ok(result ? { result } : {});
  }

  // ---- planning
  if (act === 'club') {
    if (w.stage === 'live') fail(409, 'Não podes mudar de clube durante uma partida.');
    const mm = game.member(w, u.id); if (!mm) fail(403, 'Treinador inválido.');
    if (w.mode === 'career' && mm.clubId) fail(403, 'Na carreira o clube é sorteado: para mudar espera por uma proposta.');
    if (mm.ready) fail(409, 'Retira o READY antes de mudar de clube.');
    const t = game.club(w, b.clubId); if (!t) fail(404, 'Clube inválido.');
    if (w.startingDivision === '4' && t.div !== 4) fail(403, 'Este mundo começa exclusivamente na 4.ª Divisão.');
    if (game.owner(w, t.id) && game.owner(w, t.id).userId !== u.id) fail(409, 'Clube já escolhido por outro treinador.');
    if (mm.clubId && w.roundsPlayed > 0) fail(409, 'A época já começou: para mudar de clube espera por uma proposta (Carreira).');
    mm.clubId = t.id; game.log(w, `${u.name} escolheu o ${t.name}.`); ensureAll(w);
    return ok();
  }
  if (act === 'tactics') {
    const { team } = requirePlanning(w, u);
    const form = String(b.formation || team.formation);
    if (!game.own(game.FORMATIONS, form)) fail(400, 'Formação inválida.');
    if (!['Defender', 'Normal', 'Atacar'].includes(b.mentality)) fail(400, 'Comportamento inválido.');
    if (!['Baixa', 'Normal', 'Alta'].includes(b.intensity)) fail(400, 'Intensidade inválida.');
    const previous = team.formation; team.formation = form;
    const error = game.validateLineup(team, b.lineup); if (error) { team.formation = previous; fail(400, error); }
    team.mentality = b.mentality; team.intensity = b.intensity; team.lineup = b.lineup;
    if (b.tactics || b.instructions || 'planB' in b) { try { tactics.setAdvanced(team, b); } catch (e) { fail(400, e.message); } }
    if ('slots' in b) { try { tactics.setSlots(team, b.slots, game.FORMATIONS); } catch (e) { fail(400, e.message); } }
    if ('activeSlot' in b) team.activeSlot = Number.isInteger(b.activeSlot) && b.activeSlot >= 0 && b.activeSlot < 3 ? b.activeSlot : null;
    return ok();
  }
  // V22: one click on the home screen: injured or suspended starters make way for the best fit player of the same position
  if (act === 'lineup-fix') { const { team } = requirePlanning(w, u); const r = guard(() => live.fixLineup(w, team)); return ok({ result: r }); }
  if (act === 'ready') {
    if (w.stage === 'live') fail(409, 'A jornada está em curso.');
    const mm = game.member(w, u.id); if (!mm?.clubId) fail(400, 'Escolhe primeiro um clube.');
    const t = game.club(w, mm.clubId);
    if (game.validateLineup(t, t.lineup)) game.ensureCanPlay(w, t);   // V21: never a dead end (formation change or youth call-ups)
    if (game.validateLineup(t, t.lineup)) fail(400, 'O onze titular não está completo.');
    mm.ready = !!b.ready;
    if (mm.ready && !w.deadline && w.readyTimeoutMinutes > 0) w.deadline = Date.now() + w.readyTimeoutMinutes * 60000;
    if (!w.members.some(x => x.ready)) w.deadline = null;
    const advanced = advanceIfReady(w); commit(w);
    return send(res, 200, { ok: true, advanced, round: w.round });
  }
  if (act === 'chat') { guard(() => social.chat(w, u, b.text)); return ok(); }
  if (act === 'scout') { const mm = game.member(w, u.id); if (!mm?.clubId) fail(400, 'Escolhe primeiro um clube.'); const r = guard(() => youth.scoutPlayer(w, game.club(w, mm.clubId), String(b.playerId || ''))); return ok({ result: r }); }
  if (['academy', 'youth', 'stadium', 'sponsor', 'contract', 'release'].includes(act)) {
    const { team } = requirePlanning(w, u);
    const result = guard(() => {
      if (act === 'academy') return youth.upgradeAcademy(w, team);
      if (act === 'youth') { if (b.action === 'promote') return youth.promote(w, team, String(b.id || '')); if (b.action === 'release') return youth.release(w, team, String(b.id || '')); fail(400, 'Ação inválida.'); }
      if (act === 'stadium') { if (b.action === 'upgrade') return club.upgradeStadium(w, team); if (b.action === 'price') return club.setPrice(team, String(b.price || '')); fail(400, 'Ação inválida.'); }
      if (act === 'sponsor') return club.chooseSponsor(w, team, String(b.kind || ''));
      if (act === 'contract') return club.renew(w, team, String(b.playerId || ''), b.wage, b.years);
      if (act === 'release') return transfers.releasePlayer(w, team, String(b.playerId || ''));
    });
    return ok({ result: result ?? null });
  }
  if (act === 'captain') { const { team } = requirePlanning(w, u); try { features.setCaptains(team, String(b.captainId || ''), String(b.viceId || '')); } catch (e) { fail(400, e.message); } return ok(); }
  if (act === 'physio') { const { team } = requirePlanning(w, u); const r = guard(() => features.physio(w, team, { kind: String(b.kind || ''), playerId: String(b.playerId || '') })); return ok({ result: r }); }
  if (act === 'listing') { const { team } = requirePlanning(w, u); try { features.setListing(w, team, String(b.playerId || ''), b.price); } catch (e) { fail(400, e.message); } return ok(); }
  if (act === 'career') {
    if (w.stage === 'live') fail(409, 'Espera pelo fim dos jogos.');
    const mm = game.member(w, u.id); if (!mm) fail(403, 'Não és treinador neste mundo.'); if (mm.ready) fail(409, 'Retira o READY antes de decidir.');
    guard(() => features.careerAction(w, mm, String(b.action || ''))); return ok();
  }
  if (act === 'auction') {
    const mm = game.member(w, u.id); if (!mm?.clubId) fail(400, 'Escolhe primeiro um clube.');
    const team = game.club(w, mm.clubId);
    guard(() => {
      if (b.action === 'create') { if (w.stage === 'live') fail(409, 'Cria leilões durante a preparação.'); market.createAuction(w, team, String(b.playerId || ''), b.start, b.rounds); }
      else if (b.action === 'bid') market.bid(w, team, String(b.auctionId || ''), b.amount);
      else if (b.action === 'cancel') market.cancel(w, team, String(b.auctionId || ''));
      else fail(400, 'Ação inválida.');
    });
    return ok();
  }
  if (act === 'clause') {
    const { team } = requirePlanning(w, u);
    const result = guard(() => {
      if (b.action === 'pay') { const r = market.payClause(w, team, String(b.playerId || '')); honours.unlock(w, game.member(w, u.id), 'clausula'); return r; }
      if (b.action === 'set') return market.setClause(w, team, String(b.playerId || ''), String(b.level || ''));
      fail(400, 'Ação inválida.');
    });
    return ok({ result: result ?? null });
  }
  if (act === 'staff') { const { team } = requirePlanning(w, u); guard(() => game.staffAction(w, team, String(b.role || ''), String(b.kind || ''))); return ok(); }
  if (act === 'training') { const { team } = requirePlanning(w, u); const r = guard(() => game.training(w, team, b)); return ok({ result: r }); }
  if (act === 'offers') {
    const { team } = requirePlanning(w, u);
    const o = guard(() => transfers.buildOffer(w, team, b));
    w.offers.unshift(o); w.offers = w.offers.slice(0, 150);
    transfers.aiTurn(w, o);
    return ok({ offer: o });
  }
  if (act === 'respond') { const { team } = requirePlanning(w, u); guard(() => transfers.respond(w, team, b)); return ok(); }
  if (act === 'free-agent') { const { team } = requirePlanning(w, u); const r = guard(() => transfers.signFree(w, team, String(b.playerId || ''), b.wage)); return ok({ result: r }); }
  if (act === 'loan-buy') {
    const { team } = requirePlanning(w, u);
    guard(() => transfers.exerciseOption(w, team, String(b.loanId || '')));   // V21: the rules live in transfers.js (tested there)
    return ok();
  }
  fail(404, 'Rota não encontrada.');
}
// ---------------------------------------------------------------- static files
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' data: blob:; worker-src 'self' blob:; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'";
function serveFile(req, res, url) {
  let rel; try { rel = decodeURIComponent(url.pathname); } catch { rel = '/__invalid__'; }
  if (rel === '/' || rel === '/index.html') rel = '/index.html';
  // Security: only plain names (no "..", no hidden ".files", no NUL or backslashes) under public/, and the real path
  // (after symlinks) must still be inside public/
  if (!/^\/[a-zA-Z0-9_\-./]+$/.test(rel) || rel.includes('..') || rel.includes('//') || /\/\./.test(rel)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
  const file = path.join(ROOT, rel);
  const ext = path.extname(file).toLowerCase();
  const inside = f => { try { const real = fs.realpathSync(f); return real === ROOT_REAL || real.startsWith(ROOT_REAL + path.sep); } catch { return false; } };
  if (!file.startsWith(ROOT + path.sep) || !Object.hasOwn(MIME, ext) || !fs.existsSync(file) || !fs.statSync(file).isFile() || !inside(file)) {
    // a single-page app: unknown screens open the game
    if (!ext) { res.writeHead(302, { Location: '/' }); res.end(); return; }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return;
  }
  const immutable = rel.startsWith('/vendor/') || rel.startsWith('/assets/');
  const headers = { 'Content-Type': MIME[ext], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': immutable ? 'public, max-age=604800' : 'no-cache' };
  if (ext === '.html') headers['Content-Security-Policy'] = CSP;
  headers.Vary = 'Accept-Encoding';
  const gz = file + '.gz';
  // the compressed copy is only used while it is at least as new as the file itself (an old .gz once served an old player model)
  if ((ext === '.glb' || (ext === '.json' && rel.startsWith('/assets/'))) && fs.existsSync(gz) && inside(gz) && fs.statSync(gz).mtimeMs >= fs.statSync(file).mtimeMs && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { headers['Content-Encoding'] = 'gzip'; res.writeHead(200, headers); fs.createReadStream(gz).pipe(res); return; }
  res.writeHead(200, headers); fs.createReadStream(file).pipe(res);
}

// Security headers on every response (the page's own CSP is added to HTML files in serveFile).
const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
function securityHeaders(req, res, isApi) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (isApi) res.setHeader('Content-Security-Policy', API_CSP);
  if (viaHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
}
const server = http.createServer(async (req, res) => {
  try {
    // a fixed base: the Host header is never used to build URLs
    const url = new URL(String(req.url || '/'), 'http://localhost');
    const isApi = url.pathname.startsWith('/api/');
    securityHeaders(req, res, isApi);
    if (isApi) await api(req, res, url);
    else if (req.method === 'GET' || req.method === 'HEAD') serveFile(req, res, url);
    else fail(405, 'Método não permitido.');
  } catch (err) {
    const known = Number.isInteger(err.code) && err.code >= 400 && err.code < 600;
    // Security: unexpected errors never send their message (paths, stack details) to the client
    if (!res.headersSent) send(res, known ? err.code : 500, { error: known ? err.message : 'Erro interno.' }, known && err.code === 413 ? { Connection: 'close' } : {});
    else if (!res.writableEnded) res.end();
    if (!known) console.error(err);
  }
});
// Security: slow clients (slowloris) cannot keep a request half-sent forever. Open live streams are responses and
// are not affected. (In the browser build `server` is a plain object and these lines do nothing.)
server.headersTimeout = 20000;
server.requestTimeout = 30000;
server.keepAliveTimeout = 5000;
server.maxHeadersCount = 100;

let lastSave = 0;
// The match engine advances every 100 ms (each match moves according to the wall clock and the world speed).
const check = setInterval(() => {
  const now = Date.now();
  for (const w of db.worlds) {
    try { stepWorld(w, now); } catch (e) { console.error(`Erro no mundo ${w.name}:`, e); }
  }
}, Number(process.env.MATCH_LOOP_MS || 100));
function stepWorld(w, now) {
  {
    if (w.stage === 'live' && w.live) {
      const result = live.tick(w, now);
      if (result.completed) { completeRound(w); commit(w); return; }
      if (result.changed) { w.revision = (w.revision || 0) + 1; clientEvent(w.id, w.revision); }
      if (now - lastSave > 5000) { save(); lastSave = now; }
    } else if (w.deadline && now >= w.deadline) {
      const assigned = w.members.filter(x => x.clubId);
      if (assigned.length >= game.minCoaches(w)) { for (const x of assigned) x.ready = true; live.openRound(w); commit(w); }
      else { w.deadline = null; commit(w); }
    }
  }
}
server.listen(PORT, HOST, () => {
  const url = `http://localhost:${PORT}/#local=${LOCAL_TOKEN}`;
  console.log(`RetroFoot '98 V14 a correr. Abre no navegador deste PC:\n  ${url}\n(Os amigos online usam o endereço do túnel e entram com conta.)`);
  if (process.env.OPEN_BROWSER === '1') {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    require('node:child_process').exec(cmd, () => {});
  }
});
process.on('SIGINT', () => { clearInterval(check); save(); server.close(() => process.exit(0)); });
process.on('SIGTERM', () => { clearInterval(check); save(); server.close(() => process.exit(0)); });

},
"server/live.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// The server owns every ball event, score, lineup and match clock.
// V13: each match is a real 2D simulation (server/engine.js). The browser
// receives compact position frames and draws exactly what the engine did.
const core = require('./core');
const engine = require('./engine');
const features = require('./features');
const tactics = require('./tactics');
const social = require('./social');
const ratings = require('./ratings');
const summary = require('./summary');
const scouting = require('./scouting');

const id = () => core.id();
const clamp = core.clamp;
const SIDE = { home: 0, away: 1 };
const memberTeam = (w, tid) => w.members.some(m => m.clubId === tid);
// Playback speed: 1 = one simulated second per real second. 90 minutes = 270 simulated seconds.
const speed = () => clamp(Number(process.env.MATCH_SPEED || 3), 0.25, 100);
const TICK_HZ = 1 / engine.DT; // 10 engine ticks per simulated second
// Quick mode: the whole round is played in ~15 s, without half-time or injury pauses.
const QUICK_SPEED = 26;
// V14: each world chooses how fast the matches are shown (cinema is best to enjoy the 3D view).
const MAX_SPEED = 4;   // V24: it was 6x: players crossed the screen at 150 km/h (94 mph)
const SPEEDS = { cinema: 1.5, rapido: MAX_SPEED };
// MATCH_SPEED (environment) overrides the world option: used by the automatic tests and by advanced setups.
// V14.1: the speed is a number chosen with a slider (0.5x to 4x; careers saved with more play at 4x), and it can change during the match.
const speedFor = w => w?.quick ? QUICK_SPEED : process.env.MATCH_SPEED ? speed() : Math.min(MAX_SPEED, Number(w?.options?.speedX) || SPEEDS[w?.options?.speed] || 2);
const FRAME_KEEP = 900;

// In-memory frame buffers (never written to disk).
const frameStore = new Map();
function store(mid) { let s = frameStore.get(mid); if (!s) { s = { frames: [], acts: [] }; frameStore.set(mid, s); } if (!s.acts) s.acts = []; return s; }

function clubForSide(w, m, side) { return core.club(w, m[side]); }
function opponent(side) { return side === 'home' ? 'away' : 'home'; }
function humans(w, m) { return ['home', 'away'].filter(s => memberTeam(w, m[s])); }
function lineupPlayers(t, ids) { return ids.map(pid => t.players.find(p => p.id === pid)).filter(Boolean); }

// V21: injured or suspended (sent off in the club's last match)
const unavailable = p => (p.injury || 0) > 0 || (p.susp || 0) > 0;
function botLineup(t) {
  // AI clubs leave injured and suspended players out when possible.
  tactics.applyStyle(t);   // V25: the club's own style, formation included
  const counts = core.FORMATIONS[t.formation] || core.FORMATIONS['4-4-2'];
  const out = [];
  ['G', 'D', 'M', 'A'].forEach((pos, i) => {
    const ps = t.players.filter(p => p.pos === pos).sort((a, b) => unavailable(a) - unavailable(b) || b.skill - a.skill);
    out.push(...ps.slice(0, counts[i]).map(p => p.id));
  });
  if (out.length === 11) t.lineup = out;
}
/**
 * V21: the eleven a club really starts with. A coach's saved line-up is not touched, but a suspended player never
 * plays and an injured one only when nobody fit can take his place (same position first; for a suspended outfield
 * player, anyone fit who is not a keeper). AI clubs short in one line go through the same rule.
 */
function matchLineup(w, t, swaps) {
  const plan = kickoffPlan(t);
  for (const x of plan.swaps) {
    if (!x.inId) continue;
    if (memberTeam(w, t.id)) core.log(w, `${x.why === 'susp' ? '🟥' : '🚑'} ${t.name}: ${x.outName} está ${x.why === 'susp' ? 'castigado' : 'lesionado'} e não joga; entra ${x.inName} no onze.`);
  }
  swaps?.push(...plan.swaps);
  return plan.ids;
}
/**
 * V22: the same rule without side effects, so the coach can be told before the match (home screen, tactics) and at
 * kick-off (match page) who is swapped and why. `inId` is null when nobody can take the place (the starter plays).
 */
function kickoffPlan(t) {
  const ids = [...(t.lineup || [])], swaps = [];
  for (const [i, pid] of ids.entries()) {
    const p = t.players.find(x => x.id === pid); if (!p || !unavailable(p)) continue;
    const bench = t.players.filter(q => !ids.includes(q.id) && !unavailable(q)).sort((a, b) => b.skill - a.skill);
    const sub = bench.find(q => q.pos === p.pos) || (p.susp > 0 && p.pos !== 'G' ? bench.find(q => q.pos !== 'G') : null);
    swaps.push({ outId: p.id, outName: p.name, why: p.susp > 0 ? 'susp' : 'injury', inId: sub?.id || null, inName: sub?.name || null, samePos: !!sub && sub.pos === p.pos });
    if (sub) ids[i] = sub.id;
  }
  return { ids, swaps };
}
/** V22: "trocar pelo melhor disponível" — the swaps of the same position go into the saved eleven (tactic spots follow). */
function fixLineup(w, t) {
  const done = [];
  for (const x of kickoffPlan(t).swaps) {
    if (!x.inId || !x.samePos) continue;
    t.lineup[t.lineup.indexOf(x.outId)] = x.inId;
    if (t.instructions?.[x.outId]) { t.instructions[x.inId] = t.instructions[x.outId]; delete t.instructions[x.outId]; }
    for (const k of Object.keys(t.tactics?.setp || {})) if (t.tactics.setp[k] === x.outId) delete t.tactics.setp[k];
    done.push(x);
  }
  if (!done.length) throw Error('Não há suplente disponível da mesma posição. Muda a formação ou o onze na Tática.');
  return done;
}

function newEngine(w, m) {
  const a = core.club(w, m.home), b = core.club(w, m.away);
  const teams = [a, b].map((t, i) => { const ids = m.lineups[i ? 'away' : 'home']; if (!t.tactics && !memberTeam(w, t.id)) tactics.applyStyle(t, t.formation); return { formation: t.formation, mentality: t.mentality, intensity: t.intensity, tactics: t.tactics, instructions: t.instructions, spirit: features.spirit(t, ids), players: lineupPlayers(t, ids) }; });
  m.derby = social.derbyOf(w, a, b);
  if (m.derby) teams[0].derby = teams[1].derby = true;
  const seed = (parseInt(String(m.id).slice(0, 8), 16) ^ (Date.now() & 0xffffffff)) >>> 0;
  const e = engine.create(teams, seed);
  e.teamNames = [a.name, b.name];
  e.wall = Date.now();
  e.shown = scouting.shown(teams);   // V25: what both sides show at kick-off, for the opponent reports of the next rounds
  return e;
}

function openRound(w) {
  if (w.stage === 'live') throw Error('A jornada já está a decorrer.');
  // V21: injuries are counted down when a round ends (round.recover), so "1 jornada" means one match missed
  core.ensureSquads(w);
  for (const t of w.clubs) if (!memberTeam(w, t.id)) botLineup(t);
  const matches = [];
  // V13: a cup round (Taça Nacional / Taça da Liga) replaces the league round when one is queued
  const cupRound = features.cupFixtures(w);
  const list = cupRound ? cupRound.pairs.map(p => ({ ...p, div: 0 })) : [0, 1, 2, 3].flatMap(d => (w.fixtures[d]?.[w.round] || []).map(f => ({ ...f, div: d + 1 })));
  for (const f of list) {
    const a = core.club(w, f.home), b = core.club(w, f.away);
    const m = {
      id: id(), division: f.div, cup: cupRound ? cupRound.cup.key : null, cupName: cupRound ? cupRound.cup.name : null, cupStage: cupRound ? cupRound.cup.draw.stage : null, home: a.id, away: b.id, minute: 0, phase: 'first', hg: 0, ag: 0,
      events: [{ minute: 0, type: 'whistle', text: 'Tudo pronto para o início da partida.' }],
      shots: { home: 0, away: 0 }, shotsOnTarget: { home: 0, away: 0 }, passes: { home: 0, away: 0 }, accuratePasses: { home: 0, away: 0 },
      xg: { home: 0, away: 0 }, possession: { home: 50, away: 50 }, substitutions: { home: 0, away: 0 },
      corners: { home: 0, away: 0 }, fouls: { home: 0, away: 0 }, offsides: { home: 0, away: 0 },
      halfReady: { home: false, away: false }, halfDeadline: null, pauseDeadline: null, pausedSide: null,
      swaps: { home: [], away: [] },   // V22: starters replaced at kick-off (injured or suspended), shown to the coach
      lineups: null, injured: [], subbedOut: [], decisions: {},
      ballSide: 'home', ballX: 50, ballY: 50, lastActorId: null, lastAction: 'kickoff', motion: null, heatmap: Array(96).fill(0)
    };
    m.lineups = { home: matchLineup(w, a, m.swaps.home), away: matchLineup(w, b, m.swaps.away) };
    for (const side of ['home', 'away']) for (const x of m.swaps[side]) if (x.inId && memberTeam(w, m[side])) m.events.push({ minute: 0, tick: 0, type: 'sub', side, playerId: null, text: `${x.outName} está ${x.why === 'susp' ? 'castigado' : 'lesionado'} e não joga: ${x.inName} entra no onze do ${core.club(w, m[side]).name}.` });
    m.eng = newEngine(w, m);
    if (m.derby) m.events.push({ minute: 0, tick: 0, type: 'whistle', text: m.derby === 'Dérbi' ? `🔥 Dérbi! ${a.name} contra ${b.name}: estádio a ferver.` : `⚔ Duelo de treinadores: ${a.name} contra ${b.name}.` });
    matches.push(m);
  }
  w.live = { startedAt: Date.now(), matches, speed: speedFor(w), quick: !!w.quick, cup: cupRound ? cupRound.cup.key : null, cupName: cupRound ? cupRound.cup.name : null, cupStage: cupRound ? cupRound.cup.draw.stage : null };
  w.stage = 'live'; w.deadline = null;
  for (const mm of w.members) mm.ready = false;
  core.log(w, cupRound ? `${cupRound.cup.name} — ${cupRound.cup.draw.stage}: ${matches.length} jogos em 2D.` : `A jornada ${w.round + 1} começou: ${matches.length} partidas 2D em simultâneo.`);
  return matches;
}

function add(m, type, text, side, player) {
  const minute = m.eng && (m.phase === 'first' || m.phase === 'second' || m.phase === 'injury') ? engine.minuteLabel(m.eng) : m.minute;
  m.events.push({ minute, tick: m.eng?.tick, type, text, side, playerId: player?.id || null, res: type === 'injury' ? 'injury' : undefined });
  summary.onEvent(m, m.events.at(-1));   // V25: changes and injuries for the end-of-match summary
  if (m.events.length > 80) m.events.shift();
}

function ensureEliteState(w, m) {
  // Backwards compatible with older saves (V12.x matches already in progress).
  for (const key of ['shotsOnTarget', 'passes', 'accuratePasses', 'xg', 'corners', 'fouls', 'offsides', 'shots', 'possession', 'substitutions']) {
    if (!m[key] || typeof m[key] !== 'object') m[key] = { home: 0, away: 0 };
    for (const side of ['home', 'away']) if (!Number.isFinite(Number(m[key][side]))) m[key][side] = 0;
  }
  if (!Array.isArray(m.heatmap) || m.heatmap.length !== 96) m.heatmap = Array(96).fill(0);
  if (!Array.isArray(m.subbedOut)) m.subbedOut = [];
  if (!Array.isArray(m.injured)) m.injured = [];
  if (!m.lastAction) m.lastAction = 'pass';
  if (!m.eng || m.eng.v !== 13) {
    m.eng = newEngine(w, m);
    if (m.minute >= 45 && m.phase !== 'first') engine.halfTime(m.eng);
    m.eng.clock = Math.max(m.eng.clock, m.minute * 60);
  }
}

function setEngineMeta(e, m) { Object.defineProperty(e, 'm', { value: m, writable: true, enumerable: false, configurable: true }); }

/** Advance a match by one engine tick; returns true when something visible to the UI changed. */
function runTick(w, m, now) {
  const e = m.eng;
  setEngineMeta(e, m);
  const before = m.events.length + ':' + m.hg + ':' + m.ag + ':' + m.minute;
  const lastEv = m.events[m.events.length - 1];
  engine.tick(e, m);
  if (e.restart && m.pendingSubs?.length) flushSubs(w, m); // ball out of play: make the changes now
  const fr = engine.frame(e);
  store(m.id).frames.push(fr);
  // V16: the ball actions of this tick (kick, touch, save, tackle…), kept next to the frames and keyed by tick
  const acts = engine.drainActions(e);
  if (acts.length) { const sa = store(m.id).acts; for (const a of acts) sa.push(a); const ros = engine.roster(e); ratings.feed(m, acts, ros); summary.feed(m, acts, ros); }
  social.feed(w, m, fr);
  for (let k = m.events.lastIndexOf(lastEv) + 1; k < m.events.length; k++) {
    const ev = m.events[k];
    if (ev.type === 'goal') social.capture(w, m, ev, store(m.id).frames, engine.roster(e));
    ratings.onEvent(m, ev, engine.roster(e)); summary.onEvent(m, ev);
    // V14.4: per-player goals and shots for the live player list (the commentary keeps only the last 80 lines)
    if (ev.playerId && (ev.type === 'goal' || ev.type === 'shot' || ev.type === 'penalty-miss')) {
      const ps = (m.pstats ||= {}), r = (ps[ev.playerId] ||= { g: 0, sh: 0 });
      r.sh++;
      if (ev.type === 'goal' && ev.scorerId !== null) r.g++;
    }
  }
  const fs = store(m.id).frames; if (fs.length > FRAME_KEEP) fs.splice(0, fs.length - FRAME_KEEP);
  { const sa = store(m.id).acts, t0 = fs[0]?.[0] ?? 0; let k = 0; while (k < sa.length && sa[k][0] < t0) k++; if (k) sa.splice(0, k); }
  const half = e.half;
  m.minute = Math.min(half === 1 ? 45 : 90, Math.floor(e.clock / 60));
  // compat fields for older clients / tests
  const b = e.ball, carrier = b.own >= 0 ? e.players[b.own] : null;
  const toPct = (v, max) => clamp(Math.round(v / max * 1000) / 10, 0, 100);
  m.ballX = toPct(b.x, engine.W); m.ballY = toPct(b.y, engine.H); m.ballSide = e.poss === 0 ? 'home' : 'away';
  m.lastActorId = carrier?.id || null;
  m.motion = { minute: m.minute, side: m.ballSide, actorId: m.lastActorId, kind: m.lastAction, fromX: m.ballX, fromY: m.ballY, toX: m.ballX, toY: m.ballY };
  const last = m.events.at(-1); if (last) m.lastAction = last.type;
  // injuries reported by the engine
  if (e.injuryNow) {
    const pid = e.injuryNow; e.injuryNow = null;
    const side = e.players.find(p => p.id === pid)?.s === 0 ? 'home' : 'away';
    const t = clubForSide(w, m, side), hurt = t.players.find(p => p.id === pid);
    if (hurt && !m.injured.includes(pid)) {
      hurt.injury = Math.max(hurt.injury || 0, 1 + Math.floor(Math.random() * 2));
      m.injured.push(pid);
      add(m, 'injury', `Lesão de ${hurt.name}. É possível substituí-lo.`, side, hurt);
      if (memberTeam(w, m[side]) && m.substitutions[side] < 3 && !w.quick) {
        m.phase = 'injury'; m.pausedSide = side; m.pauseDeadline = now + Math.max(500, Number(process.env.MATCH_INJURY_WAIT_MS || 30000)); flushSubs(w, m);
      } else if (!memberTeam(w, m[side]) || w.quick) { if (!botReplace(w, m, side, pid)) autoInjurySub(w, m, side); }
    }
  }
  // AI coaching for clubs without a human coach
  if (m.minute !== Number(before.split(':')[3])) botCoach(w, m);
  if (half === 1 && e.clock >= 2700 && m.phase === 'first' && (!engine.dangerous(e) || e.clock >= 2700 + engine.MAX_EXTRA)) {
    m.minute = 45; m.phase = 'halftime';
    m.halfReady = { home: !memberTeam(w, m.home), away: !memberTeam(w, m.away) };
    m.halfDeadline = now + Math.max(500, Number(process.env.MATCH_HALF_WAIT_MS || (w.type === 'local' ? 40000 : 60000)));
    m.lastAction = 'halftime'; add(m, 'whistle', `INTERVALO — ${m.hg}–${m.ag}.`);
    engine.halfTime(e);
    flushSubs(w, m);
    store(m.id).frames.push(engine.frame(e));
    if (humans(w, m).length === 0 || w.quick) { m.phase = 'second'; m.halfDeadline = null; add(m, 'whistle', 'Começou a segunda parte!'); }
  }
  if (half === 2 && e.clock >= 5400 && m.phase !== 'finished' && (!engine.dangerous(e) || e.clock >= 5400 + engine.MAX_EXTRA)) {
    m.minute = 90; m.phase = 'finished'; m.lastAction = 'finished';
    add(m, 'whistle', `Final da partida — ${m.hg}–${m.ag}.`);
    if (m.cup && m.hg === m.ag) penaltyShootout(w, m);
    recordForm(w, m);
    restoreTactics(w, m);
  }
  return before !== m.events.length + ':' + m.hg + ':' + m.ag + ':' + m.minute;
}

/** V16: each player keeps his last 5 match ratings (with goals and assists) for the profile's form chart. */
function recordForm(w, m) {
  for (const side of ['home', 'away']) {
    const t = clubForSide(w, m, side); if (!t) continue;
    const ids = new Set([...(m.lineups?.[side] || []), ...(m.subbedOut || [])]);
    for (const p of t.players) {
      if (!ids.has(p.id) || m.rt?.[p.id] === undefined) continue;
      const g = m.events.filter(e => e.type === 'goal' && e.scorerId === p.id).length, a = m.events.filter(e => e.type === 'goal' && e.assistId === p.id).length;
      p.form = [...(p.form || []), { r: m.rt[p.id], g, a }].slice(-5);
    }
  }
}

/** Cup ties level after 90 minutes are decided on penalties. */
function penaltyShootout(w, m) {
  const takers = side => { const t = clubForSide(w, m, side), off = new Set(m.eng?.players.filter(p => p.off).map(p => p.id) || []); return m.lineups[side].map(id => t.players.find(p => p.id === id)).filter(p => p && !off.has(p.id)).sort((a, b) => (b.stats?.shot || b.skill) - (a.stats?.shot || a.skill)); };
  const keeper = side => takers(side).find(p => p.pos === 'G');
  const H = takers('home'), A = takers('away'), kH = keeper('home'), kA = keeper('away');
  const pens = { home: 0, away: 0 };
  const kick = (p, k) => Math.random() < clamp(0.74 + ((p.stats?.shot || p.skill) - 30) * 0.004 - ((k?.stats?.keeping || 25) - 30) * 0.004, 0.55, 0.92);
  let i = 0;
  for (; i < 5; i++) { // best of five, stopping as soon as it is decided
    if (kick(H[i % H.length], kA)) pens.home++;
    if (pens.home > pens.away + (5 - i) || pens.away > pens.home + (4 - i)) break;
    if (kick(A[i % A.length], kH)) pens.away++;
    if (pens.home > pens.away + (4 - i) || pens.away > pens.home + (4 - i)) break;
  }
  for (i = 5; pens.home === pens.away && i < 40; i++) { // sudden death
    if (kick(H[i % H.length], kA)) pens.home++;
    if (kick(A[i % A.length], kH)) pens.away++;
  }
  m.pens = pens;
  const winner = core.club(w, pens.home > pens.away ? m.home : m.away);
  add(m, 'whistle', `Desempate por penáltis: ${pens.home}–${pens.away}. Passa o ${winner.name}!`);
}

function autoInjurySub(w, m, side) {
  if (m.substitutions[side] >= 3) return false;
  const t = clubForSide(w, m, side), lineup = m.lineups[side];
  const outId = (m.injured || []).find(id => lineup.includes(id) && !m.eng?.players.find(p => p.id === id)?.off);
  if (!outId || (m.pendingSubs || []).some(x => x.outId === outId)) return false;
  const out = t.players.find(p => p.id === outId);
  const free = t.players.filter(p => !lineup.includes(p.id) && !unavailable(p) && !(m.subbedOut || []).includes(p.id) && !(m.pendingSubs || []).some(x => x.inId === p.id));
  const keeperOk = p => out.pos === 'G' || p.pos !== 'G';   // a keeper only comes on for a keeper
  const pick = free.filter(p => p.pos === out.pos).sort((a, b) => b.skill - a.skill)[0] || free.filter(keeperOk).sort((a, b) => b.skill - a.skill)[0];
  if (!pick) return false;
  doSub(w, m, side, outId, pick.id);
  if (pick.pos !== out.pos) add(m, 'tactics', `${pick.name} entra fora da posição para o lugar de ${out.name}.`, side, pick);
  return true;
}

function botReplace(w, m, side, outId) {
  const pend = (m.pendingSubs || []).filter(x => x.side === side);
  if (m.substitutions[side] + pend.length >= 3 || pend.some(x => x.outId === outId)) return false;
  const t = clubForSide(w, m, side), out = t.players.find(p => p.id === outId);
  const ep = m.eng.players.find(p => p.id === outId);
  if (!out || !ep || ep.off) return false;
  const replacement = t.players.filter(p => p.pos === out.pos && !m.lineups[side].includes(p.id) && !unavailable(p) && !m.subbedOut.includes(p.id) && !pend.some(x => x.inId === p.id)).sort((a, b) => b.skill - a.skill)[0];
  if (!replacement) return false;
  try { applySub(w, m, side, outId, replacement.id); } catch { return false; }
  return true;
}

function botCoach(w, m) {
  for (const side of ['home', 'away']) {
    // plan B (human coaches set it before the match; it switches on by itself)
    const pb = tactics.checkPlanB(clubForSide(w, m, side), m, side);
    if (pb) { engine.setTactics(m.eng, SIDE[side], pb); add(m, 'tactics', `Plano B ativado: ${pb.m.toLowerCase()}, ritmo ${pb.tempo.toLowerCase()}, passe ${pb.pass.toLowerCase()}.`, side); }
    if (memberTeam(w, m[side])) continue;
    const e = m.eng, s = SIDE[side];
    // substitutions for tired or injured players from minute 58
    if (m.minute >= 58 && m.minute % 4 === 0 && m.substitutions[side] < 3) {
      const waiting = new Set((m.pendingSubs || []).filter(x => x.side === side).map(x => x.outId));
      const mine = e.players.filter(p => p.s === s && !p.off && p.pos !== 'G' && !waiting.has(p.id));
      // injured or worn out first; from minute 60 also fresh legs for the most tired (like a real bench)
      const used = m.substitutions[side] + waiting.size;
      const plan = m.minute >= 75 ? 3 : m.minute >= 66 ? 2 : 1;
      const tired = mine.filter(p => p.inj || p.en < 0.66).sort((a, b) => a.en - b.en)[0]
        || (m.minute >= 60 && used < plan ? mine.filter(p => p.en < 0.86).sort((a, b) => a.en - b.en)[0] : null);
      if (tired) botReplace(w, m, side, tired.id);
    }
    // tactical reaction late in the game (match-local, the club settings are not changed)
    const diff = side === 'home' ? m.hg - m.ag : m.ag - m.hg;
    if (m.minute === 68 && diff < 0) engine.setTactics(e, s, 'Atacar', 'Alta');
    if (m.minute === 80 && diff > 0) engine.setTactics(e, s, 'Defender', 'Normal');
  }
}

// Substitutions wait for the ball to go out of play (or a stoppage) before the change happens on the pitch.
function applySub(w, m, side, outId, inId) {
  const t = clubForSide(w, m, side);
  const pend = (m.pendingSubs ||= []);
  if (m.substitutions[side] + pend.filter(x => x.side === side).length >= 3) throw Error('Só são permitidas três substituições por equipa.');
  if (pend.some(x => x.outId === outId || x.inId === inId)) throw Error('Esse jogador já está numa substituição à espera.');
  if (!m.lineups[side].includes(outId)) throw Error('O jogador a sair não está em campo.');
  const exiting = t.players.find(p => p.id === outId), incoming = t.players.find(p => p.id === inId);
  if (!incoming || m.lineups[side].includes(inId) || !exiting) throw Error('Suplente inválido.');
  if (incoming.pos !== exiting.pos) throw Error('Escolhe um suplente da mesma posição.');
  if ((incoming.injury || 0) > 0) throw Error('Este suplente está lesionado.');
  if ((incoming.susp || 0) > 0) throw Error('Este suplente está castigado e não pode jogar.');
  if ((m.subbedOut || []).includes(inId)) throw Error('Esse jogador já foi substituído neste jogo.');
  const ep = m.eng?.players.find(p => p.id === outId);
  if (ep?.off) throw Error('Um jogador expulso não pode ser substituído.');
  const ballLive = m.eng && (m.phase === 'first' || m.phase === 'second') && !m.eng.restart;
  if (ballLive) {
    pend.push({ side, outId, inId });
    add(m, 'subwait', `${t.name}: ${incoming.name} está pronto para entrar para o lugar de ${exiting.name}. A troca faz-se quando a bola sair.`, side, incoming);
    return { pending: true };
  }
  doSub(w, m, side, outId, inId);
  return { pending: false };
}
function doSub(w, m, side, outId, inId) {
  const t = clubForSide(w, m, side);
  const exiting = t.players.find(p => p.id === outId), incoming = t.players.find(p => p.id === inId);
  if (!exiting || !incoming || !m.lineups[side].includes(outId) || m.eng?.players.find(p => p.id === outId)?.off) return false;
  m.lineups[side][m.lineups[side].indexOf(outId)] = inId; m.substitutions[side]++;
  (m.subbedOut ||= []).push(outId);
  if (m.eng) engine.substitute(m.eng, SIDE[side], outId, incoming);
  add(m, 'sub', `Substituição no ${t.name}: sai ${exiting.name}, entra ${incoming.name}.`, side, incoming);
  if (m.phase === 'injury' && m.pausedSide === side && m.injured.includes(outId)) { m.phase = m.eng?.half === 2 ? 'second' : 'first'; m.pauseDeadline = null; m.pausedSide = null; if (m.eng) m.eng.wall = Date.now(); }
  return true;
}
function flushSubs(w, m) {
  if (!m.pendingSubs?.length) return;
  const list = m.pendingSubs; m.pendingSubs = [];
  for (const x of list) doSub(w, m, x.side, x.outId, x.inId);
}

function halfContinue(w, m, side) {
  if (m.phase !== 'halftime') throw Error('Não estamos no intervalo.');
  m.halfReady[side] = true;
  if (humans(w, m).every(s => m.halfReady[s])) { m.phase = 'second'; m.halfDeadline = null; if (m.eng) m.eng.wall = Date.now(); add(m, 'whistle', 'Começou a segunda parte!'); }
}

function restoreTactics(w, m) {
  for (const [side, snap] of Object.entries(m.tacSnap || {})) {
    const t = clubForSide(w, m, side); if (!t || !snap) continue;
    t.mentality = snap.mentality; t.intensity = snap.intensity; t.tactics = snap.tactics;
  }
  m.tacSnap = null;
}

function tacticalChange(w, m, side, { mentality, intensity, line, tempo, width, pass, trap }) {
  const t = clubForSide(w, m, side);
  if (!['Defender', 'Normal', 'Atacar'].includes(mentality) || !['Baixa', 'Normal', 'Alta'].includes(intensity)) throw Error('Tática inválida.');
  if (!['halftime', 'first', 'second', 'injury'].includes(m.phase)) throw Error('A partida terminou.');
  // V19: touchline changes last only for this match — keep what the manager set before kick-off and put it back at full time
  m.tacSnap = m.tacSnap || {};
  if (!m.tacSnap[side]) m.tacSnap[side] = { mentality: t.mentality, intensity: t.intensity, tactics: JSON.parse(JSON.stringify(t.tactics || {})) };
  t.mentality = mentality; t.intensity = intensity;
  const extra = {};
  if (tactics.OPTIONS.line.includes(line)) extra.line = line;
  if (tactics.OPTIONS.tempo.includes(tempo)) extra.tempo = tempo;
  if (tactics.OPTIONS.width.includes(width)) extra.width = width;
  if (tactics.OPTIONS.pass.includes(pass)) extra.pass = pass;
  if (trap !== undefined) extra.trap = !!trap;
  t.tactics = { ...(t.tactics || {}), ...extra };
  if (m.eng) engine.setTactics(m.eng, SIDE[side], { m: mentality, i: intensity, ...extra });
  add(m, 'tactics', `Alteração tática: ${mentality.toLowerCase()}, intensidade ${intensity.toLowerCase()}${extra.tempo ? ', ritmo ' + extra.tempo.toLowerCase() : ''}${extra.line ? ', linha ' + extra.line.toLowerCase() : ''}.`, side);
}

function handlePauses(m, now, w) {
  if (m.phase === 'halftime') {
    if (m.halfDeadline && now >= m.halfDeadline) { m.phase = 'second'; m.halfDeadline = null; if (m.eng) m.eng.wall = now; add(m, 'whistle', 'Começou a segunda parte (tempo limite).'); return true; }
    return false;
  }
  if (m.phase === 'injury') {
    if (m.pauseDeadline && now >= m.pauseDeadline) {
      // V16: the coach did not react in time — the injured player is replaced automatically
      // (someone from the same position; if there is nobody, any fit substitute)
      if (w && m.pausedSide) autoInjurySub(w, m, m.pausedSide);
      m.phase = m.eng?.half === 2 ? 'second' : 'first'; m.pauseDeadline = null; m.pausedSide = null; if (m.eng) m.eng.wall = now; add(m, 'whistle', 'A partida recomeçou após a assistência médica.'); return true; }
    return false;
  }
  return null;
}

/** Play exactly one game minute (used by tests and tools). */
function stepMatch(w, m, now = Date.now()) {
  if (m.phase === 'finished') return false;
  ensureEliteState(w, m);
  const paused = handlePauses(m, now, w);
  if (paused !== null) return paused;
  // allow external clock jumps (tests set m.minute directly)
  const e = m.eng;
  if (m.minute >= 45 && e.half === 1 && m.phase !== 'first') { engine.halfTime(e); }
  if (m.minute * 60 > e.clock) e.clock = m.minute * 60;
  const start = m.minute;
  // past 45'/90' the referee may wait for a dangerous move to finish: keep playing until he blows
  const overtime = () => (m.phase === 'first' && e.clock >= 2700) || (m.phase === 'second' && e.clock >= 5400);
  for (let i = 0; i < engine.TICKS_PER_MIN * 8 && (m.minute === start || overtime()) && (m.phase === 'first' || m.phase === 'second'); i++) runTick(w, m, now);
  return true;
}

/** Real-time loop: advances each match according to wall-clock time. */
function tick(w, now = Date.now()) {
  if (w.stage !== 'live' || !w.live) return { changed: false, completed: false };
  let changed = false;
  const rate = TICK_HZ * speedFor(w) / 1000;
  // V14.4: the referee waits a moment before the first whistle, so the 3D has time to load and nobody misses the kick-off
  const hold = !w.quick && now < (w.live.startedAt || 0) + Number(process.env.MATCH_KICKOFF_HOLD_MS ?? 3000);
  for (const m of w.live.matches) {
    if (m.phase === 'finished') continue;
    if (hold && !w.live.skip) { if (m.eng) m.eng.wall = now; continue; }
    ensureEliteState(w, m);
    const e = m.eng;
    const paused = handlePauses(m, now, w);
    if (paused !== null) { e.wall = now; changed = paused || changed; continue; }
    const due = (now - (e.wall || now)) * rate + (e.acc || 0);
    let n = Math.floor(due); e.acc = due - n; e.wall = now;
    if (n > 60) { n = 60; e.acc = 0; }
    for (let i = 0; i < n && (m.phase === 'first' || m.phase === 'second'); i++) changed = runTick(w, m, now) || changed;
  }
  if (w.live.skip) changed = fastForward(w, now) || changed;
  // V23: the picture runs ~2 s behind the engine (more after a replay): the round closed while the coach was still
  // watching the last seconds of his match. It waits for the final whistle, and longer for a late goal and its replay
  const HOLD = w.quick || w.live.skip ? 0 : Number(process.env.MATCH_END_HOLD_MS ?? 6000);
  for (const m of w.live.matches) if (m.phase === 'finished' && !m.doneAt) m.doneAt = now;
  const mine = w.live.matches.filter(m => humans(w, m).length), seen = mine.length ? mine : w.live.matches;
  const late = m => m.eng && m.events.some(e => e.type === 'goal' && e.tick > m.eng.tick - 12 * TICK_HZ * speedFor(w));
  const completed = w.live.matches.every(m => m.phase === 'finished') && seen.every(m => now - m.doneAt >= (HOLD && late(m) ? HOLD + 12000 : HOLD));
  return { changed, completed };
}

/** V15 "Saltar": play the matches without human coaches to the end, a slice of time per loop so the server keeps answering. */
function skipRound(w) { if (w.live) w.live.skip = true; }
function fastForward(w, now, budgetMs = 35) {
  const fast = w.live.matches.filter(m => m.phase !== 'finished' && humans(w, m).length === 0);
  if (!fast.length) return false;
  const until = Date.now() + budgetMs;
  let progressed = true;
  while (progressed && Date.now() < until) {
    progressed = false;
    for (const m of fast) {
      if (m.phase === 'finished') continue;
      if (Date.now() >= until) break;
      ensureEliteState(w, m);
      if (m.phase === 'halftime' || m.phase === 'injury') {
        // no coach to wait for: the pause ends at once
        if (handlePauses(m, Infinity, w) === false) { m.phase = m.phase === 'halftime' || m.eng?.half === 2 ? 'second' : 'first'; m.halfDeadline = null; m.pauseDeadline = null; m.pausedSide = null; }
      }
      for (let i = 0; i < 100 && (m.phase === 'first' || m.phase === 'second'); i++) runTick(w, m, now);
      if (m.eng) { m.eng.wall = now; m.eng.acc = 0; }
      progressed = true;
    }
  }
  return true;
}

function results(w) {
  return w.live.matches.map(m => ({
    home: m.home, away: m.away, hg: m.hg, ag: m.ag, pens: m.pens || null, cup: m.cup || null,
    scorersH: m.events.filter(e => e.type === 'goal' && e.side === 'home').map(e => e.text),
    scorersA: m.events.filter(e => e.type === 'goal' && e.side === 'away').map(e => e.text)
  }));
}
function ownMatch(w, tid) { return w.live?.matches.find(m => m.home === tid || m.away === tid); }
function ownSide(m, tid) { return m.home === tid ? 'home' : m.away === tid ? 'away' : null; }

/** Match object without the engine internals, plus each player's condition (%). */
function publicMatch(m) {
  if (!m) return null;
  const { eng, tacSnap, ...rest } = m;   // V25: tacSnap is a coach's saved tactic: it stays here
  if (eng) { rest.condition = engine.energies(eng); rest.sentOff = eng.players.filter(p => p.off).map(p => p.id); rest.cards = Object.fromEntries(eng.players.filter(p => p.yc).map(p => [p.id, p.yc])); }
  return rest;
}

/** Position frames newer than `since` (engine tick). */
function framesSince(m, since, w) {
  const fs = store(m.id).frames;
  let out = fs;
  if (Number.isFinite(since) && since > 0) { const i = fs.findIndex(f => f[0] > since); out = i < 0 ? [] : fs.slice(i); }
  // V23: only a view that has just opened starts near the present. One that is following gets everything it missed: the cut
  // to 160 frames left a hole whenever the browser fell behind (2.7 s at 6x) and the match jumped over it
  if (out.length > 160 && !(since > 0)) out = out.slice(-160);
  if (!out.length && m.eng && (!fs.length || !(since > 0))) out = [engine.frame(m.eng)];
  const from = out.length ? out[0][0] - 40 : (m.eng?.tick || 0) - 40;
  const moments = m.events.filter(e => e.res && e.tick >= from).map(e => ({ tick: e.tick, res: e.res, text: e.text, pid: e.playerId || undefined, off: e.off }));
  // V16: ball actions inside the frames sent (same ticks), see engine.ACT_FIELDS; older clients ignore them
  const t0 = out.length ? out[0][0] : Infinity, t1 = out.length ? out[out.length - 1][0] : -Infinity;
  const acts = (store(m.id).acts || []).filter(a => a[0] >= t0 && a[0] <= t1 && !(since > 0 && a[0] <= since));
  return { frames: out, moments, acts, roster: m.eng ? engine.roster(m.eng) : [], hz: TICK_HZ * speedFor(w), half: m.eng?.half || 1, phase: m.phase, hg: m.hg, ag: m.ag, minute: m.minute, possession: m.possession };
}
function clearFrames(w) { for (const m of w.live?.matches || []) frameStore.delete(m.id); }

module.exports = { kickoffPlan, fixLineup, speedFor, SPEEDS, MAX_SPEED, openRound, tick, skipRound, stepMatch, results, ownMatch, ownSide, applySub, halfContinue, tacticalChange, publicMatch, framesSince, clearFrames, speed };

},
"server/market.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// RetroFoot '98 V13.2 · Mercado disputado: leilões ao vivo entre treinadores (e IA) e cláusulas de rescisão.
const core = require('./core');
const clamp = core.clamp;
const CAP = { 1: 50, 2: 43, 3: 35, 4: 27 };
const CLAUSE = { Baixa: { k: 1.6, wage: 0.9 }, Normal: { k: 2.5, wage: 1 }, Alta: { k: 4, wage: 1.25 } };
const isHuman = (w, clubId) => w.members.some(m => m.clubId === clubId);
const findPlayer = (w, pid) => { for (const c of w.clubs) { const p = c.players.find(x => x.id === pid); if (p) return { c, p }; } return null; };

// ---------------------------------------------------------------- release clauses
function clauseOf(w, c, p) {
  if (!isHuman(w, c.id)) return Math.round(core.valuation(p) * 2.2 / 50) * 50;
  return Math.round(core.valuation(p) * (CLAUSE[p.clauseLevel || 'Normal']?.k || 2.5) / 50) * 50;
}
function setClause(w, t, playerId, level) {
  const p = t.players.find(x => x.id === playerId); if (!p) throw Error('Jogador inválido.');
  if (!core.own(CLAUSE, level)) throw Error('Nível de cláusula inválido.');
  if (p.loan) throw Error('Jogador emprestado: a cláusula é a do clube dele.');   // V21: it changed a wage paid by two clubs
  // work from the wage the player earns now (it may have grown since signing), not an old base
  const base = p.wage / (CLAUSE[p.clauseLevel || 'Normal']?.wage || 1);
  p.baseWage = Math.round(base);
  p.clauseLevel = level;
  p.wage = Math.max(7, Math.round(base * CLAUSE[level].wage));
}
function payClause(w, buyer, playerId) {
  const f = findPlayer(w, playerId); if (!f) throw Error('Jogador não encontrado.');
  const { c: seller, p } = f;
  if (seller.id === buyer.id) throw Error('O jogador já é teu.');
  if (p.loan) throw Error('Jogador emprestado: a cláusula não se aplica.');
  if (buyer.clauseAt === w.roundsPlayed) throw Error('Só podes pagar uma cláusula por jornada.');
  if ((p.protectedUntil || -1) > w.roundsPlayed) throw Error('Jogador transferido há pouco tempo: está protegido durante 4 jornadas.');
  if (w.auctions?.some(a => a.status === 'open' && a.playerId === p.id)) throw Error('Este jogador está em leilão.');
  const T = require('./transfers');
  T.requireWindow(w);
  const why = T.refusal(p, buyer, seller); if (why) throw Error(why);
  if (!isHuman(w, seller.id) && seller.players.filter(q => q.pos === p.pos).length <= core.SQUAD_MIN[p.pos]) throw Error(`O ${seller.name} não tem mais ${p.pos === 'G' ? 'guarda-redes' : 'jogadores nessa posição'}: a cláusula fica bloqueada até contratarem outro.`);
  const newWage = T.wageDemand(p, buyer, seller); T.checkWages(w, buyer, newWage);
  const amount = clauseOf(w, seller, p);
  core.transfer(w, seller, buyer, p, amount); // validates budget, squad sizes, division cap
  p.wage = newWage; p.baseWage = newWage; p.contract = Math.max(p.contract ?? 2, 3);
  p.protectedUntil = w.roundsPlayed + 4; p.clauseLevel = 'Normal';
  p.listPrice = null;
  buyer.clauseAt = w.roundsPlayed;
  core.log(w, `💥 Cláusula de rescisão paga! O ${buyer.name} levou ${p.name} do ${seller.name} por ${amount.toLocaleString('pt-PT')} contos.`);
  return { amount, from: seller.name };
}

// ---------------------------------------------------------------- auctions
function leadingTotal(w, clubId, except) {
  return (w.auctions || []).filter(a => a.status === 'open' && a.bidderId === clubId && a.id !== except).reduce((s, a) => s + a.bid, 0);
}
function createAuction(w, t, playerId, start, rounds) {
  w.auctions ||= [];
  require('./transfers').requireWindow(w);
  const p = t.players.find(x => x.id === playerId); if (!p) throw Error('Jogador inválido.');
  if (p.loan) throw Error('Um jogador emprestado não pode ir a leilão.');
  if ((p.noResaleUntil || 0) > w.roundsPlayed) throw Error(`${p.name} foi contratado há pouco e ainda não pode ser revendido.`);
  if (t.players.length <= 15) throw Error('Plantel curto demais para leiloar jogadores.');
  if (w.auctions.some(a => a.status === 'open' && a.playerId === p.id)) throw Error('Este jogador já está em leilão.');
  if (w.auctions.filter(a => a.status === 'open' && a.sellerId === t.id).length >= 3) throw Error('Máximo de 3 leilões abertos por clube.');
  const s = Math.round(Number(start)); if (!Number.isFinite(s) || s < 100 || s > 5e6) throw Error('Base de licitação inválida (entre 100 e 5 000 000 contos).');
  let r = clamp(Number(rounds) | 0 || 1, 1, 3);
  // the auction has to end while the transfer window is still open
  const T = require('./transfers'), win = T.windowInfo(w);
  if (win.closesAfter) r = Math.max(1, Math.min(r, win.closesAfter - w.round));
  const a = { id: core.id(), playerId: p.id, playerName: p.name, pos: p.pos, skill: p.skill, age: p.age, sellerId: t.id, start: s, bid: 0, bidderId: null, bids: [], endsAt: w.roundsPlayed + r, status: 'open', createdAt: Date.now() };
  w.auctions.unshift(a); w.auctions = w.auctions.slice(0, 120);
  p.listPrice = null;
  core.log(w, `🔨 Leilão aberto: ${p.name} (${t.name}) com base de ${s.toLocaleString('pt-PT')} contos. Termina após ${r} jornada(s).`);
  return a;
}
function minNext(a) { return a.bid ? a.bid + Math.max(100, Math.round(a.bid * 0.05 / 50) * 50) : a.start; }
function bid(w, t, auctionId, amount) {
  const a = (w.auctions || []).find(x => x.id === auctionId && x.status === 'open'); if (!a) throw Error('Leilão já fechado.');
  if (a.sellerId === t.id) throw Error('Não podes licitar no teu próprio leilão.');
  const f = findPlayer(w, a.playerId); if (!f || f.c.id !== a.sellerId) throw Error('Jogador já indisponível.');
  const v = Math.round(Number(amount)); if (!Number.isFinite(v) || v < minNext(a)) throw Error(`A licitação mínima é ${minNext(a).toLocaleString('pt-PT')} contos.`);
  if (f.p.skill > CAP[t.div]) throw Error('Força acima do teto da tua divisão.');
  if (isHuman(w, a.sellerId) && isHuman(w, t.id)) { const floor = require('./transfers').minHumanPrice(w, t, f.c, f.p); if (v < floor) throw Error(`Entre treinadores a licitação mínima é metade do valor de mercado (${floor.toLocaleString('pt-PT')} contos).`); }
  const why = require('./transfers').refusal(f.p, t, core.club(w, a.sellerId)); if (why) throw Error(why);
  if (t.players.length >= 25) throw Error('Plantel cheio.');
  // V21: said at once; before, a winning bid over the board's wage limit was dropped without a word when the auction closed
  { const T = require('./transfers'); T.checkWages(w, t, T.wageDemand(f.p, t, f.c)); }
  if (t.budget < v + 600 + leadingTotal(w, t.id, a.id)) throw Error('Saldo insuficiente (conta também com as tuas licitações a ganhar noutros leilões).');
  const prev = a.bidderId;
  a.bid = v; a.bidderId = t.id; a.bids.unshift({ clubId: t.id, amount: v, at: Date.now() }); a.bids = a.bids.slice(0, 30);
  // anti-sniping: a bid in the last round keeps the auction open at least until the end of the next round
  // (V21: it used to set the same round again, so a bid during the last matches could not be answered)
  if (a.endsAt <= w.roundsPlayed + 1 && w.stage === 'live') a.endsAt = w.roundsPlayed + 2;
  core.log(w, `🔨 ${t.name} licitou ${v.toLocaleString('pt-PT')} contos por ${a.playerName}${prev && prev !== t.id ? ` (ultrapassou o ${core.club(w, prev)?.name})` : ''}.`);
  return a;
}
/**
 * V22: how AI clubs bid. Each auction has one ceiling for all of them (`aiLimit`, a share of what the player is worth
 * to an AI club; now and then nobody is very interested and it is low: that is the bargain a patient coach finds).
 * A coach in front with a low bid is answered almost every round, with a bid at a sensible level and not just the
 * minimum step: before, the minimum bid won one auction in five at 55% of the value. Among themselves the AI clubs
 * raise slowly, as before.
 */
function aiBids(w) {
  const T = require('./transfers');
  for (const a of (w.auctions || []).filter(x => x.status === 'open')) {
    const f = findPlayer(w, a.playerId); if (!f) continue;
    const worth = T.aiWorth(w, f.p);
    a.aiLimit ??= r50(worth * (Math.random() < QUIET_AUCTION ? 0.62 + Math.random() * 0.16 : 0.84 + Math.random() * 0.16));
    const sellerClub = core.club(w, a.sellerId);
    for (let k = 0; k < 2; k++) {
      const next = minNext(a);
      if (next > a.aiLimit) break;
      const human = a.bidderId && isHuman(w, a.bidderId);
      if (Math.random() < (human ? 0.12 : 0.45)) break;
      const buyers = w.clubs.filter(c => !isHuman(w, c.id) && c.id !== a.sellerId && c.id !== a.bidderId && !T.refusal(f.p, c, sellerClub) && c.players.length < 25 && c.budget > a.aiLimit + 1400);
      const buyer = buyers[Math.floor(Math.random() * buyers.length)]; if (!buyer) break;
      const amount = human ? Math.max(next, Math.min(a.aiLimit, r50(worth * (0.7 + Math.random() * 0.1)))) : next;
      a.bid = amount; a.bidderId = buyer.id; a.bids.unshift({ clubId: buyer.id, amount, at: Date.now(), ai: true }); a.bids = a.bids.slice(0, 30);
    }
  }
}
const QUIET_AUCTION = 0.15;
const r50 = x => Math.max(50, Math.round(x / 50) * 50);
function aiList(w) {
  w.auctions ||= [];
  if (!require('./transfers').windowOpen(w)) return;
  if (w.auctions.filter(a => a.status === 'open').length >= 8) return;
  const bots = w.clubs.filter(c => !isHuman(w, c.id) && c.players.length > 17);
  for (let k = 0; k < 2; k++) {
    const c = bots[Math.floor(Math.random() * bots.length)]; if (!c) return;
    const p = [...c.players].filter(x => !x.loan && !w.auctions.some(a => a.status === 'open' && a.playerId === x.id) && c.players.filter(q => q.pos === x.pos).length > core.SQUAD_MIN[x.pos]).sort(() => Math.random() - 0.5)[0]; if (!p) continue;
    try {
      // V22: an AI club does not let a player go for the opening bid. The reserve is not shown (the auction list only
      // says whether it was reached). Usually near the value; a club in debt, or one in a hurry, takes less.
      const v = core.valuation(p), hurry = c.budget < 0 || Math.random() < QUIET_AUCTION;
      const a = createAuction(w, c, p.id, r50(v * 0.6), 2);
      a.reserve = r50(v * (hurry ? 0.66 + Math.random() * 0.12 : 0.82 + Math.random() * 0.13));
    } catch { /* skip */ }
  }
}
/** End of a round: AI bids, then auctions that reached their deadline are settled. */
function settle(w, onWin) {
  aiBids(w);
  for (const a of (w.auctions || []).filter(x => x.status === 'open' && x.endsAt <= w.roundsPlayed)) {
    const seller = core.club(w, a.sellerId), f = findPlayer(w, a.playerId);
    if (!f || f.c.id !== a.sellerId) { a.status = 'cancelled'; continue; }
    // V22: below the reserve of an AI seller nobody takes the player home
    if (a.reserve && a.bid && a.bid < a.reserve) {
      a.status = 'unsold';
      core.log(w, `🔨 Leilão de ${a.playerName}: a melhor licitação (${a.bid.toLocaleString('pt-PT')} contos) ficou abaixo do preço de reserva do ${seller?.name}. Não foi vendido.`);
      continue;
    }
    // highest valid bid wins; if the leader can no longer pay, the next distinct bidder is tried
    const tried = new Set(); let done = false;
    for (const b of [{ clubId: a.bidderId, amount: a.bid }, ...a.bids]) {
      if (!b.clubId || tried.has(b.clubId)) continue; tried.add(b.clubId);
      const buyer = core.club(w, b.clubId);
      try {
        const T = require('./transfers'); if (T.refusal(f.p, buyer, seller)) throw Error('recusa');
        if (isHuman(w, seller.id) && isHuman(w, buyer.id) && b.amount < T.minHumanPrice(w, buyer, seller, f.p)) throw Error('abaixo do mínimo');
        const newWage = T.wageDemand(f.p, buyer, seller); T.checkWages(w, buyer, newWage);
        core.transfer(w, seller, buyer, f.p, b.amount);
        f.p.wage = newWage; f.p.baseWage = newWage; f.p.contract = Math.max(f.p.contract ?? 2, 3);
        f.p.protectedUntil = w.roundsPlayed + 4;
        a.status = 'sold'; a.bid = b.amount; a.bidderId = b.clubId; done = true;
        core.log(w, `🔨 Vendido! ${a.playerName} foi para o ${buyer.name} por ${b.amount.toLocaleString('pt-PT')} contos.`);
        onWin?.(buyer, a);
        break;
      } catch { /* try next bidder */ }
    }
    if (!done) { a.status = 'unsold'; core.log(w, `🔨 Leilão de ${a.playerName} terminou sem comprador.`); }
  }
  aiList(w);
}
function cancel(w, t, auctionId) {
  const a = (w.auctions || []).find(x => x.id === auctionId && x.status === 'open' && x.sellerId === t.id);
  if (!a) throw Error('Leilão não encontrado.');
  if (a.bidderId) throw Error('Já há licitações: o leilão não pode ser cancelado.');
  a.status = 'cancelled';
}
function view(w) {
  return (w.auctions || []).filter(a => a.status === 'open' || (Date.now() - a.createdAt < 3 * 86400000)).slice(0, 60)
    // V22: the reserve and the AI ceiling stay on the server; the list only says whether the reserve was reached
    .map(({ reserve, aiLimit, ...a }) => ({ ...a, minNext: minNext(a), bids: a.bids.slice(0, 8), ...(reserve ? { reserveMet: a.bid >= reserve } : {}) }));
}

module.exports = { CLAUSE, clauseOf, setClause, payClause, createAuction, bid, settle, cancel, view, minNext };

},
"server/names.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// Fictional names + editable patch.
// The default database contains NO real players. A patch file (data/patch.json)
// can rename clubs and list squads; it is the user's own responsibility.
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '../data'));
const PATCH_FILE = path.resolve(process.env.PATCH_FILE || path.join(DATA_DIR, 'patch.json'));

const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const fnv = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };

let reserved = new Set();
try { reserved = new Set(JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'nomes-reservados.json'), 'utf8')).hashes); } catch { /* optional */ }

/** True when a generated name would coincide with a real 1998/99 footballer. */
function isReserved(name) { return reserved.has(fnv(norm(name))); }

function randomName(namePools, used = new Set(), rnd = Math.random) {
  const first = namePools.first.split('|'), last = namePools.last.split('|');
  for (let i = 0; i < 60; i++) {
    const n = first[Math.floor(rnd() * first.length)] + ' ' + last[Math.floor(rnd() * last.length)];
    if (!isReserved(n) && !used.has(n)) { used.add(n); return n; }
  }
  // Extremely unlikely fallback: compound surname.
  const n = first[Math.floor(rnd() * first.length)] + ' ' + last[Math.floor(rnd() * last.length)] + ' ' + last[Math.floor(rnd() * last.length)];
  used.add(n); return n;
}

const POS = ['G', 'D', 'M', 'A'];
/** "D|Nome Apelido|20|27" → {pos, name, skill?, age?} */
function parsePlayer(entry) {
  if (entry && typeof entry === 'object') {
    const pos = String(entry.pos || entry.posicao || '').toUpperCase();
    return POS.includes(pos) && entry.nome ? { pos, name: String(entry.nome).trim().slice(0, 40), skill: num(entry.forca, 1, 50), age: num(entry.idade, 15, 45) } : null;
  }
  const [pos, name, skill, age] = String(entry || '').split('|').map(x => x.trim());
  if (!POS.includes((pos || '').toUpperCase()) || !name) return null;
  return { pos: pos.toUpperCase(), name: name.slice(0, 40), skill: num(skill, 1, 50), age: num(age, 15, 45) };
}
function num(v, a, b) { const n = Number(v); return v === undefined || v === '' || !Number.isFinite(n) ? null : Math.max(a, Math.min(b, Math.round(n))); }

/**
 * Loads data/patch.json. Shape:
 * { "nome": "...", "paises": { "PT": { "Felgueiras": { "nome": "Novo nome", "jogadores": ["G|Nome|20|25", ...] } } } }
 */
function loadPatch() {
  try {
    if (!fs.existsSync(PATCH_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(PATCH_FILE, 'utf8'));
    const out = { nome: String(raw.nome || 'Patch'), paises: {} };
    for (const [nat, clubs] of Object.entries(raw.paises || {})) {
      out.paises[nat] = {};
      for (const [club, def] of Object.entries(clubs || {})) {
        if (club.startsWith('_')) continue;
        out.paises[nat][club] = {
          nome: def?.nome ? String(def.nome).trim().slice(0, 40) : null,
          jogadores: (def?.jogadores || []).map(parsePlayer).filter(Boolean)
        };
      }
    }
    return out;
  } catch (e) {
    console.error(`Patch inválido (${PATCH_FILE}): ${e.message}. O jogo continua com a base fictícia.`);
    return null;
  }
}
function patchFor(nat, club) { const p = loadPatch(); return p?.paises?.[nat]?.[club] || null; }

module.exports = { isReserved, randomName, parsePlayer, loadPatch, patchFor, PATCH_FILE, norm };

},
"server/ratings.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// V16: match ratings (6.4 at kick-off, 1–10) built from the engine's ball actions and the match events.
// Stored as m.rt = { playerId: rating × 10 } so the live screens (squad bar, player list) can show them.
const BASE = 64;
const PASSES = new Set(['pass', 'long', 'through', 'cross', 'throw']);

// working state kept off the saved/sent match object
function hidden(m, k, v) {
  if (!Object.prototype.hasOwnProperty.call(m, k)) Object.defineProperty(m, k, { value: v, writable: true, enumerable: false, configurable: true });
  return m[k];
}
function bump(m, id, d) {
  if (!id) return;
  const rt = (m.rt ||= {});
  const raw = hidden(m, 'rtRaw', {});
  raw[id] = (raw[id] ?? rt[id] ?? BASE) + d;
  rt[id] = Math.round(Math.max(10, Math.min(100, raw[id])));
}

/** Ball actions of one tick. roster = engine.roster(e) (index → player). */
function feed(m, acts, roster) {
  if (!acts.length) return;
  const st = hidden(m, 'rtState', { pass: null });
  for (const a of acts) {
    const kind = a[2], r = roster[a[3]], out = a[12] || '';
    if (!r) continue;
    const id = r.id, s = a[4];
    // the previous pass is judged by who touches the ball next
    if (st.pass && (kind === 'ctrl' || kind === 'int' || kind === 'shot' || kind === 'header' || kind === 'volley' || PASSES.has(kind))) {
      const p = st.pass;
      if (s === p.s && id !== p.id) bump(m, p.id, p.kind === 'through' || p.kind === 'cross' ? 0.9 : p.kind === 'long' ? 0.4 : 0.15);
      else if (s !== p.s) bump(m, p.id, p.kind === 'cross' || p.kind === 'through' ? -0.25 : -0.5);
      st.pass = null;
    }
    if (PASSES.has(kind)) { st.pass = { id, s, kind }; continue; }
    switch (kind) {
      case 'int': bump(m, id, out === 'gk' ? 0.3 : 0.6); break;
      case 'tackle': bump(m, id, out === 'won' ? 1.0 : out.startsWith('won') ? 0.6 : out === 'foul' ? -0.6 : -0.4); break;
      case 'dribble': bump(m, id, 0.5); break;
      case 'block': bump(m, id, 1.0); break;
      case 'clear': case 'header': if (out === 'clear') bump(m, id, 0.3); break;
      case 'save': bump(m, id, out.startsWith('claim') ? 0.4 : 2.5); break;
      case 'shot': case 'volley': bump(m, id, out === 'saved' ? 0.4 : out === 'off' ? -0.2 : 0); break;
    }
  }
}

/** Match events (goals, cards, …). players = list with id/pos/side for both teams. */
function onEvent(m, ev, roster) {
  if (ev.type === 'goal') {
    if (ev.scorerId) bump(m, ev.scorerId, 10);
    if (ev.assistId) bump(m, ev.assistId, 5);
    // conceding hurts the keeper and the back line of the other side
    const conceding = ev.side === 'home' ? 1 : 0;
    for (const r of roster) if (r.s === conceding && !r.off && (r.pos === 'G' || r.pos === 'D')) bump(m, r.id, r.pos === 'G' ? -3 : -1);
  } else if (ev.type === 'card') bump(m, ev.playerId, -3);
  else if (ev.type === 'red') bump(m, ev.playerId, -15);
  else if (ev.type === 'penalty-miss') bump(m, ev.playerId, -6);
}

module.exports = { feed, onEvent, BASE };

},
"server/round.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// RetroFoot '98 V13.2 · Fim de jornada (liga ou taça) e vista do mundo para cada treinador.
const game = require('./core'), live = require('./live'), features = require('./features'), tactics = require('./tactics'), market = require('./market');
const transfers = require('./transfers'), summary = require('./summary');
game.marketOpen = w => transfers.windowOpen(w);
const youth = require('./youth'), club = require('./club'), social = require('./social'), honours = require('./honours');
const scouting = require('./scouting');   // V25: the opponent report
function ensureAll(w) { w.options ||= { speed: 'normal', windows: true }; features.ensureWorld(w); youth.ensureWorld(w); club.ensureWorld(w); transfers.ensureFreeAgents(w); }
game.onSeasonEnd = w => { const pre = { season: w.season, div: Object.fromEntries(w.clubs.map(c => [c.id, c.div])) }; club.evaluateSponsors(w, pre, w.cups?.list); honours.closeSeason(w, pre); };
function clauseView(w, me) { const out = {}; for (const c of w.clubs) for (const p of c.players) { const exact = market.clauseOf(w, c, p); const k = me ? youth.knowledge(w, me, c, p.id) : 1; out[p.id] = k >= 2 ? { v: exact } : { v: Math.round(exact / 5000) * 5000, approx: true }; } return out; }
// V25: a report that fails must never keep a coach out of the game
function opponentView(w, me) { try { return scouting.report(w, me); } catch (e) { console.error('Relatório do adversário:', e); return null; } }
function stateForWorld(w, u, account) {
  const snap = game.snapshot(w, u.id, account);
  const mm = game.member(w, u.id), me = mm?.clubId ? game.club(w, mm.clubId) : null;
  snap.clubs = youth.maskClubs(w, me);
  if (me) for (const c of snap.clubs) { if (c.id === me.id) continue; const real = game.club(w, c.id); c.players = c.players.map(p => { const rp = real.players.find(x => x.id === p.id); return rp ? { ...p, ...transfers.playerMarket(w, me, real, rp, { skill: p.skill, potKnown: p.known >= 3 }) } : p; }); }
  // V22: the most an AI club would pay for each of the coach's own players (shown where he sets a price)
  if (me) { const mine = snap.clubs.find(c => c.id === me.id); if (mine) mine.players = mine.players.map(p => { const rp = me.players.find(x => x.id === p.id); return rp ? { ...p, aiMax: Math.max(50, Math.floor(transfers.aiWorth(w, rp) * transfers.LIST_MAX / 50) * 50), aiWhy: transfers.flipping(w, rp) && transfers.aiWorth(w, rp) < game.valuation(rp) ? 'paid' : transfers.aiWorth(w, rp) < game.valuation(rp) ? 'free' : null } : p; }); }
  if (w.live && snap.live) Object.assign(snap.live, { cup: w.live.cup || null, cupName: w.live.cupName || null, cupStage: w.live.cupStage || null, quick: !!w.live.quick });
  let nextDerby = null;
  if (me && w.stage !== 'live') { const f = w.fixtures[me.div - 1]?.[w.round]?.find(g => g.home === me.id || g.away === me.id); if (f) nextDerby = social.derbyOf(w, game.club(w, f.home), game.club(w, f.away)); }
  return { ...snap, quick: !!w.quick, ext: { ...features.view(w, u.id), auctions: market.view(w), clauses: clauseView(w, me), youth: youth.view(w, me), club: club.view(w, me), social: social.view(w, u.id), ...honours.view(w, u.id), tacticOptions: tactics.OPTIONS, market: transfers.view(w, me), recaps: summary.view(w, u.id), lastRound: w.lastRound || null, nextDerby, isHost: w.hostId === u.id, kickoff: me && w.stage !== 'live' ? live.kickoffPlan(me).swaps : [], opponent: opponentView(w, me) } };
}
/**
 * V21: after the matches. Injuries heal one round at a time (those picked up today start counting next round), a
 * suspension is served by sitting out the club's match, and whoever was sent off today misses the club's next match.
 */
const MATCH_COST = { Baixa: 5, Normal: 7, Alta: 10 };
function recover(w) {
  const hurt = new Set(), sentOff = new Set(), playedToday = new Set();
  for (const m of w.live?.matches || []) {
    playedToday.add(m.home); playedToday.add(m.away);
    for (const id of m.injured || []) hurt.add(id);
    for (const p of m.eng?.players || []) if (p.off) sentOff.add(p.id);
    // also from the commentary, in case the engine state of a finished match was not kept in an old save
    for (const e of m.events || []) if (e.type === 'red' && e.playerId) sentOff.add(e.playerId);
  }
  // V22: a match costs condition (it cost nothing: only training tired anyone, so rotation, the fitness coach and the
  // physio had little to do). Whoever played the whole match pays the full price, a substitute who came on half, the
  // player he replaced a bit more than half; veterans feel it more. The week's rest is in core.finance.
  for (const m of w.live?.matches || []) for (const side of ['home', 'away']) {
    const t = game.club(w, m[side]); if (!t) continue;
    const cost = MATCH_COST[t.intensity] ?? MATCH_COST.Normal;
    const cameOn = new Set((m.events || []).filter(e => e.type === 'sub' && e.side === side).map(e => e.playerId)), wentOff = new Set(m.subbedOut || []);
    for (const p of t.players) {
      const k = wentOff.has(p.id) ? 0.6 : !(m.lineups?.[side] || []).includes(p.id) ? 0 : cameOn.has(p.id) ? 0.5 : 1;
      if (k) p.fitness = game.clamp(Math.round((p.fitness ?? 100) - (cost + (p.age >= 32 ? 2 : 0)) * k), 40, 100);
    }
  }
  // a cup week has no league round behind it (core.finance), so the rest comes from here
  if (w.live?.cup) for (const t of w.clubs) for (const p of t.players) p.fitness = game.clamp(Math.round((p.fitness ?? 100) + 4), 40, 100);
  for (const t of w.clubs) for (const p of t.players) {
    if (p.injury > 0 && !hurt.has(p.id)) p.injury--;
    if (p.susp > 0 && playedToday.has(t.id)) p.susp--;
    if (sentOff.has(p.id)) { p.susp = 1; if (game.owner(w, t.id)) game.log(w, `🟥 ${p.name} (${t.name}) foi expulso e falha o próximo jogo.`); }
  }
}
/** League round or cup round finished: standings, finances, careers, cups, auctions, youth, social, honours. */
function completeRound(w) {
  const outcomes = live.results(w); w._events = []; honours.recordScorers(w); scouting.record(w);
  // V25: end-of-match summaries (before anything moves: table, squads, season). A fault here must never hold the round
  try { summary.collect(w); } catch (e) { console.error('Resumo do jogo:', e); }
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
module.exports = { recover, transfers, ensureAll, stateForWorld, completeRound, youth, club, social, honours, market, tactics, features, scouting };

},
"server/scouting.js": function (module, exports, require, __dirname, __filename) {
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
// `gain` = expected goals per match won by the change (engine of V25, 252 matches each, error 0.08). Best first within each kind. After a change to
// the engine run the tool again: take out the lines that stopped helping and reorder the rest.
const is = (c, k, v) => c.style[k]?.v === v;
const KINDS = {
  pressao: c => is(c, 'i', 'Alta'), ofensivos: c => is(c, 'm', 'Atacar'), 'linha-baixa': c => is(c, 'line', 'Recuada'), fechados: c => is(c, 'm', 'Defender'),
  normais: c => is(c, 'm', 'Normal') && is(c, 'i', 'Normal') && is(c, 'line', 'Normal')
};
const UP = { title: 'Sobe a linha defensiva', set: { line: 'Subida' } }, ATTACK = { title: 'Joga ao ataque', set: { m: 'Atacar' } };
const TIPS = [
  { kind: 'pressao', gain: 0.24, ...UP, why: 'Eles pressionam muito: com a linha subida a equipa fica mais junta e eles chegam menos vezes à tua baliza.' },
  { kind: 'ofensivos', gain: 0.24, ...UP, why: 'Eles atacam com muita gente: com a linha subida travas os ataques mais longe da tua baliza.' },
  { kind: 'ofensivos', gain: 0.50, ...ATTACK, why: 'Quando eles sobem deixam espaço atrás: com mais gente na frente aproveitas esse espaço.' },
  { kind: 'linha-baixa', gain: 0.54, ...ATTACK, why: 'Eles defendem recuados e deixam-te chegar perto da área: mete lá mais gente.' },
  { kind: 'linha-baixa', gain: 0.18, ...UP, why: 'Eles ficam lá atrás: sobe a equipa toda e defende mais longe da tua baliza.' },
  { kind: 'fechados', gain: 0.19, title: 'Joga com calma', set: { tempo: 'Lento' }, why: 'Eles fecham-se à defesa: com ritmo lento escolhes melhor o passe e perdes menos bolas.' },
  { kind: 'normais', gain: 0.35, ...ATTACK, why: 'É uma equipa equilibrada, que não arrisca muito: toma tu a iniciativa.' }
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

},
"server/social.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// RetroFoot '98 V13.2 · Jogo social: dérbis, rivalidades entre treinadores, conversa no mundo e resumo da jornada com os golos.
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core');
const clamp = core.clamp;

const CITY_GROUPS = {
  PT: [['Portucale FC', 'Foz do Douro FC', 'Paranhos FC', 'Matosinhos FC'], ['Lisboa Atlético', 'Tejo Sport', 'Restelo Clube', 'Amadora Sport'], ['Guimarães Berço SC', 'Bracarense AC', 'Barcelos Galo FC', 'Moreira de Cónegos AC'], ['Capital do Móvel FC', 'Freamunde AC', 'Sport Penafiel', 'Felgueiras Atlético'], ['Funchal Marinheiros', 'Choupana FC', 'Madeira Unidos'], ['Vila do Conde FC', 'Póvoa SC'], ['Aveiro Ria SC', 'Ovar Vareiros', 'Feira Fogaceiros'], ['Faro Atlético', 'Olhão Ria FC'], ['Coimbra Estudantes', 'Leiria Desportiva']],
  EN: [['Merseyside Reds', 'Merseyside Blues'], ['North London Athletic', 'North London Cockerels', 'West London Blues', 'East London Irons', 'South London Dons', 'South London Eagles', 'West London Hoops', 'Charlton Addicks', 'Thames Cottagers'], ['Birmingham Claret', 'Birmingham Blues', 'Wolverhampton Gold'], ['Ipswich Tractor Boys', 'Norwich Canaries'], ['Tyneside United', 'Wearside Black Cats', 'Teesside Boro']],
  ES: [['Madrid Merengue', 'Madrid Colchonero', 'Vallecas Franjirrojo', 'Getafe Azulón', 'Leganés Pepinero'], ['Barcelona Blaugrana', 'Barcelona Periquito'], ['Sevilla Nervión', 'Sevilla Verdiblanco'], ['La Coruña Blanquiazul', 'Vigo Celeste', 'Santiago Compostelano'], ['Bilbao Leones', 'San Sebastián Txuri', 'Vitoria Babazorro'], ['Oviedo Carbayón', 'Gijón Rojiblanco'], ['Tenerife Chicharrero', 'Las Palmas Amarillo'], ['Valencia Che', 'Villarreal Amarillo', 'Elche Franjiverde', 'Alicante Herculano']],
  IT: [['Milano Nerazzurra', 'Milano Rossonera'], ['Roma Giallorossa', 'Roma Biancoceleste'], ['Torino Bianconera', 'Torino Granata'], ['Genova Grifone', 'Genova Blucerchiata'], ['Venezia Lagunare', 'Vicenza Berica', 'Verona Scaligera', 'Padova Biancoscudata']],
  DE: [['München Rot', 'München Löwen'], ['Dortmund Schwarzgelb', 'Gelsenkirchen Knappen', 'Bochum Ruhr', 'Duisburg Zebras'], ['Leverkusen Chemie', 'Köln Geißböcke', 'Niederrhein Fohlen', 'Düsseldorf Rheinflanke', 'Aachen Alemannen'], ['Hamburg Rothosen', 'Hamburg Kiezkicker', 'Bremen Grün-Weiß']],
  FR: [['Paris Capitale', 'Marseille Phocéens'], ['Lyon Gones', 'Saint-Étienne Verts'], ['Lens Sang et Or', 'Lille Dogues'], ['Nice Aiglons', 'Principauté FC'], ['Rennes Bretons', 'Nantes Canaris', 'Guingamp Armor', 'Lorient Merlus']],
  BR: [['Cruzmaltino Carioca', 'Rubro-Negro Carioca', 'Estrela Solitária FC', 'Tricolor das Laranjeiras'], ['Paulistano Alvinegro', 'Alviverde Paulista', 'Tricolor do Morumbi', 'Praiano FC', 'Lusa Paulista'], ['Tricolor Gaúcho', 'Colorado Gaúcho'], ['Raposa Mineira', 'Galo Mineiro', 'Coelho Mineiro'], ['Leão da Ilha', 'Cobra Coral', 'Timbu Recifense'], ['Coxa Paranaense', 'Furacão Paranaense', 'Tricolor Paranaense'], ['Bugre Campineiro', 'Macaca Campineira'], ['Tricolor Baiano', 'Leão Baiano']]
};
const memberOf = (w, clubId) => w.members.find(m => m.clubId === clubId);
function derbyOf(w, a, b) {
  const groups = CITY_GROUPS[a.nat] || [];
  const an = a.baseName || a.name, bn = b.baseName || b.name;
  if (groups.some(g => g.includes(an) && g.includes(bn))) return 'Dérbi';
  if (memberOf(w, a.id) && memberOf(w, b.id)) return 'Duelo de treinadores';
  return null;
}

// ---------------------------------------------------------------- rivalries & derby morale
const pairKey = (u1, u2) => [u1, u2].sort().join('|');
function afterRound(w, results) {
  w.h2h ||= {};
  for (const r of results) {
    const h = core.club(w, r.home), a = core.club(w, r.away); if (!h || !a) continue;
    const kind = derbyOf(w, h, a);
    if (kind === 'Dérbi' && r.hg !== r.ag) { // derby: double morale swing
      const win = r.hg > r.ag ? h : a, lose = win === h ? a : h;
      win.morale = clamp(win.morale + 3, 30, 100); lose.morale = clamp(lose.morale - 3, 30, 100);
      core.log(w, `🔥 Dérbi! ${win.name} venceu o ${lose.name} e a cidade é sua.`);
      w._events?.push({ type: 'derby-win', clubId: win.id });
    }
    const mh = memberOf(w, h.id), ma = memberOf(w, a.id);
    if (mh && ma) {
      const k = pairKey(mh.userId, ma.userId), rec = (w.h2h[k] ||= { games: 0, draws: 0, wins: {}, goals: {} });
      rec.games++; rec.goals[mh.userId] = (rec.goals[mh.userId] || 0) + r.hg; rec.goals[ma.userId] = (rec.goals[ma.userId] || 0) + r.ag;
      if (r.hg === r.ag) rec.draws++;
      else { const winner = r.hg > r.ag ? mh : ma; rec.wins[winner.userId] = (rec.wins[winner.userId] || 0) + 1; w._events?.push({ type: 'rival-win', userId: winner.userId }); }
      rec.last = { season: w.season, home: h.id, away: a.id, hg: r.hg, ag: r.ag, pens: r.pens || null };
    }
  }
}

// ---------------------------------------------------------------- chat
function chat(w, user, text) {
  const t = core.cleanText(text, 300);
  if (!t) throw Error('Escreve uma mensagem.');
  w.chat ||= [];
  const last = w.chat.find(x => x.userId === user.id);
  if (last && Date.now() - last.at < 1500) throw Error('Espera um momento antes de enviar outra mensagem.');
  w.chat.unshift({ id: core.id(), userId: user.id, name: user.name, text: t, at: Date.now() });
  w.chat = w.chat.slice(0, 150);
}

// ---------------------------------------------------------------- highlights (goal replays)
const DATA_DIR = path.resolve(process.env.DATA_FILE ? path.dirname(process.env.DATA_FILE) : path.join(__dirname, '../data'));
const HL_DIR = path.join(DATA_DIR, 'highlights');
const pending = new Map();   // worldId -> captures of the round being played
function capture(w, m, ev, frames, roster) {
  // keeps the last 7 s of play before the goal and waits for 2 more seconds afterwards
  const list = pending.get(w.id) || []; pending.set(w.id, list);
  list.push({ id: core.id(), matchId: m.id, tick: ev.tick, text: ev.text, minute: ev.minute, side: ev.side, xg: ev.xg ?? null, home: m.home, away: m.away, cup: m.cupName || null, division: m.division, frames: frames.filter(f => f[0] >= ev.tick - 75), roster, done: false });
}
function feed(w, m, frame) {
  const list = pending.get(w.id); if (!list) return;
  for (const c of list) if (!c.done && c.matchId === m.id) { c.frames.push(frame); if (frame[0] >= c.tick + 22) c.done = true; }
}
function finishRound(w, label) {
  const list = (pending.get(w.id) || []); pending.delete(w.id);
  if (!list.length) return;
  const humanClubs = new Set(w.members.map(m => m.clubId).filter(Boolean));
  const mine = list.filter(c => humanClubs.has(c.home) || humanClubs.has(c.away));
  const others = list.filter(c => !mine.includes(c)).sort((a, b) => (a.xg ?? 0.5) - (b.xg ?? 0.5)).slice(0, 6); // the hardest chances = best goals
  const items = [...mine, ...others].slice(0, 16).map(({ done, ...c }) => ({ ...c, homeName: core.club(w, c.home)?.name, awayName: core.club(w, c.away)?.name }));
  fs.mkdirSync(HL_DIR, { recursive: true });
  const file = path.join(HL_DIR, `${w.id}.json`);
  let rounds = []; try { rounds = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  rounds.unshift({ label, season: w.season, at: Date.now(), items });
  fs.writeFileSync(file, JSON.stringify(rounds.slice(0, 3)));
  w.highlightsLabel = label;
}
function highlights(w, id) {
  let rounds = []; try { rounds = JSON.parse(fs.readFileSync(path.join(HL_DIR, `${w.id}.json`), 'utf8')); } catch { return { rounds: [] }; }
  if (id) { for (const r of rounds) { const it = r.items.find(x => x.id === id); if (it) return { item: it }; } return { item: null }; }
  return { rounds: rounds.map(r => ({ label: r.label, season: r.season, items: r.items.map(({ frames, roster, ...meta }) => meta) })) };
}

function view(w, uid) {
  const rivals = Object.entries(w.h2h || {}).filter(([k]) => k.split('|').includes(uid)).map(([k, v]) => {
    const other = k.split('|').find(x => x !== uid);
    return { userId: other, name: w.members.find(m => m.userId === other) ? null : null, games: v.games, wins: v.wins[uid] || 0, losses: v.wins[other] || 0, draws: v.draws, gf: v.goals[uid] || 0, ga: v.goals[other] || 0, last: v.last };
  });
  return { chat: (w.chat || []).slice(0, 60), rivals, highlightsLabel: w.highlightsLabel || null };
}

module.exports = { derbyOf, afterRound, chat, capture, feed, finishRound, highlights, view, CITY_GROUPS };

},
"server/summary.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// V25: the end-of-match summary. While a match runs, `feed` and `onEvent` keep the few facts the engine does not
// store (where the shots came from, every goal, card and injury with its minute, what each player did). When the round
// closes, `collect` turns them into one small record per match with a coach in it, with two or three sentences that
// only say what the numbers show, and adds each player's season tally (average rating, man of the match).
const core = require('./core');
const ratings = require('./ratings');

const KEEP = 5;                                   // matches kept per coach (careers live in the browser)
const W = 105, CY = 34, BOX_D = 16.5, BOX_HALF = 20.16;
const PASSES = new Set(['pass', 'long', 'through', 'cross', 'throw']);
const SHOT_OUT = new Set(['goal', 'saved', 'off', 'blocked']);
const SIDES = ['home', 'away'];
const other = side => side === 'home' ? 'away' : 'home';

// ---------------------------------------------------------------- facts, tick by tick
/** Lives inside m.eng: saved with a running match, never sent to the browser. */
function facts(m) {
  const e = m.eng; if (!e) return null;
  if (!e.sum) {
    // full = false: the match was already running when the game was updated, so shot counts by zone are not known
    e.sum = { full: (e.tick || 0) < 100, far: [0, 0], half: [[0, 0], [0, 0]], goals: [], cards: [], hurt: [], subs: [], pl: {} };
    if (!e.sum.full) for (const ev of m.events || []) if (ev.type !== 'sub') onEvent(m, ev);
  }
  return e.sum;
}
const add = (f, id, k) => { const p = (f.pl[id] ||= {}); p[k] = (p[k] || 0) + 1; };

/** Ball actions of one tick (engine.ACT_FIELDS); roster = engine.roster(e). */
function feed(m, acts, roster) {
  const f = facts(m); if (!f) return;
  for (const a of acts) {
    const kind = a[2], r = roster[a[3]], s = a[4], out = String(a[12] || ''), rs = a[13]; if (!r) continue;
    const shot = kind === 'pen' || ((kind === 'shot' || kind === 'volley' || kind === 'header') && SHOT_OUT.has(out));
    if (shot) {
      const right = (m.eng.half === 1) === (s === 0), x = a[5] / 10, y = a[6] / 10;      // the goal he attacks in this half
      const inBox = (right ? W - x : x) <= BOX_D && Math.abs(y - CY) <= BOX_HALF;
      if (!inBox) f.far[s]++;
      f.half[m.eng.half === 2 ? 1 : 0][s]++;
      if (f.lp && f.lp.s === s && f.lp.id !== r.id) add(f, f.lp.id, 'kp');
      if (rs === 'fk') f.sp = { s, k: 'free', t: a[0] };
      else if (f.sp?.k === 'free') f.sp = null;                  // scored on the rebound: not a direct free kick
      f.lp = null; continue;
    }
    if (PASSES.has(kind)) {
      f.lp = { s, id: r.id };
      if (rs === 'corner' || rs === 'fk') f.sp = { s, k: rs === 'corner' ? 'corner' : 'fk', t: a[0] };
      else if (f.sp && f.sp.s !== s) f.sp = null;
      continue;
    }
    if (kind === 'save') { if (out.startsWith('claim')) f.sp = null; else add(f, r.id, 'sv'); }
    else if (kind === 'int' && out !== 'gk') add(f, r.id, 'rec');
    else if (kind === 'tackle' && out.startsWith('won')) add(f, r.id, 'rec');
    else if (kind === 'block') add(f, r.id, 'bl');
    else if (kind === 'dribble') add(f, r.id, 'dr');
    // the other side has the ball: the pass and the set piece are over (a block or a parry leaves them alive)
    if (kind === 'ctrl' || kind === 'int' || (kind === 'tackle' && out.startsWith('won'))) {
      if (f.lp && f.lp.s !== s) f.lp = null;
      if (f.sp && f.sp.s !== s) f.sp = null;
    }
  }
}
/** Average condition (%) of the outfield players a side has on the pitch. */
function legs(m, s) {
  const ps = (m.eng?.players || []).filter(p => p.s === s && !p.off && p.pos !== 'G');
  return ps.length ? Math.round(ps.reduce((n, p) => n + (p.en ?? 1), 0) / ps.length * 100) : 100;
}
/** Goals, cards, injuries and changes. Kept here because m.events only holds the last 80 lines of the match. */
function onEvent(m, ev) {
  if (!['goal', 'card', 'red', 'penalty-miss', 'injury', 'sub'].includes(ev.type)) return;
  const f = m.eng?.sum || facts(m); if (!f) return;
  const min = Number(ev.minute) || 0, text = String(ev.text || '');
  if (ev.type === 'goal') {
    if (f.goals.some(g => g.t === ev.tick)) return;
    const og = ev.scorerId === null, s = ev.side === 'away' ? 1 : 0;
    const sp = f.sp && f.sp.s === s && (ev.tick || 0) - f.sp.t <= 90 ? f.sp.k : null;
    const k = og ? 'og' : /^PENÁLTI/.test(text) ? 'pen' : sp === 'free' ? 'free' : /de cabeça/.test(text) ? 'head' : null;
    f.goals.push({ m: min, t: ev.tick, s: ev.side, p: og ? null : ev.scorerId || ev.playerId, a: ev.assistId || null, n: og ? (text.match(/Autogolo de ([^!]+)!/) || [])[1] : undefined, k, c: k !== 'pen' && sp === 'corner' || undefined, en: [legs(m, 0), legs(m, 1)] });
    f.sp = null;
  } else if (ev.type === 'sub') {
    if (!ev.playerId || f.subs.some(x => x.in === ev.playerId)) return;   // (no player: a starter replaced before kick-off)
    f.subs.push({ m: min, in: ev.playerId, out: (m.subbedOut || []).at(-1) || null });
  } else if (ev.type === 'injury') { if (!f.hurt.some(x => x.p === ev.playerId)) f.hurt.push({ m: min, s: ev.side, p: ev.playerId }); }
  else f.cards.push({ m: min, t: ev.tick, s: ev.side, p: ev.playerId, k: ev.type === 'card' ? 'y' : ev.type === 'penalty-miss' ? 'pm' : /segundo amarelo/i.test(text) ? 'yy' : 'r' });
}

// ---------------------------------------------------------------- the sentences
const dec = v => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
const NUM = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const nGoals = n => n === 1 ? 'um golo' : `${NUM[n] || n} golos`;
const onT = n => n ? `${n} à baliza` : 'nenhum à baliza';
const times = n => n === 1 ? '1 vez' : `${n} vezes`;
const TIRED = 80;        // average condition (%) under which a side is called tired: where the condition bar turns yellow

/**
 * What the numbers say, for the coach of `side`. Each rule has a threshold and quotes its numbers; `topic` keeps two
 * sentences from saying the same thing; the heaviest three are shown. Never a cause that was not measured.
 */
function rules(r, side) {
  const o = other(side), i = side === 'home' ? 0 : 1, j = 1 - i, st = r.st, out = [];
  const say = (key, topic, weight, text) => out.push({ key, topic, weight, text });
  const gf = i ? r.ag : r.hg, ga = i ? r.hg : r.ag, won = gf > ga, lost = gf < ga;
  const sh = st.sh[i], shO = st.sh[j], on = st.on[i], onO = st.on[j], xg = st.xg[i], xgO = st.xg[j];
  const goals = [...(r.g || [])].sort((a, b) => (a.t || 0) - (b.t || 0)), mine = goals.filter(g => g.s === side), theirs = goals.filter(g => g.s === o);
  const whole = goals.length === r.hg + r.ag;      // every goal is known with its minute

  // --- a side with ten men
  for (const [s, me] of [[side, true], [o, false]]) {
    const c = (r.ev || []).find(x => x.s === s && (x.k === 'r' || x.k === 'yy')); if (!c || c.m > 80 || !whole) continue;
    const after = goals.filter(g => g.t !== undefined && c.t !== undefined ? g.t > c.t : g.m > c.m), us = after.filter(g => g.s === side).length, them = after.length - us;
    if (me) say('red-me', 'red', 10, them ? `Jogaste com menos um desde o minuto ${c.m} e sofreste ${nGoals(them)} depois disso.` : `Jogaste com menos um desde o minuto ${c.m} e não sofreste mais nenhum golo.`);
    else if (us) say('red-them', 'red', 9, `Eles jogaram com menos um desde o minuto ${c.m} e marcaste ${nGoals(us)} depois disso.`);
    else if (!won) say('red-them-wasted', 'red', 9, `Eles jogaram com menos um desde o minuto ${c.m}, mas não marcaste nenhum golo depois disso.`);
    break;
  }
  // --- when the goals came
  if (whole && ga && !won) {
    const late = theirs.filter(g => g.m > 75);
    if (late.length >= 2 || (late.length === 1 && ga - gf <= 1)) {
      const tired = late.every(g => g.en && g.en[i] < TIRED);
      const what = late.length === ga ? (ga === 1 ? 'Sofreste o golo' : ga === 2 ? 'Sofreste os dois golos' : `Sofreste os ${NUM[ga] || ga} golos`) : `Sofreste ${nGoals(late.length)}`;
      say('late-conceded', 'when', 9, `${late.length === 1 && ga > 1 ? `Sofreste o último golo ao minuto ${late[0].m}` : `${what} depois do minuto 75`}${tired ? ', com a equipa cansada' : ''}.`);
    }
  }
  if (whole) {
    let a = 0, b = 0, best = 0, worst = 0, win = null, bestAt = '';
    for (const g of goals) {
      if (g.s === side) a++; else b++;
      if (a - b > best) { best = a - b; bestAt = `${a}–${b}`; }
      if (b - a > worst) worst = b - a;
      if (g.s === side && a === ga + 1) win = g;
    }
    if (won && worst) say('comeback', 'when', 8, worst === 1 ? 'Deste a volta: estiveste a perder e ganhaste.' : `Deste a volta: estiveste a perder por ${NUM[worst] || worst} golos e ganhaste.`);
    else if (won && gf - ga === 1 && win && win.m > 80 && mine.at(-1) === win) say('late-winner', 'when', 7, `O golo da vitória só chegou ao minuto ${win.m}.`);
    if (!won && best) say('lost-lead', 'when', 8, `Estiveste a ganhar ${bestAt} e deixaste fugir a vantagem.`);
    for (let k = 1; k < theirs.length; k++) if (!won && theirs[k].m - theirs[k - 1].m <= 6 && theirs[k].m <= 75) {
      const d = theirs[k].m - theirs[k - 1].m;
      say('quick-two', 'when', 7, `Sofreste dois golos ${d <= 1 ? 'quase seguidos' : `em ${d} minutos`}, aos ${theirs[k - 1].m} e aos ${theirs[k].m}.`); break;
    }
  }
  // --- where and how the shots were taken
  const far = r.full ? st.far[i] : null;
  if (far !== null && sh >= 6 && far / sh >= 0.6 && !won) say('far', 'shots', sh > shO ? 8.5 : 6.5, sh > shO ? `Remataste mais (${sh} contra ${shO}), mas ${far} dos teus ${sh} remates foram de fora da área.` : `${far} dos teus ${sh} remates foram de fora da área.`);
  if (sh >= shO + 5 && xg > xgO + 0.3 && won) say('better', 'shots', 5, `Foste melhor nos números: ${sh} remates contra ${shO} e mais perigo (${dec(xg)} golos esperados contra ${dec(xgO)}).`);
  if (sh >= shO + 4 && on / sh <= 0.25 && !won) say('wayward', 'shots', 7, `Remataste mais (${sh} contra ${shO}), mas ${on ? `só ${on} ${on === 1 ? 'remate foi' : 'remates foram'} à baliza` : 'nenhum remate foi à baliza'}.`);
  if (sh + 5 <= shO && won) say('fewer-won', 'shots', 6, `Ganhaste com menos remates do que eles: ${sh} contra ${shO}.`);
  if (sh + 6 <= shO && !won) say('few-shots', 'shots', 7, `Atacaste pouco: ${sh === 1 ? '1 remate' : `${sh} remates`} contra ${shO}.`);
  if (r.full && r.half && !won) {
    const h1 = r.half[0][i], h2 = r.half[1][i];
    if (h1 >= 5 && h2 <= 2) say('faded', 'shots', 6, h2 ? `Depois do intervalo só remataste ${times(h2)}; na primeira parte tinham sido ${h1}.` : `Depois do intervalo não remataste nenhuma vez; na primeira parte tinham sido ${h1}.`);
  }
  // --- chances turned into goals
  const scored = mine.filter(g => g.k !== 'og').length;
  if (!won && xg - gf >= 0.9) say('waste', 'finish', 8, `Criaste para marcar mais: as tuas oportunidades valiam cerca de ${dec(xg)} golos e ${gf ? `marcaste ${NUM[gf] || gf}` : 'não marcaste nenhum'}.`);
  if (won && on && gf - xg >= 1 && whole && scored === gf) say('clinical', 'finish', 6.5, `Aproveitaste bem: ${nGoals(gf)} em ${on} ${on === 1 ? 'remate' : 'remates'} à baliza.`);
  if (lost && ga >= 2 && onO <= ga + 1 && onO >= ga) say('punished', 'finish', 6, `Eles precisaram de pouco: ${nGoals(ga)} em ${onO} remates à baliza.`);
  if (st.sv[j] >= 5 && !won) say('their-keeper', 'keeper', 7, `O guarda-redes deles fez ${st.sv[j]} defesas.`);
  if (st.sv[i] >= 5 && !lost) say('my-keeper', 'keeper', 6.5, ga ? `O teu guarda-redes fez ${st.sv[i]} defesas.` : `O teu guarda-redes fez ${st.sv[i]} defesas e não sofreste golos.`);
  // --- ball
  if (st.pos[i] >= 57 && sh + 2 <= shO && !won) say('sterile', 'ball', 7, `Tiveste mais bola (${st.pos[i]}%), mas remataste menos do que eles (${sh} contra ${shO}).`);
  if (st.pos[i] <= 43 && won) say('counter', 'ball', 5, `Ganhaste com menos bola do que eles (${st.pos[i]}% de posse).`);
  // --- how the goals were scored
  if (whole) {
    const n = (list, fn) => list.filter(fn).length;
    const cO = n(theirs, g => g.c), cM = n(mine, g => g.c), hO = n(theirs, g => g.k === 'head'), hM = n(mine, g => g.k === 'head'), pO = n(theirs, g => g.k === 'pen');
    if (cO >= 2) say('corners-against', 'how', won ? 5.5 : 7.5, `Sofreste ${nGoals(cO)} na sequência de cantos.`);
    else if (hO >= 2) say('heads-against', 'how', won ? 5.5 : 7.5, `Sofreste ${nGoals(hO)} de cabeça.`);
    else if (pO && lost && ga - gf <= pO) say('pens-against', 'how', 7.5, pO === 1 ? 'Um dos golos deles foi de penálti, e a diferença no fim foi de um golo.' : `Sofreste ${nGoals(pO)} de penálti.`);
    else if (cM >= 2) say('corners-for', 'how', 6, `Marcaste ${nGoals(cM)} na sequência de cantos.`);
    else if (hM >= 2) say('heads-for', 'how', 6, `Marcaste ${nGoals(hM)} de cabeça.`);
    const sub = mine.find(g => g.p && (r.pl?.[side] || []).some(p => p[0] === g.p && p[4]));
    if (sub) say('sub-scored', 'sub', 5.5, `${(r.pl[side].find(p => p[0] === sub.p))[1]} saiu do banco e marcou.`);
  }
  const miss = (r.ev || []).find(x => x.s === side && x.k === 'pm');
  if (miss && !won && ga - gf <= 1) say('pen-missed', 'pen', 8.5, `Falhaste um penálti ao minuto ${miss.m}.`);
  if (r.pens) say('shootout', 'pens', 9.5, `Empate ao fim dos 90 minutos: ${r.pens[side] > r.pens[o] ? 'passaste' : 'ficaste de fora'} nos penáltis, por ${r.pens[side]}–${r.pens[o]}.`);
  // --- nothing stood out: plain numbers, always true
  if (Math.abs(sh - shO) <= 3 && Math.abs(xg - xgO) <= 0.4) say('even', 'shots', 2, `Jogo equilibrado: ${sh} remates teus contra ${shO} e oportunidades parecidas.`);
  say('plain', 'shots', 1, `${sh ? `Remataste ${times(sh)}, ${onT(on)}` : 'Não remataste nenhuma vez'}; eles ${shO ? `${times(shO)}, ${onT(onO)}` : 'também não'}.`);
  say('plain-xg', 'finish', 0.7, `As tuas oportunidades valiam cerca de ${dec(xg)} golos; as deles, ${dec(xgO)}.`);
  say('plain-ball', 'ball', 0.5, `Tiveste ${st.pos[i]}% da bola e acertaste ${st.pa[i]} passes; eles ${st.pa[j]}.`);
  return out;
}
/** The two or three that are shown: heaviest first, one per topic; plain numbers only fill up to two. */
function sentences(r, side) {
  const picked = [];
  for (const x of rules(r, side).sort((a, b) => b.weight - a.weight)) {
    if (picked.length >= 3 || picked.some(p => p.topic === x.topic) || (x.weight < 5 && picked.length >= 2)) continue;
    if (x.key === 'plain' && picked.some(p => p.topic === 'finish' || p.key === 'sterile')) continue;      // those numbers were just given
    picked.push(x);
  }
  return picked.map(x => x.text);
}

// ---------------------------------------------------------------- one record per match
const count = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : '';
/** Why he was the best, in a few words, from what he did. */
function reason(p, x, conceded) {
  const save = count(x.sv, 'defesa', 'defesas');
  const list = [count(p[6], 'golo', 'golos'), count(p[7], 'assistência', 'assistências')];
  if (p[2] === 'G') { list.push(save); if (!conceded) list.push('baliza a zero'); }
  else {
    if ((x.rec || 0) >= 3) list.push(count(x.rec, 'bola recuperada', 'bolas recuperadas'));
    if ((x.kp || 0) >= 2) list.push(count(x.kp, 'passe para remate', 'passes para remate'));
    if ((x.bl || 0) >= 2) list.push(count(x.bl, 'remate bloqueado', 'remates bloqueados'));
    if ((x.dr || 0) >= 3) list.push(count(x.dr, 'finta', 'fintas'));
  }
  const two = list.filter(Boolean).slice(0, 2);
  return two.length ? two.join(' e ') : 'a nota mais alta do jogo';
}
/** Everybody who played: [id, name, position, rating × 10, minute he came on (0 = starter), minute he went off, goals, assists]. */
function lineOf(w, m, side, f) {
  const t = core.club(w, m[side]), ids = [...new Set([...(m.lineups?.[side] || []), ...(m.subbedOut || [])])], order = { G: 0, D: 1, M: 2, A: 3 };
  return ids.map(id => t?.players.find(p => p.id === id)).filter(Boolean).map(p => {
    const on = f.subs.find(x => x.in === p.id), off = f.subs.find(x => x.out === p.id);
    return [p.id, p.name, p.pos, m.rt?.[p.id] ?? ratings.BASE, on ? on.m || 1 : 0, off ? off.m || 1 : 0, f.goals.filter(g => g.p === p.id).length, f.goals.filter(g => g.a === p.id).length];
  }).sort((a, b) => !!a[4] - !!b[4] || order[a[2]] - order[b[2]]);
}
/** The best rating of both teams; level: the side that won, then goals. Whoever was sent off is out of it. */
function best(m, pl, f) {
  const lead = m.pens ? Math.sign(m.pens.home - m.pens.away) : Math.sign(m.hg - m.ag), gone = new Set(f.cards.filter(c => c.k === 'r' || c.k === 'yy').map(c => c.p));
  let top = null;
  for (const side of SIDES) for (const p of pl[side]) {
    if (gone.has(p[0]) || m.rt?.[p[0]] === undefined) continue;
    const c = { side, p, key: [p[3], side === 'home' ? lead : -lead, p[6], p[7]] };
    const d = top ? c.key.map((v, i) => v - top.key[i]).find(Boolean) || 0 : 1;
    if (d > 0) top = c;
  }
  return top && { id: top.p[0], n: top.p[1], s: top.side, r: top.p[3], why: reason(top.p, f.pl[top.p[0]] || {}, top.side === 'home' ? m.ag : m.hg) };
}
function build(w, m) {
  const f = facts(m) || { full: false, far: [0, 0], half: null, goals: [], cards: [], hurt: [], subs: [], pl: {} };
  const pl = { home: lineOf(w, m, 'home', f), away: lineOf(w, m, 'away', f) }, two = k => SIDES.map(s => Number(m[k]?.[s]) || 0);
  const saves = SIDES.map(s => pl[s].reduce((n, p) => n + (f.pl[p[0]]?.sv || 0), 0));
  const rec = {
    id: m.id, season: w.season, round: m.cup ? null : w.round + 1, div: m.division || null, cup: m.cup ? { name: m.cupName, stage: m.cupStage } : null,
    home: m.home, away: m.away, hg: m.hg, ag: m.ag, pens: m.pens || null, full: f.full,
    st: { pos: two('possession'), sh: two('shots'), on: two('shotsOnTarget'), far: f.far, xg: two('xg'), co: two('corners'), fo: two('fouls'), of: two('offsides'), pa: two('accuratePasses'), sv: saves },
    g: f.goals.map(g => ({ ...g })),                 // p, a = player ids (names are in pl); n only for an own goal
    ev: [...f.cards, ...f.hurt.map(x => ({ ...x, k: 'inj' }))].sort((a, b) => a.m - b.m),
    pl, half: f.half, mom: best(m, pl, f)
  };
  return rec;
}
/** Table position before and after the matches of this league round (worked out here: the last round resets the table). */
function positions(w, clubId) {
  const me = core.club(w, clubId); if (!me || !w.standings?.[clubId]) return null;
  const at = v => w.clubs.filter(c => c.div === me.div).sort(core.tableCmp(v)).findIndex(c => c.id === clubId) + 1;
  const standings = Object.fromEntries(Object.entries(w.standings).map(([k, s]) => [k, { ...s }]));
  for (const m of w.live.matches) {
    const h = standings[m.home], a = standings[m.away]; if (!h || !a) continue;
    h.gf += m.hg; h.ga += m.ag; a.gf += m.ag; a.ga += m.hg;
    h.pts += m.hg > m.ag ? 3 : m.hg === m.ag ? 1 : 0; a.pts += m.ag > m.hg ? 3 : m.hg === m.ag ? 1 : 0;
  }
  return [w.standings[clubId].played ? at(w) : null, at({ ...w, standings })];     // null: first match, there was no table yet
}

/** Round over (called while w.live is still there): records for the coaches' matches, season tally for every player. */
function collect(w) {
  if (!w.live) return;
  // which round this was: the screen asks whether the coach's newest record belongs to it (he may have had no match)
  w.lastRound = { n: (w.lastRound?.n || 0) + 1, season: w.season, round: w.live.cup ? null : w.round + 1, cup: w.live.cup ? { name: w.live.cupName, stage: w.live.cupStage } : null };
  for (const m of w.live?.matches || []) {
    const coaches = SIDES.map(s => w.members.find(x => x.clubId === m[s])?.userId || null);
    const rec = build(w, m); rec.n = w.lastRound.n;
    tally(w, m, rec);
    if (!coaches.some(Boolean)) continue;
    rec.who = { home: coaches[0], away: coaches[1] };
    rec.say = {}; rec.pos = {};
    SIDES.forEach((s, i) => { if (!coaches[i]) return; rec.say[s] = sentences(rec, s); if (!m.cup) rec.pos[s] = positions(w, m[s]); });
    // only needed to write the sentences
    delete rec.half; delete rec.full; delete rec.st.far; delete rec.st.sv; for (const g of rec.g) { delete g.en; delete g.c; } for (const x of rec.ev) delete x.t;
    (w.recaps ||= []).unshift(rec);
  }
  if (!w.recaps) return;
  // the last KEEP matches of each coach who is still here
  const here = new Set(w.members.map(x => x.userId)), seen = {};
  w.recaps = w.recaps.filter(r => {
    let keep = false;
    for (const uid of new Set(Object.values(r.who || {}))) if (uid && here.has(uid) && (seen[uid] = (seen[uid] || 0) + 1) <= KEEP) keep = true;
    return keep;
  });
}
/** p.ms = { s: season, n: matches, r: sum of the ratings × 10, m: times man of the match }. */
function tally(w, m, rec) {
  for (const side of SIDES) {
    const t = core.club(w, m[side]); if (!t) continue;
    for (const row of rec.pl[side]) {
      if (m.rt?.[row[0]] === undefined) continue;
      const p = t.players.find(x => x.id === row[0]); if (!p) continue;
      if (p.ms?.s !== w.season) p.ms = { s: w.season, n: 0, r: 0, m: 0 };
      p.ms.n++; p.ms.r += row[3]; if (rec.mom?.id === p.id) p.ms.m++;
    }
  }
}
/** The coach's own last matches, newest first. */
const view = (w, uid) => (w.recaps || []).filter(r => r.who?.home === uid || r.who?.away === uid).slice(0, KEEP);

module.exports = { KEEP, TIRED, feed, onEvent, rules, sentences, build, positions, collect, view };

},
"server/tactics.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// RetroFoot '98 V13.2 · Tática fina estilo CM: instruções de equipa, por jogador, bolas paradas e plano B.
const OPTIONS = {
  line: ['Recuada', 'Normal', 'Subida'],
  tempo: ['Lento', 'Normal', 'Rápido'],
  width: ['Estreito', 'Normal', 'Largo'],
  pass: ['Curto', 'Misto', 'Direto'],
  mentality: ['Defender', 'Normal', 'Atacar'],
  intensity: ['Baixa', 'Normal', 'Alta'],
  when: ['losing', 'drawing', 'winning']
};
const pick = (v, list, def) => list.includes(v) ? v : def;
const plain = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};

/** Validates and stores team instructions, player instructions, set-piece takers and plan B. */
function setAdvanced(t, body) {
  const x = plain(body.tactics);
  const ids = new Set(t.players.map(p => p.id));
  const setp = {};
  for (const k of ['corner', 'fk', 'pen']) if (x.setp?.[k]) { if (!ids.has(x.setp[k])) throw Error('Marcador de bolas paradas inválido.'); setp[k] = x.setp[k]; }
  t.tactics = {
    line: pick(x.line, OPTIONS.line, 'Normal'), trap: !!x.trap, tempo: pick(x.tempo, OPTIONS.tempo, 'Normal'),
    width: pick(x.width, OPTIONS.width, 'Normal'), pass: pick(x.pass, OPTIONS.pass, 'Misto'), cornerCB: !!x.cornerCB, setp,
    // V16: which ready-made tactic was picked on the board (only a label for the screen)
    preset: pick(x.preset, ['base', 'laterais', 'alas', 'pressao', 'contra', 'meio', 'custom'], undefined)
  };
  if (body.instructions && typeof body.instructions === 'object') {
    const ins = {};
    let markers = 0;
    for (const [pid, v] of Object.entries(body.instructions)) {
      if (!ids.has(pid) || !v) continue;
      const run = Math.max(-1, Math.min(1, Number(v.run) | 0)), shoot = Math.max(-1, Math.min(1, Number(v.shoot) | 0));
      const mark = !!v.mark && markers < 2, stay = !!v.stay;
      // V14.4: tactic-board arrows — where the player moves when the team has the ball (steps: forward/back, left/right)
      // free arrow (board %, from the player's spot); older saves used steps (mx forward, my sideways)
      const num = x => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
      let adx = num(v.adx), ady = num(v.ady);
      if (!adx && !ady && (v.mx || v.my)) { adx = Math.max(-2, Math.min(2, Math.round(num(v.my)))) * 12; ady = -Math.max(-2, Math.min(2, Math.round(num(v.mx)))) * 8; }
      adx = Math.round(Math.max(-45, Math.min(45, adx)) * 10) / 10; ady = Math.round(Math.max(-45, Math.min(45, ady)) * 10) / 10;
      // V14.4: own position on the tactic board (board %: px left→right, py top = attack → bottom = own goal)
      const hasPos = Number.isFinite(Number(v.px)) && Number.isFinite(Number(v.py)) && v.px !== null && v.py !== null && v.px !== '' && v.py !== '';
      const px = hasPos ? Math.round(Math.max(7, Math.min(93, Number(v.px))) * 10) / 10 : undefined, py = hasPos ? Math.round(Math.max(7, Math.min(84, Number(v.py))) * 10) / 10 : undefined;
      if (mark) markers++;
      // V16: the role picked in the tactics screen (only its name; its effect is the instructions above)
      const role = typeof v.role === 'string' && /^[a-z0-9]{1,8}$/.test(v.role) ? v.role : undefined;
      if (run || shoot || mark || stay || adx || ady || hasPos || role) { ins[pid] = { run: stay ? Math.min(0, run) : run, shoot, mark, stay }; if (adx || ady) { ins[pid].adx = adx; ins[pid].ady = ady; } if (hasPos) { ins[pid].px = px; ins[pid].py = py; } if (role) ins[pid].role = role; }
    }
    t.instructions = ins;
  }
  if ('planB' in body) {
    const b = body.planB;
    if (!b || !b.enabled) t.planB = null;
    else {
      const minute = Math.max(20, Math.min(85, Number(b.minute) | 0 || 60));
      t.planB = {
        enabled: true, when: pick(b.when, OPTIONS.when, 'losing'), minute,
        set: {
          m: pick(b.set?.m, OPTIONS.mentality, 'Atacar'), i: pick(b.set?.i, OPTIONS.intensity, 'Alta'),
          line: pick(b.set?.line, OPTIONS.line, 'Normal'), tempo: pick(b.set?.tempo, OPTIONS.tempo, 'Rápido'),
          width: pick(b.set?.width, OPTIONS.width, 'Largo'), pass: pick(b.set?.pass, OPTIONS.pass, 'Direto')
        }
      };
    }
  }
}

/** V16: up to 3 saved tactics per club (Tática 1/2/3). Each one is checked with the same rules as the live tactic. */
function setSlots(t, slots, formations) {
  if (!Array.isArray(slots)) return;
  t.tacticSlots = slots.slice(0, 3).map((sl, i) => {
    if (!sl || typeof sl !== 'object') return null;
    const tmp = { players: t.players };
    setAdvanced(tmp, { tactics: sl.tactics || {}, instructions: sl.instructions || {}, planB: sl.planB || null });
    return {
      name: require('./core').cleanText(sl.name, 20) || `Tática ${i + 1}`,
      formation: typeof sl.formation === 'string' && Object.hasOwn(formations, sl.formation) ? sl.formation : t.formation,
      mentality: pick(sl.mentality, OPTIONS.mentality, 'Normal'), intensity: pick(sl.intensity, OPTIONS.intensity, 'Normal'),
      tactics: tmp.tactics, instructions: tmp.instructions, planB: tmp.planB
    };
  });
  if (Number.isInteger(t.activeSlot) && !t.tacticSlots[t.activeSlot]) t.activeSlot = null;
}

/** Live: activates plan B once when its condition is met. Returns text for the commentary or null. */
function checkPlanB(t, m, side) {
  const pb = t.planB;
  if (!pb?.enabled || m.planB?.[side] || m.minute < pb.minute) return null;
  const diff = side === 'home' ? m.hg - m.ag : m.ag - m.hg;
  const ok = pb.when === 'losing' ? diff < 0 : pb.when === 'drawing' ? diff === 0 : diff > 0;
  if (!ok) return null;
  (m.planB ||= {})[side] = true;
  return pb.set;
}

// ---------------------------------------------------------------- V25: every AI club has a style of its own
// Until V24 they all played 4-4-2, Normal, Normal, so there was nothing to scout. The style comes from the club's id: it is
// the same all season (and in saves from before V25) and nothing has to be stored. Each one mixes settings that pull in
// opposite directions, so that no style is worth more than another and the goals per match stay where they were
// (measured with `node tools/scout-exp.js styles`). One line = one style in one formation; n = how many clubs get it.
const STYLES = [
  { k: 'equilibrio', n: 2, f: '4-4-2', set: {} },
  { k: 'equilibrio', n: 2, f: '4-4-2', set: { pass: 'Direto' } },
  { k: 'pressao', n: 2, f: '4-4-2', set: { i: 'Alta', line: 'Subida', trap: true } },
  { k: 'pressao', n: 1, f: '4-2-4', set: { i: 'Alta', line: 'Subida', trap: true } },
  { k: 'posse', n: 2, f: '4-3-3', set: { pass: 'Curto', tempo: 'Lento', line: 'Recuada' } },
  { k: 'posse', n: 1, f: '3-5-2', set: { pass: 'Curto', tempo: 'Lento', line: 'Recuada' } },
  { k: 'contra', n: 2, f: '4-4-2', set: { pass: 'Direto', tempo: 'Lento', line: 'Recuada' } },
  { k: 'contra', n: 1, f: '5-3-2', set: { pass: 'Direto', tempo: 'Lento', line: 'Recuada' } },
  { k: 'ferrolho', n: 1, f: '4-5-1', set: { m: 'Defender', tempo: 'Lento', pass: 'Direto' } },
  { k: 'alas', n: 2, f: '4-3-3', set: { width: 'Largo', pass: 'Direto' } },
  { k: 'alas', n: 1, f: '3-5-2', set: { width: 'Largo', pass: 'Direto' } },
  { k: 'ataque', n: 2, f: '4-4-2', set: { m: 'Atacar', line: 'Recuada', pass: 'Direto' } },
  { k: 'ataque', n: 1, f: '3-4-3', set: { m: 'Atacar', line: 'Recuada', pass: 'Direto' } }
];
const BAG = STYLES.flatMap(s => Array(s.n).fill(s));
const fullStyle = s => ({ k: s.k, f: s.f, m: 'Normal', i: 'Normal', line: 'Normal', tempo: 'Normal', width: 'Normal', pass: 'Misto', trap: false, ...s.set });
const styleHash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ (h >>> 13)) >>> 0; };
/** How this club plays when no human coaches it. */
function styleOf(t) {
  const h = styleHash(t.id);
  return { ...fullStyle(BAG[h % BAG.length]), cornerCB: (h >>> 16) % 2 === 0 };
}
/** The style's formation if there are enough players fit for it; otherwise the plain 4-4-2. */
function fitFormation(t, f) {
  const counts = require('./core').FORMATIONS[f], ok = p => !(p.injury > 0) && !(p.susp > 0);
  return counts && ['G', 'D', 'M', 'A'].every((pos, i) => t.players.filter(p => p.pos === pos && ok(p)).length >= counts[i]) ? f : '4-4-2';
}
/** Puts the club's style on an AI club before a match (and clears what a coach who has left had prepared). */
function applyStyle(t, formation) {
  const s = styleOf(t);
  t.formation = formation || fitFormation(t, s.f); t.mentality = s.m; t.intensity = s.i;
  t.tactics = { line: s.line, trap: s.trap, tempo: s.tempo, width: s.width, pass: s.pass, cornerCB: s.cornerCB, setp: {} };
  t.instructions = {}; t.planB = null;
}

module.exports = { OPTIONS, STYLES, fullStyle, setAdvanced, setSlots, checkPlanB, styleOf, fitFormation, applyStyle };

},
"server/transfers.js": function (module, exports, require, __dirname, __filename) {
'use strict';
// RetroFoot '98 V14 · Mercado realista.
// Janelas de transferências, preço pedido pela IA (com jogadores intocáveis), negociação com paciência limitada,
// propostas da IA pelos jogadores dos treinadores, salário pedido pelo jogador, vontade de mudar de clube,
// teto salarial da direção, regras anti-conluio entre treinadores e agentes livres.
const core = require('./core');
const clamp = core.clamp;
const CAP = { 1: 50, 2: 43, 3: 35, 4: 27 };
// Janelas (índice da jornada, inclusive): jornadas 1–5 (verão) e 12–15 (inverno).
const WINDOWS = [[0, 4], [11, 14]];
const WAGE_CAP = { 1: 2400, 2: 1500, 3: 950, 4: 450 };
const MIN_AT = { G: 2, D: 5, M: 5, A: 3 };
const SURPLUS_AT = { G: 2, D: 6, M: 6, A: 4 };
const NEED_AT = { G: 1, D: 4, M: 4, A: 2 };
const isHuman = (w, clubId) => w.members.some(m => m.clubId === clubId);
const r50 = x => Math.max(50, Math.round(x / 50) * 50);
const rnd = (a, b) => a + Math.random() * (b - a);
const fmt = n => Math.round(n).toLocaleString('pt-PT');

/** Instalments a club still has to pay for earlier purchases. */
function owedInstalments(w, clubId) {
  return (w.transferNews || []).filter(x => x.type === 'instalment' && x.buyer === clubId).reduce((a, x) => a + (x.amount || 0), 0);
}
// ---------------------------------------------------------------- windows
function windowOpen(w) {
  if (w.options?.windows === false) return true;
  return WINDOWS.some(([a, b]) => w.round >= a && w.round <= b);
}
function windowInfo(w) {
  if (w.options?.windows === false) return { open: true, always: true, text: 'Mercado sempre aberto neste mundo.' };
  const cur = WINDOWS.find(([a, b]) => w.round >= a && w.round <= b);
  if (cur) return { open: true, closesAfter: cur[1] + 1, text: `Mercado aberto até à jornada ${cur[1] + 1}.` };
  const next = WINDOWS.find(([a]) => a > w.round);
  return { open: false, opensAt: next ? next[0] + 1 : 1, text: next ? `Mercado fechado: abre na jornada ${next[0] + 1}. Agentes livres podem ser contratados a qualquer altura.` : 'Mercado fechado até à próxima época. Agentes livres podem ser contratados a qualquer altura.' };
}
function requireWindow(w) {
  if (!windowOpen(w)) throw Error(windowInfo(w).text);
}

// ---------------------------------------------------------------- wages and willingness
const wageBill = t => t.players.reduce((a, p) => a + (p.wage || 0), 0);
const wageCap = t => Math.round(WAGE_CAP[t.div] * (1 + Math.max(0, (t.stadium?.level || 1) - 1) * 0.06));
/** Salário que o jogador pede para assinar pelo clube comprador. */
function wageDemand(p, buyer, seller) {
  const divK = { 1: 1.25, 2: 1.05, 3: 0.9, 4: 0.8 }[buyer.div] || 1;
  let d = p.skill * p.skill * 0.04 * divK * (p.age < 30 ? 1.05 : 0.9);
  if (seller && buyer.div < seller.div) d = Math.max(d, (p.wage || 0) * 1.25);
  d = Math.max(d, (p.wage || 0) * 1.05);
  return Math.max(7, Math.round(d));
}
/** Motivo pelo qual o jogador recusa mudar, ou null. */
function refusal(p, buyer, seller) {
  if (p.skill > CAP[buyer.div]) return `${p.name} é forte demais para a ${buyer.div}.ª Divisão (teto ${CAP[buyer.div]}).`;
  if (seller && buyer.div >= seller.div + 2 && p.age < 31) return `${p.name} não aceita descer duas divisões.`;
  return null;
}
function checkWages(w, buyer, newWage) {
  if (!isHuman(w, buyer.id)) return;
  const after = wageBill(buyer) + newWage, cap = wageCap(buyer);
  if (after > cap) throw Error(`A direção não aprova: a massa salarial passaria para ${fmt(after)} por jornada (limite ${fmt(cap)}). Vende ou dispensa alguém primeiro.`);
}

// ---------------------------------------------------------------- AI as seller
function importance(seller, p) {
  const same = seller.players.filter(q => q.pos === p.pos).sort((a, b) => b.skill - a.skill);
  const rank = same.indexOf(p);
  const best = [...seller.players].sort((a, b) => b.skill - a.skill).slice(0, 3).includes(p);
  return { rank, starter: seller.lineup.includes(p.id) || rank < NEED_AT[p.pos], best, surplus: same.length > SURPLUS_AT[p.pos] && rank >= NEED_AT[p.pos], count: same.length };
}
function askingPrice(w, seller, p) {
  const v = core.valuation(p), im = importance(seller, p);
  let k = im.best ? 1.6 : im.starter ? 1.3 : im.surplus ? 0.9 : 1.1;
  if (seller.budget < 0) k *= 0.85;
  if ((p.contract ?? 2) <= 1) k *= 0.88;
  if (p.unhappy) k = Math.min(k, 0.85); // the player asked to leave
  return r50(v * k);
}
function aiSellBlock(w, seller, p) {
  if (seller.players.length <= 16) return 'O clube tem o plantel curto e não vende ninguém.';
  if (importance(seller, p).count <= MIN_AT[p.pos]) return 'O clube não pode ficar sem jogadores nesta posição.';
  return null;
}
function settle(w, o) {
  if (!windowOpen(w)) { o.status = 'expired'; o.turn = 'none'; o.note = 'O mercado fechou antes de o negócio ficar fechado.'; return; }
  const buyer = core.club(w, o.buyerId), seller = core.club(w, o.sellerId);
  const p = seller?.players.find(x => x.id === o.playerId);
  if (!buyer || !p) throw Error('O jogador deixou de estar disponível.');
  const why = refusal(p, buyer, seller); if (why) throw Error(why);
  const newWage = o.kind === 'buy' ? wageDemand(p, buyer, seller) : 0;
  if (o.kind === 'buy') checkWages(w, buyer, newWage);
  else checkWages(w, buyer, Math.round((p.wage || 0) * (o.wageShare || 100) / 100));
  core.fulfill(w, o);
  if (o.kind === 'buy') { p.wage = newWage; p.baseWage = newWage; p.contract = Math.max(p.contract ?? 2, 3); p.clauseLevel = 'Normal'; }
  p.listPrice = null; delete p.unhappy;
  o.status = 'completed'; o.turn = 'none';
  // anti-conluio: negócios entre treinadores muito abaixo do valor ficam registados nas notícias
  if (isHuman(w, buyer.id) && isHuman(w, seller.id) && o.kind === 'buy' && o.amount < core.valuation(p) * 0.8)
    core.log(w, `⚠ Negócio entre treinadores abaixo do valor de mercado: ${p.name} por ${fmt(o.amount)} contos (vale cerca de ${fmt(core.valuation(p))}).`);
}
/** Resposta do diretor desportivo de um clube da IA a uma proposta (compra ou empréstimo). */
function aiAsSeller(w, o) {
  const seller = core.club(w, o.sellerId), buyer = core.club(w, o.buyerId);
  const p = seller.players.find(x => x.id === o.playerId);
  const reject = note => { o.status = 'rejected'; o.turn = 'none'; o.note = note; };
  if (!p) return reject('O jogador já não está disponível.');
  const block = aiSellBlock(w, seller, p); if (block) return reject(block);
  const why = refusal(p, buyer, seller); if (why) return reject(why);
  o.rounds = (o.rounds || 0) + 1;
  if (o.kind === 'loan') {
    if (importance(seller, p).starter) return reject('É titular: o clube não o empresta.');
    const floor = r50(core.valuation(p) * 0.04);
    const optionMin = askingPrice(w, seller, p);
    if (o.option > 0 && o.option < optionMin) {
      if (o.rounds >= 3) return reject('O clube desistiu do empréstimo.');
      o.option = optionMin; o.amount = Math.max(o.amount, floor); o.wageShare = Math.max(50, o.wageShare); o.turn = 'buyer';
      o.note = `O clube só aceita uma opção de compra de pelo menos ${fmt(optionMin)} contos (ou empréstimo sem opção).`;
      return;
    }
    if (o.amount >= floor && o.wageShare >= 50) { try { settle(w, o); } catch (e) { reject(e.message); } return; }
    if (o.rounds >= 3) return reject('O clube desistiu do empréstimo.');
    o.amount = floor; o.wageShare = Math.max(50, o.wageShare); o.turn = 'buyer'; o.note = `O clube aceita emprestar por ${fmt(floor)} contos, com pelo menos metade do salário pago por ti.`;
    return;
  }
  const ask = o.ask || askingPrice(w, seller, p);
  o.ask = ask;
  if (o.amount >= ask) { try { settle(w, o); } catch (e) { reject(e.message); } return; }
  if (o.rounds >= 4) { (seller.noTalks ||= {})[buyer.id + ':' + p.id] = w.roundsPlayed + 3; return reject('O clube perdeu a paciência e fechou as negociações (3 jornadas).'); }
  if (o.amount < ask * 0.55) return reject(`Oferta insuficiente. O clube nem responde a menos de metade do que pede.`);
  // cada ronda o clube desce um pouco, mas nunca abaixo de 92% do preço inicial
  const next = o.rounds >= 2 ? Math.max(r50(ask * 0.92), r50((ask + o.amount) / 2 + ask * 0.06)) : ask;
  o.ask = Math.min(ask, next); o.amount = o.ask; o.turn = 'buyer';
  o.note = o.rounds >= 2 ? `O clube baixou para ${fmt(o.ask)} contos. Última oportunidade antes de perder a paciência.` : `O diretor desportivo pede ${fmt(o.ask)} contos.`;
}

// ---------------------------------------------------------------- AI as buyer (offers for the coaches' players)
function aiAsBuyer(w, o) {
  const reject = note => { o.status = 'rejected'; o.turn = 'none'; o.note = note; };
  o.rounds = (o.rounds || 0) + 1;
  if (o.amount <= o.maxPay) { try { settle(w, o); } catch (e) { reject(e.message); } return; }
  if (o.rounds >= 3) return reject('O clube comprador desistiu: o preço é alto demais.');
  const counter = r50(Math.min(o.maxPay, (o.amount + o.maxPay) / 2));
  o.amount = counter; o.turn = 'seller'; o.note = `O clube sobe a proposta para ${fmt(counter)} contos.`;
}
function aiOffersForHumans(w) {
  if (!windowOpen(w)) return;
  for (const t of w.clubs.filter(c => isHuman(w, c.id))) {
    if (Math.random() > 0.4) continue;
    if (w.offers.some(o => o.ai && o.sellerId === t.id && o.status === 'pending')) continue;
    if (t.players.length <= 16) continue;
    const pool = [...t.players].filter(p => !p.loan && (p.noResaleUntil || 0) <= w.roundsPlayed).sort((a, b) => core.valuation(b) - core.valuation(a)).slice(0, 10);
    const p = pool[Math.floor(Math.random() * pool.length)]; if (!p) continue;
    const value = aiWorth(w, p);
    const buyers = w.clubs.filter(c => !isHuman(w, c.id) && c.id !== t.id && !refusal(p, c, t) && c.players.length < 24 && c.budget > value * 1.2 + 3000);
    const buyer = buyers[Math.floor(Math.random() * buyers.length)]; if (!buyer) continue;
    // V22: an opening offer under the value and a ceiling a little over it (it went up to 1.4x: countering every
    // offer sold players for a third more than any club would ask for them)
    const amount = r50(value * rnd(0.8, 1));
    const o = { id: core.id(), buyerId: buyer.id, sellerId: t.id, playerId: p.id, playerName: p.name, kind: 'buy', amount, installments: 0, sellOn: 0, duration: 0, wageShare: 0, option: 0, status: 'pending', turn: 'seller', createdRound: w.roundsPlayed, expires: w.roundsPlayed + 2, ai: true, maxPay: r50(value * rnd(0.98, 1.15)), note: `O ${buyer.name} quer contratar ${p.name}.` };
    w.offers.unshift(o); w.offers = w.offers.slice(0, 150);
    core.log(w, `📨 O ${buyer.name} fez uma proposta de ${fmt(amount)} contos por ${p.name} (${t.name}).`);
  }
}
/**
 * V21: what a player is worth to an AI buyer. Someone a coach signed without a fee, this season or the last one, is
 * not bought back for a full fee: signing free agents and selling them on paid a 4th-division club years of income.
 */
function aiWorth(w, p) {
  const since = p.freeSigned !== undefined ? w.season - p.freeSigned : 99;
  const v = core.valuation(p) * (since <= 1 ? 0.3 : p.callUp && since <= 3 ? 0.6 : 1);
  // V22: cooling-off. For a season after a coach bought him, AI clubs know the fee and pay at most 10% over it:
  // buying low and selling at once for the full value was a money machine. Held for a season, he is worth his value.
  return flipping(w, p) ? Math.min(v, p.paid.a * FLIP_MARGIN) : v;
}
const FLIP_ROUNDS = 24, FLIP_MARGIN = 1.1;
const flipping = (w, p) => !!p.paid && (w.roundsPlayed || 0) - p.paid.at < FLIP_ROUNDS;
/** V22: the most an AI club pays for a player a coach lists for sale, and the chance per round at a given price. */
const LIST_MAX = 1.05;
function listedChance(worth, price) {
  const r = price / Math.max(1, worth);
  return r > LIST_MAX ? 0 : clamp(0.6 - (r - 0.85) * 2.4, 0.1, 0.6);
}
function expireOffers(w) {
  for (const o of w.offers) if (o.status === 'pending' && w.roundsPlayed - (o.createdRound ?? w.roundsPlayed) >= 3) { o.status = 'expired'; o.turn = 'none'; o.note = 'A proposta expirou sem resposta.'; }
}

// ---------------------------------------------------------------- offers made by coaches
/** Half of the market value the buyer can see (estimated with the buyer's scouting knowledge). */
function minHumanPrice(w, buyer, seller, p) {
  const youth = require('./youth');
  const k = youth.knowledge(w, buyer, seller, p.id);
  const { est } = youth.estimate(buyer, p, k);
  return r50(core.valuation({ ...p, skill: est, pot: k >= 3 ? p.pot : undefined }) * 0.5);
}
/** Valida uma proposta de um treinador e devolve o objeto da proposta. */
function buildOffer(w, team, data) {
  const seller = w.clubs.find(c => c.players.some(p => p.id === data.playerId));
  if (!seller || seller.id === team.id) throw Error('Jogador não disponível.');
  const p = seller.players.find(x => x.id === data.playerId);
  if (p.loan) throw Error('Jogador emprestado.');
  requireWindow(w);
  const kind = data.kind === 'loan' ? 'loan' : 'buy';
  const amount = core.number(data.amount, 0, 99999999);
  const installments = kind === 'buy' ? core.number(data.installments, 0, amount) : 0;
  const duration = kind === 'loan' && [4, 8, 12, 24].includes(Number(data.duration)) ? Number(data.duration) : 8;
  const wageShare = kind === 'loan' && [25, 50, 75, 100].includes(Number(data.wageShare)) ? Number(data.wageShare) : 75;
  const sellOn = kind === 'buy' ? core.number(data.sellOn, 0, 25) : 0;
  const option = kind === 'loan' ? core.number(data.option, 0, 99999999) : 0;
  if (amount <= 0) throw Error('Indica um valor.');
  if (installments > amount * 0.5) throw Error('No máximo metade do valor pode ficar para pagar mais tarde.');
  const owed = owedInstalments(w, team.id);
  if (team.budget - owed < amount - installments + 600) throw Error(owed ? `Orçamento insuficiente: ainda deves ${fmt(owed)} contos em prestações.` : 'Orçamento insuficiente para esta proposta e a reserva mínima.');
  // what is left after paying now must cover at least half of everything still to be paid later
  if (installments && team.budget - (amount - installments) - 600 < (owed + installments) * 0.5) throw Error('Dívida a prestações demasiado alta para o teu saldo. Paga mais agora ou espera pelas prestações em curso.');
  if (p.skill > CAP[team.div] + (kind === 'loan' ? 4 : 0)) throw Error('Força acima do teto desta divisão.');
  if (team.players.length >= 25) throw Error('Plantel cheio (máximo 25).');
  if (seller.players.length <= 14) throw Error('O clube vendedor tem poucos jogadores.');
  if (w.offers.some(o => o.playerId === p.id && o.status === 'pending' && o.buyerId === team.id)) throw Error('Já tens uma proposta em curso por este jogador.');
  if ((seller.noTalks?.[team.id + ':' + p.id] || -1) > w.roundsPlayed) throw Error('Este clube não quer voltar a negociar contigo por este jogador tão cedo.');
  if (isHuman(w, seller.id)) {
    const floor = minHumanPrice(w, team, seller, p);
    if (kind === 'buy' && amount < floor) throw Error(`Entre treinadores o preço mínimo é metade do valor de mercado (${fmt(floor)} contos).`);
    if (kind === 'loan' && option && amount + option < floor) throw Error(`Entre treinadores, empréstimo + opção de compra têm de somar pelo menos metade do valor de mercado (${fmt(floor)} contos).`);
    if ((p.noResaleUntil || 0) > w.roundsPlayed) throw Error(`${p.name} foi contratado há pouco e não pode ser revendido a outro treinador antes da jornada ${p.noResaleUntil - w.roundsPlayed + w.round + 1}.`);
  }
  const why = refusal(p, team, seller); if (why) throw Error(why);
  return { id: core.id(), buyerId: team.id, sellerId: seller.id, playerId: p.id, playerName: p.name, kind, amount, installments, sellOn, duration, wageShare, option, status: 'pending', turn: 'seller', createdRound: w.roundsPlayed };
}
/** Depois de criada ou de uma contraproposta: a IA responde logo quando é a vez dela. */
function aiTurn(w, o) {
  if (o.status !== 'pending') return;
  const waiting = o.turn === 'buyer' ? o.buyerId : o.sellerId;
  if (isHuman(w, waiting)) return;
  if (o.turn === 'seller') aiAsSeller(w, o); else if (o.ai) aiAsBuyer(w, o);
}
function respond(w, team, data) {
  const o = w.offers.find(x => x.id === data.offerId);
  if (!o || o.status !== 'pending') throw Error('Proposta não disponível.');
  const expected = o.turn === 'buyer' ? o.buyerId : o.sellerId;
  if (team.id !== expected) throw Error('Não és o destinatário desta decisão.');
  if (data.decision === 'reject') { o.status = 'rejected'; o.turn = 'none'; core.log(w, `Proposta por ${o.playerName} recusada.`); return; }
  if (data.decision === 'counter') {
    const next = core.number(data.amount, 0, 99999999); if (next <= 0) throw Error('Indica um valor válido.');
    const p = core.club(w, o.sellerId)?.players.find(x => x.id === o.playerId);
    if (p && isHuman(w, o.buyerId) && isHuman(w, o.sellerId) && (o.kind === 'buy' || o.option) && next + (o.kind === 'loan' ? o.option || 0 : 0) < minHumanPrice(w, core.club(w, o.buyerId), core.club(w, o.sellerId), p)) throw Error('Entre treinadores o preço mínimo é metade do valor de mercado.');
    o.amount = next; o.turn = o.turn === 'buyer' ? 'seller' : 'buyer'; o.note = 'Nova contraproposta.';
    aiTurn(w, o); return;
  }
  if (data.decision === 'accept') { requireWindow(w); settle(w, o); return; }
  throw Error('Decisão inválida.');
}

// ---------------------------------------------------------------- free agents
function freeAgentAsk(p) { return Math.max(7, Math.round(p.skill * p.skill * 0.034 * (p.age < 30 ? 1 : 0.85))); }
function ensureFreeAgents(w) {
  if (w.freeAgents) return;
  w.freeAgents = [];
  const powers = [35, 30, 27, 23, 20, 17];
  for (let i = 0; i < 18; i++) {
    const pos = ['G', 'D', 'D', 'M', 'M', 'A'][i % 6];
    const used = new Set(w.clubs.flatMap(c => c.players.map(p => p.name)));
    const pools = core.seed.RETRO_DB[w.country]?.names || core.seed.RETRO_DB.PT.names;
    const p = core.newPlayer(require('./names').randomName(pools, used), pos, w.country, powers[i % powers.length], false);
    p.age = 27 + Math.floor(Math.random() * 7); p.contract = 0;
    addFree(w, p);
  }
}
function addFree(w, p) {
  w.freeAgents ||= [];
  const base = freeAgentAsk(p);
  Object.assign(p, { listPrice: null, loan: null, clauseLevel: 'Normal', contract: 0, ask: base, freeSince: w.roundsPlayed || 0, tries: {} });
  p.pot ??= p.skill;   // V21: set here, not by chance the next time the save is loaded
  w.freeAgents.unshift(p); w.freeAgents = w.freeAgents.slice(0, 60);
}
function signFree(w, t, playerId, wage) {
  ensureFreeAgents(w);
  const p = w.freeAgents.find(x => x.id === playerId); if (!p) throw Error('Agente livre já não está disponível.');
  if (t.players.length >= 25) throw Error('Plantel cheio (máximo 25).');
  if (p.skill > CAP[t.div]) throw Error(`Força acima do teto da ${t.div}.ª Divisão.`);
  wage = Math.round(Number(wage)); if (!Number.isFinite(wage) || !(wage > 0)) throw Error('Indica um salário.');
  if (p.releasedBy === t.id && (p.releasedUntil || 0) > w.roundsPlayed) throw Error(`${p.name} saiu do teu clube há pouco e não quer voltar esta época.`);
  p.tries ||= {}; const tries = p.tries[t.id] || 0;
  if (tries >= 3) throw Error(`${p.name} já não quer negociar contigo.`);
  const bonus = wage * 6;
  if (t.budget < bonus + 600) throw Error(`Precisas de ${fmt(bonus + 600)} contos (prémio de assinatura de 6 salários + reserva).`);
  p.tries[t.id] = tries + 1;
  if (wage < p.ask * 0.95) return { ok: false, ask: p.ask };
  checkWages(w, t, wage);
  w.freeAgents = w.freeAgents.filter(x => x !== p);
  t.budget -= bonus; core.ledger(w, t, -bonus, `Prémio de assinatura: ${p.name}`);
  const asked = p.ask;
  Object.assign(p, { wage, baseWage: wage, contract: 2, morale: 75, fitness: Math.min(p.fitness ?? 90, 90), freeSigned: w.season, noResaleUntil: (w.roundsPlayed || 0) + 6 });
  delete p.ask; delete p.tries; delete p.freeSince;
  t.players.push(p); core.repairLineup(w, t);
  core.log(w, `✍ ${t.name} contratou o agente livre ${p.name} (${p.pos}, força ${p.skill}).`);
  return { ok: true, ask: asked };
}
function freeAgentsRound(w) {
  ensureFreeAgents(w);
  for (const p of w.freeAgents) p.ask = Math.max(Math.round(freeAgentAsk(p) * 0.6), Math.round(p.ask * 0.95));
  // a AI contrata quem lhe faz falta
  if (Math.random() < 0.3) {
    const bots = w.clubs.filter(c => !isHuman(w, c.id) && c.players.length < 19);
    const c = bots[Math.floor(Math.random() * bots.length)];
    const p = c && w.freeAgents.filter(x => x.skill <= CAP[c.div]).sort((a, b) => b.skill - a.skill)[0];
    if (p) { w.freeAgents = w.freeAgents.filter(x => x !== p); Object.assign(p, { wage: p.ask, contract: 2 }); delete p.ask; delete p.tries; delete p.freeSince; c.players.push(p); core.autoLineup(c); core.log(w, `✍ ${c.name} contratou o agente livre ${p.name}.`); }
  }
  // quem fica muito tempo sem clube retira-se
  w.freeAgents = w.freeAgents.filter(p => (w.roundsPlayed - (p.freeSince || 0)) < 30 || p.age < 33);
}
function seasonRelease(w, t, p) { addFree(w, p); }
/** V21: players without a club grow older like everybody else (they stayed 30 for ever) and retire at 36. */
function newSeason(w) {
  for (const p of w.freeAgents || []) { p.age++; require('./youth').decline(p); p.ask = Math.min(p.ask ?? Infinity, freeAgentAsk(p)); }
  w.freeAgents = (w.freeAgents || []).filter(p => p.age < 36);
}
/** Rescindir com um jogador: paga metade do que falta do contrato (salário × jornadas restantes ÷ 2). */
function releasePlayer(w, t, playerId) {
  const pl = t.players.find(x => x.id === playerId); if (!pl) throw Error('Jogador inválido.');
  if (pl.loan) throw Error('Jogador emprestado: não podes rescindir.');
  if (t.players.length <= 16) throw Error('Plantel curto demais (mínimo 16 jogadores).');
  if ((w.auctions || []).some(a => a.status === 'open' && a.playerId === pl.id)) throw Error('Este jogador está em leilão.');   // V21
  const left = Math.max(1, (pl.contract ?? 1) * 24 - w.round);
  const cost = Math.round(pl.wage * left / 2);
  if (t.budget < cost + 600) throw Error(`A rescisão custa ${fmt(cost)} contos e não tens saldo suficiente.`);
  t.budget -= cost; core.ledger(w, t, -cost, `Rescisão: ${pl.name}`);
  t.players = t.players.filter(x => x !== pl); core.repairLineup(w, t);
  pl.releasedBy = t.id; pl.releasedUntil = w.roundsPlayed + Math.max(6, 24 - w.round); // no cheap re-signing straight away
  for (const o of w.offers) if (o.playerId === pl.id && o.status === 'pending') { o.status = 'expired'; o.turn = 'none'; o.note = 'O jogador rescindiu contrato.'; }   // V21
  seasonRelease(w, t, pl);
  core.log(w, `✂ ${t.name} rescindiu com ${pl.name} (custo ${fmt(cost)} contos). Agora é agente livre.`);
  return { cost };
}
/** The borrower pays the agreed option and keeps the player (same rules as a normal transfer). */
function exerciseOption(w, team, loanId) {
  const l = w.loans.find(x => x.id === loanId && x.borrowerId === team.id);
  if (!l || !l.option) throw Error('Opção de compra inexistente.');
  const seller = core.club(w, l.ownerId), pl = team.players.find(x => x.id === l.playerId);
  if (!pl || !seller) throw Error('Jogador indisponível.');
  requireWindow(w);
  const why = refusal(pl, team, seller); if (why) throw Error(why);
  if (team.budget < l.option + 600) throw Error('Saldo insuficiente.');
  if (isHuman(w, seller.id) && isHuman(w, team.id) && l.option < minHumanPrice(w, team, seller, pl)) throw Error('Entre treinadores a opção de compra tem de ser pelo menos metade do valor de mercado.');
  team.budget -= l.option; seller.budget += l.option;
  core.ledger(w, team, -l.option, 'Opção de compra: ' + pl.name); core.ledger(w, seller, l.option, 'Opção de compra: ' + pl.name);
  // same rules as a normal transfer: 5% tax for a coach who sells, no instant resale to another coach
  if (isHuman(w, seller.id)) { const tax = Math.round(l.option * core.TRANSFER_TAX); seller.budget -= tax; core.ledger(w, seller, -tax, 'Taxa de transferência (5%): ' + pl.name); }
  if (isHuman(w, team.id)) pl.noResaleUntil = w.roundsPlayed + 6;
  if (isHuman(w, team.id)) pl.paid = { a: l.option, at: w.roundsPlayed }; else delete pl.paid;   // V22: see aiWorth
  pl.protectedUntil = w.roundsPlayed + 4;
  pl.loan = null; w.loans = w.loans.filter(x => x !== l);
  pl.contract = Math.max(pl.contract ?? 2, 2);
  core.log(w, `${team.name} exerceu a opção de compra de ${pl.name}.`);
}
function aiSeasonClearOut(w) {
  for (const c of w.clubs.filter(x => !isHuman(w, x.id) && x.players.length > 21)) {
    const old = [...c.players].filter(x => !x.loan && c.players.filter(q => q.pos === x.pos).length > core.SQUAD_MIN[x.pos]).sort((a, b) => b.age - a.age)[0];
    if (old && old.age >= 31) { c.players = c.players.filter(x => x !== old); core.autoLineup(c); addFree(w, old); }
  }
}

// ---------------------------------------------------------------- round hook and views
function afterLeagueRound(w) {
  expireOffers(w);
  freeAgentsRound(w);
  aiOffersForHumans(w);
}
/** Dados públicos de mercado de um jogador de outro clube (para quem está a ver). */
function playerMarket(w, me, owner, p, est) {
  if (!me || owner.id === me.id) return {};
  // o que o treinador vê depende do que os olheiros sabem: valor e salário calculados com a força estimada
  const seen = { ...p, skill: est.skill, pot: est.potKnown ? p.pot : undefined };
  const value = core.valuation(seen), k = value / Math.max(1, core.valuation(p));
  const out = { value, wageAsk: wageDemand(seen, me, owner) };
  const why = refusal(p, me, owner); if (why) out.refuses = why;
  if (!isHuman(w, owner.id)) { out.ask = Math.max(500, Math.round(askingPrice(w, owner, p) * k / 500) * 500); const block = aiSellBlock(w, owner, p); if (block) out.blocked = block; }
  return out;
}
function view(w, me) {
  ensureFreeAgents(w);
  return {
    window: windowInfo(w), taxRate: core.TRANSFER_TAX,
    wageBill: me ? wageBill(me) : 0, wageCap: me ? wageCap(me) : 0,
    freeAgents: w.freeAgents.slice(0, 40).map(p => ({ id: p.id, name: p.name, pos: p.pos, age: p.age, skill: p.skill, stats: p.stats, ask: p.ask, tries: me ? (p.tries?.[me.id] || 0) : 0, overCap: me ? p.skill > CAP[me.div] : false, nat: p.nat }))
  };
}

module.exports = { aiWorth, flipping, listedChance, LIST_MAX, FLIP_ROUNDS, FLIP_MARGIN, newSeason, releasePlayer, exerciseOption, owedInstalments, minHumanPrice, aiOffersForHumans, WINDOWS, CAP, windowOpen, windowInfo, requireWindow, wageDemand, wageBill, wageCap, refusal, askingPrice, aiAsSeller, aiAsBuyer, aiTurn, buildOffer, respond, settle, signFree, ensureFreeAgents, seasonRelease, aiSeasonClearOut, afterLeagueRound, playerMarket, view, checkWages };

},
"server/youth.js": function (module, exports, require, __dirname, __filename) {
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

}
};
const JSONS = {
"data/seed.json": {"RETRO_DB":{"PT":{"name":"Portugal","adject":"português","money":"contos","flag":"🇵🇹","clubs":"Portucale FC|Lisboa Atlético|Tejo Sport|Foz do Douro FC|Guimarães Berço SC|Bracarense AC|Funchal Marinheiros|Restelo Clube|Leiria Desportiva|Paranhos FC|Sado FC|Barcelos Galo FC|Faro Atlético|Aveiro Ria SC|Vila do Conde FC|Amadora Sport|Póvoa SC|Aquae Flaviae FC|Coimbra Estudantes|Madeira Unidos|Campo Maior AC|Matosinhos FC|Capital do Móvel FC|Choupana FC|Felgueiras Atlético|Sport Penafiel|Moreira de Cónegos AC|Ponta Delgada FC|Freamunde AC|Ovar Vareiros|Feira Fogaceiros|Olhão Ria FC","names":{"first":"João|Pedro|Rui|Paulo|Luís|Nuno|Ricardo|Bruno|Hugo|Fernando|Jorge|Carlos|Sérgio|José|Vítor|Filipe|André|Miguel|Tiago|Artur|António|Daniel|José Carlos|Mário|Francisco|Dinis","last":"Silva|Sousa|Santos|Costa|Ferreira|Pereira|Martins|Oliveira|Rocha|Pinto|Barbosa|Gomes|Almeida|Carvalho|Rodrigues|Fernandes|Nunes|Teixeira|Vieira|Lopes|Leite|Azevedo|Moreira|Coelho|Reis|Tavares"}},"BR":{"name":"Brasil","adject":"brasileiro","money":"créditos","flag":"🇧🇷","clubs":"Paulistano Alvinegro|Cruzmaltino Carioca|Alviverde Paulista|Tricolor do Morumbi|Rubro-Negro Carioca|Praiano FC|Tricolor Gaúcho|Estrela Solitária FC|Raposa Mineira|Colorado Gaúcho|Galo Mineiro|Tricolor das Laranjeiras|Leão da Ilha|Tricolor Baiano|Leão Baiano|Coxa Paranaense|Furacão Paranaense|Bugre Campineiro|Lusa Paulista|Esmeraldino Goiano|Tricolor Paranaense|Macaca Campineira|Papo Serrano|Cobra Coral|Tigre Catarinense|Coelho Mineiro|Timbu Recifense|Leão Azul Paraense|Vozão Cearense|Massa Bruta FC|Tubarão Paranaense|Mecão Potiguar","names":{"first":"José|Carlos|Ricardo|Ronaldo|Marcos|Renato|Edmundo|Gilberto|Roberto|Paulo|Juninho|André|Rafael|Diego|Marcelo|Eduardo|Bruno|Fabio|Alex|Leandro|Márcio|Luciano|Fernando|Wagner|Rodrigo|Danilo","last":"Silva|Souza|Santos|Oliveira|Costa|Pereira|Lima|Barbosa|Alves|Ribeiro|Ferreira|Carvalho|Araújo|Mendes|Rocha|Nascimento|Cardoso|Moreira|Fernandes|Monteiro|Batista|Teixeira"}},"EN":{"name":"Inglaterra","adject":"inglês","money":"créditos","flag":"🏴","clubs":"North London Athletic|Manchester Red Star|Merseyside Reds|West London Blues|Tyneside United|Yorkshire Whites|Birmingham Claret|Lancashire Rovers|East London Irons|North London Cockerels|Derbyshire Rams|Leicester Foxes|South London Dons|Sheffield Owls|Merseyside Blues|Coventry Sky|Southampton Saints|Teesside Boro|Nottingham Reds|Wearside Black Cats|Birmingham Blues|Ipswich Tractor Boys|Norwich Canaries|Watford Hornets|Wolverhampton Gold|Bolton Trotters|South London Eagles|Portsmouth Pompey|West London Hoops|Oxford Yellows|Charlton Addicks|Thames Cottagers","names":{"first":"David|Paul|Alan|James|Steve|Michael|Gary|John|Andrew|Martin|Peter|Daniel|Robert|Richard|Simon|Mark|Kevin|Ashley|Christopher|Wayne|Luke|Thomas|Steven|Neil","last":"Smith|Jones|Taylor|Brown|Johnson|Wilson|Walker|White|Robinson|Thompson|Wright|Wood|Green|Hall|Clark|Hughes|Baker|Cooper|King|Carter|Evans|Collins|Foster"}},"ES":{"name":"Espanha","adject":"espanhol","money":"créditos","flag":"🇪🇸","clubs":"Madrid Merengue|Barcelona Blaugrana|Madrid Colchonero|Valencia Che|La Coruña Blanquiazul|Bilbao Leones|San Sebastián Txuri|Sevilla Verdiblanco|Vigo Celeste|Palma Bermellón|Valladolid Pucela|Barcelona Periquito|Zaragoza Maño|Oviedo Carbayón|Santander Racinguista|Salamanca Charro|Tenerife Chicharrero|Santiago Compostelano|Mérida Extremeño|Villarreal Amarillo|Sevilla Nervión|Málaga Boquerón|Vallecas Franjirrojo|Pamplona Rojillo|Vitoria Babazorro|Gijón Rojiblanco|Las Palmas Amarillo|Elche Franjiverde|Getafe Azulón|Alicante Herculano|Leganés Pepinero|Albacete Manchego","names":{"first":"José|Juan|Carlos|David|Sergio|Raúl|Fernando|Javier|Antonio|Luis|Alberto|Miguel|Pedro|Francisco|Pablo|Joaquín|Ángel|Iván|Víctor|Rubén|Manuel|Óscar|Diego|Andrés","last":"García|Fernández|González|Rodríguez|López|Martínez|Sánchez|Pérez|Gómez|Martín|Jiménez|Ruiz|Hernández|Díaz|Moreno|Álvarez|Romero|Alonso|Navarro|Torres|Castro"}},"IT":{"name":"Itália","adject":"italiano","money":"créditos","flag":"🇮🇹","clubs":"Torino Bianconera|Milano Nerazzurra|Milano Rossonera|Roma Biancoceleste|Roma Giallorossa|Firenze Viola|Parma Crociata|Genova Blucerchiata|Udine Friulana|Bologna Rossoblù|Napoli Partenopea|Torino Granata|Bergamo Orobica|Bari Galletti|Piacenza Biancorossa|Empoli Azzurra|Venezia Lagunare|Vicenza Berica|Perugia Grifone|Salerno Granata|Lecce Salentina|Cagliari Sarda|Genova Grifone|Verona Scaligera|Brescia Rondinelle|Reggio Amaranto|Palermo Rosanero|Pescara Delfino|Foggia Satanelli|Padova Biancoscudata|Ancona Dorica|Cesena Cavalluccio","names":{"first":"Marco|Andrea|Alessandro|Luca|Francesco|Giuseppe|Paolo|Antonio|Fabio|Gianluca|Roberto|Simone|Stefano|Carlo|Daniele|Massimo|Filippo|Nicola|Cristiano|Mauro|Enrico|Davide","last":"Rossi|Russo|Ferrari|Esposito|Bianchi|Romano|Colombo|Ricci|Marino|Greco|Bruno|Gallo|Conti|De Luca|Mancini|Costa|Giordano|Rizzo|Lombardi|Moretti|Barbieri"}},"DE":{"name":"Alemanha","adject":"alemão","money":"créditos","flag":"🇩🇪","clubs":"München Rot|Dortmund Schwarzgelb|Leverkusen Chemie|Pfalz Teufel|Gelsenkirchen Knappen|Stuttgart Schwaben|Bremen Grün-Weiß|Hamburg Rothosen|Berlin Alte Dame|Wolfsburg Wölfe|München Löwen|Niederrhein Fohlen|Frankfurt Adler|Köln Geißböcke|Nürnberg Club|Bochum Ruhr|Bielefeld Alm|Rostock Kogge|Breisgau SC|Karlsruhe Wildpark|Mainz Karneval|Hannover Rote|Duisburg Zebras|Düsseldorf Rheinflanke|Hamburg Kiezkicker|Cottbus Lausitz|Unterhaching Vorstadt|Ulm Spatzen|Darmstadt Lilien|Aachen Alemannen|Osnabrück Lila|Fürth Kleeblatt","names":{"first":"Michael|Thomas|Stefan|Andreas|Markus|Oliver|Jürgen|Martin|Christian|Sebastian|Florian|Alexander|Torsten|Daniel|Matthias|Lukas|Frank|Marco|Tobias|Kevin|Ralf|Sven","last":"Müller|Schmidt|Schneider|Fischer|Weber|Meyer|Wagner|Becker|Schulz|Hoffmann|Koch|Richter|Bauer|Klein|Wolf|Schröder|Neumann|Zimmermann|Krüger|Hartmann|Werner"}},"FR":{"name":"França","adject":"francês","money":"créditos","flag":"🇫🇷","clubs":"Paris Capitale|Marseille Phocéens|Principauté FC|Lens Sang et Or|Bordeaux Aquitaine|Nantes Canaris|Lyon Gones|Auxerre Bourguignons|Rennes Bretons|Montpellier Pailladins|Strasbourg Alsaciens|Bastia Corses|Metz Grenats|Lille Dogues|Toulouse Violets|Le Havre Ciel et Marine|Sochaux Lionceaux|Nice Aiglons|Saint-Étienne Verts|Nancy Chardons|Guingamp Armor|Caen Normands|Lorient Merlus|Troyes Aube|Nîmes Crocodiles|Valenciennes Hainaut|Grenoble Isère|Sedan Sangliers|Le Mans Sarthe|Angers Scos|Créteil Béliers|Châteauroux Berrichons","names":{"first":"Jean|Pierre|François|Laurent|Michel|Thierry|David|Nicolas|Olivier|Christophe|Antoine|Stéphane|Julien|Karim|Romain|Mathieu|Benoît|Eric|Jérôme|Sébastien|Philippe|Gaël","last":"Martin|Bernard|Dubois|Thomas|Robert|Richard|Petit|Durand|Leroy|Moreau|Simon|Laurent|Michel|Lefebvre|Garcia|Roux|Vincent|Fournier|Girard|Lambert|Fontaine"}}}},
"package.json": {
  "name": "retrofoot98",
  "version": "14.3.0",
  "private": true,
  "description": "RetroFoot 98: gestão de futebol retro com jogo em 3D, um jogador (com amigos no mesmo PC) e online",
  "scripts": {
    "build:web": "node tools/build-web.js",
    "start": "node server/index.js",
    "test": "node --test tests/*.test.js"
  },
  "engines": {
    "node": ">=20"
  }
}
};
const SEED_FILES = {"/data/nomes-reservados.json":"{\"nota\":\"Impressões digitais (hash) de nomes de futebolistas reais conhecidos. O gerador evita-os para que nenhum jogador fictício coincida com um real. Não contém os nomes.\",\"hashes\":[\"102dv0i\",\"10311le\",\"10761vx\",\"108h678\",\"10dd7z6\",\"10f0yil\",\"10fvpuy\",\"10h61ci\",\"10khqd6\",\"10nttzz\",\"10vpm70\",\"10w6s4b\",\"110e3rj\",\"11559g8\",\"115fav2\",\"115y6t0\",\"1179fo3\",\"11f6cxi\",\"11h5q0g\",\"11hffrf\",\"11hn1i\",\"11jwj16\",\"11k7gjo\",\"11kzrdh\",\"11l49j1\",\"11ll0f1\",\"11ml8h4\",\"11nribt\",\"11p6roh\",\"11r1ioe\",\"11tkwvh\",\"11ugzyj\",\"11uo7yl\",\"11y723\",\"123vebb\",\"12a2g9v\",\"12djqd8\",\"12dkzz8\",\"12fv5d3\",\"12jg9r4\",\"12p2k5a\",\"12p57pr\",\"12pna3p\",\"12q7us8\",\"12rv46c\",\"12ur65c\",\"12wbwg6\",\"134y82u\",\"135iyzl\",\"1361anm\",\"13ffcj4\",\"13kxffj\",\"13l5zyu\",\"13lbufr\",\"13rnwco\",\"13wbc4i\",\"13xvakz\",\"13yy3b4\",\"1418r2z\",\"144vuux\",\"147ai71\",\"14954k0\",\"149eaik\",\"14ddj1e\",\"14f4bx8\",\"14h0qim\",\"14h6avh\",\"14ir62i\",\"14ligat\",\"14lilhu\",\"14lwiwm\",\"14mh72e\",\"14mrncf\",\"14ohgoz\",\"14p0sje\",\"14px8ou\",\"14t8g2g\",\"14t9k5a\",\"14tb5mm\",\"14tep4a\",\"14z3nbf\",\"14z846v\",\"154k4r0\",\"158b91x\",\"158kpc1\",\"15dr2c0\",\"15g4ost\",\"15o1nkd\",\"15rug1w\",\"15slucm\",\"15tff6y\",\"15vvvau\",\"15xss5m\",\"15ycv29\",\"160v1iq\",\"161jtbi\",\"162pdz6\",\"168udr6\",\"16a7mfg\",\"16blsqq\",\"16c9f5g\",\"16db0p4\",\"16fo0ia\",\"16gd3x5\",\"16hnbh0\",\"16nkff0\",\"16tqm70\",\"16vjau2\",\"16wnjnf\",\"16xozvk\",\"16y3p8a\",\"16z61im\",\"1706ad7\",\"1723fjk\",\"17478ko\",\"17hekn6\",\"17i9769\",\"17ip1tm\",\"17j7phu\",\"17qm9b9\",\"17sql9m\",\"17x8dhi\",\"180bwue\",\"181y3pf\",\"182q0vp\",\"184o99m\",\"186dxo0\",\"18jcboo\",\"18jm3bq\",\"18jqqgu\",\"18l10gt\",\"18pr0j0\",\"18t9or6\",\"18uiv79\",\"18xpjk\",\"18yow0u\",\"18z3vlt\",\"194h75l\",\"19cj1xm\",\"19op3po\",\"19tdq09\",\"19vbo9x\",\"19x7dhl\",\"19xyxlo\",\"1a3fpqz\",\"1abmvem\",\"1abqudt\",\"1abxjs\",\"1achh5k\",\"1ap8ddq\",\"1aqy4jr\",\"1ar4g5i\",\"1av4tit\",\"1ax4p5t\",\"1ayx09b\",\"1b0tzxs\",\"1b0vpvz\",\"1b26o20\",\"1b2uwlc\",\"1b40nwv\",\"1b5p3mp\",\"1b8elb8\",\"1bdcacw\",\"1bfe783\",\"1bg6dxa\",\"1bkvd9v\",\"1bp44ge\",\"1btg1ad\",\"1bzchkb\",\"1c1xv94\",\"1c5ulhg\",\"1c69d9n\",\"1cboieq\",\"1cdfc7l\",\"1ce3lt5\",\"1cfr7ng\",\"1cg48k9\",\"1chbyrq\",\"1chwju4\",\"1cikgl0\",\"1cjxzna\",\"1ckx7p2\",\"1cm0u8e\",\"1crcxuv\",\"1crge0o\",\"1cv6sfb\",\"1cy3rnu\",\"1d02m61\",\"1d5n5qd\",\"1d6gaff\",\"1d6jgsl\",\"1d8q7mq\",\"1d9sre1\",\"1dcsiy8\",\"1ddf59r\",\"1djcug5\",\"1djf270\",\"1dkcec0\",\"1dlmed3\",\"1dvq2c3\",\"1dw9qpk\",\"1dzhbzc\",\"1e1bqb1\",\"1e1qfq7\",\"1e2rj32\",\"1e3i72p\",\"1e41qe9\",\"1e7p56w\",\"1e9p0me\",\"1e9zfbi\",\"1ekhonq\",\"1ekz8ny\",\"1ersjsn\",\"1exio6k\",\"1eyexue\",\"1f0m2qg\",\"1f5b5me\",\"1f66bag\",\"1f78o1u\",\"1f7tdec\",\"1f8anns\",\"1f95puq\",\"1fa0t0v\",\"1fa8wcn\",\"1fd5777\",\"1fd6gah\",\"1ff3o76\",\"1ffwytu\",\"1fq1pnj\",\"1fqqcyp\",\"1frhdy8\",\"1fslead\",\"1fv23ln\",\"1fvwh0a\",\"1fy1b5j\",\"1g09ojx\",\"1g1k7u0\",\"1g26o3f\",\"1g35g48\",\"1g7lvvv\",\"1g9cb51\",\"1g9h3ia\",\"1gab0cs\",\"1gd79em\",\"1gel0u5\",\"1gj2sol\",\"1gnl2to\",\"1gpfsi9\",\"1gt3vur\",\"1gulwc6\",\"1gv0q3h\",\"1gv9l87\",\"1gve7dl\",\"1gwkor2\",\"1gy19pa\",\"1gyj4fp\",\"1h2g5ce\",\"1h3rtcz\",\"1h75mpq\",\"1h7ylmu\",\"1hack47\",\"1hce06f\",\"1hdtgkg\",\"1hguli0\",\"1honz2\",\"1hpafwe\",\"1hpus1a\",\"1hrx6k2\",\"1ht31rp\",\"1huban0\",\"1huo9sd\",\"1hvd3b3\",\"1hw0w82\",\"1i13dfx\",\"1i1cayy\",\"1i6k0i9\",\"1idsx8e\",\"1ihkzvg\",\"1iii5pl\",\"1isbcve\",\"1isfgd2\",\"1iu9v4d\",\"1iwtard\",\"1ix82q4\",\"1iyszjh\",\"1iz6cwq\",\"1izsc1k\",\"1j0kfg6\",\"1j1qcll\",\"1j5tcvg\",\"1j6x25e\",\"1j8r76a\",\"1j8wjez\",\"1jam2c8\",\"1jel1sm\",\"1jevqql\",\"1jgdrtl\",\"1jhhx57\",\"1jhucv6\",\"1jj6wnt\",\"1jk0j6p\",\"1jpe4ga\",\"1jqf85d\",\"1jseo9b\",\"1ju03mw\",\"1jxivk\",\"1k380mn\",\"1k5eabv\",\"1k5ky1r\",\"1k6t8th\",\"1k99u8z\",\"1kek8ue\",\"1kg7mhk\",\"1kgvb9p\",\"1kjrkxq\",\"1kq6afh\",\"1kslbo2\",\"1kuuji3\",\"1kvt9vx\",\"1kz99vm\",\"1lbzjdi\",\"1lfmoam\",\"1lfogrs\",\"1lg5lgu\",\"1lh1edv\",\"1lhjz4i\",\"1limgms\",\"1lkq69z\",\"1lo6rjf\",\"1lt692f\",\"1ltm2tn\",\"1ltpjss\",\"1lvrozw\",\"1lxj5zw\",\"1m0we31\",\"1m241bi\",\"1m3o8jy\",\"1m6whab\",\"1m85sdn\",\"1m9opeq\",\"1mbjlrr\",\"1mjdemp\",\"1mqwjlh\",\"1mzvvbh\",\"1n0ah2f\",\"1n5ggu4\",\"1n7vd4o\",\"1n8lxum\",\"1n9ip3n\",\"1na0qgt\",\"1neu9ie\",\"1ngicqz\",\"1nhmjnc\",\"1nkt6ie\",\"1nqvcu0\",\"1ntbyhy\",\"1nwm7kf\",\"1nzi0mo\",\"1o5iiwx\",\"1o5w01e\",\"1o68jxk\",\"1oa6mwq\",\"1oebuoi\",\"1og8al8\",\"1ogp9k1\",\"1ohp9vx\",\"1omto0m\",\"1omzx8f\",\"1op81s2\",\"1oqikdc\",\"1ouvtn4\",\"1ox6rdb\",\"1p232oy\",\"1p4ylqs\",\"1p9op9f\",\"1pausn\",\"1pcogjw\",\"1pcrgax\",\"1pe4qcq\",\"1pf5eu5\",\"1pfj0kl\",\"1pnhj2s\",\"1polg5f\",\"1pomlyw\",\"1pqd7aj\",\"1prr7p6\",\"1ps7jhb\",\"1pw6bft\",\"1px0fdt\",\"1pylktf\",\"1qbpov8\",\"1qetp0j\",\"1qfi6yp\",\"1qpsha3\",\"1qs55ez\",\"1que55b\",\"1qzpe9\",\"1r2nwxp\",\"1r54vop\",\"1r7dd53\",\"1rawfej\",\"1rcaxfu\",\"1rdgy22\",\"1rdu2y2\",\"1rlllc1\",\"1rm9nfl\",\"1rpur0l\",\"1rr7zxj\",\"1rt2e\",\"1rvour\",\"1rwjpbm\",\"1s0qua3\",\"1s1cs1j\",\"1s6ekuz\",\"1s7nhz2\",\"1s9g2cf\",\"1safm01\",\"1saqbix\",\"1se6m9i\",\"1sewha6\",\"1sexwbe\",\"1si8h1s\",\"1slhidj\",\"1smbuky\",\"1srfk67\",\"1stficr\",\"1stxkct\",\"1svyo0y\",\"1swfs1g\",\"1syz7eq\",\"1t0ll0o\",\"1t0oqf9\",\"1t399aw\",\"1t3ow6g\",\"1tcql87\",\"1tmg4z0\",\"1to2hx7\",\"1tpafe8\",\"1tqr4b7\",\"1tv13j0\",\"1twqi1p\",\"1txqnzz\",\"1u0cpnl\",\"1u0kj9\",\"1u540zt\",\"1u5psri\",\"1u89z30\",\"1uespkx\",\"1uf5rhm\",\"1uhbxlu\",\"1um6bgo\",\"1umijy5\",\"1ut4mk\",\"1uuyuvl\",\"1uwlium\",\"1uyh6bl\",\"1uzgv24\",\"1v2cmma\",\"1v3exb\",\"1v64506\",\"1v8htd7\",\"1vfkpoc\",\"1vgenyr\",\"1vkek3d\",\"1vlv6bp\",\"1vmbygc\",\"1vs9tlo\",\"1w23j7n\",\"1w3blkq\",\"1w5xjru\",\"1w7pupc\",\"1weyk9c\",\"1wgga\",\"1wixdm3\",\"1wkissf\",\"1wnecf9\",\"1wnrd5a\",\"1wqad88\",\"1wrziyr\",\"1wsrovx\",\"1wvgkge\",\"1x0peq4\",\"1x6jazt\",\"1xhg886\",\"1xiaz5p\",\"1xiip51\",\"1xly66y\",\"1xnpd7d\",\"1xo7fjm\",\"1xolqn1\",\"1xpudmt\",\"1xq7ahn\",\"1xr5b24\",\"1xsp6e6\",\"1xtjieu\",\"1xwjkfa\",\"1y05ttp\",\"1y2uen1\",\"1y42jjk\",\"1y8r71l\",\"1y9euk8\",\"1yg78s7\",\"1yh74zi\",\"1yjed30\",\"1ykdjg2\",\"1yn7d2g\",\"1ynz2b7\",\"1yplpiw\",\"1yqg0w0\",\"1ys0ez2\",\"1yx7qyx\",\"1yzk6c6\",\"1z0fx7q\",\"20ugj1\",\"24g94q\",\"29aft2\",\"29k7w2\",\"2ap8jb\",\"2bymzl\",\"2dhm8d\",\"2eo911\",\"2f11d9\",\"2pwvdg\",\"2rrte3\",\"2s1q25\",\"2v07w3\",\"31r8jm\",\"3388ek\",\"34sj1u\",\"35950l\",\"38gh1y\",\"3b90up\",\"3fm4x6\",\"3i3bqu\",\"3iscwe\",\"3kh7of\",\"3mrvng\",\"3mzc01\",\"3n66m3\",\"3q7f3w\",\"3tyjmw\",\"3uev8s\",\"3x04j6\",\"3xh3da\",\"3yckk\",\"3ydrru\",\"3z1kw3\",\"40f0mp\",\"42gy0b\",\"44j75i\",\"48dtic\",\"48mf35\",\"49urcn\",\"4ar5zm\",\"4b2a89\",\"4crlxb\",\"4fbing\",\"4g2o8z\",\"4g2sub\",\"4o2oup\",\"4oj9yo\",\"4p17zm\",\"4p7e6j\",\"4ycsdx\",\"51jgap\",\"527sct\",\"58jbx7\",\"59hcn0\",\"5bx6m5\",\"5d7285\",\"5e6b1m\",\"5jpans\",\"5l1gec\",\"5l3uj0\",\"5p782w\",\"5q8m8z\",\"5qdt0z\",\"5tb6vf\",\"5v8x42\",\"5vf2nz\",\"5xlk8l\",\"64frrt\",\"68jl0e\",\"69cn0e\",\"6f42lr\",\"6jq2j2\",\"6otqhl\",\"6pvhci\",\"6rw2n8\",\"6sms8a\",\"6uhbl9\",\"6vl7wc\",\"6ynbcp\",\"6zfpsq\",\"70apl3\",\"71aa09\",\"73hbe9\",\"76dp72\",\"7apeoi\",\"7gi3wh\",\"7kqru9\",\"7kyfdb\",\"7m52yf\",\"7onotk\",\"7s2qux\",\"7uqjq1\",\"7wtjgr\",\"7xvs4k\",\"7ycvj0\",\"7z0pf6\",\"82p8u3\",\"87o8c2\",\"88j18e\",\"8blv32\",\"8dtvw1\",\"8emq55\",\"8fmpdx\",\"8i5ogg\",\"8k3jzw\",\"8k4dxv\",\"8m3scs\",\"8o6vo\",\"8p4flj\",\"8pbhm4\",\"8pllz1\",\"8w96he\",\"8y2m3w\",\"8zdyru\",\"91avt7\",\"91nznw\",\"92u1ad\",\"93rexr\",\"94ntzj\",\"95umfw\",\"9aphpw\",\"9cd8s3\",\"9d2lke\",\"9et6k9\",\"9hdwbt\",\"9oa0v\",\"9oazn5\",\"9pu56r\",\"9qxhhm\",\"9rscsc\",\"9s2jwg\",\"9ubcf9\",\"9ux1nx\",\"9xg8g5\",\"a1tgun\",\"a1z47d\",\"a4xhng\",\"agdq9p\",\"aifq5r\",\"ajeph8\",\"akouxe\",\"al8tox\",\"alcope\",\"altdq3\",\"amvwuk\",\"asy0xw\",\"aw9yvw\",\"b2zz5s\",\"b3blem\",\"b45b5t\",\"b53dg5\",\"b69ubl\",\"b6vrae\",\"bae6vg\",\"bcqp1m\",\"bea8wh\",\"bg20uj\",\"biuwe8\",\"bjmfun\",\"bkddn8\",\"bkf6m6\",\"bmens3\",\"bmk0ll\",\"bpelrv\",\"bpk8p4\",\"bssdym\",\"buuxjb\",\"bvj28c\",\"bz9o8d\",\"bzkwie\",\"c2ujro\",\"c4stl\",\"c6huui\",\"c8n70s\",\"c8qipk\",\"c8xder\",\"ccojkm\",\"cerva0\",\"cgiamw\",\"cgrsgy\",\"chzuf8\",\"cjkp1x\",\"clxpmz\",\"cnb523\",\"crogdb\",\"crtgv8\",\"cvrroi\",\"cxh403\",\"cyg7qo\",\"czvzph\",\"d3j5nd\",\"d4zbeq\",\"d6meh0\",\"d91f0n\",\"d93vjc\",\"devo8w\",\"dknbt6\",\"drkws3\",\"dtwxmt\",\"dxkqcb\",\"e1firz\",\"e4y7rl\",\"e6ag4x\",\"e9z1u6\",\"ec5sa\",\"eczbn4\",\"ed6u7x\",\"ef256r\",\"ejw63v\",\"elowxw\",\"endi6p\",\"enhzi1\",\"eoj01v\",\"epu84y\",\"esaprw\",\"evp7ua\",\"ewgmx2\",\"ex7yqp\",\"f1fv73\",\"f2dstc\",\"f3xl87\",\"f6h5wo\",\"f74zul\",\"f7ccxf\",\"fadbxb\",\"fb2e6a\",\"fchkqq\",\"fdjrtr\",\"ff3sg0\",\"fgejy0\",\"fgpm3j\",\"fgt7ix\",\"fj8fpr\",\"foi38l\",\"fov109\",\"fqd6ud\",\"frlk5j\",\"frzxz0\",\"ftt5v9\",\"fx9yfa\",\"fz7hki\",\"fzokuz\",\"g063uc\",\"g2vxla\",\"gcekuw\",\"gei8pd\",\"gfeawl\",\"giw2bb\",\"gln0bo\",\"gms1kc\",\"gn0g4\",\"gnbxyo\",\"gp4frr\",\"gu3hns\",\"guuuoq\",\"gvtwz1\",\"gx90rv\",\"gxjw6t\",\"gyjyz5\",\"h662ne\",\"hcmiti\",\"hcxit9\",\"hd7h0y\",\"he0bjz\",\"hen03e\",\"hfutuz\",\"hhjc8d\",\"hpx7vc\",\"hqb4h6\",\"hs2j1i\",\"hwkbox\",\"hywwg9\",\"hz66ro\",\"i87xbm\",\"i90t8j\",\"i9m5v3\",\"iq84v6\",\"iq8jsu\",\"is0xwd\",\"itllru\",\"iw41x8\",\"iwp47n\",\"iwvph6\",\"j02h0a\",\"j4yxuw\",\"j5oreg\",\"j661b9\",\"j85tmp\",\"j88ke0\",\"j8hld2\",\"j96hfo\",\"jamygd\",\"jaz4hr\",\"jbqqy\",\"jckibq\",\"jdasup\",\"jdfa3q\",\"jeni6n\",\"jerrdv\",\"jh55ia\",\"jh8nha\",\"jjsg7m\",\"jmn5mo\",\"jnyir5\",\"jowsmb\",\"jowt3x\",\"jv9h5n\",\"jytm9\",\"jzawek\",\"k1iwso\",\"k4uzlp\",\"k5b8p9\",\"kh9uqw\",\"kk42x\",\"kmcnos\",\"kmys35\",\"kn0x2c\",\"kp3kbb\",\"kt0u05\",\"kt9v40\",\"kv11of\",\"kx5fju\",\"l7rauk\",\"lan1m8\",\"lcbcvt\",\"ldhj9k\",\"lds4xx\",\"lfli13\",\"lgkdwl\",\"lgutve\",\"lhrsnq\",\"lkxu6n\",\"ln344v\",\"lndnvh\",\"lv5i5e\",\"lvfbn7\",\"ly4fis\",\"lymjmu\",\"m3f88s\",\"m4kku6\",\"m7fyfw\",\"m9pzxs\",\"maps5m\",\"mf7ir2\",\"mi9ewf\",\"mjq3zg\",\"moyznl\",\"mpnwcq\",\"mw446g\",\"myn5ox\",\"n8bw6m\",\"nbbzd8\",\"nbem51\",\"nbta94\",\"ncdg9p\",\"ndopyp\",\"nf3x15\",\"ni4u6s\",\"nj267p\",\"njkplx\",\"nrvwu\",\"nvl30n\",\"nyxoma\",\"nzozcv\",\"o5gkw6\",\"o5zwmz\",\"oel6nr\",\"ofvbih\",\"ogi4a1\",\"ogobee\",\"ohfln9\",\"oiob7\",\"oiyj01\",\"okq3p9\",\"ol56to\",\"oludjr\",\"ombhyl\",\"opxoq1\",\"ou17b1\",\"p9hg4c\",\"pbgb4x\",\"pecms2\",\"pi8m8x\",\"pkuy5x\",\"pmnglu\",\"pok9kn\",\"ps2hxs\",\"pxs6sd\",\"pxvi7d\",\"pydv4d\",\"q1i3kp\",\"q1iw6u\",\"q28b5f\",\"q5aul0\",\"qb90y8\",\"qcc28o\",\"qcklvp\",\"qdncv1\",\"qj26ss\",\"qkd1tm\",\"qlroqi\",\"qoqrdh\",\"qsoer7\",\"qt90ru\",\"qwjx2q\",\"qzp4da\",\"r53f1a\",\"r767d8\",\"riunap\",\"rj6fp2\",\"rkeln1\",\"rmoqkq\",\"rnq4i6\",\"ropfpz\",\"runyuu\",\"rwls83\",\"rwt6sp\",\"rxfo2n\",\"ry51d6\",\"s266h6\",\"s461du\",\"s47wb6\",\"sahsp3\",\"sbtz7c\",\"sfgm5q\",\"sixvea\",\"siyq4z\",\"sj2g24\",\"sj4uoc\",\"sk43lm\",\"slacv1\",\"sm9pst\",\"smr4z9\",\"smxrx0\",\"sqz78v\",\"stb9ff\",\"sto367\",\"swh5kd\",\"sx89rm\",\"syqhdl\",\"t2fino\",\"t3tm9i\",\"t46hd\",\"t4khay\",\"t8y3b3\",\"t9rd5y\",\"ta6sbc\",\"tbwbtp\",\"tgn8dm\",\"tsrigh\",\"tuq6v2\",\"u0n02e\",\"u3s4aj\",\"u4flad\",\"u6an85\",\"u76z66\",\"ufd381\",\"unzbet\",\"uol7kh\",\"uunyj1\",\"v1l7rz\",\"v4ohu5\",\"v5oor2\",\"v668y5\",\"v7sgo0\",\"v80em7\",\"v968sx\",\"varj1l\",\"ve4dnw\",\"vicv3d\",\"vj0zv5\",\"vjfjrh\",\"vok8vn\",\"vuhwng\",\"vuq8bs\",\"vyit4g\",\"vzkm13\",\"w04b3f\",\"w1qwwo\",\"w5oxnl\",\"w70ujq\",\"wch4tc\",\"wddxsv\",\"wfggf\",\"wk6pnn\",\"wlmrm7\",\"wq78xk\",\"wtuqvo\",\"x1kb67\",\"x474fo\",\"x7b8ot\",\"x8kyua\",\"xb2q9a\",\"xeed8d\",\"xex30m\",\"xi9bbs\",\"xjxf33\",\"xnukba\",\"xpaqjq\",\"xptv0o\",\"xun0nb\",\"xvpuvq\",\"xxabbn\",\"xxbdi9\",\"xy216c\",\"y38gy9\",\"y3da8\",\"y87442\",\"y939ip\",\"ycudyg\",\"ygz9ub\",\"yhphau\",\"yig9il\",\"ymkifa\",\"ynnz5y\",\"yua6l2\",\"z15twn\",\"z1y1bm\",\"z34ewx\",\"z88xf7\",\"zeujq8\",\"zgnjif\",\"zi8uwr\",\"zk8jji\",\"zk8zf4\",\"zndj\",\"zpkvhc\",\"zqxv8w\",\"zsvt3r\",\"zu5kzt\",\"zw0l3r\",\"zy895m\"]}"};
window.RFWeb = { SOURCES, JSONS, SEED_FILES };
})();
