/* V25 · Relatório do adversário: quem é, como joga, quem falta e o que fazer contra ele. O servidor escreve o relatório
   (server/scouting.js) só com o que já se viu em jogos passados; aqui só se desenha. */
import { S, esc, actions, emit, on, run, post, toast, myClub, club, clubName, ownerOf, ext, locked, crest, posChip } from '../core.js?v=my0vwz6e';
import { register, panel, head, empty } from './registry.js?v=my0vwz6e';

const RES = { V: 'Vitória', E: 'Empate', D: 'Derrota' };
const lc = v => String(v || '').toLowerCase();
export const report = () => ext().opponent || null;
const rangeText = r => r[0] === r[1] ? String(r[0]) : `${r[0]}–${r[1]}`;
// short name on the pitch; with the first initial when two of them share the surname
function boardName(r, p) { const parts = String(p.name).split(' '), sur = parts.at(-1); return parts.length > 1 && r.eleven.some(q => q.id !== p.id && String(q.name).split(' ').at(-1) === sur) ? `${parts[0][0]}. ${sur}` : sur; }
const formChips = r => r.form.length ? `<div class="forms" role="img" aria-label="Últimos jogos: ${r.form.map(f => RES[f.res]).join(', ')}">${r.form.map(f => `<span class="fr fr-${f.res}" title="${RES[f.res]}${f.opp ? ` ${f.gf}–${f.ga} ${f.home ? 'em casa' : 'fora'} com o ${esc(clubName(f.opp))}${f.cup ? ' (taça)' : ''}` : ''}">${f.res}</span>`).join('')}</div>` : '<b>—</b>';
const styleLine = r => { const s = r.style, w = []; if (r.formation) w.push(r.formation); if (s.m) w.push(`mentalidade ${lc(s.m.v)}`); if (s.i) w.push(`intensidade ${lc(s.i.v)}`); return w.join(' · '); };

// ---------------------------------------------------------------- suggestions: apply and go back
// One suggestion = the settings it changes. What was there before is kept in this browser for the round, so "Voltar atrás"
// still works after leaving the page.
const LABEL = { m: 'Mentalidade', i: 'Intensidade', line: 'Linha defensiva', tempo: 'Ritmo', width: 'Largura', pass: 'Passe', mark: 'Marcação individual' };
const DEF = { m: 'Normal', i: 'Normal', line: 'Normal', tempo: 'Normal', width: 'Normal', pass: 'Misto' };
const KEY = 'rf25-opp-undo';
const roundKey = () => `${S.world?.id}:${S.world?.season}:${S.world?.roundsPlayed}:${S.world?.ext?.cupQueue?.[0] || ''}:${S.world?.actingAs || ''}:${myClub()?.id || ''}`;
let undoMem = null;
function undoStore() { if (undoMem?.k === roundKey()) return undoMem; let v = null; try { v = JSON.parse(localStorage.getItem(KEY)); } catch { /* private mode */ } return undoMem = v && v.k === roundKey() && v.t ? v : { k: roundKey(), t: {} }; }
function keepUndo(v) { undoMem = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode: kept while the page is open */ } }
const current = (t, k) => k === 'm' ? t.mentality || DEF.m : k === 'i' ? t.intensity || DEF.i : t.tactics?.[k] || DEF[k];
const isOn = (t, tip) => Object.entries(tip.set).every(([k, v]) => current(t, k) === v);

