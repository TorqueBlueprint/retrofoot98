/* Tutorial guiado: mostra, ecrã a ecrã, tudo o que o treinador pode fazer.
 * Está dividido em partes; pode saltar-se por completo, por partes antes de começar ou a meio. */
import { S, esc, actions } from './core.js';

const KEY = 'rf14-tutorial';
const nav = k => `.sidenav [data-screen="${k}"], .mobile-nav [data-screen="${k}"]`;

export const PARTS = [
  { key: 'base', title: 'O essencial', steps: [
    { screen: 'inicio', target: '.club-id', title: 'O teu clube', text: 'Aqui em cima tens sempre o clube, a divisão, a época e a jornada em que vais.' },
    { screen: 'inicio', target: '.balance', title: 'O saldo', text: 'O dinheiro do clube. Os salários saem a cada jornada; as receitas vêm da bilheteira, dos patrocínios e das vendas. Com saldo negativo a direção fica nervosa.' },
    { screen: 'inicio', target: '.continue', title: 'Continuar', text: 'Quando a equipa estiver pronta, carrega aqui para jogar a jornada. Com amigos no mesmo PC, este botão passa a vez ao seguinte.' },
    { screen: 'inicio', target: '.sidenav', title: 'O menu', text: 'Todos os ecrãs do jogo estão aqui, por grupos: o clube, a equipa, o mercado, as competições e o mundo. Vamos ver cada um.' },
    { screen: 'inicio', target: '#screen', title: 'Início', text: 'O resumo da semana: o próximo jogo, a posição na tabela, as propostas que tens por responder e as últimas notícias.' }
  ] },
  { key: 'clube', title: 'O clube', steps: [
    { screen: 'carreira', target: nav('carreira'), title: 'Carreira', text: 'A tua reputação de treinador. As vitórias fazem-na subir e trazem convites de clubes maiores; as derrotas fazem-na descer. No modo Carreira, se cair demasiado, és despedido.' },
    { screen: 'financas', target: nav('financas'), title: 'Finanças', text: 'Receitas, despesas e o extrato jornada a jornada. Aqui mexes no preço dos bilhetes, aumentas o estádio e escolhes patrocinadores.' },
    { screen: 'staff', target: nav('staff'), title: 'Staff', text: 'Contrata treinador adjunto, médico, preparador físico e outros. Cada nível ajuda a equipa, mas custa um salário por jornada.' },
    { screen: 'formacao', target: nav('formacao'), title: 'Formação e olheiros', text: 'A escola de formação dá-te jovens no início de cada época. Os olheiros fazem relatórios sobre jogadores de outros clubes, para saberes quanto valem antes de comprar.' }
  ] },
  { key: 'equipa', title: 'A equipa', steps: [
    { screen: 'plantel', target: nav('plantel'), title: 'Plantel e onze', text: 'Todos os teus jogadores, com força, forma, condição física, contrato e salário. Escolhe aqui o onze titular e os suplentes, e renova contratos.' },
    { screen: 'tatica', target: nav('tatica'), title: 'Tática', text: 'A formação, a mentalidade, a intensidade, o ritmo, a linha defensiva, o tipo de passe e a largura. Também escolhes o capitão e os marcadores de bolas paradas.' },
    { screen: 'treino', target: nav('treino'), title: 'Treino', text: 'Define o que a equipa treina entre jornadas. Treino forte melhora os jogadores, mas cansa e aumenta o risco de lesões.' }
  ] },
  { key: 'mercado', title: 'O mercado', steps: [
    { screen: 'mercado', target: nav('mercado'), title: 'Procurar jogadores', text: 'Pesquisa jogadores de todos os clubes por posição, idade, força e preço, e faz propostas. Os clubes pedem caro pelos titulares.' },
    { screen: 'negociacoes', target: nav('negociacoes'), title: 'Negociações', text: 'As propostas em curso, feitas por ti e para ti. Podes aceitar, recusar ou fazer uma contraproposta. Se esticares demasiado a corda, o outro clube perde a paciência.' },
    { screen: 'livres', target: nav('livres'), title: 'Agentes livres', text: 'Jogadores sem clube. Não custam transferência, só o salário que pedem.' },
    { screen: 'leiloes', target: nav('leiloes'), title: 'Leilões e cláusulas', text: 'Licita por jogadores em leilão ou paga a cláusula de rescisão para levar um jogador sem negociar.' },
    { screen: 'vender', target: nav('vender'), title: 'Vender jogadores', text: 'Põe jogadores à venda, por empréstimo ou em leilão. Os clubes da IA fazem propostas. Atenção às janelas de transferências: fora delas o mercado fecha.' }
  ] },
  { key: 'comps', title: 'As competições', steps: [
    { screen: 'classificacao', target: nav('classificacao'), title: 'Classificações', text: 'As tabelas das quatro divisões. Os primeiros sobem e os últimos descem no fim da época.' },
    { screen: 'jornada', target: nav('jornada'), title: 'Jornada e resultados', text: 'O calendário, os resultados de cada jornada e as estatísticas dos jogos.' },
    { screen: 'tacas', target: nav('tacas'), title: 'Taças', text: 'As taças a eliminar. Um empate decide-se nos penáltis.' },
    { screen: 'honra', target: nav('honra'), title: 'Quadro de honra', text: 'Os campeões de cada época, os teus troféus e as conquistas que vais desbloqueando.' }
  ] },
  { key: 'mundo', title: 'O mundo', steps: [
    { screen: 'noticias', target: nav('noticias'), title: 'Notícias', text: 'Tudo o que acontece: transferências, despedimentos, lesões, recordes.' },
    { screen: 'opcoes', target: nav('opcoes'), title: 'Opções', text: 'A velocidade dos jogos, 3D ou 2D, as janelas de transferências e os amigos que jogam neste PC. Também podes repetir este tutorial aqui.' },
    { screen: 'inicio', target: '.continue', title: 'Pronto!', text: 'Já conheces o essencial. Quando quiseres, carrega em Continuar para jogar a primeira jornada. No primeiro jogo ao vivo mostro-te os comandos do estádio.' }
  ] },
  { key: 'live', title: 'O jogo ao vivo', live: true, steps: [
    { target: '.stage', title: 'O estádio', text: 'O teu jogo em 3D. Os outros resultados da jornada aparecem por baixo, ao vivo.' },
    { target: '.speed', title: 'Velocidade', text: 'Arrasta para acelerar ou abrandar o jogo, a qualquer momento.' },
    { target: '#camSeg', title: 'Câmaras', text: 'TV, Alto, Baliza e Perto. Os remates e as defesas aparecem em câmara lenta.' },
    { target: '[data-act="radar"]', title: 'Radar', text: 'Mostra ou esconde o radar com a posição de todos os jogadores.' },
    { target: '.tac-toggle', title: 'Tática rápida', text: 'Muda a tática sem sair do estádio: mais ataque, mais defesa ou pressão alta.' },
    { target: '#controls', title: 'Banco do treinador', text: 'Os ajustes táticos ao pormenor e as substituições: até três por jogo. Ao intervalo tens mais tempo para mexer na equipa.' }
  ] }
];

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } }
function save(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* sem armazenamento */ } }
const state = () => load() || { asked: false, parts: [], done: [] };

