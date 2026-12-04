/* RetroFoot '98 V13 · Funcionalidades da versão solo no multiplayer (interface).
   Taças, carreira e reputação, capitão/subcapitão, fisioterapia, anúncios de venda e extrato financeiro.
   Todas as ações são validadas e guardadas no servidor. */
'use strict';
const ext=()=>world?.ext||{};
const clubName=id=>world.clubs.find(c=>c.id===id)?.name||'?';
const seasonLabel=()=>`${world.season}/${String(world.season+1).slice(-2)}`;
function repBar(v){v=Math.max(0,Math.min(100,Math.round(v??55)));const col=v<25?'#e0564f':v<50?'#e8b04a':v<75?'#9fd34e':'#5fe08a';const label=v<19?'Em risco de despedimento':v<35?'Pressão da direção':v<60?'Estável':v<78?'Bem visto':'Cobiçado por outros clubes';return `<div class="rep-widget"><div class="rep-top"><span>Reputação</span><b>${v}/100</b></div><div class="rep-track"><i style="width:${v}%;background:${col}"></i></div><small>${label}</small></div>`;}

// ------------------------------------------------------------------ cups
function cupGame(g){const a=clubName(g.home),b=clubName(g.away),mine=[g.home,g.away].includes(myClub()?.id);const pen=g.pens?` <small class="muted">(${g.pens.home}–${g.pens.away} g.p.)</small>`:'';return `<div class="fixture ${mine?'my-fixture':''}"><strong class="${g.winner===g.home?'lime':''}">${esc(a)}</strong><span class="matchscore">${g.hg} : ${g.ag}${pen}</span><strong class="${g.winner===g.away?'lime':''}">${esc(b)}</strong></div>`;}
renderCups11=function(){
 const e=ext(),me=myClub()?.id;
 const blocks=(e.cups||[]).map(c=>{
  const alive=c.remaining.includes(me),entered=c.rounds.length?c.rounds[0].games.some(g=>[g.home,g.away].includes(me)):c.remaining.includes(me);
  const status=c.champion?`<div class="message"><b>🏆 Vencedor ${seasonLabel()}: ${esc(clubName(c.champion))}</b> · finalista: ${esc(clubName(c.runnerUp))}</div>`:`<div class="message warn"><b>Ronda atual: ${esc(c.stage)}</b><div class="muted">${c.remaining.length} equipas em prova · próximas rondas após as jornadas ${c.weeks.slice(c.rounds.length).join(', ')||'—'}</div>${me?`<div>${entered?(alive?'✅ O teu clube continua em prova.':'❌ O teu clube foi eliminado.'):'O teu clube não participa nesta taça.'}</div>`:''}</div>`;
  const draw=c.draw?`<h4>Sorteio · ${esc(c.draw.stage)}</h4>${c.draw.pairs.map(p=>`<div class="fixture ${[p.home,p.away].includes(me)?'my-fixture':''}"><strong>${esc(clubName(p.home))}</strong><span class="matchscore">VS</span><strong>${esc(clubName(p.away))}</strong></div>`).join('')}`:'';
  const rounds=[...c.rounds].reverse().map(r=>`<h4>${esc(r.stage)}</h4>${r.games.map(cupGame).join('')}`).join('');
  return panel11(`🏆 ${esc(c.name.toUpperCase())}`,`${status}<p class="helptext">${c.key==='nacional'?'Os 32 clubes, eliminatórias a uma mão.':'Clubes da 1.ª e 2.ª divisão, eliminatórias a uma mão.'} Em caso de empate há desempate por penáltis. Os jogos são em 2D ao vivo, como na liga, e há prémios em dinheiro por cada ronda.</p>${draw}${rounds||'<p class="muted">Ainda não começou.</p>'}`);
 }).join('');
 const hist=(e.cupHistory||[]).length?panel11('📜 VENCEDORES ANTERIORES',(e.cupHistory||[]).map(h=>`<div class="teamline">${esc(h.name)} ${h.season}/${String(h.season+1).slice(-2)} <b>${esc(clubName(h.champion))}</b></div>`).join('')):'';
 return `${head11('Taças','Taça Nacional e Taça da Liga, jogadas em 2D ao vivo no servidor.',e.cupQueue?.length?'PRÓXIMA RONDA: TAÇA':'')}<div class="section-grid"><div>${blocks}</div><div>${hist}</div></div>`;
};

