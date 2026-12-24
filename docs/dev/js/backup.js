/* RetroFoot '98 V25 · guardar uma carreira num ficheiro e voltar a carregá-la (menu "Um jogador", Opções e o lembrete no Início).
 * The file format is in backup-file.js; what is accepted from a file is decided by the game server (server/backup.js). */
import { S, api, on, emit, esc, season, actions, toast, modal, closeModal, isLocal } from './core.js?v=my0vwz6e';
import { loadWorlds } from './data.js?v=my0vwz6e';
import { packFile, unpackFile, fileName, MAX_FILE, MSG } from './backup-file.js?v=my0vwz6e';

const EVERY = 10;   // rounds without a copy before the reminder
export const canCopy = () => !!S.config.backup && (!!S.config.web || !S.user || !!S.user.local);
const canCopyWorld = w => canCopy() && w?.type === 'local' && (w.host ?? w.hostId === S.user?.id);
const total = w => (w.season - 1998) * 24 + w.round;   // rounds since the start of a career
const day = at => new Date(at).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' });
const rounds = n => n === 1 ? '1 jornada' : `${n} jornadas`;

// ---------------------------------------------------------------- when each career was last copied (kept in this browser)
const KEY = 'rf25-copies';
function marks() { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
const markOf = id => { const v = marks(); return Object.hasOwn(v, id) && v[id] && typeof v[id] === 'object' ? v[id] : {}; };
function mark(id, data) { const v = marks(); v[id] = { ...markOf(id), ...data }; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } }

// the browser may clear a site's data when space runs low, unless it agreed not to: ask once per visit, with careers in it
let asked = false;
function keepStorage() {
  if (asked || !S.config.web) return; asked = true;
  navigator.storage?.persisted?.().then(yes => yes || navigator.storage.persist?.()).catch(() => {});
}
on('opened', keepStorage);

// ---------------------------------------------------------------- pieces of the screens
export const copyButton = w => canCopyWorld(w) ? `<button class="btn ghost small" data-act="backup-save" data-id="${esc(w.id)}" title="Guardar esta carreira num ficheiro" aria-label="Guardar cópia de ${esc(w.name)}">Guardar cópia</button>` : '';
export const loadButton = () => canCopy() ? '<button type="button" class="btn small" data-act="backup-load">Carregar cópia</button>' : '';
export const loadLine = () => canCopy() ? `<p class="muted copy-line">Tens uma cópia de uma carreira num ficheiro? ${loadButton()}</p>` : '';
export function copyOptions() {
  const w = S.world; if (!canCopyWorld(w)) return '';
  const m = markOf(w.id);
  return `<div class="copy-box"><p class="muted">Esta carreira está guardada ${S.config.web ? 'neste navegador: se limpares os dados dele, perde-se' : 'neste PC'}. Com uma cópia num ficheiro recupera-la quando quiseres, aqui ou noutro computador: menu principal, Um jogador, Carregar cópia.</p>
    <div class="row">${copyButton(w).replace('ghost small', 'small')}<span class="muted">${m.at ? `Última cópia: ${esc(day(m.at))}` : 'Ainda sem cópia.'}</span></div></div>`;
}
/** One line on the Início screen after about ten rounds without a copy. Closing it keeps it quiet for another ten. */
export function copyNotice() {
  const w = S.world; if (!canCopyWorld(w) || w.stage === 'live') return '';
  const m = markOf(w.id), now = total(w), since = now - (Number.isFinite(m.n) ? m.n : 0);
  if (since < EVERY || now - (Number.isFinite(m.hush) ? m.hush : -EVERY) < EVERY) return '';
  const why = m.at ? `Passaram ${rounds(since)} desde a última cópia desta carreira.` : `Esta carreira só existe ${S.config.web ? 'neste navegador' : 'neste PC'} e ainda não tem cópia.`;
  return `<div class="hint copy-hint"><b>Cópia</b><span>${why}</span><button class="copy-now" data-act="backup-save" data-id="${esc(w.id)}">Guardar cópia</button><button data-act="backup-hush" aria-label="Esconder este lembrete" title="Esconder este lembrete">×</button></div>`;
}
actions['backup-hush'] = el => { if (S.world) mark(S.world.id, { hush: total(S.world) }); el.closest('.copy-hint')?.remove(); };

// ---------------------------------------------------------------- save
actions['backup-save'] = async el => {
  const id = el.dataset.id; el.disabled = true;
  try {
    const r = await api('/backup/save?id=' + encodeURIComponent(id));
    const name = fileName({ career: r.career, season: r.season, round: r.round + 1 });
    const url = URL.createObjectURL(new Blob([await packFile(r.text)], { type: 'application/octet-stream' }));
    const a = document.createElement('a'); a.href = url; a.download = name; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    mark(id, { n: total(r), at: Date.now() }); keepStorage();
    toast(`Cópia feita: ${name}. Está na pasta das transferências.`);
    if (S.world?.id === id && ['inicio', 'opcoes'].includes(S.screen)) emit('rerender');
  } catch (e) { toast(e.message, 'err'); }
  finally { el.disabled = false; }
};