let run = null; // { part, step }
let box = null;

function partsToRun(live) {
  const st = state();
  return PARTS.filter(p => !!p.live === live && st.parts.includes(p.key) && !st.done.includes(p.key));
}
function markDone(key) { const st = state(); if (!st.done.includes(key)) st.done.push(key); save(st); }

// ---------------------------------------------------------------- drawing
function ensureBox() {
  if (box && document.body.contains(box)) return box;
  box = document.createElement('div');
  box.className = 'tour';
  box.innerHTML = '<div class="tour-hole"></div><div class="tour-card" role="dialog" aria-live="polite"></div>';
  document.body.appendChild(box);
  return box;
}
function close() { run = null; box?.remove(); box = null; window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); }

function place() {
  if (!run || !box) return;
  const step = PARTS[run.part].steps[run.step];
  const hole = box.querySelector('.tour-hole'), card = box.querySelector('.tour-card');
  const el = step.target && [...document.querySelectorAll(step.target)].find(e => e.offsetParent !== null);
  const vw = innerWidth, vh = innerHeight;
  if (el) {
    const r = el.getBoundingClientRect(), pad = 6;
    Object.assign(hole.style, { display: 'block', left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: Math.min(r.height + pad * 2, vh) + 'px' });
    const cw = Math.min(360, vw - 24), ch = card.offsetHeight || 200;
    let x = r.right + 16, y = r.top;
    if (x + cw > vw - 12) { x = Math.min(Math.max(12, r.left), vw - cw - 12); y = r.bottom + 14; }
    if (y + ch > vh - 12) y = Math.max(12, r.top - ch - 14);
    if (y < 12) y = 12;
    Object.assign(card.style, { left: x + 'px', top: y + 'px', width: cw + 'px', transform: 'none' });
  } else {
    hole.style.display = 'none';
    Object.assign(card.style, { left: '50%', top: '50%', width: Math.min(380, vw - 24) + 'px', transform: 'translate(-50%,-50%)' });
  }
}