// ------------------------------------------------------------------ career
renderCareer11=function(){
 const t=myClub(),c=ext().career;if(!t||!c)return noClub11();
 const offer=c.offer?(()=>{const o=world.clubs.find(x=>x.id===c.offer.clubId);return `<div class="message warn"><b>📨 Proposta do ${esc(o?.name)} (${o?.div}.ª Divisão)</b><p>Válida até à jornada ${c.offer.expires+1}. Se aceitares, passas a treinar este clube já na próxima jornada.</p><div class="buttonbar"><button class="primary" data-action="career-accept">Aceitar</button><button class="secondary" data-action="career-reject">Recusar</button></div></div>`})():'';
 const rate=c.played?Math.round(c.wins/c.played*100):0;
 const coaches=(ext().coaches||[]).map(x=>{const m=world.members.find(y=>y.userId===x.userId);return `<div class="teamline"><span>${esc(m?.name||'Treinador')} · ${esc(clubName(x.clubId))}</span><b>${x.rep}/100 · ${x.trophies} 🏆</b></div>`}).join('');
 return `${head11('A tua carreira de treinador','Os resultados mudam a tua reputação. Com boa reputação chegam propostas de clubes maiores; com má, a direção pode despedir-te.')}<div class="section-grid"><div>${panel11('⭐ REPUTAÇÃO E DIREÇÃO',`${repBar(c.rep)}${offer}<div class="metric-row"><div class="metric"><div class="metric-label">JOGOS</div><div class="metric-value">${c.played}</div><small>${c.wins} V · ${c.draws} E · ${c.losses} D</small></div><div class="metric"><div class="metric-label">APROVEITAMENTO</div><div class="metric-value">${rate}%</div><small>vitórias</small></div><div class="metric"><div class="metric-label">SÉRIE</div><div class="metric-value">${c.streak>0?'+'+c.streak:c.streak}</div><small>${c.streak>0?'vitórias seguidas':c.streak<0?'derrotas seguidas':'—'}</small></div></div><p class="helptext">Propostas: reputação de 78 ou mais, pelo menos 10 jogos e metade de vitórias. Despedimento: reputação de 18 ou menos (recomeças num clube da 4.ª Divisão). Subidas, títulos e taças dão reputação; descidas tiram.</p>`)}${panel11('🏆 TROFÉUS',(c.trophies||[]).map(x=>`<div class="teamline">🏆 <b>${esc(x)}</b></div>`).join('')||'<p class="muted">Ainda sem troféus.</p>')}</div><div>${panel11('📜 HISTÓRICO DA CARREIRA',(c.career||[]).map(x=>`<div class="feeditem"><time>${x.season}/${String(x.season+1).slice(-2)} · J${x.round}</time>${esc(x.text)}</div>`).join('')||'<p class="muted">A carreira começa agora.</p>')}${panel11('👥 TREINADORES DO MUNDO',coaches)}</div></div>`;
};

