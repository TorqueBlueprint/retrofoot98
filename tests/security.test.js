'use strict';
// Security regressions: authorization (IDOR), prototype keys, body limits, CSRF, static path traversal,
// login brute force, rate limits, stream limits, headers and what the save file keeps.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path'); const net = require('node:net'); const cp = require('node:child_process');

async function port() { return new Promise((resolve, reject) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => resolve(n)); }); s.on('error', reject); }); }
async function startServer(p, dbFile) {
  const script = path.resolve(__dirname, '../server/index.js');
  const child = cp.spawn(process.execPath, [script], { env: { ...process.env, PORT: String(p), HOST: '127.0.0.1', DATA_FILE: dbFile }, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = ''; child.stderr.on('data', b => err += b.toString());
  for (let i = 0; i < 75; i++) {
    if (child.exitCode !== null) throw Error('O servidor terminou: ' + err);
    try { const r = await fetch(`http://127.0.0.1:${p}/api/me`); if (r.ok) return child; } catch { /* not yet */ }
    await new Promise(r => setTimeout(r, 60));
  }
  child.kill(); throw Error('Tempo esgotado para iniciar o servidor: ' + err);
}
function client(p, ip) {
  let cookie = ''; const base = `http://127.0.0.1:${p}`;
  const fn = async (url, method = 'GET', b, headers = {}) => {
    const r = await fetch(base + '/api' + url, { method, headers: { ...(ip ? { 'cf-connecting-ip': ip } : {}), ...(b ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: b === undefined ? undefined : typeof b === 'string' ? b : JSON.stringify(b) });
    const text = await r.text(); let data = {}; try { data = JSON.parse(text); } catch { data = { raw: text }; }
    const set = r.headers.get('set-cookie'); if (set) { cookie = set.split(';')[0]; fn.setCookie = set; }
    return { status: r.status, headers: r.headers, ...data };
  };
  fn.cookie = () => cookie;
  return fn;
}
/** A raw HTTP request (fetch would normalise "../" before sending it). */
function raw(p, lines) {
  return new Promise((resolve, reject) => {
    const s = net.connect(p, '127.0.0.1', () => s.write(lines.join('\r\n') + '\r\n\r\n'));
    let out = ''; s.on('data', d => out += d.toString('latin1')); s.on('end', () => resolve(out)); s.on('error', reject);
    setTimeout(() => { s.destroy(); resolve(out); }, 3000);
  });
}

test('segurança: IDOR, chaves de protótipo, limites, CSRF, ficheiros, força bruta e cabeçalhos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retrofoot-sec-')), file = path.join(dir, 'state.json'), p = await port();
  const child = await startServer(p, file);
  try {
    // distinct (tunnel) addresses so the per-address login limit does not interfere with the other checks
    const alice = client(p, '203.0.113.1'), bob = client(p, '203.0.113.2'), eve = client(p, '203.0.113.3');
    const reg = await alice('/register', 'POST', { name: 'Alice Sec', password: 'abcDEF123' });
    assert.equal(reg.status, 201);
    // session cookie flags
    assert.match(alice.setCookie, /HttpOnly/); assert.match(alice.setCookie, /SameSite=Lax/); assert.match(alice.setCookie, /Path=\//);
    assert.equal((await bob('/register', 'POST', { name: 'Bob Sec', password: 'abcDEF123' })).status, 201);
    assert.equal((await eve('/register', 'POST', { name: 'Eve Sec', password: 'abcDEF123' })).status, 201);
    // the same name written with compatibility characters is the same account name
    assert.equal((await client(p, '203.0.113.9')('/register', 'POST', { name: 'Ａｌｉｃｅ Sec', password: 'abcDEF123' })).status, 409);

    const { id: wId } = await alice('/worlds', 'POST', { name: 'Mundo seguro', type: 'private', country: 'PT', startingDivision: '4' });
    let w = await alice('/worlds/' + wId);
    assert.equal((await bob('/worlds/join', 'POST', { code: w.inviteCode })).status, 200);
    const div4 = w.clubs.filter(c => c.div === 4);
    assert.equal((await alice('/worlds/' + wId + '/club', 'POST', { clubId: div4[0].id })).status, 200);
    assert.equal((await bob('/worlds/' + wId + '/club', 'POST', { clubId: div4[1].id })).status, 200);
    const aliceClub = () => alice('/worlds/' + wId).then(s => s.clubs.find(c => c.id === div4[0].id));
    const budget0 = (await aliceClub()).budget;

    // ---- prototype keys used as table lookups ("constructor" once turned the budget into NaN = unlimited money)
    for (const role of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const r = await alice('/worlds/' + wId + '/staff', 'POST', { role, kind: 'hire' });
      assert.notEqual(r.status, 200, 'staff ' + role);
    }
    assert.notEqual((await alice('/worlds/' + wId + '/stadium', 'POST', { action: 'price', price: 'constructor' })).status, 200);
    assert.notEqual((await alice('/worlds/' + wId + '/training', 'POST', { focus: 'constructor', group: 'all', intensity: 'Normal' })).status, 200);
    const myPlayer = (await aliceClub()).players[0];
    assert.notEqual((await alice('/worlds/' + wId + '/clause', 'POST', { action: 'set', playerId: myPlayer.id, level: 'constructor' })).status, 200);
    let mine = await aliceClub();
    assert.equal(mine.budget, budget0); assert.ok(Number.isFinite(mine.budget));
    assert.ok(Number.isFinite(mine.players.find(x => x.id === myPlayer.id).wage));
    assert.equal(mine.stadium?.price ?? 'Normal', 'Normal');

    // ---- prototype pollution in bodies: ignored, nothing leaks into stored objects
    const lineup = mine.lineup;
    const polluted = '{"formation":"' + mine.formation + '","mentality":"Normal","intensity":"Normal","lineup":' + JSON.stringify(lineup) +
      ',"__proto__":{"budget":99999999,"isAdmin":true},"constructor":{"prototype":{"x":1}},"instructions":{"__proto__":{"run":1}},' +
      '"slots":[{"name":"A","formation":"__proto__","tactics":{"__proto__":{"line":"Subida"}}},{"name":"B","formation":"constructor"}]}';
    assert.equal((await alice('/worlds/' + wId + '/tactics', 'POST', polluted)).status, 200);
    mine = await aliceClub();
    assert.equal(mine.budget, budget0);
    assert.equal(mine.isAdmin, undefined);
    assert.ok(mine.tacticSlots.every(s => !s || s.formation === mine.formation), JSON.stringify(mine.tacticSlots));

    // ---- IDOR / authorization
    assert.equal((await eve('/worlds/' + wId)).status, 403);                                         // not a member
    assert.equal((await eve('/worlds/' + wId + '/chat', 'POST', { text: 'olá' })).status, 403);
    assert.equal((await bob('/worlds/' + wId + '/rename-club', 'POST', { clubId: div4[0].id, name: 'Roubado' })).status, 403); // host only
    assert.equal((await bob('/worlds/' + wId + '/options', 'POST', { speedX: 6 })).status, 403);
    assert.equal((await bob('/worlds/' + wId + '/delete', 'POST', {})).status, 403);
    // acting as another coach through the local-coach header is refused (falls back to the real account)
    const asAlice = await bob('/worlds/' + wId, 'GET', undefined, { 'X-RF-Coach': reg.user.id });
    assert.notEqual(asAlice.actingAs, reg.user.id);
    // an offer for Bob's player: only Bob (the seller) may answer it, not the buyer and not an outsider
    const bobClub = (await alice('/worlds/' + wId)).clubs.find(c => c.id === div4[1].id);
    const target = [...bobClub.players].filter(x => x.skill <= 27).sort((a, b) => a.value - b.value)[0];
    const off = await alice('/worlds/' + wId + '/offers', 'POST', { playerId: target.id, kind: 'buy', amount: Math.ceil(target.value * 0.6) });
    assert.equal(off.status, 200, JSON.stringify(off));
    assert.equal((await alice('/worlds/' + wId + '/respond', 'POST', { offerId: off.offer.id, decision: 'accept' })).status, 409);
    assert.equal((await eve('/worlds/' + wId + '/respond', 'POST', { offerId: off.offer.id, decision: 'accept' })).status, 403);
    // money values that are not numbers are refused
    for (const amount of ['1e400', -5000, 'NaN', { a: 1 }, [1000]]) {
      const r = await alice('/worlds/' + wId + '/offers', 'POST', { playerId: bobClub.players[1].id, kind: 'buy', amount });
      assert.notEqual(r.status, 200, 'amount ' + JSON.stringify(amount));
    }
    assert.equal((await aliceClub()).budget, budget0);

    // ---- chat: control characters and bidi overrides removed
    assert.equal((await alice('/worlds/' + wId + '/chat', 'POST', { text: 'ola\u0000‮ mundo\u0007' })).status, 200);
    const msg = (await alice('/worlds/' + wId)).ext.social.chat[0].text;
    assert.equal(msg, 'ola mundo');

    // ---- body handling
    const big = await alice('/worlds/' + wId + '/chat', 'POST', JSON.stringify({ text: 'x'.repeat(70000) }));
    assert.equal(big.status, 413);
    assert.equal((await alice('/worlds/' + wId + '/chat', 'POST', '{"text":')).status, 400);
    assert.equal((await alice('/worlds/' + wId + '/chat', 'POST', '[1,2]')).status, 400);

    // ---- CSRF: other origins, cross-site fetch metadata and non-JSON bodies are refused
    assert.equal((await alice('/worlds/' + wId + '/chat', 'POST', { text: 'csrf' }, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await alice('/worlds/' + wId + '/chat', 'POST', { text: 'csrf' }, { Origin: 'null' })).status, 403);
    assert.equal((await alice('/worlds/' + wId + '/chat', 'POST', { text: 'csrf' }, { Referer: 'https://evil.example/x' })).status, 403);
    assert.equal((await alice('/worlds/' + wId + '/chat', 'POST', { text: 'csrf' }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await alice('/worlds/' + wId + '/chat', 'POST', '{"text":"csrf"}', { 'Content-Type': 'text/plain' })).status, 415);
    await new Promise(r => setTimeout(r, 1600));   // the chat accepts one message every 1.5 s
    assert.equal((await alice('/worlds/' + wId + '/chat', 'POST', { text: 'mesma origem' }, { Origin: `http://127.0.0.1:${p}` })).status, 200);

    // ---- security headers
    const api = await alice('/me');
    assert.equal(api.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(api.headers.get('x-frame-options'), 'DENY');
    assert.ok(api.headers.get('referrer-policy'));
    assert.match(api.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
    assert.equal(api.headers.get('access-control-allow-origin'), null);
    const page = await fetch(`http://127.0.0.1:${p}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin');

    // ---- static files: no way out of public/
    for (const target of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/js/..%5c..%5cpackage.json', '/index.html%00.js', '/.gitignore', '/%2e%2e%2fserver%2findex.js', '//etc/passwd']) {
      const out = await raw(p, [`GET ${target} HTTP/1.1`, `Host: 127.0.0.1:${p}`, 'Connection: close']);
      assert.ok(!/"name":\s*"retrofoot98"|require\(|root:x:0/.test(out), 'leak via ' + target);
      assert.match(out.split('\r\n')[0], / (404|400|302) /, target + ' → ' + out.split('\r\n')[0]);
    }
    // a hostile Host header does not break the server
    const host = await raw(p, ['GET /api/config HTTP/1.1', 'Host: a b<>', 'Connection: close']);
    assert.match(host.split('\r\n')[0], / 200 /);

    // ---- the save file keeps password hashes and session hashes, never the session token itself
    await new Promise(r => setTimeout(r, 200));
    const saved = fs.readFileSync(file, 'utf8');
    const sid = alice.cookie().slice(4);
    assert.ok(sid.length >= 64 && !saved.includes(sid));
    assert.ok(!saved.includes('abcDEF123'));
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0);

    // ---- logout ends the session on the server
    const zed = client(p, '203.0.113.4');
    assert.equal((await zed('/register', 'POST', { name: 'Zed Sec', password: 'abcDEF123' })).status, 201);
    const zedCookie = zed.cookie();
    assert.equal((await zed('/logout', 'POST', {})).status, 200);
    const after = await fetch(`http://127.0.0.1:${p}/api/worlds`, { headers: { Cookie: zedCookie } });
    assert.equal(after.status, 401);

    // ---- brute force: 10 wrong passwords from 10 addresses lock the account name (even the right password waits)
    for (let i = 0; i < 10; i++) {
      const r = await client(p, '198.51.100.' + (10 + i))('/login', 'POST', { name: 'Bob Sec', password: 'wrong-' + i });
      assert.equal(r.status, 401);
    }
    assert.equal((await client(p, '198.51.100.50')('/login', 'POST', { name: 'Bob Sec', password: 'abcDEF123' })).status, 429);
    // unknown names answer exactly like wrong passwords
    const unknown = await client(p, '198.51.100.60')('/login', 'POST', { name: 'Ninguem Aqui', password: 'abcDEF123' });
    assert.equal(unknown.status, 401); assert.equal(unknown.error, 'Credenciais incorretas.');
    // per-address limit on the login/register routes
    const flood = client(p, '198.51.100.99'); let codes = [];
    for (let i = 0; i < 14; i++) codes.push((await flood('/login', 'POST', { name: 'Alice Sec', password: 'x' + i })).status);
    assert.ok(codes.includes(429), codes.join(','));
    // random session cookies do not get their own request budget
    assert.equal((await fetch(`http://127.0.0.1:${p}/api/worlds`, { headers: { Cookie: 'sid=' + 'a'.repeat(64) } })).status, 401);

    // ---- live-update streams are capped per session
    const ctl = new AbortController(), opened = [];
    try {
      for (let i = 0; i < 8; i++) opened.push((await fetch(`http://127.0.0.1:${p}/api/worlds/stream`, { headers: { Cookie: alice.cookie() }, signal: ctl.signal })).status);
    } finally { ctl.abort(); }
    assert.ok(opened.slice(0, 6).every(s => s === 200), opened.join(','));
    assert.equal(opened[7], 429, opened.join(','));
  } finally {
    if (child.exitCode === null) child.kill('SIGINT');
    await new Promise(r => { if (child.exitCode !== null) return r(); child.once('exit', r); setTimeout(r, 3000); });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('segurança: gravação com JSON válido mas formato errado não impede o arranque (usa a cópia de segurança)', async () => {
  const bad = ['null', '"x"', '[]', '{"worlds":{}}', '{"accounts":"a"}', '{"worlds":[null]}', '{"worlds":[{"clubs":[{}]}]}', '{"worlds":[{"members":[],"clubs":[{"players":{}}]}]}'];
  for (const [i, text] of bad.entries()) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retrofoot-sec-shape-')), file = path.join(dir, 'state.json'), p = await port();
    fs.writeFileSync(file, text);
    // half of the cases also have a good backup with one account in it
    const withBackup = i % 2 === 0;
    if (withBackup) fs.writeFileSync(path.join(dir, 'state.bak.json'), JSON.stringify({ accounts: [{ id: 'abc', name: 'Backup User', salt: 's', hash: '00' }], sessions: [], worlds: [] }));
    const child = await startServer(p, file);
    try {
      const c = client(p, '192.0.2.' + (i + 1));
      assert.equal((await c('/register', 'POST', { name: 'Backup User', password: 'abcDEF123' })).status, withBackup ? 409 : 201, text);
      assert.ok(fs.readdirSync(dir).some(f => f.includes('.estragado-')), 'the broken save is kept aside: ' + text);
      if (withBackup) assert.ok(fs.readFileSync(path.join(dir, 'state.bak.json'), 'utf8').includes('Backup User'), 'backup not overwritten');
    } finally {
      if (child.exitCode === null) child.kill('SIGINT');
      await new Promise(r => { if (child.exitCode !== null) return r(); child.once('exit', r); setTimeout(r, 3000); });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
