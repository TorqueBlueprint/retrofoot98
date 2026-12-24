/* V25 · resumo do jogo: o que aconteceu no jogo do treinador e porquê, no fim da jornada e mais tarde em
 * "Jornada e resultados". Os números e as frases vêm feitos do servidor (server/summary.js). */
import { S, esc, on, emit, actions, me, myClub, club, clubName, ext, crest, standingsOf, posChip, portrait, findPlayer } from './core.js?v=my0ufpe3';
import { register, panel } from './screens/registry.js?v=my0ufpe3';
import { tableHTML, statsHTML } from './live.js?v=my0ufpe3';
import { clipOf } from './screens/comps.js?v=my0ufpe3';

const other = side => side === 'home' ? 'away' : 'home';
const ord = n => `${n}.º`;
const rate = r => (r / 10).toFixed(1).replace('.', ',');
const rateCls = r => r >= 80 ? 'top' : r >= 70 ? 'good' : r < 60 ? 'bad' : '';
const recaps = () => ext().recaps || [];
const mySide = r => r.who?.home === me()?.userId ? 'home' : r.who?.away === me()?.userId ? 'away' : r.home === myClub()?.id ? 'home' : 'away';
export const recapLabel = r => r.cup ? `${r.cup.name} · ${r.cup.stage}` : `Jornada ${r.round}`;
/** The record of the round that has just closed (null when the coach had no match in it, or on a save from before V25). */
const latest = () => { const n = ext().lastRound?.n; return n ? recaps().find(r => r.n === n) || null : null; };

// each coach on this PC gets his own summary once, at the start of his turn
const SEEN = 'rf14-recap-seen';
const seenKey = () => `${S.world?.id}:${me()?.userId}`;
const seen = () => { try { return JSON.parse(localStorage.getItem(SEEN)) || {}; } catch { return {}; } };
export const recapWaiting = () => { const r = latest(); return !!r && seen()[seenKey()] !== r.id; };
function markSeen(r) { const v = seen(); if (v[seenKey()] === r.id) return; v[seenKey()] = r.id; try { localStorage.setItem(SEEN, JSON.stringify(v)); } catch { /* private mode */ } }

