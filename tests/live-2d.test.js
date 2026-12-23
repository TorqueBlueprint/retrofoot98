'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const core=require('../server/core'),live=require('../server/live');

test('16 jogos 2D independentes: intervalos, subs, READY e regresso ao menu só com todos terminados',()=>{
 const w=core.createWorld({name:'Mundo 2D Teste',country:'PT',type:'private',startingDivision:'4'},'coach1');
 const first=w.fixtures[3][0][0];w.members[0].clubId=first.home;w.members.push({userId:'coach2',clubId:first.away,ready:true});
 live.openRound(w);assert.equal(w.stage,'live');assert.equal(w.live.matches.length,16);
 const my=live.ownMatch(w,first.home),side=live.ownSide(my,first.home);
 assert.equal(side,'home');assert.deepEqual(my.lineups.home,core.club(w,first.home).lineup);
 assert.throws(()=>live.halfContinue(w,my,'home'),/intervalo/);
 const t0=core.club(w,my.home),before={m:t0.mentality,i:t0.intensity,tac:JSON.stringify(t0.tactics||{})};
 live.tacticalChange(w,my,'home',{mentality:'Atacar',intensity:'Alta',tempo:'Rápido',line:'Subida'});
 assert.equal(t0.mentality,'Atacar');
 const t=core.club(w,my.home),out=t.players.find(p=>my.lineups.home.includes(p.id)&&p.pos==='D');
 const incoming=t.players.find(p=>p.pos==='D'&&!my.lineups.home.includes(p.id));
 live.applySub(w,my,'home',out.id,incoming.id);
 assert.ok(my.lineups.home.includes(incoming.id));assert.equal(my.substitutions.home,1);
 // deterministic halftime, independent of random injuries
 my.minute=44;my.phase='first';for(let k=0;k<40&&my.phase!=='halftime';k++)live.stepMatch(w,my,Date.now()+k*60000);
 assert.equal(my.phase,'halftime');assert.equal(my.minute,45);
 live.halfContinue(w,my,'home');assert.equal(my.phase,'halftime');
 live.halfContinue(w,my,'away');assert.equal(my.phase,'second');
 // Other 15 matches have independent clocks; finishing ours is not enough to conclude round.
 // a random injury in the last minute pauses the match: step on (the pause times out) until it ends
 my.minute=89;for(let k=0;k<40&&my.phase!=='finished';k++)live.stepMatch(w,my,Date.now()+k*60000);assert.equal(my.phase,'finished');
 // touchline changes are for this match only: back to the pre-match set at full time
 assert.equal(t0.mentality,before.m);assert.equal(t0.intensity,before.i);assert.equal(JSON.stringify(t0.tactics||{}),before.tac);
 assert.equal(live.tick(w).completed,false);
 for(const m of w.live.matches){if(m===my)continue;m.minute=89;m.phase='second';for(let k=0;k<40&&m.phase!=='finished';k++)live.stepMatch(w,m,Date.now()+k*60000);}
 // V23: the round stays open ~6 s after the last whistle (the picture runs behind the engine), then closes
 assert.equal(live.tick(w).completed,false);
 const {completed}=live.tick(w,Date.now()+20000);assert.equal(completed,true);
 const outcomes=live.results(w);assert.equal(outcomes.length,16);
 core.advance(w,outcomes);assert.equal(w.stage,'prepare');assert.equal(w.round,1);assert.equal(w.live,null);
 assert.equal(w.lastResults.length,16);assert.equal(w.members.filter(m=>m.ready).length,0);
});
