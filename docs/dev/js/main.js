/* RetroFoot '98 V14 · arranque, menu principal (um jogador / online), entrada no mundo e a moldura do jogo. */
import { tutorialCheck, hintHTML, helpHTML } from './tutorial.js?v=my0vwz6e';
import { S, api, on, emit, esc, num, money, season, COUNTRIES, FLAGS, toast, modal, closeModal, confirmBox, actions, forms, changes, me, myClub, crest, isLocal, timeAgo, run, post } from './core.js?v=my0vwz6e';
import { loadWorlds, watchLobby, stopLobby, openWorld, closeWorld, refresh, setCoach } from './data.js?v=my0vwz6e';
import { SCREENS, NAV, markSeen } from './screens/registry.js?v=my0vwz6e';
import './screens/club.js?v=my0vwz6e';
import './screens/team.js?v=my0vwz6e';
import './screens/opponent.js?v=my0vwz6e';
import './screens/market.js?v=my0vwz6e';
import './screens/comps.js?v=my0vwz6e';
import './screens/world.js?v=my0vwz6e';
import './live.js?v=my0vwz6e';
import { copyButton, loadButton, loadLine } from './backup.js?v=my0vwz6e';
import { recapWaiting } from './summary.js?v=my0vwz6e';

const app = document.getElementById('app');
let menuBg = null, menuPane = 'home';

// ---------------------------------------------------------------- boot
async function boot() {
  const m = location.hash.match(/local=([a-f0-9]{20,})/);
  if (m) { try { localStorage.setItem('rf14-local-token', m[1]); } catch { /* private mode */ } history.replaceState(null, '', location.pathname); }
  try {
    S.config = await api('/config');
    S.user = (await api('/me')).user;
    if (S.user) {
      await loadWorlds();
      const last = localStorage.getItem('rf14-last-world');
      if (last && S.worlds.some(w => w.id === last) && sessionStorage.getItem('rf14-in-world') === last) return enterWorld(last);
    }
    showMenu(sessionStorage.getItem('rf14-menu') || menuPane);
  } catch (e) {
    app.innerHTML = `<div class="boot"><div><h2>Não foi possível ligar ao servidor.</h2><p class="muted">${esc(e.message)}</p><p class="muted">Abre o jogo pelo ficheiro INICIAR_WINDOWS.bat e depois em http://localhost:3210</p></div></div>`;
  }
}

