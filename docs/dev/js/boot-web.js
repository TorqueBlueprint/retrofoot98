/* RetroFoot '98 · arranque da versão de navegador.
 * Corre o servidor do jogo dentro da página: substitui o disco por IndexedDB, a rede por chamadas diretas
 * (fetch para "api/..." e EventSource) e os módulos do Node por versões mínimas. */
(function () {
  'use strict';
  const W = window.RFWeb;
  // The test copy (/dev/) shares the origin with the real game, so it must never open the real saves. This used to
  // depend only on a sed in the dev build script; now the page decides by itself (the sed still works, it just no
  // longer matches this line). Same for the session key in localStorage.
  const IS_DEV = /\/dev\//.test(location.pathname);
  const DB_NAME = IS_DEV ? 'retrofoot98-dev' : 'retrofoot98', STORE = 'files';
  const COOKIE_KEY = IS_DEV ? 'rf-web-cookie-dev' : 'rf-web-cookie-dev';

  // ---------------------------------------------------------------- persistence (IndexedDB)
  function openDB() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  let db = null;
  const pending = new Map();
  let flushTimer = null;
  function schedule(key, value) {
    pending.set(key, value);
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 400);
  }
  // V15: a write only counts as saved when the browser confirms it; a failure (full storage) is shown and retried
  let failed = 0;
  function flush() {
    if (!db || !pending.size) return;
    const batch = new Map(pending); pending.clear();
    let tx;
    try {
      tx = db.transaction(STORE, 'readwrite'); const st = tx.objectStore(STORE);
      for (const [k, v] of batch) { if (v === null) st.delete(k); else st.put(v, k); }
    } catch (e) { return retry(batch, e); }
    tx.oncomplete = () => { if (failed) { failed = 0; note('Jogo guardado de novo.'); } };
    tx.onerror = tx.onabort = () => retry(batch, tx.error);
  }
  // always the text as it is now: a newer write may already be on its way, and an old one must not land on top of it
  function again(batch) { for (const k of batch.keys()) if (!pending.has(k)) pending.set(k, files.has(k) ? files.get(k) : null); }
  // V25: writes what is waiting and answers only when the browser confirmed it (true), or fails without insisting, so
  // that whoever asked can undo. False: this browser keeps nothing (no IndexedDB).
  function persisted() {
    if (!db) return Promise.resolve(false);
    if (!pending.size) return Promise.resolve(true);
    clearTimeout(flushTimer);
    const batch = new Map(pending); pending.clear();
    return new Promise((resolve, reject) => {
      const no = err => { again(batch); clearTimeout(flushTimer); flushTimer = setTimeout(flush, 2000); reject(err || new Error('IndexedDB')); };
      let tx;
      try { tx = db.transaction(STORE, 'readwrite'); const st = tx.objectStore(STORE); for (const [k, v] of batch) { if (v === null) st.delete(k); else st.put(v, k); } }
      catch (e) { try { tx?.abort(); } catch { /* already over */ } return no(e); }
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => no(tx.error);
    });
  }
  function retry(batch, err) {
    again(batch); failed++;
    if (failed === 1 || failed % 10 === 0) note('Não foi possível guardar o jogo neste navegador' + (err?.name === 'QuotaExceededError' ? ' (espaço cheio)' : '') + '. Vamos tentar outra vez.', true);
    clearTimeout(flushTimer); flushTimer = setTimeout(flush, Math.min(30000, 2000 * failed));
  }
  function note(text, err) {
    const t = document.getElementById('toast'); if (!t) return;
    t.textContent = text; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
    clearTimeout(note.timer); note.timer = setTimeout(() => { t.hidden = true; }, 5000);
  }
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  // ---------------------------------------------------------------- Node shims
  const files = new Map();
  const norm = p => ('/' + String(p)).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/\.\//g, '/');
  const enoent = p => Object.assign(new Error('ENOENT: ' + p), { code: 'ENOENT' });
  const fsShim = {
    readFileSync(p) { p = norm(p); if (!files.has(p)) throw enoent(p); return files.get(p); },
    writeFileSync(p, data) { p = norm(p); const v = String(data); files.set(p, v); if (!p.endsWith('.tmp')) schedule(p, v); },
    existsSync(p) { p = norm(p); return files.has(p) || [...files.keys()].some(k => k.startsWith(p + '/')); },
    mkdirSync() {},
    renameSync(a, b) { a = norm(a); b = norm(b); if (!files.has(a)) throw enoent(a); files.set(b, files.get(a)); files.delete(a); schedule(b, files.get(b)); schedule(a, null); },
    copyFileSync(a, b) { a = norm(a); b = norm(b); if (!files.has(a)) throw enoent(a); files.set(b, files.get(a)); schedule(b, files.get(b)); },
    statSync(p) { if (!fsShim.existsSync(p)) throw enoent(p); return { isFile: () => files.has(norm(p)), size: (files.get(norm(p)) || '').length }; },
    rmSync(p) { p = norm(p); for (const k of [...files.keys()]) if (k === p || k.startsWith(p + '/')) { files.delete(k); schedule(k, null); } },
    readdirSync(p) { p = norm(p) + '/'; return [...new Set([...files.keys()].filter(k => k.startsWith(p)).map(k => k.slice(p.length).split('/')[0]))]; },
    persisted,
    createReadStream() { throw new Error('createReadStream não existe no navegador'); }
  };
  const pathShim = {
    sep: '/',
    join: (...a) => norm(a.join('/')),
    resolve: (...a) => { let out = ''; for (const s of a) out = String(s).startsWith('/') ? s : out + '/' + s; const parts = []; for (const x of norm(out).split('/')) { if (x === '..') parts.pop(); else if (x && x !== '.') parts.push(x); } return '/' + parts.join('/'); },
    dirname: p => norm(p).replace(/\/[^/]*$/, '') || '/',
    extname: p => { const m = String(p).match(/\.[^./]+$/); return m ? m[0] : ''; },
    basename: p => norm(p).split('/').pop()
  };
  class Buf extends Uint8Array {
    toString(enc) { if (enc === 'hex') return Array.from(this, b => b.toString(16).padStart(2, '0')).join(''); return new TextDecoder().decode(this); }
  }
  const BufferShim = {
    from(v, enc) {
      if (enc === 'hex') { const a = new Buf(v.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(v.substr(i * 2, 2), 16); return a; }
      if (typeof v === 'string') { const e = new TextEncoder().encode(v); const a = new Buf(e.length); a.set(e); return a; }
      const a = new Buf(v.length); a.set(v); return a;
    },
    byteLength: s => new TextEncoder().encode(String(s)).length
  };
  // passwords never leave this browser here, so a simple (slow-ish) hash is enough
  function slowHash(pass, salt, len) {
    const out = new Buf(len); let h = 2166136261 >>> 0; const s = String(pass) + '|' + String(salt);
    for (let r = 0; r < 4000; r++) for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + r; h = Math.imul(h, 16777619) >>> 0; out[(i + r) % len] ^= h & 255; }
    return out;
  }
  const cryptoShim = {
    randomBytes(n) { const a = new Buf(n); crypto.getRandomValues(a); return a; },
    scryptSync: slowHash,
    timingSafeEqual(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }
  };
  let handler = null;
  const httpShim = { createServer(fn) { handler = fn; return { listen(port, host, cb) { if (cb) setTimeout(cb, 0); return this; }, close(cb) { if (cb) cb(); } }; } };
  const processShim = { env: { DATA_FILE: '/data/state.json', DATA_DIR: '/data', WEB_MODE: '1', HOST: '127.0.0.1', PORT: '3210', NO_LOCAL_GUEST: '' }, platform: 'browser', on() {}, exit() {}, cwd: () => '/' };

  // ---------------------------------------------------------------- tiny CommonJS loader
  const cache = {};
  const BUILTIN = { fs: fsShim, path: pathShim, crypto: cryptoShim, http: httpShim, child_process: { exec() {} } };
  function load(id) {
    if (cache[id]) return cache[id].exports;
    if (W.JSONS[id]) { cache[id] = { exports: W.JSONS[id] }; return W.JSONS[id]; }
    const fn = W.SOURCES[id]; if (!fn) throw new Error('módulo em falta: ' + id);
    const module = { exports: {} }; cache[id] = module;
    const dir = id.replace(/\/[^/]*$/, '');
    const req = spec => {
      const b = spec.replace(/^node:/, ''); if (BUILTIN[b]) return BUILTIN[b];
      let p = pathShim.resolve('/' + dir, spec).slice(1);
      if (!W.SOURCES[p] && !W.JSONS[p] && W.SOURCES[p + '.js']) p += '.js';
      return load(p);
    };
    fn.call(module.exports, module, module.exports, req, '/' + dir, '/' + id);
    return module.exports;
  }

  // ---------------------------------------------------------------- fake requests
  let cookie = ''; try { cookie = localStorage.getItem(COOKIE_KEY) || ''; } catch { /* private mode */ }
  function makeReq(method, url, body, headers) {
    const ls = { data: [], end: [], close: [], error: [] };
    const req = {
      method, url, headers: Object.assign({ host: 'localhost' }, Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), v])), cookie ? { cookie } : {}),
      socket: { remoteAddress: '127.0.0.1' },
      on(ev, fn) { (ls[ev] || (ls[ev] = [])).push(fn); return req; },
      destroy() {}, _emit(ev, x) { for (const f of ls[ev] || []) f(x); }
    };
    setTimeout(() => { if (body) req._emit('data', body); req._emit('end'); }, 0);
    return req;
  }
  function makeRes(onWrite) {
    const res = {
      statusCode: 200, headers: {}, chunks: [], headersSent: false, writableEnded: false, destroyed: false,
      setHeader(k, v) { res.headers[k.toLowerCase()] = v; },
      writeHead(code, h) { res.statusCode = code; for (const k in h || {}) res.setHeader(k, h[k]); res.headersSent = true; },
      write(c) { res.headersSent = true; if (onWrite) onWrite(String(c)); else res.chunks.push(String(c)); return true; },
      end(c) { if (c !== undefined) res.write(c); res.writableEnded = true; res._done && res._done(); }
    };
    return res;
  }
  function keepCookie(res) {
    const sc = res.headers['set-cookie']; if (!sc) return;
    const v = String(sc).split(';')[0];
    cookie = /Max-Age=0/.test(sc) ? '' : v;
    try { localStorage.setItem(COOKIE_KEY, cookie); } catch { /* ignore */ }
  }
  const apiPath = u => { const s = String(u); const i = s.indexOf('api/'); return i >= 0 && !/^https?:\/\//.test(s.replace(location.origin, '')) ? '/' + s.slice(i) : null; };

  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input.url;
    const p = apiPath(url);
    if (!p || !handler) return realFetch(input, init);
    init = init || {};
    return new Promise(resolve => {
      const req = makeReq((init.method || 'GET').toUpperCase(), p, init.body, init.headers || {});
      const res = makeRes();
      res._done = () => { keepCookie(res); resolve(new Response(res.chunks.join(''), { status: res.statusCode, headers: { 'Content-Type': res.headers['content-type'] || 'application/json' } })); };
      handler(req, res);
    });
  };
  // Server-sent events inside the page
  class LocalEventSource {
    constructor(url) {
      this.listeners = {}; this.readyState = 1; this.onerror = null;
      const p = apiPath(url);
      let buf = '';
      this.req = makeReq('GET', p, null, {});
      const res = makeRes(chunk => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          let ev = 'message', data = '';
          for (const line of block.split('\n')) { if (line.startsWith('event: ')) ev = line.slice(7); else if (line.startsWith('data: ')) data += line.slice(6); }
          if (data) for (const f of this.listeners[ev] || []) setTimeout(() => f({ data }), 0);
        }
      });
      setTimeout(() => handler(this.req, res), 0);
    }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter(f => f !== fn); }
    close() { this.readyState = 2; this.req._emit('close'); }
  }
  window.EventSource = LocalEventSource;

  // ---------------------------------------------------------------- save sanity check
  // The server falls back to the backup only when the save is not valid JSON. A save that parses but has the wrong
  // shape (null, an array, worlds without clubs...) used to stop the game from starting. Here such a file is kept
  // aside (never deleted) and removed from its place, so the server uses the backup or starts clean.
  // This only protects against accidental damage: the player can always edit their own browser save.
  const STATE = processShim.env.DATA_FILE, BACKUP = STATE.replace(/\.json$/, '') + '.bak.json';
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  function saneState(text) {
    if (typeof text !== 'string') return false;
    let v; try { v = JSON.parse(text); } catch { return false; }
    if (!isObj(v)) return false;
    for (const k of ['accounts', 'sessions', 'worlds']) if (v[k] != null && !Array.isArray(v[k])) return false;
    for (const a of v.accounts || []) if (!isObj(a)) return false;
    for (const s of v.sessions || []) if (!isObj(s)) return false;
    for (const w of v.worlds || []) {
      if (!isObj(w) || !Array.isArray(w.members) || !Array.isArray(w.clubs)) return false;
      if (!w.members.every(isObj) || !w.clubs.every(c => isObj(c) && Array.isArray(c.players) && c.players.every(isObj))) return false;
    }
    return true;
  }
  function checkSaves() {
    for (const f of [STATE, BACKUP, STATE + '.tmp']) {
      if (!files.has(f) || saneState(files.get(f))) continue;
      if (f === STATE && !files.has(BACKUP)) {
        // no backup to fall back on: let the server deal with invalid JSON as before (keeps a copy, starts clean)
        try { JSON.parse(files.get(f)); } catch { continue; }
      }
      const aside = f.replace(/\.json(\.tmp)?$/, '') + '.estragado-' + Date.now() + '.json';
      fsShim.copyFileSync(f, aside); fsShim.rmSync(f);
      console.warn('Gravação danificada posta de lado:', aside);
      if (f === STATE) setTimeout(() => note(files.has(BACKUP) ? 'A gravação estava danificada: o jogo usou a cópia de segurança.' : 'A gravação estava danificada: foi guardada uma cópia e o jogo começou de novo.', true), 1500);
    }
  }

  // ---------------------------------------------------------------- start
  // only one open copy of the game per browser: two tabs would overwrite each other's progress
  function oneTab() {
    if (!navigator.locks?.request) return Promise.resolve(true);
    return new Promise(resolve => {
      navigator.locks.request('rf-game-' + DB_NAME, { ifAvailable: true }, lock => {
        if (!lock) { resolve(false); return null; }
        resolve(true); return new Promise(() => {});   // held while this page is open
      }).catch(() => resolve(true));
    });
  }
  window.RFWebReady = (async () => {
    if (!(await oneTab())) {
      document.getElementById('app').innerHTML = '<div class="boot"><div><h2>O RetroFoot já está aberto noutra janela.</h2><p class="muted">Fecha a outra janela (ou separador) e recarrega esta página. Assim nenhuma das duas apaga o progresso da outra.</p></div></div>';
      throw Object.assign(new Error('open elsewhere'), { shown: true });
    }
    try {
      db = await openDB();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE, 'readonly'), st = tx.objectStore(STORE), cur = st.openCursor();
        cur.onsuccess = () => { const c = cur.result; if (c) { if (typeof c.key === 'string' && typeof c.value === 'string') files.set(c.key, c.value); c.continue(); } else resolve(); };
        cur.onerror = () => resolve();
      });
    } catch (e) { console.warn('Sem IndexedDB: as carreiras não ficam guardadas.', e); }
    // ask the browser not to clear the saves when space runs low, once there are saves (V25: not again when it already said yes)
    if (files.has(STATE)) navigator.storage?.persisted?.().then(yes => yes || navigator.storage.persist?.()).catch(() => {});
    for (const [k, v] of Object.entries(W.SEED_FILES)) if (!files.has(k)) files.set(k, v);
    checkSaves();
    window.process = processShim; window.Buffer = BufferShim;
    load('server/index.js');
    if (!handler) throw new Error('O servidor do jogo não arrancou.');
  })();
})();
