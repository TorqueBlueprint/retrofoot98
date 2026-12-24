/* Competições: classificações, resultados da jornada (com resumos dos golos), taças e quadro de honra. */
import { S, api, esc, num, season, actions, emit, myClub, club, clubName, ownerOf, ext, crest, standingsOf, matchKits, modal, toast } from '../core.js?v=my0vwz6e';
import { register, panel, head, tabs, empty } from './registry.js?v=my0vwz6e';
import { recapsPanel } from '../summary.js?v=my0vwz6e';

register('classificacao', {
  label: 'Classificações', title: 'Classificações',
  render() {
    const w = S.world, t = myClub();
    const div = Number(S.params.classificacao || t?.div || 1);
    const list = standingsOf(div);
    const rows = list.map((c, i) => { const s = w.standings[c.id]; const o = ownerOf(c.id); return `<tr class="${c.id === t?.id ? 'mine' : i === 0 && div > 1 ? 'promo' : i === list.length - 1 && div < 4 ? 'releg' : ''}"><td>${i + 1}</td><td><span class="row club-cell">${crest(c, 's')}<b>${esc(c.name)}</b>${o ? `<span class="tag">${esc(o.name)}</span>` : ''}</span></td><td class="num">${s.played}</td><td class="num">${s.won}</td><td class="num">${s.drawn}</td><td class="num">${s.lost}</td><td class="num hide-s">${s.gf}</td><td class="num hide-s">${s.ga}</td><td class="num">${s.gf - s.ga}</td><td class="num"><b>${s.pts}</b></td></tr>`; }).join('');
    const sc = (ext().scorers || []).slice(0, 15);
    return head('Classificações', `${season(w)} · 24 jornadas. Sobe o 1.º, desce o último.`) + tabs('classificacao', [1, 2, 3, 4].map(d => [String(d), `${d}.ª Divisão`]), String(div)) +
      `<div class="cols wide-left">${panel(`${div}.ª Divisão`, `<div class="table-wrap"><table><thead><tr><th>#</th><th>Clube</th><th class="num">J</th><th class="num">V</th><th class="num">E</th><th class="num">D</th><th class="num hide-s">GM</th><th class="num hide-s">GS</th><th class="num">DG</th><th class="num">Pts</th></tr></thead><tbody>${rows}</tbody></table></div>`, '', true)}
      ${panel('Melhores marcadores', sc.length ? `<ol class="list" style="padding-left:0">${sc.map((s, i) => `<li class="row between"><span>${i + 1}. ${esc(s.name)} <small class="muted">${esc(clubName(s.clubId))}</small></span><b>${s.goals}${s.cup ? ` <small class="muted">+${s.cup} taça</small>` : ''}</b></li>`).join('')}</ol>` : empty('Ainda sem golos esta época.'))}</div>`;
  }
});

// ---------------------------------------------------------------- round results and highlights
let hl = null, hlRound = null;
// V25: a cup round has its own goals but the same number of rounds played, and every world has its own list
const hlKey = () => `${S.world.id}:${S.world.roundsPlayed}:${ext().lastRound?.n || 0}`;
const needClips = () => { const k = hlKey(); if (hlRound !== k) { hlRound = k; hl = null; setTimeout(loadHighlights, 0); } };
/** V25: the replay of a goal, for the match summary (null when it was not kept). */
export function clipOf(matchId, tick) { needClips(); for (const r of hl?.rounds || []) { const it = r.items.find(x => x.matchId === matchId && x.tick === tick); if (it) return it; } return null; }
async function loadHighlights() {
  const k = hlKey();
  try { const r = await api(`/worlds/${S.world.id}/highlights`); if (!S.world || hlKey() !== k) return; hl = r; emit('rerender'); } catch { /* optional */ }
}
const scoreRow = (g, mine) => `<div class="sc ${mine ? 'mine' : ''}"><span>${esc(clubName(g.home))}</span><b>${g.hg} – ${g.ag}${g.pens ? ` <small>(${g.pens.home}-${g.pens.away} gp)</small>` : ''}</b><span>${esc(clubName(g.away))}</span><small></small></div>`;
register('jornada', {
  label: 'Jornada e resultados', title: 'Resultados',
  render() {
    const w = S.world, me = myClub()?.id, e = ext();
    needClips();
    const res = w.results || [];
    const byDiv = [1, 2, 3, 4].map(d => ({ d, games: res.filter(g => club(g.home)?.div === d || (club(g.home) && w.clubs.find(c => c.id === g.home)?.div === d)) }));
    const lc = e.lastCupResults;
    const items = hl?.rounds?.[0]?.items || [];
    const highlights = items.length ? `<ul class="list">${items.map(it => `<li class="row between"><span><b class="amber">${it.minute}'</b> ${esc(it.text)} <small class="muted">${esc(it.homeName)} – ${esc(it.awayName)}</small></span><button class="btn small" data-act="hl-play" data-id="${it.id}">Ver golo</button></li>`).join('')}</ul>` : empty('Os golos da jornada aparecem aqui.', '<p>Depois de cada jornada podes rever os melhores golos em 3D.</p>');
    const next = w.fixtures.map((games, i) => `<h5>${i + 1}.ª Divisão</h5>${games.map(g => `<div class="sc ${[g.home, g.away].includes(me) ? 'mine' : ''}"><span>${esc(clubName(g.home))}</span><b>vs</b><span>${esc(clubName(g.away))}</span><small></small></div>`).join('')}`).join('');
    return head('Jornada e resultados', 'Resultados da última jornada, os golos para rever e o que vem a seguir.') +
      `<div class="cols"><div>${recapsPanel()}${panel(hl?.rounds?.[0]?.label ? `Golos · ${esc(hl.rounds[0].label)}` : 'Golos da jornada', highlights)}
        ${lc ? panel(`${esc(lc.name)} · ${esc(lc.stage)}`, `<div class="scores">${lc.games.map(g => scoreRow(g, [g.home, g.away].includes(me))).join('')}</div>`) : ''}
        ${panel('Última jornada do campeonato', res.length ? `<div class="scores">${byDiv.map(x => x.games.length ? `<h5>${x.d}.ª Divisão</h5>${x.games.map(g => scoreRow(g, [g.home, g.away].includes(me))).join('')}` : '').join('')}</div>` : empty('Ainda não se jogou nenhuma jornada.'))}</div>
        <div>${panel(e.cupQueue?.length ? 'Próxima jornada (depois da taça)' : `Jornada ${Math.min(24, w.round + 1)}`, `<div class="scores">${next}</div>`)}</div></div>`;
  }
});
let replay = null, replaySeq = 0;
actions['hl-play'] = async el => {
  const seq = ++replaySeq;
  replay?.destroy(); replay = null;
  try {
    const r = await api(`/worlds/${S.world.id}/highlights?id=${encodeURIComponent(el.dataset.id)}`);
    const it = r.item; if (!it) return toast('Golo indisponível.');
    const home = club(it.home) || { name: it.homeName }, away = club(it.away) || { name: it.awayName };
    const box = modal(it.text, `<div class="stage" id="hlStage"></div><div class="row between" style="margin-top:10px"><span class="muted">${esc(it.homeName)} – ${esc(it.awayName)} · ${it.minute}'</span><div class="row"><div class="seg">${[['tv', 'TV'], ['baliza', 'Baliza'], ['perto', 'Perto']].map(([k, l]) => `<button data-act="hl-cam" data-cam="${k}" class="${k === 'perto' ? 'on' : ''}">${l}</button>`).join('')}</div><button class="btn small" data-act="hl-replay">Repetir</button></div></div>`, { wide: true, onClose: () => { replaySeq++; replay?.destroy(); replay = null; } });
    const stage = box.querySelector('#hlStage');
    const kits = matchKits(home, away);
    const use3d = localStorage.getItem('rf14-view') !== '2d';
    const m3 = use3d ? await import('../stadium3d.js?v=my0vwz6e') : null;
    if (seq !== replaySeq || !stage.isConnected) return;
    if (m3 && m3.webglAvailable()) {
      replay = m3.createStadium3D(stage, { colors: kits, names: [it.homeName, it.awayName], keep: 99999, camera: 'perto', night: true });
      await replay.ready;
      if (seq !== replaySeq) return;
    } else {
      const cv = document.createElement('canvas'); cv.className = 'pitch2d'; stage.appendChild(cv);
      replay = window.RF2D.create(cv, { keep: 9999, colors: kits, names: [it.homeName, it.awayName] });
    }
    replay.push({ frames: it.frames, roster: it.roster, hz: 12, phase: 'first', moments: [{ tick: it.tick, res: 'goal', text: it.text }] });
    replay.play(it.frames[0][0]);
    actions['hl-play'].start = it.frames[0][0];
  } catch (e) { toast(e.message, 'err'); }
};
actions['hl-replay'] = () => replay?.play(actions['hl-play'].start);
actions['hl-cam'] = el => { replay?.setCamera?.(el.dataset.cam); el.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el)); };

