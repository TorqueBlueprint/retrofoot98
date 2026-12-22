'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),cp=require('node:child_process');
const core=require('../server/core'),live=require('../server/live');
function port(){return new Promise((resolve,reject)=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const n=s.address().port;s.close(()=>resolve(n));});s.on('error',reject);});}
test('V12.6: snapshots 2D leves e pedidos simultâneos de amigos não bloqueiam a atualização',async()=>{
 const w=core.createWorld({name:'Mundo multiplayer fluido',type:'private',country:'PT',startingDivision:'4'},'coach1');
 const clubs=w.clubs.filter(x=>x.div===4);w.members[0].clubId=clubs[0].id;
 w.members.push({userId:'coach2',clubId:clubs[1].id,ready:false});
 live.openRound(w);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'retrofoot-live-')),
 db=path.join(dir,'state.json'),p=await port();
 fs.writeFileSync(db,JSON.stringify({accounts:[{id:'coach1',name:'Alpha'},{id:'coach2',name:'Bravo'}],sessions:[{token:'token-alpha',userId:'coach1',expires:Date.now()+100000},{token:'token-bravo',userId:'coach2',expires:Date.now()+100000}],worlds:[w]}));
 const child=cp.spawn(process.execPath,[path.join(__dirname,'../server/index.js')],{env:{...process.env,PORT:String(p),HOST:'127.0.0.1',DATA_FILE:db,MATCH_TICK_MS:'650',MATCH_SPEED:'40',MATCH_HALF_WAIT_MS:'60000',MATCH_KICKOFF_HOLD_MS:'0'},stdio:'ignore'});
 try{
  let ready=false;
  for(let i=0;i<100;i++){try{const r=await fetch(`http://127.0.0.1:${p}/api/me`);if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,30));}
  assert.ok(ready,'servidor iniciado');
  const get=(sid)=>fetch(`http://127.0.0.1:${p}/api/worlds/${w.id}/live-frame`,{headers:{Cookie:`sid=${sid}`}});
  let lastMinute=-1;
  // Previously these shared a single IP bucket (Cloudflare tunnel) and would start returning HTTP 429.
  for(let i=0;i<125;i++){
   for(const sid of ['token-alpha','token-bravo']){
    const res=await get(sid);assert.equal(res.status,200,`pedido ${i} para ${sid}`);
    const snapshot=await res.json();assert.equal(snapshot.stage,'live');
    assert.ok(snapshot.match?.id);assert.equal(snapshot.scores.length,16);
    assert.ok(!('clubs' in snapshot));assert.ok(!('fixtures' in snapshot));
    assert.ok(snapshot.match.minute>=0);lastMinute=snapshot.match.minute;
   }
  }
  await new Promise(r=>setTimeout(r,1350));
  const first=(await (await get('token-alpha')).json()).match;
  // on a slow machine the match may already be at half-time (or stopped for an injury): there the clock stands still on purpose
  assert.ok(first.minute>=lastMinute+1||['halftime','injury','finished'].includes(first.phase),`Relógio parou em ${first.minute} (${first.phase})`);
  assert.equal(first.motion?.minute,first.minute);
  assert.ok(Number.isFinite(first.motion?.toX));
 }finally{child.kill('SIGINT');await new Promise(r=>child.once('exit',r));fs.rmSync(dir,{recursive:true,force:true});}
});
