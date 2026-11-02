import test from 'node:test';
import assert from 'node:assert/strict';
import {applyEvent,decide,project,replay,actingPlayer,newSetup,TILE_CONFIGURATION,VALUES,controls,terrain,legalMoves} from '../server/survive.mjs';
import {ISLAND,CELLS,neighbours} from '../public/island/geometry.js';

const user=i=>({id:'player-'+i,nickname:'朋友'+i});
function lobby(count=3){let s=applyEvent(null,{type:'RoomCreated',payload:{name:'测试海岛',gameType:'survive',host:user(0)}});for(let i=1;i<count;i++)s=applyEvent(s,{type:'PlayerJoined',payload:{player:user(i)}});return s;}
function run(s,command,actor=actingPlayer(s),options){return decide(s,actor,command,options).reduce(applyEvent,s);}
function start(count=3){return run(lobby(count),{type:'start'});}
function setupGame(count=3){let s=start(count);while(s.phase==='setupExplorers'){const v=project(s,actingPlayer(s));s=run(s,{type:'placeExplorer',pieceId:v.self.reserve[0].id,to:v.self.choices[0]});}while(s.phase==='setupRafts')s=run(s,{type:'placeRaft',to:project(s,actingPlayer(s)).self.choices[0]});return s;}
function fixture(){const s=setupGame();s.tiles=[];s.creatures.forEach(c=>c.cell=null);s.rafts.forEach(b=>b.cell=null);s.explorers.forEach((p,i)=>{p.cell=i%2?'D4':'J9';p.raftId=null;});return s;}
const my=(s,i=0)=>s.explorers.find(e=>e.owner==='player-'+i);
function assertPrivate(v){for(const e of v.explorers)assert.equal('value'in e,false);for(const tile of v.tiles){assert.equal('back'in tile,false);assert.equal('id'in tile,false);}for(const p of v.players)assert.equal('cards'in p,false);assert.equal(v.queue,undefined);}

