/* Ecrãs da equipa: plantel e onze (quadro tático), tática fina e treino. */
import { S, esc, num, money, POS, actions, forms, changes, emit, myClub, ext, locked, posChip, valueOf, run, post, toast } from '../core.js';
import { register, panel, head, tabs, empty } from './registry.js';
import { playerCell } from './club.js';

const ORDER = 'GDMA';
const sortSquad = list => [...list].sort((a, b) => ORDER.indexOf(a.pos) - ORDER.indexOf(b.pos) || b.skill - a.skill);
function draft() {
  const t = myClub(); if (!t) return null;
  let d = S.drafts.squad;
  if (!d || d.teamId !== t.id || d.rev !== S.world.roundsPlayed + ':' + t.players.length) {
    d = S.drafts.squad = { teamId: t.id, rev: S.world.roundsPlayed + ':' + t.players.length, formation: t.formation, mentality: t.mentality, intensity: t.intensity, lineup: [...t.lineup], sel: null, dirty: false };
  }
  return d;
}
function bestEleven(t, formation) {
  const counts = S.world.formations[formation];
  const ids = [];
  ['G', 'D', 'M', 'A'].forEach((pos, i) => ids.push(...t.players.filter(p => p.pos === pos && !(p.injury > 0) && !p.loanOut).sort((a, b) => b.skill * (0.85 + 0.15 * (p => (p.fitness ?? 100) / 100)(b)) - a.skill * (0.85 + 0.15 * (a.fitness ?? 100) / 100)).slice(0, counts[i]).map(p => p.id)));
  // fill gaps with anyone of the position (even injured)
  ['G', 'D', 'M', 'A'].forEach((pos, i) => { let have = ids.filter(id => t.players.find(p => p.id === id).pos === pos).length; for (const p of t.players.filter(p => p.pos === pos && !ids.includes(p.id))) { if (have >= counts[i]) break; ids.push(p.id); have++; } });
  return ids;
}
function lineupIssue(t, d) {
  const counts = S.world.formations[d.formation];
  if (d.lineup.length !== 11) return `Tens ${d.lineup.length} titulares: escolhe exatamente 11.`;
  const ps = d.lineup.map(id => t.players.find(p => p.id === id));
  for (const [i, pos] of ['G', 'D', 'M', 'A'].entries()) { const n = ps.filter(p => p?.pos === pos).length; if (n !== counts[i]) return `A formação ${d.formation} pede ${counts[i]} ${POS[pos].toLowerCase()}${counts[i] === 1 ? '' : 's'} e tens ${n}.`; }
  return null;
}
/** Coordinates on the board (percent) for each starter, by formation rows. */
function boardSpots(t, d) {
  const rows = { G: [], D: [], M: [], A: [] };
  for (const id of d.lineup) { const p = t.players.find(x => x.id === id); if (p) rows[p.pos].push(p); }
  const out = [];
  const place = (list, y) => list.forEach((p, i) => out.push({ p, x: list.length === 1 ? 50 : 14 + i * 72 / (list.length - 1), y }));
  place(rows.G, 91); place(rows.D, 72);
  if (rows.M.length >= 5 && d.formation === '4-2-3-1') { place(rows.M.slice(0, 2), 56); place(rows.M.slice(2), 38); }
  else place(rows.M, rows.M.length >= 5 ? 48 : 49);
  place(rows.A, rows.A.length >= 3 ? 22 : 20);
  return out;
}