/** Writes the settings into the saved tactic, and into the editor's draft when there are changes there still to be saved. */
async function change(t, set, msg) {
  const tac = { ...(t.tactics || {}) }; let mentality = t.mentality || 'Normal', intensity = t.intensity || 'Normal';
  for (const [k, v] of Object.entries(set)) { if (k === 'm') mentality = v; else if (k === 'i') intensity = v; else tac[k] = v; }
  const sq = S.drafts.squad, d = S.drafts.tac;
  const r = await run(() => post('tactics', { formation: t.formation, mentality, intensity, lineup: t.lineup, tactics: tac }), msg);
  if (!r) return false;
  if (sq && sq.teamId === t.id) { if (!sq.dirty) S.drafts.squad = null; else { if ('m' in set) sq.mentality = set.m; if ('i' in set) sq.intensity = set.i; } }
  if (d && d.teamId === t.id) { if (!d.dirty) S.drafts.tac = null; else for (const [k, v] of Object.entries(set)) if (k !== 'm' && k !== 'i') d.tactics[k] = v; }
  return true;
}
// the button pressed is replaced by the other one: keep the keyboard on the same suggestion
function keepFocus(id) { const off = on('world', () => { off(); setTimeout(() => [...document.querySelectorAll('.opp-tip button')].find(b => b.dataset.id === id)?.focus({ preventScroll: true }), 0); }); return off; }
actions['opp-apply'] = async el => {
  const t = myClub(), tip = report()?.tips.find(x => x.id === el.dataset.id); if (!t || !tip || locked()) return;
  const prev = Object.fromEntries(Object.keys(tip.set).map(k => [k, current(t, k)]));
  el.disabled = true; const off = keepFocus(tip.id);
  if (await change(t, tip.set, `Feito e guardado: ${lc(tip.title)}. Podes voltar atrás quando quiseres.`)) { const u = undoStore(); u.t[tip.id] = prev; keepUndo(u); } else off();
  emit('rerender');
};
actions['opp-undo'] = async el => {
  const t = myClub(), u = undoStore(), prev = u.t[el.dataset.id]; if (!t || !prev || locked()) return;
  el.disabled = true; const off = keepFocus(el.dataset.id);
  if (await change(t, prev, 'Voltaste à tática que tinhas.')) { delete u.t[el.dataset.id]; keepUndo(u); } else off();
  emit('rerender');
};
function tipHTML(t, tip) {
  const on = isOn(t, tip), prev = undoStore().t[tip.id], lock = locked() ? 'disabled' : '';
  const what = Object.entries(tip.set).map(([k, v]) => { const from = on ? prev?.[k] : current(t, k); return `<span>${LABEL[k]}: ${from && from !== v ? `${esc(from)} <i aria-hidden="true">→</i><span class="sr"> passa a</span> ` : ''}<b>${esc(v)}</b></span>`; }).join('');
  const btn = !on ? `<button class="btn small primary" data-act="opp-apply" data-id="${esc(tip.id)}" ${lock}>Aplicar</button>`
    : prev ? `<span class="tag turf">✓ aplicada</span><button class="btn small" data-act="opp-undo" data-id="${esc(tip.id)}" ${lock}>Voltar atrás</button>` : '<span class="tag turf">✓ já jogas assim</span>';
  return `<li class="opp-tip ${on ? 'on' : ''}"><div><b class="ot-title">${esc(tip.title)}</b><p>${esc(tip.why)}</p><small class="ot-what">${what}</small></div><div class="ot-btn">${btn}</div></li>`;
}
function tipsHTML(t, r) {
  if (!r.tips.length) return `<p class="muted" style="margin:0">${r.basis === 'none' ? 'Ainda não há nada visto desta equipa, por isso não há conselhos. Joga o teu jogo.' : 'Nada que se destaque: mantém a tua tática e aposta no melhor onze.'}</p>`;
  return `<ul class="opp-tips">${r.tips.map(x => tipHTML(t, x)).join('')}</ul>${locked() ? '<p class="muted" style="margin:10px 0 0">Estás pronto para a jornada: para mudar a tática, volta primeiro a preparar.</p>' : ''}`;
}

