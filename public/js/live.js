/* RetroFoot '98 V14 · jogo ao vivo.
 * O servidor simula; aqui mostra-se o jogo em 3D (ou 2D), o relato sincronizado com a imagem, as estatísticas,
 * os comandos do treinador (tática, substituições, intervalo) e os resultados dos outros jogos. */
import { S, esc, num, speedSlider, actions, changes, on, emit, myClub, club, clubName, crest, matchKits, shortName, run, post, toast, isLocal, standingsOf, ext, posChip, safeColor } from './core.js';
import { register, panel, empty } from './screens/registry.js';
import { sound } from './sound.js';   // V25

const L = window.__rfLive = { view: null, kind: null, matchId: null, since: 0, timer: null, inflight: false, shownTick: 0, shownClock: 0, shownScore: null, struct: '', evKey: '', pick: null, seen: {}, lastFetch: 0 };
const ICON = { goal: '⚽', penalty: '⚽', 'penalty-award': '🎯', 'penalty-miss': '✖', card: '🟨', red: '🟥', injury: '✚', sub: '⇄', subwait: '⏳', tactics: '♟', shot: '◎', whistle: '📣', offside: '⚑', play: '·', pass: '·' };
const RES = { over: 'Por cima!', wide: 'Ao lado!', save: 'Defesa!', block: 'Bloqueado!', goal: 'Golo!' };
const minuteOf = c => Math.min(c >= 2700 ? 90 : 45, Math.floor(c / 60) + 1);
// scoreboard clock: added time shows as 45+1' / 90+2' (the referee waits for dangerous moves to finish)
const clockLabel = (c, first) => { const end = first ? 45 : 90, min = Math.floor(c / 60) + 1; return min > end ? `${end}+${min - end}` : String(min); };
const ownMatch = () => { const id = myClub()?.id; return S.world.live?.matches.find(m => m.home === id || m.away === id) || null; };
const watched = () => { const own = ownMatch(); const id = L.pick || own?.id; return S.world.live?.matches.find(m => m.id === id) || own || null; };
const sideOf = m => m.home === myClub()?.id ? 'home' : m.away === myClub()?.id ? 'away' : null;
// the picture plays ~2 s behind the match: the end of a half / the match is only shown once the picture got there
const caughtUp = m => !L.view || L.matchId !== m.id || L.shownTick >= (L.view.latestTick?.() || 0) - 2;
const phaseLabel = m => m.phase === 'halftime' ? 'Intervalo' : m.phase === 'injury' ? 'Assistência' : m.phase === 'finished' ? 'Final' : `${Math.max(1, m.minute)}'`;
const progress = () => { const ms = S.world.live?.matches || []; return `${ms.filter(m => m.phase === 'finished').length} de ${ms.length} jogos terminados`; };
// V15: "Saltar" — the coach has nothing to play (no match this round, or his is over): the other matches run to the end fast
const canSkip = () => { const own = ownMatch(), human = id => S.world.members?.some(x => x.clubId === id); return (!own || own.phase === 'finished') && (S.world.live?.matches || []).some(m => m.phase !== 'finished' && !human(m.home) && !human(m.away)); };
const skipBtn = () => canSkip() ? `<button class="btn small ${L.skipping ? 'ghost' : 'primary'}" data-act="live-skip" id="skipBtn" ${L.skipping ? 'disabled' : ''}>${L.skipping ? 'A saltar…' : 'Saltar para o fim ⏭'}</button>` : '';
const prefView = () => (L.no3d ? '2d' : localStorage.getItem('rf14-view') || '3d');   // V23: no3d = the 3D gave up in this visit; the coach's own choice is kept

function destroyView() { L.view?.destroy(); L.view = null; L.kind = null; }
function stopLive() { clearInterval(L.timer); L.timer = null; destroyView(); sound.stop(); L.matchId = null; }
on('leave', stopLive);
on('world', ({ prev, next }) => { if (S.screen === 'jogo' && prev.actingAs !== next.actingAs) { L.pick = null; destroyView(); L.matchId = null; emit('rerender'); } });
on('live', () => { if (S.screen === 'jogo') patch(); });
on('stage', ({ to }) => { if (to !== 'live') { stopLive(); L.skipping = false; L.pick = null; } });

// ---------------------------------------------------------------- screen
register('jogo', {
  label: 'Jogo ao vivo', title: 'Jogo ao vivo', when: () => S.world?.stage === 'live',
  render() {
    const w = S.world;
    if (w.quick || w.live?.quick) return quickBoard();
    const m = watched();
    if (!m) return `<div class="page-head"><div><h1>${w.live?.cupName ? esc(w.live.cupName) : `Jornada ${w.round + 1}`}</h1><p>O teu clube não joga nesta ronda. Carrega em <b>Ver</b> para assistir a um jogo, ou salta para os resultados finais.</p></div><div class="row" id="skipBox">${skipBtn()}</div></div>${panel('Resultados ao vivo', `<div class="scores" id="liveScores">${scoresHTML(true)}</div>`)}`;
    const home = club(m.home), away = club(m.away), kits = matchKits(home, away);
    const side = sideOf(m);
    const cams = [['tv', 'TV'], ['alto', 'Alto'], ['baliza', 'Baliza'], ['perto', 'Perto']];
    const cam = localStorage.getItem('rf14-cam') || 'tv';
    return `<div class="live">
      <div>
        <div class="stage" id="stage">
          <div class="scorebug"><span class="kit" style="background:${safeColor(kits.home[0])}"></span><span>${esc(shortName(home))}</span><span class="score" id="sbScore">${m.hg} – ${m.ag}</span><span>${esc(shortName(away))}</span><span class="kit" style="background:${safeColor(kits.away[0])}"></span><span class="clock" id="sbClock">${phaseLabel(m)}</span></div>
          <div class="owner-label" id="ownerLabel" hidden></div>
          <div class="caption" id="caption" hidden></div>
          <div class="p-marks" id="pMarks"></div>
          ${prefView() === '3d' && localStorage.getItem('rf14-radar') !== '0' ? '<canvas class="radar" id="radar" width="210" height="136" aria-label="Radar tático"></canvas>' : ''}
          ${side ? `<button class="btn small tac-toggle" data-act="tac-panel">Tática</button><div class="tac-panel" id="tacPanel" hidden>${tacPanelHTML()}</div>` : ''}
          <div class="imm-tools"><button class="btn small imm-in" data-act="immersive" title="Ver o jogo no ecrã inteiro">⤢ Ecrã inteiro</button><button class="btn small imm-only" data-act="bench-panel">Banco e relato</button><button class="btn small imm-only" data-act="immersive-off" title="Sair do ecrã inteiro">✕</button></div>
          <div class="moment" id="moment"></div>
          <div class="scorer-card" id="scorerCard" hidden></div>
          <div class="replay-tag" id="replayTag" hidden><span>REPETIÇÃO</span><button class="btn small" data-act="skip-replay">Saltar ›</button></div>
          <div id="stageOverlay"></div>
        </div>
        <div class="stage-tools">${speedSlider(true)}${prefView() === '3d' ? `<div class="seg" id="camSeg">${cams.map(([k, l]) => `<button class="${cam === k ? 'on' : ''}" data-act="cam" data-cam="${k}">${l}</button>`).join('')}</div>` : ''}${prefView() === '3d' ? `<button class="btn small ghost" data-act="radar" title="Mostrar ou esconder o radar">Radar</button><button class="btn small ghost ${replaysOn() ? 'on' : ''}" data-act="replays" title="Repetir os golos">Repetições ${replaysOn() ? 'sim' : 'não'}</button>` : ''}${soundBtn()}<div class="seg">${[['3d', '3D'], ['2d', '2D']].map(([k, l]) => `<button class="${prefView() === k ? 'on' : ''}" data-act="live-view" data-v="${k}">${l}</button>`).join('')}</div></div>
        <div class="squad-bar" id="squadBar">${squadBarHTML(m)}</div>
        <div class="ticker"><span class="dotlive"></span><span id="ticker">${esc(home.name)} – ${esc(away.name)} · ${m.cup ? esc(S.world.live.cupStage || 'Taça') : `${m.division}.ª Divisão`}${m.derby ? ' · dérbi' : ''}</span></div>
        ${liveTabsHTML(m)}
      </div>
      <div>
        <div class="imm-side-head imm-only"><b>Banco e relato</b><button class="btn small" data-act="bench-panel">Fechar</button></div>
        ${side ? panel('Banco do treinador', `<div id="controls">${controlsHTML(m, side)}</div>`) : `<div class="notice">Estás a ver ${esc(home.name)} – ${esc(away.name)}. <button class="linkish" data-act="watch" data-id="">${ownMatch() ? 'Voltar ao teu jogo' : 'Voltar à lista de jogos'}</button><div class="row" id="skipBox" style="margin-top:8px">${skipBtn()}</div></div>`}
        ${panel('Relato', `<div class="events" id="events">${eventsHTML(m)}</div>`)}
      </div></div>`;
  },
  mounted() { mount(); }
});

