/* RetroFoot '98 V14 · utilitários do cliente: pedidos ao servidor, estado partilhado, formatação, avisos e janelas. */
export const S = {
  user: null, config: {}, world: null, worlds: [], coach: null, screen: 'inicio', params: {},
  conn: 'connecting', drafts: {}, cache: {}
};
const listeners = new Map();
export function on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return () => listeners.get(ev).delete(fn); }
export function emit(ev, data) { for (const fn of listeners.get(ev) || []) { try { fn(data); } catch (e) { console.error(e); } } }

export async function api(path, method = 'GET', data, opts = {}) {
  const headers = {};
  if (method !== 'GET') headers['Content-Type'] = 'application/json';
  if (S.coach && S.coachWorld && path.startsWith('/worlds/' + S.coachWorld)) headers['X-RF-Coach'] = S.coach;
  const res = await fetch('api' + path, { method, headers, credentials: 'same-origin', cache: 'no-store', body: data === undefined ? undefined : JSON.stringify(data), signal: opts.signal });
  let out; try { out = await res.json(); } catch { out = { error: 'Resposta inesperada do servidor.' }; }
  if (!res.ok) { const e = new Error(out.error || 'Erro de ligação.'); e.status = res.status; throw e; }
  return out;
}
export const post = (route, body = {}) => api(`/worlds/${S.world.id}/${route}`, 'POST', body);

// ---------------------------------------------------------------- formatting
// Escapes text for HTML element content AND quoted attribute values (" and ' and ` included).
// Everything that comes from the world/server (names, chat, news, notes...) must go through it before innerHTML.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
export const esc = t => String(t ?? '').replace(/[&<>"'`]/g, c => ESC[c]);
/** Attribute values (title, value, data-*): same rules as esc, and also = so an unquoted attribute cannot be broken out of. */
export const escAttr = t => esc(t).replace(/=/g, '&#61;');
/** Only plain hex colours (#rgb / #rrggbb) may be put in style="" or CSS custom properties; anything else falls back. */
export const safeColor = (c, fallback = '#888888') => /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(c ?? '')) ? String(c) : fallback;
window.esc = esc;
export const num = n => Math.round(Number(n || 0)).toLocaleString('pt-PT');
export const money = n => `${num(n)} contos`;
export const season = w => `${w.season}/${String(w.season + 1).slice(-2)}`;
export const POS = { G: 'Guarda-redes', D: 'Defesa', M: 'Médio', A: 'Avançado' };
export const POS_SHORT = { G: 'GR', D: 'DEF', M: 'MED', A: 'AV' };
export const COUNTRIES = { PT: 'Portugal', BR: 'Brasil', EN: 'Inglaterra', ES: 'Espanha', IT: 'Itália', DE: 'Alemanha', FR: 'França' };
export const FLAGS = { PT: '🇵🇹', BR: '🇧🇷', EN: '🏴', ES: '🇪🇸', IT: '🇮🇹', DE: '🇩🇪', FR: '🇫🇷' };
export const DIV_CAP = { 1: 50, 2: 43, 3: 35, 4: 27 };
export const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
export function timeAgo(at) {
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 60) return 'agora'; if (s < 3600) return `há ${Math.round(s / 60)} min`; if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return new Date(at).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' });
}

// ---------------------------------------------------------------- world helpers
export const me = () => S.world?.members.find(m => m.userId === (S.world.actingAs || S.user?.id));
export const myClub = () => { const m = me(); return m?.clubId ? S.world.clubs.find(c => c.id === m.clubId) : null; };
export const club = id => S.world?.clubs.find(c => c.id === id);
export const clubName = id => club(id)?.name || '—';
export const ownerOf = id => S.world?.members.find(m => m.clubId === id);
export const ext = () => S.world?.ext || {};
export const locked = () => !!me()?.ready || S.world?.stage === 'live';
export const isLocal = () => S.world?.type === 'local';
export function standingsOf(div) {
  const w = S.world;
  return w.clubs.filter(c => c.div === div).sort((a, b) => { const x = w.standings[a.id], y = w.standings[b.id]; return y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || String(a.name).localeCompare(String(b.name)); });
}

