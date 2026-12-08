/* RetroFoot '98 · arranque da versão de navegador (gerado por tools/build-web.js) */
window.RFWebReady.then(function () { var s = document.createElement('script'); s.type = 'module'; s.src = 'js/main.js?v=mxen5x4b'; document.body.appendChild(s); }).catch(function (e) {
  if (e && e.shown) return;
  var app = document.getElementById('app'), box = document.createElement('div'), inner = document.createElement('div'), h = document.createElement('h2');
  box.className = 'boot'; h.textContent = 'O jogo não conseguiu arrancar.'; inner.appendChild(h);
  [String((e && e.message) || e), 'Recarrega a página. Se continuar, a gravação pode estar danificada: o jogo tenta usar a cópia de segurança automaticamente.'].forEach(function (t) { var p = document.createElement('p'); p.className = 'muted'; p.textContent = t; inner.appendChild(p); });
  box.appendChild(inner); app.replaceChildren(box);
});
