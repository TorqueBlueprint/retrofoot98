/* RetroFoot '98 V13 · Jogo ao vivo estilo CM 03/04.
   O servidor simula a partida (22 jogadores + bola). Este ficheiro mostra o campo 2D com as posições
   reais (public/match2d.js), o relato, as estatísticas e os comandos do treinador.
   O formulário e o campo não são recriados a cada atualização: só quando muda a fase ou o onze. */
'use strict';
const CLUB_PALETTE=[['#f2f2f2','#1d1d1d'],['#d8343b','#ffffff'],['#1f5fbf','#ffffff'],['#2f9a4b','#ffffff'],['#f4c430','#1a1a1a'],['#7a2f8f','#ffffff'],['#e87a1e','#1a1a1a'],['#111111','#f2f2f2'],['#7fc6ef','#0b2f4a'],['#8c1d2c','#f2d16b'],['#0c6b58','#f2f2f2'],['#f07fb2','#2a0f1d']];
function clubHash(name){let n=2166136261;for(const c of name)n=Math.imul(n^c.charCodeAt(0),16777619);return n>>>0;}
function clubColors(t){return CLUB_PALETTE[clubHash(t?.name||'')%CLUB_PALETTE.length];}
function colorDistance(a,b){const p=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));const x=p(a),y=p(b);return Math.hypot(x[0]-y[0],x[1]-y[1],x[2]-y[2]);}
function matchColors(home,away){const h=clubColors(home);let a=clubColors(away);let k=1;while(colorDistance(a[0],h[0])<120&&k<CLUB_PALETTE.length){a=CLUB_PALETTE[(clubHash(away?.name||'')+k)%CLUB_PALETTE.length];k++;}return {home:h,away:a};}
function crestHTML(t,colors){const code=(t?.name||'FC').split(/\s+/).map(x=>x[0]).slice(0,3).join('').toUpperCase();return `<span class="rf-crest" style="--kit-a:${colors[0]};--kit-b:${colors[1]}" title="${esc(t?.name)}"><span>${esc(code)}</span></span>`;}
const liveTypes={goal:'⚽',penalty:'⚽','penalty-award':'🎯','penalty-miss':'❌',card:'🟨',red:'🟥',injury:'🚑',sub:'🔄',tactics:'♟',shot:'🥅',whistle:'📣',offside:'🚩',play:'⚡',pass:'↗'};
const LIVE={shownTick:0,view:null,matchId:null,since:0,timer:null,inFlight:false,shownClock:0,shownScore:null,lastEventsKey:''};