// ---------------------------------------------------------------- main menu
function stopMenuBg() { menuBg?.destroy(); menuBg = null; }
async function startMenuBg() {
  const holder = document.getElementById('menuBg');
  if (!holder || menuBg) return;
  try {
    const m = await import('./stadium3d.js?v=my0vwz6e');
    if (!m.webglAvailable() || localStorage.getItem('rf14-no3d') === '1') return;
    if (!document.getElementById('menuBg')) return;
    // phones get a small ground behind the menu (the national stadium is the heaviest scene in the game)
    menuBg = m.createStadium3D(holder, { demo: true, night: true, crowd: 0.7, level: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 2 : 5 });
  } catch (e) { console.warn('Fundo 3D indisponível', e); }
}
function lastWorld() {
  const id = localStorage.getItem('rf14-last-world');
  return S.worlds.find(w => w.id === id) || null;
}
function showMenu(pane = menuPane) {
  menuPane = pane;
  try { sessionStorage.setItem('rf14-menu', pane); } catch { /* ignore */ }
  sessionStorage.removeItem('rf14-in-world');
  closeWorld();
  if (S.user) watchLobby();
  const last = S.user ? lastWorld() : null;
  const item = (key, title, sub, disabled = false) => `<li><button class="${menuPane === key ? 'on' : ''}" data-act="menu" data-pane="${key}" ${disabled ? 'disabled' : ''}><b>${title}</b><small>${sub}</small></button></li>`;
  const html = `<div class="menu-screen">
    <div class="menu-bg" id="menuBg" aria-hidden="true"></div>
    <nav class="menu-side" aria-label="Menu principal">
      <h1 class="logo"><span>RetroFoot</span><em>'98</em><small>Pega num clube da 4.ª Divisão, monta a equipa e vê os jogos em 3D.</small></h1>
      ${ctaHTML(last)}
      <ul class="menu-list">
        ${last ? item('continue', 'Continuar', `${esc(last.name)} · jornada ${last.round + 1}`) : ''}
        ${item('solo', 'Um jogador', S.config.localGuest ? 'Carreira neste PC. Os amigos jogam à vez.' : 'Carreira só tua (com conta).')}
        ${S.config.web ? '' : item('online', 'Online', 'Mundos com amigos, cada um no seu PC.')}
        ${item('ranking', 'Ranking', S.config.web ? 'Os treinadores com mais títulos.' : 'Os melhores treinadores deste servidor.')}
        ${item('help', 'Como jogar', 'O essencial em dois minutos.')}
      </ul>
      <div class="menu-foot">
        ${S.user ? `<span>${S.user.local ? 'A jogar neste PC sem conta' : 'Sessão: <b>' + esc(S.user.name) + '</b>'} · <button class="linkish" data-act="logout">Sair</button></span>` : S.config.web || S.config.localGuest ? '' : '<span>Sem sessão iniciada.</span>'}
        <span>${S.config.web ? 'Grátis, sem conta: as carreiras ficam guardadas neste navegador. ' : ''}Clubes e jogadores com nomes fictícios · versão ${esc(S.config.version || '')}</span>
      </div>
    </nav>
    <section class="menu-pane" id="menuPane">${paneHTML()}</section>
  </div>`;
  const keep = menuBg && document.getElementById('menuBg');
  if (keep) keep.remove();
  app.innerHTML = html;
  if (keep) document.getElementById('menuBg').replaceWith(keep);
  startMenuBg();
}
function paneHTML() {
  if (menuPane === 'continue') { const l = lastWorld(); if (l) { setTimeout(() => enterWorld(l.id), 0); return `<div class="sheet"><h2>A abrir ${esc(l.name)}…</h2></div>`; } menuPane = 'home'; }
  if (menuPane === 'solo') return soloPane();
  if (menuPane === 'online') return onlinePane();
  if (menuPane === 'ranking') { setTimeout(loadRanking, 0); return `<div class="sheet"><h2>Ranking de treinadores</h2><p class="lead">Somam-se todos os mundos deste servidor: títulos × 30, taças × 20, vitórias × 2, conquistas × 5 e reputação ÷ 5.</p><div id="rankBox">A carregar…</div></div>`; }
  if (menuPane === 'help') return helpPane();
  return homePane();
}
// V22: the first thing a visitor sees has to say what the game is and offer one obvious way in
function ctaHTML(last) {
  const fresh = `<button class="btn ${last ? '' : 'primary'} big" data-act="menu" data-pane="solo">Novo jogo</button>`;
  return `<div class="menu-cta">${last ? `<button class="btn primary big" data-act="menu" data-pane="continue"><span>Continuar<small>${esc(last.name)} · jornada ${last.round + 1}</small></span></button>` : ''}${fresh}</div>`;
}
function homePane() {
  const pts = [
    ['Tu decides', 'O onze, a tática, o treino e as contratações são contigo. Os jogadores fazem o resto em campo.'],
    ['O jogo vê-se', 'Cada jornada é jogada ao vivo, em 3D ou em 2D. Mudas a tática e fazes substituições a meio.'],
    ['Uma carreira inteira', '32 clubes, 4 divisões, taças e mercado. Sobe de divisão e recebe convites de clubes maiores.']
  ];
  return `<div class="home-pitch"><p class="hp-kicker">Época 1998/99 · gestão de futebol</p><h2>Do fundo da 4.ª Divisão ao título.</h2><ul>${pts.map(([t, d]) => `<li><b>${t}</b><span>${d}</span></li>`).join('')}</ul><p class="hp-foot">Dez minutos por jornada. Um tutorial de cinco passos mostra-te o essencial.</p></div>`;
}
function authForm(reason) {
  return `<div class="sheet"><h2>${reason}</h2><p class="lead">Cria uma conta com um nome de treinador. Os teus amigos fazem o mesmo e entram no teu mundo com o código de convite.</p>
    <form class="stack" data-form="auth" data-mode="login">
      <label class="field"><span>Nome de treinador</span><input name="name" required minlength="3" maxlength="24" autocomplete="username"></label>
      <label class="field"><span>Palavra-passe (mínimo 8 caracteres)</span><input name="password" type="password" required minlength="8" autocomplete="current-password"></label>
      <div class="row"><button class="btn primary" name="mode" value="login">Entrar</button><button class="btn" name="mode" value="register">Criar conta</button></div>
    </form></div>`;
}
const countrySelect = () => `<label class="field"><span>País</span><select name="country">${Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}">${FLAGS[k]} ${v}</option>`).join('')}</select></label>`;
function saveRow(w) {
  return `<div class="save"><span class="tag ${w.stage === 'live' ? 'amber' : ''}">${w.stage === 'live' ? 'A jogar' : season(w)}</span><div><b>${esc(w.name)}</b><small>${FLAGS[w.country] || ''} ${COUNTRIES[w.country] || ''} · jornada ${w.round + 1} de 24 · ${w.players} treinador${w.players === 1 ? '' : 'es'}${w.mode === 'career' ? ' · carreira' : w.mode === 'free' ? ' · equipa à escolha' : ''}${w.quick ? ' · modo rápido' : ''}</small></div><div class="row"><button class="btn primary small" data-act="enter" data-id="${w.id}">Jogar</button>${copyButton(w)}${w.host ? `<button class="btn ghost small" data-act="delete-world" data-id="${w.id}" title="Apagar">Apagar</button>` : ''}</div></div>`;
}
function soloPane() {
  if (!S.user) {
    if (S.config.localGuest) return `<div class="sheet"><h2>Um jogador</h2><p class="lead">Joga neste PC sem criar conta. Podes juntar amigos que jogam à vez no mesmo computador.</p><button class="btn primary big" data-act="guest">Começar</button><p class="muted" style="margin-top:14px">Também podes <button class="linkish" data-act="menu" data-pane="online">entrar com uma conta</button> para guardar as carreiras com o teu nome.</p>${loadLine()}</div>`;
    return authForm('Entra para jogar sozinho');
  }
  const saves = S.worlds.filter(w => w.type === 'local');
  return `<div class="sheet"><h2>Um jogador</h2><p class="lead">A tua carreira, guardada ${S.config.web ? 'neste navegador' : 'neste servidor'}. Os amigos que estão contigo jogam à vez: cada um escolhe o clube e passa a vez quando acabar.</p>
    ${saves.length ? `<div class="row between copy-head"><h3>As tuas carreiras</h3>${loadButton()}</div><div class="save-list">${saves.map(saveRow).join('')}</div>` : loadLine()}
    <h3 style="margin-top:18px">Novo jogo</h3>
    <form class="stack" data-form="new-solo">
      <fieldset class="modes"><legend class="sr">Modo de jogo</legend>
        <label class="mode-card"><input type="radio" name="mode" value="career" checked><span><b>Carreira</b><small>Começas como treinador desconhecido num clube da 4.ª Divisão tirado à sorte. Ganha, sobe de divisão e recebe convites de clubes maiores. Com maus resultados a direção despede-te.</small></span></label>
        <label class="mode-card"><input type="radio" name="mode" value="free"><span><b>Escolhe a equipa</b><small>Treinas o clube que quiseres, de qualquer divisão, dos grandes aos mais pequenos. Ninguém te despede.</small></span></label>
      </fieldset>
      <div class="fields"><label class="field"><span>Nome do jogo gravado</span><input name="name" required minlength="3" maxlength="55" value="Jogo ${new Date().getFullYear()}"></label>${countrySelect()}</div>
      <div class="coach-rows" id="coachRows">
        <label class="field"><span>O teu nome de treinador</span><input name="coachName" required minlength="3" maxlength="24" value="${esc(S.user.local ? '' : S.user.name)}" placeholder="Ex.: Pedro"></label>
      </div>
      <div><button type="button" class="btn small" data-act="add-friend">+ Juntar um amigo neste PC</button></div>
      <div class="fields"><label class="field"><span>Mercado de transferências</span><select name="windows"><option value="true">Com janelas (jornadas 1–5 e 12–15)</option><option value="false">Sempre aberto</option></select></label></div>
      <label class="check"><input type="checkbox" name="quick"> Modo rápido: os resultados caem em segundos, sem ver o jogo</label>
      <div class="row end"><button class="btn primary big">Começar</button></div>
    </form></div>`;
}
function onlinePane() {
  if (!S.user || S.user.local) return authForm(S.user?.local ? 'Para jogar online cria uma conta' : 'Entra para jogar online');
  const mine = S.worlds.filter(w => w.type !== 'local' && w.mine), pub = S.worlds.filter(w => w.type === 'public' && !w.mine);
  return `<div class="sheet"><h2>Online</h2><p class="lead">Cada treinador joga no seu PC. A jornada começa quando todos carregam em Continuar.</p>
    <h3>Os teus mundos</h3>${mine.length ? `<div class="save-list">${mine.map(saveRow).join('')}</div>` : '<p class="muted">Ainda não entraste em nenhum mundo online.</p>'}
    <form class="row" data-form="join" style="margin:10px 0 18px"><input name="code" required maxlength="8" placeholder="Código de convite" aria-label="Código de convite" autocapitalize="characters" autocomplete="off" style="max-width:220px;text-transform:uppercase"><button class="btn">Entrar com código</button></form>
    ${pub.length ? `<h3>Mundos públicos</h3><div class="save-list">${pub.map(w => `<div class="save"><span class="tag">${w.players}/${w.capacity}</span><div><b>${esc(w.name)}</b><small>${COUNTRIES[w.country] || ''} · jornada ${w.round + 1}</small></div><button class="btn small" data-act="join-public" data-id="${w.id}">Participar</button></div>`).join('')}</div>` : ''}
    <h3 style="margin-top:18px">Criar mundo</h3>
    <form class="stack" data-form="new-online">
      <div class="fields"><label class="field"><span>Nome do mundo</span><input name="name" required minlength="3" maxlength="55" placeholder="Ex.: Liga dos amigos"></label>${countrySelect()}</div>
      <div class="fields">
        <label class="field"><span>Quem pode entrar</span><select name="type"><option value="private">Privado (com código de convite)</option><option value="public">Público (qualquer treinador)</option></select></label>
        <label class="field"><span>Clubes disponíveis</span><select name="startingDivision"><option value="4">Todos começam na 4.ª Divisão (até 8)</option><option value="all">Qualquer divisão (até 32)</option></select></label>
      </div>
      <p class="muted">A velocidade dos jogos escolhe-se durante o próprio jogo, com a barra por cima do campo.</p>
      <div class="fields"><label class="field"><span>Prazo para os mundos públicos</span><select name="readyTimeoutMinutes"><option value="0">Esperar por todos</option><option value="15">15 min depois do primeiro pronto</option><option value="60">1 hora</option><option value="1440">1 dia (liga diária)</option></select></label></div>
      <label class="field"><span>Mercado de transferências</span><select name="windows"><option value="true">Com janelas (jornadas 1–5 e 12–15)</option><option value="false">Sempre aberto</option></select></label>
      <label class="check"><input type="checkbox" name="quick"> Modo rápido</label>
      <div class="row end"><button class="btn primary big">Criar mundo</button></div>
    </form></div>`;
}
function helpPane() {
  return `<div class="sheet"><h2>Como jogar</h2><p class="lead">Cada jornada tem duas partes: preparar a equipa e ver o jogo.</p>
    <ol class="stack" style="padding-left:20px">
      <li><b>Escolhe o modo.</b> Na <b>Carreira</b> começas na 4.ª Divisão e sobes com convites; em <b>Escolhe a equipa</b> treinas o clube que quiseres. No início há um tutorial de cinco passos, que podes saltar.</li>
      <li><b>Prepara a equipa</b> na secção <b>Equipa</b>: o onze, a formação, a mentalidade e o treino. O ecrã <b>Início</b> diz-te o que falta ver antes do jogo.</li>
      <li><b>Gere o clube</b> na secção <b>Clube</b>: finanças, staff, formação e a tua carreira.</li>
      <li><b>Mercado</b>: os clubes da IA pedem caro pelos titulares e perdem a paciência. Há janelas de transferências, agentes livres, leilões e cláusulas.</li>
      <li><b>Continuar</b> (botão âmbar, em cima à direita) começa a jornada. Vês o teu jogo em 3D, mudas a tática e fazes substituições.</li>
      <li>Com amigos no mesmo PC, cada um faz a sua vez e carrega em <b>Terminar a vez</b>. Online, a jornada começa quando todos estão prontos.</li>
    </ol></div>`;
}
async function loadRanking() {
  const box = document.getElementById('rankBox'); if (!box) return;
  if (!S.user) { box.innerHTML = '<p class="muted">Entra no jogo para ver o ranking.</p>'; return; }
  try {
    const r = await api('/ranking');
    box.innerHTML = r.rows.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Treinador</th><th class="num">Pontos</th><th class="num">Títulos</th><th class="num">Taças</th><th class="num">Vitórias</th></tr></thead><tbody>${r.rows.slice(0, 20).map((x, i) => `<tr class="${x.userId === S.user.id ? 'mine' : ''}"><td>${i + 1}</td><td>${esc(x.name)}</td><td class="num"><b>${num(x.points)}</b></td><td class="num">${x.titles}</td><td class="num">${x.cups}</td><td class="num">${x.wins}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Ainda ninguém pontuou. Joga a primeira época!</p>';
  } catch (e) { box.textContent = e.message; }
}

