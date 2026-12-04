'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),cp=require('node:child_process');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function unusedPort(){const s=net.createServer();return await new Promise(r=>s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>r(port));}));}
async function startup(port,dataFile){const child=cp.spawn(process.execPath,['server/index.js'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:port.toString(),DATA_FILE:dataFile},stdio:['ignore','pipe','pipe']});for(let i=0;i<60;i++){if(child.exitCode!==null)throw Error('Server exited');try{await fetch(`http://127.0.0.1:${port}/api/me`);return child}catch{await sleep(80)}}child.kill();throw Error('Server start failed')}
function client(base){let cookie='';return {request:async(url,method='GET',data)=>{const r=await fetch(base+'/api'+url,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});const sid=r.headers.get('set-cookie');if(sid)cookie=sid.split(';')[0];return {status:r.status,...await r.json()};},stream:async(url)=>{const ctl=new AbortController();const res=await fetch(base+'/api'+url,{headers:{Cookie:cookie},signal:ctl.signal});assert.equal(res.status,200);const reader=res.body.getReader();let buffered='';async function next(type='update',timeout=4000){return Promise.race([(async()=>{for(;;){let idx;while((idx=buffered.indexOf('\n\n'))>=0){const msg=buffered.slice(0,idx);buffered=buffered.slice(idx+2);if(!msg.includes('event: '+type))continue;const data=msg.match(/data: (.*)/)?.[1];return data?JSON.parse(data):{};}const chunk=await reader.read();if(chunk.done)throw Error('Stream ended');buffered+=new TextDecoder().decode(chunk.value);}})(),new Promise((_,rej)=>setTimeout(()=>rej(Error('SSE timed out: '+type)),timeout))]);}return {next,close:()=>ctl.abort()};}};}
test('SSE anuncia imediatamente mundo, alterações de READY e revisão; snapshots atualizam sem F5',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rfoot-sse-')),file=path.join(dir,'state.json');const port=await unusedPort(),server=await startup(port,file),base=`http://127.0.0.1:${port}`;
 let lobby,stream;try{const a=client(base),b=client(base);
 assert.equal((await a.request('/register','POST',{name:'Treinador Alfa',password:'password123'})).status,201);
 assert.equal((await b.request('/register','POST',{name:'Treinador Beta',password:'password123'})).status,201);
 lobby=await a.stream('/worlds/stream');await lobby.next('connected');
 const created=await a.request('/worlds','POST',{name:'SSE Portugal',type:'private',country:'PT',startingDivision:'4'});assert.equal(created.status,201);
 await lobby.next('update');
 let w=await a.request('/worlds/'+created.id);const rev=w.revision;assert.ok(rev>=1);
 stream=await a.stream('/worlds/'+created.id+'/stream');assert.equal((await stream.next('connected')).revision,rev);
 assert.equal((await b.request('/worlds/join','POST',{code:w.inviteCode})).status,200);
 assert.ok((await stream.next('update')).revision>rev);
 w=await a.request('/worlds/'+created.id);assert.equal(w.members.length,2);
 const [clubA,clubB]=w.clubs.filter(c=>c.div===4).slice(0,2);
 await a.request('/worlds/'+created.id+'/club','POST',{clubId:clubA.id});await stream.next('update');
 await b.request('/worlds/'+created.id+'/club','POST',{clubId:clubB.id});await stream.next('update');
 const before=await b.request('/worlds/'+created.id+'/revision');
 await a.request('/worlds/'+created.id+'/ready','POST',{ready:true});const evt=await stream.next('update');
 assert.ok(evt.revision>before.revision);
 const current=await b.request('/worlds/'+created.id);
 assert.equal(current.members.filter(m=>m.ready).length,1);
 assert.equal((await b.request('/worlds/'+created.id+'/revision')).revision,current.revision);
 // V14: the new interface and the 3D stadium modules are served.
 const css=await(await fetch(base+'/css/app.css')).text();assert.ok(css.includes('RetroFoot'));
 assert.equal((await fetch(base+'/js/stadium3d.js')).status,200);
 }finally{stream?.close();lobby?.close();server.kill('SIGINT');await new Promise(r=>{if(server.exitCode!==null)return r();server.once('exit',r);setTimeout(r,3000)});fs.rmSync(dir,{recursive:true,force:true});}
});
