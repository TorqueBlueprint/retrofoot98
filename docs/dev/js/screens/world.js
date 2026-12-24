/* Mundo: notícias, conversa e rivalidades (online), opções do mundo e dos treinadores no mesmo PC. */
import { S, api, esc, season, speedSlider, actions, forms, changes, emit, isLocal, ext, timeAgo, run, post, toast, confirmBox, clubName } from '../core.js?v=my0vwz6e';
import { hintsOn } from '../tutorial.js?v=my0vwz6e';
import { copyOptions } from '../backup.js?v=my0vwz6e';
import { register, panel, head, empty } from './registry.js?v=my0vwz6e';
import { sound } from '../sound.js?v=my0vwz6e';

register('noticias', {
  label: 'Notícias', title: 'Notícias',
  render() {
    const h = S.world.history || [];
    return head('Notícias do mundo', 'Transferências, resultados, obras, carreiras e tudo o que acontece nos 32 clubes.') + panel('Últimas', h.length ? `<ul class="list news">${h.map(x => `<li><time>${x.season}/${String(x.season + 1).slice(-2)} J${x.round + 1}</time><span>${esc(x.text)}</span></li>`).join('')}</ul>` : empty('Ainda não há notícias.'));
  }
});

register('conversa', {
  label: 'Conversa', title: 'Conversa', when: () => !isLocal(),
  render() {
    const soc = ext().social || {};
    const msgs = (soc.chat || []).map(m => `<div class="chat-msg ${m.userId === S.world.me ? 'mine' : ''}"><b>${esc(m.name)}</b><time>${timeAgo(m.at)}</time><div>${esc(m.text)}</div></div>`).join('');
    const rivals = (soc.rivals || []).map(r => `<li class="row between"><span>contra <b>${esc(S.world.members.find(m => m.userId === r.userId)?.name || 'Treinador')}</b> · ${r.games} jogos</span><b>${r.wins}V ${r.draws}E ${r.losses}D · ${r.gf}-${r.ga}</b></li>`).join('');
    return head('Conversa', 'Provoca os rivais, combina negócios e comenta a jornada.') + `<div class="cols wide-left">${panel('Conversa do mundo', `<form class="row" data-form="chat" style="margin-bottom:12px"><input name="text" maxlength="300" autocomplete="off" aria-label="Mensagem" enterkeyhint="send" placeholder="Escreve para todos os treinadores" class="grow"><button class="btn primary">Enviar</button></form><div class="chat-box">${msgs || '<p class="muted">Ainda ninguém escreveu.</p>'}</div>`)}
      ${panel('Rivalidades', rivals ? `<ul class="list">${rivals}</ul>` : empty('Sem confrontos ainda.', '<p>Quando defrontares outro treinador, o confronto direto aparece aqui.</p>'))}</div>`;
  }
});
forms.chat = async (f, d) => { if (!d.text?.trim()) return; await run(() => post('chat', { text: d.text })); setTimeout(() => document.querySelector('[data-form=chat] input')?.focus(), 80); };