actions.menu = el => { const p = el.dataset.pane; menuPane = p; try { sessionStorage.setItem('rf14-menu', p); } catch { /* ignore */ } const pane = document.getElementById('menuPane'); if (pane) { pane.innerHTML = paneHTML(); document.querySelectorAll('.menu-list button').forEach(b => b.classList.toggle('on', b.dataset.pane === p)); } };
actions.guest = async () => { try { let token = null; try { token = localStorage.getItem('rf14-local-token'); } catch { /* ignore */ } S.user = (await api('/guest', 'POST', { token })).user; await loadWorlds(); showMenu('solo'); } catch (e) { toast(e.message, 'err'); } };
actions.logout = async () => { await api('/logout', 'POST', {}).catch(() => {}); S.user = null; S.worlds = []; stopLobby(); showMenu('home'); };
actions['add-friend'] = () => {
  const rows = document.getElementById('coachRows'); if (!rows) return;
  if (rows.querySelectorAll('input[name=coach]').length >= 7) return toast('Máximo de 8 treinadores no mesmo PC.');
  const div = document.createElement('div'); div.className = 'row';
  div.innerHTML = `<input name="coach" required minlength="3" maxlength="24" placeholder="Nome do amigo" aria-label="Nome do amigo"><button type="button" class="btn ghost small" data-act="remove-row">Remover</button>`;
  rows.appendChild(div); div.querySelector('input').focus();
};
actions['remove-row'] = el => el.closest('.row')?.remove();
actions.enter = el => enterWorld(el.dataset.id);
actions['join-public'] = async el => { try { const r = await api('/worlds/join', 'POST', { id: el.dataset.id }); await loadWorlds(); enterWorld(r.id); } catch (e) { toast(e.message, 'err'); } };
actions['delete-world'] = async el => {
  const w = S.worlds.find(x => x.id === el.dataset.id);
  if (!await confirmBox('Apagar mundo', `Apagar <b>${esc(w?.name)}</b>? Não dá para desfazer.`, 'Apagar')) return;
  try { S.coachWorld = null; await api(`/worlds/${el.dataset.id}/delete`, 'POST', {}); await loadWorlds(); showMenu(menuPane); toast('Mundo apagado.'); } catch (e) { toast(e.message, 'err'); }
};
forms.auth = async (f, data, ev) => {
  const mode = ev.submitter?.value || 'login';
  try { S.user = (await api('/' + mode, 'POST', { name: data.name, password: data.password })).user; await loadWorlds(); showMenu(menuPane === 'home' ? 'online' : menuPane); toast(mode === 'register' ? 'Conta criada. Bem-vindo!' : 'Sessão iniciada.'); }
  catch (e) { toast(e.message, 'err'); }
};
forms['new-solo'] = async (f) => {
  const fd = new FormData(f);
  const body = { name: fd.get('name'), country: fd.get('country'), type: 'local', mode: fd.get('mode') === 'free' ? 'free' : 'career', coachName: fd.get('coachName'), coaches: fd.getAll('coach').filter(Boolean), windows: fd.get('windows') === 'true', quick: !!fd.get('quick') };
  try {
    const r = await api('/worlds', 'POST', body); await loadWorlds(); await enterWorld(r.id);
    if (body.mode === 'career' && myClub()) toast(`Sorteio: vais começar no ${myClub().name} (4.ª Divisão).`);
  } catch (e) { toast(e.message, 'err'); }
};
forms['new-online'] = async (f, d) => {
  try { const r = await api('/worlds', 'POST', { ...d, windows: d.windows === 'true', quick: !!d.quick }); await loadWorlds(); enterWorld(r.id); } catch (e) { toast(e.message, 'err'); }
};
forms.join = async (f, d) => { try { const r = await api('/worlds/join', 'POST', { code: d.code }); await loadWorlds(); enterWorld(r.id); } catch (e) { toast(e.message, 'err'); } };