function matchClockLabel(m){return m.phase==='halftime'?'45′ · INTERVALO':m.phase==='injury'?`${m.minute}′ · ASSISTÊNCIA`:m.phase==='finished'?'90′ · FINAL':`${Math.max(1,m.minute)}′ · AO VIVO`;}
function shownMinute(){return LIVE.view?RF2D.minuteFromClock(LIVE.shownClock):0;}
function matchStatsMarkup(m){return `<div class="match-stat-board" id="liveStatsPanel">${statBarRow('Posse',m.possession.home,m.possession.away,'%')}${statBarRow('Remates',m.shots.home,m.shots.away)}${statBarRow('À baliza',m.shotsOnTarget?.home||0,m.shotsOnTarget?.away||0)}${statBarRow('xG',m.xg?.home||0,m.xg?.away||0,'xg')}${statBarRow('Passes certos',m.accuratePasses?.home||0,m.accuratePasses?.away||0)}${statBarRow('Cantos',m.corners?.home||0,m.corners?.away||0)}${statBarRow('Faltas',m.fouls?.home||0,m.fouls?.away||0)}${statBarRow('Foras de jogo',m.offsides?.home||0,m.offsides?.away||0)}</div>`;}
function visibleEvents(m){
 // The pitch is shown ~1 s behind the server: each event carries the engine tick and only appears
 // when the 2D playback reaches that exact moment (no goal before the shot).
 if(m.phase==='finished'||!LIVE.view||LIVE.matchId!==m.id)return m.events;
 return m.events.filter(e=>e.tick===undefined?e.minute<=shownMinute():e.tick<=LIVE.shownTick||e.type==='sub'||e.type==='tactics');
}
function matchEventsMarkup(m){return `<div class="live-events" id="liveEventsPanel">${visibleEvents(m).filter(e=>!e.quiet||e.type==='offside').slice(-18).reverse().map(e=>`<div class="live-event ${e.type==='goal'?'is-goal':''}"><b class="lime">${e.minute}'</b><span class="event-mark">${liveTypes[e.type]||'•'}</span><span>${esc(e.text)}</span></div>`).join('')}</div>`;}
function matchResultsMarkup(){const games=world.live?.matches||[];return `<div class="live-score-grid" id="liveResultsPanel">${[1,2,3,4].map(d=>`<div><h4 class="lime">${d}.ª DIVISÃO</h4>${games.filter(g=>g.division===d).map(g=>{const a=world.clubs.find(c=>c.id===g.home),b=world.clubs.find(c=>c.id===g.away);const own=LIVE.view&&g.id===LIVE.matchId&&LIVE.shownScore&&g.phase!=='finished',sc=own?LIVE.shownScore:[g.hg,g.ag];return `<div class="live-result-row"><span>${esc(a.name)}</span><b>${sc[0]} : ${sc[1]}</b><span>${esc(b.name)}</span><small>${g.phase==='finished'?'FINAL':g.phase==='halftime'?'INT.':Math.max(1,g.minute)+"'"}</small></div>`}).join('')}</div>`).join('')}</div>`;}
function conditionTag(m,p){const c=m.condition?.[p.id];if(c===undefined)return '';return ` · ${c}%`;}
function liveSubOptions(m,side){
 const club=world.clubs.find(c=>c.id===m[side]),ids=m.lineups[side],off=new Set(m.sentOff||[]),used=new Set(m.subbedOut||[]);
 const playing=ids.map(id=>club.players.find(p=>p.id===id)).filter(p=>p&&!off.has(p.id));
 const urgent=playing.find(p=>m.phase==='injury'&&m.injured.includes(p.id));
 const tired=[...playing].filter(p=>p.pos!=='G').sort((a,b)=>(m.condition?.[a.id]??100)-(m.condition?.[b.id]??100))[0];
 const chosen=urgent||tired||playing[0];
 const bench=club.players.filter(p=>!ids.includes(p.id)&&!used.has(p.id)&&!(p.injury>0)&&p.pos===chosen?.pos);
 return `<div class="formrow two"><label class="field"><span class="label">Jogador a sair (condição)</span><select id="liveOut">${playing.map(p=>`<option value="${esc(p.id)}" ${chosen?.id===p.id?'selected':''}>${esc(p.name)} · ${p.pos} · ${p.skill}${conditionTag(m,p)}${m.injured.includes(p.id)?' · lesionado':''}</option>`).join('')}</select></label><label class="field"><span class="label">Suplente</span><select id="liveIn">${bench.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${p.pos} · ${p.skill}</option>`).join('')}</select></label></div><button class="btn secondary small" data-action="live-sub" ${!bench.length?'disabled':''}>↔ Confirmar substituição (${m.substitutions[side]}/3)</button><p class="subtitle">O suplente tem de ser da mesma posição. A percentagem é a condição física em jogo.</p>`;
}
function liveControlsMarkup(m,side,team){const finished=m.phase==='finished',mid=m.phase==='halftime',injury=m.phase==='injury',canSub=!finished&&m.substitutions[side]<3;
 if(finished)return `<div class="info"><b>🏁 Final do teu jogo — ${m.hg} : ${m.ag}</b><p>Estás à espera dos outros jogos. Quando todos terminarem, regressas automaticamente à preparação.</p><b class="lime" id="liveWaitProgress">${liveProgress()}</b></div>`;
 return `${mid?`<div class="info"><b>⏸ INTERVALO — 45'</b><p>Ajusta a equipa e carrega READY. Limite de espera: 60 segundos.</p></div>`:''}${injury?`<div class="info"><b>🚑 JOGO PARADO POR LESÃO</b><p>${m.pausedSide===side?'Podes substituir o lesionado. Tens até 30 segundos.':'O adversário está a receber assistência.'}</p></div>`:''}
 <div class="formrow two"><label class="field"><span class="label">Mentalidade</span><select id="liveMentality" aria-label="Mentalidade durante a partida">${['Defender','Normal','Atacar'].map(x=>`<option ${team.mentality===x?'selected':''}>${x}</option>`).join('')}</select></label><label class="field"><span class="label">Intensidade</span><select id="liveIntensity" aria-label="Intensidade durante a partida">${['Baixa','Normal','Alta'].map(x=>`<option ${team.intensity===x?'selected':''}>${x}</option>`).join('')}</select></label></div>
 <div class="actions"><button class="btn secondary small" data-action="live-tactics">♟ Aplicar tática</button><span class="muted">Atacar sobe as linhas e arrisca mais; Defender fecha espaços. Intensidade alta pressiona mais mas cansa.</span></div>
 ${canSub?`<div style="margin-top:15px">${liveSubOptions(m,side)}</div>`:''}
 ${mid?`<div class="actions" style="margin-top:16px"><button class="btn" data-action="live-continue" ${m.halfReady[side]?'disabled':''}>${m.halfReady[side]?'✓ READY — à espera do adversário':'✓ READY para a segunda parte'}</button></div>`:''}`;
}
// Structural state excludes clock/stats/ball/score/events and other teams' actions.
function matchStructure(m,side){return [m?.id,m?.phase,m?.substitutions?.[side],(m?.lineups?.[side]||[]).join(','),m?.halfReady?.[side],(m?.injured||[]).join(','),(m?.sentOff||[]).join(',')].join('|');}
function renderLiveMatch(){const m=liveOwn();if(!m)return section('JORNADA EM CURSO',`<h2>Partidas em curso</h2><p class="lime">${liveProgress()}</p><p>Quando os jogos terminarem, o mundo regressará ao menu inicial.</p>`);
 const home=world.clubs.find(c=>c.id===m.home),away=world.clubs.find(c=>c.id===m.away),side=liveSide(m),team=myClub(),kits=matchColors(home,away);
 const score=LIVE.matchId===m.id&&LIVE.shownScore?LIVE.shownScore:[m.hg,m.ag];
 const header=`<div class="intro rf-match-top"><span class="pill">⚽ PARTIDA 2D · MOTOR DE JOGO V13</span><div class="rf-scoreline"><div class="rf-scoreteam">${crestHTML(home,kits.home)}<strong>${esc(home.name)}</strong></div><div class="rf-scorecenter"><strong id="liveScoreValue">${score[0]} : ${score[1]}</strong><small id="liveClockText">${matchClockLabel(m)}</small></div><div class="rf-scoreteam away">${crestHTML(away,kits.away)}<strong>${esc(away.name)}</strong></div></div><p>${m.division}.ª Divisão · ${world.round+1}.ª jornada · <span id="liveProgressText">${liveProgress()}</span> · ${esc(home.formation)} vs ${esc(away.formation)}</p></div>`;
 const pitch=section('CAMPO 2D · AO VIVO',`<div class="cm-stage"><div class="live-pitch-wrap cm2d"><canvas id="livePitch" width="1130" height="760" aria-label="Partida 2D: jogadores e bola em tempo real"></canvas><div id="livePitchMoment" class="rf-pitch-moment" aria-live="off"></div><span class="live-clock" id="liveClockOverlay">${matchClockLabel(m)}</span></div><div class="cm-ticker" id="liveTicker"><span class="cm-ticker-ball">●</span><span id="liveTickerText">A aguardar o pontapé de saída…</span></div><div class="rf-live-legend"><span><i style="background:${kits.home[0]};border-color:${kits.home[1]}"></i>${esc(home.name)} → ataca para a ${'${'}LIVE_DIR_HOME${'}'}</span><span><i style="background:${kits.away[0]};border-color:${kits.away[1]}"></i>${esc(away.name)}</span><span>Números = camisolas · contorno amarelo = jogador com a bola</span></div></div>`).replace('${LIVE_DIR_HOME}',m.minute>=45?'esquerda':'direita');
 return `${header}${pitch}<div class="live-game-grid"><div>${section('ESTATÍSTICAS',`${matchStatsMarkup(m)}<div class="rf-radar-section"><div><b>MAPA DE CALOR</b><small>Onde andou a bola (o ${esc(home.name)} ataca para a direita)</small></div><canvas id="liveRadar" width="360" height="220" aria-label="Mapa de calor da bola"></canvas></div>`)}</div><div>${section('COMANDOS DO TREINADOR',`<div id="liveControlsPanel">${liveControlsMarkup(m,side,team)}</div>`)}${section('RELATO EM DIRETO',matchEventsMarkup(m))}</div></div>${section('RESULTADOS · QUATRO DIVISÕES',matchResultsMarkup())}`;
}
function patchLiveView(previous,next){const canvas=document.getElementById('livePitch'),m=liveOwn();if(!canvas||!m||m.id!==previous.live?.matches?.find(x=>x.id===m.id)?.id)return false;
 const previousMatch=previous.live?.matches.find(x=>x.id===m.id),side=liveSide(m);if(!previousMatch||matchStructure(previousMatch,side)!==matchStructure(m,side))return false;
 const text=(id,v)=>{const el=document.getElementById(id);if(el)el.textContent=v};
 if(!LIVE.view){text('liveScoreValue',`${m.hg} : ${m.ag}`);text('liveClockText',matchClockLabel(m));text('liveClockOverlay',matchClockLabel(m));}
 text('liveProgressText',liveProgress());text('liveWaitProgress',liveProgress());
 const stats=document.getElementById('liveStatsPanel');if(stats){const holder=document.createElement('div');holder.innerHTML=matchStatsMarkup(m);stats.replaceWith(holder.firstElementChild);}
 refreshEvents(m);
 const results=document.getElementById('liveResultsPanel');if(results){const holder=document.createElement('div');holder.innerHTML=matchResultsMarkup();results.replaceWith(holder.firstElementChild);}
 // keep the condition (%) in the substitution list fresh without touching the user's selection
 const out=document.getElementById('liveOut');if(out){const club=world.clubs.find(c=>c.id===m[side]);for(const o of out.options){const p=club?.players.find(x=>x.id===o.value);if(p)o.textContent=`${p.name} · ${p.pos} · ${p.skill}${conditionTag(m,p)}${m.injured.includes(p.id)?' · lesionado':''}`;}}
 return true;
}
function refreshEvents(m){const ev=document.getElementById('liveEventsPanel');if(!ev)return;const vis=visibleEvents(m);const key=vis.length+':'+(vis.at(-1)?.text||'');if(key===LIVE.lastEventsKey)return;
 const prevKey=LIVE.lastEventsKey;LIVE.lastEventsKey=key;const holder=document.createElement('div');holder.innerHTML=matchEventsMarkup(m);ev.replaceWith(holder.firstElementChild);
 if(prevKey){const last=vis.at(-1);if(last)matchMoment(last);}
}
function matchMoment(event){const elem=document.getElementById('livePitchMoment');if(!elem)return;
 if(!['goal','penalty-award','penalty-miss','card','red','injury','whistle','sub'].includes(event.type))return;
 const type=event.type==='goal'?'goal':event.type==='whistle'?'whistle':'normal';
 elem.innerHTML=`<span class="rf-event-icon">${liveTypes[event.type]||'•'}</span><span>${esc(event.text)}</span>`;
 elem.className='rf-pitch-moment show '+type;clearTimeout(matchMoment.timer);matchMoment.timer=setTimeout(()=>{if(elem.isConnected)elem.className='rf-pitch-moment';},type==='goal'?3500:2200);
}

// ------------------------------------------------------------------ 2D pitch (frames from the engine)
function ensurePitchView(){
 const canvas=document.getElementById('livePitch'),m=liveOwn();
 if(!canvas||!m){if(LIVE.view&&!canvas){LIVE.view.destroy();LIVE.view=null;}return;}
 if(LIVE.view&&LIVE.view.canvas===canvas&&LIVE.matchId===m.id)return;
 if(LIVE.view)LIVE.view.destroy();
 const home=world.clubs.find(c=>c.id===m.home),away=world.clubs.find(c=>c.id===m.away),kits=matchColors(home,away);
 if(LIVE.matchId!==m.id){LIVE.since=0;LIVE.shownScore=null;LIVE.lastEventsKey='';}
 LIVE.matchId=m.id;
 LIVE.view=RF2D.create(canvas,{colors:kits,names:[home.name,away.name],side:liveSide(m)==='home'?0:1,onFrame:onPitchFrame});
 LIVE.since=0; // a new canvas needs the recent history again
}
function onPitchFrame(f){
 LIVE.shownClock=f.clock;LIVE.shownTick=f.playhead;
 const m=liveOwn();if(!m)return;
 const running=m.phase==='first'||m.phase==='second';
 const label=running?`${RF2D.minuteFromClock(f.clock)}′ · AO VIVO`:matchClockLabel(m);
 const set=(id,v)=>{const el=document.getElementById(id);if(el&&el.textContent!==v)el.textContent=v;};
 set('liveClockOverlay',label);set('liveClockText',label);
 if(!LIVE.shownScore||LIVE.shownScore[0]!==f.hg||LIVE.shownScore[1]!==f.ag){LIVE.shownScore=[f.hg,f.ag];set('liveScoreValue',`${f.hg} : ${f.ag}`);}
 const tick=f.owner?`${f.owner.n}. ${f.owner.nm} (${f.owner.s===0?world.clubs.find(c=>c.id===m.home)?.name:world.clubs.find(c=>c.id===m.away)?.name})`:running?'Bola dividida…':'';
 set('liveTickerText',tick||matchClockLabel(m));
 if(running)refreshEvents(m);
}
async function pollFrames(){
 if(LIVE.inFlight||!world||world.stage!=='live'||document.hidden)return;
 const m=liveOwn();if(!m)return;ensurePitchView();if(!LIVE.view)return;
 LIVE.inFlight=true;const wid=world.id,mid=m.id;
 try{
  const r=await fetch(`/api/worlds/${wid}/live-frames?since=${LIVE.since}`,{credentials:'same-origin',cache:'no-store'});
  if(!r.ok)return;const data=await r.json();
  if(!world||world.id!==wid||LIVE.matchId!==mid||data.matchId!==mid)return;
  LIVE.view?.push(data);
  if(data.frames?.length)LIVE.since=data.frames[data.frames.length-1][0];
 }catch(e){/* next poll retries */}finally{LIVE.inFlight=false;}
}
function startLiveAnimation(){
 ensurePitchView();
 if(!LIVE.timer)LIVE.timer=setInterval(()=>{if(world?.stage==='live'){ensurePitchView();pollFrames();}else if(LIVE.view){LIVE.view.destroy();LIVE.view=null;LIVE.matchId=null;}},300);
 if(!LIVE.radar)LIVE.radar=setInterval(()=>{if(world?.stage==='live'&&!document.hidden)drawLiveRadar();},900);
 pollFrames();drawLiveRadar();
}
function drawLiveRadar(){const canvas=document.getElementById('liveRadar'),m=liveOwn();if(!canvas||!m)return;const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,heat=Array.isArray(m.heatmap)&&m.heatmap.length===96?m.heatmap:Array(96).fill(0);ctx.clearRect(0,0,w,h);ctx.fillStyle='#1f4d22';ctx.fillRect(0,0,w,h);const max=Math.max(1,...heat);
 for(let y=0;y<8;y++)for(let x=0;x<12;x++){const value=heat[y*12+x];if(!value)continue;const k=Math.pow(value/max,.6);ctx.fillStyle=`rgba(255,${Math.round(230-k*170)},60,${.08+k*.72})`;ctx.fillRect(x*w/12,y*h/8,w/12+.5,h/8+.5);}
 ctx.strokeStyle='#e6f5e2b0';ctx.lineWidth=1.2;ctx.strokeRect(4,4,w-8,h-8);ctx.beginPath();ctx.moveTo(w/2,4);ctx.lineTo(w/2,h-4);ctx.stroke();ctx.beginPath();ctx.arc(w/2,h/2,24,0,Math.PI*2);ctx.stroke();ctx.strokeRect(4,h*.26,w*.15,h*.48);ctx.strokeRect(w-4-w*.15,h*.26,w*.15,h*.48);
}