// ---------------------------------------------------------------- pieces
function verdictOf(r, side) {
  const gf = side === 'home' ? r.hg : r.ag, ga = side === 'home' ? r.ag : r.hg;
  const won = r.pens ? r.pens[side] > r.pens[other(side)] : gf > ga, final = r.cup?.stage === 'Final';
  const title = r.pens ? (won ? 'Vitória nos penáltis!' : 'Derrota nos penáltis') : won ? 'Vitória!' : gf < ga ? 'Derrota' : 'Empate';
  return { title, cup: !r.cup ? '' : won ? (final ? 'A taça é tua!' : 'Passaste à ronda seguinte.') : final ? 'Perdeste a final.' : 'Ficaste fora desta taça.' };
}
const rowsOf = r => [...(r.pl?.home || []), ...(r.pl?.away || [])];
const nameOf = (r, id) => rowsOf(r).find(p => p[0] === id)?.[1] || '?';
const HOW = { pen: 'penálti', head: 'de cabeça', og: 'p.b.', free: 'livre' };
function goalsHTML(r, side) {
  return (r.g || []).filter(g => g.s === side).map(g => {
    const who = g.n || nameOf(r, g.p), clip = clipOf(r.id, g.t), extra = [HOW[g.k], g.a ? `assist. ${nameOf(r, g.a)}` : ''].filter(Boolean).join(' · ');
    return `<li><span><b>${esc(who)}</b>&nbsp;${esc(g.m)}'${extra ? ` <small class="muted">${esc(extra)}</small>` : ''}</span>${clip ? `<button class="btn tiny ghost" data-act="hl-play" data-id="${esc(clip.id)}" aria-label="Ver o golo de ${esc(who)}"><span aria-hidden="true">▶</span><span class="lbl"> Ver</span></button>` : ''}</li>`;
  }).join('');
}
function placeHTML(r, side) {
  const p = r.pos?.[side]; if (!p?.[1]) return '';
  const [a, b] = p, d = a ? a - b : 0;
  const text = !a ? `Estás em ${ord(b)} lugar.` : d > 0 ? `Subiste do ${ord(a)} para o ${ord(b)} lugar.` : d < 0 ? `Desceste do ${ord(a)} para o ${ord(b)} lugar.` : `Continuas em ${ord(b)} lugar.`;
  return `<div class="sum-place"><span class="sum-pos ${d > 0 ? 'up' : d < 0 ? 'down' : ''}" aria-hidden="true">${d > 0 ? '▲' : d < 0 ? '▼' : ''}${ord(b)}</span><span><small class="muted">Classificação</small>${text}</span></div>`;
}
function momHTML(r) {
  const x = r.mom; if (!x) return '';
  const p = findPlayer(x.id)?.p;
  return `<div class="sum-mom">${p ? portrait(p) : ''}<span><small class="muted">Melhor em campo</small><b>${p ? `<button class="linkish" data-act="player" data-id="${esc(x.id)}">${esc(x.n)}</button>` : esc(x.n)}</b><small>${esc(clubName(r[x.s]))} · ${esc(x.why)}</small></span><span class="sb-rt ${rateCls(x.r)}" title="Nota do jogo">${rate(x.r)}</span></div>`;
}
function squadHTML(r, side) {
  const rows = (r.pl?.[side] || []).map(([id, name, pos, rt, inn, out, g, a]) => {
    const ev = (r.ev || []).filter(x => x.p === id), red = ev.some(x => x.k === 'r' || x.k === 'yy');
    const icons = `${'<i class="sb-goal" title="Golo"></i>'.repeat(Math.min(5, g))}${a ? `<i class="sb-ast" title="Assistência">A${a > 1 ? a : ''}</i>` : ''}${ev.some(x => x.k === 'y') && !red ? '<i class="card-y" title="Cartão amarelo"></i>' : ''}${red ? '<i class="card-r" title="Expulso"></i>' : ''}${ev.some(x => x.k === 'inj') ? '<i class="sum-inj" title="Lesionado">✚</i>' : ''}`;
    const change = `${inn ? `<small class="sum-in" title="Entrou ao minuto ${inn}">▲${inn}'</small>` : ''}${out ? `<small class="sum-out" title="Saiu ao minuto ${out}">▼${out}'</small>` : ''}`;
    return `<li class="${r.mom?.id === id ? 'mom' : ''} ${inn ? 'sub' : ''}">${posChip({ pos })}<span class="nm">${findPlayer(id) ? `<button class="linkish" data-act="player" data-id="${esc(id)}">${esc(name)}</button>` : esc(name)}</span><span class="ic">${icons}${change}</span><span class="sb-rt ${rateCls(rt)}">${rate(rt)}</span></li>`;
  }).join('');
  return `<div><h4>${crest(club(r[side]), 's')} ${esc(clubName(r[side]))}</h4><ul class="sum-squad">${rows}</ul></div>`;
}
const EV = { y: ['<i class="card-y"></i>', 'amarelo'], yy: ['<span class="cards2"><i class="card-y"></i><i class="card-r"></i></span>', 'expulso (segundo amarelo)'], r: ['<i class="card-r"></i>', 'expulso'], inj: ['<i class="sum-inj">✚</i>', 'lesionado'], pm: ['<b aria-hidden="true">✖</b>', 'falhou um penálti'] };
function incidentsHTML(r) {
  const list = (r.ev || []).filter(x => EV[x.k]);
  if (!list.length) return '<p class="muted sum-none">Sem cartões nem lesões.</p>';
  return `<ul class="sum-ev">${list.map(x => `<li><b class="amber">${x.m}'</b>${EV[x.k][0]}<span>${esc(nameOf(r, x.p))} <small class="muted">${esc(clubName(r[x.s]))} · ${EV[x.k][1]}</small></span></li>`).join('')}</ul>`;
}
const pair = v => ({ home: v?.[0] ?? 0, away: v?.[1] ?? 0 });
function numbersHTML(r) {
  const s = r.st || {};
  return statsHTML({ home: r.home, away: r.away, possession: pair(s.pos), shots: pair(s.sh), shotsOnTarget: pair(s.on), xg: pair(s.xg), accuratePasses: pair(s.pa), corners: pair(s.co), fouls: pair(s.fo), offsides: pair(s.of) });
}
/** The coach's match. `go` = the button that closes it. */
function matchHTML(r, go) {
  const side = mySide(r), v = verdictOf(r, side), says = r.say?.[side] || [];
  const gh = goalsHTML(r, 'home'), ga = goalsHTML(r, 'away');
  return panel(`${esc(recapLabel(r))}${r.div ? ` · ${r.div}.ª Divisão` : ''}`, `<div class="final-head"><small>${v.title}</small>
      <div class="final-score"><span>${crest(club(r.home), 'l')}<b>${esc(clubName(r.home))}</b></span><strong>${r.hg} – ${r.ag}</strong><span>${crest(club(r.away), 'l')}<b>${esc(clubName(r.away))}</b></span></div>
      ${r.pens ? `<p class="muted">Penáltis: ${r.pens.home} – ${r.pens.away}</p>` : ''}${v.cup ? `<p>${v.cup}</p>` : ''}
      ${gh || ga ? `<div class="final-scorers sum-goals"><ul aria-label="Golos: ${esc(clubName(r.home))}">${gh}</ul><ul aria-label="Golos: ${esc(clubName(r.away))}">${ga}</ul></div>` : ''}</div>
    <div class="sum-read">${says.length ? `<div class="sum-why"><h4>O jogo em poucas palavras</h4><ul>${says.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}<div class="sum-side">${momHTML(r)}${placeHTML(r, side)}</div></div>
    <div class="sum-go">${go}</div>`) +
    `<div class="cols">${panel('Os números', numbersHTML(r) + `<h4 class="sum-h">Cartões e lesões</h4>${incidentsHTML(r)}`)}${panel('Notas dos jogadores', `<div class="sum-squads">${squadHTML(r, 'home')}${squadHTML(r, 'away')}</div>`)}</div>`;
}

// ---------------------------------------------------------------- in "Jornada e resultados"
export function recapsPanel() {
  const list = recaps(); if (!list.length) return '';
  const row = r => { const side = mySide(r), v = verdictOf(r, side), k = v.title[0]; return `<li class="row between"><span class="row"><span class="fr fr-${k}" aria-hidden="true">${k}</span><span><b>${esc(clubName(r.home))} ${r.hg} – ${r.ag} ${esc(clubName(r.away))}</b>${r.pens ? ` <small>(${r.pens.home}-${r.pens.away} gp)</small>` : ''}<br><small class="muted">${esc(recapLabel(r))}</small></span></span><button class="btn small" data-act="recap" data-id="${esc(r.id)}" aria-label="Ver o resumo: ${esc(clubName(r.home))} – ${esc(clubName(r.away))}">Ver resumo</button></li>`; };
  return panel('Os teus últimos jogos', `<ul class="list">${list.map(row).join('')}</ul>`);
}
actions.recap = el => { S.params.resumo = el.dataset.id; actions.go({ dataset: { screen: 'resumo' } }); };

// ---------------------------------------------------------------- the screen after every game of the round has finished
const PRE_KEY = 'rf14-pre-round';
on('stage', ({ to, next }) => {
  delete S.params.resumo;                                        // the round that ends shows its own match, not an older one
  if (to !== 'live' || !S.world) return;
  const pos = {};
  for (const d of [1, 2, 3, 4]) standingsOf(d).forEach((c, i) => { pos[c.id] = i; });
  try { sessionStorage.setItem(PRE_KEY, JSON.stringify({ world: S.world.id, season: next.season, cup: !!next.live?.cup, pos })); } catch { /* ignore */ }
});
function preRound() { try { const p = JSON.parse(sessionStorage.getItem(PRE_KEY)); return p && p.world === S.world?.id ? p : null; } catch { return null; } }
let shownAt = 0, shownId = null;
register('resumo', {
  label: 'Resumo do jogo', title: 'Resumo do jogo', when: () => S.world?.stage !== 'live' && (!!myClub() || !!latest()),
  mounted() {
    const r = latest(), key = seenKey(), id = S.params.resumo || r?.id || ext().lastRound?.n;
    if (id !== shownId) { shownId = id; shownAt = Date.now(); }
    // seen = still there a moment later: when a round ends on one PC the page is drawn for an instant with the last coach, before the first one's turn
    if (r && !S.params.resumo) setTimeout(() => { if (S.screen === 'resumo' && S.world && seenKey() === key) markSeen(r); }, 600);
  },
  render() {
    const w = S.world, t = myClub(), e = ext(), last = e.lastRound, pre = preRound();
    const asked = S.params.resumo && recaps().find(r => r.id === S.params.resumo);
    if (asked) return `<div class="round-summary">${matchHTML(asked, '<button class="btn primary" id="sumGo" aria-keyshortcuts="Enter" data-act="go" data-screen="jornada">Voltar aos resultados</button>')}</div>`;
    const rec = latest();
    const go = `<button class="btn more" data-act="go" data-screen="jornada">Todos os resultados e golos</button><button class="btn primary" id="sumGo" aria-keyshortcuts="Enter" data-act="go" data-screen="${t ? 'inicio' : 'clubes'}">${t ? 'Preparar a próxima jornada' : 'Seguir'}</button>`;
    if (!t) return `<div class="round-summary">${matchHTML(rec, go)}</div>`;
    const cup = (last ? last.cup : pre?.cup) && e.lastCupResults;
    const games = cup ? cup.games : (w.results || []).filter(g => club(g.home)?.div === t.div || club(g.away)?.div === t.div);
    const title = cup ? `${esc(cup.name)} · ${esc(cup.stage)}` : last ? `Jornada ${last.round} terminada` : `Jornada ${Math.min(24, w.round || 24)} terminada`;
    const own = games.find(g => g.home === t.id || g.away === t.id);
    // no record: the club had no match in this round, or the round was played before V25
    const top = rec ? matchHTML(rec, go) : panel(title, `${own ? '' : '<p class="muted">O teu clube não jogou nesta ronda.</p>'}<div class="sum-go">${go}</div>`);
    const moved = pre && pre.season === w.season && !cup;
    const rows = standingsOf(t.div).map((c, i) => ({ c, ...w.standings[c.id], move: moved && pre.pos[c.id] !== undefined ? pre.pos[c.id] - i : 0 }));
    const results = `<div class="scores">${games.map(g => `<div class="sc ${[g.home, g.away].includes(t.id) ? 'mine' : ''}"><span>${esc(clubName(g.home))}</span><b>${g.hg} – ${g.ag}${g.pens ? ` <small>(${g.pens.home}-${g.pens.away} gp)</small>` : ''}</b><span>${esc(clubName(g.away))}</span><small></small></div>`).join('')}</div>`;
    return `<div class="round-summary">${top}
      <div class="cols">${panel(cup ? 'Resultados da eliminatória' : `Resultados · ${t.div}.ª Divisão`, results)}
      ${panel(`Classificação · ${t.div}.ª Divisão`, tableHTML(rows, t.id, t.div) + (cup ? '<p class="muted">Jogo de taça: a classificação do campeonato não mexeu.</p>' : ''))}</div></div>`;
  }
});
// Enter goes on, unless it belongs to a button, a field or an open window. The first moment is skipped: the coach may
// have been pressing keys when the match gave way to this page
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.repeat || e.defaultPrevented || S.screen !== 'resumo' || Date.now() - shownAt < 700) return;
  if (!document.getElementById('modal').hidden || document.querySelector('.turn-screen, .tour')) return;
  if (document.activeElement?.closest?.('button, a, input, select, textarea')) return;
  document.getElementById('sumGo')?.click();
});
