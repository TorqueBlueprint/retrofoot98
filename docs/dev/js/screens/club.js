/* Ecrãs do clube: escolher clube, início, carreira, finanças, staff e formação. */
import { S, emit, esc, num, money, season, POS, actions, forms, changes, me, myClub, club, clubName, ownerOf, ext, locked, isLocal, standingsOf, crest, posChip, portrait, stars, knowDots, skillText, valueOf, findPlayer, bar, timeAgo, modal, closeModal, run, post, toast, confirmBox, DIV_CAP } from '../core.js?v=my0ufpe3';
import { copyNotice } from '../backup.js?v=my0ufpe3';
import { register, panel, head, tabs, empty, SCREENS, seenThisRound } from './registry.js?v=my0ufpe3';

// V22: a player who cannot play the next match (injured, or suspended after a red card) and the mark shown for it everywhere
export const unavailable = p => (p.injury || 0) > 0 || (p.susp || 0) > 0;
export const availTag = (p, short = false) => p.injury > 0 ? `<span class="tag red" title="Lesionado: falha ${p.injury} jogo(s)">${short ? 'lesão' : `lesão ${p.injury}j`}</span>` : p.susp > 0 ? `<span class="tag red" title="Castigado (cartão vermelho): falha ${p.susp} jogo(s)">${short ? 'castigo' : `castigado ${p.susp}j`}</span>` : '';
const swapText = x => `<b>${esc(x.outName)}</b> está ${x.why === 'susp' ? 'castigado' : 'lesionado'} e não pode jogar: ${x.inName ? `entra <b>${esc(x.inName)}</b>` : 'não há ninguém para o lugar dele'}`;
/** V22: what the server will do at kick-off with injured or suspended starters, and the one-click fix. */
export function kickoffNotice() {
  const k = ext().kickoff || []; if (!k.length) return '';
  const fix = k.some(x => x.inId && x.samePos) && !locked();
  return `<div class="notice red kickoff-note"><div>${k.map(x => `<p>${swapText(x)}.</p>`).join('')}<small class="muted">Se não mexeres, a troca é feita sozinha no início do jogo.</small></div>${fix ? '<button class="btn small primary" data-act="lineup-fix">Trocar pelo melhor disponível</button>' : ''}<button class="btn small" data-act="go" data-screen="tatica">Escolher eu</button></div>`;
}
actions['lineup-fix'] = async () => { const r = await run(() => post('lineup-fix'), x => `Onze corrigido: ${(x.result || []).map(s => `${s.inName} por ${s.outName}`).join(', ')}.`); if (r) { S.drafts.squad = null; S.drafts.tac = null; } };
actions.tab = el => { S.params[el.dataset.screen] = el.dataset.tab; emit('rerender'); };
const sub = (screen, def) => S.params[screen] || def;

