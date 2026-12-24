/* Ecrãs do jogo: cada módulo regista os seus aqui. */
import { S } from '../core.js?v=my0vwz6e';
export const SCREENS = {};
// V21: six calm sections in the side menu; the pages of each one are tabs at the top of the content.
// `sub` says what is inside (for newcomers), `tabs` renames a page in the tab strip, `also` lights the section for pages outside the menu.
export const NAV = [
  { title: 'Início', short: 'Início', icon: 'home', sub: 'Próximo jogo e o que fazer', items: ['clubes', 'inicio'], also: ['resumo'] },
  { title: 'Equipa', short: 'Equipa', icon: 'team', sub: 'Onze, tática e treino', items: ['tatica', 'adversario', 'plantel', 'treino'], tabs: { tatica: 'Onze e tática' } },
  { title: 'Mercado', short: 'Mercado', icon: 'market', sub: 'Comprar e vender', items: ['mercado', 'negociacoes', 'livres', 'leiloes', 'vender'] },
  { title: 'Clube', short: 'Clube', icon: 'club', sub: 'Dinheiro, staff e carreira', items: ['financas', 'staff', 'formacao', 'carreira'] },
  { title: 'Competições', short: 'Provas', icon: 'cup', sub: 'Tabelas, jogos e taças', items: ['classificacao', 'jornada', 'tacas', 'honra'] },
  { title: 'Mundo', short: 'Mais', icon: 'world', sub: 'Notícias e opções', items: ['noticias', 'conversa', 'opcoes'] }
];
export function register(key, def) { SCREENS[key] = def; }
export const panel = (title, body, extra = '', flush = false) => `<section class="panel"><header><h3>${title}</h3>${extra ? `<div class="row">${extra}</div>` : ''}</header><div class="body ${flush ? 'flush' : ''}">${body}</div></section>`;
export const head = (title, text = '', right = '') => `<div class="page-head"><div><h1>${title}</h1>${text ? `<p>${text}</p>` : ''}</div>${right ? `<div class="row">${right}</div>` : ''}</div>`;
export const tabs = (screen, list, cur) => `<div class="tabs" role="tablist">${list.map(([k, l]) => `<button role="tab" aria-selected="${cur === k}" class="${cur === k ? 'on' : ''}" data-act="tab" data-screen="${screen}" data-tab="${k}">${l}</button>`).join('')}</div>`;
export const empty = (title, text = '') => `<div class="empty"><b>${title}</b>${text}</div>`;

// V21: which pages the coach opened in this round (the home checklist shows it); kept per world in this browser
const SEEN_KEY = 'rf14-seen';
const roundKey = () => `${S.world?.id}:${S.world?.season}:${S.world?.roundsPlayed}:${S.world?.actingAs || ''}`;
function seenNow() { try { const v = JSON.parse(localStorage.getItem(SEEN_KEY)); return v && v.k === roundKey() ? v : { k: roundKey(), s: [] }; } catch { return { k: roundKey(), s: [] }; } }
export function markSeen(screen) { const v = seenNow(); if (v.s.includes(screen)) return; v.s.push(screen); try { localStorage.setItem(SEEN_KEY, JSON.stringify(v)); } catch { /* private mode */ } }
export const seenThisRound = screen => seenNow().s.includes(screen);
