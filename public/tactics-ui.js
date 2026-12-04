/* RetroFoot '98 V13.2 · Ecrã de tática fina (estilo CM 03/04). */
'use strict';
const TAC_OPTS={line:['Recuada','Normal','Subida'],tempo:['Lento','Normal','Rápido'],width:['Estreito','Normal','Largo'],pass:['Curto','Misto','Direto']};
const TAC_HELP={
 line:'Subida: pressiona mais à frente e apanha a bola mais cedo, mas deixa espaço nas costas. Recuada: protege a área, mas convida o adversário a avançar.',
 trap:'Os defesas sobem todos ao mesmo tempo quando o adversário passa para a frente. Apanha muitos foras de jogo, mas se falhar o avançado fica isolado.',
 tempo:'Rápido: decisões e passes mais rápidos, mais erros. Lento: posse paciente, mais segura.',
 width:'Largo: abre o campo e cria espaço para cruzamentos. Estreito: joga por dentro.',
 pass:'Direto: bolas longas e passes de rutura para os avançados. Curto: troca de bola, evita passes arriscados.'
};
let tacDraft=null;
function tacState(){const t=myClub();if(!t)return null;if(!tacDraft||tacDraft.teamId!==t.id){tacDraft={teamId:t.id,tactics:JSON.parse(JSON.stringify(t.tactics||{line:'Normal',trap:false,tempo:'Normal',width:'Normal',pass:'Misto',cornerCB:false,setp:{}})),instructions:JSON.parse(JSON.stringify(t.instructions||{})),planB:JSON.parse(JSON.stringify(t.planB||{enabled:false,when:'losing',minute:60,set:{m:'Atacar',i:'Alta',line:'Normal',tempo:'Rápido',width:'Largo',pass:'Direto'}}))};tacDraft.tactics.setp ||= {};}return tacDraft;}
const tacSel=(id,list,val,dis)=>`<select id="${id}" data-tac="${id}" ${dis?'disabled':''}>${list.map(v=>`<option ${v===val?'selected':''}>${v}</option>`).join('')}</select>`;
function renderTactics11(){
 const t=myClub();if(!t)return noClub11();const d=tacState(),lock=myMember().ready,x=d.tactics;
 const xi=t.lineup.map(id=>t.players.find(p=>p.id===id)).filter(Boolean);
 const playerSel=(k,label)=>`<div class="formrow"><label>${label}</label><select data-setp="${k}" ${lock?'disabled':''}><option value="">Automático</option>${xi.filter(p=>p.pos!=='G').map(p=>`<option value="${esc(p.id)}" ${x.setp?.[k]===p.id?'selected':''}>${esc(p.name)} · ${k==='pen'?'remate':'passe'} ${k==='pen'?p.stats?.shot:p.stats?.pass}</option>`).join('')}</select></div>`;
 const team=panel11('⚙ INSTRUÇÕES DE EQUIPA',`${[['line','Linha defensiva'],['tempo','Ritmo'],['width','Largura'],['pass','Estilo de passe']].map(([k,l])=>`<div class="formrow"><label>${l}</label>${tacSel('tac-'+k,TAC_OPTS[k],x[k]||(k==='pass'?'Misto':'Normal'),lock)}</div><p class="helptext">${TAC_HELP[k]}</p>`).join('')}<label class="check"><input type="checkbox" id="tac-trap" ${x.trap?'checked':''} ${lock?'disabled':''}> Armadilha de fora de jogo</label><p class="helptext">${TAC_HELP.trap}</p>`);
 const setp=panel11('🎯 BOLAS PARADAS',`${playerSel('corner','Cantos')}${playerSel('fk','Livres')}${playerSel('pen','Penáltis')}<label class="check"><input type="checkbox" id="tac-cornerCB" ${x.cornerCB?'checked':''} ${lock?'disabled':''}> Centrais sobem à área nos cantos</label><p class="helptext">Mais cabeceadores na área, mas menos gente atrás se o canto correr mal.</p>`);
 const ins=d.instructions;
 const rowSel=(pid,key,opts,val)=>`<select data-ins="${esc(pid)}" data-key="${key}" ${lock?'disabled':''}>${opts.map(([v,l])=>`<option value="${v}" ${String(val)===String(v)?'selected':''}>${l}</option>`).join('')}</select>`;
 const players=panel11('👤 INSTRUÇÕES POR JOGADOR',`<p class="helptext">Só se aplicam aos titulares. "Marcar homem a homem" segue o avançado mais perigoso do adversário (máximo 2 jogadores).</p><div class="scroll-x"><table class="retro-table"><thead><tr><th>Pos.</th><th>Jogador</th><th>Subir no ataque</th><th>Rematar</th><th>Fica atrás</th><th>Homem a homem</th></tr></thead><tbody>${xi.filter(p=>p.pos!=='G').map(p=>{const v=ins[p.id]||{};return `<tr><td>${pick11(p)}</td><td>${esc(p.name)}</td><td>${rowSel(p.id,'run',[[-1,'Menos'],[0,'Automático'],[1,'Mais']],v.run||0)}</td><td>${rowSel(p.id,'shoot',[[-1,'Menos'],[0,'Normal'],[1,'Mais']],v.shoot||0)}</td><td><input type="checkbox" data-ins="${esc(p.id)}" data-key="stay" ${v.stay?'checked':''} ${lock?'disabled':''}></td><td><input type="checkbox" data-ins="${esc(p.id)}" data-key="mark" ${v.mark?'checked':''} ${lock?'disabled':''}></td></tr>`}).join('')}</tbody></table></div>`);
 const pb=d.planB,ps=pb.set||{};
 const plan=panel11('🔁 PLANO B',`<p class="helptext">Muda a tática sozinho durante o jogo quando a condição se verifica, mesmo que não estejas a ver.</p><label class="check"><input type="checkbox" id="pb-enabled" ${pb.enabled?'checked':''} ${lock?'disabled':''}> Ativar plano B</label><div class="formrow"><label>Quando</label><select id="pb-when" ${lock?'disabled':''}>${[['losing','A perder'],['drawing','Empatado'],['winning','A ganhar']].map(([v,l])=>`<option value="${v}" ${pb.when===v?'selected':''}>${l}</option>`).join('')}</select></div><div class="formrow"><label>A partir do minuto</label><input id="pb-minute" type="number" min="20" max="85" value="${pb.minute||60}" ${lock?'disabled':''}></div><div class="formrow"><label>Mentalidade</label>${tacSel('pb-m',['Defender','Normal','Atacar'],ps.m||'Atacar',lock)}</div><div class="formrow"><label>Intensidade</label>${tacSel('pb-i',['Baixa','Normal','Alta'],ps.i||'Alta',lock)}</div>${[['line','Linha'],['tempo','Ritmo'],['width','Largura'],['pass','Passe']].map(([k,l])=>`<div class="formrow"><label>${l}</label>${tacSel('pb-'+k,TAC_OPTS[k],ps[k]||(k==='pass'?'Direto':k==='tempo'?'Rápido':k==='width'?'Largo':'Normal'),lock)}</div>`).join('')}`);
 return `${head11('Tática','Instruções de equipa e individuais, bolas paradas e plano B. É aqui que quem estuda o jogo ganha vantagem.',`${t.formation} · ${t.mentality}`)}<div class="section-grid"><div>${team}${setp}</div><div>${plan}</div></div>${players}<div class="buttonbar"><button class="primary" data-action="save-adv-tactics" ${lock?'disabled':''}>Guardar tática</button><span class="muted">${lock?'Retira o READY para alterar.':'A formação, a mentalidade e a intensidade mudam-se em Plantel e tática.'}</span></div>`;
}
extraPages11.tatica={title:'Tática',subtitle:'Instruções avançadas',render:renderTactics11};
parityMenu.splice(parityMenu.findIndex(x=>x[0]==='plantel')+1,0,['tatica','◎','Tática']);

