/* RetroFoot V11 — local deterministic illustrated portraits, no network or biometric source photos. */
const v11PortraitCache = new Map();
// own escaper: this file loads before js/core.js, so window.esc may not exist yet
const v11Esc = t => String(t ?? '').replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[c]);
function v11Hash(s){let h=2166136261; for(const c of String(s||'jogador')){h=Math.imul(h^c.charCodeAt(0),16777619)}return h>>>0;}
function v11Portrait(p, size='normal'){
 const id=p?.id||p?.name||'jogador';const k=String(id)+':'+(p?.pos||'M');
 let uri=v11PortraitCache.get(k);
 if(!uri){
  const h=v11Hash(k),tone=['#f4cb9d','#d9a679','#b8835e','#8b553e','#ecc3a0','#c68c63','#684431','#f1b68b'][h%8];
  const hair=['#18191b','#35231b','#503526','#211a18','#735039','#9b7842','#121b22'][(h>>>3)%7];
  const kit=['#24568a','#186451','#903e46','#62428d','#935d27','#275d68'][(h>>>7)%6];
  const hairstyle=(h>>>11)%6, beard=(h>>>18)%4,eyeHeight=38+(h%3),mouthY=54+(h%2);
  const strokes=['M24 31 Q27 9 42 13 Q57 8 60 32 L55 25 Q45 29 39 22 Q31 31 24 31Z',
   'M23 30 Q24 13 43 13 Q58 12 61 31 L55 25 L33 26Z',
   'M24 29 Q20 13 43 12 Q62 13 60 31 L54 24 L39 24 L31 30Z',
   'M24 31 Q21 19 30 13 Q43 7 56 17 L61 31 Q46 20 24 31Z',
   'M23 30 Q27 16 43 15 Q59 16 61 30 L52 24 L34 24Z',
   'M24 31 L24 19 Q29 10 42 11 Q57 10 60 21 L60 30 L52 23 L31 28Z'][hairstyle];
  const facial=beard===0?'':beard===1?`<path d="M31 51 Q42 60 53 51 Q50 65 42 65 Q34 64 31 51" fill="${hair}" opacity=".78"/>`:beard===2?`<path d="M33 54 Q42 60 51 54" fill="none" stroke="${hair}" stroke-width="2.4" stroke-linecap="round"/>`:`<path d="M30 49 Q30 63 42 65 Q54 61 54 49 Q50 57 42 59 Q33 56 30 49" fill="${hair}" opacity=".70"/>`;
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 84 88" width="84" height="88" aria-hidden="true">
   <defs><linearGradient id="b" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#244958"/><stop offset="1" stop-color="#0b1a2b"/></linearGradient><linearGradient id="s" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#000" stop-opacity=".2"/></linearGradient></defs>
   <rect width="84" height="88" rx="11" fill="url(#b)"/><path d="M0 58 L84 48 V88 H0Z" fill="#10232e" opacity=".6"/>
   <path d="M6 88 Q7 71 27 65 L32 63 L52 63 L57 65 Q77 69 78 88" fill="${kit}"/><path d="M27 66 L42 78 L57 66" fill="none" stroke="#dcece6" stroke-width="2.8" opacity=".8"/>
   <path d="M36 57 V67 Q42 75 49 67 V57" fill="${tone}"/><ellipse cx="24" cy="43" rx="4" ry="7" fill="${tone}"/><ellipse cx="60" cy="43" rx="4" ry="7" fill="${tone}"/>
   <path d="M24 27 Q26 14 42 14 Q58 14 60 28 L59 47 Q57 63 42 65 Q27 62 25 48Z" fill="${tone}"/>
   <path d="${strokes}" fill="${hair}"/><path d="M24 30 Q22 36 26 43 L26 26Z M60 29 Q63 35 58 43 L58 24Z" fill="${hair}"/>
   <path d="M30 ${eyeHeight-5} Q35 ${eyeHeight-7} 39 ${eyeHeight-5} M46 ${eyeHeight-5} Q50 ${eyeHeight-7} 55 ${eyeHeight-5}" stroke="${hair}" stroke-width="2" fill="none" stroke-linecap="round"/>
   <ellipse cx="35" cy="${eyeHeight}" rx="2.2" ry="1.8" fill="#232727"/><ellipse cx="50" cy="${eyeHeight}" rx="2.2" ry="1.8" fill="#232727"/>
   <path d="M42 40 L40 49 Q42 51 45 49" stroke="#81553f" opacity=".55" stroke-width="1.5" fill="none" stroke-linecap="round"/>
   ${facial}<path d="M36 ${mouthY} Q42 ${mouthY+2} 48 ${mouthY}" stroke="#6c403a" stroke-width="1.5" fill="none" stroke-linecap="round"/>
   <rect width="84" height="88" fill="url(#s)" opacity=".5"/>
  </svg>`;
  uri='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);v11PortraitCache.set(k,uri);
 }
 return `<img class="v11-face ${size==='large'?'v11-face-large':''}" src="${uri}" alt="Retrato ilustrado de ${v11Esc(p?.name||'jogador')}" width="${size==='large'?76:37}" height="${size==='large'?80:39}" loading="lazy" decoding="async">`;
}
