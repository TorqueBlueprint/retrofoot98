'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),cp=require('node:child_process');
async function port(){const s=net.createServer();return new Promise(r=>s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>r(port))}));}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function client(port){let cookie='';return async(uri,method='GET',obj)=>{const r=await fetch(`http://127.0.0.1:${port}/api`+uri,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(obj?{'Content-Type':'application/json'}:{})},body:obj?JSON.stringify(obj):undefined});if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return {status:r.status,...await r.json()}};}
test('staff e treino V11 funcionam no servidor e sincronizam, sem duplicar sessões nem treinar com READY',async()=>{const folder=fs.mkdtempSync(path.join(os.tmpdir(),'rfoot-training-')),portNum=await port();const child=cp.spawn(process.execPath,['server/index.js'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:String(portNum),DATA_FILE:path.join(folder,'state.json')},stdio:'ignore'});
 try{let alive=false;for(let i=0;i<50;i++){try{await fetch(`http://127.0.0.1:${portNum}/api/me`);alive=true;break}catch{await wait(60)}}assert.ok(alive);
 const alice=client(portNum),bob=client(portNum);await alice('/register','POST',{name:'Treino Alfa',password:'password123'});await bob('/register','POST',{name:'Treino Beta',password:'password123'});const wId=(await alice('/worlds','POST',{name:'Freamunde futuro',type:'private',country:'PT',startingDivision:'4'})).id;
 let w=await alice('/worlds/'+wId);const cc=w.clubs.filter(x=>x.div===4);await alice('/worlds/'+wId+'/club','POST',{clubId:cc[0].id});await bob('/worlds/join','POST',{code:w.inviteCode});await bob('/worlds/'+wId+'/club','POST',{clubId:cc[1].id});
 const rev1=(await bob('/worlds/'+wId+'/revision')).revision;
 assert.equal((await alice('/worlds/'+wId+'/staff','POST',{role:'coach',kind:'hire'})).status,200);
 w=await bob('/worlds/'+wId);assert.ok(w.revision>rev1);let team=w.clubs.find(x=>x.id===cc[0].id);assert.equal(team.staff.coach,1);
 const budget=team.budget;
 const result=await alice('/worlds/'+wId+'/training','POST',{focus:'attack',group:'all',intensity:'Normal'});
 assert.equal(result.status,200);assert.equal(result.result.players,team.players.length);
 w=await alice('/worlds/'+wId);team=w.clubs.find(x=>x.id===cc[0].id);assert.equal(team.trainingAt,w.roundsPlayed);assert.ok(team.budget<budget);
 assert.equal((await alice('/worlds/'+wId+'/training','POST',{focus:'attack',group:'all',intensity:'Normal'})).status,409);
 await alice('/worlds/'+wId+'/ready','POST',{ready:true});assert.equal((await alice('/worlds/'+wId+'/staff','POST',{role:'scout',kind:'hire'})).status,409);
 }finally{child.kill('SIGINT');await new Promise(r=>{if(child.exitCode!==null)return r();child.once('exit',r);setTimeout(r,3000)});fs.rmSync(folder,{recursive:true,force:true});}
});