test('2024 physical tile backs, treasure values and hex topology',()=>{
 assert.deepEqual(VALUES,[1,1,2,2,3,3,4,4,5,5]);assert.equal(ISLAND.length,40);assert.equal(new Set(ISLAND).size,40);assert.ok(!ISLAND.includes('G7'));
 assert.deepEqual(Object.values(TILE_CONFIGURATION).map(back=>Object.values(back).reduce((n,count)=>n+count,0)),[16,16,8]);
 for(const cell of CELLS)for(const n of neighbours(cell.id))assert.ok(neighbours(n).includes(cell.id));
 const s=start();assert.equal(s.tiles.length,40);assert.deepEqual(s.creatures.reduce((counts,c)=>(counts[c.kind]=(counts[c.kind]||0)+1,counts),{}),{serpent:5,shark:6,kaiju:2});
});
test('two players place two colors and twenty explorers each, then four rafts each',()=>{
 const s=setupGame(2);assert.equal(s.phase,'action');assert.equal(s.explorers.length,40);assert.equal(s.rafts.filter(b=>b.cell).length,8);
 for(const p of s.players){const crew=s.explorers.filter(e=>e.owner===p.id);assert.equal(new Set(crew.map(e=>e.color)).size,2);assert.equal(crew.reduce((n,e)=>n+e.value,0),60);}assertPrivate(project(s,s.hostId));
});
test('five-player setup fills every island tile before the last ten explorers stack',()=>{
 let s=start(5);for(let n=0;n<50;n++){const v=project(s,actingPlayer(s)),occupied=new Set(s.explorers.filter(e=>e.cell).map(e=>e.cell));if(n<40)assert.ok(v.self.choices.every(id=>!occupied.has(id)));s=run(s,{type:'placeExplorer',pieceId:v.self.reserve[0].id,to:v.self.choices[0]});}
 assert.equal(s.phase,'setupRafts');assert.equal(new Set(s.explorers.map(e=>e.cell)).size,40);assert.ok(ISLAND.every(id=>s.explorers.filter(e=>e.cell===id).length<=2));
});
test('values disappear immediately after placement and never reappear in active projections',()=>{
 let s=start();const actor=actingPlayer(s),v=project(s,actor),id=v.self.reserve[0].id;assert.equal(typeof v.self.reserve[0].value,'number');s=run(s,{type:'placeExplorer',pieceId:id,to:v.self.choices[0]});assert.equal(project(s,actor).self.reserve.some(e=>e.id===id),false);assertPrivate(project(s,actor));
 s=setupGame();s.players[0].cards.push({id:'private-card',kind:'repellent'});assert.equal(project(s,'player-1').self.cards.length,0);assert.equal(project(s,'player-1').players[0].cardCount,1);assert.equal(JSON.stringify(project(s,'player-1')).includes('private-card'),false);assert.equal(project(s,'player-0').self.reserve.length,0);
});
test('three shared action points allow swimming then walking with the same explorer',()=>{
 let s=fixture(),p=my(s);p.cell='G5';s.tiles=[{id:'land',cell:'G6',terrain:'forest',back:'shark'},{id:'land2',cell:'G7',terrain:'forest',back:'shark'}];
 s=run(s,{type:'move',pieceId:p.id,to:'G6'});assert.equal(s.steps,2);assert.ok(s.swam.includes(p.id));s=run(s,{type:'move',pieceId:p.id,to:'G7'});assert.equal(s.steps,1);assert.throws(()=>run(s,{type:'move',pieceId:p.id,to:'G8'}),/游泳/);
 const another=s.explorers.find(e=>e.owner===s.hostId&&e.id!==p.id);another.cell='H5';assert.doesNotThrow(()=>run(s,{type:'move',pieceId:another.id,to:'H6'}));
});
test('swimming into a raft automatically boards with no second action cost; adjacent raft transfer is walking',()=>{
 let s=fixture(),p=my(s);p.cell='G5';s.rafts[0].cell='G6';s.rafts[1].cell='G7';s=run(s,{type:'move',pieceId:p.id,to:'G6'});assert.equal(my(s).raftId,'raft-1');assert.equal(s.steps,2);s=run(s,{type:'move',pieceId:p.id,to:'G7'});assert.equal(my(s).raftId,'raft-2');assert.equal(s.steps,1);
});
test('raft control allows a tie against each opponent but rejects a minority',()=>{
 let s=fixture(),boat=s.rafts[0];boat.cell='G6';for(const owner of s.players){const p=my(s,s.players.indexOf(owner));p.cell=boat.cell;p.raftId=boat.id;}assert.equal(controls(s,s.hostId,boat),true);
 s.explorers.find(p=>p.owner==='player-1'&&p.id!==my(s,1).id).raftId=boat.id;assert.equal(controls(s,s.hostId,boat),false);assert.throws(()=>run(s,{type:'move',pieceId:boat.id,to:'G7'}),/控制/);
});
test('every holder of any skill gets the same attack response; passing and repelling are replayable',()=>{
 let s=fixture(),victim=my(s,1);victim.cell='G7';s.players[1].cards=[{id:'non-counter',kind:'dolphin'}];const shark=s.creatures.find(c=>c.kind==='shark');shark.cell='G6';s.phase='creature';s.die={kind:'shark',remaining:2,moved:false,pieceId:null,resume:'endTurn'};
 let events=decide(s,s.hostId,{type:'moveCreature',pieceId:shark.id,to:'G7'}),next=events.reduce(applyEvent,structuredClone(s));assert.equal(next.phase,'response');assert.equal(actingPlayer(next),'player-1');assert.deepEqual(events.reduce(applyEvent,structuredClone(s)),next);assertPrivate(project(next,s.hostId));
 assert.throws(()=>run(next,{type:'respond',cardId:'non-counter'}),/不能反制/);next=run(next,{type:'respond'});assert.equal(next.explorers.find(e=>e.id===victim.id).status,'eliminated');
 s.players[1].cards=[{id:'counter',kind:'repellent'}];next=run(s,{type:'moveCreature',pieceId:shark.id,to:'G7'});next=run(next,{type:'respond',cardId:'counter'});assert.equal(next.explorers.find(e=>e.id===victim.id).status,'active');assert.equal(next.creatures.find(c=>c.id===shark.id).cell,null);
});
test('sea serpent attacks have no ineffective response window',()=>{
 let s=fixture(),victim=my(s,1);victim.cell='G7';s.players[1].cards=[{id:'counter',kind:'repellent'}];const serpent=s.creatures[0];serpent.cell='G6';s.phase='creature';s.die={kind:'serpent',remaining:1,moved:false,pieceId:null,resume:'endTurn'};s=run(s,{type:'moveCreature',pieceId:serpent.id,to:'G7'});assert.notEqual(s.phase,'response');assert.equal(s.explorers.find(e=>e.id===victim.id).status,'eliminated');
});
test('raft arrival with excess swimmers asks the active player to allocate seats',()=>{
 let s=fixture();s.rafts[0].cell='G6';const swimmers=s.explorers.slice(0,4);swimmers.forEach(p=>p.cell='G7');s=run(s,{type:'move',pieceId:'raft-1',to:'G7'});assert.equal(s.phase,'boarding');
 for(const p of swimmers.slice(1))s=run(s,{type:'boardExplorer',pieceId:p.id});assert.equal(s.phase,'action');assert.equal(s.explorers.find(e=>e.id===swimmers[0].id).raftId,null);assert.equal(s.explorers.filter(e=>e.raftId==='raft-1').length,3);
});
test('kaiju destroys rafts and asks the active player where to push each explorer',()=>{
 let s=fixture(),victim=my(s,1);victim.cell='G7';victim.raftId='raft-1';s.rafts[0].cell='G7';const kaiju=s.creatures.find(c=>c.kind==='kaiju');kaiju.cell='G6';s.phase='creature';s.die={kind:'kaiju',remaining:2,moved:false,pieceId:null,resume:'endTurn'};s=run(s,{type:'moveCreature',pieceId:kaiju.id,to:'G7'});assert.equal(s.phase,'relocation');assert.equal(s.rafts[0].cell,null);assert.equal(project(s,s.hostId).self.relocations[0].id,victim.id);s=run(s,{type:'relocate',pieceId:victim.id,to:'G8'});assert.equal(s.explorers.find(e=>e.id===victim.id).cell,'G8');assert.equal(s.players[s.turn].id,'player-1');
});
test('sink order is beach, forest, mountain; ability faces stay private',()=>{
 let s=setupGame();s=run(s,{type:'endAction'});const wrong=s.tiles.find(t=>t.terrain==='mountain');assert.throws(()=>run(s,{type:'sink',to:wrong.cell}),/最薄/);const tile=s.tiles.find(t=>t.terrain==='beach'&&t.back==='dolphin');s=run(s,{type:'sink',to:tile.cell});assert.ok(s.players[0].cards.some(c=>c.id===tile.id));assertPrivate(project(s,s.players[1].id));assert.equal(JSON.stringify(project(s,s.players[1].id)).includes(tile.id),false);
});
test('players with no explorers at turn start sink twice, then still move creatures',()=>{
 let s=setupGame();s.explorers.filter(p=>p.owner===s.hostId).forEach(p=>{p.status='rescued';p.cell=null;});s.noAdventurers=true;s=run(s,{type:'endAction'});assert.equal(s.sinksLeft,2);const tile=s.tiles.find(t=>t.terrain==='beach'&&t.back==='paddles');s=run(s,{type:'sink',to:tile.cell});assert.equal(s.phase,'sink');assert.equal(s.sinksLeft,1);
});
test('skill movements cost no ordinary steps and dolphin ignores normal swimming cap',()=>{
 let s=fixture(),p=my(s);p.cell='G5';s.swam=[p.id];s.players[0].cards=[{id:'skill',kind:'dolphin'}];s=run(s,{type:'useAbility',cardId:'skill',pieceId:p.id});s=run(s,{type:'move',pieceId:p.id,to:'G6'});assert.equal(s.steps,3);s=run(s,{type:'move',pieceId:p.id,to:'G7'});assert.equal(s.phase,'action');assert.equal(s.steps,3);assert.ok(s.swam.includes(p.id));
});
test('third volcano ends immediately with rescued totals and shared ranks only',()=>{
 let s=fixture();s.tiles=[{id:'last-volcano',cell:'G5',terrain:'mountain',back:'volcano'}];s.volcanoCells=['E5','F5'];s.phase='sink';s.sinksLeft=1;my(s).status='rescued';my(s).cell=null;my(s).value=5;my(s,1).status='rescued';my(s,1).cell=null;my(s,1).value=5;s=run(s,{type:'sink',to:'G5'});assert.equal(s.status,'finished');assert.equal(s.volcanoCells.length,3);assert.equal(s.results.filter(r=>r.rank===1).length,2);assert.equal(s.results[0].score,5);assertPrivate(project(s,s.hostId));
});