// ---------------------------------------------------------------- game shell
async function enterWorld(id) {
  stopMenuBg();
  app.innerHTML = '<div class="boot">A entrar no mundo…</div>';
  try { await openWorld(id); } catch (e) { toast(e.message, 'err'); await loadWorlds().catch(() => {}); return showMenu('home'); }
  sessionStorage.setItem('rf14-in-world', id);
  // after a refresh, come back to the screen that was open
  let saved = null; try { saved = JSON.parse(sessionStorage.getItem('rf14-screen') || 'null'); } catch { /* ignore */ }
  const ok = saved && saved.world === id && SCREENS[saved.screen] && (!SCREENS[saved.screen].when || SCREENS[saved.screen].when());
  if (ok) { if (saved.params) S.params = { ...S.params, ...saved.params }; }
  S.screen = S.world.stage === 'live' ? 'jogo' : ok ? saved.screen : (myClub() ? 'inicio' : 'clubes');
  renderShell();
}
function leaveWorld() { emit('leave'); loadWorlds().catch(() => {}).finally(() => showMenu('home')); }

function continueState() {
  const w = S.world, m = me(), t = myClub();
  if (!t) return { label: 'Escolhe um clube', sub: 'para começar', disabled: true };
  if (w.stage === 'live') return { label: 'Jogo ao vivo', sub: 'ver a partida', act: 'goto-live' };
  const assigned = w.members.filter(x => x.clubId), waiting = assigned.filter(x => !x.ready);
  if (m.ready) return { label: isLocal() ? 'Vez terminada' : 'Pronto', sub: waiting.length ? `à espera de ${waiting.map(x => x.name).slice(0, 2).join(', ')}${waiting.length > 2 ? '…' : ''}` : 'a começar…', act: 'unready', waiting: true };
  const othersLocalWaiting = (w.localCoaches || []).filter(c => c.userId !== w.actingAs && (!c.clubId || !c.ready));
  if (isLocal() && othersLocalWaiting.length) return { label: 'Terminar a vez', sub: `segue-se ${othersLocalWaiting[0].name}`, act: 'ready' };
  return { label: 'Continuar', sub: `jogar a jornada ${w.round + 1}${ext().cupQueue?.length ? ' (taça)' : ''}`, act: 'ready' };
}
const ext = () => S.world?.ext || {};
function topbarHTML() {
  const w = S.world, t = myClub(), c = continueState();
  const coaches = w.localCoaches || [];
  const pick = coaches.length > 1 ? `<label class="coach-pick"><span class="sr">Treinador</span><select data-change="coach">${coaches.map(x => `<option value="${x.userId}" ${x.userId === w.actingAs ? 'selected' : ''}>${esc(x.name)}${x.ready ? ' ✓' : ''}</option>`).join('')}</select></label>` : '';
  return `<header class="topbar">
    <div class="club-id">${t ? crest(t) : ''}<div><h1>${esc(t?.name || w.name)}</h1><small>${t ? `${t.div}.ª Divisão · ` : ''}${season(w)} · jornada ${Math.min(24, w.round + 1)} de 24 · ${esc(me()?.name || '')}</small></div></div>
    <span class="spacer"></span>
    <span class="conn ${S.conn}" title="${S.conn === 'live' ? 'Ligado em tempo real' : S.conn === 'poll' ? 'Atualização automática' : 'A ligar…'}"></span>
    ${t ? `<div class="balance"><b class="${t.budget < 0 ? 'neg-v' : ''}">${money(t.budget)}</b><small>saldo</small></div>` : ''}
    ${pick}
    <button class="btn primary continue ${c.waiting ? 'waiting' : ''}" data-act="${c.act || ''}" ${c.disabled ? 'disabled' : ''}><span>${esc(c.label)}<small>${esc(c.sub)}</small></span></button>
  </header>`;
}
const ICONS = {
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  club: '<path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z"/>',
  team: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.2c3.2-.4 6 1.8 6 5.8"/>',
  market: '<path d="M4 7h16l-1.5 12h-13zM9 7a3 3 0 0 1 6 0"/>',
  cup: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8"/>',
  world: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 3 2.6 15 0 18M12 3c-2.6 3-2.6 15 0 18"/>',
  live: '<circle cx="12" cy="12" r="9"/><path d="m12 7 4 3-1.5 4.5h-5L8 10z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 17h.01"/>',
  back: '<path d="M10 6 4 12l6 6M4 12h16"/>'
};
const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;
const visibleItems = g => g.items.filter(k => SCREENS[k] && (!SCREENS[k].when || SCREENS[k].when()));
const groupOf = key => NAV.find(g => g.items.includes(key) || g.also?.includes(key));
const tabLabel = (g, k) => g.tabs?.[k] || SCREENS[k].label;
const badgeSum = items => items.reduce((n, k) => n + (Number(SCREENS[k].badge?.()) || 0), 0);
const lastIn = {}; // the screen last opened in each section, so a tab goes back to it
function navHTML(mobile = false) {
  const w = S.world;
  const live = w.stage === 'live';
  if (mobile) return tabbarHTML(live) + stripHTML();
  // V21: one button per section (its pages are the tabs at the top of the content), so the left side stays calm
  const cur = groupOf(S.screen);
  const groups = NAV.map(g => {
    const items = visibleItems(g);
    if (!items.length) return '';
    const on = cur === g && S.screen !== 'jogo', n = badgeSum(items);
    return `<button class="${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''} data-act="go-group" data-group="${g.icon}" title="${esc(g.title)}: ${esc(g.sub)}">${icon(g.icon)}<span class="nav-txt"><b>${g.title}</b><small>${g.sub}</small></span>${n ? `<span class="badge">${n}</span>` : ''}</button>`;
  }).join('');
  const liveBtn = live ? `<button class="live-nav ${S.screen === 'jogo' ? 'on' : ''}" data-act="go" data-screen="jogo">${icon('live')}<span class="nav-txt"><b>Jogo ao vivo</b><small>A jornada está a decorrer</small></span></button>` : '';
  return `<nav class="sidenav" aria-label="Menu do jogo">${liveBtn}${groups}<div class="back"><button data-act="help">${icon('help')}<span class="nav-txt"><b>Como jogar</b></span></button><button data-act="leave">${icon('back')}<span class="nav-txt"><b>Menu principal</b></span></button></div></nav>`;
}
// phone: a fixed bar of sections at the bottom...
function tabbarHTML(live) {
  const cur = groupOf(S.screen);
  const tabs = NAV.map(g => {
    const items = visibleItems(g); if (!items.length) return '';
    const badge = badgeSum(items) > 0;
    return `<button class="${cur === g ? 'on' : ''}" ${cur === g ? 'aria-current="true"' : ''} data-act="go-group" data-group="${g.icon}">${icon(g.icon)}<span>${g.short}</span>${badge ? '<i class="dot"></i>' : ''}</button>`;
  }).join('');
  const liveTab = live ? `<button class="live-tab ${S.screen === 'jogo' ? 'on' : ''}" data-act="go" data-screen="jogo">${icon('live')}<span>Ao vivo</span></button>` : '';
  return `<nav class="tabbar" aria-label="Secções do jogo">${liveTab}${tabs}</nav>`;
}
// ...and, at the top, the pages of the section that is open
function stripHTML() {
  const g = groupOf(S.screen);
  const items = g ? visibleItems(g) : [];
  const more = g?.icon === 'world';
  // a section with a single page needs no tabs
  if (!g || (items.length < 2 && !more)) return '<nav class="mobile-nav" hidden></nav>';
  const btns = items.map(k => { const s = SCREENS[k]; const b = s.badge?.(); return `<button class="${S.screen === k ? 'on' : ''}" ${S.screen === k ? 'aria-current="page"' : ''} data-act="go" data-screen="${k}">${esc(tabLabel(g, k))}${b ? `<span class="badge">${b}</span>` : ''}</button>`; }).join('');
  // the phone has no side menu: help and the way out live in the last section
  const leave = more ? '<button class="only-phone" data-act="help">Como jogar</button><button class="only-phone" data-act="leave">← Menu principal</button>' : '';
  return `<nav class="mobile-nav subnav" aria-label="${esc(g.title)}"><span class="subnav-title" aria-hidden="true">${esc(g.title)}</span>${btns}${leave}</nav>`;
}
actions['go-group'] = el => {
  const g = NAV.find(x => x.icon === el.dataset.group); if (!g) return;
  const items = visibleItems(g); if (!items.length) return;
  // tapping the section that is already open goes back to its first page (like phone apps)
  const already = groupOf(S.screen) === g;
  S.screen = already ? items[0] : items.includes(lastIn[g.icon]) ? lastIn[g.icon] : items[0];
  refreshChrome(); renderScreen(); pushScreen();
};
// the section strip sticks right under the top bar, whose height changes with the text
const topObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(([e]) => document.documentElement.style.setProperty('--topbar-h', Math.round(e.target.getBoundingClientRect().height) + 'px')) : null;
function watchTop() { const t = document.querySelector('.topbar'); if (t && topObs) { topObs.disconnect(); topObs.observe(t); } }
export function renderShell() {
  const w = S.world; if (!w) return;
  if (!SCREENS[S.screen] || (SCREENS[S.screen].when && !SCREENS[S.screen].when())) S.screen = myClub() ? 'inicio' : 'clubes';
  app.innerHTML = `<div class="shell">${topbarHTML()}${navHTML()}<main class="content" id="content">${stripHTML()}<div id="screen"></div></main>${tabbarHTML(w.stage === 'live')}</div>`;
  watchTop();
  renderScreen();
}
let pendingRender = false;
export function renderScreen(keepScroll = false) {
  const box = document.getElementById('screen'); if (!box || !S.world) return;
  const s = SCREENS[S.screen] || SCREENS.inicio;
  const grp = groupOf(S.screen); if (grp) lastIn[grp.icon] = S.screen;
  const y = window.scrollY;
  box.innerHTML = s.render();
  // V21: one-line tip under the page title on the complex screens (each can be closed for good)
  const tip = hintHTML(S.screen);
  if (tip) { const h = box.querySelector('.page-head'); if (h) h.insertAdjacentHTML('afterend', tip); else box.insertAdjacentHTML('afterbegin', tip); }
  fillCta(box);
  markSeen(S.screen);
  s.mounted?.(box);
  tutorialCheck();
  if (keepScroll) window.scrollTo(0, y); else window.scrollTo(0, 0);
  document.title = `${s.title || s.label} · RetroFoot '98`;
  try { sessionStorage.setItem('rf14-screen', JSON.stringify({ world: S.world.id, screen: S.screen, params: S.params })); } catch { /* ignore */ }
}
// V21: the big button of the home screen does what the Continuar button of the top bar does
function fillCta(box = document.getElementById('screen')) {
  const b = box?.querySelector('[data-cta]'); if (!b) return;
  const c = continueState();
  b.dataset.act = c.act || ''; b.disabled = !!c.disabled; b.classList.toggle('waiting', !!c.waiting);
  const play = c.act === 'ready' && c.label === 'Continuar', cup = ext().cupQueue?.length;
  b.innerHTML = `<span>${esc(play ? (cup ? 'Jogar a eliminatória' : `Jogar a jornada ${S.world.round + 1}`) : c.label)}<small>${esc(play ? 'quando a equipa estiver pronta' : c.sub)}</small></span>`;
}
function refreshChrome() {
  const top = document.querySelector('.topbar'); if (top) { top.outerHTML = topbarHTML(); watchTop(); }
  const nav = document.querySelector('.sidenav'); if (nav) nav.outerHTML = navHTML();
  const mnav = document.querySelector('.mobile-nav'); if (mnav) mnav.outerHTML = stripHTML();
  const tb = document.querySelector('.tabbar'); if (tb) tb.outerHTML = tabbarHTML(S.world.stage === 'live');
  document.querySelector('.mobile-nav .on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  fillCta();
}
function editing() {
  const a = document.activeElement;
  return a && document.getElementById('screen')?.contains(a) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) && a.type !== 'checkbox';
}
on('world', ({ prev, next }) => {
  if (!document.querySelector('.shell')) return;
  refreshChrome();
  if (S.screen === 'jogo' && next.stage === 'live') return; // the live view patches itself
  const s = SCREENS[S.screen];
  if (s?.static && prev.actingAs === next.actingAs && prev.roundsPlayed === next.roundsPlayed) return;
  if (editing()) { pendingRender = true; return; }
  renderScreen(true);
});
document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender && !editing()) { pendingRender = false; renderScreen(true); } }, 50));
on('conn', () => { const c = document.querySelector('.conn'); if (c) c.className = 'conn ' + S.conn; });
on('stage', ({ from, to, next }) => {
  if (to === 'live') {
    S.screen = 'jogo'; renderShell();
    // V22 (UI-2): the server swapped an injured or suspended starter: say who and why, right away
    const id = myClub()?.id, m = (next.live?.matches || []).find(x => x.home === id || x.away === id), sw = (m?.swaps?.[m.home === id ? 'home' : 'away'] || []).filter(x => x.inId);
    toast(sw.length ? sw.map(x => `${x.outName} está ${x.why === 'susp' ? 'castigado' : 'lesionado'}: entra ${x.inName}.`).join(' ') : next.live?.cupName ? `${next.live.cupName}: a eliminatória começou!` : `Começou a jornada ${next.round + 1}!`, sw.length ? 'err' : '');
  }
  if (from === 'live' && to === 'prepare') {
    S.screen = 'resumo';
    // on one PC the round always starts with the host's turn
    if (isLocal() && S.world.actingAs !== S.user.id) setCoach(S.user.id).then(() => renderShell()); else renderShell();
    if (!recapWaiting()) toast('Todos os jogos terminaram.');   // V25: the summary of his match says it
  }
});
on('refresh', () => refresh().catch(() => {}));
on('rerender', () => renderScreen(true));
on('shell', () => renderShell());
on('menu', pane => { if (!S.world) showMenu(pane); });   // V25: after a career was loaded from a file

