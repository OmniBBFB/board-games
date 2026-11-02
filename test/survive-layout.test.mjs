import test from 'node:test';
import assert from 'node:assert/strict';
import {newSetup,applyEvent,decide,legalMoves,project,terrain} from '../server/survive.mjs';
import {CELLS,CELL,ISLAND,RESCUES,SHORES,neighbours,layoutFor} from '../public/island/geometry.js';

const printedRowLengths=[7,10,11,10,11,10,11,10,11,10,11,10,7];
test('playable sea and departure island match all thirteen printed row lengths',()=>{
 assert.deepEqual(Array.from({length:13},(_,row)=>CELLS.filter(c=>c.row===row).length),printedRowLengths);
 assert.equal(CELLS.length,129);
 const setup=newSetup({players:[{id:'host',color:'coral'},{id:'guest',color:'blue'}]});
 const rows=Array.from({length:13},(_,row)=>CELLS.filter(c=>c.row===row));
 const expected=[rows[1][0].id,rows[2].at(-1).id,'G7',rows[10][0].id,rows[11].at(-1).id];
 assert.deepEqual(setup.creatures.filter(c=>c.kind==='serpent').map(c=>c.cell),expected);
});

// 2024 publisher rulebook, p.2 printed serpent symbols and p.3 setup photo.
// Relative to the center, the four outer symbols are staggered, not a rectangle.
const printedStarts=['B2','C12','G7','K2','L11'];
test('new games place all five serpents on the printed 2024 starting spaces',()=>{
 const setup=newSetup({players:[{id:'host',color:'coral'},{id:'guest',color:'blue'}]});
 assert.deepEqual(setup.creatures.filter(c=>c.kind==='serpent').map(c=>c.cell).sort(),[...printedStarts].sort());
 const center=CELL.G7;
 assert.deepEqual(printedStarts.map(id=>[CELL[id].x-center.x,CELL[id].row-center.row]),[[-4.5,-5],[5,-4],[0,0],[-5,4],[4.5,5]]);
 assert.ok(printedStarts.every(id=>CELL[id]&&!ISLAND.includes(id)&&!RESCUES.includes(id)));
 assert.ok(setup.creatures.filter(c=>c.kind!=='serpent').every(c=>c.cell===null));
});
test('each outer serpent guards the corresponding rescue island from its printed sea hex',()=>{
 for(const [start,shore] of [['B2','rescue-nw'],['C12','rescue-ne'],['K2','rescue-sw'],['L11','rescue-se']]){
  assert.ok(RESCUES.includes(shore));assert.ok(neighbours(start).includes(shore),start+' must be adjacent to '+shore);
 }
});