// ------------------------------------------------------------------ finances
renderFinances11=function(){
 const t=myClub();if(!t)return noClub11();const L=ext().ledger||[];
 const wages=t.players.reduce((v,p)=>v+(p.wage||0),0);
 const sum=k=>L.filter(x=>x.s===world.season&&(k>0?x.a>0:x.a<0)).reduce((v,x)=>v+x.a,0);
 return `${head11('Finanças','Extrato do clube: receitas, salários, transferências, prémios e despesas.')}<div class="metric-row"><div class="metric"><div class="metric-label">SALDO DISPONÍVEL</div><div class="metric-value">${format11(t.budget)}</div><small>contos</small></div><div class="metric"><div class="metric-label">SALÁRIOS DO PLANTEL</div><div class="metric-value">${format11(wages)}</div><small>por jornada</small></div><div class="metric"><div class="metric-label">RECEITAS DA ÉPOCA</div><div class="metric-value">${format11(sum(1))}</div><small>contos</small></div><div class="metric"><div class="metric-label">DESPESAS DA ÉPOCA</div><div class="metric-value">${format11(-sum(-1))}</div><small>contos</small></div></div>${panel11('💰 EXTRATO',`<div class="scroll-x"><table class="retro-table"><thead><tr><th>Época</th><th>Jornada</th><th>Movimento</th><th class="num">Valor</th></tr></thead><tbody>${L.map(x=>`<tr><td>${x.s}/${String(x.s+1).slice(-2)}</td><td>${x.j}</td><td>${esc(x.l)}</td><td class="num ${x.a>=0?'lime':'neg'}">${x.a>=0?'+':''}${format11(x.a)}</td></tr>`).join('')||'<tr><td colspan="4">Ainda sem movimentos. O extrato começa na próxima jornada.</td></tr>'}</tbody></table></div>`)}`;
};

// ------------------------------------------------------------------ matches (cup results too)
renderMatches11=function(){const lc=ext().lastCupResults;return `${head11('Jogos e resultados','Liga e taças, calculadas pelo motor de jogo 2D do servidor.')}${renderMatches()}${lc?panel11(`🏆 ${esc(lc.name.toUpperCase())} · ${esc(lc.stage.toUpperCase())}`,lc.games.map(cupGame).join('')):''}`;};

// ------------------------------------------------------------------ squad: captain + physio
const featOldSquad=renderSquad11;
renderSquad11=function(){
 const html=featOldSquad();const t=myClub();if(!t)return html;const e=ext(),lead=e.leadership||{},lock=myMember().ready;
 const opts=sel=>t.players.map(p=>`<option value="${esc(p.id)}" ${sel===p.id?'selected':''}>${esc(p.name)} · liderança ${lead[p.id]??'?'}/50</option>`).join('');
 const cap=`<p class="helptext">A liderança do capitão (ou do subcapitão, se o capitão não jogar) e a moral do clube dão um pequeno impulso à equipa nos jogos.</p><div class="formrow"><label>Capitão</label><select id="captainChoice" ${lock?'disabled':''}>${opts(t.captainId)}</select></div><div class="formrow"><label>Subcapitão</label><select id="viceChoice" ${lock?'disabled':''}>${opts(t.viceId)}</select></div><div class="buttonbar"><button class="secondary" data-action="save-captains" ${lock?'disabled':''}>Guardar capitães</button></div>`;
 const ph=e.physio||{},injured=t.players.filter(p=>p.injury>0);
 const physio=`<hr class="soft"><p class="helptext"><b>Fisioterapia</b>: recupera a condição física de todo o plantel (uma vez por jornada). Os médicos do staff baixam o custo e aceleram a recuperação.</p><button class="secondary" data-action="physio-team" ${ph.done||lock?'disabled':''}>${ph.done?'✓ Fisioterapia feita nesta jornada':'Fisioterapia do plantel · '+money(ph.cost||0)}</button>${injured.map(p=>`<div class="teamline"><span>🚑 ${esc(p.name)} · ${p.injury} jornada(s)</span><button class="mini-btn" data-action="physio-treat" data-id="${esc(p.id)}" ${lock?'disabled':''}>Tratar · ${money(ph.treat?.[p.id]||0)}</button></div>`).join('')}`;
 return html.replace(/<p class="notice">O servidor ainda não suporta nomear capitães;[^<]*<\/p>/,cap).replace('>Plano de treino personalizado</button>','>Plano de treino personalizado</button>'+physio);
};