test('paddles give a controlled raft two free steps; dive requires completely empty water',()=>{
 let s=fixture();s.rafts[0].cell='G5';s.players[0].cards=[{id:'paddles',kind:'paddles'},{id:'dive',kind:'dive'}];
 s=run(s,{type:'useAbility',cardId:'paddles',pieceId:'raft-1'});s=run(s,{type:'move',pieceId:'raft-1',to:'G6'});s=run(s,{type:'move',pieceId:'raft-1',to:'G7'});assert.equal(s.steps,3);assert.equal(s.phase,'action');assert.equal(s.players[0].cards.length,1);
 s.creatures[0].cell='G8';assert.throws(()=>run(s,{type:'useAbility',cardId:'dive',pieceId:s.creatures[0].id,to:'G7'}),/空海水/);s=run(s,{type:'useAbility',cardId:'dive',pieceId:s.creatures[0].id,to:'H8'});assert.equal(s.creatures[0].cell,'H8');assert.equal(s.steps,3);
});
test('an ability die resolves independently and returns to action before the normal creature phase',()=>{
 let s=fixture();s.players[0].cards=[{id:'extra-die',kind:'dice'}];const serpent=s.creatures[0];serpent.cell='G5';s=run(s,{type:'useAbility',cardId:'extra-die'},s.hostId,{dice:'serpent'});assert.equal(s.phase,'creature');s=run(s,{type:'moveCreature',pieceId:serpent.id,to:'G6'});assert.equal(s.phase,'action');assert.equal(s.steps,3);assert.equal(s.die,null);assert.equal(s.players[0].cards.length,0);
});
test('a roll with no matching creature retains its public result and advances without an invalid move',()=>{
 let s=fixture();s.phase='roll';s=run(s,{type:'roll'},s.hostId,{dice:'shark'});assert.equal(s.phase,'action');assert.equal(s.die,null);assert.equal(s.players[s.turn].id,'player-1');assert.equal(project(s,s.hostId).lastRoll.kind,'shark');
});
test('a paddles move ends if newly boarded opponents take control of the raft',()=>{
 let s=fixture();s.rafts[0].cell='G5';my(s,1).cell='G6';s.players[0].cards=[{id:'paddles',kind:'paddles'}];s=run(s,{type:'useAbility',cardId:'paddles',pieceId:'raft-1'});s=run(s,{type:'move',pieceId:'raft-1',to:'G6'});assert.equal(s.phase,'action');assert.equal(s.skill,null);assert.equal(controls(s,s.hostId,s.rafts[0]),false);assert.equal(s.steps,3);
});
test('whirlpool removes the center and neighboring water but spares adjacent land and its explorers',()=>{
 let s=fixture();s.tiles=[{id:'swirl',cell:'G6',terrain:'mountain',back:'whirlpool'},{id:'land',cell:'G7',terrain:'mountain',back:'volcano'}];my(s).cell='G7';my(s,1).cell='G5';s.rafts[0].cell='G5';my(s,1).raftId='raft-1';s.creatures[0].cell='F6';s.phase='sink';s.sinksLeft=1;s=run(s,{type:'sink',to:'G6'});assert.equal(my(s).status,'active');assert.equal(my(s,1).status,'eliminated');assert.equal(s.rafts[0].cell,null);assert.equal(s.creatures[0].cell,null);
});
test('empty creature stock and raft stock ask for a replacement instead of inventing components',()=>{
 let s=fixture();s.tiles=[{id:'spawn',cell:'G6',terrain:'beach',back:'shark'}];s.creatures.filter(c=>c.kind==='shark').forEach((c,i)=>c.cell='C'+(i+2));s.phase='sink';s.sinksLeft=1;s=run(s,{type:'sink',to:'G6'});assert.equal(s.phase,'summon');const selected=project(s,s.hostId).self.choices[0];s=run(s,{type:'summon',pieceId:selected});assert.equal(s.creatures.find(c=>c.id===selected).cell,'G6');assert.equal(s.creatures.filter(c=>c.kind==='shark'&&c.cell).length,6);
 s=fixture();s.tiles=[{id:'spawn',cell:'G6',terrain:'beach',back:'raft'}];s.rafts.forEach((b,i)=>b.cell=i===11?'B2':'C'+(i+2));s.phase='sink';s.sinksLeft=1;s=run(s,{type:'sink',to:'G6'});assert.equal(s.phase,'summonRaft');s=run(s,{type:'summon',pieceId:'raft-1'});assert.equal(s.rafts[0].cell,'G6');assert.equal(s.rafts.filter(b=>b.cell).length,12);
});
test('a repellent saves every player sharing the creature space without revealing other cards',()=>{
 let s=fixture();my(s).cell='G7';my(s,1).cell='G7';s.players[0].cards=[{id:'not-repellent',kind:'dice'}];s.players[1].cards=[{id:'repel',kind:'repellent'}];const shark=s.creatures.find(c=>c.kind==='shark');shark.cell='G6';s.phase='creature';s.die={kind:'shark',remaining:2,moved:false,pieceId:null,resume:'endTurn'};s=run(s,{type:'moveCreature',pieceId:shark.id,to:'G7'});assert.equal(actingPlayer(s),'player-0');s=run(s,{type:'respond'});assert.equal(actingPlayer(s),'player-1');s=run(s,{type:'respond',cardId:'repel'});assert.equal(my(s).status,'active');assert.equal(my(s,1).status,'active');assert.equal(s.players[0].cards[0].id,'not-repellent');
});

