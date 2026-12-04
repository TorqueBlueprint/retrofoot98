'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const game=require('./core');
const live=require('./live');
const features=require('./features');
const tactics=require('./tactics');
const market=require('./market');
const PORT=Number(process.env.PORT||3210);
const HOST=process.env.HOST||'127.0.0.1';
const DATA_FILE=path.resolve(process.env.DATA_FILE||path.join(__dirname,'../data/state.json'));
const ROOT=path.resolve(__dirname,'../public');
const LEGACY=path.resolve(__dirname,'../legacy');
const empty=()=>({accounts:[],sessions:[],worlds:[]});
let db;
try{db=JSON.parse(fs.readFileSync(DATA_FILE,'utf8'))}catch(e){if(e.code==='ENOENT')db=empty();else throw e;}
for(const k of ['accounts','sessions','worlds'])db[k] ||= [];
// V13: saves from older versions contained real 1998/99 footballers. Rename them once (stats are kept).
(function anonymiseOldSaves(){const names=require('./names');let renamed=0;
 for(const w of db.worlds)for(const t of w.clubs||[]){const used=new Set(t.players.map(p=>p.name));const pools=game.seed.RETRO_DB[t.nat]?.names||game.seed.RETRO_DB.PT.names;
  for(const p of t.players){if(!p.historical||p.patch)continue;const old=p.name;p.name=names.randomName(pools,used);p.historical=false;renamed++;
   for(const o of w.offers||[])if(o.playerId===p.id)o.playerName=p.name;}
 }
 if(renamed){try{fs.copyFileSync(DATA_FILE,DATA_FILE.replace(/\.json$/,'')+'.antes-v13.json')}catch{}console.log(`V13: ${renamed} jogadores reais renomeados para nomes fictícios (cópia de segurança: state.antes-v13.json).`);save();}
})();
const streams=new Map();
const lobbyStreams=new Set();
function save(){fs.mkdirSync(path.dirname(DATA_FILE),{recursive:true});const temp=DATA_FILE+'.tmp';fs.writeFileSync(temp,JSON.stringify(db),'utf8');fs.renameSync(temp,DATA_FILE);}
function send(res,code,data,headers={}){if(res.writableEnded)return;res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(JSON.stringify(data));}
const fail=(code,message)=>{const e=new Error(message);e.code=code;throw e};
function requireUser(req){const raw=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('sid='));const token=raw?.slice(4);const session=db.sessions.find(s=>s.token===token&&s.expires>Date.now());if(!session)fail(401,'Inicia sessão para continuar.');const user=db.accounts.find(u=>u.id===session.userId);if(!user)fail(401,'Sessão inválida.');return user;}
function getWorld(user,id){const w=db.worlds.find(w=>w.id===id);if(!w)fail(404,'Mundo não encontrado.');if(!game.member(w,user.id))fail(403,'Não pertences a este mundo.');return w;}
const pubAccount=user=>({id:user.id,name:user.name});
function createSession(user,res){const token=crypto.randomBytes(32).toString('hex');db.sessions.push({token,userId:user.id,expires:Date.now()+30*86400*1000});db.sessions=db.sessions.filter(s=>s.expires>Date.now()).slice(-10000);const secure=process.env.SECURE_COOKIE==='1'?'; Secure':'';res.setHeader('Set-Cookie',`sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure}`);}
function readJSON(req){return new Promise((resolve,reject)=>{let buf='',size=0;req.on('data',x=>{size+=x.length;if(size>65536){reject(Object.assign(new Error('Pedido demasiado grande.'),{code:413}));req.destroy();return;}buf+=x});req.on('end',()=>{try{resolve(JSON.parse(buf||'{}'))}catch{reject(Object.assign(new Error('JSON inválido.'),{code:400}))}});req.on('error',reject)});}
function clientEvent(wid,revision){const set=streams.get(wid);if(!set)return;for(const res of [...set]){if(res.destroyed){set.delete(res);continue;}res.write(`event: update\ndata: ${JSON.stringify({revision,when:Date.now()})}\n\n`);}}
function lobbyEvent(){for(const res of [...lobbyStreams]){if(res.destroyed){lobbyStreams.delete(res);continue;}res.write(`event: update\ndata: ${JSON.stringify({when:Date.now()})}\n\n`);}}
function attachStream(req,res,set,rev){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.write(`retry: 2500\nevent: connected\ndata: ${JSON.stringify({revision:rev??null})}\n\n`);set.add(res);const heartbeat=setInterval(()=>{if(!res.destroyed)res.write(': heartbeat\n\n')},15000);req.on('close',()=>{clearInterval(heartbeat);set.delete(res)});}

