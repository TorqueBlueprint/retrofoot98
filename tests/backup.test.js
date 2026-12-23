'use strict';
// V25: a career in a file. The file format (public/js/backup-file.js), what is accepted back (server/backup.js) and the
// routes of the installed server. A file is untrusted input: most of this is about refusing bad ones without side effects.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path'); const net = require('node:net'); const cp = require('node:child_process'); const zlib = require('node:zlib');
process.env.DATA_FILE ||= path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-copy-')), 'state.json');
const core = require('../server/core'), round = require('../server/round'), live = require('../server/live'), backup = require('../server/backup');

const fileModule = () => import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(path.join(__dirname, '../public/js/backup-file.js'), 'utf8')));
const ME = 'a1a1a1a1a1a1a1a1a1', OTHER = 'ffb2b2b2b2b2b2b2b2', FRIEND = 'Lc3c3c3c3c3c3c3c3c3';
function career(rounds = 1) {
  const w = core.createWorld({ name: 'Jogo do Zé', type: 'local', country: 'PT', startingDivision: '4' }, ME);
  w.mode = 'career'; w.options = { speedX: 2, windows: true }; w.members[0].localName = 'Pedro';
  w.members.push({ userId: FRIEND, owner: ME, localName: 'Rui', clubId: null, ready: false });
  const four = w.clubs.filter(c => c.div === 4); w.members[0].clubId = four[0].id; w.members[1].clubId = four[1].id;
  round.ensureAll(w);
  for (let k = 0; k < rounds; k++) { live.openRound(w); live.skipRound(w); finish(w); }
  return w;
}
function finish(w) { for (const m of w.live.matches) { let g = 0; while (m.phase !== 'finished' && g++ < 800) { if (m.phase === 'halftime') for (const s of ['home', 'away']) { try { live.halfContinue(w, m, s); } catch { /* not a coach's side */ } } live.stepMatch(w, m, Date.now() + 1e9 + g * 1e6); } } round.completeRound(w); }
const shared = career(1); shared.h2h = { [[ME, FRIEND].sort().join('|')]: { games: 1, draws: 0, wins: { [ME]: 1 }, goals: { [ME]: 2, [FRIEND]: 1 }, last: '2-1' } };
const good = () => JSON.parse(backup.write(shared, { game: 'x', now: 1.8e12 }));
const sorted = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
const refuse = (v, re, msg) => { assert.throws(() => backup.read(typeof v === 'string' ? v : JSON.stringify(v), { id: OTHER }), e => re.test(e.message) && Number.isInteger(e.code), msg); };

