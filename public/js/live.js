/* RetroFoot '98 V14 · jogo ao vivo.
 * O servidor simula; aqui mostra-se o jogo em 3D (ou 2D), o relato sincronizado com a imagem, as estatísticas,
 * os comandos do treinador (tática, substituições, intervalo) e os resultados dos outros jogos. */
import { S, esc, num, speedSlider, actions, changes, on, emit, myClub, club, clubName, crest, matchKits, shortName, run, post, toast, isLocal } from './core.js';
import { register, panel, empty } from './screens/registry.js';

const L = { view: null, kind: null, matchId: null, since: 0, timer: null, inflight: false, shownTick: 0, shownClock: 0, shownScore: null, struct: '', evKey: '', pick: null, seen: {}, lastFetch: 0 };
const ICON = { goal: '⚽', penalty: '⚽', 'penalty-award': '🎯', 'penalty-miss': '✖', card: '🟨', red: '🟥', injury: '✚', sub: '⇄', tactics: '♟', shot: '◎', whistle: '📣', offside: '⚑', play: '·', pass: '·' };
const RES = { over: 'Por cima!', wide: 'Ao lado!', save: 'Defesa!', block: 'Bloqueado!', goal: 'Golo!' };
const minuteOf = c => Math.min(c >= 2700 ? 90 : 45, Math.floor(c / 60) + 1);
const ownMatch = () => { const id = myClub()?.id; return S.world.live?.matches.find(m => m.home === id || m.away === id) || null; };
const watched = () => { const own = ownMatch(); const id = L.pick || own?.id; return S.world.live?.matches.find(m => m.id === id) || own || null; };
const sideOf = m => m.home === myClub()?.id ? 'home' : m.away === myClub()?.id ? 'away' : null;
const phaseLabel = m => m.phase === 'halftime' ? 'Intervalo' : m.phase === 'injury' ? 'Assistência' : m.phase === 'finished' ? 'Final' : `${Math.max(1, m.minute)}'`;
const progress = () => { const ms = S.world.live?.matches || []; return `${ms.filter(m => m.phase === 'finished').length} de ${ms.length} jogos terminados`; };
const prefView = () => localStorage.getItem('rf14-view') || '3d';

function destroyView() { L.view?.destroy(); L.view = null; L.kind = null; }
function stopLive() { clearInterval(L.timer); L.timer = null; destroyView(); L.matchId = null; }
on('leave', stopLive);
on('world', ({ prev, next }) => { if (S.screen === 'jogo' && prev.actingAs !== next.actingAs) { L.pick = null; destroyView(); L.matchId = null; emit('rerender'); } });
on('live', () => { if (S.screen === 'jogo') patch(); });
on('stage', ({ to }) => { if (to !== 'live') stopLive(); });