// ---------------------------------------------------------------- club colours and crests
const PALETTE = [['#f2f2f2', '#1d1d1d'], ['#d8343b', '#ffffff'], ['#1f5fbf', '#ffffff'], ['#2f9a4b', '#ffffff'], ['#f4c430', '#1a1a1a'], ['#7a2f8f', '#ffffff'], ['#e87a1e', '#1a1a1a'], ['#111111', '#f2f2f2'], ['#7fc6ef', '#0b2f4a'], ['#8c1d2c', '#f2d16b'], ['#0c6b58', '#f2f2f2'], ['#f07fb2', '#2a0f1d']];
const hash = s => { let n = 2166136261; for (const c of String(s || '')) n = Math.imul(n ^ c.charCodeAt(0), 16777619); return n >>> 0; };
export const kit = t => PALETTE[hash(t?.name) % PALETTE.length];
function dist(a, b) { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); const x = p(a), y = p(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); }
export function matchKits(home, away) {
  const h = kit(home); let a = kit(away), k = 1;
  while (dist(a[0], h[0]) < 120 && k < PALETTE.length) { a = PALETTE[(hash(away?.name) + k) % PALETTE.length]; k++; }
  return { home: h, away: a };
}
export const initials = name => String(name || 'FC').split(/\s+/).filter(x => x.length > 2 || /^[A-Z]/.test(x)).map(x => x[0]).slice(0, 3).join('').toUpperCase() || 'FC';
export function crest(t, size = '') {
  const [a, b] = kit(t);
  return `<span class="crest ${esc(size)}" style="--a:${safeColor(a)};--b:${safeColor(b)}" aria-hidden="true">${esc(initials(t?.name))}</span>`;
}
export function shortName(t) {
  const words = String(t?.name || 'Clube').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(x => !/^(FC|SC|CF|CD|AD|UD|SL|GD|de|da|do|dos)$/i.test(x));
  const main = words.sort((a, b) => b.length - a.length)[0] || 'CLU';
  return main.slice(0, 3).toUpperCase();
}

// ---------------------------------------------------------------- players
export const portrait = p => (typeof window.v11Portrait === 'function' ? window.v11Portrait(p) : '');
export const posChip = p => `<span class="pos pos-${esc(p.pos)}" title="${esc(POS[p.pos] || p.pos)}">${POS_SHORT[p.pos] || esc(p.pos)}</span>`;
export const skillText = p => p.skillRange ? `${p.skillRange[0]}–${p.skillRange[1]}` : String(p.skill);
export const stars = n => n ? `<span class="stars" title="Potencial ${n} de 5">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>` : '<span class="muted">?</span>';
export const knowDots = k => `<span class="know" title="O que os olheiros sabem: ${k} de 3">${'●'.repeat(k)}<i>${'●'.repeat(3 - k)}</i></span>`;
/** Valor de mercado (o mesmo cálculo do servidor; para jogadores de outros clubes o servidor já manda "value"). */
export function valueOf(p) {
  if (p.value) return p.value;
  const age = p.age || 25;
  const ageK = age <= 19 ? 1.35 : age <= 21 ? 1.25 : age <= 24 ? 1.12 : age <= 28 ? 1 : age <= 30 ? 0.85 : age <= 32 ? 0.65 : 0.45;
  const potK = p.pot > p.skill && age <= 24 ? 1 + (p.pot - p.skill) * 0.035 : 1;
  const c = p.contract, cK = c === undefined ? 1 : c <= 0 ? 0.35 : c === 1 ? 0.72 : c === 2 ? 0.92 : 1;
  return Math.max(50, Math.round(p.skill * p.skill * 24 * ageK * potK * cK / 50) * 50);
}
export function findPlayer(pid) { for (const c of S.world.clubs) { const p = c.players.find(x => x.id === pid); if (p) return { p, c }; } return null; }
export function bar(v, max = 50, cls = '') { const k = Math.max(0, Math.min(100, v / max * 100)); return `<span class="attr ${cls}"><i><u style="width:${k}%"></u></i><b>${esc(v)}</b></span>`; }

// ---------------------------------------------------------------- match speed slider
const MAX_SPEED = 4;                                             // the same as in server/live.js
export const speedOf = w => Math.min(MAX_SPEED, Number(w?.options?.speedX) || ({ cinema: 1.5, normal: 3, rapido: MAX_SPEED })[w?.options?.speed] || 2);
export const speedLabel = v => `${String(v).replace('.', ',')}x`;
/** Slider 0,5x–4x. Only the world's creator can move it (on one PC that is the player who created the career). */
export function speedSlider(compact = false) {
  const w = S.world, v = speedOf(w), can = w.hostId === S.user?.id;
  return `<label class="speed ${compact ? 'compact' : ''}" title="${can ? 'Velocidade do jogo: arrasta para os lados' : 'Só o criador do mundo muda a velocidade'}"><span>${compact ? 'Vel.' : 'Velocidade dos jogos'}</span><input type="range" min="0.5" max="${MAX_SPEED}" step="0.25" value="${v}" data-change="speedx" data-input="speedx" ${can ? '' : 'disabled'} aria-label="Velocidade do jogo"><b>${speedLabel(v)}</b></label>`;
}

// ---------------------------------------------------------------- toast, modal, confirm
export function toast(msg, kind = '') {
  const el = document.getElementById('toast');
  el.textContent = msg; el.className = 'toast show ' + kind; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.className = 'toast'; el.hidden = true; }, kind === 'err' ? 6000 : 4200);
}
export function modal(title, html, opts = {}) {
  const box = document.getElementById('modal');
  const wasOpen = !box.hidden;
  if (!wasOpen) modal.opener = document.activeElement;   // focus goes back here when the window closes
  box.querySelector('.dialog').className = 'dialog ' + (opts.wide ? 'wide' : '');
  box.querySelector('#modalTitle').textContent = title;
  box.querySelector('#modalBody').innerHTML = html;
  box.hidden = false;
  document.getElementById('app')?.setAttribute('inert', '');
  // phone back button closes the window: give it its own history step
  if (!wasOpen) { try { history.pushState({ ...(history.state || {}), modal: true }, ''); modal.pushed = true; } catch { modal.pushed = false; } }
  box.querySelector('#modalBody').querySelector('input,select,button')?.focus({ preventScroll: true });
  modal.onClose = opts.onClose || null;
  return box.querySelector('#modalBody');
}
export function closeModal(fromHistory = false) {
  const box = document.getElementById('modal'); if (box.hidden) return;
  box.hidden = true; box.querySelector('#modalBody').innerHTML = '';
  document.getElementById('app')?.removeAttribute('inert');
  const f = modal.onClose; modal.onClose = null; f?.();
  if (modal.pushed && fromHistory !== true) { modal.pushed = false; history.back(); } else modal.pushed = false;
  const o = modal.opener; modal.opener = null; if (o?.isConnected) o.focus?.({ preventScroll: true });
}
export function confirmBox(title, text, okLabel = 'Confirmar') {
  return new Promise(resolve => {
    const body = modal(title, `<p>${text}</p><div class="row end"><button class="btn ghost" data-act="modal-no">Cancelar</button><button class="btn primary" data-act="modal-yes">${esc(okLabel)}</button></div>`, { onClose: () => resolve(false) });
    body.querySelector('[data-act=modal-yes]').onclick = () => { modal.onClose = null; closeModal(); resolve(true); };
    body.querySelector('[data-act=modal-no]').onclick = () => closeModal();
  });
}
export function promptBox(title, label, value, okLabel = 'Confirmar', type = 'number') {
  return new Promise(resolve => {
    const body = modal(title, `<form class="stack" data-local><label class="field"><span>${esc(label)}</span><input name="v" type="${type}" value="${esc(value)}" required></label><div class="row end"><button type="button" class="btn ghost" data-act="modal-no">Cancelar</button><button class="btn primary">${esc(okLabel)}</button></div></form>`, { onClose: () => resolve(null) });
    const f = body.querySelector('form');
    f.onsubmit = e => { e.preventDefault(); const v = new FormData(f).get('v'); modal.onClose = null; closeModal(); resolve(v); };
    body.querySelector('[data-act=modal-no]').onclick = () => closeModal();
    f.querySelector('input').select();
  });
}

// ---------------------------------------------------------------- actions (event delegation)
export const actions = {};
export const forms = {};
export const changes = {};
/** Runs an action that talks to the server, shows a message and refreshes the world. */
export async function run(fn, ok) {
  try {
    const r = await fn();
    if (ok) toast(typeof ok === 'function' ? ok(r) : ok);
    emit('refresh');
    return r;
  } catch (e) { toast(e.message, 'err'); return undefined; }
}