function commit(w){if(w)w.revision=(Number(w.revision)||0)+1;save();if(w)clientEvent(w.id,w.revision);lobbyEvent();}
function worldSummary(w,user){const mine=!!game.member(w,user.id);if(!mine&&w.type!=='public')return null;return {id:w.id,name:w.name,country:w.country,type:w.type,season:w.season,round:w.round,startingDivision:w.startingDivision,players:w.members.length,ready:w.members.filter(x=>x.ready).length,capacity:w.startingDivision==='4'?8:32,mine};}
const sameOrigin=req=>{const o=req.headers.origin;if(!o)return true;try{const parsed=new URL(o);return parsed.host===req.headers.host;}catch{return false;}};
// Each logged-in browser has its own limit: a Cloudflare tunnel proxies every friend via the same local IP.
const rates=new Map();function rateLimit(req){
 const auth=req.url?.startsWith('/api/login')||req.url?.startsWith('/api/register');
 const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('sid='))?.slice(4);
 const key=(auth?'auth:'+req.socket.remoteAddress:(token?'session:'+token:'guest:'+req.socket.remoteAddress));
 const now=Date.now(),v=rates.get(key)||{at:now,n:0};
 if(now-v.at>60000){v.at=now;v.n=0;}
 v.n++;rates.set(key,v);
 if(v.n>(auth?12:900))fail(429,'Demasiados pedidos. Aguarda um pouco.');
 if(rates.size>5000)for(const [k,x] of rates)if(now-x.at>120000)rates.delete(k);
}
function requirePlanning(w,u){if(w.stage==='live')fail(409,'A jornada está a decorrer. Espera pelo fim das partidas.');const member=game.member(w,u.id);if(!member.clubId)fail(400,'Escolhe primeiro um clube.');if(member.ready)fail(409,'Retira o READY antes de fazer alterações.');return {member,team:game.club(w,member.clubId)};}
function validateOffer(w,u,data){const {team}=requirePlanning(w,u);const seller=w.clubs.find(c=>c.players.some(p=>p.id===data.playerId));if(!seller||seller.id===team.id)fail(400,'Jogador não disponível.');const p=seller.players.find(p=>p.id===data.playerId);if(p.loan)fail(400,'Jogador emprestado.');const kind=data.kind==='loan'?'loan':'buy';let amount=game.number(data.amount,0,99999999),installments=kind==='buy'?game.number(data.installments,0,amount):0;
 const duration=kind==='loan'&&[4,8,12,24].includes(Number(data.duration))?Number(data.duration):8;
 const wageShare=kind==='loan'&&[25,50,75,100].includes(Number(data.wageShare))?Number(data.wageShare):75;
 const sellOn=kind==='buy'?game.number(data.sellOn,0,25):0;
 const option=kind==='loan'?game.number(data.option,0,99999999):0;
 if(team.budget<amount-installments+600)fail(400,'Orçamento insuficiente para esta proposta e a reserva mínima.');
 if(p.skill>({1:50,2:43,3:35,4:27}[team.div])+(kind==='loan'?4:0))fail(400,'Força acima do teto desta divisão.');
 if(team.players.length>=25)fail(400,'Plantel cheio.');
 if(seller.players.length<=14)fail(400,'O clube vendedor tem poucos jogadores.');
 const others=w.offers.filter(o=>o.playerId===p.id&&o.status==='pending'&&o.buyerId===team.id);if(others.length)fail(400,'Já tens uma proposta em curso por este jogador.');
 return {id:game.id(),buyerId:team.id,sellerId:seller.id,playerId:p.id,playerName:p.name,kind,amount,installments,sellOn,duration,wageShare,option,status:'pending',turn:'seller',createdRound:w.roundsPlayed};}
function settleOffer(w,o){const buyer=game.club(w,o.buyerId),seller=game.club(w,o.sellerId);if(!buyer||!seller||!seller.players.some(p=>p.id===o.playerId))fail(409,'O jogador deixou de estar disponível.');game.fulfill(w,o);o.status='completed';o.turn='none';}
function handleOfferAI(w,o){if(game.owner(w,o.sellerId))return;const p=game.club(w,o.sellerId).players.find(p=>p.id===o.playerId);const value=game.valuation(p),floor=o.kind==='buy'?Math.round(value*.77):Math.round(value*.034);if(o.amount>=floor&&(o.kind==='buy'||o.wageShare>=50)){try{settleOffer(w,o)}catch(err){o.status='rejected';o.note=err.message;}}else if(o.amount>=floor*.42){o.amount=floor;o.status='pending';o.turn='buyer';o.note='O diretor desportivo enviou uma contraproposta.';}else{o.status='rejected';o.note='O clube considera a oferta insuficiente.';}}
function respondOffer(w,u,data){const o=w.offers.find(x=>x.id===data.offerId);if(!o||o.status!=='pending')fail(404,'Proposta não disponível.');const {team}=requirePlanning(w,u);const expected=o.turn==='buyer'?o.buyerId:o.sellerId;if(team.id!==expected)fail(403,'Não és o destinatário desta decisão.');const decision=data.decision;
 if(decision==='reject'){o.status='rejected';o.turn='none';game.log(w,`Proposta por ${o.playerName} recusada.`);return;}
 if(decision==='counter'){const next=game.number(data.amount,0,99999999);if(next<=0)fail(400,'Indica um valor válido.');o.amount=next;o.turn=o.turn==='buyer'?'seller':'buyer';o.note='Nova contraproposta.';game.log(w,`Nova contraproposta por ${o.playerName}: ${next} contos.`);if(o.turn==='seller'&&!game.owner(w,o.sellerId))handleOfferAI(w,o);return;}
 if(decision==='accept'){settleOffer(w,o);return;}
 fail(400,'Decisão inválida.');}
function advanceIfReady(w){const assigned=w.members.filter(m=>m.clubId);if(assigned.length>=game.minCoaches(w)&&assigned.every(m=>m.ready)){live.openRound(w);return true;}return false;}
// V13.2 modules (end of round logic lives in server/round.js so that it can be tested without HTTP)
const round=require('./round');const {youth,club,social,honours}=round;const ensureAll=round.ensureAll,completeRound=round.completeRound;
for(const w of db.worlds)ensureAll(w);
function stateForWorld(w,u){return round.stateForWorld(w,u,id=>db.accounts.find(a=>a.id===id));}
async function api(req,res,url){rateLimit(req);if(req.method!=='GET'&&!sameOrigin(req))fail(403,'Origem não permitida.');const p=url.pathname;
 if(p==='/api/me'&&req.method==='GET'){let me=null;try{me=pubAccount(requireUser(req))}catch{}return send(res,200,{user:me});}
 if(p==='/api/register'&&req.method==='POST'){const body=await readJSON(req),name=String(body.name||'').trim();if(name.length<3||name.length>24||!/^[-\p{L}\p{N}_ ]+$/u.test(name))fail(400,'Nome: 3 a 24 letras, números, espaços ou sublinhados.');const password=String(body.password||'');if(password.length<8||password.length>128)fail(400,'Password: pelo menos 8 caracteres (máximo 128).');if(db.accounts.some(x=>x.name.toLowerCase()===name.toLowerCase()))fail(409,'Nome já registado.');const salt=crypto.randomBytes(16).toString('hex'),hash=crypto.scryptSync(password,salt,64).toString('hex'),u={id:game.id(),name,salt,hash};db.accounts.push(u);createSession(u,res);commit();return send(res,201,{user:pubAccount(u)});}
 if(p==='/api/login'&&req.method==='POST'){const body=await readJSON(req),name=String(body.name||''),password=String(body.password||'');const u=db.accounts.find(x=>x.name.toLowerCase()===name.toLowerCase());if(!u)fail(401,'Credenciais incorretas.');const attempt=crypto.scryptSync(password,u.salt,64);if(!crypto.timingSafeEqual(attempt,Buffer.from(u.hash,'hex')))fail(401,'Credenciais incorretas.');createSession(u,res);commit();return send(res,200,{user:pubAccount(u)});}
 if(p==='/api/logout'&&req.method==='POST'){const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('sid='))?.slice(4);db.sessions=db.sessions.filter(s=>s.token!==token);res.setHeader('Set-Cookie','sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');commit();return send(res,200,{ok:true});}
 const u=requireUser(req);
 if(p==='/api/worlds'&&req.method==='GET')return send(res,200,{worlds:db.worlds.map(w=>worldSummary(w,u)).filter(Boolean)});
 if(p==='/api/ranking'&&req.method==='GET'){const rows=honours.ranking(db);return send(res,200,{rows:rows.slice(0,50),me:rows.findIndex(r=>r.userId===u.id)+1});}
 if(p==='/api/worlds/stream'&&req.method==='GET'){attachStream(req,res,lobbyStreams);return;}
 if(p==='/api/worlds'&&req.method==='POST'){const b=await readJSON(req);if(db.worlds.length>=150)fail(409,'Limite de mundos atingido nesta instalação.');const world=game.createWorld({name:b.name,type:b.type,country:b.country||'PT',startingDivision:b.startingDivision||'4',readyTimeoutMinutes:b.readyTimeoutMinutes||0},u.id);ensureAll(world);if(b.quick)world.quick=true;db.worlds.push(world);commit(world);return send(res,201,{id:world.id});}
 if(p==='/api/worlds/join'&&req.method==='POST'){const b=await readJSON(req);const w=db.worlds.find(x=>x.id===String(b.id||'')||x.code===String(b.code||'').toUpperCase());if(!w)fail(404,'Mundo ou código não encontrado.');if(w.type==='private'&&String(b.code||'').toUpperCase()!==w.code)fail(403,'Código de convite inválido.');if(game.member(w,u.id))return send(res,200,{id:w.id});if(w.members.length>=(w.startingDivision==='4'?8:32))fail(409,'Este mundo está cheio.');w.members.push({userId:u.id,clubId:null,ready:false});game.log(w,`${u.name} entrou no mundo.`);commit(w);return send(res,200,{id:w.id});}
 const m=p.match(/^\/api\/worlds\/([a-f0-9]+)(?:\/(stream|revision|live-frames|live-frame|club|tactics|ready|staff|training|offers|respond|loan-buy|live-continue|live-sub|live-tactics|captain|physio|listing|career|auction|clause|academy|youth|scout|stadium|sponsor|contract|chat|highlights|quick))?$/);if(!m)fail(404,'Rota não encontrada.');const w=getWorld(u,m[1]),act=m[2]||'';
 if(act===''&&req.method==='GET')return send(res,200,stateForWorld(w,u));
 if(act==='revision'&&req.method==='GET')return send(res,200,{revision:w.revision||0,roundsPlayed:w.roundsPlayed});
 // Compact live snapshots prevent 32 full squads and fixtures from being downloaded every 650ms.
 if(act==='live-frame'&&req.method==='GET'){
  if(w.stage!=='live'||!w.live)return send(res,200,{stage:w.stage,revision:w.revision||0,roundsPlayed:w.roundsPlayed});
  const clubId=game.member(w,u.id)?.clubId;
  const match=clubId?live.ownMatch(w,clubId):null;
  return send(res,200,{stage:'live',revision:w.revision||0,roundsPlayed:w.roundsPlayed,serverNow:Date.now(),
    match:live.publicMatch(match)||null,scores:w.live.matches.map(g=>({id:g.id,minute:g.minute,phase:g.phase,hg:g.hg,ag:g.ag}))});
 }
 // V13: compact position frames of the coach's own match (2D engine), polled ~3x per second.
 if(act==='live-frames'&&req.method==='GET'){
  if(w.stage!=='live'||!w.live)return send(res,200,{stage:w.stage,frames:[]});
  const clubId=game.member(w,u.id)?.clubId,match=clubId?live.ownMatch(w,clubId):null;
  if(!match)return send(res,200,{stage:'live',frames:[]});
  return send(res,200,{matchId:match.id,...live.framesSince(match,Number(url.searchParams.get('since')||0),w)});
 }
 if(act==='highlights'&&req.method==='GET')return send(res,200,social.highlights(w,url.searchParams.get('id')));
 if(act==='stream'&&req.method==='GET'){if(!streams.has(w.id))streams.set(w.id,new Set());attachStream(req,res,streams.get(w.id),w.revision||0);return;}
 if(req.method!=='POST')fail(405,'Método inválido.');const b=await readJSON(req);
 if(['live-continue','live-sub','live-tactics'].includes(act)){
  if(w.stage!=='live')fail(409,'Não há partida em curso.');
  const mm=game.member(w,u.id),match=mm?.clubId?live.ownMatch(w,mm.clubId):null;
  if(!match)fail(403,'Não tens um encontro ativo.');
  const side=live.ownSide(match,mm.clubId);
  try{
   if(act==='live-continue')live.halfContinue(w,match,side);
   if(act==='live-sub'){
    if(!['first','second','halftime','injury'].includes(match.phase))fail(409,'Não podes substituir nesta fase.');
    live.applySub(w,match,side,String(b.outId||''),String(b.inId||''));
   }
   if(act==='live-tactics')live.tacticalChange(w,match,side,b);
  }catch(e){fail(409,e.message)}
  commit(w);return send(res,200,{ok:true});
 }
 if(act==='club'){if(w.stage==='live')fail(409,'Não podes mudar de clube durante uma partida.');const mm=game.member(w,u.id);if(mm.ready)fail(409,'Retira o READY antes de mudar de clube.');const t=game.club(w,b.clubId);if(!t)fail(404,'Clube inválido.');if(w.startingDivision==='4'&&t.div!==4)fail(403,'Este mundo começa exclusivamente na 4.ª Divisão.');if(game.owner(w,t.id)&&game.owner(w,t.id).userId!==u.id)fail(409,'Clube já escolhido por outro treinador.');mm.clubId=t.id;game.log(w,`${u.name} escolheu o ${t.name}.`);commit(w);return send(res,200,{ok:true});}
 if(act==='tactics'){const {team}=requirePlanning(w,u);const form=String(b.formation||team.formation);if(!game.FORMATIONS[form])fail(400,'Formação inválida.');if(!['Defender','Normal','Atacar'].includes(b.mentality))fail(400,'Comportamento inválido.');if(!['Baixa','Normal','Alta'].includes(b.intensity))fail(400,'Intensidade inválida.');const previous=team.formation;team.formation=form;const error=game.validateLineup(team,b.lineup);if(error){team.formation=previous;fail(400,error);}team.mentality=b.mentality;team.intensity=b.intensity;team.lineup=b.lineup;if(b.tactics||b.instructions||'planB' in b){try{tactics.setAdvanced(team,b);}catch(e){fail(400,e.message)}}commit(w);return send(res,200,{ok:true});}
 if(act==='ready'){if(w.stage==='live')fail(409,'A jornada está em curso.');const mm=game.member(w,u.id);if(!mm.clubId)fail(400,'Escolhe primeiro um clube.');const t=game.club(w,mm.clubId);if(game.validateLineup(t,t.lineup))fail(400,'O onze titular não está completo.');mm.ready=!!b.ready;if(mm.ready&&!w.deadline&&w.readyTimeoutMinutes>0)w.deadline=Date.now()+w.readyTimeoutMinutes*60000;if(!w.members.some(m=>m.ready))w.deadline=null;
 const advanced=advanceIfReady(w);commit(w);return send(res,200,{ok:true,advanced,round:w.round});}
 // V13: captain, physio, sale listings and job offers
 // V13.2: youth, scouting, stadium, sponsors, contracts, chat, quick mode
 if(act==='chat'){try{social.chat(w,u,b.text);}catch(e){fail(400,e.message)}commit(w);return send(res,200,{ok:true});}
 if(act==='scout'){const mm=game.member(w,u.id);if(!mm?.clubId)fail(400,'Escolhe primeiro um clube.');let r;try{r=youth.scoutPlayer(w,game.club(w,mm.clubId),String(b.playerId||''));}catch(e){fail(409,e.message)}commit(w);return send(res,200,{ok:true,result:r});}
 if(act==='quick'){if(w.hostId!==u.id)fail(403,'Só o criador do mundo pode mudar o modo de jogo.');if(w.stage==='live')fail(409,'Espera pelo fim da jornada.');w.quick=!!b.enabled;game.log(w,w.quick?'⚡ Modo rápido ativado: as jornadas jogam-se em segundos.':'🎮 Modo 2D ativado: as jornadas voltam a ver-se em 2D.');commit(w);return send(res,200,{ok:true});}
 if(['academy','youth','stadium','sponsor','contract'].includes(act)){const {team}=requirePlanning(w,u);let result=null;try{
  if(act==='academy')youth.upgradeAcademy(w,team);
  if(act==='youth'){if(b.action==='promote')youth.promote(w,team,String(b.id||''));else if(b.action==='release')youth.release(w,team,String(b.id||''));else fail(400,'Ação inválida.');}
  if(act==='stadium'){if(b.action==='upgrade')club.upgradeStadium(w,team);else if(b.action==='price')club.setPrice(team,String(b.price||''));else fail(400,'Ação inválida.');}
  if(act==='sponsor')club.chooseSponsor(w,team,String(b.kind||''));
  if(act==='contract')result=club.renew(w,team,String(b.playerId||''),b.wage,b.years);
 }catch(e){if(e.code)throw e;fail(409,e.message)}commit(w);return send(res,200,{ok:true,result});}
 if(act==='captain'){const {team}=requirePlanning(w,u);try{features.setCaptains(team,String(b.captainId||''),String(b.viceId||''));}catch(e){fail(400,e.message)}commit(w);return send(res,200,{ok:true});}
 if(act==='physio'){const {team}=requirePlanning(w,u);let result;try{result=features.physio(w,team,{kind:String(b.kind||''),playerId:String(b.playerId||'')});}catch(e){fail(409,e.message)}commit(w);return send(res,200,{ok:true,result});}
 if(act==='listing'){const {team}=requirePlanning(w,u);try{features.setListing(w,team,String(b.playerId||''),b.price);}catch(e){fail(400,e.message)}commit(w);return send(res,200,{ok:true});}
 if(act==='career'){if(w.stage==='live')fail(409,'Espera pelo fim dos jogos.');const mm=game.member(w,u.id);if(mm.ready)fail(409,'Retira o READY antes de decidir.');try{features.careerAction(w,mm,String(b.action||''));}catch(e){fail(409,e.message)}commit(w);return send(res,200,{ok:true});}
 // V13.2: auctions (bids are allowed even while matches are being played) and release clauses
 if(act==='auction'){const mm=game.member(w,u.id);if(!mm?.clubId)fail(400,'Escolhe primeiro um clube.');const team=game.club(w,mm.clubId);try{if(b.action==='create'){if(w.stage==='live')fail(409,'Cria leilões durante a preparação.');market.createAuction(w,team,String(b.playerId||''),b.start,b.rounds);}else if(b.action==='bid')market.bid(w,team,String(b.auctionId||''),b.amount);else if(b.action==='cancel')market.cancel(w,team,String(b.auctionId||''));else fail(400,'Ação inválida.');}catch(e){if(e.code)throw e;fail(409,e.message)}commit(w);return send(res,200,{ok:true});}
 if(act==='clause'){const {team}=requirePlanning(w,u);let result=null;try{if(b.action==='pay'){result=market.payClause(w,team,String(b.playerId||''));honours.unlock(w,game.member(w,u.id),'clausula');}else if(b.action==='set')market.setClause(w,team,String(b.playerId||''),String(b.level||''));else fail(400,'Ação inválida.');}catch(e){if(e.code)throw e;fail(409,e.message)}commit(w);return send(res,200,{ok:true,result});}
 if(act==='staff'){const {team}=requirePlanning(w,u);try{game.staffAction(w,team,String(b.role||''),String(b.kind||''));}catch(e){fail(409,e.message)}commit(w);return send(res,200,{ok:true});}
 if(act==='training'){const {team}=requirePlanning(w,u);let result;try{result=game.training(w,team,b);}catch(e){fail(409,e.message)}commit(w);return send(res,200,{ok:true,result});}
 if(act==='offers'){const o=validateOffer(w,u,b);w.offers.unshift(o);w.offers=w.offers.slice(0,150);handleOfferAI(w,o);commit(w);return send(res,200,{ok:true,offer:o});}
 if(act==='respond'){respondOffer(w,u,b);commit(w);return send(res,200,{ok:true});}
 if(act==='loan-buy'){const {team}=requirePlanning(w,u);const l=w.loans.find(x=>x.id===b.loanId&&x.borrowerId===team.id);if(!l||!l.option)fail(404,'Opção de compra inexistente.');const seller=game.club(w,l.ownerId),p=team.players.find(x=>x.id===l.playerId);if(!p)fail(404,'Jogador indisponível.');if(team.budget<l.option+600)fail(400,'Saldo insuficiente.');team.budget-=l.option;seller.budget+=l.option;game.ledger(w,team,-l.option,'Opção de compra: '+p.name);game.ledger(w,seller,l.option,'Opção de compra: '+p.name);p.loan=null;w.loans=w.loans.filter(x=>x!==l);game.log(w,`${team.name} exerceu a opção de compra de ${p.name}.`);commit(w);return send(res,200,{ok:true});}
 fail(404,'Rota não encontrada.');}
function serveFile(req,res,url){let file;if(url.pathname==='/'||url.pathname==='/index.html')file=path.join(ROOT,'index.html');else if(url.pathname==='/app.js')file=path.join(ROOT,'app.js');else if(url.pathname==='/styles.css')file=path.join(ROOT,'styles.css');else if(url.pathname==='/v11-original.css')file=path.join(ROOT,'v11-original.css');else if(url.pathname==='/v11-parity.css')file=path.join(ROOT,'v11-parity.css');else if(url.pathname==='/live-pro.css')file=path.join(ROOT,'live-pro.css');else if(url.pathname==='/live-pro.js')file=path.join(ROOT,'live-pro.js');else if(url.pathname==='/match2d.js')file=path.join(ROOT,'match2d.js');else if(url.pathname==='/features.js')file=path.join(ROOT,'features.js');else if(/^\/[a-z0-9-]+\.(js|css|svg)$/.test(url.pathname)&&fs.existsSync(path.join(ROOT,url.pathname.slice(1))))file=path.join(ROOT,url.pathname.slice(1));else if(url.pathname==='/v11-parity.js')file=path.join(ROOT,'v11-parity.js');else if(url.pathname==='/portraits.js')file=path.join(ROOT,'portraits.js');else if(url.pathname==='/solo.html')file=path.join(LEGACY,'RetroFoot_V11_3_Solo.html');else if(url.pathname==='/stadium.svg')file=path.join(ROOT,'stadium.svg');else if(url.pathname==='/night-stadium.svg')file=path.join(ROOT,'night-stadium.svg');else{res.writeHead(404);res.end('Not found');return;}
 const mime=file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':file.endsWith('.svg')?'image/svg+xml':'text/html; charset=utf-8';const solo=url.pathname==='/solo.html';const csp=solo?"default-src 'self' data: blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'self'; object-src 'none'":"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'";res.writeHead(200,{'Content-Type':mime,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Content-Security-Policy':csp});fs.createReadStream(file).pipe(res);}
const server=http.createServer(async(req,res)=>{try{const url=new URL(req.url,`http://${req.headers.host||'localhost'}`);if(url.pathname.startsWith('/api/'))await api(req,res,url);else if(req.method==='GET')serveFile(req,res,url);else fail(405,'Método não permitido.');}catch(err){if(!res.headersSent)send(res,err.code||500,{error:err.message||'Erro interno.'});else if(!res.writableEnded)res.end();if(!err.code)console.error(err);}});
let lastSave=0;
// V13: the 2D engine advances every 100 ms (each match moves according to the wall clock and MATCH_SPEED).
const check=setInterval(()=>{
 const now=Date.now();
 for(const w of db.worlds){
  if(w.stage==='live'&&w.live){
   const result=live.tick(w,now);
   if(result.completed){completeRound(w);commit(w);continue;}
   if(result.changed){w.revision=(w.revision||0)+1;clientEvent(w.id,w.revision);}
   if(now-lastSave>5000){save();lastSave=now;}
  }else if(w.deadline&&now>=w.deadline){
   const assigned=w.members.filter(m=>m.clubId);
   if(assigned.length>=game.minCoaches(w)){for(const x of assigned)x.ready=true;live.openRound(w);commit(w);}
   else{w.deadline=null;commit(w);}
  }
 }
},Number(process.env.MATCH_LOOP_MS||100));
server.listen(PORT,HOST,()=>console.log(`RetroFoot V13 online em http://${HOST}:${PORT} · velocidade do jogo ${live.speed()}x`));
process.on('SIGINT',()=>{clearInterval(check);server.close(()=>process.exit(0))});