// ---------------------------------------------------------------- screen
register('jogo', {
  label: 'Jogo ao vivo', title: 'Jogo ao vivo', when: () => S.world?.stage === 'live',
  render() {
    const w = S.world;
    if (w.quick || w.live?.quick) return quickBoard();
    const m = watched();
    if (!m) return `<div class="page-head"><div><h1>${w.live?.cupName ? esc(w.live.cupName) : `Jornada ${w.round + 1}`}</h1><p>O teu clube não joga nesta ronda. Escolhe um jogo para ver.</p></div></div>${panel('Resultados ao vivo', `<div class="scores" id="liveScores">${scoresHTML(true)}</div>`)}`;
    const home = club(m.home), away = club(m.away), kits = matchKits(home, away);
    const side = sideOf(m);
    const cams = [['tv', 'TV'], ['alto', 'Alto'], ['baliza', 'Baliza'], ['perto', 'Perto']];
    const cam = localStorage.getItem('rf14-cam') || 'tv';
    return `<div class="live">
      <div>
        <div class="stage" id="stage">
          <div class="scorebug"><span class="kit" style="background:${kits.home[0]}"></span><span>${esc(shortName(home))}</span><span class="score" id="sbScore">${m.hg} – ${m.ag}</span><span>${esc(shortName(away))}</span><span class="kit" style="background:${kits.away[0]}"></span><span class="clock" id="sbClock">${phaseLabel(m)}</span></div>
          <div class="stage-tools">${speedSlider(true)}${prefView() === '3d' ? `<div class="seg" id="camSeg">${cams.map(([k, l]) => `<button class="${cam === k ? 'on' : ''}" data-act="cam" data-cam="${k}">${l}</button>`).join('')}</div>` : ''}${prefView() === '3d' ? `<button class="btn small ghost" data-act="radar" title="Mostrar ou esconder o radar">Radar</button>` : ''}<div class="seg">${[['3d', '3D'], ['2d', '2D']].map(([k, l]) => `<button class="${prefView() === k ? 'on' : ''}" data-act="live-view" data-v="${k}">${l}</button>`).join('')}</div></div>
          <div class="owner-label" id="ownerLabel" hidden></div>
          ${prefView() === '3d' && localStorage.getItem('rf14-radar') !== '0' ? '<canvas class="radar" id="radar" width="210" height="136" aria-label="Radar tático"></canvas>' : ''}
          ${side ? `<button class="btn small tac-toggle" data-act="tac-panel">Tática</button><div class="tac-panel" id="tacPanel" hidden>${tacPanelHTML()}</div>` : ''}
          <div class="moment" id="moment"></div>
          <div id="stageOverlay"></div>
        </div>
        <div class="ticker"><span class="dotlive"></span><span id="ticker">${esc(home.name)} – ${esc(away.name)} · ${m.cup ? esc(S.world.live.cupStage || 'Taça') : `${m.division}.ª Divisão`}${m.derby ? ' · dérbi' : ''}</span></div>
        ${panel('Resultados ao vivo', `<div class="scores" id="liveScores">${scoresHTML(false)}</div>`, `<span class="muted" id="liveProgress">${progress()}</span>`)}
      </div>
      <div>
        ${side ? panel('Banco do treinador', `<div id="controls">${controlsHTML(m, side)}</div>`) : `<div class="notice">Estás a ver ${esc(home.name)} – ${esc(away.name)}. ${ownMatch() ? '<button class="linkish" data-act="watch" data-id="">Voltar ao teu jogo</button>' : ''}</div>`}
        ${panel('Estatísticas', `<div id="stats">${statsHTML(m)}</div>`)}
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
function tacPanelHTML() {
  const t = myClub(), x = t?.tactics || {};
  const o = (id, list, v) => `<select id="${id}">${list.map(k => `<option ${k === v ? 'selected' : ''}>${k}</option>`).join('')}</select>`;
  return `<div class="row between"><b>Tática ao vivo</b><button class="linkish" data-act="tac-panel">Fechar</button></div>
    <div class="presets">${PRESETS.map(([l], i) => `<button class="btn small" data-act="tac-preset" data-i="${i}">${l}</button>`).join('')}</div>
    <div class="fields"><label class="field"><span>Mentalidade</span>${o('tpM', ['Defender', 'Normal', 'Atacar'], t?.mentality)}</label><label class="field"><span>Intensidade</span>${o('tpI', ['Baixa', 'Normal', 'Alta'], t?.intensity)}</label>
    <label class="field"><span>Ritmo</span>${o('tpT', ['Lento', 'Normal', 'Rápido'], x.tempo || 'Normal')}</label><label class="field"><span>Linha</span>${o('tpL', ['Recuada', 'Normal', 'Subida'], x.line || 'Normal')}</label>
    <label class="field"><span>Passe</span>${o('tpP', ['Curto', 'Misto', 'Direto'], x.pass || 'Misto')}</label><label class="field"><span>Largura</span>${o('tpW', ['Estreito', 'Normal', 'Largo'], x.width || 'Normal')}</label></div>
    <label class="check"><input type="checkbox" id="tpX" ${x.trap ? 'checked' : ''}> Armadilha de fora de jogo</label>
    <button class="btn primary block" data-act="tac-apply">Aplicar já</button>`;
}
function drawRadar() {
  const cv = document.getElementById('radar'); if (!cv || !L.view?.snapshot) return;
  const s = L.view.snapshot(); if (!s) return;
  const m = watched(); if (!m) return;
  const k = matchKits(club(m.home), club(m.away));
  const g = cv.getContext('2d'), Wc = cv.width, Hc = cv.height, sx = Wc / 105, sy = Hc / 68;
  g.fillStyle = 'rgba(18,64,30,.82)'; g.fillRect(0, 0, Wc, Hc);
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1;
  g.strokeRect(1, 1, Wc - 2, Hc - 2); g.beginPath(); g.moveTo(Wc / 2, 0); g.lineTo(Wc / 2, Hc); g.stroke();
  g.beginPath(); g.arc(Wc / 2, Hc / 2, 9.15 * sx, 0, Math.PI * 2); g.stroke();
  g.strokeRect(1, (34 - 20.16) * sy, 16.5 * sx, 40.32 * sy); g.strokeRect(Wc - 1 - 16.5 * sx, (34 - 20.16) * sy, 16.5 * sx, 40.32 * sy);
  for (const p of s.players) {
    if (!p) continue;
    g.fillStyle = p[3] === 0 || p[3] === 11 ? (p[2] ? '#2bb673' : '#e9d23a') : k[p[2] ? 'away' : 'home'][0];
    g.strokeStyle = 'rgba(0,0,0,.6)';
    g.beginPath(); g.arc(p[0] * sx, p[1] * sy, p[3] === s.owner ? 5 : 3.6, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(s.bx * sx, s.by * sy, 2.4, 0, Math.PI * 2); g.fill();
}

function quickBoard() {
  const w = S.world;
  return `<div class="page-head"><div><h1>${w.live?.cupName ? `${esc(w.live.cupName)} · ${esc(w.live.cupStage || '')}` : `Jornada ${w.round + 1}`}</h1><p>Modo rápido: os resultados vão caindo como no Elifoot.</p></div><span class="tag amber" id="liveProgress">${progress()}</span></div>${panel('Resultados', `<div class="scores" id="liveScores">${scoresHTML(false)}</div>`)}`;
}
function scoresHTML(withWatch) {
  const w = S.world, me = myClub()?.id, ms = w.live?.matches || [];
  const groups = w.live?.cup ? [[w.live.cupName, ms]] : [1, 2, 3, 4].map(d => [`${d}.ª Divisão`, ms.filter(m => m.division === d)]);
  const ownId = L.view && L.matchId;
  return groups.map(([title, list]) => list.length ? `<h5>${esc(title)}</h5>${list.map(m => {
    const shown = ownId === m.id && L.shownScore && m.phase !== 'finished' ? L.shownScore : [m.hg, m.ag];
    const key = shown.join(':'), flash = L.seen[m.id] !== undefined && L.seen[m.id] !== key; L.seen[m.id] = key;
    return `<div class="sc ${[m.home, m.away].includes(me) ? 'mine' : ''} ${flash ? 'flash' : ''}"><span>${esc(clubName(m.home))}</span><b>${shown[0]} – ${shown[1]}${m.pens ? ` <small>(${m.pens.home}-${m.pens.away} gp)</small>` : ''}</b><span>${esc(clubName(m.away))}</span><small>${S.world.quick ? phaseLabel(m) : withWatch || m.id !== ownId ? `<button class="linkish" data-act="watch" data-id="${m.id}">${phaseLabel(m)}</button>` : phaseLabel(m)}</small></div>`;
  }).join('')}` : '').join('');
}
function statsHTML(m) {
  const row = (label, a, b, fmt = v => v) => { const t = (+a || 0) + (+b || 0), lp = t ? Math.max(4, Math.round(a / t * 100)) : 50; const k = matchKits(club(m.home), club(m.away)); return `<div class="statrow"><span>${fmt(a || 0)}</span><span class="lbl">${label}</span><span>${fmt(b || 0)}</span><div class="bars"><i style="width:${lp}%;background:${k.home[0]}"></i><i style="width:${100 - lp}%;background:${k.away[0]}"></i></div></div>`; };
  const p = m.possession || {};
  return row('Posse de bola', p.home, p.away, v => v + '%') + row('Remates', m.shots?.home, m.shots?.away) + row('À baliza', m.shotsOnTarget?.home, m.shotsOnTarget?.away) + row('Golos esperados', m.xg?.home, m.xg?.away, v => Number(v).toFixed(2)) + row('Passes certos', m.accuratePasses?.home, m.accuratePasses?.away) + row('Cantos', m.corners?.home, m.corners?.away) + row('Faltas', m.fouls?.home, m.fouls?.away) + row('Foras de jogo', m.offsides?.home, m.offsides?.away);
}
function visibleEvents(m) {
  const ev = m.events || [];
  if (m.phase === 'finished' || !L.view || L.matchId !== m.id) return ev;
  return ev.filter(e => e.tick === undefined ? e.minute <= minuteOf(L.shownClock) : e.tick <= L.shownTick || e.type === 'sub' || e.type === 'tactics');
}
function eventsHTML(m) {
  const list = visibleEvents(m).filter(e => !e.quiet || e.type === 'offside').slice(-40).reverse();
  return list.length ? list.map(e => `<div class="ev ${e.type === 'goal' || e.type === 'penalty' ? 'goal' : ''}"><b>${e.minute}'</b><span>${ICON[e.type] || '·'}</span><span>${esc(e.text)}</span></div>`).join('') : '<p class="muted">À espera do pontapé de saída.</p>';
}
function controlsHTML(m, side) {
  const t = myClub(), x = t.tactics || {};
  if (m.phase === 'finished') return `<p><b>Fim do teu jogo: ${m.hg} – ${m.ag}.</b></p><p class="muted">Quando os outros jogos acabarem, voltas à preparação da próxima jornada. <span id="liveWait">${progress()}</span></p>`;
  const o = (list, v) => list.map(k => `<option ${k === v ? 'selected' : ''}>${k}</option>`).join('');
  const club_ = club(m[side]), ids = m.lineups[side], off = new Set(m.sentOff || []), used = new Set(m.subbedOut || []);
  const playing = ids.map(id => club_.players.find(p => p.id === id)).filter(p => p && !off.has(p.id));
  const urgent = playing.find(p => m.phase === 'injury' && m.injured.includes(p.id));
  const tired = [...playing].filter(p => p.pos !== 'G').sort((a, b) => (m.condition?.[a.id] ?? 100) - (m.condition?.[b.id] ?? 100))[0];
  const chosen = L.subOut && playing.some(p => p.id === L.subOut) ? playing.find(p => p.id === L.subOut) : urgent || tired || playing[0];
  const bench = club_.players.filter(p => !ids.includes(p.id) && !used.has(p.id) && !(p.injury > 0) && p.pos === chosen?.pos);
  const canSub = m.substitutions[side] < 3;
  return `${m.phase === 'halftime' ? `<div class="notice"><b>Intervalo.</b> Ajusta a equipa e começa a 2.ª parte (há um limite de tempo).</div><button class="btn primary block" data-act="half-go" ${m.halfReady?.[side] ? 'disabled' : ''}>${m.halfReady?.[side] ? 'À espera do adversário…' : 'Começar a 2.ª parte'}</button><hr style="border:0;border-top:1px solid var(--line-soft);margin:14px 0">` : ''}
    ${m.phase === 'injury' ? `<div class="notice red">${m.pausedSide === side ? '<b>Jogador lesionado.</b> Podes substituí-lo agora (30 segundos).' : 'O adversário está a receber assistência.'}</div>` : ''}
    <div class="fields"><label class="field"><span>Mentalidade</span><select id="lvM">${o(['Defender', 'Normal', 'Atacar'], t.mentality)}</select></label><label class="field"><span>Intensidade</span><select id="lvI">${o(['Baixa', 'Normal', 'Alta'], t.intensity)}</select></label>
    <label class="field"><span>Ritmo</span><select id="lvT">${o(['Lento', 'Normal', 'Rápido'], x.tempo || 'Normal')}</select></label><label class="field"><span>Linha</span><select id="lvL">${o(['Recuada', 'Normal', 'Subida'], x.line || 'Normal')}</select></label>
    <label class="field"><span>Passe</span><select id="lvP">${o(['Curto', 'Misto', 'Direto'], x.pass || 'Misto')}</select></label><label class="field"><span>Largura</span><select id="lvW">${o(['Estreito', 'Normal', 'Largo'], x.width || 'Normal')}</select></label></div>
    <button class="btn block" style="margin-top:10px" data-act="live-tactics">Aplicar tática</button>
    <h3 style="margin:16px 0 8px">Substituições <small class="muted">${m.substitutions[side]} de 3</small></h3>
    ${canSub ? `<div class="stack"><label class="field"><span>Sai (condição física)</span><select id="lvOut" data-change="sub-out">${playing.map(p => `<option value="${p.id}" ${chosen?.id === p.id ? 'selected' : ''}>${esc(p.name)} · ${p.pos} · ${m.condition?.[p.id] ?? 100}%${m.injured.includes(p.id) ? ' · lesionado' : ''}</option>`).join('')}</select></label>
      <label class="field"><span>Entra</span><select id="lvIn">${bench.map(p => `<option value="${p.id}">${esc(p.name)} · ${p.pos} · força ${p.skill}</option>`).join('') || '<option value="">Sem suplentes desta posição</option>'}</select></label>
      <button class="btn" data-act="live-sub" ${bench.length ? '' : 'disabled'}>Fazer substituição</button></div>` : '<p class="muted">Já fizeste as três substituições.</p>'}`;
}
const structOf = (m, side) => [m.id, m.phase, m.substitutions?.[side], (m.lineups?.[side] || []).join(','), m.halfReady?.[side], (m.injured || []).join(','), (m.sentOff || []).join(','), L.subOut].join('|');

// ---------------------------------------------------------------- mount and patch
let mountSeq = 0;
async function mount() {
  const seq = ++mountSeq;
  const m = watched(); if (!m || S.world.quick) { ensureTimer(); return; }
  const stage = document.getElementById('stage'); if (!stage) return;
  const want = prefView();
  if (L.view && L.matchId === m.id && L.kind === want && stage.contains(L.view.canvas || stage.querySelector('canvas'))) return;
  destroyView();
  if (L.matchId !== m.id) { L.since = 0; L.shownScore = null; L.evKey = ''; L.shownTick = 0; }
  L.matchId = m.id; L.since = 0;
  const home = club(m.home), away = club(m.away), kits = matchKits(home, away);
  const side = sideOf(m);
  L.struct = side ? structOf(m, side) : '';
  let made = false;
  if (want === '3d') {
    try {
      const mod = await import('./stadium3d.js');
      if (seq !== mountSeq || document.getElementById('stage') !== stage) return;
      if (mod.webglAvailable()) {
        L.view = mod.createStadium3D(stage, { colors: kits, names: [home.name, away.name], short: [shortName(home), shortName(away)], camera: localStorage.getItem('rf14-cam') || 'tv', side: side === 'away' ? 1 : 0, seatA: kits.home[0], seatB: kits.away[0], onFrame, onMoment, onGoal, onError: () => { toast('O 3D não carregou neste computador: a mostrar em 2D.', 'err'); localStorage.setItem('rf14-view', '2d'); emit('rerender'); } });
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
    const r = await fetch(`/api/worlds/${wid}/live-frames?since=${L.since}&match=${mid}`, { credentials: 'same-origin', cache: 'no-store', headers });
    if (!r.ok) return;
    const d = await r.json();
    if (S.world?.id !== wid || L.matchId !== mid || d.matchId !== mid) return;
    L.view?.push(d);
    if (d.frames?.length) L.since = d.frames[d.frames.length - 1][0];
    if (L.kind === '3d') overlay(d.phase);
  } catch { /* next poll retries */ } finally { L.inflight = false; }
}
function overlay(phase) {
  const el = document.getElementById('stageOverlay'); if (!el) return;
  const m = watched(); if (!m) return;
  const caught = !L.view || L.shownTick >= (L.view.latestTick?.() || 0) - 2;
  const show = caught && (phase === 'halftime' || phase === 'finished');
  const html = show ? `<div class="overlay-msg"><div><h2>${phase === 'halftime' ? 'Intervalo' : 'Fim do jogo'}</h2><p style="font-family:var(--head);font-size:2rem;font-weight:700">${esc(club(m.home).name)} ${m.hg} – ${m.ag} ${esc(club(m.away).name)}</p></div></div>` : '';
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
function onFrame(f) {
  L.shownClock = f.clock; L.shownTick = f.playhead;
  const m = watched(); if (!m) return;
  const running = m.phase === 'first' || m.phase === 'second';
  const set = (id, v) => { const el = document.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
  set('sbClock', running ? `${minuteOf(f.clock)}'` : phaseLabel(m));
  if (!L.shownScore || L.shownScore[0] !== f.hg || L.shownScore[1] !== f.ag) { L.shownScore = [f.hg, f.ag]; set('sbScore', `${f.hg} – ${f.ag}`); }
  set('ticker', f.owner ? `${f.owner.n}. ${f.owner.nm} (${f.owner.s === 0 ? club(m.home).name : club(m.away).name})` : running ? 'Bola dividida…' : phaseLabel(m));
  const lab = document.getElementById('ownerLabel');
  if (lab) {
    if (L.kind === '3d' && f.owner && L.view?.project) {
      const p = L.view.project(f.bx, f.by, 2.5);
      lab.hidden = !p.visible; lab.style.left = p.x + 'px'; lab.style.top = p.y + 'px';
      const txt = `${f.owner.n}. ${f.owner.nm}`; if (lab.textContent !== txt) lab.textContent = txt;
    } else lab.hidden = true;
  }
  if (running) refreshEvents(m);
  if (L.kind === '3d' && (L.radarTick = (L.radarTick || 0) + 1) % 2 === 0) drawRadar();
}
function showMoment(text, sub = '', goal = false) {
  const el = document.getElementById('moment'); if (!el) return;
  el.innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
  el.className = 'moment'; void el.offsetWidth; el.className = 'moment show' + (goal ? ' goal' : '');
}
function onMoment(mo) { if (RES[mo.res] && mo.res !== 'goal') showMoment(RES[mo.res]); }
function onGoal(side) { const m = watched(); if (m) showMoment('Golo!', club(side ? m.away : m.home)?.name, true); }
function refreshEvents(m) {
  const box = document.getElementById('events'); if (!box) return;
  const vis = visibleEvents(m); const key = vis.length + ':' + (vis.at(-1)?.text || '');
  if (key === L.evKey) return; L.evKey = key;
  box.innerHTML = eventsHTML(m);
}
function patch() {
  const w = S.world; if (!w?.live) return;
  const scores = document.getElementById('liveScores');
  if (scores) scores.innerHTML = scoresHTML(!watched());
  const pr = document.getElementById('liveProgress'); if (pr) pr.textContent = progress();
  const m = watched(); if (!m) return;
  const st = document.getElementById('stats'); if (st) st.innerHTML = statsHTML(m);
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
actions['live-view'] = el => { localStorage.setItem('rf14-view', el.dataset.v); destroyView(); emit('rerender'); };
actions.watch = el => { L.pick = el.dataset.id || null; destroyView(); L.matchId = null; emit('rerender'); };
actions['tac-panel'] = () => { const p = document.getElementById('tacPanel'); if (p) { p.hidden = !p.hidden; if (!p.hidden) p.innerHTML = tacPanelHTML(); } };
actions.radar = () => { const on = localStorage.getItem('rf14-radar') !== '0'; localStorage.setItem('rf14-radar', on ? '0' : '1'); const cv = document.getElementById('radar'); if (cv) cv.remove(); else { const c = document.createElement('canvas'); c.className = 'radar'; c.id = 'radar'; c.width = 210; c.height = 136; document.getElementById('stage')?.appendChild(c); } };
actions['tac-preset'] = el => {
  const v = PRESETS[Number(el.dataset.i)][1];
  const set = (id, val) => { const e = document.getElementById(id); if (e) e.value = val; };
  set('tpM', v.mentality); set('tpI', v.intensity); set('tpT', v.tempo); set('tpL', v.line); set('tpP', v.pass); set('tpW', v.width);
  const c = document.getElementById('tpX'); if (c) c.checked = v.trap;
  actions['tac-apply']();
};
actions['tac-apply'] = () => {
  const v = id => document.getElementById(id)?.value;
  run(() => post('live-tactics', { mentality: v('tpM'), intensity: v('tpI'), tempo: v('tpT'), line: v('tpL'), pass: v('tpP'), width: v('tpW'), trap: !!document.getElementById('tpX')?.checked }), 'Tática aplicada.').then(() => { const p = document.getElementById('tacPanel'); if (p) p.hidden = true; });
};
actions['half-go'] = () => run(() => post('live-continue', {}), 'Pronto para a 2.ª parte.');
actions['live-tactics'] = () => {
  const v = id => document.getElementById(id)?.value;
  run(() => post('live-tactics', { mentality: v('lvM'), intensity: v('lvI'), tempo: v('lvT'), line: v('lvL'), pass: v('lvP'), width: v('lvW') }), 'Tática aplicada.');
};
changes['sub-out'] = el => { L.subOut = el.value; const m = watched(), side = m && sideOf(m); if (side) { L.struct = structOf(m, side); document.getElementById('controls').innerHTML = controlsHTML(m, side); } };
actions['live-sub'] = () => {
  const outId = document.getElementById('lvOut')?.value, inId = document.getElementById('lvIn')?.value;
  if (!outId || !inId) return toast('Escolhe quem sai e quem entra.');
  L.subOut = null;
  run(() => post('live-sub', { outId, inId }), 'Substituição feita.');
};