// ---------------------------------------------------------------- cups
register('tacas', {
  label: 'Taças', title: 'Taças',
  render() {
    const e = ext(), me = myClub()?.id;
    const cups = (e.cups || []).map(c => {
      const alive = c.remaining.includes(me), entered = c.rounds.length ? c.rounds[0].games.some(g => g.home === me || g.away === me) : alive;
      const status = c.champion ? `<div class="notice turf"><b>Vencedor ${season(S.world)}: ${esc(clubName(c.champion))}</b> · finalista vencido: ${esc(clubName(c.runnerUp))}</div>`
        : `<div class="notice"><b>${esc(c.stage)}</b> · ${c.remaining.length} equipas em prova · próximas rondas depois das jornadas ${c.weeks.slice(c.rounds.length).join(', ') || '—'}${me ? `<br>${entered ? (alive ? 'O teu clube continua em prova.' : 'O teu clube foi eliminado.') : 'O teu clube não entra nesta taça.'}` : ''}</div>`;
      const draw = c.draw ? `<h5>Sorteio · ${esc(c.draw.stage)}</h5><div class="scores">${c.draw.pairs.map(p => `<div class="sc ${[p.home, p.away].includes(me) ? 'mine' : ''}"><span>${esc(clubName(p.home))}</span><b>vs</b><span>${esc(clubName(p.away))}</span><small></small></div>`).join('')}</div>` : '';
      const rounds = [...c.rounds].reverse().map(r => `<h5>${esc(r.stage)}</h5><div class="scores">${r.games.map(g => `<div class="sc ${[g.home, g.away].includes(me) ? 'mine' : ''}"><span class="${g.winner === g.home ? 'amber' : ''}">${esc(clubName(g.home))}</span><b>${g.hg} – ${g.ag}${g.pens ? ` <small>(${g.pens.home}-${g.pens.away} gp)</small>` : ''}</b><span class="${g.winner === g.away ? 'amber' : ''}">${esc(clubName(g.away))}</span><small></small></div>`).join('')}</div>`).join('');
      return panel(esc(c.name), `<p class="muted">${c.key === 'nacional' ? 'Os 32 clubes, eliminatórias a uma mão.' : 'Clubes da 1.ª e da 2.ª Divisão.'} Empate decide-se nos penáltis. Há prémios em dinheiro em cada ronda.</p>${status}${draw}${rounds || ''}`);
    }).join('');
    const hist = (e.cupHistory || []).map(h => `<li class="row between"><span>${esc(h.name)} ${h.season}/${String(h.season + 1).slice(-2)}</span><b>${esc(clubName(h.champion))}</b></li>`).join('');
    return head('Taças', 'Taça Nacional e Taça da Liga, jogadas ao vivo como o campeonato.') + `<div class="cols wide-left"><div>${cups}</div><div>${panel('Vencedores anteriores', hist ? `<ul class="list">${hist}</ul>` : empty('Ainda nenhuma taça terminou.'))}</div></div>`;
  }
});