// ---------------------------------------------------------------- pieces of the report
const LANES = { 1: [50], 2: [32, 68], 3: [26, 50, 74], 4: [14, 38, 62, 86], 5: [12, 31, 50, 69, 88] };
function pitchHTML(r) {
  const rows = { G: [], D: [], M: [], A: [] }; for (const p of r.eleven) rows[p.pos]?.push(p);
  const spots = [], put = (list, y) => list.forEach((p, i) => spots.push({ p, x: (LANES[list.length] || LANES[5])[i] ?? 50, y: y + (list.length >= 4 && (i === 0 || i === list.length - 1) ? -2 : 0) }));
  put(rows.G, 90); put(rows.D, 72);
  if (r.formation === '4-2-3-1' && rows.M.length === 5) { put(rows.M.slice(0, 2), 56); put(rows.M.slice(2), 38); } else put(rows.M, 48);
  put(rows.A, 22);
  const star = new Set(r.danger.map(d => d.id));
  return `<div class="pitch-board opp-pitch" role="group" aria-label="Onze provável do adversário"><div class="box top"></div><div class="box bottom"></div><div class="circle"></div>${spots.map(({ p, x, y }) => `<button class="dot ${p.pos} ${star.has(p.id) ? 'star' : ''}" style="left:${x}%;top:${y}%" data-act="player" data-id="${esc(p.id)}" title="${esc(p.name)} · força ${rangeText(p.skill)}${star.has(p.id) ? ' · jogador perigoso' : ''}"><i>${Math.round((p.skill[0] + p.skill[1]) / 2)}</i><span>${esc(boardName(r, p))}</span></button>`).join('')}</div>`;
}
const SCALE = { m: ['Defender', 'Normal', 'Atacar'], i: ['Baixa', 'Normal', 'Alta'], line: ['Recuada', 'Normal', 'Subida'], tempo: ['Lento', 'Normal', 'Rápido'], width: ['Estreito', 'Normal', 'Largo'], pass: ['Curto', 'Misto', 'Direto'] };
const NEED = { width: 1, pass: 1, tempo: 2 };
function styleHTML(r) {
  return `<dl class="opp-style">${Object.keys(SCALE).map(k => {
    const s = r.style[k], at = s ? SCALE[k].indexOf(s.v) : -1;
    const val = s ? `<span class="os-bar" aria-hidden="true">${[0, 1, 2].map(i => `<i class="${i === at ? 'on' : ''}"></i>`).join('')}</span><b>${esc(s.v)}</b>${r.matches > 1 ? `<small>${s.n} de ${r.matches}</small>` : ''}` : `<span class="muted">${r.basis === 'none' ? 'ainda não se viu' : `só com analista de nível ${NEED[k]}`}</span>`;
    return `<div><dt>${LABEL[k]}</dt><dd>${val}</dd></div>`;
  }).join('')}</dl>`;
}
const EDGE = { them: ['red', 'vantagem deles'], us: ['green', 'vantagem tua'], even: ['muted', 'equilibrado'] };
const sectorsHTML = r => `<div class="opp-sec" role="table" aria-label="Força por setor"><div class="oh" role="row"><span role="columnheader">Setor</span><span role="columnheader">Eles</span><span role="columnheader">Tu</span><span role="columnheader"><span class="sr">Comparação</span></span></div>${r.sectors.map(s => `<div role="row"><span role="cell">${s.name}</span><b role="cell">${rangeText(s.them)}</b><b role="cell">${s.us}</b><span role="cell" class="${EDGE[s.edge][0]}">${EDGE[s.edge][1]}</span></div>`).join('')}</div>`;
const tallyText = o => o.p ? `<b>${o.w} V ${o.d} E ${o.l} D</b><small>${o.gf}–${o.ga} em golos</small>` : '<b>—</b><small>sem jogos</small>';
const basisText = r => (r.basis === 'seen' ? `Feito com ${r.matches === 1 ? 'o último jogo deles' : `os últimos ${r.matches} jogos deles`}${r.old ? ' (da época passada)' : ''}.` : r.basis === 'pre' ? 'Ainda não os vimos jogar esta época: isto é o que se sabe da pré-época.' : 'Ainda não se viu esta equipa jogar com este treinador: o onze é só um palpite.') +
  (r.level < 3 ? ` O teu analista tático está no nível ${r.level} de 3: com um melhor vês mais jogos, mais pormenores e números mais certos.` : ' O teu analista tático é do melhor que há: estes números são de confiança.');

/** The short version inside Início: enough to know who they are, and the way to the whole report. */
export function opponentCard() {
  const r = report(), o = r && club(r.oppId); if (!o) return '';
  const diff = r.sectors.filter(s => s.pos !== 'G' && s.edge === 'them').length - r.sectors.filter(s => s.pos !== 'G' && s.edge === 'us').length;
  const tip = r.tips[0];
  return panel(`O adversário · ${esc(o.name)}`, `<div class="opp-report"><div class="opp-grid">
    <div><span>Posição</span><b>${r.pos ? r.pos + '.º' : '—'}</b><small class="muted">${r.sameDiv ? (r.played ? `${r.pts} pts` : 'época por começar') : `${r.div}.ª Divisão`}</small></div>
    <div><span>Forma</span>${formChips(r)}</div>
    <div><span>Como jogam</span><b>${esc(r.formation || '—')}</b><small class="muted">${r.style.m ? `mentalidade ${esc(lc(r.style.m.v))}` : 'por ver'}</small></div>
    <div><span>Frente a frente</span><b>${diff > 0 ? 'Mais fortes' : diff < 0 ? 'Mais fracos' : 'Parecidos'}</b><small class="muted">${r.out.length ? `${r.out.length} de fora` : 'sem ausências'}</small></div>
  </div>${tip ? `<p class="opp-hint"><b>${esc(tip.title)}.</b> ${esc(tip.why)}</p>` : ''}</div>`, `<button class="btn small" data-act="go" data-screen="adversario">Ver relatório</button>`);
}
/** One line above the board in Tática. */
export function opponentStrip() {
  const r = report(), o = r && club(r.oppId); if (!o) return '';
  const todo = r.tips.filter(x => !isOn(myClub(), x)).length;
  return `<div class="opp-strip">${crest(o, 's')}<span><small>Próximo adversário${r.home ? ' (em casa)' : ' (fora)'}</small><b>${esc(o.name)}</b><small>${esc(styleLine(r) || 'ainda não se viu jogar')}</small></span><button class="btn small" data-act="go" data-screen="adversario">${todo ? `Relatório · ${todo} ${todo === 1 ? 'sugestão' : 'sugestões'}` : 'Ver relatório'}</button></div>`;
}

