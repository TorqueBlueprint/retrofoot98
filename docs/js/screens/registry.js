/* Ecrãs do jogo: cada módulo regista os seus aqui. */
export const SCREENS = {};
export const NAV = [
  { title: 'O clube', items: ['clubes', 'inicio', 'carreira', 'financas', 'staff', 'formacao'] },
  { title: 'A equipa', items: ['plantel', 'tatica', 'treino'] },
  { title: 'Mercado', items: ['mercado', 'negociacoes', 'livres', 'leiloes', 'vender'] },
  { title: 'Competições', items: ['classificacao', 'jornada', 'tacas', 'honra'] },
  { title: 'Mundo', items: ['noticias', 'conversa', 'opcoes'] }
];
export function register(key, def) { SCREENS[key] = def; }
export const panel = (title, body, extra = '', flush = false) => `<section class="panel"><header><h3>${title}</h3>${extra ? `<div class="row">${extra}</div>` : ''}</header><div class="body ${flush ? 'flush' : ''}">${body}</div></section>`;
export const head = (title, text = '', right = '') => `<div class="page-head"><div><h1>${title}</h1>${text ? `<p>${text}</p>` : ''}</div>${right ? `<div class="row">${right}</div>` : ''}</div>`;
export const tabs = (screen, list, cur) => `<div class="tabs" role="tablist">${list.map(([k, l]) => `<button role="tab" class="${cur === k ? 'on' : ''}" data-act="tab" data-screen="${screen}" data-tab="${k}">${l}</button>`).join('')}</div>`;
export const empty = (title, text = '') => `<div class="empty"><b>${title}</b>${text}</div>`;
