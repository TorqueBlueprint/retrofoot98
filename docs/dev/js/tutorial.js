/* V21 · Primeiro dia guiado: cinco passos curtos (o que é o jogo, como corre uma jornada, onde está o essencial),
 * que se podem saltar a qualquer momento e rever em "Como jogar". Mais as dicas de uma linha nos ecrãs complexos.
 * Nunca prende o jogador: um clique fora do cartão fecha o tutorial. */
import { S, esc, actions, changes, emit, myClub, closeModal, toast } from './core.js?v=my0vwz6e';

const KEY = 'rf14-tutorial';
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
function save(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* no storage: the tour just shows again */ } }
// saves from before V21 ({ asked, parts, done: [] }) count as finished: those players already know the game
const finished = st => !!st.done || !!st.asked;

const WEEK = `<ol class="tour-week"><li><b>1 · Preparar</b><span>Escolhes o onze, a tática e o treino. Podes ir ao mercado.</span></li><li><b>2 · Jogar</b><span>Vês o jogo ao vivo e mexes na equipa a meio.</span></li><li><b>3 · Resultados</b><span>A tabela mexe, o dinheiro entra e sai. E volta ao início.</span></li></ol>`;
const STEPS = [
  { title: () => `Bem-vindo ao ${myClub()?.name || 'clube'}`, html: () => `<p>És o treinador. Tu decides quem joga, como joga e quem se compra; os jogadores fazem o resto em campo.</p><p>O objetivo: ganhar jogos, subir de divisão e fazer nome${S.world?.mode === 'career' ? ' — com maus resultados a direção despede-te' : ''}.</p>` },
  { title: () => 'Como corre uma jornada', html: () => `<p>O jogo anda jornada a jornada, sempre nestes três tempos:</p>${WEEK}` },
  { target: '.next-match, .prep-panel', title: () => 'Começa sempre pelo Início', html: () => '<p>Aqui está o próximo jogo e, por baixo, a lista do que convém ver antes: o onze, a tática, as lesões, o treino e o mercado. Cada linha leva-te ao sítio certo.</p>' },
  { target: '.sidenav, .tabbar', title: () => 'O menu tem seis secções', html: () => '<p><b>Equipa</b> é onde vais mais vezes (onze, tática, treino). <b>Mercado</b> para comprar e vender, <b>Clube</b> para o dinheiro e o staff, <b>Competições</b> para as tabelas. Dentro de cada secção, as páginas estão em separadores no topo.</p>' },
  { target: '.topbar .continue', title: () => 'Pronto? Joga a jornada', html: () => '<p>Este botão está sempre aqui em cima. Carrega nele quando a equipa estiver pronta.</p><p class="muted">Podes rever isto quando quiseres em <b>Como jogar</b>, no menu.</p>' }
];

let run = null; // { step }
let box = null;
const visible = el => el.getClientRects().length > 0; // offsetParent is null for fixed bars, so ask for boxes instead
const targetOf = step => step.target && [...document.querySelectorAll(step.target)].find(visible);

function ensureBox() {
  if (box && document.body.contains(box)) return box;
  box = document.createElement('div');
  box.className = 'tour';
  box.innerHTML = '<div class="tour-hole"></div><div class="tour-card" role="dialog" aria-live="polite" aria-label="Tutorial"></div>';
  document.body.appendChild(box);
  return box;
}
function close() {
  run = null; box?.remove(); box = null;
  window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true);
}
function finish(skipped) {
  save({ ...load(), done: true, step: 0 });
  close();
  if (skipped) toast('Tutorial fechado. Está sempre em "Como jogar", no menu.');
}