// ---------------------------------------------------------------- player profile (used everywhere)
// V16: profile extras — form (last 5 ratings), season goals, condition and morale, and the roles he suits best
function profileExtras(p, c, mine) {
  const form = p.form || [];
  const avg = form.length ? form.reduce((a, f) => a + f.r, 0) / form.length / 10 : null;
  const bars = form.length ? `<div class="form-bars">${form.map(f => { const v = f.r / 10, cls = v >= 8 ? 'top' : v >= 7 ? 'good' : v < 6 ? 'bad' : ''; return `<span class="fb ${cls}" title="Nota ${v.toFixed(1)}${f.g ? ` · ${f.g} golo(s)` : ''}${f.a ? ` · ${f.a} assist.` : ''}"><i style="height:${Math.max(8, (v - 3) / 7 * 100)}%"></i><b>${v.toFixed(1)}</b>${f.g ? '<em>⚽</em>' : ''}</span>`; }).join('')}</div>` : '<p class="muted" style="margin:0">Ainda não jogou esta época.</p>';
  const sc = (ext().scorers || []).find(x => x.id === p.id);
  const goals = sc ? sc.goals + (sc.cup || 0) : form.reduce((a, f) => a + (f.g || 0), 0);
  const ms = p.ms?.s === S.world.season && p.ms.n ? p.ms : null, mavg = ms && ms.r / ms.n / 10;   // V25: season tally
  const tiles = [
    ['Forma', avg ? `<b class="sb-rt ${avg >= 7 ? 'good' : avg < 6 ? 'bad' : ''}">${avg.toFixed(1)}</b> <small class="muted">média</small>` : '—'],
    [sc ? 'Golos na época' : 'Golos (últimos jogos)', `<b>${goals}</b>`],
    ...(ms ? [['Nota média na época', `<b class="sb-rt ${mavg >= 7 ? 'good' : mavg < 6 ? 'bad' : ''}">${mavg.toFixed(1)}</b> <small class="muted">${ms.n} ${ms.n === 1 ? 'jogo' : 'jogos'}</small>`]] : []),
    ...(ms?.m ? [['Melhor em campo', `<b>${ms.m}</b> <small class="muted">${ms.m === 1 ? 'vez' : 'vezes'} na época</small>`]] : []),
    ['Condição', `<b>${p.fitness ?? 100}%</b>`],
    ...(unavailable(p) ? [['Disponível?', `<b class="neg-v">${p.injury > 0 ? `Lesionado · ${p.injury} jogo(s)` : `Castigado · ${p.susp} jogo(s)`}</b>`]] : []),
    ...(p.morale !== undefined ? [['Moral', `<b>${p.morale}</b>`]] : [])
  ].map(([k, v]) => `<div class="ptile"><span>${k}</span>${v}</div>`).join('');
  let roles = '';
  if (p.stats && mine) {
    const list = roleFits(p);
    roles = `<div class="prof-roles"><span class="muted">Funções em que rende mais:</span> ${list.map(r => `<span class="pr">${esc(r.n)} ${starsMini(r.s)}</span>`).join('')}</div>`;
  }
  return `<div class="ptiles">${tiles}</div><div class="prof-form"><span class="muted">Últimos jogos</span>${bars}</div>${roles}`;
}
// the three roles that suit him best (same fixed scale as the tactics screen)
const PROFILE_ROLES = {
  G: [['Guarda-Redes', { keeping: 3, pass: 0.5 }], ['GR Líbero', { keeping: 2.5, pass: 1, speed: 0.6 }]],
  D: [['Defesa Central', { defense: 2.5, speed: 0.7 }], ['Central de Cobertura', { defense: 2, speed: 1.4 }], ['Lateral Defensivo', { defense: 2, speed: 1 }], ['Lateral Ofensivo', { speed: 1.6, defense: 1.2, pass: 0.8 }], ['Ala', { speed: 2, pass: 1, defense: 0.6 }]],
  M: [['Médio Defensivo', { defense: 2, pass: 1.2 }], ['Médio Centro', { pass: 1.8, defense: 1, shot: 0.6 }], ['Box-to-Box', { speed: 1.4, pass: 1, defense: 1, shot: 0.8 }], ['Médio Ofensivo', { pass: 1.6, shot: 1.4, speed: 0.6 }], ['Extremo', { speed: 2, pass: 1.2, shot: 0.5 }], ['Ala Invertido', { shot: 1.6, speed: 1.2, pass: 0.8 }]],
  A: [['Ponta de Lança', { shot: 2.4, speed: 0.8 }], ['Avançado Recuado', { pass: 1.6, shot: 1.2 }], ['Avançado Móvel', { speed: 2, shot: 1.2 }]]
};
function roleFits(p) {
  return (PROFILE_ROLES[p.pos] || []).map(([n, w]) => { let s = 0, t = 0; for (const [k, v] of Object.entries(w)) { s += (p.stats[k] ?? p.skill) * v; t += v; } const st = Math.max(0.5, Math.min(5, Math.round((s / t - 6) / 7 * 2) / 2)); return { n, s: st }; }).sort((a, b) => b.s - a.s).slice(0, 3);
}
const starsMini = v => `<span class="stars">${Array.from({ length: 5 }, (_, i) => `<i class="st ${i + 1 <= v ? 'f' : i + 0.5 === v ? 'h' : ''}"></i>`).join('')}</span>`;
export function playerModal(pid) {
  const f = findPlayer(pid); if (!f) return toast('Jogador indisponível.');
  const { p, c } = f, mine = c.id === myClub()?.id;
  const st = p.stats;
  const attrs = st ? [['Velocidade', st.speed], ['Passe', st.pass], ['Remate', st.shot], ['Defesa', st.defense], ['Guarda-redes', st.keeping]].map(([k, v]) => `<span>${k}</span>${bar(v)}`).join('') : '<p class="muted" style="grid-column:1/-1">Os olheiros ainda não conhecem os atributos deste jogador. Pede um relatório.</p>';
  const market = mine ? `<dl class="kv"><dt>Valor de mercado</dt><dd>${money(valueOf(p))}</dd><dt>Salário</dt><dd>${money(p.wage)} / jornada</dd><dt>Contrato</dt><dd>${p.contract ?? '—'} época(s)</dd>${p.pot ? `<dt>Potencial</dt><dd>${p.pot}</dd>` : ''}</dl>`
    : `<dl class="kv"><dt>Valor estimado</dt><dd>${money(valueOf(p))}</dd>${p.ask ? `<dt>O clube pede cerca de</dt><dd>${money(p.ask)}</dd>` : ''}${p.wageAsk ? `<dt>Salário que pediria</dt><dd>${money(p.wageAsk)} / jornada</dd>` : ''}<dt>Contrato</dt><dd>${p.contract ?? '—'} época(s)</dd></dl>${p.refuses ? `<p class="notice red">${esc(p.refuses)}</p>` : p.blocked ? `<p class="notice">${esc(p.blocked)}</p>` : ''}`;
  modal(p.name, `<div class="profile"><div>${portrait(p).replace('<img', '<img style="width:110px;height:110px;border-radius:8px"')}<div class="big">${esc(skillText(p))}</div><small class="muted">força ${p.known !== undefined && p.known < 3 ? '(estimativa)' : ''}</small></div>
    <div class="stack"><div class="row">${posChip(p)} <b>${esc(POS[p.pos])}</b> · ${p.age} anos · ${esc(c.name)} ${p.known !== undefined ? knowDots(p.known) : ''} ${p.potStars ? stars(p.potStars) : ''}</div>
      <div class="attrs">${attrs}</div>${profileExtras(p, c, mine)}${market}
      <div class="row">${mine ? `<button class="btn small" data-act="go" data-screen="vender">Vender ou leiloar</button>` : `${(p.known ?? 3) < 3 ? `<button class="btn small" data-act="scout" data-id="${p.id}">Pedir relatório do olheiro</button>` : ''}<button class="btn primary small" data-act="offer" data-id="${p.id}">Fazer proposta</button>${ext().clauses?.[p.id] ? `<button class="btn small" data-act="pay-clause" data-id="${p.id}">Pagar cláusula · ${ext().clauses[p.id].approx ? '≈' : ''}${num(ext().clauses[p.id].v)}</button>` : ''}`}</div>
    </div></div>`);
}
actions.player = el => playerModal(el.dataset.id);
actions.scout = el => run(() => post('scout', { playerId: el.dataset.id }), r => `Relatório do olheiro: agora sabes ${r.result.level} de 3.`).then(() => { if (!document.getElementById('modal').hidden) setTimeout(() => playerModal(el.dataset.id), 300); });
export const playerCell = (p, extra = '') => `<button class="player linkish" style="text-decoration:none;color:inherit" data-act="player" data-id="${p.id}">${portrait(p)}<span><b>${esc(p.name)}</b><small>${p.age} anos${extra}</small></span></button>`;