register('opcoes', {
  label: 'Opções', title: 'Opções', static: false,
  render() {
    const w = S.world, host = w.hostId === S.user.id, live = w.stage === 'live';
    const o = w.options || {};
    const view = localStorage.getItem('rf14-view') || '3d';
    const coaches = (w.localCoaches || []);
    const local = isLocal() ? panel('Treinadores neste PC', `<p class="muted">Cada amigo escolhe um clube e joga à vez. Quando todos terminarem a vez, a jornada começa.</p><ul class="list">${coaches.map(c => `<li class="row between"><span><b>${esc(c.name)}</b> · <span class="muted">${esc(clubName(c.clubId))}</span></span>${c.userId !== S.user.id && host ? `<button class="btn small ghost" data-act="coach-remove" data-id="${c.userId}" ${live ? 'disabled' : ''}>Retirar</button>` : '<span class="tag">anfitrião</span>'}</li>`).join('')}</ul>
      ${host ? `<form class="row" data-form="coach-add" style="margin-top:12px"><input name="name" required minlength="3" maxlength="24" placeholder="Nome do amigo" aria-label="Nome do amigo" class="grow"><button class="btn" ${live || coaches.length >= 8 ? 'disabled' : ''}>Juntar amigo</button></form>` : ''}`) : '';
    return head('Opções', esc(w.name)) +
      `<div class="cols">${panel('Visualização dos jogos', `<div class="stack"><div class="seg">${[['3d', 'Estádio 3D'], ['2d', 'Campo 2D (mais leve)']].map(([k, l]) => `<button class="${view === k ? 'on' : ''}" data-act="view-mode" data-v="${k}">${l}</button>`).join('')}</div><p class="muted">O 3D precisa de uma placa gráfica razoável. Em computadores antigos ou telemóveis o 2D é mais fluido. Esta opção fica guardada neste navegador.</p>
          <span class="muted">Qualidade do 3D</span><div class="seg">${[['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']].map(([k, l]) => `<button class="${gfxNow() === k ? 'on' : ''}" data-act="gfx-mode" data-v="${k}">${l}</button>`).join('')}</div><p class="muted">Alta: sombras de contacto e brilho dos projetores. Baixa: sem efeitos, para PCs fracos e telemóveis.</p>
         <label class="check"><input type="checkbox" data-change="hints" ${hintsOn() ? 'checked' : ''}> Dicas de uma linha nos ecrãs mais complexos</label>
         <div class="row"><button class="btn small" data-act="tutorial-restart">Rever o tutorial</button><button class="btn small ghost" data-act="help">Como jogar</button></div>
        <label class="check"><input type="checkbox" data-change="menu3d" ${localStorage.getItem('rf14-no3d') === '1' ? '' : 'checked'}> Estádio 3D no fundo do menu principal</label></div>`)}
      ${panel('Som dos jogos', `<div class="stack">
        <label class="check"><input type="checkbox" data-change="sound-on" ${sound.on ? 'checked' : ''}> Som ligado</label>
        <label class="speed"><span>Volume</span><input type="range" min="0" max="100" step="5" value="${sound.volume}" data-change="sound-vol" data-input="sound-vol" aria-label="Volume do som dos jogos"><b>${sound.volume}%</b></label>
        <p class="muted">Público, árbitro e bola. Também se liga e desliga durante o jogo, por baixo do campo. Fica guardado neste navegador.</p></div>`)}
      ${panel('Regras deste mundo', `<div class="stack">
        ${speedSlider()}<p class="muted">Também se muda durante o jogo, na barra por cima do campo. 1x é o tempo real dos jogadores; 2x a 3x é o normal.</p>
        <label class="check"><input type="checkbox" data-change="opt-quick" ${w.quick ? 'checked' : ''} ${!host || live ? 'disabled' : ''}> Modo rápido (só resultados, sem ver o jogo)</label>
        <label class="check"><input type="checkbox" data-change="opt-windows" ${o.windows !== false ? 'checked' : ''} ${!host || live ? 'disabled' : ''}> Janelas de transferências (jornadas 1–5 e 12–15)</label>
        ${host ? '' : '<p class="muted">Só o criador do mundo muda estas regras.</p>'}</div>`)}
      ${local}
      ${host ? panel('Nomes dos clubes', `<p class="muted">Os clubes têm nomes inventados. Podes mudá-los à tua vontade neste mundo (deixa em branco para voltar ao nome original).</p>
        <form class="stack" data-form="rename-club"><label class="field"><span>Clube</span><select name="clubId">${[1, 2, 3, 4].map(d => `<optgroup label="${d}.ª Divisão">${w.clubs.filter(c => c.div === d).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label class="field"><span>Novo nome</span><input name="name" maxlength="26" autocomplete="off" placeholder="Ex.: o nome verdadeiro do teu clube"></label>
        <div><button class="btn" ${live ? 'disabled' : ''}>Mudar nome</button></div></form>`) : ''}
      ${panel('Mundo', `<dl class="kv"><dt>Tipo</dt><dd>${isLocal() ? 'Um jogador (neste PC)' : w.type === 'private' ? 'Online privado' : 'Online público'}</dd><dt>Época</dt><dd>${season(w)}</dd>${w.inviteCode ? `<dt>Código de convite</dt><dd>${esc(w.inviteCode)}</dd>` : ''}</dl>${copyOptions()}<div class="row" style="margin-top:12px"><button class="btn" data-act="leave">Voltar ao menu principal</button>${host && (isLocal() || w.members.length === 1) ? '<button class="btn danger" data-act="delete-this">Apagar este mundo</button>' : ''}</div>`)}</div>`;
  }
});
function gfxNow() { try { return localStorage.getItem('rf14-gfx') || (/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'baixa' : 'alta'); } catch { return 'alta'; } }
actions['gfx-mode'] = el => { try { localStorage.setItem('rf14-gfx', el.dataset.v); } catch { /* private mode */ } emit('rerender'); toast(`Qualidade do 3D: ${el.innerText}. Aplica-se no próximo jogo.`); };
actions['view-mode'] = el => { localStorage.setItem('rf14-view', el.dataset.v); emit('rerender'); toast(el.dataset.v === '3d' ? 'Os jogos vão ser mostrados em 3D.' : 'Os jogos vão ser mostrados em 2D.'); };
// V25: sound of the matches
changes['sound-on'] = el => { sound.toggle(el.checked); if (el.checked) sound.sample(); };
changes['sound-vol'] = el => { sound.setVolume(el.value); sound.sample(); };
document.addEventListener('input', e => { const el = e.target.closest?.('[data-input=sound-vol]'); if (!el) return; sound.setVolume(el.value); const b = el.parentElement.querySelector('b'); if (b) b.textContent = `${el.value}%`; });
changes.menu3d = el => localStorage.setItem('rf14-no3d', el.checked ? '0' : '1');
changes['opt-quick'] = el => run(() => post('options', { quick: el.checked }), el.checked ? 'Modo rápido ativado.' : 'Modo normal ativado.');
changes['opt-windows'] = el => run(() => post('options', { windows: el.checked }), el.checked ? 'Janelas de transferências ativadas.' : 'Mercado sempre aberto.');
forms['rename-club'] = (f, d) => run(() => post('rename-club', { clubId: d.clubId, name: d.name }), d.name ? `Nome mudado para ${d.name}.` : 'Nome original reposto.');
forms['coach-add'] = (f, d) => run(() => post('coach-add', { name: d.name }), `${d.name} juntou-se. Escolhe o treinador em cima para jogar a vez dele.`);
actions['coach-remove'] = async el => { if (await confirmBox('Retirar treinador', 'O clube dele passa para a IA.', 'Retirar')) run(() => post('coach-remove', { userId: el.dataset.id }), 'Treinador retirado.'); };
actions['delete-this'] = async () => {
  if (!await confirmBox('Apagar mundo', 'Apagar este mundo? Não dá para desfazer.', 'Apagar')) return;
  try { await api(`/worlds/${S.world.id}/delete`, 'POST', {}); toast('Mundo apagado.'); document.querySelector('[data-act=leave]')?.click(); } catch (e) { toast(e.message, 'err'); }
};