function place() {
  if (!run || !box) return;
  const hole = box.querySelector('.tour-hole'), card = box.querySelector('.tour-card');
  const el = targetOf(STEPS[run.step]);
  const vw = innerWidth, vh = innerHeight, cw = Math.min(400, vw - 24);
  if (!el) {
    hole.style.display = 'none';
    Object.assign(card.style, { left: '50%', top: '50%', width: cw + 'px', transform: 'translate(-50%,-50%)' });
    return;
  }
  const r = el.getBoundingClientRect(), pad = 6, ch = card.offsetHeight || 220;
  const top = Math.max(0, r.top - pad), bottom = Math.min(vh, r.bottom + pad);
  Object.assign(hole.style, { display: 'block', left: r.left - pad + 'px', top: top + 'px', width: r.width + pad * 2 + 'px', height: bottom - top + 'px' });
  // beside a tall target (the side menu), otherwise under it, otherwise over it
  // V22: on a phone the card goes to the half of the screen the target is not in, so it never covers what it points at
  if (vw < 640) {
    const below = (r.top + r.bottom) / 2 < vh / 2, room = below ? vh - bottom - 16 : top - 16;
    const py = room >= ch ? (below ? bottom + 10 : top - ch - 10) : below ? vh - ch - 10 : 10;
    Object.assign(card.style, { left: '12px', top: Math.max(8, py) + 'px', width: cw + 'px', transform: 'none' });
    return;
  }
  let x = r.right + 18, y = Math.max(12, r.top);
  if (x + cw > vw - 12) { x = Math.min(Math.max(12, r.left), vw - cw - 12); y = r.bottom + 16; }
  if (y + ch > vh - 12) y = r.top - ch - 16;
  if (y < 12) y = Math.max(12, vh - ch - 12);
  Object.assign(card.style, { left: x + 'px', top: y + 'px', width: cw + 'px', transform: 'none' });
}

function show() {
  const step = STEPS[run.step], n = STEPS.length, first = run.step === 0, last = run.step === n - 1;
  save({ ...load(), step: run.step });
  if (S.world && S.screen !== 'inicio' && myClub()) actions.go?.({ dataset: { screen: 'inicio' } });
  const card = ensureBox().querySelector('.tour-card');
  card.innerHTML = `<div class="tour-top"><span class="tour-dots" aria-hidden="true">${STEPS.map((_, i) => `<i class="${i === run.step ? 'on' : i < run.step ? 'past' : ''}"></i>`).join('')}</span><small class="tour-where">Passo ${run.step + 1} de ${n}</small></div>
    <h3>${esc(step.title())}</h3>${step.html()}
    <div class="tour-actions">
      ${first ? '<button class="btn small ghost" data-tour="skip-all">Saltar tutorial</button>' : '<button class="btn small ghost" data-tour="prev">Anterior</button>'}
      <button class="btn small primary" data-tour="next">${last ? 'Vamos a isso' : first ? 'Mostra-me' : 'Seguinte'}</button>
    </div>
    ${first || last ? '' : '<div class="tour-skip"><button class="linkish" data-tour="skip-all">Sair do tutorial</button></div>'}`;
  place();
  requestAnimationFrame(() => { targetOf(step)?.scrollIntoView?.({ block: 'nearest' }); place(); });
  card.querySelector('[data-tour="next"]').focus({ preventScroll: true });
}
function start(step = 0) {
  run = { step: Math.max(0, Math.min(STEPS.length - 1, step)) };
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  show();
}

document.addEventListener('click', ev => {
  if (!run) return;
  const b = ev.target.closest('[data-tour]');
  // a click anywhere else means the player wants to get on with the game
  if (!b) { if (!ev.target.closest('.tour-card')) finish(false); return; }
  const a = b.dataset.tour;
  if (a === 'prev' && run.step > 0) { run.step--; show(); }
  else if (a === 'next') { if (run.step < STEPS.length - 1) { run.step++; show(); } else finish(false); }
  else if (a === 'skip-all') finish(true);
}, true);
document.addEventListener('keydown', ev => {
  if (!run) return;
  if (ev.key === 'Escape') finish(true);
  else if (ev.key === 'ArrowRight') box?.querySelector('[data-tour="next"]')?.click();
  else if (ev.key === 'ArrowLeft') box?.querySelector('[data-tour="prev"]')?.click();
});

/** Called after every screen is drawn: the first time a coach reaches the home screen the tour opens (or picks up where it stopped). */
export function tutorialCheck() {
  if (run || !S.world || S.screen !== 'inicio' || S.world.stage === 'live' || !myClub()) return;
  const st = load();
  if (finished(st)) return;
  setTimeout(() => { if (!run && S.screen === 'inicio' && document.querySelector('.shell') && !finished(load())) start(load().step || 0); }, 400);
}
actions['tutorial-restart'] = () => {
  closeModal(); close();
  save({ ...load(), done: false, asked: false, step: 0 });
  if (S.screen !== 'inicio') actions.go({ dataset: { screen: 'inicio' } });
  setTimeout(() => { if (!run) start(0); }, 300);
};