actions.go = el => { closeModal(true); S.screen = el.dataset.screen; if (el.dataset.tab) S.params[S.screen] = el.dataset.tab; refreshChrome(); renderScreen(); pushScreen(); };
actions.leave = () => leaveWorld();
actions.help = () => modal('Como jogar', helpHTML());
actions['goto-live'] = () => { S.screen = 'jogo'; renderShell(); };
actions.unready = () => run(() => post('ready', { ready: false }), 'Voltaste a preparar a equipa.');
actions.ready = async () => {
  const w = S.world;
  const pend = (w.offers || []).filter(o => o.status === 'pending' && (o.turn === 'buyer' ? o.buyerId : o.sellerId) === myClub()?.id).length;
  if (pend && !await confirmBox('Propostas por responder', `Tens ${pend} proposta${pend > 1 ? 's' : ''} à espera da tua resposta em Negociações. Continuar mesmo assim?`, 'Continuar')) return;
  try {
    const r = await post('ready', { ready: true });
    if (!r.advanced && isLocal()) {
      // pass the turn to the next coach on this PC
      await refresh();
      const next = (S.world.localCoaches || []).find(c => (!c.clubId || !c.ready) && c.userId !== S.world.actingAs);
      if (next) return showTurn(next);
    }
    await refresh();
  } catch (e) { toast(e.message, 'err'); }
};
function showTurn(coach) {
  const div = document.createElement('div'); div.className = 'turn-screen';
  div.innerHTML = `<div><p>Agora é a vez de</p><h2>${esc(coach.name)}</h2><p>${esc(S.world.clubs.find(c => c.id === coach.clubId)?.name || 'Ainda tem de escolher clube')}</p><button class="btn primary big" data-act="take-turn" data-id="${coach.userId}">Começar a minha vez</button></div>`;
  document.body.appendChild(div);
  div.querySelector('button').focus();
}
actions['take-turn'] = async el => { el.closest('.turn-screen')?.remove(); await setCoach(el.dataset.id); S.screen = recapWaiting() ? 'resumo' : myClub() ? 'inicio' : 'clubes'; renderShell(); };   // V25: his own match first
changes.coach = async el => { await setCoach(el.value); if (S.world.stage !== 'live') S.screen = myClub() ? (S.screen === 'clubes' ? 'inicio' : S.screen) : 'clubes'; renderShell(); };