// ---------------------------------------------------------------- squad and eleven
register('plantel', {
  label: 'Plantel e onze', title: 'Plantel',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const d = draft(), lock = locked(), x = ext(), issue = lineupIssue(t, d);
    const spots = boardSpots(t, d);
    const board = `<div class="pitch-board" role="group" aria-label="Onze titular"><div class="box top"></div><div class="box bottom"></div><div class="circle"></div>${spots.map(({ p, x: px, y }) => `<button class="dot ${p.pos} ${d.sel === p.id ? 'sel' : ''} ${(p.fitness ?? 100) < 80 ? 'tired' : ''}" style="left:${px}%;top:${y}%" data-act="pick" data-id="${p.id}" title="${esc(p.name)} · força ${p.skill}"><i>${p.skill}</i><span>${esc(p.name.split(' ').slice(-1)[0])}</span></button>`).join('')}</div>`;
    const rows = sortSquad(t.players).map(p => {
      const xi = d.lineup.includes(p.id);
      const cond = p.fitness ?? 100;
      const state = p.injury > 0 ? `<span class="tag red">lesão ${p.injury}j</span>` : p.loan ? `<span class="tag">emprestado</span>` : p.listPrice ? `<span class="tag amber">à venda</span>` : '';
      return `<tr class="clickable ${xi ? 'mine' : ''} ${d.sel === p.id ? 'sel' : ''}" data-act="pick" data-id="${p.id}"><td>${xi ? '<b class="amber">11</b>' : ''}</td><td>${playerCell(p, t.captainId === p.id ? ' · capitão' : t.viceId === p.id ? ' · subcapitão' : '')}</td><td>${posChip(p)}</td><td class="num"><b>${p.skill}</b></td><td class="num cond ${cond < 80 ? 'low' : ''}">${cond}%</td><td class="num">${num(valueOf(p))}</td><td class="num">${p.contract ?? '—'}</td><td>${state}</td></tr>`;
    }).join('');
    const opts = (list, v) => list.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('');
    const lead = x.leadership || {}, capOpts = sel => t.players.map(p => `<option value="${p.id}" ${sel === p.id ? 'selected' : ''}>${esc(p.name)} · liderança ${lead[p.id] ?? '?'}</option>`).join('');
    const ph = x.physio || {}, injured = t.players.filter(p => p.injury > 0);
    return head('Plantel e onze', 'Toca num titular no campo e depois noutro jogador para trocar. As alterações só contam depois de guardar.', `${d.dirty ? '<span class="tag amber">alterações por guardar</span>' : ''}<button class="btn" data-act="best-xi" ${lock ? 'disabled' : ''}>Melhor onze</button><button class="btn primary" data-act="save-squad" ${lock || issue ? 'disabled' : ''}>Guardar onze e tática</button>`) +
      (lock ? '<div class="notice">Estás pronto para a jornada. Para mudar a equipa, carrega no botão em cima e volta a preparar.</div>' : '') +
      (issue ? `<div class="notice red">${esc(issue)}</div>` : '') +
      `<div class="board-wrap"><div>${board}
        <div class="fields" style="margin-top:12px"><label class="field"><span>Formação</span><select data-change="sq-formation" ${lock ? 'disabled' : ''}>${opts(Object.keys(S.world.formations), d.formation)}</select></label>
        <label class="field"><span>Mentalidade</span><select data-change="sq-mentality" ${lock ? 'disabled' : ''}>${opts(['Defender', 'Normal', 'Atacar'], d.mentality)}</select></label>
        <label class="field"><span>Intensidade</span><select data-change="sq-intensity" ${lock ? 'disabled' : ''}>${opts(['Baixa', 'Normal', 'Alta'], d.intensity)}</select></label></div>
        <p class="muted" style="margin-top:8px">Atacar sobe as linhas e arrisca mais; defender fecha espaços. Intensidade alta pressiona mais mas cansa.</p>
        ${panel('Capitães', `<div class="stack"><label class="field"><span>Capitão</span><select id="capSel" ${lock ? 'disabled' : ''}>${capOpts(t.captainId)}</select></label><label class="field"><span>Subcapitão</span><select id="viceSel" ${lock ? 'disabled' : ''}>${capOpts(t.viceId)}</select></label><button class="btn small" data-act="save-captains" ${lock ? 'disabled' : ''}>Guardar capitães</button></div>`)}
        ${panel('Departamento médico', `<p class="muted">Fisioterapia recupera a condição física de todo o plantel, uma vez por jornada.</p><button class="btn small" data-act="physio" data-kind="team" ${ph.done || lock ? 'disabled' : ''}>${ph.done ? 'Fisioterapia feita' : 'Fisioterapia · ' + money(ph.cost)}</button>${injured.map(p => `<div class="row between" style="margin-top:8px"><span>${esc(p.name)} · ${p.injury} jornada(s)</span><button class="btn small ghost" data-act="physio" data-kind="treat" data-id="${p.id}" ${lock ? 'disabled' : ''}>Tratar · ${money(ph.treat?.[p.id])}</button></div>`).join('')}`)}
      </div>
      ${panel(`Plantel · ${t.players.length} jogadores`, `<div class="table-wrap"><table><thead><tr><th></th><th>Jogador</th><th>Pos.</th><th class="num">Força</th><th class="num">Condição</th><th class="num">Valor</th><th class="num">Contrato</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`, '', true)}</div>`;
  }
});
actions.pick = (el, e) => {
  if (e.target.closest('[data-act=player]') && !el.classList.contains('dot')) return; // the name opens the profile
  const t = myClub(), d = draft(); if (!t || locked()) return;
  const id = el.dataset.id, inXI = d.lineup.includes(id);
  if (!d.sel) { d.sel = id; return emit('rerender'); }
  if (d.sel === id) { d.sel = null; return emit('rerender'); }
  const selIn = d.lineup.includes(d.sel);
  if (selIn && !inXI) d.lineup[d.lineup.indexOf(d.sel)] = id;
  else if (!selIn && inXI) d.lineup[d.lineup.indexOf(id)] = d.sel;
  else if (selIn && inXI) { const a = d.lineup.indexOf(d.sel), b = d.lineup.indexOf(id); [d.lineup[a], d.lineup[b]] = [d.lineup[b], d.lineup[a]]; }
  else { d.sel = id; return emit('rerender'); }
  d.sel = null; d.dirty = true; emit('rerender');
};
actions['best-xi'] = () => { const t = myClub(), d = draft(); d.lineup = bestEleven(t, d.formation); d.sel = null; d.dirty = true; emit('rerender'); };
changes['sq-formation'] = el => { const t = myClub(), d = draft(); d.formation = el.value; d.lineup = bestEleven(t, d.formation); d.dirty = true; emit('rerender'); };
changes['sq-mentality'] = el => { draft().mentality = el.value; draft().dirty = true; };
changes['sq-intensity'] = el => { draft().intensity = el.value; draft().dirty = true; };
actions['save-squad'] = async () => {
  const d = draft();
  const r = await run(() => post('tactics', { formation: d.formation, mentality: d.mentality, intensity: d.intensity, lineup: d.lineup }), 'Onze e tática guardados.');
  if (r) { S.drafts.squad = null; }
};
actions['save-captains'] = () => run(() => post('captain', { captainId: document.getElementById('capSel').value, viceId: document.getElementById('viceSel').value }), 'Capitães guardados.');
actions.physio = el => run(() => post('physio', { kind: el.dataset.kind, playerId: el.dataset.id }), r => el.dataset.kind === 'team' ? `Fisioterapia feita: +${r.result.gain}% de condição.` : r.result.injury ? `Faltam ${r.result.injury} jornada(s).` : 'Jogador recuperado!');