// ------------------------------------------------------------------ market: sale listings
const featOldMarket=renderMarket11;
renderMarket11=function(){
 let html=featOldMarket();const t=myClub();if(!t)return html;const lock=myMember().ready;
 const start=html.indexOf('<section class="panel"><div class="panel-title">📢 OS TEUS JOGADORES À VENDA');
 if(start>=0){const end=html.indexOf('</section>',start)+'</section>'.length;
  const rows=[...t.players].sort((a,b)=>(b.listPrice?1:0)-(a.listPrice?1:0)||b.skill-a.skill).map(p=>`<div class="v11-sale-row"><div class="v11-sale-person">${pick11(p)}${face(p)}<div class="v11-sale-detail"><b>${esc(p.name)}</b><small>${p.listPrice?'📢 À VENDA · '+format11(p.listPrice):'Valor '+format11(Math.round(p.skill*p.skill*24))}</small></div></div>${p.listPrice?`<button class="mini-btn" data-action="unlist-player" data-id="${esc(p.id)}" ${lock?'disabled':''}>Retirar</button>`:`<button class="mini-btn" data-action="list-player" data-id="${esc(p.id)}" ${lock||p.loan?'disabled':''}>Vender</button>`}</div>`).join('');
  html=html.slice(0,start)+panel11('📢 OS TEUS JOGADORES À VENDA',`<p class="helptext">Põe jogadores à venda com o preço que quiseres. Os clubes da IA podem comprá-los no fim de cada jornada (quanto mais justo o preço, mais rápido). Os outros treinadores veem o anúncio e podem fazer propostas.</p><div class="v11-sale-list">${rows}</div>`)+html.slice(end);
 }
 // mark listed players of other clubs in the market table
 for(const c of world.clubs)for(const p of c.players)if(p.listPrice&&c.id!==t.id)html=html.replace(`data-action="make-offer" data-id="${p.id}"`,`data-action="make-offer" data-id="${p.id}" title="À venda por ${p.listPrice} contos"`).replace(`<b>${esc(p.name)}</b>${p.patch?' <span class="history-tag">P</span>':''}`,`<b>${esc(p.name)}</b> <span class="sale-tag">À VENDA · ${format11(p.listPrice)}</span>`);
 return html;
};

// ------------------------------------------------------------------ home: cup banner + job offer
const featOldHome=renderHome11;
renderHome11=function(){
 const html=featOldHome();const t=myClub();if(!t)return html;const e=ext();let banner='';
 if(e.cupQueue?.length){const c=(e.cups||[]).find(x=>x.key===e.cupQueue[0]);const tie=c?.draw?.pairs.find(p=>[p.home,p.away].includes(t.id));banner=`<div class="cup-banner">🏆 <b>Próxima ronda: ${esc(c?.name)} — ${esc(c?.draw?.stage||'')}</b><span>${tie?`${esc(clubName(tie.home))} vs ${esc(clubName(tie.away))}`:'O teu clube não joga nesta ronda; acompanha os resultados ao vivo.'}</span></div>`;}
 if(e.career?.offer)banner+=`<div class="cup-banner offer">📨 <b>Tens uma proposta de emprego do ${esc(clubName(e.career.offer.clubId))}</b><button class="mini-btn" data-action="switch-tab" data-tab="carreira">Ver em Carreira →</button></div>`;
 if(!banner)return html;const i=html.indexOf('<div class="metric-row">');return i<0?banner+html:html.slice(0,i)+banner+html.slice(i);
};

