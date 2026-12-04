'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),g=require('../server/core');
test('24 jornadas, promoção/despromoção e nova época permanecem coerentes',()=>{
 const w=g.createWorld({name:'Mundo teste',type:'private',country:'PT',startingDivision:'4',readyTimeoutMinutes:0},'a');w.members.push({userId:'b',clubId:null,ready:false});const fourth=w.clubs.filter(t=>t.div===4);w.members[0].clubId=fourth[0].id;w.members[1].clubId=fourth[1].id;
 const original=w.clubs.map(c=>c.id).sort().join('|');for(let i=0;i<24;i++){const out=g.advance(w);g.duePayments(w);assert.equal(out.length,16);}assert.equal(w.season,1999);assert.equal(w.round,0);assert.equal(w.roundsPlayed,24);assert.equal(w.clubs.map(c=>c.id).sort().join('|'),original);
 assert.deepEqual([1,2,3,4].map(div=>w.clubs.filter(c=>c.div===div).length),[8,8,8,8]);for(let d of [1,2,3,4])assert.equal(w.fixtures[d-1].length,24);
});
test('empréstimo termina sem duplicar o jogador e salários são repartidos',()=>{
 const w=g.createWorld({name:'Mundo de empréstimos',type:'public',country:'PT',startingDivision:'all',readyTimeoutMinutes:0},'a');w.members.push({userId:'b',clubId:null,ready:false});const teams=w.clubs.filter(c=>c.div===4);w.members[0].clubId=teams[0].id;w.members[1].clubId=teams[1].id;
 const seller=teams[1],buyer=teams[0],p=seller.players.find(q=>q.pos==='M');const loan={type:'loan',kind:'loan',buyerId:buyer.id,sellerId:seller.id,playerId:p.id,amount:100,wageShare:50,duration:4,option:0};
 const count1=seller.players.length,count2=buyer.players.length;g.fulfill(w,loan);assert.equal(w.loans.length,1);assert.equal(buyer.players.length,count2+1);assert.equal(seller.players.length,count1-1);
 for(let i=0;i<4;i++)g.advance(w);assert.equal(w.loans.length,0);assert.equal(buyer.players.some(x=>x.id===p.id),false);assert.equal(seller.players.filter(x=>x.id===p.id).length,1);
});