// ---------------------------------------------------------------- choose club
register('clubes', {
  label: 'Escolher clube', when: () => !myClub(),
  render() {
    const w = S.world;
    const pool = w.clubs.filter(c => w.startingDivision === 'all' || c.div === 4);
    const byDiv = [1, 2, 3, 4].filter(d => pool.some(c => c.div === d));
    return head('Escolhe o teu clube', w.mode === 'career' ? 'Ninguém te conhece ainda, por isso só os clubes da 4.ª Divisão te querem. Faz bons resultados e os maiores vêm buscar-te.' : w.startingDivision === '4' ? 'Neste mundo todos começam na 4.ª Divisão.' : 'Mais abaixo há menos dinheiro e mais caminho para subir. Lá em cima ganha-se mais, mas exige-se títulos.') +
      byDiv.map(d => panel(`${d}.ª Divisão`, `<div class="table-wrap"><table><thead><tr><th>Clube</th><th class="num">Saldo</th><th class="num">Média do onze</th><th class="num">Melhor jogador</th><th></th></tr></thead><tbody>${pool.filter(c => c.div === d).map(c => {
        const taken = ownerOf(c.id);
        const xi = c.lineup.map(id => c.players.find(p => p.id === id)).filter(Boolean);
        const avg = xi.length ? Math.round(xi.reduce((a, p) => a + p.skill, 0) / xi.length) : '—';
        const best = [...c.players].sort((a, b) => b.skill - a.skill)[0];
        return `<tr><td><span class="row">${crest(c, 's')}<b>${esc(c.name)}</b></span></td><td class="num">${money(c.budget)}</td><td class="num">${avg}</td><td class="num">${best ? esc(best.name) + ' · ' + esc(skillText(best)) : '—'}</td><td class="num">${taken ? `<span class="tag">${esc(taken.name)}</span>` : `<button class="btn small primary" data-act="choose-club" data-id="${c.id}">Escolher</button>`}</td></tr>`;
      }).join('')}</tbody></table></div>`, '', true)).join('');
  }
});
actions['choose-club'] = async el => {
  const c = club(el.dataset.id);
  if (!await confirmBox('Escolher clube', `Vais treinar o <b>${esc(c.name)}</b> (${c.div}.ª Divisão). Depois de começar a época só mudas de clube com uma proposta.`, 'Assinar contrato')) return;
  await run(() => post('club', { clubId: c.id }), `Bem-vindo ao ${c.name}!`);
  S.screen = 'inicio'; emit('shell');
};

