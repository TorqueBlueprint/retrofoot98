'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const core=require('../server/core'),live=require('../server/live');
test('V12.5: trajetórias sincronizadas, passes, xG e radar mantêm valores válidos a 2x',()=>{
 const w=core.createWorld({name:'Match Elite Test',country:'PT',type:'private',startingDivision:'4'},'coach1');
 w.members[0].clubId=w.fixtures[3][0][0].home;
 live.openRound(w);const m=live.ownMatch(w,w.members[0].clubId);
 assert.equal(m.heatmap.length,96);assert.equal(m.passes.home,0);
 for(let i=0;i<20;i++){
  if(['injury','halftime'].includes(m.phase))m.phase=m.minute>=45?'second':'first';
  const prev=m.minute;live.stepMatch(w,m,Date.now());
  if(m.phase!=='injury')assert.equal(m.minute,prev+1);assert.equal(m.motion.minute,m.minute);
  for(const k of ['fromX','fromY','toX','toY'])assert.ok(Number.isFinite(m.motion[k]),k);
  assert.ok(m.motion.toX>=0&&m.motion.toX<=100);
 }
 assert.equal(m.passes.home+m.passes.away>0,true);
 assert.ok(m.accuratePasses.home<=m.passes.home);
 assert.ok(m.accuratePasses.away<=m.passes.away);
 assert.ok(m.heatmap.reduce((a,b)=>a+b,0)>=20*40,'mapa de calor amostrado em cada tick');
 assert.ok(m.shotsOnTarget.home<=m.shots.home);
 assert.ok(m.shotsOnTarget.away<=m.shots.away);
 assert.ok(m.xg.home>=0&&m.xg.away>=0);
});
test('V12.5: consegue continuar uma partida guardada antes da adição das estatísticas',()=>{
 const w=core.createWorld({name:'Save Migration Test',country:'PT',type:'private',startingDivision:'4'},'coach1');
 w.members[0].clubId=w.fixtures[3][0][0].home;
 live.openRound(w);const m=live.ownMatch(w,w.members[0].clubId);
 for(const key of ['shotsOnTarget','passes','accuratePasses','xg','motion','heatmap','lastAction'])delete m[key];
 live.stepMatch(w,m,Date.now());
 assert.ok(m.passes.home+m.passes.away>0);
 assert.equal(m.heatmap.length,96);
 assert.ok(m.motion&&Number.isFinite(m.motion.toX));
});
