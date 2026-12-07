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

// ---------------------------------------------------------------- squad (the eleven is chosen in Tática)
function squadTable(t, d, pickable) {
  const rows = sortSquad(t.players).map(p => {
    const xi = d.lineup.includes(p.id);
    const cond = p.fitness ?? 100;
    const state = p.injury > 0 ? `<span class="tag red">lesão ${p.injury}j</span>` : p.loan ? `<span class="tag">emprestado</span>` : p.listPrice ? `<span class="tag amber">à venda</span>` : '';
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
    const ph = x.physio || {}, injured = t.players.filter(p => p.injury > 0);
    return head('Plantel', 'Todos os teus jogadores. O onze titular e a tática escolhem-se no ecrã Tática.', `<button class="btn primary" data-act="go" data-screen="tatica">Escolher o onze</button>`) +
      `<div class="cols wide-left"><div>${panel(`Plantel · ${t.players.length} jogadores`, squadTable(t, d, false), '', true)}</div><div>
        ${panel('Capitães', `<div class="stack"><label class="field"><span>Capitão</span><select id="capSel" ${lock ? 'disabled' : ''}>${capOpts(t.captainId)}</select></label><label class="field"><span>Subcapitão</span><select id="viceSel" ${lock ? 'disabled' : ''}>${capOpts(t.viceId)}</select></label><button class="btn small" data-act="save-captains" ${lock ? 'disabled' : ''}>Guardar capitães</button></div>`)}
        ${panel('Departamento médico', `<p class="muted">Fisioterapia recupera a condição física de todo o plantel, uma vez por jornada.</p><button class="btn small" data-act="physio" data-kind="team" ${ph.done || lock ? 'disabled' : ''}>${ph.done ? 'Fisioterapia feita' : 'Fisioterapia · ' + money(ph.cost)}</button>${injured.map(p => `<div class="row between" style="margin-top:8px"><span>${esc(p.name)} · ${p.injury} jornada(s)</span><button class="btn small ghost" data-act="physio" data-kind="treat" data-id="${p.id}" ${lock ? 'disabled' : ''}>Tratar · ${money(ph.treat?.[p.id])}</button></div>`).join('')}`)}
      </div></div>`;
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
    const set = (dx, dy, ax, ay) => { if (dx || dy) { v.px = clampN(x + dx, 7, 93); v.py = clampN(y + dy, 7, 84); } if (ax || ay) { v.adx = ax; v.ady = ay; } };
    if (key === 'laterais') { if (p.pos === 'D' && wide) set(0, 0, out * 2, -26); if (p.pos === 'M' && !wide) set(0, 3, 0, 0); }
    if (key === 'alas') { if (p.pos === 'M' && wide) set(out * 4, -4, out * 3, -18); if (p.pos === 'A') set(0, 0, out * 10, -6); if (p.pos === 'D' && wide) set(0, 0, 0, -12); }
    if (key === 'pressao') { set(0, p.pos === 'D' ? -8 : -7, 0, p.pos === 'A' ? -6 : 0); }
    if (key === 'contra') { set(0, p.pos === 'A' ? 0 : 7, 0, p.pos === 'A' ? -14 : p.pos === 'M' && wide ? -16 : 0); }
    if (key === 'meio') { if (p.pos === 'M' && wide) set(-out * 12, 0, -out * 6, -12); if (p.pos === 'D' && wide) set(0, 0, 0, -18); if (p.pos === 'A') set(-out * 4, 0, 0, -6); }
  }
}
function arrowBoardHTML(t, d, lock) {
  const spots = boardPlayers(t, d), ins = d.instructions, selId = d.arrowSel;
  const lines = spots.filter(({ p }) => p.pos !== 'G').map(({ p, x, y }) => {
    const [ax, ay] = arrowOf(ins[p.id]); if (!ax && !ay) return '';
    return `<line x1="${x}" y1="${y}" x2="${x + ax}" y2="${y + ay}" class="${selId === p.id ? 'sel' : ''}" marker-end="url(#arrHead)"/>`;
  }).join('');
  const dots = spots.map(({ p, x, y, moved }) => `<button class="dot ${p.pos} ${selId === p.id ? 'sel' : ''} ${moved ? 'moved' : ''}" style="left:${x}%;top:${y}%" ${p.pos === 'G' || lock ? 'disabled' : ''} data-arrow-id="${p.id}" data-x="${x}" data-y="${y}" title="${esc(p.name)} · ${zoneName(p, x, y)}"><i>${p.skill}</i><span>${esc(p.name.split(' ').slice(-1)[0])}</span></button>`).join('');
  const sp = spots.find(q => q.p.id === selId);
  let knob = '', info = '<p class="muted">Arrasta um jogador para o mudar de sítio. Toca num jogador para lhe pôr uma seta.</p>';
  if (sp && sp.p.pos !== 'G') {
    const [ax, ay] = arrowOf(ins[selId]), has = ax || ay;
    const kx = has ? sp.x + ax : sp.x, ky = has ? sp.y + ay : sp.y - 9;
    knob = lock ? '' : `<span class="arrow-knob ${has ? '' : 'new'}" id="arrowKnob" style="left:${kx}%;top:${ky}%" title="Arrasta para onde ele vai quando a equipa tem a bola"></span>`;
    info = `<div><b>${esc(sp.p.name)}</b><div class="muted">${zoneName(sp.p, sp.x, sp.y)}</div></div>
      <p class="muted">${has ? arrowText(ax, ay) : 'Arrasta a bolinha amarela, ou clica no campo, para onde ele vai quando a equipa tem a bola.'}</p>
      ${lock ? '' : `<div class="row">${has ? '<button class="btn small ghost" data-act="arrow-clear">Apagar seta</button>' : ''}${sp.moved ? '<button class="btn small ghost" data-act="board-reset-one">Voltar à posição da formação</button>' : ''}</div>`}`;
  }
  const presets = `<label class="field"><span>Táticas prontas</span><select data-change="board-preset" ${lock ? 'disabled' : ''}><option value="">Escolher…</option>${PRESETS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>`;
  return `<div class="arrow-wrap"><div class="pitch-board arrow-board" id="arrowBoard" role="group" aria-label="Posições e movimentos dos jogadores"><div class="box top"></div><div class="box bottom"></div><div class="circle"></div>
    <svg class="arrows" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="arrHead" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>${lines}<line id="arrowPreview" x1="0" y1="0" x2="0" y2="0" marker-end="url(#arrHead)" style="display:none"/></svg>
    ${dots}${knob}</div><div class="arrow-pad">${presets}${info}${spots.some(q => q.moved) && !lock ? '<button class="btn small ghost" data-act="board-reset-all">Repor todas as posições e setas</button>' : ''}</div></div>`;
}
function arrowText(ax, ay) {
  const f = ay < -4 ? (ay < -20 ? 'sobe muito' : 'sobe') : ay > 4 ? (ay > 20 ? 'recua muito' : 'recua') : '';
  const l = ax > 4 ? (ax > 20 ? 'abre muito para a direita' : 'vai para a direita') : ax < -4 ? (ax < -20 ? 'abre muito para a esquerda' : 'vai para a esquerda') : '';
  return 'Com bola: ' + ([f, l].filter(Boolean).join(' e ') || 'fica quase no mesmo sítio') + '.';
}
function redrawArrows() {
  tacDraft().dirty = true; dirtyTag();
  const box = document.getElementById('arrowBoard')?.parentElement; if (!box) return;
  const t = myClub(); box.outerHTML = arrowBoardHTML(t, tacDraft(), locked());
}
changes['board-preset'] = el => { if (!el.value) return; applyPreset(el.value); const l = PRESETS.find(x => x[0] === el.value)?.[1]; redrawArrows(); toast(`${l}: aplicada. Ajusta à vontade e carrega em Guardar tática.`); };
actions['arrow-clear'] = () => { const d = tacDraft(), v = d.instructions[d.arrowSel]; if (v) { delete v.adx; delete v.ady; delete v.mx; delete v.my; } redrawArrows(); };
actions['board-reset-one'] = () => { const d = tacDraft(), v = d.instructions[d.arrowSel]; if (v) { delete v.px; delete v.py; } redrawArrows(); };
actions['board-reset-all'] = () => { applyPreset('base'); redrawArrows(); };
function setArrow(id, px, py) {
  const t = myClub(), d = tacDraft(), sp = boardPlayers(t, d).find(q => q.p.id === id); if (!sp) return;
  const v = (d.instructions[id] ||= {});
  v.adx = Math.round(clampN(clampN(px, 5, 95) - sp.x, -ARROW_MAX, ARROW_MAX) * 10) / 10;
  v.ady = Math.round(clampN(clampN(py, 5, 95) - sp.y, -ARROW_MAX, ARROW_MAX) * 10) / 10;
  delete v.mx; delete v.my;
  if (Math.hypot(v.adx, v.ady) < 3) { delete v.adx; delete v.ady; }
}
// drag a player = move him; tap a player = select him; drag the yellow knob (or tap the pitch) = his arrow
let arrowDrag = null;
document.addEventListener('pointerdown', e => {
  const board = document.getElementById('arrowBoard'); if (!board || !board.contains(e.target) || locked()) return;
  const r = board.getBoundingClientRect(), pos = ev => [(ev.clientX - r.left) / r.width * 100, (ev.clientY - r.top) / r.height * 100];
  const knob = e.target.closest('#arrowKnob'), dot = e.target.closest('.dot[data-arrow-id]');
  e.preventDefault();
  if (knob) { arrowDrag = { kind: 'arrow', id: tacDraft().arrowSel, pos, knob }; return; }
  if (dot && !dot.disabled) { arrowDrag = { kind: 'player', id: dot.dataset.arrowId, x: Number(dot.dataset.x), y: Number(dot.dataset.y), pos, dot, moved: false }; return; }
  if (!dot && tacDraft().arrowSel) { const [px, py] = pos(e); setArrow(tacDraft().arrowSel, px, py); redrawArrows(); }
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
  else { d.arrowSel = a.id; if (a.moved) { const v = (d.instructions[a.id] ||= {}); v.px = Math.round(a.nx * 10) / 10; v.py = Math.round(a.ny * 10) / 10; } }
  redrawArrows();
});
const sel = (key, list, val, dis, labels) => `<select data-change="tac" data-key="${key}" ${dis ? 'disabled' : ''}>${list.map((v, i) => `<option value="${v}" ${v === val ? 'selected' : ''}>${labels ? labels[i] : v}</option>`).join('')}</select>`;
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
/** 0.5–5 stars: how good he is for this slot compared with the best player the club has there. */
function fitStars(t, p, pos) {
  const top = Math.max(...t.players.filter(q => q.pos === pos).map(q => q.skill), 1);
  const base = 5 * Math.pow(p.skill / top, 1.6) * (p.pos === pos ? 1 : 0.45);
  return Math.max(0.5, Math.round(base * 2) / 2);
}
function elevenListHTML(t, sq, lock) {
  const spots = boardSpots(t, sq);
  const rows = spots.map(({ p, x, y }) => {
    const cond = p.fitness ?? 100, lvl = cond < 60 ? 'low' : cond < 80 ? 'mid' : '';
    const same = t.players.filter(q => q.pos === p.pos && !q.loanOut).sort((a, b) => b.skill - a.skill);
    const opts = same.map(q => `<option value="${q.id}" ${q.id === p.id ? 'selected' : ''}>${esc(q.name)} · ${q.skill}${q.injury > 0 ? ' · lesionado' : ''}${sq.lineup.includes(q.id) && q.id !== p.id ? ' · titular' : ''}</option>`).join('');
    const tag = p.injury > 0 ? '<span class="tag red">lesão</span>' : '';
    return `<div class="xi-row ${sq.sel === p.id ? 'sel' : ''}"><span class="xi-slot pos-${p.pos}">${slotLabel(p, x, y)}</span><select class="xi-pick" data-change="xi-pick" data-id="${p.id}" aria-label="Jogador para ${slotLabel(p, x, y)}" ${lock ? 'disabled' : ''}>${opts}</select>${starsHTML(fitStars(t, p, p.pos))}<span class="cbar ${lvl}" title="Condição ${cond}%"><i style="width:${Math.max(0, Math.min(100, cond))}%"></i></span><b class="xi-sk" title="Força">${p.skill}</b>${tag}</div>`;
  }).join('');
  const bench = sortSquad(t.players.filter(p => !sq.lineup.includes(p.id) && !p.loanOut));
  const chips = bench.map(p => `<button class="bench-chip ${sq.sel === p.id ? 'sel' : ''}" data-act="pick" data-id="${p.id}" ${lock ? 'disabled' : ''} title="${esc(p.name)} · força ${p.skill} · condição ${p.fitness ?? 100}%">${posChip(p)}<span>${esc(p.name.split(' ').slice(-1)[0])}</span><b>${p.skill}</b>${p.injury > 0 ? '<i class="inj">+</i>' : ''}</button>`).join('');
  return `<div class="xi-list">${rows}</div><h4 class="xi-h">Suplentes e restantes <span class="muted">· toca num e depois num titular para trocar</span></h4><div class="bench-chips">${chips}</div>`;
}
changes['xi-pick'] = el => {
  const t = myClub(), d = draft(); if (!t || locked()) return;
  const out = el.dataset.id, inn = el.value; if (out === inn) return;
  const a = d.lineup.indexOf(out), b = d.lineup.indexOf(inn);
  if (b >= 0) [d.lineup[a], d.lineup[b]] = [d.lineup[b], d.lineup[a]]; else d.lineup[a] = inn;
  d.sel = null; d.dirty = true; emit('rerender');
};
const TAC_TABS = [['onze', 'Onze'], ['instrucoes', 'Instruções'], ['bolas', 'Bolas paradas'], ['planob', 'Plano B']];
const isDirty = () => !!(S.drafts.squad?.dirty || S.drafts.tac?.dirty);
function dirtyTag() { const el = document.getElementById('tacDirty'); if (el) el.hidden = !isDirty(); }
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
      const board = `<div class="pitch-board" role="group" aria-label="Onze titular"><div class="box top"></div><div class="box bottom"></div><div class="circle"></div>${spots.map(({ p, x: px, y }) => `<button class="dot ${p.pos} ${sq.sel === p.id ? 'sel' : ''} ${(p.fitness ?? 100) < 80 ? 'tired' : ''}" style="left:${px}%;top:${y}%" data-act="pick" data-id="${p.id}" title="${esc(p.name)} · força ${p.skill}"><i>${p.skill}</i><span>${esc(p.name.split(' ').slice(-1)[0])}</span></button>`).join('')}</div>`;
      body = `<div class="board-wrap"><div>${board}<p class="muted" style="margin-top:8px">Toca num titular e depois noutro jogador para trocar, ou escolhe na lista.</p></div>${panel('Onze titular', elevenListHTML(t, sq, lock))}</div>`;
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
      bar + (issue ? `<div class="notice red">${esc(issue)}</div>` : '') + tabs('tatica', TAC_TABS, tab) + body;
  }
});
actions['tac-undo'] = () => { S.drafts.squad = null; S.drafts.tac = null; emit('rerender'); toast('Voltaste à tática guardada.'); };
changes.tac = el => {
  const d = tacDraft(); d.dirty = true; dirtyTag(); const path = el.dataset.key.split('.');
  let o = d; for (const k of path.slice(0, -1)) o = (o[k] ||= {});
  const k = path.at(-1);
  o[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
  if (path[1] === 'setp' && !el.value) delete o[k];
};
changes.ins = el => {
  const d = tacDraft(); d.dirty = true; dirtyTag(); const v = (d.instructions[el.dataset.id] ||= {}); const k = el.dataset.key;
  if (k === 'mark' && el.checked && Object.values(d.instructions).filter(x => x.mark).length >= 2) { el.checked = false; return toast('Máximo de 2 marcações homem a homem.'); }
  v[k] = el.type === 'checkbox' ? el.checked : Number(el.value);
};
actions['save-tactics'] = async () => {
  const t = myClub(), sq = draft(), d = tacDraft();
  const issue = lineupIssue(t, sq); if (issue) return toast(issue);
  const r = await run(() => post('tactics', { formation: sq.formation, mentality: sq.mentality, intensity: sq.intensity, lineup: sq.lineup, tactics: d.tactics, instructions: d.instructions, planB: d.planB }), 'Onze e tática guardados.');
  if (r) { S.drafts.squad = null; S.drafts.tac = null; }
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