// ---------------------------------------------------------------- load
let copy = null;   // { text, info } of the file that is being confirmed
/** Someone who brings a career already under way knows the game: no "Bem-vindo" tour on the new computer. */
function skipTour(w) { if (total(w) > 0) try { if (!localStorage.getItem('rf14-tutorial')) localStorage.setItem('rf14-tutorial', '{"done":true,"step":0}'); } catch { /* private mode */ } }
async function send(path, text) {
  const res = await fetch('api/backup/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', cache: 'no-store', body: text });
  let out; try { out = await res.json(); } catch { out = {}; }
  if (!res.ok) throw new Error(out.error || 'Erro de ligação.');
  return out;
}
function refuse(message) {
  copy = null;
  modal('Carregar cópia', `<p role="alert">${esc(message)}</p><p class="muted">Nada mudou: as tuas carreiras estão como estavam.</p><div class="row end"><button class="btn primary" data-act="backup-close">Fechar</button></div>`);
}
actions['backup-close'] = () => closeModal();
actions['backup-load'] = () => {
  // no "accept": phones grey out files whose extension they do not know
  const input = document.createElement('input'); input.type = 'file'; input.hidden = true; input.id = 'copyFile';
  document.getElementById('copyFile')?.remove(); document.body.appendChild(input);
  input.addEventListener('change', () => { const f = input.files?.[0]; input.remove(); if (f) open(f); });
  input.addEventListener('cancel', () => input.remove());
  input.click();
};
async function open(file) {
  try {
    if (file.size > MAX_FILE) throw new Error(MSG.big);
    let bytes; try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { throw new Error('Não foi possível ler o ficheiro.'); }
    const text = await unpackFile(bytes);
    if (!S.user) await actions.guest();   // a new computer: nobody has pressed "Começar" yet
    if (!S.user) return;
    copy = { text, info: await send('check', text) };
  } catch (e) { return refuse(e.message); }
  confirmCopy(copy.info);
}
const when = w => `época ${season(w)}, jornada ${w.round + 1}`;
function lossText(c) {
  const e = c.exists, d = total(e) - total(c);
  const lost = d > 0 ? `perdes ${d === 1 ? 'a jornada que jogaste' : `as ${rounds(d)} que jogaste`} depois desta cópia` : d < 0 ? 'fica a da cópia, que está mais à frente, e a que tens aqui desaparece' : 'perdes o que mudaste nela depois desta cópia';
  return `<div class="notice red"><div><p><b>Já tens esta carreira:</b> «${esc(e.name)}», ${esc(when(e))}.</p><p>Se a <b>substituíres</b>, ${lost}. Não dá para desfazer.</p><p>Se <b>guardares as duas</b>, não perdes nada: a cópia fica à parte, com outro nome.</p>${e.live ? '<p>Agora não a podes substituir: a jornada dela está a decorrer.</p>' : ''}</div></div>`;
}
function confirmCopy(c) {
  const row = (k, v) => `<dt>${k}</dt><dd>${esc(v)}</dd>`;
  const buttons = c.exists ? `<button class="btn danger" data-act="backup-yes" data-as="replace" ${c.exists.live ? 'disabled' : ''}>Substituir</button><button class="btn primary" data-act="backup-yes" data-as="both">Guardar as duas</button>` : '<button class="btn primary" data-act="backup-yes" data-as="new">Carregar carreira</button>';
  modal('Carregar cópia', `<dl class="kv copy-info">${row('Carreira', c.career)}${row('Treinador', [c.coach, ...c.others].join(', '))}${row('Clube', c.club ? `${c.club} (${c.div}.ª Divisão)` : 'ainda sem clube')}${row('Época', season(c))}${row('Jornada', `${c.round + 1} de 24`)}${row('Cópia guardada em', c.savedAt ? `${day(c.savedAt)}, ${new Date(c.savedAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}` : 'data desconhecida')}</dl>
    ${c.exists ? lossText(c) : '<p class="muted">Entra como uma carreira à parte. As que já tens ficam como estão.</p>'}
    <div class="row end copy-choice"><button class="btn ghost" data-act="backup-close">Cancelar</button>${buttons}</div>`, { onClose: () => { copy = null; } });
}
actions['backup-yes'] = async el => {
  if (!copy) return;
  const { text } = copy, as = el.dataset.as;
  document.querySelectorAll('.copy-choice button').forEach(b => { b.disabled = true; });
  try {
    const r = await send('load?as=' + encodeURIComponent(as), text);
    mark(r.id, { n: total(r), at: r.savedAt || Date.now(), hush: undefined }); keepStorage(); skipTour(r);
    closeModal();
    await loadWorlds(); emit('menu', 'solo');
    toast(r.stored ? `Carreira carregada: ${r.name}.` : `Carreira carregada: ${r.name}. Atenção: este navegador não guarda dados, por isso perde-se quando fechares a página.`, r.stored ? '' : 'err');
  } catch (e) { refuse(e.message); }
};
