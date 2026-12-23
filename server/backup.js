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
