/* Ecrãs da equipa: plantel e onze (quadro tático), tática fina e treino. */
import { S, esc, num, money, POS, actions, forms, changes, emit, myClub, ext, locked, posChip, valueOf, run, post, toast, modal, closeModal } from '../core.js?v=my0vwz6e';
import { register, panel, head, tabs, empty } from './registry.js?v=my0vwz6e';
import { playerCell, unavailable, availTag, kickoffNotice } from './club.js?v=my0vwz6e';
import { opponentStrip } from './opponent.js?v=my0vwz6e';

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
  ['G', 'D', 'M', 'A'].forEach((pos, i) => ids.push(...t.players.filter(p => p.pos === pos && !unavailable(p)).sort((a, b) => b.skill * (0.85 + 0.15 * (p => (p.fitness ?? 100) / 100)(b)) - a.skill * (0.85 + 0.15 * (a.fitness ?? 100) / 100)).slice(0, counts[i]).map(p => p.id)));
  // fill gaps with anyone of the position (even injured or suspended)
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
// V16: short name for boards and chips — the surname, plus the first initial when another player of the club has the same surname
// (two "Coelho" on the pitch looked like the same player twice)
function shortNm(p) {
  const t = myClub(), parts = p.name.split(' '), sur = parts.at(-1);
  const clash = t && t.players.some(q => q.id !== p.id && q.name.split(' ').at(-1) === sur);
  return clash && parts.length > 1 ? `${parts[0][0]}. ${sur}` : sur;
}
// V16: the tactic grid — players only stand on these spots (no free movement), like in the FM tactic screen
const GRID_X = [14, 32, 50, 68, 86], GRID_Y = [72, 60, 49, 38, 22];
const GRID = GRID_Y.flatMap(y => GRID_X.map(x => ({ x, y })));
const ROW_NAME = ['Defesa', 'Médio defensivo', 'Médio', 'Médio ofensivo', 'Avançado'];
function nearestSlot(px, py, skip) { let best = null, bd = 1e9; for (const g of GRID) { if (skip?.(g)) continue; const d = Math.hypot(g.x - px, (g.y - py) * 1.3); if (d < bd) { bd = d; best = g; } } return best; }
/** Coordinates on the board (percent) for each starter, by formation rows. */
function boardSpots(t, d) {
  const rows = { G: [], D: [], M: [], A: [] };
  for (const id of d.lineup) { const p = t.players.find(x => x.id === id); if (p) rows[p.pos].push(p); }
  const out = [];
  // V16: every spot sits on the tactic grid (5 lanes), like the slots you move players to
  const LANES = { 1: [50], 2: [32, 68], 3: [32, 50, 68], 4: [14, 32, 68, 86], 5: [14, 32, 50, 68, 86], 6: [14, 32, 50, 68, 86, 50] };
  const place = (list, y) => list.forEach((p, i) => out.push({ p, x: (LANES[list.length] || LANES[5])[i] ?? 50, y }));
  place(rows.G, 91); place(rows.D, GRID_Y[0]);
  if (rows.M.length >= 5 && d.formation === '4-2-3-1') { place(rows.M.slice(0, 2), GRID_Y[1]); place(rows.M.slice(2), GRID_Y[3]); }
  else place(rows.M, GRID_Y[2]);
  place(rows.A, GRID_Y[4]);
  return out;
}