test('cópia: guardar e carregar noutra conta devolve a mesma carreira, sem ids de conta nem sessões', () => {
  const before = JSON.stringify(shared), text = backup.write(shared, { game: '14.3.0' });
  assert.equal(JSON.stringify(shared), before, 'saving a copy changes nothing');
  assert.ok(!text.includes(ME), 'the account id stays out of the file');
  const same = backup.read(text, { id: ME }).world;
  assert.equal(sorted({ ...same, live: null }), sorted({ ...JSON.parse(before), live: null }));
  const { world } = backup.read(text, { id: OTHER });
  assert.equal(world.hostId, OTHER); assert.equal(world.members[0].userId, OTHER); assert.equal(world.members[1].owner, OTHER); assert.equal(world.members[1].userId, FRIEND);
  assert.equal(world.h2h[[OTHER, FRIEND].sort().join('|')].goals[OTHER], 2, 'the head-to-head key is sorted again for the new id');
  assert.deepEqual(backup.summary(world), { career: 'Jogo do Zé', coach: 'Pedro', others: ['Rui'], club: world.clubs.find(c => c.id === world.members[0].clubId).name, div: 4, season: 1998, round: 1, mode: 'career' });
  // and it goes on being playable
  live.openRound(world); live.skipRound(world); finish(world); assert.equal(world.round, 2);
});
test('cópia: segredos no ficheiro são ignorados e nunca escritos', () => {
  const w = JSON.parse(JSON.stringify(shared)); w.sessions = [{ token: 'SEGREDO' }]; w.members[0].hash = 'SEGREDO'; w.members[0].salt = 'SEGREDO'; w.chat = [{ text: 'SEGREDO' }]; w.code = 'SEGREDO';
  assert.ok(!backup.write(w).includes('SEGREDO'));
  const v = good(); v.accounts = [{ id: OTHER, hash: 'SEGREDO' }]; v.world.sessions = [{ token: 'SEGREDO' }]; v.world.members[0].password = 'SEGREDO';
  assert.ok(!JSON.stringify(backup.read(JSON.stringify(v), { id: OTHER })).includes('SEGREDO'));
});
test('cópia: só carreiras de um jogador e fora de uma jornada', () => {
  assert.throws(() => backup.write({ ...shared, type: 'private' }), /um jogador/);
  const w = JSON.parse(JSON.stringify(shared)); live.openRound(w);
  assert.throws(() => backup.write(w), e => e.code === 409 && /Acaba-a primeiro/.test(e.message));
  let v = good(); v.world.type = 'public'; refuse(v, /um jogador/);
  v = good(); v.world.stage = 'live'; refuse(v, /danificado/);
  v = good(); v.world.live = { matches: [] }; refuse(v, /danificado/);
});
test('cópia: ficheiros estranhos, de versão mais recente ou com chaves de protótipo são recusados', () => {
  for (const t of ['null', '[]', '"x"', '{}', '{"format":"outro"}']) refuse(t, /não é uma cópia/, t);
  for (const t of ['', '{', '{"format":']) refuse(t, /danificado/, t);
  refuse({ ...good(), v: 2 }, /mais recente/);
  for (const v of [0, '1', null, 1.5]) refuse({ ...good(), v }, /danificado/);
  refuse({ ...good(), world: null }, /danificado/);
  const text = JSON.stringify(good());
  for (const k of ['__proto__', 'constructor', 'prototype']) {
    refuse(text.replace('"world":{', `"world":{"${k}":{"polluted":1},`), /danificado/, k);
    refuse(text.replace('"players":[{', `"players":[{"${k}":{"polluted":1},`), /danificado/, k + ' in a player');
  }
  assert.equal({}.polluted, undefined);
  refuse(text.replace('"world":{', '"world":{"novo":' + '['.repeat(5000) + ']'.repeat(5000) + ','), /danificado/, 'deep nesting');
  refuse('x'.repeat(backup.MAX_TEXT + 1), /demasiado grande/);
});
test('cópia: tipos, limites e relações errados são recusados', () => {
  const X = '<img src=x onerror=alert(1)>';
  const cases = {
    'round as text': w => { w.round = X; }, 'round out of range': w => { w.round = 24; }, 'season': w => { w.season = '1998'; }, 'id': w => { w.id = '../x'; }, 'no clubs': w => { delete w.clubs; }, '31 clubs': w => { w.clubs.pop(); },
    'club id': w => { w.clubs[0].id = '"><b>'; }, 'proto id': w => { w.clubs[0].id = 'toString'; }, 'repeated club': w => { w.clubs[1].id = w.clubs[0].id; }, 'division': w => { w.clubs[0].div = 9; }, 'budget': w => { w.clubs[0].budget = X; }, 'infinite budget': w => { w.clubs[0].budget = 1e300; },
    'formation': w => { w.clubs[0].formation = 'constructor'; }, 'stadium level': w => { w.clubs[0].stadium.level = 77; }, 'ticket price': w => { w.clubs[0].stadium.price = 'constructor'; }, 'staff': w => { w.clubs[0].staff = { toString: 3 }; }, 'player skill': w => { w.clubs[3].players[2].skill = X; }, 'player age': w => { w.clubs[3].players[2].age = [1]; },
    'player pos': w => { w.clubs[3].players[2].pos = 'Z'; }, 'player name': w => { w.clubs[3].players[2].name = { a: 1 }; }, 'repeated player': w => { w.clubs[3].players[2].id = w.clubs[4].players[1].id; }, 'player id': w => { w.clubs[3].players[2].id = 'x" onclick="y'; }, 'form': w => { w.clubs[3].players[2].form = [{ r: X }]; }, 'huge name': w => { w.clubs[3].players[2].name = 'a'.repeat(3000); },
    'standings': w => { w.standings[w.clubs[0].id].pts = X; }, 'standings missing': w => { delete w.standings[w.clubs[0].id]; }, 'fixtures': w => { w.fixtures[0].pop(); }, 'fixture of nobody': w => { w.fixtures[0][5][0].home = 'abcdef123456'; }, 'members': w => { w.members = []; }, 'member of nowhere': w => { w.members[0].clubId = 'abcdef123456'; }, 'no host': w => { w.hostId = 'abcdef123456'; },
    'same club twice': w => { w.members[1].clubId = w.members[0].clubId; }, 'history': w => { w.history[0].season = X; }, 'offers': w => { w.offers = 'x'; }, 'cup': w => { w.cups.list.nacional.remaining = [X]; }, 'cup key': w => { w.cups.list.constructor2 = {}; }, 'country': w => { w.country = 'XX'; }, 'score': w => { w.lastResults[0].hg = X; }, 'world name': w => { w.name = 'n'.repeat(61); }
  };
  for (const [name, spoil] of Object.entries(cases)) { const v = good(); spoil(v.world); refuse(v, /danificado/, name); }
});
test('cópia: nenhum texto do ficheiro consegue abrir uma etiqueta ou um atributo', () => {
  const v = good(), X = '"><img src=x onerror=alert(1)>`'; let n = 0;
  const ids = /^(@anfitriao|[A-Za-z]?[0-9a-f]{6,64})$/;
  // every free text the career has, plus a field nobody knows
  (function poison(o) { for (const k of Object.keys(o)) { if (typeof o[k] === 'object' && o[k]) poison(o[k]); else if (['name', 'baseName', 'localName', 'text', 'l', 'label', 'playerName', 'highlightsLabel', 'patchName'].includes(k) && typeof o[k] === 'string' && !ids.test(o[k])) { o[k] = X; n++; } } })(v.world);
  v.world.campoNovo = { [X]: X }; v.world.clubs[0].campoNovo = [X];
  const { world } = backup.read(JSON.stringify(v), { id: OTHER });
  assert.ok(n > 500, 'poisoned ' + n);
  (function clean(o) { for (const [k, x] of Object.entries(o)) { assert.ok(!/[<>"`]/.test(k), k); if (typeof x === 'string') assert.ok(!/[<>"`]/.test(x), x); else if (x && typeof x === 'object') clean(x); } })(world);
  assert.ok(world.campoNovo, 'unknown fields are kept');
});
test('cópia: nomes das segundas cópias', () => {
  assert.equal(backup.copyName('Jogo', new Set()), 'Jogo (cópia)');
  assert.equal(backup.copyName('Jogo (cópia)', new Set(['Jogo (cópia)'])), 'Jogo (cópia 2)');
  assert.ok(backup.copyName('x'.repeat(55), new Set()).length <= 55);
});

test('ficheiro: comprime, volta ao mesmo, e aceita o formato simples de navegadores antigos', async () => {
  const f = await fileModule(), text = JSON.stringify({ a: 'Época de São João ⚽', b: 'x'.repeat(50000) });
  const packed = await f.packFile(text);
  assert.ok(packed.length < 2000); assert.equal(await f.unpackFile(packed), text);
  const CS = globalThis.CompressionStream; globalThis.CompressionStream = undefined;
  let plain; try { plain = await f.packFile(text); } finally { globalThis.CompressionStream = CS; }
  assert.ok(plain.length > 50000); assert.equal(await f.unpackFile(plain), text);
  assert.equal(f.crc32(new TextEncoder().encode('123456789')), 'cbf43926');
  assert.equal(f.MAX_JSON, backup.MAX_TEXT);
  const DS = globalThis.DecompressionStream; globalThis.DecompressionStream = undefined;
  try { await assert.rejects(f.unpackFile(packed), /não abre cópias comprimidas/); } finally { globalThis.DecompressionStream = DS; }
});
test('ficheiro: nome só com letras, números, pontos e hífens', async () => {
  const { fileName } = await fileModule();
  assert.equal(fileName({ career: 'Época do Zé & Cia', season: 1998, round: 5 }), 'RetroFoot-Epoca-do-Ze-Cia-1998-99-J5.rf98');
  assert.equal(fileName({ career: '../../<b>', season: 1999, round: 24 }), 'RetroFoot-b-1999-00-J24.rf98');
  assert.equal(fileName({ career: '⚽', season: 1998, round: 1 }), 'RetroFoot-Carreira-1998-99-J1.rf98');
  for (const career of ['', null, 'a'.repeat(300), 'con\u0000/..\\x', 'Ação "1"']) assert.match(fileName({ career, season: 1998, round: 1 }), /^[A-Za-z0-9.-]{10,80}$/);
});
test('ficheiro: estragado, cortado, alheio, mais recente ou bomba de compressão', async () => {
  const f = await fileModule(), text = JSON.stringify({ a: 'x'.repeat(3000), b: Math.PI }), ok = await f.packFile(text), enc = new TextEncoder();
  const no = (bytes, re, msg) => assert.rejects(f.unpackFile(bytes), re, msg);
  await no(new Uint8Array(0), /vazio/); await no(enc.encode('{"worlds":[]}'), /não é uma cópia/); await no(new Uint8Array([0x89, 0x50, 0x4E, 0x47, 13, 10, 26, 10]), /não é uma cópia/); await no(new Uint8Array(f.MAX_FILE + 1), /demasiado grande/);
  for (const n of [5, 21, 40, ok.length - 20, ok.length - 1]) await no(ok.slice(0, n), /incompleto/, 'cut at ' + n);
  const flip = i => { const b = ok.slice(); b[i] ^= 0x55; return b; };
  for (const i of [ok.length - 3, ok.length - 15, ok.length - 30]) await no(flip(i), /danificado/, 'byte ' + i);
  const extra = new Uint8Array(ok.length + 3); extra.set(ok); await no(extra, /danificado/);
  const make = (head, body) => { const h = enc.encode(`${f.MAGIC}\n${typeof head === 'string' ? head : JSON.stringify(head)}\n`), o = new Uint8Array(h.length + body.length); o.set(h); o.set(body, h.length); return o; };
  const raw = enc.encode(text), head = { v: 1, enc: 'plain', size: raw.length, packed: raw.length, crc: f.crc32(raw) };
  assert.equal(await f.unpackFile(make(head, raw)), text);
  await no(make({ ...head, v: 2 }, raw), /mais recente/); await no(make({ ...head, v: 99, enc: 'zstd' }, raw), /mais recente/);
  for (const h of ['nada', 'null', { ...head, enc: 'zip' }, { ...head, size: -1 }, { ...head, size: 1e400 }, { ...head, crc: '00000000' }, { ...head, crc: 5 }, { ...head, v: '1' }]) await no(make(h, raw), /danificado/, JSON.stringify(h));
  await no(make({ ...head, size: f.MAX_JSON + 1 }, raw), /demasiado grande/);
  // 200 MB of zeros in ~200 KB: one that lies about its size stops at the size it declares
  const bomb = zlib.gzipSync(Buffer.alloc(200 * 1024 * 1024)), rss = process.memoryUsage().arrayBuffers;
  await no(make({ v: 1, enc: 'gzip', size: 1000, packed: bomb.length, crc: '00000000' }, bomb), /danificado/);
  await no(make({ v: 1, enc: 'gzip', size: 200 * 1024 * 1024, packed: bomb.length, crc: '00000000' }, bomb), /demasiado grande/);
  assert.ok(process.memoryUsage().arrayBuffers - rss < 60 * 1024 * 1024, 'the bomb never opened');
});

// ---------------------------------------------------------------- the installed server
async function port() { return new Promise((resolve, reject) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => resolve(n)); }); s.on('error', reject); }); }
test('cópia no servidor instalado: só o jogador local, cria à parte, substitui só com ordem, e um disco cheio não estraga nada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-copy-srv-')), file = path.join(dir, 'state.json'), p = await port();
  // a save that fails on demand, as on a full disk
  const full = path.join(dir, 'full'), hook = path.join(dir, 'hook.js');
  fs.writeFileSync(hook, `const fs=require('node:fs'),w=fs.writeSync;fs.writeSync=function(...a){if(String(a[1]).length>20000&&fs.existsSync(${JSON.stringify(full)}))throw Object.assign(new Error('ENOSPC'),{code:'ENOSPC'});return w.apply(fs,a);};`);
  const child = cp.spawn(process.execPath, ['-r', hook, path.resolve(__dirname, '../server/index.js')], { env: { ...process.env, PORT: String(p), HOST: '127.0.0.1', DATA_FILE: file }, stdio: 'ignore' });
  const client = (extra = {}) => { let cookie = ''; return async (url, method = 'GET', b) => { const r = await fetch(`http://127.0.0.1:${p}/api${url}`, { method, headers: { ...extra, ...(b === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}) }, body: b === undefined ? undefined : typeof b === 'string' ? b : JSON.stringify(b) }); const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]; return { status: r.status, ...(await r.json().catch(() => ({}))) }; }; };
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${p}/api/me`)).ok) break; } catch { /* not yet */ } await new Promise(r => setTimeout(r, 60)); }
    const me = client(), far = client({ 'cf-connecting-ip': '203.0.113.7' });
    assert.equal((await me('/guest', 'POST', { token: fs.readFileSync(path.join(dir, 'local-token.txt'), 'utf8').trim() })).status, 200);
    assert.equal((await me('/config')).backup, true); assert.equal((await far('/config')).backup, false);
    const { id } = await me('/worlds', 'POST', { name: 'Carreira A', type: 'local', mode: 'career', coachName: 'Pedro', country: 'PT' });
    // someone who comes through the tunnel: never
    assert.equal((await far('/register', 'POST', { name: 'Longe', password: 'abcDEF123' })).status, 201);
    const online = await far('/worlds', 'POST', { name: 'Online', type: 'private', country: 'PT', startingDivision: '4' });
    assert.equal((await far('/backup/save?id=' + online.id)).status, 403); assert.equal((await far('/backup/check', 'POST', '{}')).status, 403);
    assert.equal((await me('/backup/save?id=' + online.id)).status, 403);
    const s = await me('/backup/save?id=' + id); assert.equal(s.status, 200); assert.equal(s.career, 'Carreira A');
    const worlds = async () => (await me('/worlds')).worlds.map(w => w.name).sort();
    // looking does not store; loading an existing career needs an order
    const look = await me('/backup/check', 'POST', s.text); assert.equal(look.exists.name, 'Carreira A'); assert.deepEqual(await worlds(), ['Carreira A']);
    assert.equal((await me('/backup/load?as=new', 'POST', s.text)).status, 409); assert.equal((await me('/backup/load?as=tudo', 'POST', s.text)).status, 400);
    const both = await me('/backup/load?as=both', 'POST', s.text); assert.equal(both.status, 200); assert.notEqual(both.id, id); assert.deepEqual(await worlds(), ['Carreira A', 'Carreira A (cópia)']);
    assert.equal((await me('/backup/load?as=replace', 'POST', s.text)).id, id); assert.deepEqual(await worlds(), ['Carreira A', 'Carreira A (cópia)']);
    // bad files change nothing
    for (const t of ['{}', '{"format":"retrofoot98-career","v":1,"world":{"type":"local"}}', 'x']) assert.equal((await me('/backup/load?as=both', 'POST', t)).status, 400, t);
    // (the server answers and hangs up before the whole body arrived: the client may see the answer or a closed connection)
    const big = await me('/backup/check', 'POST', 'x'.repeat(backup.MAX_TEXT + 1)).catch(() => null); if (big) assert.equal(big.status, 413);
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(await worlds(), ['Carreira A', 'Carreira A (cópia)']);
    // full disk: a clear answer, and what was there stays, in memory and on the disk
    const disk = fs.readFileSync(file, 'utf8'); fs.writeFileSync(full, '');
    for (const as of ['both', 'replace']) { const r = await me('/backup/load?as=' + as, 'POST', s.text); assert.equal(r.status, 507); assert.match(r.error, /intactas/); }
    assert.equal(fs.readFileSync(file, 'utf8'), disk); assert.deepEqual(await worlds(), ['Carreira A', 'Carreira A (cópia)']);
    fs.rmSync(full);
    // the career that was deleted comes back with its own id
    assert.equal((await me(`/worlds/${id}/delete`, 'POST', {})).status, 200);
    const back = await me('/backup/load?as=new', 'POST', s.text); assert.equal(back.id, id); assert.equal(back.stored, true);
    // the copy of a career of another account is never treated as "yours": it comes in with a new id
    const v = JSON.parse(s.text); v.world.id = online.id;
    const alien = await me('/backup/check', 'POST', JSON.stringify(v)); assert.equal(alien.exists, null);
    assert.notEqual((await me('/backup/load?as=new', 'POST', JSON.stringify(v))).id, online.id); assert.equal((await far('/worlds/' + online.id)).name, 'Online');
    // a round being played: the copy waits
    assert.equal((await me(`/worlds/${id}/ready`, 'POST', { ready: true })).advanced, true);
    const now = await me('/backup/save?id=' + id); assert.equal(now.status, 409); assert.match(now.error, /Acaba-a primeiro/);
    assert.equal((await me('/backup/load?as=replace', 'POST', s.text)).status, 409);
  } finally {
    child.kill('SIGINT'); await new Promise(r => { if (child.exitCode !== null) return r(); child.once('exit', r); setTimeout(r, 3000); });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