// read the form into the draft on every change (so re-renders keep the choices)
app.addEventListener('change',e=>{const el=e.target;if(!world||!tacDraft)return;const d=tacDraft;
 if(el.dataset.tac?.startsWith('tac-'))d.tactics[el.dataset.tac.slice(4)]=el.value;
 else if(el.id==='tac-trap')d.tactics.trap=el.checked;
 else if(el.id==='tac-cornerCB')d.tactics.cornerCB=el.checked;
 else if(el.dataset.setp){if(el.value)d.tactics.setp[el.dataset.setp]=el.value;else delete d.tactics.setp[el.dataset.setp];}
 else if(el.dataset.ins){const v=(d.instructions[el.dataset.ins] ||= {});const k=el.dataset.key;if(k==='stay'||k==='mark'){if(k==='mark'&&el.checked&&Object.values(d.instructions).filter(x=>x.mark).length>=2){el.checked=false;return toast('Máximo de 2 marcações homem a homem.');}v[k]=el.checked;}else v[k]=Number(el.value);}
 else if(el.id==='pb-enabled')d.planB.enabled=el.checked;
 else if(el.id==='pb-when')d.planB.when=el.value;
 else if(el.id==='pb-minute')d.planB.minute=Number(el.value);
 else if(el.dataset.tac?.startsWith('pb-')){(d.planB.set ||= {})[el.dataset.tac.slice(3)]=el.value;}
});
app.addEventListener('click',async e=>{const el=e.target.closest('[data-action="save-adv-tactics"]');if(!el||!world)return;const t=myClub(),d=tacState();
 try{await api('/worlds/'+world.id+'/tactics','POST',{formation:t.formation,mentality:t.mentality,intensity:t.intensity,lineup:t.lineup,tactics:d.tactics,instructions:d.instructions,planB:d.planB});tacDraft=null;await refreshWorld();toast('◎ Tática guardada.');}catch(err){toast('⚠ '+err.message);}});

// live: extra controls (rhythm, line, passing) next to mentality/intensity
const tacOldControls=liveControlsMarkup;
liveControlsMarkup=function(m,side,team){const html=tacOldControls(m,side,team);if(m.phase==='finished')return html;const x=team.tactics||{};
 const extra=`<div class="formrow two"><label class="field"><span class="label">Ritmo</span>${tacSel('liveTempo',TAC_OPTS.tempo,x.tempo||'Normal')}</label><label class="field"><span class="label">Linha defensiva</span>${tacSel('liveLine',TAC_OPTS.line,x.line||'Normal')}</label></div><div class="formrow two"><label class="field"><span class="label">Passe</span>${tacSel('livePass',TAC_OPTS.pass,x.pass||'Misto')}</label><label class="field"><span class="label">Largura</span>${tacSel('liveWidth',TAC_OPTS.width,x.width||'Normal')}</label></div>`;
 return html.replace('<div class="actions"><button class="btn secondary small" data-action="live-tactics">',extra+'<div class="actions"><button class="btn secondary small" data-action="live-tactics">');};
document.addEventListener('click',async e=>{const el=e.target.closest('[data-action="live-tactics"]');if(!el||!world)return;e.stopPropagation();e.preventDefault();
 const v=id=>document.getElementById(id)?.value;
 try{await api('/worlds/'+world.id+'/live-tactics','POST',{mentality:v('liveMentality'),intensity:v('liveIntensity'),tempo:v('liveTempo'),line:v('liveLine'),pass:v('livePass'),width:v('liveWidth')});toast('♟ Tática aplicada.');}catch(err){toast('⚠ '+err.message);}},true);
