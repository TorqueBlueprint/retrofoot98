/* Ecrãs do jogo: cada módulo regista os seus aqui. */
export const SCREENS = {};
export const NAV = [
  { title: 'O clube', short: 'Clube', icon: 'club', items: ['clubes', 'inicio', 'carreira', 'financas', 'staff', 'formacao'] },
  { title: 'A equipa', short: 'Equipa', icon: 'team', items: ['plantel', 'tatica', 'treino'] },
  { title: 'Mercado', short: 'Mercado', icon: 'market', items: ['mercado', 'negociacoes', 'livres', 'leiloes', 'vender'] },
  { title: 'Competições', short: 'Provas', icon: 'cup', items: ['classificacao', 'jornada', 'tacas', 'honra'] },
  { title: 'Mundo', short: 'Mundo', icon: 'world', items: ['noticias', 'conversa', 'opcoes'] }
];
export function register(key, def) { SCREENS[key] = def; }
export const panel = (title, body, extra = '', flush = false) => `<section class="panel"><header><h3>${title}</h3>${extra ? `<div class="row">${extra}</div>` : ''}</header><div class="body ${flush ? 'flush' : ''}">${body}</div></section>`;
export const head = (title, text = '', right = '') => `<div class="page-head"><div><h1>${title}</h1>${text ? `<p>${text}</p>` : ''}</div>${right ? `<div class="row">${right}</div>` : ''}</div>`;
export const tabs = (screen, list, cur) => `<div class="tabs" role="tablist">${list.map(([k, l]) => `<button role="tab" aria-selected="${cur === k}" class="${cur === k ? 'on' : ''}" data-act="tab" data-screen="${screen}" data-tab="${k}">${l}</button>`).join('')}</div>`;
export const empty = (title, text = '') => `<div class="empty"><b>${title}</b>${text}</div>`;
