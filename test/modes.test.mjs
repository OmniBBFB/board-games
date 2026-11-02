import test from 'node:test';
import assert from 'node:assert/strict';
import {COMPANIES,TILES,applyEvent,replay,decide,project,bonuses} from '../server/game.mjs';
const created=mode=>({type:'RoomCreated',payload:{name:'模式测试',host:{id:'p0',nickname:'房主'},...(mode?{mode}:{})}});
function room(mode='classic',count=6){return replay([created(mode),...Array.from({length:count-1},(_,i)=>({type:'PlayerJoined',payload:{player:{id:'p'+(i+1),nickname:'朋友'+(i+1)}}}))]);}
const step=(s,actor,command)=>decide(s,actor,command).reduce(applyEvent,structuredClone(s));
function holdings(counts,mode='tycoon'){const s=room(mode,counts.length);s.players.forEach((p,i)=>p.stocks={imperial:counts[i]});return s;}
const awards=(counts,price=700,mode='tycoon')=>Object.fromEntries(bonuses(holdings(counts,mode),'imperial',price).map(b=>[b.playerId,b.amount]));
test('legacy events default to Classic; mode changes are host-only lobby events and replay',()=>{
 let s=replay([created()]);assert.equal(project(s,'p0').mode,'classic');
 s=applyEvent(s,{type:'PlayerJoined',payload:{player:{id:'p1',nickname:'朋友'}}});
 assert.throws(()=>decide(s,'p1',{type:'setMode',mode:'tycoon'}),/房主/);
 assert.throws(()=>decide(s,'p0',{type:'setMode',mode:'other'}),/模式/);
 const events=decide(s,'p0',{type:'setMode',mode:'tycoon'});assert.equal(events[0].type,'GameModeChanged');
 s=events.reduce(applyEvent,s);assert.equal(project(s,'p1').mode,'tycoon');
 s=applyEvent(s,{type:'PlayerJoined',payload:{player:{id:'p2',nickname:'朋友2'}}});
 s=step(s,'p0',{type:'start'});assert.equal(s.mode,'tycoon');assert.throws(()=>decide(s,'p0',{type:'setMode',mode:'classic'}),/开局/);
});
test('each player leaves one independent setup tile before six private draws, in both modes',()=>{
 for(const mode of ['classic','tycoon'])for(const count of [3,4,5,6]){
  const initial=room(mode,count),events=decide(initial,'p0',{type:'start'},{deck:TILES}),s=events.reduce(applyEvent,initial),v=project(s,'p0');
  assert.equal(v.mode,mode);assert.deepEqual(v.initialTiles,TILES.slice(0,count));assert.equal(Object.keys(v.board).length,count);assert.ok(Object.values(v.board).every(x=>x==='independent'));
  assert.ok(v.players.every(p=>!('hand'in p)));assert.equal(s.deck.length,108-count*7);assert.ok(s.players.every(p=>p.hand.length===6));
 }
});
test('Tycoon uses the printed secondary bonus table for every share price',()=>{
 const secondary=[1500,2200,3000,3700,4200,5000,5700,6200,7000,7700,8200];
 for(let i=0;i<secondary.length;i++){const price=(i+2)*100;assert.deepEqual(awards([4,3,2,0],price),{p0:price*10,p1:secondary[i],p2:price*5});}
});
test('Tycoon sole owner gets primary plus tertiary; two owners ignore the tertiary bonus',()=>{
 assert.deepEqual(awards([3,0,0]),{p0:10500});assert.deepEqual(awards([3,2,0]),{p0:7000,p1:5000});assert.deepEqual(awards([0,0,0]),{});
});
test('Tycoon reproduces official primary, secondary and tertiary tie examples',()=>{
 assert.deepEqual(awards([3,3,1]),{p0:6000,p1:6000,p2:3500});
 assert.deepEqual(awards([3,2,2,1]),{p0:7000,p1:4300,p2:4300});
 assert.deepEqual(awards([4,3,1,1]),{p0:7000,p1:5000,p2:1800,p3:1800});
});
test('Tycoon follows the rulebook fixed divisor of two for primary and secondary ties',()=>{
 assert.deepEqual(awards([3,3,3,1]),{p0:6000,p1:6000,p2:6000,p3:3500});
 assert.deepEqual(awards([4,2,2,2,1]),{p0:7000,p1:4300,p2:4300,p3:4300});
 assert.deepEqual(awards([5,4,1,1,1,0]),{p0:7000,p1:5000,p2:1200,p3:1200,p4:1200});
});
test('Classic retains its original two bonuses including sole owners and ties',()=>{
 assert.deepEqual(awards([3,2,1],700,'classic'),{p0:7000,p1:3500});
 assert.deepEqual(awards([1,0,0],700,'classic'),{p0:10500});
 assert.deepEqual(awards([1,1,1,1],600,'classic'),{p0:2300,p1:2300,p2:2300,p3:2300});
});
test('Tycoon bonuses drive real merger and final settlement events',()=>{
 let s=step(room('tycoon',3),'p0',{type:'start'});s.turn=0;s.players.forEach((p,i)=>{p.hand=i===0?['8D']:[];p.stocks=Object.fromEntries(COMPANIES.map(c=>[c.id,c.id==='imperial'?3-i:0]));});
 s.board=Object.fromEntries(Object.entries({festival:'8B 9B 10B 8C 9C 10C',imperial:'7E 8E 9E 7F 8F'}).flatMap(([id,tiles])=>tiles.split(' ').map(t=>[t,id])));
 const actor=s.players[0].id,events=decide(s,actor,{type:'place',tile:'8D'}),acquisition=events.find(e=>e.type==='AcquisitionStarted');
 assert.equal(acquisition.payload.unitPrice,700);assert.deepEqual(acquisition.payload.bonuses.map(b=>b.amount),[7000,5000,3500]);
 const classic=structuredClone(s);classic.mode='classic';assert.deepEqual(decide(classic,actor,{type:'place',tile:'8D'}).find(e=>e.type==='AcquisitionStarted').payload.bonuses.map(b=>b.amount),[7000,3500]);
 s.board=Object.fromEntries(TILES.slice(0,11).map(t=>[t,'imperial']));s.phase='buy';s.deck=[];s.ending=false;s=step(s,actor,{type:'declareEnd'});
 const settled=decide(s,actor,{type:'endTurn'}).find(e=>e.type==='GameSettled');assert.deepEqual(settled.payload.bonuses.map(b=>b.amount),[9000,6200,4500]);assert.equal(settled.payload.results.length,3);
});