// ------------------------------------------------------------------ live: cup header + results
const featOldLive=renderLiveMatch;
renderLiveMatch=function(){const html=featOldLive();const m=liveOwn();const cup=world.live?.cupName;if(!cup)return html;return html.replace('⚽ PARTIDA 2D · MOTOR DE JOGO V13',`🏆 ${esc(cup.toUpperCase())} · ${esc((world.live.cupStage||'').toUpperCase())}${m?'':''}`).replace(/<p>\d\.ª Divisão · \d+\.ª jornada · /,'<p>Eliminatória · empate dá penáltis · ');};
matchResultsMarkup=function(){const games=world.live?.matches||[];const row=g=>{const a=world.clubs.find(c=>c.id===g.home),b=world.clubs.find(c=>c.id===g.away);const own=LIVE.view&&g.id===LIVE.matchId&&LIVE.shownScore&&g.phase!=='finished',sc=own?LIVE.shownScore:[g.hg,g.ag];return `<div class="live-result-row"><span>${esc(a.name)}</span><b>${sc[0]} : ${sc[1]}${g.pens?` <small>(${g.pens.home}-${g.pens.away} gp)</small>`:''}</b><span>${esc(b.name)}</span><small>${g.phase==='finished'?'FINAL':g.phase==='halftime'?'INT.':Math.max(1,g.minute)+"'"}</small></div>`};
 if(world.live?.cup)return `<div class="live-score-grid" id="liveResultsPanel"><div><h4 class="lime">${esc(world.live.cupName)} · ${esc(world.live.cupStage)}</h4>${games.map(row).join('')}</div></div>`;
 return `<div class="live-score-grid" id="liveResultsPanel">${[1,2,3,4].map(d=>`<div><h4 class="lime">${d}.ª DIVISÃO</h4>${games.filter(g=>g.division===d).map(row).join('')}</div>`).join('')}</div>`;};

// ------------------------------------------------------------------ actions
app.addEventListener('click',async e=>{const el=e.target.closest('[data-action]');if(!el||!world)return;const a=el.dataset.action;const post=(r,b)=>api('/worlds/'+world.id+'/'+r,'POST',b);
 try{
  if(a==='save-captains'){await post('captain',{captainId:document.getElementById('captainChoice').value,viceId:document.getElementById('viceChoice').value});toast('♛ Capitães guardados.');await refreshWorld();}
  else if(a==='physio-team'){const r=await post('physio',{kind:'team'});toast(`🏥 Fisioterapia feita: +${r.result.gain}% de condição física.`);await refreshWorld();}
  else if(a==='physio-treat'){const r=await post('physio',{kind:'treat',playerId:el.dataset.id});toast(r.result.injury?`🚑 Tratamento feito: faltam ${r.result.injury} jornada(s).`:'🚑 Jogador recuperado!');await refreshWorld();}
  else if(a==='list-player'){const p=myClub().players.find(x=>x.id===el.dataset.id);if(!p)return;const value=Math.round(p.skill*p.skill*24);showModal('📢 PÔR À VENDA',`<p><b>${esc(p.name)}</b> · força ${p.skill} · valor de referência ${money(value)}</p><form id="listForm" data-id="${esc(p.id)}"><div class="formrow"><label>Preço pedido (contos)</label><input name="price" type="number" min="50" step="50" value="${Math.round(value*1.1/50)*50}" required></div><p class="helptext">Até ~15% acima do valor, a IA compra com facilidade. Mais caro, demora mais (ou nunca vende).</p><div class="buttonbar"><button class="primary" type="submit">Publicar anúncio</button></div></form>`);}
  else if(a==='unlist-player'){await post('listing',{playerId:el.dataset.id,price:0});toast('Anúncio retirado.');await refreshWorld();}
  else if(a==='career-accept'){await post('career',{action:'accept'});toast('✍ Novo clube! Boa sorte.');await refreshWorld();}
  else if(a==='career-reject'){await post('career',{action:'reject'});toast('Proposta recusada.');await refreshWorld();}
 }catch(err){toast('⚠ '+err.message);}
});
document.addEventListener('submit',async e=>{if(e.target.id!=='listForm')return;e.preventDefault();try{await api('/worlds/'+world.id+'/listing','POST',{playerId:e.target.dataset.id,price:Number(new FormData(e.target).get('price'))});closeModal();toast('📢 Jogador posto à venda.');await refreshWorld();}catch(err){toast('⚠ '+err.message);}},true);