// ---------------------------------------------------------------- event delegation
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = actions[el.dataset.act]; if (!fn) return;
  if (el.tagName === 'A') e.preventDefault();
  fn(el, e);
});
document.addEventListener('submit', e => {
  const f = e.target; const fn = forms[f.dataset.form]; if (!fn) return;
  e.preventDefault();
  fn(f, Object.fromEntries(new FormData(f)), e);
});
document.addEventListener('input', e => { const el = e.target.closest('[data-input=speedx]'); if (el) { const b = el.parentElement.querySelector('b'); if (b) b.textContent = `${String(el.value).replace('.', ',')}x`; } });
let speedTimer = null;
changes.speedx = el => {
  clearTimeout(speedTimer);
  speedTimer = setTimeout(async () => { try { await post('options', { speedX: Number(el.value) }); S.world.options = { ...S.world.options, speedX: Number(el.value) }; document.querySelectorAll('[data-input=speedx]').forEach(x => { if (x !== el) { x.value = el.value; x.parentElement.querySelector('b').textContent = `${String(el.value).replace('.', ',')}x`; } }); } catch (err) { toast(err.message, 'err'); } }, 150);
};
document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el) changes[el.dataset.change]?.(el, e); });
document.getElementById('modalClose').addEventListener('click', () => closeModal());
// a click on the dark background closes the window, but only if the press also started there:
// selecting text inside a field and releasing the mouse outside must not close it (V16)
let modalDownOnBackdrop = false;
document.getElementById('modal').addEventListener('pointerdown', e => { modalDownOnBackdrop = e.target.id === 'modal'; });
document.getElementById('modal').addEventListener('click', e => { if (e.target.id === 'modal' && modalDownOnBackdrop) closeModal(); modalDownOnBackdrop = false; });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
  // keep Tab inside an open window
  const box = document.getElementById('modal');
  if (e.key === 'Tab' && !box.hidden) {
    const f = [...box.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
// ---------------------------------------------------------------- back button (Android / browser)
// every screen change is a history step: Back closes a window, leaves full screen, or returns to the previous screen
function pushScreen() { try { if (history.state?.screen !== S.screen) history.pushState({ screen: S.screen }, ''); } catch { /* ignore */ } }
window.addEventListener('popstate', ev => {
  const box = document.getElementById('modal');
  if (!box.hidden) { closeModal(true); return; }
  const root = document.documentElement;
  if (root.classList.contains('immersive') || root.classList.contains('bench-open')) { actions['immersive-off']?.(); return; }
  const st = ev.state;
  if (S.world && st?.screen && SCREENS[st.screen] && st.screen !== S.screen && (!SCREENS[st.screen].when || SCREENS[st.screen].when())) {
    S.screen = st.screen; refreshChrome(); renderScreen();
  }
});

boot();