// ---------------------------------------------------------------- home
function nextFixture(t) {
  const w = S.world, e = ext();
  if (e.cupQueue?.length) {
    const cup = (e.cups || []).find(x => x.key === e.cupQueue[0]);
    const tie = cup?.draw?.pairs.find(p => p.home === t.id || p.away === t.id);
    return { cup: cup?.name, stage: cup?.draw?.stage, game: tie || null };
  }
  return { game: w.fixtures[t.div - 1]?.find(g => g.home === t.id || g.away === t.id) || null };
}
// V16: report on the next opponent — table position, last 5 results, usual shape and how strong his eleven is
function oppReportHTML(t, g) {
  if (!g) return '';
  const opp = club(g.home === t.id ? g.away : g.home); if (!opp) return '';
  const w = S.world, st = w.standings?.[opp.id], table = standingsOf(opp.div), pos = table.findIndex(c => c.id === opp.id) + 1;
  const xiAvg = cl => { const ids = cl.lineup?.length ? cl.lineup : []; const ps = ids.map(id => cl.players.find(p => p.id === id)).filter(Boolean); const list = ps.length ? ps : [...cl.players].sort((a, b) => b.skill - a.skill).slice(0, 11); return list.reduce((a, p) => a + p.skill, 0) / Math.max(1, list.length); };
  const oa = xiAvg(opp), ma = xiAvg(t), diff = oa - ma;
  const form = (st?.form || '').split('').map(r => `<span class="fr fr-${r}" title="${r === 'V' ? 'Vitória' : r === 'E' ? 'Empate' : 'Derrota'}">${r}</span>`).join('') || '<span class="muted">sem jogos</span>';
  const verdict = diff > 2 ? 'Mais forte do que nós' : diff < -2 ? 'Mais fraco do que nós' : 'Equipas parecidas';
  const best = [...opp.players].sort((a, b) => b.skill - a.skill)[0];
  return `<div class="opp-report"><div class="opp-grid">
    <div><span>Posição</span><b>${pos && st?.played ? pos + '.º' : '—'}</b>${st ? `<small class="muted">${st.pts} pts</small>` : ''}</div>
    <div><span>Forma</span><div class="forms">${form}</div></div>
    <div><span>Formação</span><b>${esc(opp.formation || '—')}</b><small class="muted">${esc(opp.mentality || '')}</small></div>
    <div><span>Força do onze</span><b>${oa.toFixed(1)}</b><small class="${diff > 2 ? 'red' : diff < -2 ? 'green' : 'muted'}">${verdict} (${ma.toFixed(1)})</small></div>
  </div>${best ? `<p class="muted" style="margin:6px 0 0">Jogador a ter em conta: <b>${esc(best.name)}</b> (${esc(POS[best.pos])}, força ${best.skill}).</p>` : ''}</div>`;
}
// V21: what is worth a look before the match, each line with its state and the way there
function prepList(t) {
  const w = S.world, e = ext();
  const xi = t.lineup.map(id => t.players.find(p => p.id === id)).filter(Boolean);
  const outXi = xi.filter(unavailable).length, missing = Math.max(0, 11 - xi.length), k = e.kickoff || [];
  const hurt = t.players.filter(p => p.injury > 0).length, banned = t.players.filter(p => p.susp > 0).length, tired = xi.filter(p => !unavailable(p) && (p.fitness ?? 100) < 75).length;
  const pending = (w.offers || []).filter(o => o.status === 'pending' && (o.turn === 'buyer' ? o.buyerId : o.sellerId) === t.id).length;
  const mk = e.market?.window, trained = t.trainingAt === w.roundsPlayed;
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return [
    { screen: 'tatica', title: 'Onze titular', state: missing || outXi ? 'warn' : 'ok',
      text: missing ? `Faltam ${pl(missing, 'jogador', 'jogadores')} no onze` : outXi ? k.map(x => `${esc(x.outName)} não joga (${x.why === 'susp' ? 'castigado' : 'lesionado'})${x.inName ? `: entra ${esc(x.inName)}` : ''}`).join(' · ') || `${pl(outXi, 'titular indisponível', 'titulares indisponíveis')}` : 'Onze completo, todos disponíveis' },
    { screen: 'tatica', title: 'Tática', state: seenThisRound('tatica') ? 'ok' : 'todo',
      text: `${esc(t.formation || '—')} · mentalidade ${esc(String(t.mentality || 'normal').toLowerCase())}${seenThisRound('tatica') ? '' : ' · por rever'}` },
    { screen: 'plantel', title: 'Lesões, castigos e cansaço', state: hurt || banned || tired ? 'warn' : 'ok',
      text: hurt || banned || tired ? [hurt ? pl(hurt, 'lesionado', 'lesionados') : '', banned ? pl(banned, 'castigado', 'castigados') : '', tired ? `${pl(tired, 'titular cansado', 'titulares cansados')}` : ''].filter(Boolean).join(' · ') : 'Plantel em condições' },
    { screen: 'treino', title: 'Treino', state: trained ? 'ok' : 'todo', text: trained ? 'Feito nesta jornada' : 'Por fazer (um por jornada)' },
    { screen: pending ? 'negociacoes' : 'mercado', title: 'Mercado', state: pending ? 'warn' : mk?.open && !seenThisRound('mercado') ? 'todo' : 'ok',
      text: pending ? `${pl(pending, 'proposta', 'propostas')} à espera da tua resposta` : mk?.open ? (mk.always ? 'Aberto' : `Aberto até à jornada ${mk.closesAfter}`) : `Fechado · abre na jornada ${mk?.opensAt || '—'}` }
  ];
}
const PREP_MARK = { ok: '✓', warn: '!', todo: '' }, PREP_SR = { ok: 'feito', warn: 'atenção', todo: 'por ver' };
const prepHTML = list => `<ul class="prep">${list.map(i => `<li class="${i.state}"><button data-act="go" data-screen="${i.screen}"><span class="st" aria-hidden="true">${PREP_MARK[i.state]}</span><span><b>${i.title}</b><small>${i.text}</small></span><span class="sr">(${PREP_SR[i.state]})</span><i aria-hidden="true">›</i></button></li>`).join('')}</ul>`;