// ---------------------------------------------------------------- honours
let rank = null;
register('honra', {
  label: 'Quadro de honra', title: 'Quadro de honra',
  render() {
    const e = ext();
    if (!rank) api('/ranking').then(r => { rank = r; emit('rerender'); }).catch(() => {});
    const hon = (e.honours || []).map(h => `<tr><td>${h.season}/${String(h.season + 1).slice(-2)}</td><td>${[1, 2, 3, 4].map(d => `${d}.ª: <b>${esc(clubName(h.champions[d]))}</b>`).join('<br>')}</td><td>${h.cups?.nacional ? `Nacional: <b>${esc(clubName(h.cups.nacional))}</b><br>` : ''}${h.cups?.liga ? `Liga: <b>${esc(clubName(h.cups.liga))}</b>` : ''}</td><td>${h.topScorer ? `${esc(h.topScorer.name)} · ${h.topScorer.goals}` : '—'}</td></tr>`).join('');
    const ach = (e.achievements || []).map(a => `<div class="ach ${a.unlocked ? 'on' : ''}"><span>${a.icon}</span><b>${esc(a.name)}</b><small>${a.unlocked ? `Conseguida em ${a.unlocked.season}/${String(a.unlocked.season + 1).slice(-2)}` : esc(a.text)}</small></div>`).join('');
    const unlocked = (e.achievements || []).filter(a => a.unlocked).length;
    return head('Quadro de honra', 'Campeões, taças, conquistas e o ranking de treinadores de todo o servidor.', `<span class="tag amber">${unlocked} de ${(e.achievements || []).length} conquistas</span>`) +
      panel('Épocas anteriores', hon ? `<div class="table-wrap"><table><thead><tr><th>Época</th><th>Campeões</th><th>Taças</th><th>Melhor marcador</th></tr></thead><tbody>${hon}</tbody></table></div>` : empty('O primeiro quadro de honra aparece no fim desta época.'), '', !!hon) +
      `<div class="cols">${panel('Conquistas', `<div class="ach-grid">${ach}</div>`)}${panel('Ranking de treinadores', rank ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Treinador</th><th class="num">Pontos</th><th class="num">Títulos</th><th class="num">Taças</th></tr></thead><tbody>${rank.rows.slice(0, 15).map((r, i) => `<tr class="${r.userId === S.user.id ? 'mine' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td class="num"><b>${num(r.points)}</b></td><td class="num">${r.titles}</td><td class="num">${r.cups}</td></tr>`).join('')}</tbody></table></div>` : 'A carregar…', '', !!rank)}</div>`;
  }
});