register('adversario', {
  label: 'Adversário', title: 'Adversário',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const r = report(), o = r && club(r.oppId);
    if (!o) return head('Adversário', 'O relatório do próximo jogo aparece aqui.') + (S.world.stage === 'live' ? empty('O jogo já começou.', 'O próximo relatório fica pronto depois da jornada.') : empty('Não tens jogo marcado nesta jornada.', 'Quando houver um próximo adversário, o relatório aparece aqui.'));
    const boss = ownerOf(o.id);
    const outs = r.out.length ? `<ul class="opp-list">${r.out.map(p => `<li>${posChip(p)}<button class="linkish" data-act="player" data-id="${esc(p.id)}">${esc(p.name)}</button><span class="tag red">${p.why === 'injury' ? 'lesionado' : 'castigado'} · ${p.n} ${p.n === 1 ? 'jogo' : 'jogos'}</span></li>`).join('')}</ul>` : '<p class="muted" style="margin:0">Ninguém: estão todos disponíveis.</p>';
    const meets = r.meetings.length ? `<ul class="opp-list">${r.meetings.map(m => `<li><span class="fr fr-${m.gf > m.ga ? 'V' : m.gf < m.ga ? 'D' : 'E'}">${m.gf > m.ga ? 'V' : m.gf < m.ga ? 'D' : 'E'}</span><span><b>${m.gf}–${m.ga}</b> ${m.home ? 'em casa' : 'fora'}${m.pens ? ` · penáltis ${m.pens[0]}–${m.pens[1]}` : ''}</span><small class="muted">${m.cup ? esc(m.cup) : `jornada ${m.r + 1}`}</small></li>`).join('')}</ul>` : `<p class="muted" style="margin:0">${r.since > 0 ? `Não há jogos guardados entre os dois desde a jornada ${r.since + 1}.` : 'Ainda não se encontraram esta época.'}</p>`;
    return head(esc(o.name), `${r.cup ? `${esc(r.cup)}${r.stage ? ' · ' + esc(r.stage) : ''}` : `Jornada ${S.world.round + 1}`} · ${r.home ? 'jogas em casa' : 'jogas fora'}${r.sameDiv ? '' : ` · eles são da ${r.div}.ª Divisão`}${boss ? ` · treinador: ${esc(boss.name)}` : ''}`, `<button class="btn" data-act="go" data-screen="tatica">Ir para a tática</button>`) +
      `<div class="figures opp-fig"><div><small>Classificação</small><b>${r.pos ? r.pos + '.º' : '—'}</b><small>${r.played ? `${r.pts} pts · ${r.gf}–${r.ga} em golos` : 'época por começar'}</small></div><div><small>Últimos jogos</small>${formChips(r)}<small>${r.form.length ? 'o último à direita, taças incluídas' : 'ainda sem jogos'}</small></div><div class="${r.home ? '' : 'now'}"><small>Eles em casa</small>${tallyText(r.atHome)}</div><div class="${r.home ? 'now' : ''}"><small>Eles fora</small>${tallyText(r.away)}</div></div>` +
      panel('O que fazer', tipsHTML(t, r)).replace('class="panel"', 'class="panel opp-do"') +
      `<div class="cols opp-cols"><div>${panel(`Onze provável${r.formation ? ` · ${esc(r.formation)}` : ''}`, pitchHTML(r) + `<p class="muted opp-cap">${r.eleven.some(p => p.skill[0] !== p.skill[1]) ? 'A força de cada um é uma estimativa dos olheiros. ' : ''}A amarelo, os jogadores perigosos.</p>`)}
        <div class="opp-two">${panel('Quem não joga', outs)}${panel('Entre vocês esta época', meets)}</div></div><div>
        ${panel('Como costumam jogar', styleHTML(r))}
        ${panel('Jogadores perigosos', `<ul class="opp-list danger">${r.danger.map(d => `<li>${posChip(d)}<span><button class="linkish" data-act="player" data-id="${esc(d.id)}">${esc(d.name)}</button><small>${esc(d.why[0].toUpperCase() + d.why.slice(1))}.</small></span><b title="Força">${rangeText(d.skill)}</b></li>`).join('')}</ul>`)}
        ${panel('Setor a setor', sectorsHTML(r))}
      </div></div><p class="muted opp-basis">${basisText(r)}${r.level < 3 ? ' <button class="linkish" data-act="go" data-screen="staff">Ver o staff</button>' : ''}</p>`;
  }
});