// ---------------------------------------------------------------- tactics
const T_OPTS = { line: ['Recuada', 'Normal', 'Subida'], tempo: ['Lento', 'Normal', 'Rápido'], width: ['Estreito', 'Normal', 'Largo'], pass: ['Curto', 'Misto', 'Direto'] };
const T_HELP = {
  line: 'Subida pressiona mais à frente mas deixa espaço nas costas. Recuada protege a área mas convida o adversário a avançar.',
  tempo: 'Rápido decide e passa mais depressa, com mais erros. Lento guarda a bola com paciência.',
  width: 'Largo abre o campo para cruzamentos. Estreito joga por dentro.',
  pass: 'Direto procura bolas longas e passes de rutura. Curto troca a bola e evita riscos.'
};
function tacDraft() {
  const t = myClub(); if (!t) return null;
  let d = S.drafts.tac;
  if (!d || d.teamId !== t.id) {
    d = S.drafts.tac = {
      teamId: t.id,
      tactics: JSON.parse(JSON.stringify(t.tactics || { line: 'Normal', trap: false, tempo: 'Normal', width: 'Normal', pass: 'Misto', cornerCB: false, setp: {} })),
      instructions: JSON.parse(JSON.stringify(t.instructions || {})),
      planB: JSON.parse(JSON.stringify(t.planB || { enabled: false, when: 'losing', minute: 60, set: { m: 'Atacar', i: 'Alta', line: 'Normal', tempo: 'Rápido', width: 'Largo', pass: 'Direto' } }))
    };
    d.tactics.setp ||= {}; d.planB.set ||= {};
  }
  return d;
}
// V14.4: tactic board — move each player to any spot of the pitch, and draw arrows for where he goes when the team has the ball
const AR_X = 12, AR_Y = 8; // board % per arrow step (sideways, forward)
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
function boardPlayers(t, d) {
  const ins = d.instructions;
  return boardSpots(t, { lineup: t.lineup, formation: t.formation }).map(sp => {
    const v = ins[sp.p.id];
    return v && Number.isFinite(v.px) && Number.isFinite(v.py) && sp.p.pos !== 'G' ? { ...sp, x: v.px, y: v.py, moved: true } : sp;
  });
}
function zoneName(p, x, y) {
  if (p.pos === 'G') return 'Guarda-redes';
  const side = x < 33 ? ' esquerdo' : x > 67 ? ' direito' : '';
  const row = y > 64 ? (side ? 'Lateral' : 'Defesa central') : y > 54 ? 'Médio defensivo' : y > 38 ? (side ? 'Médio ala' : 'Médio centro') : y > 27 ? 'Médio ofensivo' : (side ? 'Extremo' : 'Ponta de lança');
  return row + (row.startsWith('Defesa central') || row.startsWith('Ponta') || row === 'Médio centro' ? '' : side);
}
function arrowBoardHTML(t, d, lock) {
  const spots = boardPlayers(t, d), mode = d.boardMode || 'move';
  const ins = d.instructions, selId = d.arrowSel;
  const lines = spots.filter(({ p }) => p.pos !== 'G').map(({ p, x, y }) => {
    const v = ins[p.id] || {}, mx = v.mx | 0, my = v.my | 0;
    if (!mx && !my) return '';
    return `<line x1="${x}" y1="${y}" x2="${x + my * AR_X}" y2="${y - mx * AR_Y}" class="${selId === p.id ? 'sel' : ''}" marker-end="url(#arrHead)"/>`;
  }).join('');
  const dots = spots.map(({ p, x, y, moved }) => `<button class="dot ${p.pos} ${selId === p.id ? 'sel' : ''} ${moved ? 'moved' : ''}" style="left:${x}%;top:${y}%" ${p.pos === 'G' || lock ? 'disabled' : ''} data-arrow-id="${p.id}" data-x="${x}" data-y="${y}" title="${esc(p.name)} · ${zoneName(p, x, y)}"><i>${p.skill}</i><span>${esc(p.name.split(' ').slice(-1)[0])}</span></button>`).join('');
  const sp = spots.find(q => q.p.id === selId), v = (sp && ins[selId]) || {};
  const modeSeg = `<div class="seg board-mode">${[['move', 'Mover jogadores'], ['arrows', 'Setas']].map(([k, l]) => `<button class="${mode === k ? 'on' : ''}" data-act="board-mode" data-mode="${k}">${l}</button>`).join('')}</div>`;
  const help = mode === 'move' ? 'Arrasta cada jogador para o sítio do campo onde queres que ele jogue.' : 'Arrasta a partir de um jogador para desenhar a seta, ou toca nele e usa os botões.';
  const pad = sp ? `<div><b>${esc(sp.p.name)}</b><div class="muted">${zoneName(sp.p, sp.x, sp.y)}</div></div>` + (mode === 'arrows' ? `<div class="pad">
      <span></span><button class="btn small" data-act="arrow-step" data-dx="1" data-dy="0" aria-label="Subir">↑</button><span></span>
      <button class="btn small" data-act="arrow-step" data-dx="0" data-dy="-1" aria-label="Para a esquerda">←</button><button class="btn small ghost" data-act="arrow-step" data-reset="1" aria-label="Sem seta">•</button><button class="btn small" data-act="arrow-step" data-dx="0" data-dy="1" aria-label="Para a direita">→</button>
      <span></span><button class="btn small" data-act="arrow-step" data-dx="-1" data-dy="0" aria-label="Recuar">↓</button><span></span></div>
      <small class="muted">${arrowText(v.mx | 0, v.my | 0)}</small>` : `${sp.moved ? `<button class="btn small ghost" data-act="board-reset-one">Voltar à posição da formação</button>` : ''}`) : '';
  const anyMoved = spots.some(q => q.moved);
  return `<div class="arrow-wrap"><div class="pitch-board arrow-board mode-${mode}" id="arrowBoard" role="group" aria-label="Posições e movimentos dos jogadores"><div class="box top"></div><div class="box bottom"></div><div class="circle"></div>
    <svg class="arrows" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="arrHead" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>${lines}<line id="arrowPreview" x1="0" y1="0" x2="0" y2="0" marker-end="url(#arrHead)" style="display:none"/></svg>
    ${dots}</div><div class="arrow-pad">${modeSeg}<p class="muted">${help}</p>${pad}${anyMoved && !lock ? '<button class="btn small ghost" data-act="board-reset-all">Repor todas as posições</button>' : ''}</div></div>`;
}
function arrowText(mx, my) {
  if (!mx && !my) return 'Sem seta: fica na sua posição.';
  const f = mx > 0 ? (mx > 1 ? 'sobe muito' : 'sobe') : mx < 0 ? (mx < -1 ? 'recua muito' : 'recua') : '';
  const l = my > 0 ? (my > 1 ? 'abre muito para a direita' : 'vai para a direita') : my < 0 ? (my < -1 ? 'abre muito para a esquerda' : 'vai para a esquerda') : '';
  return 'Com bola: ' + [f, l].filter(Boolean).join(' e ') + '.';
}
function redrawArrows() {
  const box = document.getElementById('arrowBoard')?.parentElement; if (!box) return;
  const t = myClub(); box.outerHTML = arrowBoardHTML(t, tacDraft(), locked());
}
actions['board-mode'] = el => { tacDraft().boardMode = el.dataset.mode; redrawArrows(); };
actions['board-reset-one'] = () => { const d = tacDraft(), v = d.instructions[d.arrowSel]; if (v) { delete v.px; delete v.py; } redrawArrows(); };
actions['board-reset-all'] = () => { for (const v of Object.values(tacDraft().instructions)) { delete v.px; delete v.py; } redrawArrows(); };
actions['arrow-step'] = el => {
  const d = tacDraft(); if (!d.arrowSel) return;
  const v = (d.instructions[d.arrowSel] ||= {});
  if (el.dataset.reset) { v.mx = 0; v.my = 0; }
  else { v.mx = clampN((v.mx | 0) + Number(el.dataset.dx), -2, 2); v.my = clampN((v.my | 0) + Number(el.dataset.dy), -2, 2); }
  redrawArrows();
};
// drag on the board: in "move" mode the player goes where you drop him; in "arrows" mode you draw his arrow. A tap selects him.
let arrowDrag = null;
document.addEventListener('pointerdown', e => {
  const dot = e.target.closest('#arrowBoard .dot[data-arrow-id]'); if (!dot || dot.disabled) return;
  e.preventDefault();
  const board = document.getElementById('arrowBoard');
  arrowDrag = { id: dot.dataset.arrowId, x: Number(dot.dataset.x), y: Number(dot.dataset.y), r: board.getBoundingClientRect(), moved: false, mx: 0, my: 0, nx: 0, ny: 0, dot, mode: tacDraft().boardMode || 'move' };
});
document.addEventListener('pointermove', e => {
  if (!arrowDrag) return;
  const a = arrowDrag, { r, x, y } = a;
  const px = (e.clientX - r.left) / r.width * 100, py = (e.clientY - r.top) / r.height * 100;
  if (Math.hypot(px - x, py - y) > 3) a.moved = true;
  if (!a.moved) return;
  if (a.mode === 'move') {
    // inside the pitch, never in the own goal area (that is the goalkeeper's)
    a.nx = clampN(px, 7, 93); a.ny = clampN(py, 7, 84);
    a.dot.style.left = a.nx + '%'; a.dot.style.top = a.ny + '%'; a.dot.classList.add('dragging');
    return;
  }
  a.my = clampN(Math.round((px - x) / AR_X), -2, 2);
  a.mx = clampN(Math.round((y - py) / AR_Y), -2, 2);
  const ln = document.getElementById('arrowPreview');
  if (ln) { ln.setAttribute('x1', x); ln.setAttribute('y1', y); ln.setAttribute('x2', x + a.my * AR_X); ln.setAttribute('y2', y - a.mx * AR_Y); ln.style.display = a.mx || a.my ? '' : 'none'; }
});
document.addEventListener('pointerup', () => {
  if (!arrowDrag) return;
  const a = arrowDrag; arrowDrag = null;
  const d = tacDraft(); d.arrowSel = a.id;
  if (a.moved) {
    const v = (d.instructions[a.id] ||= {});
    if (a.mode === 'move') { v.px = Math.round(a.nx * 10) / 10; v.py = Math.round(a.ny * 10) / 10; }
    else { v.mx = a.mx; v.my = a.my; }
  }
  redrawArrows();
});
const sel = (key, list, val, dis, labels) => `<select data-change="tac" data-key="${key}" ${dis ? 'disabled' : ''}>${list.map((v, i) => `<option value="${v}" ${v === val ? 'selected' : ''}>${labels ? labels[i] : v}</option>`).join('')}</select>`;
register('tatica', {
  label: 'Tática', title: 'Tática',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const d = tacDraft(), lock = locked(), x = d.tactics, pb = d.planB, ps = pb.set;
    const xi = t.lineup.map(id => t.players.find(p => p.id === id)).filter(Boolean);
    const taker = (k, label, stat) => `<label class="field"><span>${label}</span><select data-change="tac" data-key="setp.${k}" ${lock ? 'disabled' : ''}><option value="">Automático</option>${xi.filter(p => p.pos !== 'G').map(p => `<option value="${p.id}" ${x.setp?.[k] === p.id ? 'selected' : ''}>${esc(p.name)} · ${stat === 'shot' ? 'remate' : 'passe'} ${p.stats?.[stat] ?? '?'}</option>`).join('')}</select></label>`;
    const team = Object.entries({ line: 'Linha defensiva', tempo: 'Ritmo', width: 'Largura', pass: 'Estilo de passe' }).map(([k, l]) => `<label class="field"><span>${l}</span>${sel('tactics.' + k, T_OPTS[k], x[k] || (k === 'pass' ? 'Misto' : 'Normal'), lock)}</label><p class="muted">${T_HELP[k]}</p>`).join('') +
      `<label class="check"><input type="checkbox" data-change="tac" data-key="tactics.trap" ${x.trap ? 'checked' : ''} ${lock ? 'disabled' : ''}> Armadilha de fora de jogo</label><p class="muted">A defesa sobe toda ao mesmo tempo. Apanha muitos foras de jogo, mas quando falha o avançado fica isolado.</p>`;
    const setp = `<div class="stack">${taker('corner', 'Cantos', 'pass')}${taker('fk', 'Livres', 'pass')}${taker('pen', 'Penáltis', 'shot')}<label class="check"><input type="checkbox" data-change="tac" data-key="tactics.cornerCB" ${x.cornerCB ? 'checked' : ''} ${lock ? 'disabled' : ''}> Centrais sobem à área nos cantos</label></div>`;
    const plan = `<label class="check"><input type="checkbox" data-change="tac" data-key="planB.enabled" ${pb.enabled ? 'checked' : ''} ${lock ? 'disabled' : ''}> Ativar plano B</label><p class="muted">Muda a tática sozinho durante o jogo quando a condição se cumpre, mesmo que não estejas a ver.</p>
      <div class="fields"><label class="field"><span>Quando</span>${sel('planB.when', ['losing', 'drawing', 'winning'], pb.when, lock, ['A perder', 'Empatado', 'A ganhar'])}</label><label class="field"><span>A partir do minuto</span><input type="number" min="20" max="85" value="${pb.minute || 60}" data-change="tac" data-key="planB.minute" ${lock ? 'disabled' : ''}></label>
      <label class="field"><span>Mentalidade</span>${sel('planB.set.m', ['Defender', 'Normal', 'Atacar'], ps.m || 'Atacar', lock)}</label><label class="field"><span>Intensidade</span>${sel('planB.set.i', ['Baixa', 'Normal', 'Alta'], ps.i || 'Alta', lock)}</label>
      ${Object.entries({ line: 'Linha', tempo: 'Ritmo', width: 'Largura', pass: 'Passe' }).map(([k, l]) => `<label class="field"><span>${l}</span>${sel('planB.set.' + k, T_OPTS[k], ps[k] || 'Normal', lock)}</label>`).join('')}</div>`;
    const ins = d.instructions;
    const rowSel = (pid, key, list, val) => `<select data-change="ins" data-id="${pid}" data-key="${key}" ${lock ? 'disabled' : ''}>${list.map(([v, l]) => `<option value="${v}" ${String(val) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const players = `<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Pos.</th><th>Subir no ataque</th><th>Rematar</th><th>Fica atrás</th><th>Homem a homem</th></tr></thead><tbody>${xi.filter(p => p.pos !== 'G').map(p => { const v = ins[p.id] || {}; return `<tr><td>${esc(p.name)}</td><td>${posChip(p)}</td><td>${rowSel(p.id, 'run', [[-1, 'Menos'], [0, 'Normal'], [1, 'Mais']], v.run || 0)}</td><td>${rowSel(p.id, 'shoot', [[-1, 'Menos'], [0, 'Normal'], [1, 'Mais']], v.shoot || 0)}</td><td><input type="checkbox" data-change="ins" data-id="${p.id}" data-key="stay" ${v.stay ? 'checked' : ''} ${lock ? 'disabled' : ''}></td><td><input type="checkbox" data-change="ins" data-id="${p.id}" data-key="mark" ${v.mark ? 'checked' : ''} ${lock ? 'disabled' : ''}></td></tr>`; }).join('')}</tbody></table></div>`;
    return head('Tática', 'Instruções de equipa, por jogador, bolas paradas e plano B. A formação e a mentalidade estão no Plantel.', `<button class="btn primary" data-act="save-tactics" ${lock ? 'disabled' : ''}>Guardar tática</button>`) +
      panel('Quadro tático', arrowBoardHTML(t, d, lock) + '<p class="muted" style="padding:0 14px 12px">Em <b>Mover jogadores</b> pões cada jogador onde quiseres no campo. Em <b>Setas</b> dizes para onde ele vai quando a tua equipa tem a bola: para cima sobe, para baixo recua, para os lados abre. Carrega em Guardar tática no fim.</p>') +
      `<div class="cols">${panel('Instruções de equipa', `<div class="stack">${team}</div>`)}<div>${panel('Bolas paradas', setp)}${panel('Plano B', plan)}</div></div>` + panel('Instruções por jogador', players + '<p class="muted" style="padding:10px 14px">Homem a homem: segue o avançado mais perigoso do adversário (máximo de 2 jogadores).</p>', '', true);
  }
});
changes.tac = el => {
  const d = tacDraft(); const path = el.dataset.key.split('.');
  let o = d; for (const k of path.slice(0, -1)) o = (o[k] ||= {});
  const k = path.at(-1);
  o[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
  if (path[1] === 'setp' && !el.value) delete o[k];
};
changes.ins = el => {
  const d = tacDraft(); const v = (d.instructions[el.dataset.id] ||= {}); const k = el.dataset.key;
  if (k === 'mark' && el.checked && Object.values(d.instructions).filter(x => x.mark).length >= 2) { el.checked = false; return toast('Máximo de 2 marcações homem a homem.'); }
  v[k] = el.type === 'checkbox' ? el.checked : Number(el.value);
};
actions['save-tactics'] = async () => {
  const t = myClub(), d = tacDraft();
  const r = await run(() => post('tactics', { formation: t.formation, mentality: t.mentality, intensity: t.intensity, lineup: t.lineup, tactics: d.tactics, instructions: d.instructions, planB: d.planB }), 'Tática guardada.');
  if (r) S.drafts.tac = null;
};

// ---------------------------------------------------------------- training
register('treino', {
  label: 'Treino', title: 'Treino',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const lock = locked(), done = t.trainingAt === S.world.roundsPlayed, dis = lock || done ? 'disabled' : '';
    const focus = S.world.trainingFocus || {};
    return head('Treino', 'Um treino por jornada. Melhora atributos e, às vezes, a força (até +3 por jogador e por época). Custa dinheiro e cansa.') +
      `<div class="cols">${panel('Plano desta jornada', done ? '<div class="notice turf">Já treinaste nesta jornada. O próximo treino fica disponível depois do jogo.</div>' : '' + `<form class="stack" data-form="train"><div class="fields">
        <label class="field"><span>Objetivo</span><select name="focus" ${dis}>${Object.entries(focus).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></label>
        <label class="field"><span>Grupo</span><select name="group" ${dis}>${[['all', 'Plantel completo'], ['xi', 'Onze titular'], ['reserve', 'Suplentes'], ['posG', 'Guarda-redes'], ['posD', 'Defesas'], ['posM', 'Médios'], ['posA', 'Avançados']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
        <label class="field"><span>Intensidade</span><select name="intensity" ${dis}><option>Baixa</option><option selected>Normal</option><option>Alta</option></select></label></div>
        <button class="btn primary" ${dis}>Treinar</button></form>`)}
      ${panel('Staff que ajuda', `<dl class="kv"><dt>Treinador adjunto</dt><dd>nível ${t.staff?.coach || 0} de 3</dd><dt>Preparador físico</dt><dd>nível ${t.staff?.fitness || 0} de 3</dd><dt>Saldo</dt><dd>${money(t.budget)}</dd></dl><p class="muted" style="margin-top:10px">Treinadores adjuntos melhoram os ganhos; o preparador físico reduz o cansaço.</p>`)}</div>`;
  }
});
forms.train = (f, d) => run(() => post('training', d), r => `Treino feito: ${r.result.attributes} atributos e ${r.result.ratings} pontos de força melhorados.`);