register('inicio', {
  label: 'Início', title: 'Início',
  render() {
    const w = S.world, t = myClub(), m = me(), e = ext();
    if (!t) return empty('Ainda não tens clube.', '<p><button class="btn primary" data-act="go" data-screen="clubes">Escolher clube</button></p>');
    const st = w.standings[t.id], table = standingsOf(t.div), pos = table.findIndex(c => c.id === t.id) + 1;
    const nf = nextFixture(t);
    const g = nf.game;
    const kicker = nf.cup ? `${esc(nf.cup)}${nf.stage ? ' · ' + esc(nf.stage) : ''}` : `Jornada ${w.round + 1} de 24`;
    const teams = g ? `<div class="nm-teams"><span class="nm-side">${crest(club(g.home), 'l')}<b>${esc(clubName(g.home))}</b></span><span class="nm-vs">vs</span><span class="nm-side away">${crest(club(g.away), 'l')}<b>${esc(clubName(g.away))}</b></span></div>
      <p class="nm-note">${nf.cup ? 'Eliminatória a um jogo · empate decide-se nos penáltis' : g.home === t.id ? 'Jogas em casa' : 'Jogas fora'}${e.nextDerby ? ` · <b class="amber">${esc(e.nextDerby)}</b>` : ''}</p>`
      : `<p class="nm-note">${nf.cup ? `Esta jornada é da <b>${esc(nf.cup)}</b> e o teu clube não joga. Os resultados vão aparecendo ao vivo.` : 'Sem jogo marcado.'}</p>`;
    // the one obvious thing to do: the button is filled in by the shell with the same state as Continuar in the top bar
    const hero = `<section class="next-match" aria-label="Próximo jogo"><div><span class="nm-kicker">${nf.cup ? 'Próxima eliminatória' : 'Próximo jogo'} · ${kicker}</span>${teams}</div>
      <div class="nm-cta"><button class="btn primary big" data-cta></button><button class="btn" data-act="go" data-screen="tatica">Preparar o onze e a tática</button></div></section>`;
    const list = prepList(t), left = list.filter(i => i.state !== 'ok').length;
    const alerts = [
      e.career?.offer ? `<div class="notice turf"><b>Proposta de emprego:</b> o ${esc(clubName(e.career.offer.clubId))} quer contratar-te. <button class="linkish" data-act="go" data-screen="carreira">Ver proposta</button></div>` : '',
      kickoffNotice(),
      // V22 (UI-6): without a choice by round 3 the fixed sponsor comes in and the first payments are lost
      e.club && (!e.club.sponsor || e.club.sponsorOffers?.length) && w.round < 3 ? `<div class="notice"><b>Falta escolher o patrocinador.</b> Sem patrocinador não recebes nada nas primeiras jornadas; depois da 3.ª fica o fixo. <button class="linkish" data-act="go" data-screen="financas">Escolher agora</button></div>` : '',
      t.budget < 0 ? `<div class="notice red"><b>Saldo negativo.</b> A dívida paga juros todas as jornadas. Vende jogadores ou corta salários. <button class="linkish" data-act="go" data-screen="financas">Ver finanças</button></div>` : '',
      copyNotice()   // V25
    ].join('');
    const news = (w.history || []).slice(0, 6).map(h => `<li><time>${timeAgo(h.at)}</time><span>${esc(h.text)}</span></li>`).join('');
    const coaches = w.members.filter(x => x.clubId || x.userId === w.actingAs).map(x => `<li class="row between"><span>${esc(x.name)} · <span class="muted">${esc(clubName(x.clubId))}</span></span><span class="tag ${x.ready ? 'turf' : ''}">${x.ready ? 'pronto' : 'a preparar'}</span></li>`).join('');
    const mk = e.market?.window;
    const several = w.members.filter(x => x.clubId).length > 1;
    return head(`Olá, ${esc(m.name)}`, `${esc(t.name)} · ${t.div}.ª Divisão · época ${season(w)}`, w.type === 'private' && w.inviteCode ? `<span class="muted">Código de convite</span><button class="btn small" data-act="copy-code" title="Copiar">${esc(w.inviteCode)}</button>` : '') + alerts + hero +
      `<div class="cols wide-left"><div>${panel('Antes do jogo', prepHTML(list), `<span class="tag ${left ? 'amber' : 'turf'}">${left ? `${left} por ver` : 'tudo pronto'}</span>`, true).replace('class="panel"', 'class="panel prep-panel"')}
        ${g ? panel(`O adversário · ${esc(clubName(g.home === t.id ? g.away : g.home))}`, oppReportHTML(t, g)) : ''}
        ${panel('Notícias do mundo', news ? `<ul class="list news">${news}</ul>` : empty('Sem notícias.'), `<button class="btn ghost small" data-act="go" data-screen="noticias">Ver todas</button>`)}</div>
        <div><div class="figures compact"><div><small>Classificação</small><b>${pos}.º</b><small>${st.pts} pts · ${st.won} V ${st.drawn} E ${st.lost} D</small></div><div><small>Moral</small><b>${t.morale}</b><small>de 100</small></div><div><small>Golos</small><b>${st.gf}–${st.ga}</b><small>marcados e sofridos</small></div><div><small>Mercado</small><b>${mk?.open ? 'Aberto' : 'Fechado'}</b><small>${esc(mk?.open ? (mk.always ? 'sempre aberto' : 'até à jornada ' + mk.closesAfter) : 'abre na jornada ' + (mk?.opensAt || '—'))}</small></div></div>
        ${panel(`${t.div}.ª Divisão`, miniTable(t.div), `<button class="btn ghost small" data-act="go" data-screen="classificacao">Ver todas</button>`, true)}
        ${several || (isLocal() && w.hostId === S.user.id) ? panel(isLocal() ? 'Treinadores neste PC' : 'Treinadores do mundo', `<ul class="list">${coaches}</ul>${isLocal() && w.hostId === S.user.id ? `<p style="margin-top:10px"><button class="btn small" data-act="go" data-screen="opcoes">Juntar ou retirar amigos</button></p>` : ''}`) : ''}</div></div>`;
  }
});
export function miniTable(div) {
  const w = S.world, me = myClub()?.id, list = standingsOf(div);
  return `<div class="table-wrap"><table><thead><tr><th>#</th><th>Clube</th><th class="num">J</th><th class="num">DG</th><th class="num">Pts</th></tr></thead><tbody>${list.map((c, i) => { const s = w.standings[c.id]; return `<tr class="${c.id === me ? 'mine' : i === 0 && div > 1 ? 'promo' : i === list.length - 1 && div < 4 ? 'releg' : ''}"><td>${i + 1}</td><td><span class="row">${crest(c, 's')}${esc(c.name)}${ownerOf(c.id) ? ` <small class="muted">${esc(ownerOf(c.id).name)}</small>` : ''}</span></td><td class="num">${s.played}</td><td class="num">${s.gf - s.ga}</td><td class="num"><b>${s.pts}</b></td></tr>`; }).join('')}</tbody></table></div>`;
}
actions['copy-code'] = async () => { try { await navigator.clipboard.writeText(S.world.inviteCode); toast('Código copiado. Envia-o aos amigos.'); } catch { toast('Código: ' + S.world.inviteCode); } };