function show(dir = 1) {
  const part = PARTS[run.part];
  // no jogo ao vivo alguns comandos só existem no 3D: salta os que não estão no ecrã
  while (part.live && part.steps[run.step]?.target && !document.querySelector(part.steps[run.step].target)) {
    run.step += dir;
    if (run.step < 0) { run.step = 0; dir = 1; }
    if (run.step >= part.steps.length) { markDone(part.key); return nextPart(true); }
  }
  const step = part.steps[run.step];
  if (step.screen && S.screen !== step.screen && S.world) actions.go?.({ dataset: { screen: step.screen } });
  const queue = partsToRun(!!part.live), pos = queue.findIndex(p => p.key === part.key);
  const b = ensureBox(), card = b.querySelector('.tour-card');
  const last = run.step === part.steps.length - 1;
  card.innerHTML = `<small class="tour-where">${esc(part.title)} · ${run.step + 1} de ${part.steps.length}${queue.length > 1 ? ` · parte ${pos + 1} de ${queue.length}` : ''}</small>
    <h3>${esc(step.title)}</h3><p>${esc(step.text)}</p>
    <div class="tour-actions">
      <button class="btn small ghost" data-tour="prev" ${run.step === 0 ? 'disabled' : ''}>Anterior</button>
      <button class="btn small primary" data-tour="next">${last ? (queue.length > pos + 1 ? 'Próxima parte' : 'Terminar') : 'Seguinte'}</button>
    </div>
    <div class="tour-skip">${!last ? '<button class="linkish" data-tour="skip-part">Saltar esta parte</button>' : ''}<button class="linkish" data-tour="skip-all">Sair do tutorial</button></div>`;
  requestAnimationFrame(() => { const el = step.target && document.querySelector(step.target); el?.scrollIntoView?.({ block: 'nearest' }); place(); });
  card.querySelector('[data-tour="next"]').focus({ preventScroll: true });
}

function nextPart(live) {
  const q = partsToRun(live);
  if (!q.length) return close();
  run = { part: PARTS.indexOf(q[0]), step: 0 };
  show();
}
function start(live) {
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  nextPart(live);
}

document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-tour]'); if (!b || !run) return;
  const part = PARTS[run.part], live = !!part.live;
  const a = b.dataset.tour;
  if (a === 'prev' && run.step > 0) { run.step--; show(-1); }
  else if (a === 'next') { if (run.step < part.steps.length - 1) { run.step++; show(); } else { markDone(part.key); nextPart(live); } }
  else if (a === 'skip-part') { markDone(part.key); nextPart(live); }
  else if (a === 'skip-all') { const st = state(); st.done = PARTS.map(p => p.key); save(st); close(); }
});
document.addEventListener('keydown', ev => {
  if (!run) return;
  if (ev.key === 'Escape') box?.querySelector('[data-tour="skip-all"]')?.click();
  else if (ev.key === 'ArrowRight') box?.querySelector('[data-tour="next"]')?.click();
  else if (ev.key === 'ArrowLeft') box?.querySelector('[data-tour="prev"]')?.click();
});

// ---------------------------------------------------------------- the first question: all, some parts or none
function ask() {
  const b = ensureBox(), card = b.querySelector('.tour-card');
  b.querySelector('.tour-hole').style.display = 'none';
  card.innerHTML = `<h3>Queres um tutorial?</h3><p>Mostro-te tudo o que podes fazer no jogo, ecrã a ecrã. Escolhe as partes que queres ver. Podes saltar qualquer parte a meio.</p>
    <div class="tour-parts">${PARTS.map(p => `<label class="check"><input type="checkbox" value="${p.key}" checked> ${esc(p.title)}${p.live ? ' <small class="muted">(no primeiro jogo)</small>' : ''}</label>`).join('')}</div>
    <div class="tour-actions"><button class="btn small ghost" data-ask="no">Saltar tutorial</button><button class="btn small primary" data-ask="yes">Começar</button></div>`;
  Object.assign(card.style, { left: '50%', top: '50%', width: Math.min(400, innerWidth - 24) + 'px', transform: 'translate(-50%,-50%)' });
  card.querySelector('[data-ask="yes"]').focus();
  card.onclick = ev => {
    const a = ev.target.closest('[data-ask]')?.dataset.ask; if (!a) return;
    const parts = a === 'yes' ? [...card.querySelectorAll('input:checked')].map(i => i.value) : [];
    card.onclick = null;
    save({ asked: true, parts, done: [] });
    box.remove(); box = null;
    if (parts.length) start(false);
  };
}

/** Chamado depois de cada ecrã ser desenhado. */
export function tutorialCheck() {
  if (run || !S.world) return;
  if (box && document.body.contains(box)) return; // a pergunta está aberta
  const mine = S.world.members?.some(m => m.clubId && (m.userId === S.user?.id || m.owner === S.user?.id));
  if (!mine) return;
  const st = state();
  if (!st.asked) { if (S.screen === 'inicio') setTimeout(() => { if (!run && !box) ask(); }, 400); return; }
  if (S.screen === 'jogo' && partsToRun(true).length) setTimeout(() => { if (!run && S.screen === 'jogo' && document.querySelector('.stage')) start(true); }, 1500);
}
actions['tutorial-restart'] = () => { localStorage.removeItem(KEY); close(); actions.go({ dataset: { screen: 'inicio' } }); };