// ---------------------------------------------------------------- "Como jogar" (side menu)
export function helpHTML() {
  return `<div class="help"><p class="lead">És o treinador: preparas a equipa, vês o jogo e geres o clube, jornada a jornada.</p>${WEEK}
    <h4>Onde está cada coisa</h4>
    <dl class="help-map"><dt>Início</dt><dd>O próximo jogo e a lista do que falta ver antes de jogar.</dd>
      <dt>Equipa</dt><dd>O onze e a tática, o relatório do adversário, o plantel (lesões, contratos) e o treino.</dd>
      <dt>Mercado</dt><dd>Procurar jogadores, negociar, agentes livres, leilões e vendas.</dd>
      <dt>Clube</dt><dd>Finanças e estádio, staff, formação e olheiros, e a tua carreira.</dd>
      <dt>Competições</dt><dd>Classificações, resultados, taças e o quadro de honra.</dd>
      <dt>Mundo</dt><dd>Notícias, conversa e as opções (3D ou 2D, velocidade, amigos neste PC).</dd></dl>
    <p class="muted">O botão âmbar <b>Continuar</b>, em cima à direita, joga a jornada. O dinheiro é em contos (a moeda de 1998).</p>
    <div class="row end"><button class="btn ghost" data-act="hints-reset">Voltar a mostrar as dicas</button><button class="btn primary" data-act="tutorial-restart">Rever o tutorial</button></div></div>`;
}

// ---------------------------------------------------------------- one-line tips on the complex screens
const HINTS = {
  tatica: 'Sem tempo? <b>Melhor onze</b> escolhe os titulares por ti. Para trocar dois jogadores, toca num e depois no outro. Nada conta enquanto não carregares em <b>Guardar</b>.',
  plantel: 'Toca no nome de um jogador para ver a ficha completa. A condição física baixa com os jogos e os treinos fortes; um jogador cansado rende menos.',
  treino: 'Há um treino por jornada. Intensidade alta dá mais evolução, mas a equipa chega mais cansada ao jogo.',
  mercado: 'Os valores são estimativas dos olheiros. Abre um jogador para lhe fazer uma proposta; a resposta do clube aparece em <b>Negociações</b>.',
  negociacoes: 'Cada proposta pode ser aceite, recusada ou devolvida com outro valor. Quem estica demasiado a corda fica sem negócio.',
  financas: 'Os salários saem todas as jornadas e a bilheteira só entra nos jogos em casa. Com saldo negativo pagas juros e a direção perde a paciência.',
  jogo: 'Por baixo do campo mudas a velocidade e a câmara. <b>Tática</b>, sobre o relvado, mexe na equipa a meio do jogo; as substituições estão no separador da tua equipa.'
};
const HKEY = 'rf14-hints';
function hintState() { try { return JSON.parse(localStorage.getItem(HKEY)) || {}; } catch { return {}; } }
/** The tip of a screen, or '' when it has none, was closed, or tips are switched off. Text is ours (no world data), so it goes in as HTML. */
export function hintHTML(screen) {
  const st = hintState();
  if (!HINTS[screen] || st.off || st[screen]) return '';
  return `<p class="hint" data-hint="${screen}"><b>Dica</b><span>${HINTS[screen]}</span><button data-act="hint-x" data-hint="${screen}" aria-label="Esconder esta dica" title="Esconder esta dica">×</button></p>`;
}
export const hintsOn = () => !hintState().off;
actions['hint-x'] = el => { const st = hintState(); st[el.dataset.hint] = 1; try { localStorage.setItem(HKEY, JSON.stringify(st)); } catch { /* ignore */ } el.closest('.hint')?.remove(); };
actions['hints-reset'] = () => { try { localStorage.removeItem(HKEY); } catch { /* ignore */ } closeModal(); emit('rerender'); toast('As dicas voltam a aparecer nos ecrãs.'); };
changes.hints = el => { const st = hintState(); if (el.checked) delete st.off; else st.off = 1; try { localStorage.setItem(HKEY, JSON.stringify(st)); } catch { /* ignore */ } };