// ---------------------------------------------------------------- career
register('carreira', {
  label: 'Carreira', title: 'Carreira',
  render() {
    const c = ext().career, t = myClub(); if (!c || !t) return empty('Escolhe um clube primeiro.');
    const v = Math.max(0, Math.min(100, Math.round(c.rep ?? 55)));
    const mood = v < 19 ? 'Em risco de despedimento' : v < 35 ? 'A direção está a perder a paciência' : v < 60 ? 'Estável' : v < 78 ? 'Bem visto pela direção' : 'Cobiçado por outros clubes';
    const offer = c.offer ? `<div class="notice turf"><p><b>Proposta do ${esc(clubName(c.offer.clubId))}</b> (${club(c.offer.clubId)?.div}.ª Divisão). Válida até à jornada ${c.offer.expires + 1}.</p><div class="row"><button class="btn primary small" data-act="career" data-v="accept">Aceitar</button><button class="btn small" data-act="career" data-v="reject">Recusar</button></div></div>` : '';
    const rate = c.played ? Math.round(c.wins / c.played * 100) : 0;
    return head('A tua carreira', 'Os resultados mexem com a reputação. Com reputação alta chegam convites de clubes maiores; com reputação baixa a direção despede-te.') + offer +
      `<div class="figures"><div><small>Reputação</small><b>${v}</b><small>${mood}</small></div><div><small>Jogos</small><b>${c.played}</b><small>${c.wins} V · ${c.draws} E · ${c.losses} D</small></div><div><small>Vitórias</small><b>${rate}%</b><small>aproveitamento</small></div><div><small>Série</small><b>${c.streak > 0 ? '+' + c.streak : c.streak}</b><small>${c.streak > 0 ? 'vitórias seguidas' : c.streak < 0 ? 'derrotas seguidas' : 'sem série'}</small></div></div>
      <div class="cols">${panel('Troféus', (c.trophies || []).length ? `<ul class="list">${c.trophies.map(x => `<li>🏆 ${esc(x)}</li>`).join('')}</ul>` : empty('Ainda sem troféus.', 'Sobe de divisão ou ganha uma taça.'))}
      ${panel('Histórico', (c.career || []).length ? `<ul class="list news">${c.career.map(x => `<li><time>${x.season}/${String(x.season + 1).slice(-2)} J${x.round}</time><span>${esc(x.text)}</span></li>`).join('')}</ul>` : empty('A carreira começa agora.'))}</div>
      <p class="muted">Convites: reputação 78 ou mais, pelo menos 10 jogos e metade de vitórias. Despedimento: reputação 18 ou menos (recomeças num clube da 4.ª Divisão).</p>`;
  }
});
actions.career = el => run(() => post('career', { action: el.dataset.v }), el.dataset.v === 'accept' ? 'Novo clube. Boa sorte!' : 'Proposta recusada.').then(() => emit('shell'));