test('complete 2/3/4/5-player games replay every choice, response and random fact',()=>{
 for(const count of [2,3,4,5])for(let seed=0;seed<2;seed++){
   let s=lobby(count),history=[{type:'RoomCreated',payload:{name:s.name,gameType:'survive',host:user(0)}},...Array.from({length:count-1},(_,i)=>({type:'PlayerJoined',payload:{player:user(i+1)}}))];
   function step(command){const events=decide(s,actingPlayer(s),command);history.push(...events);s=events.reduce(applyEvent,s);for(const p of s.players)assertPrivate(project(s,p.id));}
   step({type:'start'});let n=0;
   while(s.status!=='finished'&&n++<1500){const v=project(s,actingPlayer(s)),phase=s.phase;let command;
     if(phase==='setupExplorers')command={type:'placeExplorer',pieceId:v.self.reserve.at(-1).id,to:v.self.choices[(n+seed)%v.self.choices.length]};
     else if(phase==='setupRafts')command={type:'placeRaft',to:v.self.choices[(n+seed)%v.self.choices.length]};
     else if(phase==='action'){const moves=v.self.moves;if(s.steps>0&&moves.length&&(n+seed)%3!==0)command=moves[(n+seed)%moves.length];else command={type:'endAction'};}
     else if(phase==='sink')command={type:'sink',to:v.self.choices[(n+seed)%v.self.choices.length]};
     else if(phase==='roll')command={type:'roll'};
     else if(phase==='creature')command=v.self.moves.length?v.self.moves[(n+seed)%v.self.moves.length]:{type:'finishCreature'};
     else if(phase==='response')command={type:'respond',cardId:v.self.cards.find(c=>c.kind==='repellent')?.id};
     else if(phase==='boarding')command={type:'boardExplorer',pieceId:v.self.choices[0]};
     else if(phase==='interactionOrder')command={type:'chooseInteraction',pieceId:v.self.choices[0]};
     else if(phase==='relocation'){const item=v.self.relocations.find(item=>item.paths.length);assert.ok(item,'A pushed piece must have a destination');command={type:'relocate',pieceId:item.id,path:item.paths[0]};}
     else if(['summon','summonRaft'].includes(phase))command={type:'summon',pieceId:v.self.choices[0]};
     else assert.fail('Unexpected phase '+phase);
     step(command);
   }
   assert.equal(s.status,'finished',count+' players did not finish');assert.deepEqual(replay(history),s);assert.ok(s.results.every(r=>r.score>=0&&r.score<=(count===2?60:30)));
 }
});