function playing(){
 let s=applyEvent(null,{type:'RoomCreated',payload:{name:'边界',host:{id:'host',nickname:'房主'}}});
 s=applyEvent(s,{type:'PlayerJoined',payload:{player:{id:'guest',nickname:'朋友'}}});
 s=decide(s,'host',{type:'start'}).reduce(applyEvent,s);
 s.phase='action';s.tiles=[];s.creatures.forEach(c=>c.cell=null);s.explorers.forEach(p=>{p.cell=p.owner==='host'?'B2':'H6';p.status='active';});return s;
}
const printedLandingPairs={
 'rescue-nw':['B1','C1'],
 'rescue-ne':['B10','C11'],
 'rescue-sw':['K1','L1'],
 'rescue-se':['K11','L10']
};
test('each rescue island has exactly the two printed landing hexes',()=>{
 for(const [shore,labels] of Object.entries(printedLandingPairs)){
  assert.deepEqual(neighbours(shore).map(id=>CELL[id].label).sort(),[...labels].sort());
  assert.deepEqual(CELLS.filter(c=>neighbours(c.id).includes(shore)).map(c=>c.label).sort(),[...labels].sort());
 }
});
test('the extra top-row and inner second-row hexes cannot land, including dolphin movement',()=>{
 for(const [shore,labels] of Object.entries({
  'rescue-nw':['A1','B2'],'rescue-ne':['A7','B9'],
  'rescue-sw':['M1','L2'],'rescue-se':['M7','L9']
 }))for(const label of labels){
  const s=playing(),p=s.explorers.find(p=>p.owner==='host');p.cell=CELLS.find(c=>c.label===label).id;
  assert.ok(!legalMoves(s,'host').some(m=>m.pieceId===p.id&&m.to===shore));
  assert.throws(()=>decide(s,'host',{type:'move',pieceId:p.id,to:shore}),/不可到达/);
  s.phase='skillMove';s.skill={kind:'dolphin',pieceId:p.id,remaining:2,moved:false};
  assert.ok(!legalMoves(s,'host').some(m=>m.to===shore));
  assert.throws(()=>decide(s,'host',{type:'move',pieceId:p.id,to:shore}),/不可到达/);
 }
});
test('every coast entrance is reciprocal and explorers can reach all four rescue islands',()=>{
 assert.equal(SHORES.length,4);assert.ok(ISLAND.every(id=>CELLS.some(c=>c.id===id)));
 for(const shore of SHORES)for(const entrance of shore.entrances){
  assert.ok(CELL[entrance]);assert.ok(neighbours(entrance).includes(shore.id));assert.ok(neighbours(shore.id).includes(entrance));
  let s=playing(),p=s.explorers.find(p=>p.owner==='host');p.cell=entrance;
  assert.equal(terrain(s,shore.id),'rescue');assert.ok(legalMoves(s,'host').some(m=>m.pieceId===p.id&&m.to===shore.id));
  s=decide(s,'host',{type:'move',pieceId:p.id,to:shore.id}).reduce(applyEvent,s);
  assert.equal(s.explorers.find(e=>e.id===p.id).status,'rescued');assert.equal(s.steps,2);
 }
});
test('trimmed sea cannot be entered by explorers, rafts, creatures or dive abilities',()=>{
 const s=playing(),p=s.explorers.find(p=>p.owner==='host');p.cell='G2';s.rafts[0].cell='G2';s.creatures[0].cell='G2';
 assert.equal(CELL.G1,undefined);assert.deepEqual(neighbours('G1'),[]);
 for(const id of [p.id,'raft-1'])assert.throws(()=>decide(s,'host',{type:'move',pieceId:id,to:'G1'}));
 s.players[0].cards=[{id:'dive',kind:'dive'}];assert.throws(()=>decide(s,'host',{type:'useAbility',cardId:'dive',pieceId:s.creatures[0].id,to:'G1'}));
 assert.ok(!project(s,'host').self.abilityTargets.emptyWater.includes('G1'));
 s.phase='creature';s.die={kind:'serpent',remaining:1,moved:false,pieceId:null,resume:'endTurn'};
 assert.throws(()=>decide(s,'host',{type:'moveCreature',pieceId:s.creatures[0].id,to:'G1'}));
 assert.ok(!legalMoves(s,'host').some(m=>m.to==='G1'||RESCUES.includes(m.to)));
});
test('start events select the new geometry while unversioned saved games keep their old boundaries',()=>{
 const s=playing();assert.equal(s.layoutVersion,2);assert.equal(project(s,'host').layoutVersion,2);
 const setup=newSetup(s);delete setup.layoutVersion;
 const legacy=applyEvent(structuredClone(s),{type:'IslandGameStarted',payload:{...setup,first:0}});
 assert.equal(legacy.layoutVersion,1);assert.equal(project(legacy,'host').layoutVersion,1);assert.equal(layoutFor(1).cells.length,163);
 legacy.phase='action';legacy.tiles=[];legacy.creatures.forEach(c=>c.cell=null);const p=legacy.explorers.find(p=>p.owner==='host');p.status='active';p.cell='G2';
 assert.ok(legalMoves(legacy,'host').some(m=>m.pieceId===p.id&&m.to==='G1'));
 assert.equal(terrain(legacy,'B1'),'rescue');
});
