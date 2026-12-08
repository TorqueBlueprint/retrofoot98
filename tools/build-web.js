'use strict';
// RetroFoot '98 · versão de navegador (GitHub Pages).
// Copia public/ para docs/ e junta o servidor (server/*.js) num só ficheiro que corre dentro da página:
// os pedidos a "api/..." e as atualizações em tempo real são respondidos no próprio navegador e as
// gravações ficam guardadas no IndexedDB. Uso: node tools/build-web.js
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs');

// Security: docs/ is published to the whole internet. Never copy files that look private (keys, env files, saves,
// tokens, source maps, editor/OS leftovers); stop the build if one is found so it gets looked at, not silently shipped.
const PRIVATE = /^\.env|\.(pem|key|p12|pfx|map|bak|log|sqlite|db)$|^id_(rsa|ed25519)|client_secret|credentials|service[-_]account|local-token|^state(\..*)?\.json|\.tmp$/i;
const SKIP = /^\.(DS_Store|git|claude|vscode|idea)$|^Thumbs\.db$|~$/;
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.test(e.name)) continue;
    if (PRIVATE.test(e.name)) throw new Error(`build-web: recusado publicar ${path.join(src, e.name)} (parece um ficheiro privado)`);
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (!e.name.endsWith('.gz')) fs.copyFileSync(s, d);
  }
}
fs.rmSync(OUT, { recursive: true, force: true });
copyDir(path.join(ROOT, 'public'), OUT);

// ---- bundle the server as CommonJS modules
const mods = {};
for (const f of fs.readdirSync(path.join(ROOT, 'server')).filter(f => f.endsWith('.js'))) mods['server/' + f] = fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
const json = {
  'data/seed.json': fs.readFileSync(path.join(ROOT, 'data/seed.json'), 'utf8'),
  'package.json': fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')
};
const files = { '/data/nomes-reservados.json': fs.readFileSync(path.join(ROOT, 'data/nomes-reservados.json'), 'utf8') };
let bundle = `/* RetroFoot '98 · servidor a correr no navegador (gerado por tools/build-web.js, não editar) */\n(function () {\n'use strict';\n`;
bundle += `const SOURCES = {\n${Object.entries(mods).map(([k, v]) => `${JSON.stringify(k)}: function (module, exports, require, __dirname, __filename) {\n${v}\n}`).join(',\n')}\n};\n`;
bundle += `const JSONS = {\n${Object.entries(json).map(([k, v]) => `${JSON.stringify(k)}: ${v.trim()}`).join(',\n')}\n};\n`;
bundle += `const SEED_FILES = ${JSON.stringify(files)};\n`;
bundle += `window.RFWeb = { SOURCES, JSONS, SEED_FILES };\n})();\n`;
fs.writeFileSync(path.join(OUT, 'js', 'server-web.js'), bundle);

// ---- index.html: start the in-page server before the game
let html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
html = html.replace('<script src="portraits.js"></script>', '<script src="js/server-web.js"></script>\n<script src="js/boot-web.js"></script>\n<script src="portraits.js"></script>');
// The starter used to be an inline <script>; it is a file now so the page's CSP can stay at script-src 'self'.
const START = `/* RetroFoot '98 · arranque da versão de navegador (gerado por tools/build-web.js) */
window.RFWebReady.then(function () { var s = document.createElement('script'); s.type = 'module'; s.src = 'js/main.js'; document.body.appendChild(s); }).catch(function (e) {
  if (e && e.shown) return;
  var app = document.getElementById('app'), box = document.createElement('div'), inner = document.createElement('div'), h = document.createElement('h2');
  box.className = 'boot'; h.textContent = 'O jogo não conseguiu arrancar.'; inner.appendChild(h);
  [String((e && e.message) || e), 'Recarrega a página. Se continuar, a gravação pode estar danificada: o jogo tenta usar a cópia de segurança automaticamente.'].forEach(function (t) { var p = document.createElement('p'); p.className = 'muted'; p.textContent = t; inner.appendChild(p); });
  box.appendChild(inner); app.replaceChildren(box);
});
`;
html = html.replace('<script type="module" src="js/main.js"></script>', '<script src="js/start-web.js"></script>');
// V16: cache busting — GitHub Pages keeps files cached for ~10 minutes, so after a publish the browser could
// keep running the old game. Every script, stylesheet and module import gets ?v=<build> so a reload is enough.
const V = Date.now().toString(36);
html = html.replace(/(src|href)="((?:js\/|css\/)?[\w./-]+\.(?:js|css))"/g, (m, a, f) => /^https?:/.test(f) ? m : `${a}="${f}?v=${V}"`)
  ;
fs.writeFileSync(path.join(OUT, 'index.html'), html);
fs.writeFileSync(path.join(OUT, 'js', 'start-web.js'), START.replace("s.src = 'js/main.js'", `s.src = 'js/main.js?v=${V}'`));
fs.copyFileSync(path.join(__dirname, 'boot-web.js'), path.join(OUT, 'js', 'boot-web.js'));
(function bust(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'vendor') bust(f); continue; }
    if (!e.name.endsWith('.js') || e.name === 'server-web.js') continue;
    const src = fs.readFileSync(f, 'utf8');
    const out = src.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"?]+\.js)\2/g, (m, a, q, p) => p.includes('/vendor/') ? m : `${a}${q}${p}?v=${V}${q}`);   // vendor files import each other without a version: leave them alone or three.js would load twice
    if (out !== src) fs.writeFileSync(f, out);
  }
})(path.join(OUT, 'js'));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
// 404: back to the game's start page (same site only; the test copy /dev/ goes back to /dev/). Pages only serves the
// root 404.html, so it handles both. The path is checked so it can never become "//host" (another site).
const R404 = 'var p = location.pathname.split("/"), b = /^[\\w.-]+$/.test(p[1] || "") && !/^\\.+$/.test(p[1]) ? "/" + p[1] + "/" : "/"; if (p[2] === "dev") b += "dev/"; if (b !== location.pathname) location.replace(location.origin + b);';
const H404 = require('node:crypto').createHash('sha256').update(R404).digest('base64');   // the inline script is allowed by its hash only
fs.writeFileSync(path.join(OUT, '404.html'), `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${H404}'"><meta name="referrer" content="no-referrer"><script>${R404}</script>`);

// ---- last check before publishing: nothing that looks like a secret ended up in docs/
const SECRET = /AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AIza[\w-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY|\bsk-(ant-)?[\w-]{20,}|\b[rs]k_live_\w{10,}|"type"\s*:\s*"service_account"|client_secret"?\s*[:=]\s*"[^"]{8,}/;
(function scan(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { scan(f); continue; }
    if (!/\.(js|json|html|css|txt|svg|md)$/i.test(e.name)) continue;
    const m = fs.readFileSync(f, 'utf8').match(SECRET);
    if (m) throw new Error(`build-web: possível segredo em ${path.relative(ROOT, f)} (${m[0].slice(0, 8)}…). Publicação parada.`);
  }
})(OUT);
console.log('docs/ pronto:', (bundle.length / 1024).toFixed(0) + ' KB de servidor no navegador');
