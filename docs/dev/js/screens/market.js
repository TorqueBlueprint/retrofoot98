/* Ecrãs do mercado: procurar jogadores e fazer propostas, negociações, agentes livres, leilões e cláusulas, vender. */
import { S, esc, num, money, POS, actions, forms, changes, emit, myClub, club, clubName, ext, locked, posChip, skillText, knowDots, stars, valueOf, findPlayer, modal, closeModal, run, post, toast, confirmBox, promptBox, DIV_CAP } from '../core.js?v=my0vwz6e';
import { register, panel, head, tabs, empty } from './registry.js?v=my0vwz6e';
import { playerCell } from './club.js?v=my0vwz6e';

const F = S.drafts.marketFilter = { q: '', pos: '', min: '', max: '', div: '', sort: 'skill', page: 0, onlyListed: false, fit: true };
const windowNote = () => { const w = ext().market?.window; return w ? `<div class="notice ${w.open ? 'turf' : 'red'}">${esc(w.text)}</div>` : ''; };
const pendingFor = t => (S.world.offers || []).filter(o => o.status === 'pending' && (o.turn === 'buyer' ? o.buyerId : o.sellerId) === t.id);

// ---------------------------------------------------------------- search
register('mercado', {
  label: 'Procurar jogadores', title: 'Mercado',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const mk = ext().market || {};
    let list = S.world.clubs.filter(c => c.id !== t.id).flatMap(c => c.players.map(p => ({ p, c })));
    const q = F.q.toLowerCase();
    list = list.filter(({ p, c }) => (!q || p.name.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)) && (!F.pos || p.pos === F.pos) && (!F.min || p.skill >= +F.min) && (!F.max || p.skill <= +F.max) && (!F.div || c.div === +F.div) && (!F.onlyListed || p.listPrice) && (!F.fit || (!p.refuses && !p.blocked)) && !p.loan);
    const sorters = { skill: (a, b) => b.p.skill - a.p.skill, value: (a, b) => valueOf(a.p) - valueOf(b.p), age: (a, b) => a.p.age - b.p.age, ask: (a, b) => (a.p.ask || a.p.listPrice || valueOf(a.p)) - (b.p.ask || b.p.listPrice || valueOf(b.p)) };
    list.sort(sorters[F.sort] || sorters.skill);
    const per = 25, pages = Math.max(1, Math.ceil(list.length / per)); F.page = Math.min(F.page, pages - 1);
    const rows = list.slice(F.page * per, F.page * per + per).map(({ p, c }) => {
      const price = p.listPrice ? `<span class="tag amber">à venda ${num(p.listPrice)}</span>` : p.ask ? num(p.ask) : '<span class="muted">negociar</span>';
      const warn = p.refuses ? `<span class="tag red" title="${esc(p.refuses)}">não vem</span>` : p.blocked ? `<span class="tag" title="${esc(p.blocked)}">intransferível</span>` : '';
      return `<tr><td>${playerCell(p)}</td><td>${posChip(p)}</td><td><span class="row">${esc(c.name)} <small class="muted">${c.div}.ª</small></span></td><td class="num"><b>${esc(skillText(p))}</b> ${knowDots(p.known ?? 0)}</td><td class="num">${num(valueOf(p))}</td><td class="num">${price}</td><td class="num">${p.wageAsk ? num(p.wageAsk) : '—'}</td><td class="num">${warn || `<button class="btn small primary" data-act="offer" data-id="${p.id}">Proposta</button>`}</td></tr>`;
    }).join('');
    return head('Procurar jogadores', `Força, valor e salário são estimativas dos teus olheiros. O teto da tua divisão é força ${DIV_CAP[t.div]}.`, `<span class="muted">Massa salarial ${num(mk.wageBill)} de ${num(mk.wageCap)}</span>`) + windowNote() +
      `<form class="filters" data-form="mfilter"><label class="field"><span>Nome ou clube</span><input name="q" value="${esc(F.q)}"></label>
        <label class="field"><span>Posição</span><select name="pos"><option value="">Todas</option>${Object.entries(POS).map(([k, v]) => `<option value="${k}" ${F.pos === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="field"><span>Força mín.</span><input name="min" type="number" min="1" max="50" value="${esc(F.min)}"></label>
        <label class="field"><span>Força máx.</span><input name="max" type="number" min="1" max="50" value="${esc(F.max)}"></label>
        <label class="field"><span>Ordenar</span><select name="sort">${[['skill', 'Força'], ['value', 'Valor mais baixo'], ['ask', 'Preço mais baixo'], ['age', 'Mais novos']].map(([k, l]) => `<option value="${k}" ${F.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <button class="btn">Procurar</button>
        <div class="row" style="grid-column:1/-1;gap:18px"><label class="check"><input type="checkbox" name="fit" ${F.fit ? 'checked' : ''}> Só quem aceita vir e está à venda para mim</label><label class="check"><input type="checkbox" name="onlyListed" ${F.onlyListed ? 'checked' : ''}> Só jogadores com anúncio de venda</label></div></form>` +
      panel(`${num(list.length)} jogadores`, list.length ? `<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Pos.</th><th>Clube</th><th class="num">Força</th><th class="num">Valor</th><th class="num">Pedem</th><th class="num">Salário</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('Nenhum jogador com estes filtros.'),
        `<button class="btn small ghost" data-act="mpage" data-d="-1" ${F.page === 0 ? 'disabled' : ''}>Anterior</button><span class="muted">${F.page + 1} / ${pages}</span><button class="btn small ghost" data-act="mpage" data-d="1" ${F.page >= pages - 1 ? 'disabled' : ''}>Seguinte</button>`, true);
  }
});
forms.mfilter = (f, d) => { Object.assign(F, { q: d.q || '', pos: d.pos || '', min: d.min || '', max: d.max || '', sort: d.sort || 'skill', onlyListed: !!d.onlyListed, fit: !!d.fit, page: 0 }); emit('rerender'); };
actions.mpage = el => { F.page = Math.max(0, F.page + Number(el.dataset.d)); emit('rerender'); };

// ---------------------------------------------------------------- offer dialog
actions.offer = el => offerDialog(el.dataset.id);
function offerDialog(pid, kind = 'buy') {
  const f = findPlayer(pid), t = myClub(); if (!f || !t) return;
  const { p, c } = f;
  const value = valueOf(p), ask = p.listPrice || p.ask || value;
  const human = S.world.members.some(m => m.clubId === c.id);
  const buy = kind === 'buy';
  modal('Proposta por ' + p.name, `<div class="row">${posChip(p)}<b>${esc(p.name)}</b><span class="muted">${p.age} anos · ${esc(c.name)} (${c.div}.ª) · força ${esc(skillText(p))}</span></div>
    <div class="price-hint"><div><small>Valor de mercado</small><b>${money(value)}</b></div><div><small>${human ? (p.listPrice ? 'Preço pedido' : 'Mínimo entre treinadores') : 'O clube pede cerca de'}</small><b>${money(human ? (p.listPrice || Math.round(value / 2)) : ask)}</b></div><div><small>Salário que vai pedir</small><b>${money(p.wageAsk)}</b></div></div>
    ${p.refuses ? `<p class="notice red">${esc(p.refuses)}</p>` : ''}${p.blocked ? `<p class="notice">${esc(p.blocked)}</p>` : ''}
    <div class="seg" style="margin-bottom:12px"><button class="${buy ? 'on' : ''}" data-act="offer-kind" data-id="${pid}" data-kind="buy">Compra</button><button class="${!buy ? 'on' : ''}" data-act="offer-kind" data-id="${pid}" data-kind="loan">Empréstimo</button></div>
    <form class="stack" data-form="offer" data-id="${pid}" data-kind="${kind}">
    ${buy ? `<label class="field"><span>Valor total (contos)</span><input name="amount" type="number" min="1" required value="${Math.round((human ? Math.max(value * 0.6, p.listPrice || 0) : ask * 0.9) / 50) * 50}"></label>
      <div class="fields"><label class="field"><span>Parte a pagar daqui a 3 jornadas</span><input name="installments" type="number" min="0" value="0"></label><label class="field"><span>% de uma venda futura para o vendedor</span><select name="sellOn">${[0, 5, 10, 15, 20, 25].map(v => `<option value="${v}">${v}%</option>`).join('')}</select></label></div>
      <p class="muted">Os clubes da IA respondem logo. Se ficares muito abaixo do que pedem, perdem a paciência ao fim de algumas contrapropostas.</p>`
      : `<div class="fields"><label class="field"><span>Taxa de empréstimo (contos)</span><input name="amount" type="number" min="1" required value="${Math.max(50, Math.round(value * 0.04 / 50) * 50)}"></label><label class="field"><span>Duração</span><select name="duration">${[4, 8, 12, 24].map(v => `<option value="${v}" ${v === 8 ? 'selected' : ''}>${v} jornadas</option>`).join('')}</select></label></div>
      <div class="fields"><label class="field"><span>Salário pago pelo teu clube</span><select name="wageShare">${[25, 50, 75, 100].map(v => `<option value="${v}" ${v === 75 ? 'selected' : ''}>${v}%</option>`).join('')}</select></label><label class="field"><span>Opção de compra no fim (0 = sem opção)</span><input name="option" type="number" min="0" value="0"></label></div>
      <p class="muted">Os clubes da IA não emprestam titulares.</p>`}
    <div class="row end"><button type="button" class="btn ghost" data-act="close-modal">Cancelar</button><button class="btn primary" ${locked() ? 'disabled' : ''}>Enviar proposta</button></div></form>`);
}
actions['offer-kind'] = el => offerDialog(el.dataset.id, el.dataset.kind);
actions['close-modal'] = () => closeModal();
forms.offer = async (f, d) => {
  const r = await run(() => post('offers', { ...d, playerId: f.dataset.id, kind: f.dataset.kind }));
  if (!r) return;
  closeModal();
  const o = r.offer;
  if (o.status === 'completed') toast(`Negócio fechado! ${o.playerName} é teu.`);
  else if (o.status === 'rejected') toast(`Recusado: ${o.note || 'proposta insuficiente.'}`, 'err');
  else if (o.turn === 'buyer') toast(`Contraproposta: ${o.note || ''} Vê em Negociações.`);
  else toast('Proposta enviada. O outro treinador vai responder.');
};

// ---------------------------------------------------------------- negotiations
register('negociacoes', {
  label: 'Negociações', title: 'Negociações',
  badge: () => { const t = myClub(); return t ? pendingFor(t).length || '' : ''; },
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const lock = locked();
    const card = o => {
      const buying = o.buyerId === t.id, myTurn = o.status === 'pending' && (o.turn === 'buyer' ? o.buyerId : o.sellerId) === t.id;
      const status = { pending: myTurn ? '<span class="tag amber">a tua vez</span>' : '<span class="tag">à espera</span>', completed: '<span class="tag turf">concluída</span>', rejected: '<span class="tag red">recusada</span>', expired: '<span class="tag">expirou</span>' }[o.status] || '';
      return `<div class="offer-card"><div class="row between"><h4>${esc(o.playerName)} · ${o.kind === 'buy' ? 'compra' : 'empréstimo'}</h4>${status}</div>
        <p class="meta">${buying ? `Compras ao ${esc(clubName(o.sellerId))}` : `O ${esc(clubName(o.buyerId))} quer ${o.kind === 'loan' ? 'o empréstimo de' : 'comprar'}`}${o.ai ? ' (clube da IA)' : ''}</p>
        <p><b>${money(o.amount)}</b>${o.kind === 'buy' ? (o.installments ? ` · ${money(o.installments)} daqui a 3 jornadas` : '') + (o.sellOn ? ` · ${o.sellOn}% de venda futura` : '') : ` · ${o.duration} jornadas · ${o.wageShare}% do salário${o.option ? ` · opção de compra ${money(o.option)}` : ''}`}</p>
        ${o.note ? `<p class="note">${esc(o.note)}</p>` : ''}
        ${myTurn ? `<div class="row"><button class="btn small primary" data-act="respond" data-id="${o.id}" data-v="accept" ${lock ? 'disabled' : ''}>Aceitar</button><button class="btn small" data-act="respond" data-id="${o.id}" data-v="counter" ${lock ? 'disabled' : ''}>Contraproposta</button><button class="btn small ghost" data-act="respond" data-id="${o.id}" data-v="reject" ${lock ? 'disabled' : ''}>Recusar</button></div>` : ''}</div>`;
    };
    const offers = S.world.offers || [];
    const open = offers.filter(o => o.status === 'pending'), done = offers.filter(o => o.status !== 'pending').slice(0, 15);
    const loans = (S.world.loans || []).filter(l => l.ownerId === t.id || l.borrowerId === t.id);
    return head('Negociações', 'Propostas que fizeste e que recebeste. Quando é a tua vez, aceita, recusa ou faz uma contraproposta.') + windowNote() +
      `<div class="cols"><div>${panel('Em curso', open.length ? open.map(card).join('') : empty('Sem negociações em curso.', '<p>Procura reforços no mercado.</p>'))}${panel('Empréstimos', loans.length ? loans.map(l => { const b = club(l.borrowerId), p = b?.players.find(x => x.id === l.playerId); return `<div class="offer-card"><h4>${esc(p?.name || 'Jogador')}</h4><p class="meta">${esc(clubName(l.ownerId))} → ${esc(b?.name)} · faltam ${l.dueAt - S.world.roundsPlayed} jornada(s)</p>${l.borrowerId === t.id && l.option ? `<button class="btn small" data-act="loan-buy" data-id="${l.id}" ${lock ? 'disabled' : ''}>Exercer opção de compra · ${money(l.option)}</button>` : ''}</div>`; }).join('') : empty('Sem empréstimos.'))}</div>
       <div>${panel('Terminadas', done.length ? done.map(card).join('') : empty('Ainda nada terminou.'))}</div></div>`;
  }
});
actions.respond = async el => {
  const body = { offerId: el.dataset.id, decision: el.dataset.v };
  if (body.decision === 'counter') { const o = S.world.offers.find(x => x.id === body.offerId); const v = await promptBox('Contraproposta', 'Novo valor em contos', o?.amount); if (v === null) return; body.amount = Number(v); }
  if (body.decision === 'accept' && !await confirmBox('Aceitar proposta', 'Confirmas o negócio?', 'Aceitar')) return;
  run(() => post('respond', body), { accept: 'Negócio fechado.', counter: 'Contraproposta enviada.', reject: 'Proposta recusada.' }[body.decision]);
};
actions['loan-buy'] = async el => { if (await confirmBox('Opção de compra', 'Comprar o jogador emprestado pelo valor combinado?', 'Comprar')) run(() => post('loan-buy', { loanId: el.dataset.id }), 'Opção de compra exercida.'); };

// ---------------------------------------------------------------- free agents
register('livres', {
  label: 'Agentes livres', title: 'Agentes livres',
  render() {
    const t = myClub(), mk = ext().market; if (!t || !mk) return empty('Escolhe um clube primeiro.');
    const lock = locked();
    const rows = mk.freeAgents.map(p => `<tr><td><span class="player"><span><b>${esc(p.name)}</b><small>${p.age} anos</small></span></span></td><td>${posChip(p)}</td><td class="num"><b>${p.skill}</b></td><td class="num">${num(p.ask)}</td><td class="num">${num(p.ask * 6)}</td><td class="num">${p.overCap ? '<span class="tag red">acima do teto</span>' : `<button class="btn small primary" data-act="sign-free" data-id="${p.id}" ${lock || p.tries >= 3 ? 'disabled' : ''}>Contratar</button>`}</td></tr>`).join('');
    return head('Agentes livres', 'Jogadores sem clube. Contratas a qualquer altura da época, sem pagar transferência: só o prémio de assinatura (6 salários) e o salário. O que pedem baixa a cada jornada sem clube.') +
      panel(`${mk.freeAgents.length} jogadores sem clube`, mk.freeAgents.length ? `<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Pos.</th><th class="num">Força</th><th class="num">Salário pedido</th><th class="num">Prémio de assinatura</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('Não há agentes livres agora.', 'No fim de cada época aparecem mais.'), '', true);
  }
});
actions['sign-free'] = async el => {
  const p = ext().market.freeAgents.find(x => x.id === el.dataset.id);
  const v = await promptBox('Contratar ' + p.name, `Salário por jornada (pede cerca de ${num(p.ask)})`, p.ask, 'Propor contrato');
  if (v === null) return;
  const r = await run(() => post('free-agent', { playerId: p.id, wage: Number(v) }));
  if (r) toast(r.result.ok ? `${p.name} assinou contrato!` : `Recusou. Pede pelo menos ${num(r.result.ask)}.`, r.result.ok ? '' : 'err');
};

// ---------------------------------------------------------------- auctions and release clauses
register('leiloes', {
  label: 'Leilões e cláusulas', title: 'Leilões e cláusulas',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const x = ext(), now = S.world.roundsPlayed, lock = locked();
    const open = (x.auctions || []).filter(a => a.status === 'open');
    const rows = open.map(a => {
      const mine = a.sellerId === t.id, leading = a.bidderId === t.id;
      return `<tr class="${leading ? 'mine' : ''}"><td><b>${esc(a.playerName)}</b><br><small class="muted">${a.age} anos · força ${a.skill}</small></td><td>${posChip({ pos: a.pos })}</td><td>${esc(clubName(a.sellerId))}</td><td class="num">${a.bid ? `<b>${num(a.bid)}</b><br><small class="muted">${esc(clubName(a.bidderId))}${leading ? ' (tu)' : ''}</small>` : `base ${num(a.start)}`}${a.reserveMet === false ? '<br><span class="tag" title="O vendedor só entrega o jogador acima de um preço mínimo que não revela">abaixo da reserva</span>' : a.reserveMet ? '<br><span class="tag turf">reserva atingida</span>' : ''}</td><td>${a.endsAt <= now ? 'a fechar' : `${a.endsAt - now} jornada(s)`}</td><td class="num">${mine ? (a.bidderId ? '<span class="muted">já tem licitações</span>' : `<button class="btn small ghost" data-act="auction-cancel" data-id="${a.id}">Cancelar</button>`) : `<form class="row end" data-form="bid" data-id="${a.id}"><input name="amount" type="number" min="${a.minNext}" step="50" value="${a.minNext}" style="width:110px" aria-label="Licitação por ${esc(a.playerName)}, em contos"><button class="btn small primary">Licitar</button></form>`}</td></tr>`;
    }).join('');
    const tab = S.params.leiloes || 'leiloes';
    if (tab === 'clausulas') {
      const cl = x.clauses || {};
      return head('Leilões e cláusulas') + tabs('leiloes', [['leiloes', 'Leilões'], ['clausulas', 'As tuas cláusulas']], tab) +
        `<p class="muted">Qualquer clube pode pagar a cláusula de rescisão e levar o jogador na hora (uma por jornada, só com o mercado aberto). Cláusula alta protege mais, mas o jogador ganha mais 25%. Cláusula baixa poupa 10% do salário, mas fica fácil de levar.</p>` +
        panel('Cláusulas do plantel', `<div class="table-wrap"><table><thead><tr><th>Jogador</th><th class="num">Força</th><th class="num">Salário</th><th>Cláusula</th><th class="num">Valor</th></tr></thead><tbody>${[...t.players].sort((a, b) => b.skill - a.skill).map(p => `<tr><td>${playerCell(p)}</td><td class="num">${p.skill}</td><td class="num">${num(p.wage)}</td><td><select data-change="clause" data-id="${p.id}" ${lock ? 'disabled' : ''}>${['Baixa', 'Normal', 'Alta'].map(v => `<option ${(p.clauseLevel || 'Normal') === v ? 'selected' : ''}>${v}</option>`).join('')}</select></td><td class="num">${num(cl[p.id]?.v)}</td></tr>`).join('')}</tbody></table></div>`, '', true);
    }
    return head('Leilões e cláusulas', 'Disputa jogadores com os outros treinadores e com a IA. Quem estiver a ganhar quando o prazo acabar leva o jogador. Os clubes da IA têm um preço de reserva (perto do valor do jogador): abaixo dele não vendem. Uma licitação na última jornada prolonga o leilão.') + tabs('leiloes', [['leiloes', 'Leilões'], ['clausulas', 'As tuas cláusulas']], tab) + windowNote() +
      panel(`${open.length} leilões abertos`, open.length ? `<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Pos.</th><th>Vendedor</th><th class="num">Licitação</th><th>Prazo</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('Sem leilões abertos.', 'Os clubes da IA abrem leilões durante as janelas.'), '', true) +
      panel('Leiloar um jogador teu', `<form class="fields" data-form="auction-new"><label class="field"><span>Jogador</span><select name="playerId" ${lock ? 'disabled' : ''}>${[...t.players].sort((a, b) => b.skill - a.skill).map(p => `<option value="${p.id}">${esc(p.name)} · ${p.pos} · ${p.skill} · vale ${num(valueOf(p))}</option>`).join('')}</select></label><label class="field"><span>Base (contos)</span><input name="start" type="number" min="100" step="50" value="1000" ${lock ? 'disabled' : ''}></label><label class="field"><span>Duração</span><select name="rounds" ${lock ? 'disabled' : ''}><option value="1">1 jornada</option><option value="2" selected>2 jornadas</option><option value="3">3 jornadas</option></select></label><button class="btn primary" style="align-self:end" ${lock ? 'disabled' : ''}>Abrir leilão</button></form>`);
  }
});
forms.bid = (f, d) => run(() => post('auction', { action: 'bid', auctionId: f.dataset.id, amount: Number(d.amount) }), 'Licitação feita.');
forms['auction-new'] = (f, d) => run(() => post('auction', { action: 'create', playerId: d.playerId, start: Number(d.start), rounds: Number(d.rounds) }), 'Leilão aberto.');
actions['auction-cancel'] = el => run(() => post('auction', { action: 'cancel', auctionId: el.dataset.id }), 'Leilão cancelado.');
changes.clause = el => run(() => post('clause', { action: 'set', playerId: el.dataset.id, level: el.value }), 'Cláusula atualizada.');
actions['pay-clause'] = async el => {
  const v = ext().clauses?.[el.dataset.id], f = findPlayer(el.dataset.id);
  if (await confirmBox('Pagar cláusula', `Pagar ${v?.approx ? 'cerca de ' : ''}<b>${money(v?.v)}</b> e levar ${esc(f?.p.name)} já?`, 'Pagar')) run(() => post('clause', { action: 'pay', playerId: el.dataset.id }), r => `${f?.p.name} é teu! Pagaste ${money(r.result.amount)}.`);
};

// ---------------------------------------------------------------- selling
register('vender', {
  label: 'Vender jogadores', title: 'Vender jogadores',
  render() {
    const t = myClub(); if (!t) return empty('Escolhe um clube primeiro.');
    const lock = locked(), cl = ext().clauses || {};
    const rows = [...t.players].sort((a, b) => (b.listPrice ? 1 : 0) - (a.listPrice ? 1 : 0) || b.skill - a.skill).map(p => `<tr><td>${playerCell(p)}</td><td>${posChip(p)}</td><td class="num">${p.skill}</td><td class="num">${num(valueOf(p))}</td><td class="num">${p.aiMax ? num(p.aiMax) : '—'}${p.aiWhy ? `<br><span class="tag" title="${p.aiWhy === 'paid' ? 'Comprado há menos de uma época: os clubes da IA sabem quanto pagaste e não dão mais do que isso + 10%' : 'Veio a custo zero: os clubes da IA pagam pouco por ele nas primeiras épocas'}">${p.aiWhy === 'paid' ? 'comprado há pouco' : 'custo zero'}</span>` : ''}</td><td class="num">${num(cl[p.id]?.v)}</td><td class="num">${p.listPrice ? `<span class="tag ${p.aiMax && p.listPrice > p.aiMax ? 'red' : 'amber'}" ${p.aiMax && p.listPrice > p.aiMax ? 'title="Acima do que a IA paga: só outro treinador o compra"' : ''}>à venda ${num(p.listPrice)}</span>` : ''}</td><td class="num">${p.listPrice ? `<button class="btn small ghost" data-act="unlist" data-id="${p.id}" ${lock ? 'disabled' : ''}>Retirar</button>` : `<button class="btn small" data-act="list" data-id="${p.id}" ${lock || p.loan ? 'disabled' : ''}>Pôr à venda</button>`}</td></tr>`).join('');
    return head('Vender jogadores', `Os clubes da IA compram jogadores à venda durante as janelas (quanto mais justo o preço, mais depressa; nunca pagam mais do que a coluna <b>A IA paga até</b>). Um jogador comprado há menos de uma época, ou que veio a custo zero, vale menos para eles. Os outros treinadores também veem o anúncio. Em cada venda pagas uma taxa de ${Math.round((ext().market?.taxRate || 0.05) * 100)}%.`) + windowNote() +
      panel('O teu plantel', `<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Pos.</th><th class="num">Força</th><th class="num">Valor</th><th class="num">A IA paga até</th><th class="num">Cláusula</th><th></th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`, '', true);
  }
});
actions.list = async el => {
  const p = myClub().players.find(x => x.id === el.dataset.id), value = valueOf(p);
  const v = await promptBox('Pôr à venda', `Preço pedido (vale ${num(value)}; os clubes da IA pagam no máximo ${num(p.aiMax || value)})`, Math.round(Math.min(value, p.aiMax || value) * 0.97 / 50) * 50, 'Publicar anúncio');
  if (v !== null) run(() => post('listing', { playerId: p.id, price: Number(v) }), `${p.name} está à venda.`);
};
actions.unlist = el => run(() => post('listing', { playerId: el.dataset.id, price: 0 }), 'Anúncio retirado.');