// ---------------------------------------------------------------- squad (the eleven is chosen in Tática)
function squadTable(t, d, pickable) {
  const rows = sortSquad(t.players).map(p => {
    const xi = d.lineup.includes(p.id);
    const cond = p.fitness ?? 100;
    const state = unavailable(p) ? availTag(p) : p.loan ? `<span class="tag">emprestado</span>` : p.listPrice ? `<span class="tag amber">à venda</span>` : '';
    return `<tr class="${pickable ? 'clickable' : ''} ${xi ? 'mine' : ''} ${pickable && d.sel === p.id ? 'sel' : ''}" ${pickable ? `data-act="pick" data-id="${p.id}"` : ''}><td>${xi ? '<b class="amber">11</b>' : ''}</td><td>${playerCell(p, t.captainId === p.id ? ' · capitão' : t.viceId === p.id ? ' · subcapitão' : '')}</td><td>${posChip(p)}</td><td class="num"><b>${p.skill}</b></td><td class="num cond ${cond < 80 ? 'low' : ''}">${cond}%</td><td class="num">${num(valueOf(p))}</td><td class="num">${p.contract ?? '—'}</td><td>${state}</td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table><thead><tr><th></th><th>Jogador</th><th>Pos.</th><th class="num">Força</th><th class="num">Condição</th><th class="num">Valor</th><th class="num">Contrato</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
register('plantel', {
  label: 'Plantel', title: 'Plantel',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const d = draft(), lock = locked(), x = ext();
    const lead = x.leadership || {}, capOpts = sel => t.players.map(p => `<option value="${p.id}" ${sel === p.id ? 'selected' : ''}>${esc(p.name)} · liderança ${lead[p.id] ?? '?'}</option>`).join('');
    const ph = x.physio || {}, injured = t.players.filter(p => p.injury > 0), banned = t.players.filter(p => p.susp > 0);
    return head('Plantel', 'Todos os teus jogadores. O onze titular e a tática escolhem-se no ecrã Tática.', `<button class="btn primary" data-act="go" data-screen="tatica">Escolher o onze</button>`) +
      `<div class="cols wide-left"><div>${panel(`Plantel · ${t.players.length} jogadores`, squadTable(t, d, false), '', true)}</div><div>
        ${panel('Capitães', `<div class="stack"><label class="field"><span>Capitão</span><select id="capSel" ${lock ? 'disabled' : ''}>${capOpts(t.captainId)}</select></label><label class="field"><span>Subcapitão</span><select id="viceSel" ${lock ? 'disabled' : ''}>${capOpts(t.viceId)}</select></label><button class="btn small" data-act="save-captains" ${lock ? 'disabled' : ''}>Guardar capitães</button></div>`)}
        ${panel('Departamento médico', `<p class="muted">Fisioterapia recupera a condição física de todo o plantel, uma vez por jornada.</p><button class="btn small" data-act="physio" data-kind="team" ${ph.done || lock ? 'disabled' : ''}>${ph.done ? 'Fisioterapia feita' : 'Fisioterapia · ' + money(ph.cost)}</button>${injured.map(p => `<div class="row between" style="margin-top:8px"><span>${esc(p.name)} · ${p.injury} jornada(s)</span><button class="btn small ghost" data-act="physio" data-kind="treat" data-id="${p.id}" ${lock ? 'disabled' : ''}>Tratar · ${money(ph.treat?.[p.id])}</button></div>`).join('')}${banned.map(p => `<div class="row between" style="margin-top:8px"><span>${esc(p.name)} · castigado, falha ${p.susp} jogo(s)</span><span class="tag red">cartão vermelho</span></div>`).join('')}`)}
      </div></div>`;
  }
});
// V16: the tactic (spot on the grid, arrow, role) belongs to the place in the team, so it follows whoever takes that place.
// Without this the newcomer stood on the formation spot while the old spot stayed "taken", and two players overlapped.
function moveIns(outId, inId, swap) {
  const d = tacDraft(), ins = d.instructions, a = ins[outId], b = ins[inId];
  if (swap) { if (a) ins[inId] = a; else delete ins[inId]; if (b) ins[outId] = b; else delete ins[outId]; }
  else { if (a) ins[inId] = a; else delete ins[inId]; delete ins[outId]; }
  if (a || b) d.dirty = true;
}
actions.pick = (el, e) => {
  if (e.target.closest('[data-act=player]') && !el.classList.contains('dot')) return; // the name opens the profile
  const t = myClub(), d = draft(); if (!t || locked()) return;
  const id = el.dataset.id, inXI = d.lineup.includes(id);
  if (!d.sel) { d.sel = id; return emit('rerender'); }
  if (d.sel === id) { d.sel = null; return emit('rerender'); }
  const selIn = d.lineup.includes(d.sel);
  if (selIn && !inXI) { d.lineup[d.lineup.indexOf(d.sel)] = id; moveIns(d.sel, id); }
  else if (!selIn && inXI) { d.lineup[d.lineup.indexOf(id)] = d.sel; moveIns(id, d.sel); }
  else if (selIn && inXI) { const a = d.lineup.indexOf(d.sel), b = d.lineup.indexOf(id); [d.lineup[a], d.lineup[b]] = [d.lineup[b], d.lineup[a]]; moveIns(d.sel, id, true); }
  else { d.sel = id; return emit('rerender'); }
  d.sel = null; d.dirty = true; emit('rerender');
};
actions['best-xi'] = () => { const t = myClub(), d = draft(); d.lineup = bestEleven(t, d.formation); d.sel = null; d.dirty = true; emit('rerender'); };
changes['sq-formation'] = el => { const t = myClub(), d = draft(); d.formation = el.value; d.lineup = bestEleven(t, d.formation); d.dirty = true; emit('rerender'); };
changes['sq-mentality'] = el => { draft().mentality = el.value; draft().dirty = true; dirtyTag(); };
changes['sq-intensity'] = el => { draft().intensity = el.value; draft().dirty = true; dirtyTag(); };
actions['save-squad'] = () => actions['save-tactics']();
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
// V14.4: tactic board — drag a player to put him anywhere on the pitch; click him and place his arrow
// (where he goes when the team has the ball) anywhere you like; or pick a ready-made tactic.
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const ARROW_MAX = 45; // board %
function arrowOf(v) {
  if (!v) return [0, 0];
  if (Number.isFinite(v.adx) || Number.isFinite(v.ady)) return [v.adx || 0, v.ady || 0];
  return [(v.my | 0) * 12, -(v.mx | 0) * 8]; // older saves: arrows in steps
}
function boardPlayers(t, d) {
  const ins = d.instructions;
  const sq = draft();
  return boardSpots(t, { lineup: sq.lineup, formation: sq.formation }).map(sp => {
    const v = ins[sp.p.id];
    return v && Number.isFinite(v.px) && Number.isFinite(v.py) && sp.p.pos !== 'G' ? { ...sp, x: v.px, y: v.py, moved: true } : sp;
  });
}
function zoneName(p, x, y) {
  if (p.pos === 'G') return 'Guarda-redes';
  const side = x < 33 ? ' esquerdo' : x > 67 ? ' direito' : '';
  const row = y > 64 ? (side ? 'Lateral' : 'Defesa central') : y > 54 ? 'Médio defensivo' : y > 38 ? (side ? 'Médio ala' : 'Médio centro') : y > 27 ? 'Médio ofensivo' : (side ? 'Extremo' : 'Ponta de lança');
  return row + (row === 'Defesa central' || row === 'Ponta de lança' || row === 'Médio centro' ? '' : side);
}
// ready-made tactics: each one sets positions and arrows from the current eleven
const PRESETS = [
  ['base', 'Formação base (sem mudanças)'],
  ['laterais', 'Laterais ofensivos'],
  ['alas', 'Ataque pelas alas'],
  ['pressao', 'Pressão alta (bloco subido)'],
  ['contra', 'Bloco baixo e contra-ataque'],
  ['meio', 'Jogo pelo meio']
];
function applyPreset(key) {
  const t = myClub(), d = tacDraft();
  for (const v of Object.values(d.instructions)) { delete v.px; delete v.py; delete v.adx; delete v.ady; delete v.mx; delete v.my; }
  if (key === 'base') return;
  const sq = draft();
  for (const { p, x, y } of boardSpots(t, { lineup: sq.lineup, formation: sq.formation })) {
    if (p.pos === 'G') continue;
    const v = (d.instructions[p.id] ||= {}), wide = x < 30 || x > 70, out = x < 50 ? -1 : 1;
    const set = (dx, dy, ax, ay) => { if (dx || dy) { const g = nearestSlot(x + dx, y + dy); if (g && (g.x !== x || g.y !== y)) { v.px = g.x; v.py = g.y; } } if (ax || ay) { v.adx = ax; v.ady = ay; } };
    if (key === 'laterais') { if (p.pos === 'D' && wide) set(0, 0, 0, -23); if (p.pos === 'M' && !wide) set(0, 3, 0, 0); }
    if (key === 'alas') { if (p.pos === 'M' && wide) set(0, -11, 0, -16); if (p.pos === 'A') set(0, 0, out * 18, 0); if (p.pos === 'D' && wide) set(0, 0, 0, -12); }
    if (key === 'pressao') { d.tactics.line = 'Subida'; }
    if (key === 'contra') { d.tactics.line = 'Recuada'; set(0, 0, 0, p.pos === 'A' ? -10 : p.pos === 'M' && wide ? -11 : 0); }
    if (key === 'meio') { if (p.pos === 'M' && wide) set(-out * 18, 0, -out * 18, -11); if (p.pos === 'D' && wide) set(0, 0, 0, -23); }
  }
}
function arrowBoardHTML(t, d, lock) {
  const spots = boardPlayers(t, d), ins = d.instructions, selId = d.arrowSel;
  const lines = spots.filter(({ p }) => p.pos !== 'G').map(({ p, x, y }) => {
    const [ax, ay] = arrowOf(ins[p.id]); if (!ax && !ay) return '';
    return `<line x1="${x}" y1="${y}" x2="${x + ax}" y2="${y + ay}" class="${selId === p.id ? 'sel' : ''}" marker-end="url(#arrHead)"/>`;
  }).join('');
  const dots = spots.map(({ p, x, y, moved }) => `<button class="dot ${p.pos} ${selId === p.id ? 'sel' : ''} ${moved ? 'moved' : ''}" style="left:${x}%;top:${y}%" ${p.pos === 'G' || lock ? 'disabled' : ''} data-arrow-id="${p.id}" data-x="${x}" data-y="${y}" title="${esc(p.name)} · ${zoneName(p, x, y)}"><i>${p.skill}</i><span>${esc(shortNm(p))}</span></button>`).join('');
  const sp = spots.find(q => q.p.id === selId);
  const taken = g => spots.some(q => q.p.pos !== 'G' && Math.abs(q.x - g.x) < 3 && Math.abs(q.y - g.y) < 3);
  const balls = sp && sp.p.pos !== 'G' && !lock ? GRID.filter(g => !taken(g)).map(g => `<button class="slot-ball" data-slot-x="${g.x}" data-slot-y="${g.y}" style="left:${g.x}%;top:${g.y}%" title="Pôr ${esc(sp.p.name)} aqui"></button>`).join('') : '';
  let knob = '', info = '<p class="muted">Toca num jogador: aparecem as bolas livres da grelha. Toca numa bola (ou arrasta o jogador até ela) para o mudar de sítio.</p>';
  if (sp && sp.p.pos !== 'G') {
    const [ax, ay] = arrowOf(ins[selId]), has = ax || ay;
    const kx = has ? sp.x + ax : sp.x, ky = has ? sp.y + ay : sp.y - 9;
    knob = lock ? '' : `<span class="arrow-knob ${has ? '' : 'new'}" id="arrowKnob" style="left:${kx}%;top:${ky}%" title="Arrasta para onde ele vai quando a equipa tem a bola"></span>`;
    info = `<div><b>${esc(sp.p.name)}</b><div class="muted">${zoneName(sp.p, sp.x, sp.y)}</div></div>
      <p class="muted">${has ? arrowText(ax, ay) : 'Toca numa bola verde para o mudar de sítio. Arrasta a bolinha amarela para onde ele vai quando a equipa tem a bola (fica sempre presa a um ponto da grelha).'}</p>
      ${lock ? '' : `<div class="row">${has ? '<button class="btn small ghost" data-act="arrow-clear">Apagar seta</button>' : ''}${sp.moved ? '<button class="btn small ghost" data-act="board-reset-one">Voltar à posição da formação</button>' : ''}</div>`}`;
  }
  const presets = `<label class="field"><span>Táticas prontas</span><select data-change="board-preset" ${lock ? 'disabled' : ''}><option value="">${d.tactics?.preset ? 'Personalizada' : 'Escolher…'}</option>${PRESETS.map(([k, l]) => `<option value="${k}" ${d.tactics?.preset === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  return `<div class="arrow-wrap"><div class="pitch-board arrow-board" id="arrowBoard" role="group" aria-label="Posições e movimentos dos jogadores"><div class="box top"></div><div class="box bottom"></div><div class="circle"></div>
    <svg class="arrows" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="arrHead" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>${lines}<line id="arrowPreview" x1="0" y1="0" x2="0" y2="0" marker-end="url(#arrHead)" style="display:none"/></svg>
    ${balls}${dots}${knob}</div><div class="arrow-pad">${presets}${info}${spots.some(q => q.moved) && !lock ? '<button class="btn small ghost" data-act="board-reset-all">Repor todas as posições e setas</button>' : ''}</div></div>`;
}
function arrowText(ax, ay) {
  const f = ay < -4 ? (ay < -20 ? 'sobe muito' : 'sobe') : ay > 4 ? (ay > 20 ? 'recua muito' : 'recua') : '';
  const l = ax > 4 ? (ax > 20 ? 'abre muito para a direita' : 'vai para a direita') : ax < -4 ? (ax < -20 ? 'abre muito para a esquerda' : 'vai para a esquerda') : '';
  return 'Com bola: ' + ([f, l].filter(Boolean).join(' e ') || 'fica quase no mesmo sítio') + '.';
}
function redrawArrows(keepPreset) {
  const d0 = tacDraft(); d0.dirty = true; if (!keepPreset && d0.tactics?.preset) d0.tactics.preset = 'custom'; dirtyTag();
  const box = document.getElementById('arrowBoard')?.parentElement; if (!box) return;
  const t = myClub(); box.outerHTML = arrowBoardHTML(t, tacDraft(), locked());
}
changes['board-preset'] = el => { if (!el.value) return; applyPreset(el.value); (tacDraft().tactics ||= {}).preset = el.value; const l = PRESETS.find(x => x[0] === el.value)?.[1]; redrawArrows(true); toast(`${l}: aplicada. Ajusta à vontade e carrega em Guardar tática.`); };
actions['arrow-clear'] = () => { const d = tacDraft(), v = d.instructions[d.arrowSel]; if (v) { delete v.adx; delete v.ady; delete v.mx; delete v.my; } redrawArrows(); };
actions['board-reset-one'] = () => { const d = tacDraft(), v = d.instructions[d.arrowSel]; if (v) { delete v.px; delete v.py; } redrawArrows(); };
actions['board-reset-all'] = () => { applyPreset('base'); redrawArrows(); };
function setArrow(id, px, py) {
  const t = myClub(), d = tacDraft(), sp = boardPlayers(t, d).find(q => q.p.id === id); if (!sp) return;
  const v = (d.instructions[id] ||= {});
  // the arrow ends on a grid point too (front, sides, diagonals)
  const g = nearestSlot(clampN(px, 5, 95), clampN(py, 5, 95)), tx = g ? g.x : px, ty = g ? (g.y === GRID_Y[4] && py < 16 ? 12 : g.y) : py;
  v.adx = Math.round(clampN(tx - sp.x, -ARROW_MAX, ARROW_MAX) * 10) / 10;
  v.ady = Math.round(clampN(ty - sp.y, -ARROW_MAX, ARROW_MAX) * 10) / 10;
  delete v.mx; delete v.my; delete v.role;
  if (Math.hypot(v.adx, v.ady) < 3) { delete v.adx; delete v.ady; }
}
// drag a player = move him; tap a player = select him; drag the yellow knob (or tap the pitch) = his arrow
let arrowDrag = null;
document.addEventListener('pointerdown', e => {
  const board = document.getElementById('arrowBoard'); if (!board || !board.contains(e.target) || locked()) return;
  const r = board.getBoundingClientRect(), pos = ev => [(ev.clientX - r.left) / r.width * 100, (ev.clientY - r.top) / r.height * 100];
  const knob = e.target.closest('#arrowKnob'), dot = e.target.closest('.dot[data-arrow-id]'), ball = e.target.closest('.slot-ball');
  e.preventDefault();
  if (ball) { const d = tacDraft(), v = (d.instructions[d.arrowSel] ||= {}); v.px = Number(ball.dataset.slotX); v.py = Number(ball.dataset.slotY); delete v.role; redrawArrows(); return; }
  if (knob) { arrowDrag = { kind: 'arrow', id: tacDraft().arrowSel, pos, knob }; return; }
  if (dot && !dot.disabled) { arrowDrag = { kind: 'player', id: dot.dataset.arrowId, x: Number(dot.dataset.x), y: Number(dot.dataset.y), pos, dot, moved: false }; return; }
});
document.addEventListener('pointermove', e => {
  const a = arrowDrag; if (!a) return;
  const [px, py] = a.pos(e);
  if (a.kind === 'arrow') {
    const sp = boardPlayers(myClub(), tacDraft()).find(q => q.p.id === a.id); if (!sp) return;
    const ex = sp.x + clampN(clampN(px, 5, 95) - sp.x, -ARROW_MAX, ARROW_MAX), ey = sp.y + clampN(clampN(py, 5, 95) - sp.y, -ARROW_MAX, ARROW_MAX);
    a.knob.style.left = ex + '%'; a.knob.style.top = ey + '%'; a.px = px; a.py = py;
    const ln = document.getElementById('arrowPreview');
    if (ln) { ln.setAttribute('x1', sp.x); ln.setAttribute('y1', sp.y); ln.setAttribute('x2', ex); ln.setAttribute('y2', ey); ln.style.display = ''; }
    return;
  }
  if (Math.hypot(px - a.x, py - a.y) > 3) a.moved = true;
  if (!a.moved) return;
  a.nx = clampN(px, 7, 93); a.ny = clampN(py, 7, 84); // inside the pitch, never in the own goal area (that is the goalkeeper's)
  a.dot.style.left = a.nx + '%'; a.dot.style.top = a.ny + '%'; a.dot.classList.add('dragging');
});
// a cancelled touch (system gesture, call…) drops the drag instead of leaving it stuck to the finger
document.addEventListener('pointercancel', () => { if (arrowDrag) { arrowDrag = null; redrawArrows(); } });
document.addEventListener('pointerup', () => {
  const a = arrowDrag; if (!a) return; arrowDrag = null;
  const d = tacDraft();
  if (a.kind === 'arrow') { if (a.px !== undefined) setArrow(a.id, a.px, a.py); }
  else {
    d.arrowSel = a.id;
    if (!a.moved) return redrawArrows(true);   // just picking a player changes nothing
    if (a.moved) {
      const t = myClub(), spots = boardPlayers(t, d).filter(q => q.p.pos !== 'G');
      const g = nearestSlot(a.nx, a.ny), other = g && spots.find(q => q.p.id !== a.id && Math.abs(q.x - g.x) < 3 && Math.abs(q.y - g.y) < 3);
      if (g) {
        const v = (d.instructions[a.id] ||= {}); v.px = g.x; v.py = g.y; delete v.role;
        if (other) { const o = (d.instructions[other.p.id] ||= {}); o.px = a.x; o.py = a.y; }   // the slot was taken: they swap places
      }
    }
  }
  redrawArrows();
});
const sel = (key, list, val, dis, labels) => `<select data-change="tac" data-key="${key}" ${dis ? 'disabled' : ''}>${list.map((v, i) => `<option value="${v}" ${v === val ? 'selected' : ''}>${labels ? labels[i] : v}</option>`).join('')}</select>`;
// V16: roles (Funções). Each one is a preset of the instructions the engine already understands.
// w = weights of the five stats (speed, pass, shot, defense, keeping); ins = what it sets; out = arrow sign towards the touchline
const ST_NAME = { speed: 'Velocidade', pass: 'Passe', shot: 'Remate', defense: 'Defesa', keeping: 'Guarda-redes' };
const ROLES = {
  G: [
    { k: 'gr', n: 'Guarda-Redes', d: 'Fica na baliza e defende. Simples e seguro.', t: ['Fica na baliza', 'Reposição segura'], w: { keeping: 3, pass: 0.5 }, ins: {} },
    { k: 'grl', n: 'GR Líbero', d: 'Sai da área para cortar bolas nas costas da defesa. Pede bom jogo de pés.', t: ['Sai da área', 'Joga com os pés'], w: { keeping: 2.5, pass: 1, speed: 0.6 }, ins: {} }
  ],
  DW: [
    { k: 'ld', n: 'Lateral Defensivo', d: 'Primeiro defende. Quase não passa do meio-campo.', t: ['Mantém posição', 'Cauteloso'], w: { defense: 2, speed: 1 }, ins: { stay: true, run: -1 } },
    { k: 'lo', n: 'Lateral Ofensivo', d: 'Sobe pelo corredor quando a equipa ataca e volta a defender.', t: ['Sobe pela ala', 'Apoia o ataque'], w: { speed: 1.6, defense: 1.2, pass: 0.8 }, ins: { run: 1, ady: -23 } },
    { k: 'ala', n: 'Ala', d: 'Joga quase como extremo: muito alto e muito aberto. Precisa de pernas.', t: ['Muito alto e aberto', 'Cruza muito'], w: { speed: 2, pass: 1, defense: 0.6 }, ins: { run: 1, ady: -34 } }
  ],
  DC: [
    { k: 'dc', n: 'Defesa Central', d: 'Guarda a zona à frente da baliza e ganha os duelos.', t: ['Fica na zona', 'Ganha duelos'], w: { defense: 2.5, speed: 0.7 }, ins: {} },
    { k: 'dcc', n: 'Central de Cobertura', d: 'Fica sempre atrás dos colegas para cobrir as bolas nas costas.', t: ['Fica atrás', 'Cobre os colegas'], w: { defense: 2, speed: 1.4 }, ins: { stay: true, run: -1 } },
    { k: 'dcm', n: 'Central Marcador', d: 'Persegue o avançado mais perigoso do adversário para onde ele for.', t: ['Homem a homem', 'Agressivo'], w: { defense: 2.4, speed: 1 }, ins: { mark: true } }
  ],
  MC: [
    { k: 'mdf', n: 'Médio Defensivo', d: 'Protege a defesa à frente dos centrais. Recupera bolas e passa simples.', t: ['Protege a defesa', 'Mantém posição'], w: { defense: 2, pass: 1.2 }, ins: { stay: true, run: -1 } },
    { k: 'mc', n: 'Médio Centro', d: 'Liga a defesa ao ataque. Faz um pouco de tudo.', t: ['Equilibrado', 'Distribui o jogo'], w: { pass: 1.8, defense: 1, shot: 0.6 }, ins: {} },
    { k: 'b2b', n: 'Médio Box-to-Box', d: 'Corre de área a área: ajuda a defender e aparece na área para rematar.', t: ['Área a área', 'Aparece na área'], w: { speed: 1.4, pass: 1, defense: 1, shot: 0.8 }, ins: { run: 1 } },
    { k: 'mo', n: 'Médio Ofensivo', d: 'Joga atrás dos avançados, à procura do último passe e do remate de fora.', t: ['Entre linhas', 'Remata de fora'], w: { pass: 1.6, shot: 1.4, speed: 0.6 }, ins: { shoot: 1, ady: -11 } }
  ],
  MW: [
    { k: 'ma', n: 'Médio Ala', d: 'Faz a ala toda: ajuda o lateral e sobe com a bola.', t: ['Ataca e defende', 'Equilibrado'], w: { speed: 1.2, pass: 1.2, defense: 0.8 }, ins: {} },
    { k: 'ext', n: 'Extremo', d: 'Fica aberto e alto, ganha a linha e cruza para a área.', t: ['Junto à linha', 'Desmarca-se nas costas'], w: { speed: 2, pass: 1.2, shot: 0.5 }, ins: { run: 1, ady: -11 } },
    { k: 'ai', n: 'Ala Invertido', d: 'Parte da ala para dentro, à procura do remate com o pé contrário.', t: ['Corta para dentro', 'Remata muito'], w: { shot: 1.6, speed: 1.2, pass: 0.8 }, ins: { shoot: 1, ady: -11, adx: -18 } }
  ],
  A: [
    { k: 'pl', n: 'Ponta de Lança', d: 'Vive na área e remata sempre que pode.', t: ['Na área', 'Remata muito'], w: { shot: 2.4, speed: 0.8 }, ins: { shoot: 1 } },
    { k: 'ar', n: 'Avançado Recuado', d: 'Baixa para receber, segura a bola e lança os colegas.', t: ['Baixa para receber', 'Dá jogo'], w: { pass: 1.6, shot: 1.2 }, ins: { ady: 11 } },
    { k: 'am', n: 'Avançado Móvel', d: 'Foge para as alas e ataca o espaço nas costas da defesa.', t: ['Cai nas alas', 'Ataca o espaço'], w: { speed: 2, shot: 1.2 }, ins: { run: 1, adx: 18 } }
  ]
};
const ROLE_BY_KEY = Object.fromEntries(Object.values(ROLES).flat().map(r => [r.k, r]));
function roleGroup(p, x, y) {
  if (p.pos === 'G') return 'G';
  if (p.pos === 'A') return 'A';
  const wide = x < 30 || x > 70;
  if (p.pos === 'D') return wide ? 'DW' : 'DC';
  return wide && y > 40 && y < 52 ? 'MW' : 'MC';
}
const DEFAULT_ROLE = { G: 'gr', DW: 'lo', DC: 'dc', MC: 'mc', MW: 'ma', A: 'pl' };
function roleOf(ins, p, x, y) {
  const g = roleGroup(p, x, y), v = ins[p.id] || {}, k = v.role;
  const found = ROLES[g].find(r => r.k === k); if (found) return found;
  const def = ROLE_BY_KEY[DEFAULT_ROLE[g]];
  // instructions set by hand (no role picked): call it what it is
  return (v.run || v.shoot || v.stay || v.mark || v.adx || v.ady) ? { ...def, k: 'custom', n: 'Personalizada' } : def;
}
function roleScore(p, r) { const st = p.stats || {}; let s = 0, w = 0; for (const [k, v] of Object.entries(r.w)) { s += (st[k] ?? p.skill) * v; w += v; } return s / w; }
/** 0.5–5 stars for a player in a role, on a fixed scale for the whole game (stats go 1–50):
 *  about 20 in the key stats = 2 stars, 30 = 3½, 40 or more = 5. Out of his position it drops a lot. */
function roleStars(t, p, r, pos) {
  const base = (roleScore(p, r) - 6) / 7 * (p.pos === pos ? 1 : 0.45);
  return Math.max(0.5, Math.min(5, Math.round(base * 2) / 2));
}
function applyRole(pid, r, x) {
  const d = tacDraft(), v = (d.instructions[pid] ||= {});
  for (const k of ['run', 'shoot', 'stay', 'mark', 'adx', 'ady', 'mx', 'my']) delete v[k];
  const out = x < 50 ? -1 : 1;
  for (const [k, val] of Object.entries(r.ins)) v[k] = k === 'adx' ? val * out : val;
  if (v.mark && Object.entries(d.instructions).filter(([id, o]) => id !== pid && o.mark).length >= 2) { delete v.mark; toast('Já tens 2 marcações homem a homem: esta função fica sem marcação.'); }
  v.role = r.k; d.dirty = true;
}
function rolePickerHTML(t, p, x, y) {
  const g = roleGroup(p, x, y), cur = roleOf(tacDraft().instructions, p, x, y);
  const cards = ROLES[g].map(r => {
    const keys = Object.entries(r.w).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const attrs = keys.map(k => { const v = p.stats?.[k] ?? '?'; return `<span class="ra ${v >= p.skill ? 'good' : ''}">${ST_NAME[k]} <b>${v}</b></span>`; }).join('');
    return `<button class="role-card ${r.k === cur.k ? 'on' : ''}" data-act="role-set" data-id="${p.id}" data-role="${r.k}" data-x="${x}"><div class="rc-top"><span class="rc-radio"></span><b>${r.n}</b>${starsHTML(roleStars(t, p, r, p.pos))}</div><div class="rc-traits">${r.t.map(s => `<span>${s}</span>`).join('')}</div><p class="muted">${r.d}</p><div class="rc-attrs"><span class="muted">Atributos chave:</span> ${attrs}</div></button>`;
  }).join('');
  return `<p class="muted" style="margin:0 0 10px">${esc(p.name)} · ${slotLabel(p, x, y)}. A função muda o que ele faz em campo (subir, rematar, ficar atrás, marcar, para onde vai com bola).</p><div class="role-cards">${cards}</div>`;
}
actions['role-open'] = el => {
  const t = myClub(), sq = draft(); const sp = boardSpots(t, sq).find(q => q.p.id === el.dataset.id); if (!sp) return;
  modal('Função', rolePickerHTML(t, sp.p, sp.x, sp.y));
};
actions['role-set'] = el => {
  const r = ROLE_BY_KEY[el.dataset.role]; if (!r || locked()) return;
  applyRole(el.dataset.id, r, Number(el.dataset.x)); closeModal(); emit('rerender'); toast(`Função: ${r.n}.`);
};
// V16: the eleven as a list beside the pitch (FM style): slot, player, fit stars, condition, strength
function slotLabel(p, x, y) {
  if (p.pos === 'G') return 'GR';
  const side = x < 30 ? ' (E)' : x > 70 ? ' (D)' : ' (C)';
  if (p.pos === 'D') return 'D' + side;
  if (p.pos === 'A') return 'PL' + (side === ' (C)' ? '' : side);
  if (y >= 52) return 'MD' + (side === ' (C)' ? '' : side);
  if (y <= 40) return 'MO' + (side === ' (C)' ? '' : side);
  return side === ' (C)' ? 'MC' : 'M' + side;
}
function starsHTML(v) {
  const full = Math.floor(v), half = v - full >= 0.5;
  return `<span class="stars" title="${v.toFixed(1)} de 5">${'<i class="st f"></i>'.repeat(full)}${half ? '<i class="st h"></i>' : ''}${'<i class="st"></i>'.repeat(5 - full - (half ? 1 : 0))}</span>`;
}
function elevenListHTML(t, sq, lock) {
  const spots = boardSpots(t, sq);
  const rows = spots.map(({ p, x, y }) => {
    const cond = p.fitness ?? 100, lvl = cond < 60 ? 'low' : cond < 80 ? 'mid' : '';
    const same = t.players.filter(q => q.pos === p.pos).sort((a, b) => b.skill - a.skill);
    const opts = same.map(q => `<option value="${q.id}" ${q.id === p.id ? 'selected' : ''}>${esc(q.name)} · ${q.skill}${q.injury > 0 ? ' · lesionado' : q.susp > 0 ? ' · castigado' : ''}${sq.lineup.includes(q.id) && q.id !== p.id ? ' · titular' : ''}</option>`).join('');
    const tag = availTag(p, true);
    const role = roleOf(tacDraft().instructions, p, x, y);
    return `<div class="xi-row ${sq.sel === p.id ? 'sel' : ''}"><span class="xi-slot pos-${p.pos}">${slotLabel(p, x, y)}</span><select class="xi-pick" data-change="xi-pick" data-id="${p.id}" aria-label="Jogador para ${slotLabel(p, x, y)}" ${lock ? 'disabled' : ''}>${opts}</select><button class="xi-role" data-act="role-open" data-id="${p.id}" ${lock ? 'disabled' : ''} title="Escolher a função">${role.n} ▾</button>${starsHTML(roleStars(t, p, role, p.pos))}<span class="cbar ${lvl}" title="Condição ${cond}%"><i style="width:${Math.max(0, Math.min(100, cond))}%"></i></span><b class="xi-sk" title="Força">${p.skill}</b>${tag}</div>`;
  }).join('');
  const bench = sortSquad(t.players.filter(p => !sq.lineup.includes(p.id)));
  const chips = bench.map(p => `<button class="bench-chip ${sq.sel === p.id ? 'sel' : ''}" data-act="pick" data-id="${p.id}" ${lock ? 'disabled' : ''} title="${esc(p.name)} · força ${p.skill} · condição ${p.fitness ?? 100}%${p.injury > 0 ? ' · lesionado' : p.susp > 0 ? ' · castigado' : ''}">${posChip(p)}<span>${esc(shortNm(p))}</span><b>${p.skill}</b>${p.injury > 0 ? '<i class="inj" aria-label="lesionado">+</i>' : p.susp > 0 ? '<i class="card-r" aria-label="castigado"></i>' : ''}</button>`).join('');
  return `<div class="xi-list">${rows}</div><h4 class="xi-h">Suplentes e restantes <span class="muted">· toca num e depois num titular para trocar</span></h4><div class="bench-chips">${chips}</div>`;
}
changes['xi-pick'] = el => {
  const t = myClub(), d = draft(); if (!t || locked()) return;
  const out = el.dataset.id, inn = el.value; if (out === inn) return;
  const a = d.lineup.indexOf(out), b = d.lineup.indexOf(inn);
  if (b >= 0) { [d.lineup[a], d.lineup[b]] = [d.lineup[b], d.lineup[a]]; moveIns(out, inn, true); } else { d.lineup[a] = inn; moveIns(out, inn); }
  d.sel = null; d.dirty = true; emit('rerender');
};
// V16: the Onze board in three views — where each player defends (Sem bola), where he goes when we have the ball (Com bola), or both
const PHASES = [['com', 'Com bola'], ['sem', 'Sem bola'], ['ambos', 'Ambos']];
function phaseOf() { const v = localStorage.getItem('rf-tac-phase'); return PHASES.some(([k]) => k === v) ? v : 'ambos'; }
function phaseBoardHTML(t, sq, d) {
  const phase = phaseOf(), ins = d.instructions, x = d.tactics || {};
  const lineShift = x.line === 'Recuada' ? 6 : x.line === 'Subida' ? -5 : 0;
  const clampP = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const pts = boardPlayers(t, d).map(sp => {
    const [ax, ay] = sp.p.pos === 'G' ? [0, 0] : arrowOf(ins[sp.p.id]);
    const def = { x: sp.x, y: sp.p.pos === 'G' ? sp.y : clampP(sp.y + lineShift, 8, 86) };
    const att = { x: clampP(sp.x + ax, 5, 95), y: clampP(sp.y + ay, 5, 90) };
    return { ...sp, def, att, moves: Math.hypot(att.x - def.x, att.y - def.y) > 2 };
  });
  const dot = (p, pos, ghost) => `<button class="dot ${p.pos} ${ghost ? 'ghost' : ''} ${sq.sel === p.id ? 'sel' : ''} ${(p.fitness ?? 100) < 80 ? 'tired' : ''} ${unavailable(p) ? 'unav' : ''}" style="left:${pos.x}%;top:${pos.y}%" ${ghost ? 'tabindex="-1" aria-hidden="true"' : `data-act="pick" data-id="${p.id}"`} title="${esc(p.name)} · força ${p.skill}${p.injury > 0 ? ' · lesionado' : p.susp > 0 ? ' · castigado' : ''}"><i>${p.skill}</i><span>${esc(shortNm(p))}</span></button>`;
  let lines = '', dots = '';
  if (phase === 'ambos') {
    lines = pts.filter(q => q.moves).map(q => `<line x1="${q.def.x}" y1="${q.def.y}" x2="${q.att.x}" y2="${q.att.y}" marker-end="url(#phHead)"/>`).join('');
    dots = pts.map(q => (q.moves ? dot(q.p, q.def, true) : '') + dot(q.p, q.att, false)).join('');
  } else dots = pts.map(q => dot(q.p, phase === 'com' ? q.att : q.def, false)).join('');
  const seg = `<div class="seg phase-seg" role="tablist">${PHASES.map(([k, l]) => `<button role="tab" class="${phase === k ? 'on' : ''}" aria-selected="${phase === k}" data-act="tac-phase" data-phase="${k}">${l}</button>`).join('')}</div>`;
  const help = phase === 'sem' ? 'Onde cada jogador fica quando o adversário tem a bola (a linha defensiva sobe ou desce o bloco).' : phase === 'com' ? 'Para onde cada jogador vai quando a tua equipa tem a bola (setas e funções).' : 'Círculo apagado: sem bola. Círculo cheio: com bola. A linha mostra o caminho entre os dois.';
  return `${seg}<div class="pitch-board phase-${phase}" role="group" aria-label="Onze titular"><div class="box top"></div><div class="box bottom"></div><div class="circle"></div><svg class="phase-lines" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><marker id="phHead" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>${lines}</svg>${dots}</div><p class="muted phase-help">${help}</p>`;
}
actions['tac-phase'] = el => { localStorage.setItem('rf-tac-phase', el.dataset.phase); emit('rerender'); };
// V16: header meters (Intensidade · Risco · Eficácia) and the assistant's advice, worked out from the draft tactic
function xiInfo(t, sq, d) {
  return boardPlayers(t, d).map(sp => ({ ...sp, role: roleOf(d.instructions, sp.p, sp.x, sp.y) }));
}
function tacMeters(t, sq, d) {
  const x = d.tactics || {}, xi = xiInfo(t, sq, d), ins = d.instructions;
  const runners = xi.filter(q => (ins[q.p.id]?.run | 0) > 0).length;
  const stayers = xi.filter(q => ins[q.p.id]?.stay).length;
  const cl = v => Math.max(0, Math.min(10, Math.round(v)));
  let i = { Baixa: 2, Normal: 5, Alta: 8 }[sq.intensity] ?? 5; const iWhy = [`intensidade ${sq.intensity.toLowerCase()}`];
  if (x.tempo === 'Rápido') { i += 1; iWhy.push('ritmo rápido'); } else if (x.tempo === 'Lento') { i -= 1; iWhy.push('ritmo lento'); }
  if (x.line === 'Subida') { i += 1; iWhy.push('linha subida'); }
  if (runners) { i += runners * 0.3; iWhy.push(`${runners} jogador(es) a subir muito`); }
  let r = { Defender: 2, Normal: 4, Atacar: 7 }[sq.mentality] ?? 4; const rWhy = [`mentalidade ${sq.mentality.toLowerCase()}`];
  if (x.line === 'Subida') { r += 1.5; rWhy.push('linha subida'); } else if (x.line === 'Recuada') { r -= 1; rWhy.push('linha recuada'); }
  if (x.trap) { r += 1.5; rWhy.push('armadilha de fora de jogo'); }
  if (x.pass === 'Direto') { r += 0.5; rWhy.push('passe direto'); }
  if (runners > 2) { r += (runners - 2) * 0.5; rWhy.push('muita gente a subir'); }
  if (stayers) { r -= stayers * 0.4; rWhy.push(`${stayers} a ficar atrás`); }
  const stars = xi.map(q => roleStars(t, q.p, q.role, q.p.pos));
  const e = stars.reduce((a, b) => a + b, 0) / Math.max(1, stars.length) * 2;
  return [
    { k: 'Intensidade', v: cl(i), why: `Cansa mais quanto mais alto. Vem de: ${iWhy.join(', ')}.` },
    { k: 'Risco', v: cl(r), why: `Mais golos a favor e contra quanto mais alto. Vem de: ${rWhy.join(', ')}.` },
    { k: 'Eficácia', v: cl(e), why: `Média das estrelas dos 11 nas funções escolhidas (${(e / 2).toFixed(1)} de 5).` }
  ];
}
function metersHTML(ms) {
  return `<div class="tac-meters">${ms.map(m => `<div class="tm" title="${esc(m.why)}"><span>${m.k}</span><span class="tm-bar tm-${m.k === 'Eficácia' ? 'eff' : m.v >= 7 ? 'hi' : m.v <= 3 ? 'lo' : 'mid'}">${Array.from({ length: 10 }, (_, j) => `<i class="${j < m.v ? 'on' : ''}"></i>`).join('')}</span><b>${m.v}</b></div>`).join('')}</div>`;
}
function adviceList(t, sq, d) {
  const x = d.tactics || {}, xi = xiInfo(t, sq, d), ins = d.instructions, out = [];
  const outfield = t.players.filter(p => p.pos !== 'G').map(p => p.stats?.speed ?? p.skill).sort((a, b) => a - b);
  const med = outfield[Math.floor(outfield.length / 2)] || 20;
  const cbs = xi.filter(q => q.p.pos === 'D' && roleGroup(q.p, q.x, q.y) === 'DC');
  const slowCB = cbs.filter(q => (q.p.stats?.speed ?? q.p.skill) < med * 0.88);
  if ((x.line === 'Subida' || x.trap) && slowCB.length) out.push({ lvl: 'warn', txt: `${slowCB.length > 1 ? 'Os centrais' : 'O central'} ${slowCB.map(q => q.p.name.split(' ').slice(-1)[0]).join(' e ')} ${slowCB.length > 1 ? 'são lentos' : 'é lento'} para jogar com ${x.trap ? 'a armadilha de fora de jogo' : 'a linha subida'}. Uma bola nas costas e o avançado fica isolado.` });
  for (const q of xi) {
    const cond = q.p.fitness ?? 100;
    if (unavailable(q.p)) out.push({ lvl: 'bad', txt: `${q.p.name} está ${q.p.susp > 0 ? 'castigado' : 'lesionado'} e está no onze: não vai poder jogar.` });
    else if (cond < 75) {
      const alt = t.players.filter(b => !sq.lineup.includes(b.id) && b.pos === q.p.pos && !unavailable(b) && (b.fitness ?? 100) >= 90 && b.skill >= q.p.skill - 3).sort((a, b) => b.skill - a.skill)[0];
      out.push({ lvl: 'warn', txt: `${q.p.name} está cansado (${cond}%).${alt ? ` ${alt.name} (força ${alt.skill}) está fresco no banco.` : ''}` });
    }
    const st = roleStars(t, q.p, q.role, q.p.pos);
    const best = ROLES[roleGroup(q.p, q.x, q.y)].map(r => ({ r, s: roleStars(t, q.p, r, q.p.pos) })).sort((a, b) => b.s - a.s)[0];
    if (best && best.r.k !== q.role.k && best.s - st >= 1) out.push({ lvl: 'tip', txt: `${q.p.name} rende mais como ${best.r.n} (${best.s} ★) do que como ${q.role.n} (${st} ★).` });
  }
  const takers = xi.filter(q => q.p.pos !== 'G');
  const bestBy = k => [...takers].sort((a, b) => (b.p.stats?.[k] ?? 0) - (a.p.stats?.[k] ?? 0))[0]?.p;
  for (const [k, stat, label] of [['corner', 'pass', 'cantos'], ['fk', 'pass', 'livres'], ['pen', 'shot', 'penáltis']]) {
    const id = x.setp?.[k]; if (!id) continue;
    const cur = t.players.find(p => p.id === id), b = bestBy(stat);
    if (cur && b && b.id !== cur.id && (b.stats?.[stat] ?? 0) - (cur.stats?.[stat] ?? 0) >= 5) out.push({ lvl: 'tip', txt: `Nos ${label}, ${b.name} (${stat === 'pass' ? 'passe' : 'remate'} ${b.stats[stat]}) é melhor do que ${cur.name} (${cur.stats[stat]}).` });
  }
  const mids = xi.filter(q => q.p.pos === 'M');
  if (sq.mentality === 'Atacar' && mids.length && !mids.some(q => ins[q.p.id]?.stay || q.role.k === 'mdf') && xi.filter(q => (ins[q.p.id]?.run | 0) > 0).length >= 3) out.push({ lvl: 'warn', txt: 'Estás a atacar com muita gente e nenhum médio fica atrás. Um Médio Defensivo protege a defesa nos contra-ataques.' });
  if (sq.intensity === 'Alta' && xi.filter(q => (q.p.fitness ?? 100) < 85).length >= 4) out.push({ lvl: 'warn', txt: 'Vários titulares já vêm cansados. Com intensidade alta vão quebrar na 2.ª parte.' });
  return out;
}
function adviceHTML(list) {
  if (!list.length) return `<div class="advice ok"><b>Conselho do adjunto</b><span>Nada a apontar. A equipa está bem montada.</span></div>`;
  const ico = { bad: '⛔', warn: '⚠️', tip: '💡' };
  const first = list.slice(0, 3), rest = list.slice(3);
  return `<div class="advice"><b>Conselho do adjunto</b><ul>${first.map(a => `<li class="${a.lvl}">${ico[a.lvl]} ${esc(a.txt)}</li>`).join('')}</ul>${rest.length ? `<details><summary>Mais ${rest.length}</summary><ul>${rest.map(a => `<li class="${a.lvl}">${ico[a.lvl]} ${esc(a.txt)}</li>`).join('')}</ul></details>` : ''}</div>`;
}
// V16: saved tactics (Tática 1/2/3) — load one into the editor, or keep the current one in a slot
function slotsHTML(t, sq, lock) {
  const slots = t.tacticSlots || [], act = Number.isInteger(S.drafts.slot) ? S.drafts.slot : t.activeSlot;
  const btns = [0, 1, 2].map(i => {
    const sl = slots[i];
    return sl ? `<button class="slot ${act === i ? 'on' : ''}" data-act="slot-load" data-i="${i}" ${lock ? 'disabled' : ''} title="Carregar esta tática"><b>${i + 1}</b><span>${esc(sl.formation)} · ${esc(sl.mentality)}</span></button>`
      : `<button class="slot empty" data-act="slot-save" data-i="${i}" ${lock ? 'disabled' : ''} title="Guardar aqui a tática atual"><b>${i + 1}</b><span>vazia · guardar aqui</span></button>`;
  }).join('');
  const save = Number.isInteger(act) && slots[act] ? `<button class="btn small ghost" data-act="slot-save" data-i="${act}" ${lock ? 'disabled' : ''}>Atualizar Tática ${act + 1}</button><button class="btn small ghost" data-act="slot-del" data-i="${act}" ${lock ? 'disabled' : ''} title="Apagar esta tática guardada">Apagar</button>` : '';
  return `<div class="tac-slots"><span class="muted">Táticas guardadas</span>${btns}${save}</div>`;
}
function slotFromDraft(t) {
  const sq = draft(), d = tacDraft();
  return { formation: sq.formation, mentality: sq.mentality, intensity: sq.intensity, tactics: d.tactics, instructions: d.instructions, planB: d.planB };
}
async function postAll(extra, msg) {
  const t = myClub(), sq = draft(), d = tacDraft();
  const issue = lineupIssue(t, sq); if (issue) { toast(issue); return null; }
  const r = await run(() => post('tactics', { formation: sq.formation, mentality: sq.mentality, intensity: sq.intensity, lineup: sq.lineup, tactics: d.tactics, instructions: d.instructions, planB: d.planB, ...extra }), msg);
  if (r) { S.drafts.squad = null; S.drafts.tac = null; S.drafts.slot = null; }
  return r;
}
actions['slot-save'] = el => {
  const t = myClub(), i = Number(el.dataset.i), slots = [...(t.tacticSlots || [null, null, null])];
  while (slots.length < 3) slots.push(null);
  slots[i] = { ...slotFromDraft(t), name: `Tática ${i + 1}` };
  postAll({ slots, activeSlot: i }, `Guardada como Tática ${i + 1}.`);
};
actions['slot-del'] = el => {
  const t = myClub(), i = Number(el.dataset.i), slots = [...(t.tacticSlots || [])]; slots[i] = null;
  postAll({ slots, activeSlot: null }, `Tática ${i + 1} apagada.`);
};
actions['slot-load'] = el => {
  const t = myClub(), i = Number(el.dataset.i), sl = t.tacticSlots?.[i]; if (!sl) return;
  const sq = draft(), d = tacDraft();
  if (sq.formation !== sl.formation) { sq.formation = sl.formation; sq.lineup = bestEleven(t, sl.formation); }
  sq.mentality = sl.mentality; sq.intensity = sl.intensity; sq.dirty = true;
  d.tactics = JSON.parse(JSON.stringify(sl.tactics || {})); d.instructions = JSON.parse(JSON.stringify(sl.instructions || {}));
  d.planB = JSON.parse(JSON.stringify(sl.planB || { enabled: false, when: 'losing', minute: 60, set: {} })); d.dirty = true;
  S.drafts.slot = i; emit('rerender'); toast(`Tática ${i + 1} carregada. Carrega em Guardar para a usar.`);
};
const TAC_TABS = [['onze', 'Onze'], ['instrucoes', 'Instruções'], ['bolas', 'Bolas paradas'], ['planob', 'Plano B']];
const isDirty = () => !!(S.drafts.squad?.dirty || S.drafts.tac?.dirty);
function dirtyTag() {
  const el = document.getElementById('tacDirty'); if (el) el.hidden = !isDirty();
  // meters and advice follow every change straight away
  const t = myClub(), mt = document.querySelector('.tac-meters'), ad = document.querySelector('.advice');
  if (t && mt) mt.outerHTML = metersHTML(tacMeters(t, draft(), tacDraft()));
  if (t && ad) ad.outerHTML = adviceHTML(adviceList(t, draft(), tacDraft()));
}
register('tatica', {
  label: 'Tática', title: 'Tática',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const sq = draft(), d = tacDraft(), lock = locked(), x = d.tactics, pb = d.planB, ps = pb.set, issue = lineupIssue(t, sq);
    const tab = TAC_TABS.some(([k]) => k === S.params.tatica) ? S.params.tatica : 'onze';
    const xi = sq.lineup.map(id => t.players.find(p => p.id === id)).filter(Boolean);
    const opts = (list, v) => list.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('');
    const bar = `<div class="tac-bar">
      <label class="field"><span>Formação</span><select data-change="sq-formation" ${lock ? 'disabled' : ''}>${opts(Object.keys(S.world.formations), sq.formation)}</select></label>
      <label class="field"><span>Mentalidade</span><select data-change="sq-mentality" ${lock ? 'disabled' : ''}>${opts(['Defender', 'Normal', 'Atacar'], sq.mentality)}</select></label>
      <label class="field"><span>Intensidade</span><select data-change="sq-intensity" ${lock ? 'disabled' : ''}>${opts(['Baixa', 'Normal', 'Alta'], sq.intensity)}</select></label>
      <div class="tac-bar-btns"><span class="tag amber" id="tacDirty" ${isDirty() ? '' : 'hidden'}>por guardar</span><button class="btn" data-act="best-xi" ${lock ? 'disabled' : ''}>Melhor onze</button><button class="btn ghost" data-act="tac-undo" ${lock ? 'disabled' : ''} title="Voltar à tática guardada">Anular</button><button class="btn primary" data-act="save-tactics" ${lock || issue ? 'disabled' : ''}>Guardar</button></div></div>`;
    let body = '';
    if (tab === 'onze') {
      const spots = boardSpots(t, sq);
      const board = phaseBoardHTML(t, sq, d);
      body = `<div class="board-wrap"><div>${board}<p class="muted" style="margin-top:4px">Toca num titular e depois noutro jogador para trocar, ou escolhe na lista. As setas e as posições mudam-se no separador Instruções.</p></div>${panel('Onze titular', elevenListHTML(t, sq, lock))}</div>`;
    } else if (tab === 'instrucoes') {
      const team = Object.entries({ line: 'Linha defensiva', tempo: 'Ritmo', width: 'Largura', pass: 'Estilo de passe' }).map(([k, l]) => `<label class="field"><span>${l}</span>${sel('tactics.' + k, T_OPTS[k], x[k] || (k === 'pass' ? 'Misto' : 'Normal'), lock)}</label><p class="muted">${T_HELP[k]}</p>`).join('') +
        `<label class="check"><input type="checkbox" data-change="tac" data-key="tactics.trap" ${x.trap ? 'checked' : ''} ${lock ? 'disabled' : ''}> Armadilha de fora de jogo</label><p class="muted">A defesa sobe toda ao mesmo tempo. Apanha muitos foras de jogo, mas quando falha o avançado fica isolado.</p>`;
      const ins = d.instructions;
      const rowSel = (pid, key, list, val) => `<select data-change="ins" data-id="${pid}" data-key="${key}" aria-label="${key}" ${lock ? 'disabled' : ''}>${list.map(([v, l]) => `<option value="${v}" ${String(val) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      const players = `<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Pos.</th><th>Subir no ataque</th><th>Rematar</th><th>Fica atrás</th><th>Homem a homem</th></tr></thead><tbody>${xi.filter(p => p.pos !== 'G').map(p => { const v = ins[p.id] || {}; return `<tr><td>${esc(p.name)}</td><td>${posChip(p)}</td><td>${rowSel(p.id, 'run', [[-1, 'Menos'], [0, 'Normal'], [1, 'Mais']], v.run || 0)}</td><td>${rowSel(p.id, 'shoot', [[-1, 'Menos'], [0, 'Normal'], [1, 'Mais']], v.shoot || 0)}</td><td><input type="checkbox" data-change="ins" data-id="${p.id}" data-key="stay" ${v.stay ? 'checked' : ''} ${lock ? 'disabled' : ''}></td><td><input type="checkbox" data-change="ins" data-id="${p.id}" data-key="mark" ${v.mark ? 'checked' : ''} ${lock ? 'disabled' : ''}></td></tr>`; }).join('')}</tbody></table></div>`;
      body = panel('Quadro tático', arrowBoardHTML(t, d, lock) + '<p class="muted" style="padding:0 14px 12px">Arrasta um jogador para o pores onde quiseres. Toca num jogador e arrasta a bolinha amarela (ou toca no campo) para desenhar a seta: é para onde ele vai quando a tua equipa tem a bola.</p>') +
        `<div class="cols">${panel('Instruções de equipa', `<div class="stack">${team}</div>`)}${panel('Instruções por jogador', players + '<p class="muted" style="padding:10px 14px">Homem a homem: segue o avançado mais perigoso do adversário (máximo de 2 jogadores).</p>', '', true)}</div>`;
    } else if (tab === 'bolas') {
      const taker = (k, label, stat) => `<label class="field"><span>${label}</span><select data-change="tac" data-key="setp.${k}" ${lock ? 'disabled' : ''}><option value="">Automático</option>${xi.filter(p => p.pos !== 'G').map(p => `<option value="${p.id}" ${x.setp?.[k] === p.id ? 'selected' : ''}>${esc(p.name)} · ${stat === 'shot' ? 'remate' : 'passe'} ${p.stats?.[stat] ?? '?'}</option>`).join('')}</select></label>`;
      body = panel('Bolas paradas', `<div class="stack">${taker('corner', 'Cantos', 'pass')}${taker('fk', 'Livres', 'pass')}${taker('pen', 'Penáltis', 'shot')}<label class="check"><input type="checkbox" data-change="tac" data-key="tactics.cornerCB" ${x.cornerCB ? 'checked' : ''} ${lock ? 'disabled' : ''}> Centrais sobem à área nos cantos</label></div>`);
    } else {
      body = panel('Plano B', `<label class="check"><input type="checkbox" data-change="tac" data-key="planB.enabled" ${pb.enabled ? 'checked' : ''} ${lock ? 'disabled' : ''}> Ativar plano B</label><p class="muted">Muda a tática sozinho durante o jogo quando a condição se cumpre, mesmo que não estejas a ver.</p>
      <div class="fields"><label class="field"><span>Quando</span>${sel('planB.when', ['losing', 'drawing', 'winning'], pb.when, lock, ['A perder', 'Empatado', 'A ganhar'])}</label><label class="field"><span>A partir do minuto</span><input type="number" min="20" max="85" value="${pb.minute || 60}" data-change="tac" data-key="planB.minute" ${lock ? 'disabled' : ''}></label>
      <label class="field"><span>Mentalidade</span>${sel('planB.set.m', ['Defender', 'Normal', 'Atacar'], ps.m || 'Atacar', lock)}</label><label class="field"><span>Intensidade</span>${sel('planB.set.i', ['Baixa', 'Normal', 'Alta'], ps.i || 'Alta', lock)}</label>
      ${Object.entries({ line: 'Linha', tempo: 'Ritmo', width: 'Largura', pass: 'Passe' }).map(([k, l]) => `<label class="field"><span>${l}</span>${sel('planB.set.' + k, T_OPTS[k], ps[k] || 'Normal', lock)}</label>`).join('')}</div>`);
    }
    return head('Tática', 'O onze, as instruções, as bolas paradas e o plano B, tudo num sítio. Só conta depois de carregar em Guardar.') +
      (lock ? '<div class="notice">Estás pronto para a jornada. Para mudar a equipa, carrega no botão em cima e volta a preparar.</div>' : '') +
      kickoffNotice() + opponentStrip() + slotsHTML(t, sq, lock) + bar + metersHTML(tacMeters(t, sq, d)) + (issue ? `<div class="notice red">${esc(issue)}</div>` : '') + adviceHTML(adviceList(t, sq, d)) + tabs('tatica', TAC_TABS, tab) + body;
  }
});
actions['tac-undo'] = () => { S.drafts.squad = null; S.drafts.tac = null; S.drafts.slot = null; emit('rerender'); toast('Voltaste à tática guardada.'); };
changes.tac = el => {
  const d = tacDraft(); d.dirty = true; const path = String(el.dataset.key || '').split('.');
  if (path.some(k => k === '__proto__' || k === 'constructor' || k === 'prototype')) return;   // no prototype pollution through data-key
  let o = d; for (const k of path.slice(0, -1)) o = (o[k] ||= {});
  const k = path.at(-1);
  o[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
  if (path[1] === 'setp' && !el.value) delete o[k];
  dirtyTag();
};
changes.ins = el => {
  const BAD = new Set(['__proto__', 'constructor', 'prototype']); if (BAD.has(el.dataset.id) || BAD.has(el.dataset.key)) return;
  const d = tacDraft(); d.dirty = true; const v = (d.instructions[el.dataset.id] ||= {}); const k = el.dataset.key; delete v.role;
  if (k === 'mark' && el.checked && Object.values(d.instructions).filter(x => x.mark).length >= 2) { el.checked = false; return toast('Máximo de 2 marcações homem a homem.'); }
  v[k] = el.type === 'checkbox' ? el.checked : Number(el.value);
  dirtyTag();
};
actions['save-tactics'] = () => postAll(Number.isInteger(S.drafts.slot) ? { activeSlot: S.drafts.slot } : {}, 'Onze e tática guardados.');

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
