/* RetroFoot '98 · proteção contra clickjacking.
 * O GitHub Pages não deixa enviar cabeçalhos (X-Frame-Options / frame-ancestors) e o CSP em <meta> ignora
 * frame-ancestors, por isso este script (carregado antes de tudo) recusa correr dentro de uma moldura de outro site.
 * Molduras do mesmo site (e das origens em ALLOWED) continuam a funcionar. */
(function () {
  'use strict';
  if (window.top === window.self) return;
  var ALLOWED = ['https://torqueblueprint.github.io'];
  var ok = false;
  try { ok = window.top.location.origin === window.location.origin; } catch (e) { ok = false; }   // cross-origin top: reading it throws
  if (!ok && window.location.ancestorOrigins) {
    ok = true;
    for (var i = 0; i < window.location.ancestorOrigins.length; i++) {
      var o = window.location.ancestorOrigins[i];
      if (o !== window.location.origin && ALLOWED.indexOf(o) < 0) { ok = false; break; }
    }
  }
  if (ok) return;
  document.documentElement.style.display = 'none';   // nothing to click on while framed
  window.stop && window.stop();
  try { window.top.location.replace(window.location.href); } catch (e) { /* sandboxed frame without top navigation: stays hidden */ }
})();