// ---------------------------------------------------------------- finances
register('financas', {
  label: 'Finanças', title: 'Finanças',
  render() {
    const t = myClub(), x = ext(), c = x.club, mk = x.market; if (!t || !c) return empty('Escolhe um clube primeiro.');
    const lock = locked(), L = x.ledger || [];
    const sum = k => L.filter(r => r.s === S.world.season && (k > 0 ? r.a > 0 : r.a < 0)).reduce((a, r) => a + r.a, 0);
    const tab = sub('financas', 'resumo');
    const st = c.stadium;
    let body = '';
    if (tab === 'resumo') {
      body = (c.debt.rounds > 0 || t.budget < c.debt.limit ? `<div class="notice red"><b>Risco de falência (${c.debt.rounds}/3).</b> Abaixo de ${money(c.debt.limit)} durante 3 jornadas o clube entra em insolvência: venda forçada do melhor jogador e menos 6 pontos.</div>` : '') +
        `<div class="figures"><div><small>Saldo</small><b class="${t.budget < 0 ? 'neg-v' : ''}">${num(t.budget)}</b><small>contos</small></div><div><small>Massa salarial</small><b>${num(mk?.wageBill)}</b><small>de ${num(mk?.wageCap)} permitidos por jornada</small></div><div><small>Receitas da época</small><b class="pos-v">${num(sum(1))}</b><small>contos</small></div><div><small>Despesas da época</small><b class="neg-v">${num(-sum(-1))}</b><small>contos</small></div></div>` +
        `<div class="cols">${panel('Estádio e bilhetes', `<dl class="kv"><dt>Lotação</dt><dd>${num(st.capacity)} lugares${st.build ? ' (em obras)' : ''}</dd><dt>Público no último jogo em casa</dt><dd>${num(st.lastCrowd)}</dd><dt>Manutenção</dt><dd>${money(st.upkeep)} / jornada</dd></dl>
          <label class="field" style="margin:12px 0"><span>Preço dos bilhetes</span><select data-change="ticket" ${lock ? 'disabled' : ''}>${['Barato', 'Normal', 'Caro'].map(v => `<option ${st.price === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <p class="muted">Barato enche o estádio e anima os adeptos; caro rende mais por bilhete mas vem menos gente. Só há bilheteira nos jogos em casa.</p>
          ${st.build ? `<p class="notice">Obras em curso: o estádio novo fica pronto depois da jornada ${st.build.ready + 1}.</p>` : st.next ? `<button class="btn" data-act="stadium-up" ${lock ? 'disabled' : ''}>Ampliar para ${num(st.next.capacity)} lugares · ${money(st.next.cost)}</button>` : '<p class="pos-v">Estádio no tamanho máximo.</p>'}`)}
          ${panel('Patrocínio', c.sponsor && !c.sponsorOffers?.length ? `<dl class="kv"><dt>${esc(c.sponsor.name)}</dt><dd>${money(c.sponsor.perRound)} / jornada</dd></dl>${c.sponsor.bonus ? `<p>Objetivo: <b>${esc(c.sponsor.goal.label)}</b> · prémio de ${money(c.sponsor.bonus)} no fim da época.</p>` : ''}` :
            `<p class="muted">Escolhe o patrocinador desta época até à 3.ª jornada (depois fica o fixo).</p>${(c.sponsorOffers || []).map(o => `<div class="offer-card"><h4>${esc(o.name)}</h4><p>${money(o.perRound)} / jornada${o.bonus ? ` + prémio de ${money(o.bonus)}` : ''}</p><p class="meta">${esc(o.text)}</p><button class="btn small primary" data-act="sponsor" data-kind="${o.kind}" ${lock ? 'disabled' : ''}>Assinar</button></div>`).join('')}`)}</div>`;
    } else if (tab === 'contratos') {
      const rows = (c.contracts || []).map(k => ({ k, p: t.players.find(p => p.id === k.id) })).filter(x => x.p).sort((a, b) => a.k.contract - b.k.contract || b.p.skill - a.p.skill);
      body = `<p class="muted">Quem acaba contrato sai a custo zero no fim da época e fica agente livre. Cada jogador aceita no máximo 3 propostas de renovação por época. Rescindir custa metade dos salários que faltam.</p>` + panel('Contratos do plantel', `<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Pos.</th><th class="num">Força</th><th class="num">Salário</th><th class="num">Épocas</th><th class="num">Pede</th><th></th></tr></thead><tbody>${rows.map(({ k, p }) => `<tr><td>${playerCell(p)}</td><td>${posChip(p)}</td><td class="num">${p.skill}</td><td class="num">${num(k.wage)}</td><td class="num">${k.contract <= 1 ? `<span class="tag red">${k.contract <= 0 ? 'termina' : 'último ano'}</span>` : k.contract}</td><td class="num">${num(k.ask)}</td><td class="num"><div class="row end"><button class="btn small" data-act="renew" data-id="${p.id}" ${lock || k.tries >= 3 || k.contract >= 3 ? 'disabled' : ''}>Renovar</button><button class="btn small ghost" data-act="release" data-id="${p.id}" ${lock ? 'disabled' : ''}>Rescindir</button></div></td></tr>`).join('')}</tbody></table></div>`, '', true);
    } else {
      body = panel('Extrato', L.length ? `<div class="table-wrap"><table><thead><tr><th>Época</th><th>Jornada</th><th>Movimento</th><th class="num">Valor</th></tr></thead><tbody>${L.map(r => `<tr><td>${r.s}/${String(r.s + 1).slice(-2)}</td><td>${r.j}</td><td>${esc(r.l)}</td><td class="num ${r.a >= 0 ? 'pos-v' : 'neg-v'}">${r.a >= 0 ? '+' : ''}${num(r.a)}</td></tr>`).join('')}</tbody></table></div>` : empty('Ainda sem movimentos.', 'O extrato começa na primeira jornada.'), '', true);
    }
    return head('Finanças', 'Receitas, salários, estádio, patrocínios e contratos.') + tabs('financas', [['resumo', 'Resumo'], ['contratos', 'Contratos'], ['extrato', 'Extrato']], tab) + body;
  }
});
changes.ticket = el => run(() => post('stadium', { action: 'price', price: el.value }), 'Preço dos bilhetes atualizado.');
actions['stadium-up'] = async () => { if (await confirmBox('Ampliar estádio', 'As obras demoram 4 jornadas e durante esse tempo a lotação baixa 20%.', 'Começar obras')) run(() => post('stadium', { action: 'upgrade' }), 'As obras começaram.'); };
actions.sponsor = el => run(() => post('sponsor', { kind: el.dataset.kind }), 'Patrocinador assinado.');
actions.renew = el => {
  const t = myClub(), p = t.players.find(x => x.id === el.dataset.id), k = ext().club?.contracts?.find(x => x.id === el.dataset.id);
  modal('Renovar contrato', `<p><b>${esc(p.name)}</b> ganha ${money(p.wage)} por jornada e pede cerca de <b>${money(k?.ask)}</b> (2 épocas). Mais épocas, pede um pouco mais.</p>
    <form class="stack" data-form="renew" data-id="${p.id}"><div class="fields"><label class="field"><span>Salário por jornada</span><input name="wage" type="number" min="1" value="${k?.ask || p.wage}"></label><label class="field"><span>Épocas</span><select name="years"><option>1</option><option selected>2</option><option>3</option><option>4</option></select></label></div><div class="row end"><button class="btn primary">Propor renovação</button></div></form>`);
};
forms.renew = async (f, d) => { const r = await run(() => post('contract', { playerId: f.dataset.id, wage: Number(d.wage), years: Number(d.years) })); if (r) { closeModal(); toast(r.result.ok ? 'Contrato renovado.' : `Recusou. Pede pelo menos ${money(r.result.ask)}.`, r.result.ok ? '' : 'err'); } };
actions.release = async el => {
  const p = myClub().players.find(x => x.id === el.dataset.id);
  const left = Math.max(1, (p.contract ?? 1) * 24 - S.world.round), cost = Math.round(p.wage * left / 2);
  if (await confirmBox('Rescindir contrato', `Rescindir com <b>${esc(p.name)}</b> custa cerca de <b>${money(cost)}</b>. Ele passa a agente livre.`, 'Rescindir')) run(() => post('release', { playerId: p.id }), `${p.name} saiu do clube.`);
};

// ---------------------------------------------------------------- staff
register('staff', {
  label: 'Staff', title: 'Staff técnico',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const roles = S.world.staffRoles || {}, lock = locked();
    const help = { coach: 'Treinos mais eficazes e jovens a crescer mais depressa.', doctor: 'Lesões mais curtas e fisioterapia mais barata.', fitness: 'Recuperação física entre jornadas.', assistant: 'Melhor leitura do jogo: pequena ajuda ao rendimento.', psych: 'Moral do plantel mais estável.', scout: 'Mais relatórios de olheiro por jornada e mais baratos.' };
    return head('Staff técnico', 'Cada nível custa uma contratação e um salário por jornada.') + `<div class="cols">${Object.entries(roles).map(([k, r]) => {
      const lv = t.staff?.[k] || 0, cost = Math.round(r.fee * (1 + lv * 0.55));
      return panel(esc(r.label), `<p class="muted">${help[k] || ''}</p><dl class="kv"><dt>Nível</dt><dd>${'●'.repeat(lv)}<span class="dim">${'●'.repeat(3 - lv)}</span></dd><dt>Salário</dt><dd>${money(lv * r.wage)} / jornada</dd><dt>Próximo nível</dt><dd>${lv < 3 ? money(cost) : 'máximo'}</dd></dl><div class="row" style="margin-top:10px"><button class="btn small primary" data-act="staff" data-role="${k}" data-kind="hire" ${lv >= 3 || lock ? 'disabled' : ''}>Contratar</button><button class="btn small ghost" data-act="staff" data-role="${k}" data-kind="fire" ${lv <= 0 || lock ? 'disabled' : ''}>Dispensar</button></div>`);
    }).join('')}</div>`;
  }
});
actions.staff = el => run(() => post('staff', { role: el.dataset.role, kind: el.dataset.kind }), 'Staff atualizado.');

// ---------------------------------------------------------------- youth academy and scouting
let scoutQuery = '';
register('formacao', {
  label: 'Formação e olheiros', title: 'Formação e olheiros',
  render() {
    const t = myClub(), y = ext().youth; if (!t || !y) return empty('Escolhe um clube primeiro.');
    const lock = locked(), tab = sub('formacao', 'escola');
    let body;
    if (tab === 'escola') {
      const intake = (y.youth || []).map(p => `<div class="youth-card"><div class="row">${posChip(p)}<b>${esc(p.name)}</b></div><span class="muted">${p.age} anos · força ${p.skill}</span><span>${stars(p.potStars)}</span><div class="row"><button class="btn small primary" data-act="youth" data-v="promote" data-id="${p.id}" ${lock ? 'disabled' : ''}>Promover</button><button class="btn small ghost" data-act="youth" data-v="release" data-id="${p.id}" ${lock ? 'disabled' : ''}>Dispensar</button></div></div>`).join('');
      const young = t.players.filter(p => p.age <= 23).sort((a, b) => (b.pot || 0) - (a.pot || 0));
      body = `<div class="cols">${panel(`Escola de formação · nível ${y.academy}/3`, `<p class="muted">Melhor escola: mais jovens por época e mais hipóteses de aparecer um craque. Chega uma fornada nova no início de cada época.</p>${y.academyCost ? `<button class="btn" data-act="academy" ${lock ? 'disabled' : ''}>Melhorar para o nível ${y.academy + 1} · ${money(y.academyCost)}</button>` : '<p class="pos-v">Escola no nível máximo.</p>'}<h3 style="margin:16px 0 8px">Jovens desta época</h3>${intake ? `<div class="youth-grid">${intake}</div>` : '<p class="muted">Sem jovens à espera.</p>'}`)}
        ${panel('Jovens do plantel', young.length ? `<div class="table-wrap"><table><tbody>${young.map(p => `<tr><td>${playerCell(p, p.academy ? ' · da formação' : '')}</td><td>${posChip(p)}</td><td class="num">${p.skill} → ${p.pot ?? '?'}</td><td>${stars(p.potStars)}</td></tr>`).join('')}</tbody></table></div><p class="muted" style="padding:10px 14px">Crescem mais depressa se jogarem e se tiveres bons treinadores adjuntos.</p>` : empty('Sem jogadores até aos 23 anos.'), '', true)}</div>`;
    } else {
      const q = scoutQuery.toLowerCase();
      const pool = S.world.clubs.filter(c => c.id !== t.id).flatMap(c => c.players.map(p => ({ p, c }))).filter(({ p, c }) => !q || p.name.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)).sort((a, b) => (b.p.known ?? 0) - (a.p.known ?? 0) || b.p.skill - a.p.skill).slice(0, 60);
      body = `<div class="notice">Nesta jornada: <b>${y.used || 0} de ${y.quota}</b> relatórios usados · ${money(y.cost)} cada. Os jogadores da tua divisão vês com pouca margem de erro; os outros com muita. Com o relatório completo (●●●) vês os atributos e o potencial.</div>
        <form class="row" data-form="scout-search" style="margin-bottom:12px"><input name="q" value="${esc(scoutQuery)}" placeholder="Procurar jogador ou clube" aria-label="Procurar jogador ou clube" style="max-width:340px"><button class="btn">Procurar</button></form>` +
        panel('Observação', `<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Pos.</th><th>Clube</th><th class="num">Força</th><th>Conhecimento</th><th>Potencial</th><th></th></tr></thead><tbody>${pool.map(({ p, c }) => `<tr><td>${playerCell(p)}</td><td>${posChip(p)}</td><td>${esc(c.name)} <small class="muted">${c.div}.ª</small></td><td class="num">${esc(skillText(p))}</td><td>${knowDots(p.known ?? 0)}</td><td>${stars(p.potStars)}</td><td class="num">${(p.known ?? 0) < 3 ? `<button class="btn small" data-act="scout" data-id="${p.id}">Observar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`, '', true);
    }
    return head('Formação e olheiros', 'Descobre talento antes dos outros.') + tabs('formacao', [['escola', 'Escola de formação'], ['olheiros', 'Olheiros']], tab) + body;
  }
});
forms['scout-search'] = (f, d) => { scoutQuery = d.q || ''; emit('rerender'); };
actions.youth = el => run(() => post('youth', { action: el.dataset.v, id: el.dataset.id }), el.dataset.v === 'promote' ? 'Jovem promovido ao plantel principal.' : 'Jovem dispensado.');
actions.academy = () => run(() => post('academy', {}), 'Escola de formação melhorada.');
