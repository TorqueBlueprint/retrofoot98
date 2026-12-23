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