// ---------------------------------------------------------------- tactics over the pitch (while the match runs)
const PRESETS = [
  ['Tudo ao ataque', { mentality: 'Atacar', intensity: 'Alta', tempo: 'Rápido', line: 'Subida', pass: 'Direto', width: 'Largo', trap: false }],
  ['Pressão alta', { mentality: 'Normal', intensity: 'Alta', tempo: 'Normal', line: 'Subida', pass: 'Curto', width: 'Normal', trap: true }],
  ['Equilibrado', { mentality: 'Normal', intensity: 'Normal', tempo: 'Normal', line: 'Normal', pass: 'Misto', width: 'Normal', trap: false }],
  ['Contra-ataque', { mentality: 'Defender', intensity: 'Normal', tempo: 'Rápido', line: 'Recuada', pass: 'Direto', width: 'Largo', trap: false }],
  ['Segurar o resultado', { mentality: 'Defender', intensity: 'Baixa', tempo: 'Lento', line: 'Recuada', pass: 'Curto', width: 'Estreito', trap: false }]
];
function curTac() {
  const t = myClub() || {}, x = t.tactics || {};
  const srv = { mentality: t.mentality || 'Normal', intensity: t.intensity || 'Normal', tempo: x.tempo || 'Normal', line: x.line || 'Normal', pass: x.pass || 'Misto', width: x.width || 'Normal', trap: !!x.trap };
  if (L.tac && Object.keys(L.tac).every(k => srv[k] === L.tac[k])) L.tac = null; // server caught up
  return { ...srv, ...(L.tac || {}) };
}
function tacPanelHTML() {
  const c = curTac();
  const o = (id, list, v) => `<select id="${id}" data-change="live-tac">${list.map(k => `<option ${k === v ? 'selected' : ''}>${k}</option>`).join('')}</select>`;
  return `<div class="row between"><b>Tática ao vivo</b><button class="linkish" data-act="tac-panel">Fechar</button></div>
    <div class="presets">${PRESETS.map(([l], i) => `<button class="btn small" data-act="tac-preset" data-i="${i}">${l}</button>`).join('')}</div>
    <div class="fields"><label class="field"><span>Mentalidade</span>${o('tpM', ['Defender', 'Normal', 'Atacar'], c.mentality)}</label><label class="field"><span>Intensidade</span>${o('tpI', ['Baixa', 'Normal', 'Alta'], c.intensity)}</label>
    <label class="field"><span>Ritmo</span>${o('tpT', ['Lento', 'Normal', 'Rápido'], c.tempo)}</label><label class="field"><span>Linha</span>${o('tpL', ['Recuada', 'Normal', 'Subida'], c.line)}</label>
    <label class="field"><span>Passe</span>${o('tpP', ['Curto', 'Misto', 'Direto'], c.pass)}</label><label class="field"><span>Largura</span>${o('tpW', ['Estreito', 'Normal', 'Largo'], c.width)}</label></div>
    <label class="check"><input type="checkbox" id="tpX" data-change="live-tac" ${c.trap ? 'checked' : ''}> Armadilha de fora de jogo</label>
    <p class="muted" style="margin:6px 0 0">Cada mudança entra logo em campo e fica até a mudares outra vez.</p>`;
}
function drawRadar() {
  const cv = document.getElementById('radar'); if (!cv || !L.view?.snapshot) return;
  const s = L.view.snapshot(); if (!s) return;
  const m = watched(); if (!m) return;
  const k = matchKits(club(m.home), club(m.away));
  const g = cv.getContext('2d'), Wc = cv.width, Hc = cv.height, sx = Wc / 105, sy = Hc / 68;
  // the 3D cameras look at the pitch from the main stand, so the radar is turned the same way as the picture
  const X = x => (105 - x) * sx, Y = y => (68 - y) * sy;
  g.fillStyle = 'rgba(18,64,30,.82)'; g.fillRect(0, 0, Wc, Hc);
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1;
  g.strokeRect(1, 1, Wc - 2, Hc - 2); g.beginPath(); g.moveTo(Wc / 2, 0); g.lineTo(Wc / 2, Hc); g.stroke();
  g.beginPath(); g.arc(Wc / 2, Hc / 2, 9.15 * sx, 0, Math.PI * 2); g.stroke();
  g.strokeRect(1, (34 - 20.16) * sy, 16.5 * sx, 40.32 * sy); g.strokeRect(Wc - 1 - 16.5 * sx, (34 - 20.16) * sy, 16.5 * sx, 40.32 * sy);
  for (const p of s.players) {
    if (!p) continue;
    g.fillStyle = p[3] === 0 || p[3] === 11 ? (p[2] ? '#2bb673' : '#e9d23a') : k[p[2] ? 'away' : 'home'][0];
    g.strokeStyle = 'rgba(0,0,0,.6)';
    g.beginPath(); g.arc(X(p[0]), Y(p[1]), p[3] === s.owner ? 5 : 3.6, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.2; g.beginPath(); g.arc(X(s.bx), Y(s.by), 3, 0, Math.PI * 2); g.fill(); g.stroke();
}

function quickBoard() {
  const w = S.world;
  return `<div class="page-head"><div><h1>${w.live?.cupName ? `${esc(w.live.cupName)} · ${esc(w.live.cupStage || '')}` : `Jornada ${w.round + 1}`}</h1><p>Modo rápido: os resultados vão caindo em segundos.</p></div><span class="tag amber" id="liveProgress">${progress()}</span></div>${panel('Resultados', `<div class="scores" id="liveScores">${scoresHTML(false)}</div>`)}`;
}
function scoresHTML(withWatch) {
  const w = S.world, ms = w.live?.matches || [];
  const groups = w.live?.cup ? [[w.live.cupName, ms]] : [1, 2, 3, 4].map(d => [`${d}.ª Divisão`, ms.filter(m => m.division === d)]);
  return groups.map(([title, list]) => list.length ? `<h5>${esc(title)}</h5>${list.map(m => scoreRow(m, withWatch)).join('')}` : '').join('');
}
// the live score (the one on screen follows the picture, the others the server) and whether it just changed
function shownScore(m) {
  const ownId = L.view && L.matchId;
  const shown = ownId === m.id && L.shownScore && (m.phase !== 'finished' || !caughtUp(m)) ? L.shownScore : [m.hg, m.ag];
  const key = shown.join(':'), flash = L.seen[m.id] !== undefined && L.seen[m.id] !== key; L.seen[m.id] = key;
  return { text: `${shown[0]} – ${shown[1]}${m.pens ? ` <small>(${m.pens.home}-${m.pens.away} gp)</small>` : ''}`, flash };
}
// V15: an explicit "Ver" button (not the minute), never for a finished match or the one already on screen
function watchCell(m, withWatch) {
  const ownId = L.view && L.matchId, onScreen = m.id === watched()?.id;
  if (S.world.quick || m.phase === 'finished') return '';
  if (onScreen) return ' <span class="tag">a ver</span>';
  return withWatch || m.id !== ownId ? ` <button class="btn tiny ghost" data-act="watch" data-id="${m.id}" title="Ver este jogo">▶ Ver</button>` : '';
}
function scoreRow(m, withWatch) {
  const me = myClub()?.id, sc = shownScore(m);
  return `<div class="sc ${[m.home, m.away].includes(me) ? 'mine' : ''} ${sc.flash ? 'flash' : ''}" data-mid="${m.id}" data-w="${esc(watchCell(m, withWatch))}"><span>${esc(clubName(m.home))}</span><b class="sc-s">${sc.text}</b><span>${esc(clubName(m.away))}</span><small><span class="sc-p">${phaseLabel(m)}</span><span class="sc-w">${watchCell(m, withWatch)}</span></small></div>`;
}
// updates the list in place: only the texts change, so a "Ver" button is never swapped while it is being clicked
function patchScores(box, withWatch) {
  const ms = S.world.live?.matches || [];
  const rows = box.querySelectorAll('.sc[data-mid]');
  if (rows.length !== ms.length || [...rows].some((r, i) => !ms.find(m => m.id === r.dataset.mid))) { box.innerHTML = scoresHTML(withWatch); return; }
  for (const r of rows) {
    const m = ms.find(x => x.id === r.dataset.mid), sc = shownScore(m);
    const s = r.querySelector('.sc-s'); if (s.innerHTML !== sc.text) s.innerHTML = sc.text;
    const p = r.querySelector('.sc-p'), ph = phaseLabel(m); if (p.textContent !== ph) p.textContent = ph;
    const wc = watchCell(m, withWatch); if (r.dataset.w !== wc) { r.dataset.w = wc; r.querySelector('.sc-w').innerHTML = wc; }
    if (sc.flash) { r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash'); }
  }
}
function statsHTML(m) {
  const row = (label, a, b, fmt = v => v) => { const t = (+a || 0) + (+b || 0), lp = t ? Math.max(4, Math.round(a / t * 100)) : 50; const k = matchKits(club(m.home), club(m.away)); return `<div class="statrow"><span>${fmt(a || 0)}</span><span class="lbl">${label}</span><span>${fmt(b || 0)}</span><div class="bars"><i style="width:${lp}%;background:${safeColor(k.home[0])}"></i><i style="width:${100 - lp}%;background:${safeColor(k.away[0])}"></i></div></div>`; };
  const p = m.possession || {};
  return row('Posse de bola', p.home, p.away, v => v + '%') + row('Remates', m.shots?.home, m.shots?.away) + row('À baliza', m.shotsOnTarget?.home, m.shotsOnTarget?.away) + row('Golos esperados', m.xg?.home, m.xg?.away, v => Number(v).toFixed(2)) + row('Passes certos', m.accuratePasses?.home, m.accuratePasses?.away) + row('Cantos', m.corners?.home, m.corners?.away) + row('Faltas', m.fouls?.home, m.fouls?.away) + row('Foras de jogo', m.offsides?.home, m.offsides?.away);
}
// V14.4: under the pitch — tabs for live scores, match stats and both teams' players (fatigue, goals, shots, cards)
// V16: one tab per team (your team's tab is where substitutions are made)
const liveTabs = m => [['res', 'Resultados ao vivo'], ['stats', 'Estatísticas'], ['home', shortName(club(m.home) || {}) || 'Casa'], ['away', shortName(club(m.away) || {}) || 'Fora']];
function liveTab(m) { let t = localStorage.getItem('rf14-livetab'); if (t === 'players') t = sideOf(m) || 'home'; return ['res', 'stats', 'home', 'away'].includes(t) ? t : 'res'; }
function liveTabsHTML(m) {
  const tab = liveTab(m), mine = sideOf(m);
  const seg = `<div class="seg live-tabs" role="tablist">${liveTabs(m).map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''} ${k === mine ? 'mine' : ''}" data-act="live-tab" data-tab="${k}">${k === 'home' || k === 'away' ? crest(club(m[k]), 's') + ' ' : ''}${esc(l)}${k === mine ? ' <small>(a tua)</small>' : ''}</button>`).join('')}</div>`;
  return `<section class="panel live-tabbed"><header>${seg}<span class="muted" id="liveProgress" ${tab === 'res' ? '' : 'hidden'}>${progress()}</span></header>
    <div class="body" data-pane="res" ${tab === 'res' ? '' : 'hidden'}><div class="scores" id="liveScores">${scoresHTML(false)}</div></div>
    <div class="body" data-pane="stats" ${tab === 'stats' ? '' : 'hidden'}><div id="stats">${statsHTML(m)}</div></div>
    <div class="body flush" data-pane="home" ${tab === 'home' ? '' : 'hidden'}><div id="livePlayersHome">${playersHTML(m, 'home')}</div></div>
    <div class="body flush" data-pane="away" ${tab === 'away' ? '' : 'hidden'}><div id="livePlayersAway">${playersHTML(m, 'away')}</div></div></section>`;
}
actions['live-tab'] = el => {
  localStorage.setItem('rf14-livetab', el.dataset.tab);
  const box = el.closest('.live-tabbed'); if (!box) return;
  box.querySelectorAll('[data-act="live-tab"]').forEach(b => { const on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  box.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== el.dataset.tab; });
  const pr = document.getElementById('liveProgress'); if (pr) pr.hidden = el.dataset.tab !== 'res';
  const m = watched(); if (m) refreshTeamPanes(m, true);
};
function refreshTeamPanes(m, force) {
  for (const [id, side] of [['livePlayersHome', 'home'], ['livePlayersAway', 'away']]) {
    const el = document.getElementById(id); if (!el || (!force && el.closest('[hidden]'))) continue;
    const h = playersHTML(m, side); if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; }
  }
}
function playersHTML(m, only) {
  const ev = visibleEvents(m), off = new Set(m.sentOff || []), outs = new Set(m.subbedOut || []), hurt = new Set(m.injured || []);
  // totals come from the server; moments the pitch has not shown yet are taken off, so nothing is spoiled
  const ahead = (m.events || []).filter(e => !ev.includes(e));
  const count = (id, types) => ev.filter(e => e.playerId === id && types.includes(e.type)).length;
  const stat = id => {
    const r = m.pstats?.[id]; if (!r) return null;
    const a = ahead.filter(e => e.playerId === id);
    return { g: r.g - a.filter(e => e.type === 'goal' && e.scorerId !== null).length, sh: r.sh - a.filter(e => ['goal', 'shot', 'penalty-miss'].includes(e.type)).length };
  };
  const rts = shownRatings(m);
  const team = side => {
    const t = club(m[side]); if (!t) return '';
    const mine = sideOf(m) === side && m.phase !== 'finished', canSub = mine && (m.substitutions?.[side] ?? 0) < 3;
    const lineup = m.lineups?.[side] || [];
    // an injured player while the game is stopped for him: already picked to go off
    const hurtNow = mine && m.phase === 'injury' && m.pausedSide === side ? lineup.find(id => (m.injured || []).includes(id)) : null;
    const pickId = canSub ? (L.subOut || hurtNow) : null;
    const ids = [...lineup];
    for (const id of outs) if (!ids.includes(id) && t.players.some(p => p.id === id)) ids.push(id);
    const order = { G: 0, D: 1, M: 2, A: 3 };
    const ps = ids.map(id => t.players.find(p => p.id === id)).filter(Boolean).sort((a, b) => (outs.has(a.id) - outs.has(b.id)) || order[a.pos] - order[b.pos]);
    const rows = ps.map(p => {
      const cond = m.condition?.[p.id] ?? p.fitness ?? 100, yc = m.cards?.[p.id] | 0;
      const ps = stat(p.id);
      const goals = ps ? ps.g : ev.filter(e => e.type === 'goal' && e.playerId === p.id && e.scorerId !== null).length;
      const shots = ps ? ps.sh : count(p.id, ['shot', 'goal', 'penalty-miss']);
      const cards = `${yc ? '<i class="card-y" title="Amarelo"></i>' : ''}${off.has(p.id) ? '<i class="card-r" title="Vermelho"></i>' : ''}`;
      const state = off.has(p.id) ? '<span class="tag red">expulso</span>' : outs.has(p.id) ? '<span class="tag">saiu</span>' : hurt.has(p.id) ? '<span class="tag red">lesionado</span>' : '';
      const lvl = cond < 60 ? 'low' : cond < 80 ? 'mid' : '';
      const onPitch = !outs.has(p.id) && !off.has(p.id);
      const subBtn = canSub ? `<td class="sub-cell">${onPitch ? `<button type="button" class="btn small ${pickId === p.id ? 'primary' : 'ghost'}" data-act="sb-pick" data-id="${pickId === p.id ? '' : p.id}">${pickId === p.id ? 'Cancelar' : 'Trocar'}</button>` : ''}</td>` : '';
      let subRow = '';
      if (canSub && pickId === p.id) {
        const bench = t.players.filter(q => !lineup.includes(q.id) && !outs.has(q.id) && !(q.injury > 0) && !(q.susp > 0) && q.pos === p.pos).sort((a, b) => b.skill - a.skill);
        subRow = `<tr class="sub-row"><td colspan="9"><span class="muted">Entra para o lugar de <b>${esc(p.name)}</b>:</span> ${bench.map(q => `<button type="button" class="sb-in" data-act="sb-sub" data-out="${p.id}" data-in="${q.id}">${posChip(q)}<span>${esc(q.name)}</span><b>${q.skill}</b></button>`).join('') || '<span class="muted">Não há suplentes para esta posição.</span>'}</td></tr>`;
      }
      return `<tr class="${outs.has(p.id) || off.has(p.id) ? 'gone' : ''} ${pickId === p.id ? 'picking' : ''}"><td>${posChip(p)}</td><td class="nm">${esc(p.name)} ${state}</td><td class="num c-force">${p.skill}</td><td class="cond-cell"><span class="cbar ${lvl}"><i style="width:${Math.max(0, Math.min(100, cond))}%"></i></span><b>${cond}%</b></td><td class="num">${goals || ''}</td><td class="num">${shots || ''}</td><td class="cards">${cards}</td><td class="num"><span class="sb-rt ${(rts[p.id] ?? 64) >= 80 ? 'top' : (rts[p.id] ?? 64) >= 70 ? 'good' : (rts[p.id] ?? 64) < 60 ? 'bad' : ''}">${((rts[p.id] ?? 64) / 10).toFixed(1)}</span></td>${subBtn}</tr>${subRow}`;
    }).join('');
    const nSubs = m.substitutions?.[side] ?? 0;
    const pend = mine ? (m.pendingSubs || []).filter(x => x.side === side).map(x => `<div class="sub-pend">⏳ <b>${esc(t.players.find(q => q.id === x.inId)?.name || '')}</b> entra para o lugar de <b>${esc(t.players.find(q => q.id === x.outId)?.name || '')}</b> quando a bola sair.</div>`).join('') : '';
    const subHead = mine ? `<div class="sub-head"><b>Substituições ${nSubs}/3</b> <span class="muted">${canSub ? '· carrega em Trocar (⇄) no jogador que sai' : '· já fizeste as três'}</span></div>${pend}` : `<div class="sub-head muted">Equipa adversária · só para ver</div>`;
    const benchList = t.players.filter(q => !lineup.includes(q.id) && !outs.has(q.id)).sort((a, b) => ({ G: 0, D: 1, M: 2, A: 3 })[a.pos] - ({ G: 0, D: 1, M: 2, A: 3 })[b.pos]);
    const benchHTML = benchList.length ? `<div class="sub-bench"><span class="muted">Suplentes:</span> ${benchList.map(q => `<span class="bench-mini">${posChip(q)} ${esc(q.name.split(' ').slice(-1)[0])} <b>${q.skill}</b>${q.injury > 0 ? ' <i class="inj" title="Lesionado">+</i>' : q.susp > 0 ? ' <i class="card-r" title="Castigado: não pode entrar"></i>' : ''}</span>`).join('')}</div>` : '';
    return `<div class="lp-team">${subHead}<div class="table-wrap"><table class="lp"><thead><tr><th>Pos.</th><th>Jogador</th><th class="num c-force" title="Força">Força</th><th>Cansaço</th><th class="num" title="Golos">G</th><th class="num" title="Remates">Rem.</th><th>Cartões</th><th class="num" title="Nota do jogo">Nota</th>${canSub ? '<th></th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>${benchHTML}</div>`;
  };
  return `<div class="lp-wrap one">${team(only || 'home')}</div><p class="muted" style="padding:6px 14px 12px">A barra mostra a condição física: cheia é fresco, vermelha é muito cansado.</p>`;
}
// V16: the squad bar under the pitch — your XI with condition and a live match rating (FM style)
function shownRatings(m) {
  const rt = { ...(m.rt || {}) };
  const vis = new Set(visibleEvents(m));
  const conc = side => (m.lineups?.[side] || []).map(id => club(m[side])?.players.find(p => p.id === id)).filter(Boolean);
  for (const e of m.events || []) {
    if (vis.has(e)) continue; // not on the pitch yet: take its effect off so nothing is spoiled
    const add = (id, d) => { if (id && rt[id] !== undefined) rt[id] -= d; };
    if (e.type === 'goal') {
      add(e.scorerId, 10); add(e.assistId, 5);
      for (const p of conc(e.side === 'home' ? 'away' : 'home')) add(p.id, p.pos === 'G' ? -3 : p.pos === 'D' ? -1 : 0);
    } else if (e.type === 'card') add(e.playerId, -3);
    else if (e.type === 'red') add(e.playerId, -15);
    else if (e.type === 'penalty-miss') add(e.playerId, -6);
  }
  return rt;
}
function squadBarHTML(m) {
  const side = sideOf(m) || 'home', t = club(m[side]); if (!t) return '';
  const ev = visibleEvents(m), off = new Set(m.sentOff || []), outs = new Set(m.subbedOut || []);
  const ros = L.view?.roster?.() || [], numOf = id => ros.find(r => r.id === id)?.n;
  const rt = shownRatings(m), order = { G: 0, D: 1, M: 2, A: 3 };
  const ids = (m.lineups?.[side] || []).filter(id => !outs.has(id));
  const ps = ids.map(id => t.players.find(p => p.id === id)).filter(Boolean).sort((a, b) => order[a.pos] - order[b.pos]);
  const mine = sideOf(m) === side && m.phase !== 'finished', canSub = mine && (m.substitutions?.[side] ?? 0) < 3;
  const urgent = m.phase === 'injury' && m.pausedSide === side ? ps.find(p => (m.injured || []).includes(p.id)) : null;
  const pick = canSub ? (ps.find(p => p.id === L.subOut) || urgent) : null;
  const chips = ps.map(p => {
    const cond = m.condition?.[p.id] ?? p.fitness ?? 100, r = rt[p.id] ?? 64, lvl = cond < 60 ? 'low' : cond < 80 ? 'mid' : '';
    const g = ev.filter(e => e.type === 'goal' && e.scorerId === p.id).length, a = ev.filter(e => e.type === 'goal' && e.assistId === p.id).length;
    const yc = ev.some(e => e.type === 'card' && e.playerId === p.id), red = off.has(p.id) || ev.some(e => e.type === 'red' && e.playerId === p.id);
    const icons = `${'<i class="sb-goal" title="Golo"></i>'.repeat(g)}${a ? `<i class="sb-ast" title="Assistência">A${a > 1 ? a : ''}</i>` : ''}${yc && !red ? '<i class="card-y" title="Amarelo"></i>' : ''}${red ? '<i class="card-r" title="Vermelho"></i>' : ''}`;
    const sur = p.name.split(' ').at(-1), clash = t.players.some(q => q.id !== p.id && q.name.split(' ').at(-1) === sur);
    const nm = clash ? `${p.name[0]}. ${sur}` : sur, n = numOf(p.id);
    const cls = r >= 80 ? 'top' : r >= 70 ? 'good' : r < 60 ? 'bad' : '';
    const tag = canSub && !red ? `button type="button" data-act="sb-pick" data-id="${p.id}"` : 'div';
    return `<${tag} class="sb-p ${red ? 'gone' : ''} ${pick?.id === p.id ? 'sel' : ''}" title="${esc(p.name)} · condição ${cond}% · nota ${(r / 10).toFixed(1)}${canSub ? ' · toca para substituir' : ''}">${posChip(p)}<span class="sb-nm">${n ? `<b>${n}</b> ` : ''}${esc(nm)}</span><span class="sb-ic">${icons}</span><span class="cbar ${lvl}"><i style="width:${Math.max(0, Math.min(100, cond))}%"></i></span><span class="sb-rt ${cls}">${(r / 10).toFixed(1)}</span></${tag.split(' ')[0]}>`;
  }).join('');
  const subs = '';
  return `<div class="sb-main"><div class="sb-head">${crest(t, 's')}<span>${esc(shortName(t))}</span></div><div class="sb-list">${chips}</div></div>${subs}`;
}
function patchSquadBar(m) {
  const el = document.getElementById('squadBar'); if (!el) return;
  const html = squadBarHTML(m); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
function visibleEvents(m) {
  const ev = m.events || [];
  if ((m.phase === 'finished' && caughtUp(m)) || !L.view || L.matchId !== m.id) return ev;
  return ev.filter(e => e.tick === undefined ? e.minute <= minuteOf(L.shownClock) : e.tick <= L.shownTick || e.type === 'subwait' || e.type === 'tactics');
}
// V14.4: real yellow/red cards drawn by the game (emoji cards are tiny or missing on many Windows PCs)
function cardIcon(e) {
  if (e.type === 'card') return '<i class="card-y" title="Cartão amarelo"></i>';
  if (e.type === 'red') return /segundo amarelo/i.test(e.text) ? '<span class="cards2" title="Segundo amarelo: vermelho"><i class="card-y"></i><i class="card-r"></i></span>' : '<i class="card-r" title="Cartão vermelho"></i>';
  return '';
}
function eventsHTML(m) {
  const list = visibleEvents(m).filter(e => !e.quiet || e.type === 'offside').slice(-40).reverse();
  return list.length ? list.map(e => `<div class="ev ${e.type === 'goal' || e.type === 'penalty' ? 'goal' : ''} ${e.type === 'card' ? 'ev-y' : e.type === 'red' ? 'ev-r' : ''}"><b>${e.minute}'</b><span>${cardIcon(e) || ICON[e.type] || '·'}</span><span>${esc(e.text)}</span></div>`).join('') : '<p class="muted">À espera do pontapé de saída.</p>';
}
function controlsHTML(m, side) {
  const c = curTac();
  if (m.phase === 'finished' && caughtUp(m)) return `<p><b>Fim do teu jogo: ${m.hg} – ${m.ag}.</b></p><p class="muted">Quando os outros jogos acabarem, voltas à preparação da próxima jornada. <span id="liveWait">${progress()}</span></p><div class="row" id="skipBox">${skipBtn()}</div>`;
  const o = (list, v) => list.map(k => `<option ${k === v ? 'selected' : ''}>${k}</option>`).join('');
  const sel = (id, list, v) => `<select id="${id}" data-change="live-tac">${o(list, v)}</select>`;
  const club_ = club(m[side]), ids = m.lineups[side], off = new Set(m.sentOff || []), used = new Set(m.subbedOut || []);
  const playing = ids.map(id => club_.players.find(p => p.id === id)).filter(p => p && !off.has(p.id));
  const urgent = playing.find(p => m.phase === 'injury' && m.injured.includes(p.id));
  const tired = [...playing].filter(p => p.pos !== 'G').sort((a, b) => (m.condition?.[a.id] ?? 100) - (m.condition?.[b.id] ?? 100))[0];
  const chosen = L.subOut && playing.some(p => p.id === L.subOut) ? playing.find(p => p.id === L.subOut) : urgent || tired || playing[0];
  const bench = club_.players.filter(p => !ids.includes(p.id) && !used.has(p.id) && !(p.injury > 0) && !(p.susp > 0) && p.pos === chosen?.pos);
  const canSub = m.substitutions[side] < 3;
  return `${m.phase === 'halftime' ? `<div class="notice"><b>Intervalo.</b> Ajusta a equipa e começa a 2.ª parte (há um limite de tempo).</div><button class="btn primary block" data-act="half-go" ${m.halfReady?.[side] ? 'disabled' : ''}>${m.halfReady?.[side] ? 'À espera do adversário…' : 'Começar a 2.ª parte'}</button><hr style="border:0;border-top:1px solid var(--line-soft);margin:14px 0">` : ''}
    ${m.phase === 'injury' ? `<div class="notice red">${m.pausedSide === side ? '<b>Jogador lesionado.</b> Tens 30 segundos para escolher quem entra (no separador da tua equipa, por baixo do campo). Se não escolheres, entra um da mesma posição, ou outro qualquer se não houver.' : 'O adversário está a receber assistência.'}</div>` : ''}
    <div class="fields"><label class="field"><span>Mentalidade</span>${sel('lvM', ['Defender', 'Normal', 'Atacar'], c.mentality)}</label><label class="field"><span>Intensidade</span>${sel('lvI', ['Baixa', 'Normal', 'Alta'], c.intensity)}</label>
    <label class="field"><span>Ritmo</span>${sel('lvT', ['Lento', 'Normal', 'Rápido'], c.tempo)}</label><label class="field"><span>Linha</span>${sel('lvL', ['Recuada', 'Normal', 'Subida'], c.line)}</label>
    <label class="field"><span>Passe</span>${sel('lvP', ['Curto', 'Misto', 'Direto'], c.pass)}</label><label class="field"><span>Largura</span>${sel('lvW', ['Estreito', 'Normal', 'Largo'], c.width)}</label></div>
    ${(club_.tacticSlots || []).some(Boolean) ? `<label class="field" style="margin-top:8px"><span>Mudar para uma tática guardada</span><select data-change="live-slot"><option value="">Escolher…</option>${club_.tacticSlots.map((sl, i) => sl ? `<option value="${i}">Tática ${i + 1} · ${esc(sl.formation)} · ${esc(sl.mentality)}</option>` : '').join('')}</select></label>` : ''}
    <p class="muted" style="margin:8px 0 0">As mudanças entram logo em campo e mantêm-se na 2.ª parte.</p>
    <p class="muted" style="margin:12px 0 0">Substituições: ${m.substitutions[side]} de 3 · fazem-se no separador da tua equipa, por baixo do campo.</p>`;
}
const structOf = (m, side) => [m.id, m.phase, m.substitutions?.[side], (m.pendingSubs || []).length, (m.lineups?.[side] || []).join(','), m.halfReady?.[side], (m.injured || []).join(','), (m.sentOff || []).join(','), L.subOut].join('|');

// V25: sound of the match on or off (the volume is in Opções)
const soundLabel = () => (sound.on ? 'Som sim' : 'Som não');
const soundBtn = () => `<button class="btn small ghost snd ${sound.on ? 'on' : ''}" data-act="sound" aria-pressed="${sound.on}" title="Ligar ou desligar o som do jogo">${soundLabel()}</button>`;
actions.sound = el => { sound.toggle(); const b = el?.closest?.('button'); if (b) { b.classList.toggle('on', sound.on); b.setAttribute('aria-pressed', sound.on); b.textContent = soundLabel(); } };
sound.init(() => !!S.world);

// ---------------------------------------------------------------- mount and patch
let mountSeq = 0;
// V23: the graphics card dropped the picture (or the players' model did not load). It used to switch to 2D for good; now
// the 3D is opened again by itself, and only if it keeps failing does this visit go on in 2D
function lost3d(loading) {
  const now = Date.now(); L.lost3d = (L.lost3d || []).filter(t => now - t < 120000); L.lost3d.push(now);
  destroyView();
  if (L.lost3d.length <= 3) { setTimeout(() => { if (S.screen === 'jogo' && S.world?.stage === 'live' && !L.view) mount(); }, 700); return; }
  L.no3d = true; L.lost3d = [];
  toast(loading ? 'O 3D não carregou neste computador: a mostrar em 2D.' : 'A imagem 3D foi interrompida várias vezes: a mostrar em 2D. Podes voltar no botão 3D.', 'err');
  emit('rerender');
}
async function mount() {
  const seq = ++mountSeq;
  const m = watched(); if (!m || S.world.quick) { ensureTimer(); return; }
  let stage = document.getElementById('stage'); if (!stage) return;
  const want = prefView();
  // V23: the page was drawn again around a running match: the pitch that is playing goes back in its place (it used to be
  // thrown away and loaded again, a black screen and a jump)
  if (L.view && L.stage && L.stage !== stage && L.matchId === m.id && L.kind === want && L.view.canvas && L.stage.contains(L.view.canvas)) { stage.replaceWith(L.stage); stage = L.stage; }
  if (L.view && L.matchId === m.id && L.kind === want && L.view.canvas && stage.contains(L.view.canvas)) return;
  destroyView(); L.stage = stage;
  if (L.matchId !== m.id) { L.since = 0; L.shownScore = null; L.evKey = ''; L.shownTick = 0; }
  L.matchId = m.id; L.since = 0;
  sound.start(m.id, { home: club(m.home), derby: m.derby });   // V25
  const home = club(m.home), away = club(m.away), kits = matchKits(home, away);
  const side = sideOf(m);
  L.struct = side ? structOf(m, side) : '';
  let made = false;
  if (want === '3d') {
    try {
      const mod = await import('./stadium3d.js');
      if (seq !== mountSeq || document.getElementById('stage') !== stage) return;
      if (mod.webglAvailable()) {
        // V15: the home club's stadium (its level) and a crowd that fits its size and the division
        const lvl = home.stadium?.level || ({ 1: 4, 2: 3, 3: 2, 4: 1 }[home.div] || 2);
        const fill = Math.max(0.35, Math.min(0.95, 0.95 - (lvl - (5 - (home.div || 4))) * 0.12));
        L.view = mod.createStadium3D(stage, { level: lvl, crowd: fill, colors: kits, names: [home.name, away.name], short: [shortName(home), shortName(away)], camera: localStorage.getItem('rf14-cam') || 'tv', side: side === 'away' ? 1 : 0, seatA: kits.home[0], seatB: kits.away[0], onFrame, onMoment, onGoal, onError: () => lost3d(true), onContextLost: () => lost3d(false) });
        L.kind = '3d'; made = true;
      }
    } catch (e) { console.warn(e); }
  }
  if (seq !== mountSeq || document.getElementById('stage') !== stage) return;
  if (!made) {
    const cv = document.createElement('canvas'); cv.className = 'pitch2d'; cv.width = 1130; cv.height = 760;
    stage.insertBefore(cv, stage.firstChild);
    L.view = window.RF2D.create(cv, { colors: kits, names: [home.name, away.name], side: side === 'away' ? 1 : 0, onFrame });
    L.kind = '2d';
  }
  ensureTimer();
  poll();
}
function ensureTimer() {
  if (L.timer) return;
  L.timer = setInterval(() => {
    if (S.world?.stage !== 'live' || S.screen !== 'jogo') { stopLive(); return; }
    if (L.view && !document.getElementById('stage')) { destroyView(); }
    poll();
  }, 300);
}
async function poll() {
  if (L.inflight || !S.world || S.world.stage !== 'live' || document.hidden || !L.view) return;
  const m = watched(); if (!m || m.id !== L.matchId) return;
  L.inflight = true;
  const wid = S.world.id, mid = m.id;
  try {
    const headers = S.coach ? { 'X-RF-Coach': S.coach } : {};
    const r = await fetch(`api/worlds/${wid}/live-frames?since=${L.since}&match=${mid}`, { credentials: 'same-origin', cache: 'no-store', headers });
    if (!r.ok) return;
    const d = await r.json();
    if (S.world?.id !== wid || L.matchId !== mid || d.matchId !== mid) return;
    sound.push(d);   // V25: before the view, which starts showing it at once
    L.view?.push(d);
    if (d.frames?.length) L.since = d.frames[d.frames.length - 1][0];
    overlay(d.phase);
  } catch { /* next poll retries */ } finally { L.inflight = false; }
}
function overlay(phase) {
  const el = document.getElementById('stageOverlay'); if (!el) return;
  const m = watched(); if (!m) return;
  const caught = !L.view || L.shownTick >= (L.view.latestTick?.() || 0) - 2;
  const show = caught && (phase === 'halftime' || phase === 'finished');
  const closed = L.finalClosed === m.id;
  const html = !show ? '' : phase === 'halftime'
    ? `<div class="overlay-msg"><div><h2>Intervalo</h2><p style="font-family:var(--head);font-size:2rem;font-weight:700">${esc(club(m.home).name)} ${m.hg} – ${m.ag} ${esc(club(m.away).name)}</p></div></div>`
    : closed ? '' : finalCardHTML(m);
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
// live league table: standings before the round + the scores being played now
export function liveTable(div) {
  const w = S.world, rows = w.clubs.filter(c => c.div === div).map(c => ({ c, ...w.standings[c.id] }));
  const by = Object.fromEntries(rows.map(r => [r.c.id, { ...r, pts0: r.pts }]));
  if (w.stage === 'live' && !w.live?.cup) for (const m of w.live?.matches || []) {
    if (m.division !== div || !by[m.home] || !by[m.away]) continue;
    const h = by[m.home], a = by[m.away];
    h.played++; a.played++; h.gf += m.hg; h.ga += m.ag; a.gf += m.ag; a.ga += m.hg;
    if (m.hg > m.ag) h.pts += 3; else if (m.hg < m.ag) a.pts += 3; else { h.pts++; a.pts++; }
  }
  const order = list => [...list].sort((x, y) => y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf);
  const before = order(Object.values(by).map(r => ({ ...r, pts: r.pts0, gf: w.standings[r.c.id].gf, ga: w.standings[r.c.id].ga })));
  const pos0 = Object.fromEntries(before.map((r, i) => [r.c.id, i]));
  return order(Object.values(by)).map((r, i) => ({ ...r, pos: i, move: pos0[r.c.id] - i }));
}
export function tableHTML(rows, me, div) {
  const arrow = mv => mv > 0 ? `<span class="up">▲${mv}</span>` : mv < 0 ? `<span class="down">▼${-mv}</span>` : '<span class="dim">–</span>';
  return `<table class="mini-table"><thead><tr><th>#</th><th></th><th>Clube</th><th class="num">J</th><th class="num">DG</th><th class="num">Pts</th></tr></thead><tbody>${rows.map((r, i) => `<tr class="${r.c.id === me ? 'mine' : i === 0 && div > 1 ? 'promo' : i === rows.length - 1 && div < 4 ? 'releg' : ''}"><td>${i + 1}</td><td>${arrow(r.move)}</td><td><span class="row">${crest(r.c, 's')}${esc(r.c.name)}</span></td><td class="num">${r.played}</td><td class="num">${r.gf - r.ga > 0 ? '+' : ''}${r.gf - r.ga}</td><td class="num"><b>${r.pts}</b></td></tr>`).join('')}</tbody></table>`;
}
function scorersOf(m, side) {
  return (m.events || []).filter(e => e.type === 'goal' && e.side === side).map(e => { const g = e.text.match(/(Autogolo|GOLO) de ([^!]+)!/); return `<li>⚽ ${esc(g ? g[2] + (g[1] === 'Autogolo' ? ' (p.b.)' : '') : e.text)} <span class="muted">${e.minute}'</span></li>`; }).join('');
}
function finalCardHTML(m) {
  const home = club(m.home), away = club(m.away), me = myClub()?.id;
  const mine = [m.home, m.away].includes(me), side = m.home === me ? 'home' : 'away';
  const gf = side === 'home' ? m.hg : m.ag, ga = side === 'home' ? m.ag : m.hg;
  const verdict = !mine ? 'Fim do jogo' : m.pens ? (m.pens[side] > m.pens[side === 'home' ? 'away' : 'home'] ? 'Vitória nos penáltis!' : 'Derrota nos penáltis') : gf > ga ? 'Vitória!' : gf < ga ? 'Derrota' : 'Empate';
  const table = !m.cup && m.division ? `<div class="final-table"><h3>Classificação ao vivo · ${m.division}.ª Divisão</h3>${tableHTML(liveTable(m.division), me, m.division)}<p class="muted">Ainda há jogos a decorrer: a tabela mexe até ao último apito.</p></div>` : '';
  return `<div class="final-card"><div class="final-head"><small>${esc(verdict)}</small>
      <div class="final-score"><span>${crest(home, 'l')}<b>${esc(home.name)}</b></span><strong>${m.hg} – ${m.ag}</strong><span>${crest(away, 'l')}<b>${esc(away.name)}</b></span></div>
      ${m.pens ? `<p class="muted">Penáltis: ${m.pens.home} – ${m.pens.away}</p>` : ''}
      <div class="final-scorers"><ul>${scorersOf(m, 'home')}</ul><ul>${scorersOf(m, 'away')}</ul></div>
      <div class="final-stats"><span>Remates <b>${m.shots?.home ?? 0} – ${m.shots?.away ?? 0}</b></span><span>Posse <b>${m.possession?.home ?? 50}% – ${m.possession?.away ?? 50}%</b></span><span>Cantos <b>${m.corners?.home ?? 0} – ${m.corners?.away ?? 0}</b></span></div></div>
    ${table}
    <div class="row end"><button class="btn small ghost" data-act="final-close">Fechar e ver os outros jogos</button></div></div>`;
}
actions['final-close'] = () => { const m = watched(); L.finalClosed = m?.id; const el = document.getElementById('stageOverlay'); if (el) { el.innerHTML = ''; el.dataset.html = ''; } };
// ---------------------------------------------------------------- V16 commentary line (like a TV match engine)
// built from the engine's actions as the picture reaches them; coloured with the kit of the team on the ball
const pick = (arr, k) => arr[Math.abs(k | 0) % arr.length];
function captionFor(a, next, nm, team, view) {
  const [tick, , kind, , side, , , , , , , , out, rs] = a, A = nm(a[3]), T = team(side), B = next ? nm(next[3]) : '';
  const mateTook = next && next[4] === side && (next[2] === 'ctrl' || next[2] === 'int'), theyTook = next && next[4] !== side && (next[2] === 'ctrl' || next[2] === 'int' || next[2] === 'tackle');
  if (rs === 'kickoff') return `O ${T} dá o pontapé de saída`;
  if (rs === 'corner') return `${A} bate o canto…`;
  if (rs === 'fk' && kind !== 'shot') return pick([`Livre para o ${T}: ${A} na bola`, `${A} cobra o livre`], tick);
  if (rs === 'gk') return pick([`Pontapé de baliza de ${A}`, `${A} repõe a bola em jogo`], tick);
  if (kind === 'throw') return mateTook ? `Lançamento lateral de ${A} para ${B}` : `Lançamento lateral para o ${T}`;
  if (kind === 'pass') return mateTook ? pick([`${A} passa para ${B}`, `${A} encontra ${B}`, `${A} entrega em ${B}`, `Passe curto de ${A} para ${B}`], tick) : theyTook ? `${A} tenta o passe… mas ${B} corta` : `${A} procura um colega`;
  if (kind === 'through') return mateTook ? pick([`${A} isola ${B} com um passe em profundidade!`, `Bola nas costas da defesa para ${B}!`], tick) : `${A} tenta o passe em profundidade…`;
  if (kind === 'long') return mateTook ? `${A} faz um passe longo para ${B}` : pick([`${A} faz um passe longo para a frente`, `${A} lança a bola para a frente`], tick);
  if (kind === 'cross') return pick([`${A} faz o cruzamento…`, `${A} cruza para a área…`], tick);
  if (kind === 'clear') return pick([`${A} afasta o perigo`, `${A} alivia para longe`], tick);
  if (kind === 'pen') return `${A} na marca de penálti…`;
  if (kind === 'shot' || kind === 'volley') return out === 'goal' ? `${A} remata!` : pick([`${A} remata!`, `${A} tenta a sua sorte!`, `${A} atira à baliza!`], tick);
  if (kind === 'header') return out === 'clear' ? `${A} afasta de cabeça` : out === 'knock' ? `${A} amortece de cabeça` : `${A} com o cabeceamento!`;
  if (kind === 'save') return /^claim/.test(out) ? `${A} agarra o cruzamento` : /^catch/.test(out) ? pick([`${A} segura a bola`, `Defesa segura de ${A}`], tick) : `${A} defende para a frente!`;
  if (kind === 'block') return `Remate bloqueado por ${A}!`;
  if (kind === 'int') return pick([`Bem intercetada por ${A}`, `${A} interceta o passe`], tick);
  if (kind === 'tackle') return out === 'foul' ? `${A} faz falta!!` : /^won/.test(out) ? pick([`Bom desarme de ${A}`, `${A} recupera a bola`], tick) : '';
  if (kind === 'dribble') return pick([`${A} passa pelo adversário`, `Grande finta de ${A}`], tick);
  return '';
}
function shotOutcomeLine(a, nm, team) {
  const out = a[12], A = nm(a[3]);
  if (out === 'goal') return { text: `GOLO DO ${team(a[4]).toUpperCase()}!!`, goal: true };
  if (out === 'off') return { text: pick([`Mas ${A} remata ao lado!`, `Por cima da barra!`, `Passou perto!`], a[0]) };
  if (out === 'blocked') return { text: 'O remate é bloqueado!' };
  return null;
}
function updateCaption(f, m) {
  const el = document.getElementById('caption'); if (!el) return;
  const v = L.kind === '3d' ? L.view : null;
  if (!v?.actionsBetween) { el.hidden = true; return; }
  const roster = v.roster?.() || [];
  const nm = i => { const r = roster[i]; return r ? r.nm : '?'; };
  const kits = matchKits(club(m.home), club(m.away));
  const team = s => (s === 0 ? club(m.home) : club(m.away)).name;
  const now = f.playhead, from = L.capTick ?? now - 1;
  L.capTick = now;
  const acts = v.actionsBetween(from, now);
  const all = v.actions?.() || [];
  for (const a of acts) {
    const idx = all.indexOf(a), next = idx >= 0 ? all.slice(idx + 1).find(b => b[3] !== a[3]) : null;
    const text = captionFor(a, next, nm, team, v);
    if (!text) continue;
    const big = a[2] === 'shot' || a[2] === 'volley' || a[2] === 'pen' || (a[2] === 'header' && a[12] !== 'clear' && a[12] !== 'knock');
    if (!big && L.capUntil && performance.now() < L.capHoldUntil) continue;   // a new line about every second, not every touch
    L.cap = { text, side: a[4], goal: false };
    L.capHoldUntil = performance.now() + (big ? 1600 : 1000);
    L.capUntil = performance.now() + 3000;
    if (big && (a[2] === 'shot' || a[2] === 'volley' || a[2] === 'pen')) L.capFollow = { a, at: performance.now() + 900 };
  }
  if (L.capFollow && performance.now() > L.capFollow.at) {
    const r = shotOutcomeLine(L.capFollow.a, nm, team); L.capFollow = null;
    if (r) { L.cap = { text: r.text, side: r.goal ? null : null, goal: r.goal, scorerSide: L.cap?.side }; L.capUntil = performance.now() + (r.goal ? 3500 : 2200); L.capHoldUntil = performance.now() + 2000; }
  }
  if (!L.cap || performance.now() > L.capUntil || !running(m)) { el.hidden = true; return; }
  const side = L.cap.goal ? L.cap.scorerSide : L.cap.side;
  const bg = side === 1 ? kits.away[0] : kits.home[0];
  const html = esc(L.cap.text);
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  el.style.setProperty('--cap', bg); el.style.setProperty('--capText', contrastOn(bg));
  el.classList.toggle('goal', !!L.cap.goal);
  el.hidden = false;
}
const running = m => m.phase === 'first' || m.phase === 'second';
function contrastOn(hex) {
  const c = String(hex || '#888').replace('#', ''); const n = parseInt(c.length === 3 ? c.split('').map(x => x + x).join('') : c, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111' : '#fff';
}
function onFrame(f) {
  sound.frame(f, { replay: !!L.view?.replaying });   // V25: the sound follows the picture, repetitions too
  if (L.view?.replaying) { offsideCaption(); const lab = document.getElementById('ownerLabel'); if (lab) lab.hidden = true; const pm = document.getElementById('pMarks'); if (pm && pm.innerHTML) pm.innerHTML = ''; return; }   // a replay: score, clock, commentary and bar stay where the match is
  L.shownClock = f.clock; L.shownTick = f.playhead;
  const m = watched(); if (!m) return;
  const running = m.phase === 'first' || m.phase === 'second' || ((m.phase === 'finished' || m.phase === 'halftime') && !caughtUp(m));
  const set = (id, v) => { const el = document.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
  set('sbClock', running ? `${clockLabel(f.clock, f.second === undefined ? m.phase === 'first' : !f.second)}'` : phaseLabel(m));
  if (!L.shownScore || L.shownScore[0] !== f.hg || L.shownScore[1] !== f.ag) { L.shownScore = [f.hg, f.ag]; set('sbScore', `${f.hg} – ${f.ag}`); }
  try { updateCaption(f, m); } catch (e) { /* the commentary line never breaks the match view */ }
  set('ticker', f.owner ? `${f.owner.n}. ${f.owner.nm} (${f.owner.s === 0 ? club(m.home).name : club(m.away).name})` : running ? 'Bola dividida…' : phaseLabel(m));
  const lab = document.getElementById('ownerLabel');
  if (lab) {
    // the name sits above the head of the player with the ball (not above the ball) and goes the moment he plays it
    const snap = L.kind === '3d' ? L.view?.snapshot?.() : null, q = snap && snap.owner >= 0 ? snap.players[snap.owner] : null;
    // V15: hidden as soon as the ball leaves his feet (a pass or a shot), not when the next player gets it
    const atFeet = q && Math.hypot(snap.bx - q[0], snap.by - q[1]) < 1.8;
    if (L.kind === '3d' && f.owner && q && atFeet && L.view?.project) {
      const p = L.view.project(q[0], q[1], 2.35);
      lab.hidden = !p.visible; lab.style.left = p.x + 'px'; lab.style.top = p.y + 'px';
      // the yellow card shows next to the name (only here or on a clicked player, not floating all the time)
      const html = `${(f.owner.yc | 0) > 0 ? '<i class="card-y" title="Cartão amarelo"></i> ' : ''}${esc(`${f.owner.n}. ${f.owner.nm}`)}`; if (lab.dataset.html !== html) { lab.innerHTML = html; lab.dataset.html = html; }
    } else lab.hidden = true;
  }
  if (L.kind === '3d') drawMarks(); else { const pm = document.getElementById('pMarks'); if (pm && pm.innerHTML) pm.innerHTML = ''; }
  if (running) refreshEvents(m);
  if ((L.sbTick = (L.sbTick || 0) + 1) % 12 === 0) patchSquadBar(m);
  if (L.kind === '3d' && (L.radarTick = (L.radarTick || 0) + 1) % 2 === 0) drawRadar();
}
// V14.4: over the 3D players — the name (and yellow card, if booked) of the players you click
L.pinned = L.pinned || new Set();
function drawMarks() {
  const box = document.getElementById('pMarks'); const v = L.view;
  if (!box || !v?.snapshot || !v.roster) return;
  const snap = v.snapshot(), ros = v.roster(); if (!snap) return;
  const want = new Map();
  snap.players.forEach((q, i) => {
    const r = ros[i]; if (!q || !r || r.off) return;
    const yc = (r.yc | 0) > 0, pin = L.pinned.has(r.id);
    if (!pin) return; // only players you clicked (the ball carrier already has his own label)
    const p = v.project(q[0], q[1], 2.35); if (!p.visible) return;
    want.set(r.id, { x: p.x, y: p.y, yc, pin, txt: `${r.n}. ${r.nm}` });
  });
  for (const el of [...box.children]) if (!want.has(el.dataset.id)) el.remove();
  for (const [id, w] of want) {
    let el = box.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!el) { el = document.createElement('div'); el.dataset.id = id; box.appendChild(el); }
    const html = `${w.yc ? '<i class="card-y" title="Cartão amarelo"></i>' : ''}${w.pin ? `<span>${esc(w.txt)}</span>` : ''}`;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; el.className = 'p-mark' + (w.pin ? ' pin' : ''); }
    el.style.left = w.x + 'px'; el.style.top = w.y + 'px';
  }
}
// click (or tap) on a 3D player: show or hide his name
document.addEventListener('click', e => {
  if (L.kind !== '3d' || !e.target.matches?.('#stage canvas.rf3d-canvas')) return;
  const v = L.view; const snap = v?.snapshot?.(), ros = v?.roster?.(); if (!snap || !ros) return;
  const r = e.target.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
  let best = null, bd = 46;
  snap.players.forEach((q, i) => {
    if (!q || !ros[i]) return;
    for (const z of [0.2, 1.0, 1.8]) { const p = v.project(q[0], q[1], z); if (!p.visible) continue; const d = Math.hypot(p.x - cx, p.y - cy); if (d < bd) { bd = d; best = ros[i]; } }
  });
  if (!best) return;
  if (L.pinned.has(best.id)) L.pinned.delete(best.id); else L.pinned.add(best.id);
  drawMarks();
});
function showMoment(text, sub = '', goal = false, icon = '') {
  const el = document.getElementById('moment'); if (!el) return;
  el.innerHTML = `${icon ? `<span class="moment-card">${icon}</span>` : ''}${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
  el.className = 'moment'; void el.offsetWidth; el.className = 'moment show' + (goal ? ' goal' : '');
}
function onMoment(mo) { if (mo.res === 'foul') foulCaption(mo); else if (mo.res === 'offside') offsideCalled(mo); else if (RES[mo.res] && mo.res !== 'goal') showMoment(RES[mo.res]); }
// V21: a foul is named on the pitch ("Falta — X sobre Y"); a card for it is announced a moment later, when it is shown
function foulCaption(mo) {
  const mm = String(mo.text || '').match(/Falta de (.+) sobre (.+)\.$/);
  L.foulAt = performance.now();
  showMoment(/^Penálti/.test(mo.text || '') ? 'Penálti!' : 'Falta!', mm ? `${mm[1]} sobre ${mm[2]}` : '');
}
// V22: an offside is named on the pitch, then (3D, replays on) shown again with the lines drawn, like on television
const metresFeet = dm => { const n = v => (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v))).replace('.', ','); return `${(dm / 10).toFixed(1).replace('.', ',')} m (${n(dm / 10 * 3.281)} ft)`; };
function offsideCalled(mo) {
  showMoment('Fora de jogo', (String(mo.text || '').match(/Fora de jogo de (.+)\.$/) || [])[1] || '');
  clearTimeout(L.offT);
  if (L.kind !== '3d' || !L.view?.offsideReplay || !replaysOn()) return;
  const id = L.matchId;
  L.offT = setTimeout(() => {   // first the flag and the referee's signal, then the replay
    const v = L.view; if (!v?.offsideReplay || L.matchId !== id || v.replaying || !replaysOn() || performance.now() < (L.rpDue || 0)) return;   // never in the way of a goal replay
    const p = v.offsideReplay(mo); if (!p) return;
    const tag = document.getElementById('replayTag'); if (tag) tag.hidden = false;
    const cap = document.getElementById('caption'); if (cap) cap.hidden = true;
    L.cap = null; L.offCap = `FORA DE JOGO · ${metresFeet(mo.off.m)}`; L.offCol = '#c8102e';
    p.then(() => { const t = document.getElementById('replayTag'); if (t) t.hidden = true; const c = document.getElementById('caption'); if (c && L.offCap) { c.hidden = true; c.dataset.html = ''; } L.offCap = null; L.capTick = null; });
  }, 1300);
}
// the verdict and the margin, while the picture is frozen on the pass
function offsideCaption() {
  const el = document.getElementById('caption'); if (!el || !L.offCap) return;
  const on = !!L.view?.replayFrozen;
  if (on && el.hidden) { el.textContent = L.offCap; el.dataset.html = ''; el.style.setProperty('--cap', L.offCol); el.style.setProperty('--capText', '#fff'); }
  el.hidden = !on;
}
const afterFoul = show => { if (performance.now() - (L.foulAt || -1e9) < 1200) setTimeout(show, 1900); else show(); };
function onGoal(side) { const m = watched(); if (m) showMoment('Golo!', club(side ? m.away : m.home)?.name, true); }
// V16: lower-third card with the scorer (kit colour, number, name, assist), a moment after "Golo!"
const replaysOn = () => localStorage.getItem('rf14-replays') !== '0';
// V16: goal replays (3D): when the celebration ends, the last seconds again from behind the goal, slower
function scheduleReplay(m, e) {
  clearTimeout(L.rpT);
  if (L.kind !== '3d' || !L.view?.replay || !replaysOn()) return;
  const id = L.matchId;
  // V23: like on television, between the celebration and the kick-off: at the faster speeds the fixed 6.8 s fell in the
  // middle of the play that followed, which stopped and went back
  const t0 = performance.now(); L.rpDue = t0 + 6800;
  const due = () => {
    const v = L.view; if (!v?.replay || L.matchId !== id || v.replaying) return;
    const now = performance.now(), kick = now - t0 > 600 && v.actionsBetween?.(L.shownTick, L.shownTick + 8).some(a => a[13] === 'kickoff');
    if (!kick && now - t0 < 6800) { L.rpT = setTimeout(due, 60); return; }
    L.rpDue = 0;
    const p = v.replay(e.tick - 45, e.tick + 10, 10); if (!p) return;
    const tag = document.getElementById('replayTag'); if (tag) tag.hidden = false;
    const cap = document.getElementById('caption'); if (cap) cap.hidden = true;
    L.cap = null;
    const call = v.replayCall; L.offCap = call ? `EM JOGO · ${call.m ? metresFeet(-call.m) : 'em linha'}` : null; L.offCol = '#15803d';   // V22: tight onside call on the pass
    p.then(() => { const t = document.getElementById('replayTag'); if (t) t.hidden = true; const c = document.getElementById('caption'); if (c && L.offCap) { c.hidden = true; c.dataset.html = ''; } L.offCap = null; L.capTick = null; });
  };
  L.rpT = setTimeout(due, 500);
}
function showScorer(m, e, vis) {
  const el = document.getElementById('scorerCard'); if (!el) return;
  const side = e.side === 'away' ? 'away' : 'home', t = club(m[side]); if (!t) return;
  const kits = matchKits(club(m.home), club(m.away)), kit = kits[side];
  const og = e.scorerId === null, pen = /^PENÁLTI/.test(e.text);
  const ros = L.view?.roster?.() || [];
  const scorer = og ? null : t.players.find(p => p.id === e.scorerId);
  const ogName = og ? (e.text.match(/Autogolo de ([^!]+)!/) || [])[1] : null;
  const n = scorer ? ros.find(r => r.id === scorer.id)?.n : null;
  const assist = e.assistId ? t.players.find(p => p.id === e.assistId)?.name : (e.text.match(/Assistência de ([^.]+)\./) || [])[1];
  const nth = scorer ? vis.filter(x => x.type === 'goal' && x.scorerId === scorer.id).length : 0;
  const sub = og ? 'Autogolo' : [pen ? 'De penálti' : /de cabeça/.test(e.text) ? 'De cabeça' : '', assist ? `Assistência: ${assist}` : ''].filter(Boolean).join(' · ');
  const extra = nth === 2 ? 'BIS!' : nth === 3 ? 'HAT-TRICK!' : nth > 3 ? `${nth} golos!` : '';
  el.style.setProperty('--sc', kit[0]); el.style.setProperty('--scText', contrastOn(kit[0]));
  el.innerHTML = `<div class="sc-num">${n || '⚽'}</div><div class="sc-body"><div class="sc-top">${crest(t, 's')}<span>${esc(t.name)}</span><span class="sc-min">${esc(String(e.minute))}'</span></div><div class="sc-name">${esc(og ? ogName || '' : scorer?.name || '')}${extra ? ` <em>${extra}</em>` : ''}</div>${sub ? `<div class="sc-sub">${esc(sub)}</div>` : ''}</div>`;
  clearTimeout(L.scT1); clearTimeout(L.scT2);
  scheduleReplay(m, e);
  L.scT1 = setTimeout(() => { el.hidden = false; el.classList.remove('out'); void el.offsetWidth; el.classList.add('in'); }, 1500);
  L.scT2 = setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.hidden = true; el.classList.remove('in', 'out'); }, 400); }, 6500);
}
function refreshEvents(m) {
  const box = document.getElementById('events'); if (!box) return;
  const vis = visibleEvents(m); const key = vis.length + ':' + (vis.at(-1)?.text || '');
  if (key === L.evKey) return; L.evKey = key;
  box.innerHTML = eventsHTML(m);
  // substitutions, injuries and cards get a caption on the pitch when the picture reaches them
  L.capShown ||= new Set();
  for (const e of vis) {
    if (!['sub', 'injury', 'red', 'card', 'goal'].includes(e.type) || e.tick === undefined) continue;
    const key = m.id + e.tick + e.text; if (L.capShown.has(key)) continue;
    L.capShown.add(key);
    if (e.tick < L.shownTick - 80) continue; // old news (e.g. after opening the match late)
    const team = club(e.side === 'away' ? m.away : m.home)?.name || '';
    if (e.type === 'goal') { showScorer(m, e, vis); continue; }
    if (e.type === 'sub') { const mm = e.text.match(/sai (.+), entra (.+)\.$/); showMoment('Substituição', mm ? `Sai ${mm[1]} · entra ${mm[2]}` : e.text); }
    else if (e.type === 'injury') { const mm = e.text.match(/Lesão de ([^.]+)\./); showMoment('Jogador lesionado', `${mm ? mm[1] : ''} (${team})`); }
    else if (e.type === 'red') afterFoul(() => showMoment('Expulsão!', e.text.replace(/^[^A-Za-zÀ-ú]+/, ''), false, cardIcon(e)));
    else { const mm = e.text.match(/para ([^(.]+)/); afterFoul(() => showMoment('Cartão amarelo', mm ? `${mm[1].trim()} (${team})` : e.text, false, cardIcon(e))); }
  }
}
function patch() {
  const w = S.world; if (!w?.live) return;
  const scores = document.getElementById('liveScores');
  if (scores) patchScores(scores, !watched());
  const pr = document.getElementById('liveProgress'); if (pr) pr.textContent = progress();
  const sk = document.getElementById('skipBox'); if (sk) { const h = skipBtn(); if (sk.dataset.h !== h) { sk.dataset.h = h; sk.innerHTML = h; } }
  const m = watched(); if (!m) return;
  const st = document.getElementById('stats'); if (st) st.innerHTML = statsHTML(m);
  refreshTeamPanes(m);
  refreshEvents(m);
  const side = sideOf(m), ctl = document.getElementById('controls');
  if (ctl && side) {
    const s = structOf(m, side);
    if (s !== L.struct) { L.struct = s; ctl.innerHTML = controlsHTML(m, side); }
    else { const wait = document.getElementById('liveWait'); if (wait) wait.textContent = progress(); const out = document.getElementById('lvOut'); if (out) for (const o of out.options) { const p = club(m[side]).players.find(x => x.id === o.value); if (p) o.textContent = `${p.name} · ${p.pos} · ${m.condition?.[p.id] ?? 100}%${m.injured.includes(p.id) ? ' · lesionado' : ''}`; } }
  }
  if (!L.view) { const sb = document.getElementById('sbScore'); if (sb) sb.textContent = `${m.hg} – ${m.ag}`; const c = document.getElementById('sbClock'); if (c) c.textContent = phaseLabel(m); }
}

// ---------------------------------------------------------------- actions
actions.cam = el => { localStorage.setItem('rf14-cam', el.dataset.cam); L.view?.setCamera?.(el.dataset.cam); document.querySelectorAll('#camSeg button').forEach(b => b.classList.toggle('on', b === el)); };
actions['live-view'] = el => { L.no3d = false; localStorage.setItem('rf14-view', el.dataset.v); destroyView(); emit('rerender'); };
actions.watch = el => { L.pick = el.dataset.id || null; destroyView(); L.matchId = null; emit('rerender'); };
actions['tac-panel'] = () => { const p = document.getElementById('tacPanel'); if (p) { p.hidden = !p.hidden; if (!p.hidden) p.innerHTML = tacPanelHTML(); } };
actions.replays = (el) => { const on = !replaysOn(); localStorage.setItem('rf14-replays', on ? '1' : '0'); const b = el?.closest?.('button') || document.querySelector('[data-act=replays]'); if (b) { b.classList.toggle('on', on); b.textContent = `Repetições ${on ? 'sim' : 'não'}`; } if (!on) { clearTimeout(L.rpT); clearTimeout(L.offT); L.view?.skipReplay?.(); } };
actions['skip-replay'] = () => { L.view?.skipReplay?.(); };
actions.radar = () => { const on = localStorage.getItem('rf14-radar') !== '0'; localStorage.setItem('rf14-radar', on ? '0' : '1'); const cv = document.getElementById('radar'); if (cv) cv.remove(); else { const c = document.createElement('canvas'); c.className = 'radar'; c.id = 'radar'; c.width = 210; c.height = 136; document.getElementById('stage')?.appendChild(c); } };
// tactics: every change is sent at once (debounced) and both panels show the same choice
const TAC_IDS = { mentality: ['tpM', 'lvM'], intensity: ['tpI', 'lvI'], tempo: ['tpT', 'lvT'], line: ['tpL', 'lvL'], pass: ['tpP', 'lvP'], width: ['tpW', 'lvW'] };
let tacTimer = null;
function sendTac(next, label) {
  L.tac = { ...curTac(), ...next };
  for (const [k, ids] of Object.entries(TAC_IDS)) for (const id of ids) { const e = document.getElementById(id); if (e && e.value !== L.tac[k]) e.value = L.tac[k]; }
  const x = document.getElementById('tpX'); if (x) x.checked = !!L.tac.trap;
  clearTimeout(tacTimer);
  tacTimer = setTimeout(() => { const v = { ...L.tac }; run(() => post('live-tactics', v), label || 'Tática aplicada.'); }, 350);
}
actions['tac-preset'] = el => { const [name, v] = PRESETS[Number(el.dataset.i)]; sendTac(v, `Tática: ${name.toLowerCase()}.`); };
// V16: a saved tactic in one go (mentality, intensity and the team instructions; the formation stays as it is in this game)
changes['live-slot'] = el => {
  const m = watched(), side = m && sideOf(m), sl = side && club(m[side])?.tacticSlots?.[Number(el.value)]; if (!sl) return;
  const x = sl.tactics || {};
  sendTac({ mentality: sl.mentality, intensity: sl.intensity, tempo: x.tempo || 'Normal', line: x.line || 'Normal', pass: x.pass || 'Misto', width: x.width || 'Normal', trap: !!x.trap }, `Tática ${Number(el.value) + 1} aplicada.`);
  el.value = '';
};
changes['live-tac'] = el => {
  if (el.id === 'tpX') return sendTac({ trap: el.checked });
  const key = Object.keys(TAC_IDS).find(k => TAC_IDS[k].includes(el.id));
  if (key) sendTac({ [key]: el.value });
};
actions['live-skip'] = () => { if (L.skipping) return; L.skipping = true; const sk = document.getElementById('skipBox'); if (sk) sk.innerHTML = skipBtn(); run(() => post('live-skip', {}), 'A saltar para os resultados finais…').then(r => { if (r === undefined) { L.skipping = false; const b = document.getElementById('skipBox'); if (b) b.innerHTML = skipBtn(); } }); };
actions['half-go'] = () => run(() => post('live-continue', {}), 'Pronto para a 2.ª parte.');
changes['sub-out'] = el => { L.subOut = el.value; const m = watched(), side = m && sideOf(m); if (side) { L.struct = structOf(m, side); document.getElementById('controls').innerHTML = controlsHTML(m, side); } };
actions['sb-pick'] = el => {
  L.subOut = el.dataset.id === L.subOut ? null : (el.dataset.id || null);
  const m = watched(); if (!m) return;
  // from the squad bar: open your team's tab, where the bench is
  const side = sideOf(m), tabBtn = side && document.querySelector(`[data-act="live-tab"][data-tab="${side}"]`);
  if (L.subOut && tabBtn && liveTab(m) !== side) { actions['live-tab'](tabBtn); tabBtn.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  patchSquadBar(m); refreshTeamPanes(m, true);
};
actions['sb-sub'] = el => {
  const outId = el.dataset.out, inId = el.dataset.in; L.subOut = null;
  run(() => post('live-sub', { outId, inId }), r => r?.result?.pending ? 'Substituição pronta: entra quando a bola sair.' : 'Substituição feita.');
};
actions['live-sub'] = () => {
  const outId = document.getElementById('lvOut')?.value, inId = document.getElementById('lvIn')?.value;
  if (!outId || !inId) return toast('Escolhe quem sai e quem entra.');
  L.subOut = null;
  run(() => post('live-sub', { outId, inId }), r => r?.result?.pending ? 'Substituição pronta: entra quando a bola sair.' : 'Substituição feita.');
};

// ---------------------------------------------------------------- round summary (after every game of the round has finished)
const PRE_KEY = 'rf14-pre-round';
on('stage', ({ to, next }) => {
  if (to !== 'live' || !S.world) return;
  const pos = {};
  for (const d of [1, 2, 3, 4]) standingsOf(d).forEach((c, i) => { pos[c.id] = i; });
  try { sessionStorage.setItem(PRE_KEY, JSON.stringify({ world: S.world.id, season: next.season, roundsPlayed: next.roundsPlayed, cup: !!next.live?.cup, cupName: next.live?.cupName || '', cupStage: next.live?.cupStage || '', pos })); } catch { /* ignore */ }
});
function preRound() { try { const p = JSON.parse(sessionStorage.getItem(PRE_KEY)); return p && p.world === S.world?.id ? p : null; } catch { return null; } }
register('resumo', {
  label: 'Resumo da jornada', title: 'Resumo da jornada', when: () => S.world?.stage !== 'live' && !!myClub(),
  render() {
    const w = S.world, t = myClub(), pre = preRound(), e = ext();
    const cup = pre?.cup && e.lastCupResults;
    const games = cup ? e.lastCupResults.games : (w.results || []).filter(g => club(g.home)?.div === t.div || club(g.away)?.div === t.div);
    const own = games.find(g => g.home === t.id || g.away === t.id);
    let headline = '<p class="muted">O teu clube não jogou nesta ronda.</p>';
    if (own) {
      const side = own.home === t.id ? 'home' : 'away', gf = side === 'home' ? own.hg : own.ag, ga = side === 'home' ? own.ag : own.hg;
      const won = own.pens ? own.pens[side] > own.pens[side === 'home' ? 'away' : 'home'] : gf > ga;
      const verdict = own.pens ? (won ? 'Passaste nos penáltis!' : 'Eliminado nos penáltis') : gf > ga ? 'Vitória!' : gf < ga ? 'Derrota' : 'Empate';
      headline = `<div class="final-head"><small>${verdict}</small><div class="final-score"><span>${crest(club(own.home), 'l')}<b>${esc(clubName(own.home))}</b></span><strong>${own.hg} – ${own.ag}</strong><span>${crest(club(own.away), 'l')}<b>${esc(clubName(own.away))}</b></span></div>${own.pens ? `<p class="muted">Penáltis: ${own.pens.home} – ${own.pens.away}</p>` : ''}</div>`;
    }
    const sameSeason = pre && pre.season === w.season;
    const rows = standingsOf(t.div).map((c, i) => ({ c, ...w.standings[c.id], move: sameSeason && !cup && pre.pos[c.id] !== undefined ? pre.pos[c.id] - i : 0 }));
    const results = `<div class="scores">${games.map(g => `<div class="sc ${[g.home, g.away].includes(t.id) ? 'mine' : ''}"><span>${esc(clubName(g.home))}</span><b>${g.hg} – ${g.ag}${g.pens ? ` <small>(${g.pens.home}-${g.pens.away} gp)</small>` : ''}</b><span>${esc(clubName(g.away))}</span><small></small></div>`).join('')}</div>`;
    const title = cup ? `${esc(e.lastCupResults.name)} · ${esc(e.lastCupResults.stage)}` : `Jornada ${w.roundsPlayed ? Math.min(24, w.round || 24) : 1} terminada`;
    return `<div class="round-summary">${panel(title, headline + `<div class="row end" style="margin-top:12px"><button class="btn" data-act="go" data-screen="jornada">Todos os resultados e golos</button><button class="btn primary" data-act="go" data-screen="inicio">Continuar</button></div>`)}
      <div class="cols">${panel(cup ? 'Resultados da eliminatória' : `Resultados · ${t.div}.ª Divisão`, results)}
      ${panel(`Classificação · ${t.div}.ª Divisão`, tableHTML(rows, t.id, t.div) + (cup ? '<p class="muted">Jogo de taça: a classificação do campeonato não mexeu.</p>' : ''))}</div></div>`;
  }
});

// full screen for the live match: the picture fills the phone, the controls sit on top of it
const root = document.documentElement;
actions.immersive = async () => {
  root.classList.add('immersive'); root.classList.remove('imm-off');
  try { if (!document.fullscreenElement) await root.requestFullscreen({ navigationUI: 'hide' }); } catch { /* not allowed here: the CSS still fills the window */ }
  try { await screen.orientation?.lock?.('landscape'); } catch { /* desktop browsers refuse, phones in full screen allow it */ }
};
actions['immersive-off'] = async () => {
  root.classList.remove('immersive', 'bench-open'); root.classList.add('imm-off');
  try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
  try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* ignore */ }
};
actions['bench-panel'] = () => root.classList.toggle('bench-open');
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && root.classList.contains('immersive')) root.classList.remove('immersive', 'bench-open'); });
on('stage', ({ to }) => { if (to !== 'live') { root.classList.remove('immersive', 'bench-open', 'imm-off'); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } });
