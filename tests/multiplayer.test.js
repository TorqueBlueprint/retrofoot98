'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');const fs=require('node:fs');const path=require('node:path');const net=require('node:net');const cp=require('node:child_process');
async function port(){return new Promise((resolve,reject)=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const n=s.address().port;s.close(()=>resolve(n))});s.on('error',reject)});}
async function startServer(p,dbFile){const script=path.resolve(__dirname,'../server/index.js');const child=cp.spawn(process.execPath,[script],{env:{...process.env,MATCH_END_HOLD_MS:'0',PORT:String(p),HOST:'127.0.0.1',DATA_FILE:dbFile,MATCH_TICK_MS:'25',MATCH_SPEED:'80',MATCH_LOOP_MS:'20',MATCH_HALF_WAIT_MS:'700',MATCH_INJURY_WAIT_MS:'550',MATCH_KICKOFF_HOLD_MS:'0'},stdio:['ignore','pipe','pipe']});let err='';child.stderr.on('data',b=>err+=b.toString());for(let i=0;i<75;i++){if(child.exitCode!==null)throw Error('O servidor terminou: '+err);try{const r=await fetch(`http://127.0.0.1:${p}/api/me`);if(r.ok)return child;}catch{}await new Promise(r=>setTimeout(r,60))}child.kill();throw Error('Tempo esgotado para iniciar o servidor: '+err);}
function client(port){let cookie='';const base=`http://127.0.0.1:${port}`;return async function(url,method='GET',b){const r=await fetch(base+'/api'+url,{method,headers:{...(b?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:b?JSON.stringify(b):undefined});const data=await r.json();const set=r.headers.get('set-cookie');if(set)cookie=set.split(';')[0];return {status:r.status,...data};}}
test('dois treinadores: privado, proposta, READY, jornada, persistência e mundo público',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'retrofoot-v12-test-')),file=path.join(dir,'state.json'),p=await port();let child=await startServer(p,file);
 try{
 const alice=client(p),bob=client(p),eve=client(p);
 assert.equal((await alice('/register','POST',{name:'Alice Manager',password:'abcDEF123'})).status,201);
 assert.equal((await bob('/register','POST',{name:'Bob Manager',password:'abcDEF123'})).status,201);
 assert.equal((await eve('/register','POST',{name:'Eve Manager',password:'abcDEF123'})).status,201);
 const {id:wId,status}=await alice('/worlds','POST',{name:'Portugal amigos',type:'private',country:'PT',startingDivision:'4'});assert.equal(status,201);
 let w=(await alice('/worlds/'+wId));assert.equal(w.clubs.length,32);assert.equal(w.clubs.filter(c=>c.div===4).length,8);assert.equal(w.members.length,1);
 assert.equal((await eve('/worlds/'+wId)).status,403);
 assert.equal((await bob('/worlds/join','POST',{id:wId,code:'ERRADO'})).status,403);
 assert.equal((await bob('/worlds/join','POST',{code:w.inviteCode})).status,200);
 const clubs=w.clubs.filter(c=>c.div===4);
 assert.equal((await alice('/worlds/'+wId+'/club','POST',{clubId:clubs[0].id})).status,200);
 assert.equal((await bob('/worlds/'+wId+'/club','POST',{clubId:clubs[1].id})).status,200);
 assert.equal((await bob('/worlds/'+wId+'/club','POST',{clubId:clubs[0].id})).status,409);
 // O comprador envia oferta por um jogador do clube de Bob e Bob aceita.
 let seller=(await alice('/worlds/'+wId)).clubs.find(c=>c.id===clubs[1].id),target=[...seller.players].filter(p=>p.skill<=27).sort((a,b)=>a.value-b.value)[0];
 const res=await alice('/worlds/'+wId+'/offers','POST',{playerId:target.id,kind:'buy',amount:Math.ceil(target.value*0.55),installments:200,sellOn:10});assert.equal(res.status,200,JSON.stringify(res));
 let offer=(await bob('/worlds/'+wId)).offers.find(x=>x.playerId===target.id);assert.ok(offer);
 assert.equal((await bob('/worlds/'+wId+'/respond','POST',{offerId:offer.id,decision:'accept'})).status,200);
 w=await alice('/worlds/'+wId);assert.ok(w.clubs.find(c=>c.id===clubs[0].id).players.some(p=>p.id===target.id));assert.ok(!w.clubs.find(c=>c.id===clubs[1].id).players.some(p=>p.id===target.id));
 // READY parcial não avança. READY final simula simultaneamente 16 jogos.
 assert.equal((await alice('/worlds/'+wId+'/ready','POST',{ready:true})).advanced,false);
 w=await bob('/worlds/'+wId);assert.equal(w.round,0);
 assert.equal((await bob('/worlds/'+wId+'/ready','POST',{ready:true})).advanced,true);
 w=await bob('/worlds/'+wId);assert.equal(w.stage,'live');assert.equal(w.round,0);assert.equal(w.live.matches.length,16);
 assert.equal((await alice('/worlds/'+wId+'/club','POST',{clubId:clubs[3].id})).status,409);
 assert.equal((await alice('/worlds/'+wId+'/ready','POST',{ready:false})).status,409);
 // Parties run concurrently; each 2D match has its own clock and half-time.
 let seenHalf=false;for(let tries=0;tries<160;tries++){
   w=await bob('/worlds/'+wId);
   if(w.stage==='prepare')break;
   const match=w.live.matches.find(x=>x.home===clubs[0].id||x.away===clubs[0].id);
   if(match?.phase==='halftime'){seenHalf=true;await alice('/worlds/'+wId+'/live-continue','POST',{});}
   const other=w.live.matches.find(x=>x.home===clubs[1].id||x.away===clubs[1].id);
   if(other?.phase==='halftime')await bob('/worlds/'+wId+'/live-continue','POST',{});
   await new Promise(r=>setTimeout(r,55));
 }
 assert.equal(w.round,1,`Jornada ainda ativa: ${JSON.stringify(w.live?.matches.map(x=>[x.minute,x.phase]))}`);
 assert.equal(w.results.length,16);assert.equal(w.members.every(x=>!x.ready),true);
 assert.equal(seenHalf,true);
 assert.equal(w.clubs.filter(c=>c.div===4).reduce((sum,c)=>sum+w.standings[c.id].played,0),8);
 // Reinício do servidor preserva jogo, contas e mundo.
 child.kill('SIGINT');await new Promise(r=>child.once('exit',r));child=await startServer(p,file);
 assert.equal((await alice('/worlds/'+wId)).round,1);
 const pub=await eve('/worlds','POST',{name:'Liga pública',type:'public',country:'ES',startingDivision:'all',readyTimeoutMinutes:5});assert.equal(pub.status,201);
 const found=await alice('/worlds');assert.ok(found.worlds.some(x=>x.id===pub.id&&x.type==='public'));
 assert.equal((await alice('/worlds/join','POST',{id:pub.id})).status,200);
 }finally{if(child.exitCode===null)child.kill('SIGINT');await new Promise(r=>{if(child.exitCode!==null)return r();child.once('exit',r);setTimeout(r,3000)});fs.rmSync(dir,{recursive:true,force:true});}
});
