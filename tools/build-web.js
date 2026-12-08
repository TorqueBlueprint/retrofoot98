'use strict';
// RetroFoot '98 · versão de navegador (GitHub Pages).
// Copia public/ para docs/ e junta o servidor (server/*.js) num só ficheiro que corre dentro da página:
// os pedidos a "api/..." e as atualizações em tempo real são respondidos no próprio navegador e as
// gravações ficam guardadas no IndexedDB. Uso: node tools/build-web.js
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs');

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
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
html = html.replace('<script type="module" src="js/main.js"></script>', '<script>window.RFWebReady.then(function () { var s = document.createElement("script"); s.type = "module"; s.src = "js/main.js"; document.body.appendChild(s); }).catch(function (e) { if (e && e.shown) return; document.getElementById("app").innerHTML = "<div class=\\"boot\\"><div><h2>O jogo não conseguiu arrancar.</h2><p class=\\"muted\\">" + String((e && e.message) || e).replace(/</g, "&lt;") + "</p><p class=\\"muted\\">Recarrega a página. Se continuar, a gravação pode estar danificada: o jogo tenta usar a cópia de segurança automaticamente.</p></div></div>"; });</script>');
// V16: cache busting — GitHub Pages keeps files cached for ~10 minutes, so after a publish the browser could
// keep running the old game. Every script, stylesheet and module import gets ?v=<build> so a reload is enough.
const V = Date.now().toString(36);
html = html.replace(/(src|href)="((?:js\/|css\/)?[\w./-]+\.(?:js|css))"/g, (m, a, f) => /^https?:/.test(f) ? m : `${a}="${f}?v=${V}"`)
  .replace('s.src = "js/main.js"', `s.src = "js/main.js?v=${V}"`);
fs.writeFileSync(path.join(OUT, 'index.html'), html);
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
fs.writeFileSync(path.join(OUT, '404.html'), '<!doctype html><meta charset="utf-8"><script>location.replace(location.pathname.split("/").slice(0, 2).join("/") + "/")</script>');
console.log('docs/ pronto:', (bundle.length / 1024).toFixed(0) + ' KB de servidor no navegador');
