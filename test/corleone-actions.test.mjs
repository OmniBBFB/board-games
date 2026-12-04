import assert from 'node:assert/strict';
import test from 'node:test';
import {createBoard} from '../server/corleone.mjs';
import {familyAction, familyView} from '../server/corleone/actions.mjs';
import {settle} from '../server/corleone/settlement.mjs';
import {nextAct} from '../server/corleone/entracte.mjs';
import {describeStep} from '../server/corleone/turn.mjs';

const money = (id,value) => ({id,kind:'money',value});
const job = id => ({id,kind:'job',type:'shakedown',color:'blue'});
function fixture() {
  return {
    act:1, turn:0, first:0, phase:'familyBusiness', board:createBoard(2),
    players:['a','b'].map(id => ({id, reserve:['thug','don'], hand:[], suitcase:[], playedAllies:[]})),
    piles:{money:[], goods:[], jobDiscard:[], removed:[]}, decks:{jobs:[job('j1'),job('j2')]},
    publicJobs:[job('public'),null], allies:[],
  };
}

test('front benefits use the active family’s chosen order, including the controller on the final placement', () => {
  let s = fixture();
  s.board.turfs[0].control.push('b');
  s.players[0].reserve = ['thug'];
  s = familyAction(s,'a',{type:'place',figure:'thug',space:'printed-1',controllerFirst:true});
  assert.throws(() => familyAction(s,'a',{type:'useIcon',icon:'job'}));
  s = familyAction(s,'b',{type:'useIcon',icon:'job'});
  assert.equal(familyView(s,'a').offeredJobs,undefined);
  assert.deepEqual(familyView(s,'b').offeredJobs.map(c=>c.id), ['j2','j1']);
  s = familyAction(s,'b',{type:'keepJob',card:'j1'});
  s = familyAction(s,'a',{type:'useIcon',icon:'job'},()=>0);
  assert.deepEqual(s.players.map(p=>p.hand.map(c=>c.id)),[['j2'],['j1']]);
  assert.equal(s.turn,1);
});

test('family can use park after collecting cash and actor selects back effects in any order', () => {
  let s = fixture();
  s.piles.money.push(money('one',1));
  s = familyAction(s,'a',{type:'place',figure:'don',space:0});
  s = familyAction(s,'a',{type:'useIcon',icon:'money1'});
  s = familyAction(s,'a',{type:'useIcon',icon:'suitcase',cards:['one']});
  s = familyAction(s,'a',{type:'skipIcon',icon:'booze'});
  assert.deepEqual(s.players[0].suitcase,[money('one',1)]);
  assert.equal(familyView(s,'b').revealedMoney.value,1);
});

test('Shakedown pays exact goods, leaves the public slot empty, and can bank the reward immediately', () => {
  let s = fixture();
  s.players[0].hand = ['gun','booze','narcotics'].map(good => ({kind:'good',good,id:good}));
  s.piles.money.push(money('lower',3));
  s = familyAction(s,'a',{type:'completeJob',card:'public',cards:['booze','gun','narcotics'],
    space:'printed-7',rewardFirst:true});
  assert.deepEqual(familyView(s,'a').icons,['suitcase']);
  assert.deepEqual(s.players[0].hand,[money('lower',3)]);
  s = familyAction(s,'a',{type:'useIcon',icon:'suitcase',cards:['lower']});
  assert.equal(s.publicJobs[0],null);
  assert.deepEqual(s.players[0].suitcase.map(c=>c.id),['public','lower']);
  assert.equal(s.players[0].reserve.length,2);
});

test('printed act identifies an ally even when played later, and a used ally is out of hand', () => {
  let s = fixture(); s.act = 4;
  s.players[0].hand.push({id:'ii-1',kind:'ally',act:2,type:'familyAccountant'},money('x',2),money('y',3));
  s = familyAction(s,'a',{type:'playAlly',card:'ii-1'});
  for (const id of ['x','y']) s = familyAction(s,'a',{type:'useIcon',icon:'suitcase',cards:[id]});
  assert.equal(s.players[0].playedAllies.length,1);
  assert.equal(s.players[0].suitcase.length,2);
  assert.equal(s.turn,1);
});

test('last action flows into bidding and final scoring across four acts with fixture decks', () => {
  let s = fixture();
  s.businessDefinitions = {};
  s.decks.businesses = {blue:['blue'], red:['red4','red3']};
  s.decks.allies = {2:[],3:[]};
  for (const tile of ['blue','red4','red3']) s.businessDefinitions[tile] = {front:[],back:[]};
  for (let act=1; act<=4; act++) {
    while (s.phase === 'familyBusiness') {
      const p = s.players[s.turn];
      const figure = p.reserve[0];
      const occupied = s.board.placements.map(p => p.space);
      const space = figure === 'thug' ? s.board.turfs.flatMap(t=>t.businesses).find(b=>!occupied.includes(b))
        : [0,2,3,5,6,8,10,13].find(i=>!occupied.includes(i));
      s = familyAction(s,p.id,{type:'place',figure,space,controllerFirst:false});
      while (s.action) {
        const group = s.action.groups[0];
        s = familyAction(s,group.id,{type:'skipIcon',icon:group.icons[0]});
      }
    }
    while (s.phase === 'turfWar') s = settle(s,s.markerOwner,{type:'controlMarker',replacement:null});
    if (act < 4) {
      for (const p of s.players) s = settle(s,p.id,{type:'bid',cards:[]});
      s = nextAct(s,()=>0);
    }
  }
  assert.equal(s.phase,'finished');
  assert.ok(s.winners.length);
});

test('temporary business deck deals each known tile once and supports every opening in acts I–IV', async () => {
  const {components, missingComponents, startGame} = await import('../server/corleone/setup.mjs');
  assert.deepEqual(missingComponents(), []);
  assert.ok(components.businesses.entries.every(b=>b.count===null));
  for (const n of [2,3,4]) {
    const seats = Array.from({length:n},(_,id)=>({id}));
    let s = startGame(seats,components,()=>0);
    const dealtJobs = [...s.decks.jobs,...s.publicJobs,...s.players.flatMap(p=>p.hand.filter(c=>c.kind==='job'))];
    assert.equal(dealtJobs.length,44);
    for (const color of ['yellow','green','gray','blue']) assert.equal(dealtJobs.filter(c=>c.color===color).length,11);
    assert.equal(s.piles.money.length,120-3*n);
    assert.equal(s.piles.goods.length,32);
    for (let act=2;act<=4;act++) {
      s.phase='entracte';
      s=nextAct(s,()=>0);
    }
    const tiles=[...s.decks.businesses.blue,...s.decks.businesses.red,
      ...s.board.turfs.flatMap(t=>t.businesses.slice(1))];
    assert.equal(tiles.length,6);
    assert.equal(new Set(tiles).size,6);
    assert.equal(s.decks.businesses.red.length,0);
  }
  assert.throws(()=>startGame(Array.from({length:5},(_,id)=>({id}))), /5人局需要5块/);
});

test('recorded room commands replay private job selection without leaking offers or changing shuffles', async () => {
  const {decide,project,replay} = await import('../server/corleone/room.mjs');
  const game = fixture();
  game.decks.jobs = [];
  game.piles.jobDiscard = ['secret-1','secret-2','secret-3'].map(job);
  const events = [
    {type:'RoomCreated',payload:{gameType:'corleone',name:'test',host:{id:'a'}}},
    {type:'PlayerJoined',payload:{player:{id:'b'}}},
    {type:'CorleoneStarted',payload:{game}},
  ];
  function act(actor,command) { events.push(...decide(replay(events),actor,command)); }
  act('a',{type:'place',figure:'thug',space:'printed-1'});
  act('a',{type:'useIcon',icon:'job'});
  const original = replay(events);
  const restored = replay(JSON.parse(JSON.stringify(events)));
  assert.deepEqual(restored,original);
  assert.equal(events.at(-1).payload.draws.length,2);
  assert.ok(!JSON.stringify(project(restored,'b')).includes('secret-'));
  const offers = project(restored,'a').offeredJobs.map(c => c.id);
  act('a',{type:'undoStep'});
  act('a',{type:'useIcon',icon:'job'});
  assert.deepEqual(project(replay(events),'a').offeredJobs.map(c=>c.id),offers);
  act('a',{type:'keepJob',card:offers[0]});
  const ready = replay(events);
  assert.equal(project(ready,'a').players[0].hand.length,1);
  assert.equal(project(ready,'b').turn.canUndo,false);
  assert.equal(project(ready,'b').turn.ready,true);
  assert.throws(()=>decide(ready,'b',{type:'endTurn'}));
  assert.throws(()=>decide(ready,'b',{type:'undoStep'}));
  assert.throws(()=>decide(ready,'a',{type:'place',figure:'don',space:0}));
  for(let i=0;i<3;i++)act('a',{type:'undoStep'});
  assert.deepEqual(replay(events).game,game);
  act('a',{type:'place',figure:'thug',space:'printed-1'});
  act('a',{type:'useIcon',icon:'job'});
  assert.deepEqual(project(replay(events),'a').offeredJobs.map(c=>c.id),offers);
  act('a',{type:'keepJob',card:offers[1]});
  act('a',{type:'endTurn'});
  const committed = replay(events);
  const observer = project(committed,'b');
  assert.equal(observer.turn,null);
  assert.equal(observer.actingPlayerId,'b');
  assert.equal(observer.turnLog[0].steps.length,3);
  assert.ok(!JSON.stringify(observer).includes('secret-'));
  assert.throws(()=>decide(committed,'a',{type:'undoStep'}));
});

test('six additional base-game businesses visible on page 4 have front and back icons independent of quantity', async () => {
  const {components} = await import('../server/corleone/setup.mjs');
  const tiles = components.businesses.entries;
  assert.equal(tiles.length,6);
  assert.deepEqual(tiles[1].front,['job','money2']);
  assert.deepEqual(tiles[4].front,['exchange3']);
  assert.ok(tiles.every(t=>t.count === null && t.front.length && t.back.length));
});

test('printed ally table resolves all 18 cards by printed act', async () => {
  const {components} = await import('../server/corleone/setup.mjs');
  for (const ally of components.allies.entries) {
    const s = fixture();
    s.act = 4;
    s.river = [];
    s.players[0].hand.push({...ally,kind:'ally',id:'ally'});
    s.board.turfs[0].control.push('a');
    s.board.turfs[3].control.push('b');
    s.board.placements.push({family:'b',figure:'thug',space:'printed-1',turfs:[1]});
    let space = ally.type === 'unionBoss' ? 'printed-4' : 10;
    const result = familyAction(s,'a',{type:'playAlly',card:'ally',space,turf:1,
      target:'printed-1',destination:'printed-5',controllerFirst:true});
    assert.equal(result.players[0].playedAllies.length,1);
    if (ally.type === 'unionBoss') {
      assert.deepEqual(result.action.groups.map(g=>g.icons.length),[1,ally.act]);
    } else if (ally.type === 'mayor') {
      assert.equal(result.board.turfs[0].control.length,ally.act === 1 ? 1 : 2);
      assert.equal(Boolean(result.action),ally.act !== 2);
    } else if (ally.type === 'policeChief') {
      assert.equal(result.river.length,ally.act === 1 ? 0 : 1);
      if (ally.act === 1) assert.equal(result.board.placements.find(p=>p.family==='b').space,'printed-5');
    } else {
      assert.deepEqual(result.action.groups[0].icons,
        Array(ally.repeat === 'controlledTurfs' ? 1 : ally.repeat).fill(ally.effect));
    }
  }
});

test('per-turf ally income uses the current controller and the printed destination', () => {
  for (const [act,type] of [[1,'smallTimeBookie'],[2,'policeEvidenceManager'],[3,'hollywoodProducer']]) {
    const game = fixture();
    game.players[0].hand.push({kind:'ally',act,type,id:'card'});
    game.board.turfs[0].control.push('a','b');
    game.board.turfs[1].control.push('b','a');
    game.piles.money = [money('one',1),money('five',5)];
    game.piles.goods.push({kind:'good',good:'gun',id:'g'});
    let s = familyAction(game,'a',{type:'playAlly',card:'card'});
    const [icon] = s.action.groups[0].icons;
    if (act === 2) assert.throws(()=>familyAction(s,'a',{type:'useIcon',icon,good:'narcotics'}));
    s = familyAction(s,'a',{type:'useIcon',icon,good:'gun'});
    assert.equal(s.turn,1);
    const player = s.players[0];
    assert.deepEqual(player.hand.map(c=>c.id), act===1 ? [] : [act===2?'g':'five']);
    assert.deepEqual(player.suitcase.map(c=>c.id),act===1?['one']:[]);
  }
});

test('each printed job can resolve its payment, effect, responses and exact money reward', async () => {
  const {components} = await import('../server/corleone/setup.mjs');
  for (const def of components.jobs.entries.filter(j=>j.type!=='shakedown')) {
    let s = fixture();
    s.river = [];
    s.publicJobs[0] = {...def,id:'job',kind:'job'};
    const me = s.players[0], other = s.players[1];
    me.hand.push(...def.cost.map((good,i)=>({kind:'good',good,id:'cost'+i})),money('bank',5));
    other.hand.push(money('discard',1));
    other.suitcase.push(money('stolen',3));
    s.board.placements.push({figure:'thug',family:'b',space:'printed-2',turfs:[2]},
      {figure:'don',family:'a',space:0,turfs:[5,3]});
    s.piles.money.push(...def.moneyCards.map((v,i)=>money('reward'+i,v)));
    s = familyAction(s,'a',{type:'completeJob',card:'job',cards:def.cost.map((_,i)=>'cost'+i),rewardFirst:false});
    const cmd = {type:'useIcon',icon:def.type,target:'printed-2',destination:'printed-7',
      targets:['printed-2'],victim:'b',turf:2,cards:['bank']};
    if (def.type==='muscleIn') Object.assign(cmd,{target:0,destination:5});
    s = familyAction(s,'a',cmd);
    if (def.type==='cantRefuse') {
      assert.throws(()=>familyAction(s,'a',{type:'useIcon',icon:'offerDiscard',cards:['discard']}));
      s=familyAction(s,'b',{type:'useIcon',icon:'offerDiscard',cards:['discard']});
      const before=s, pick={type:'useIcon',icon:'pickDiscard',pick:'discard'};
      s=familyAction(s,'a',pick);
      assert.deepEqual(describeStep(before,s,'a',pick).gained,['money3']);
      assert.ok(s.players[0].suitcase.some(c=>c.id==='discard'));
    } else if (def.type==='extortion') {
      const before=s, give={type:'useIcon',icon:'giveCash',cards:['stolen']};
      s=familyAction(s,'b',give);
      assert.deepEqual(describeStep(before,s,'b',give).otherIncome,[{id:'a',gained:['money3','money3'],deposited:[]}]);
      assert.ok(s.players[0].hand.some(c=>c.id==='stolen'));
    } else if (def.type==='backroomDeal') assert.ok(s.players[0].suitcase.some(c=>c.id==='bank'));
    else if (def.type==='intimidation') assert.deepEqual(s.board.turfs[1].control,['a']);
    else if (def.type==='muscledOut') assert.ok(s.board.placements.some(p=>p.space==='printed-7'));
    else if (def.type==='muscleIn') {
      assert.ok(s.board.placements.some(p=>p.family==='a' && p.space===5));
      while (s.action) {
        s=familyAction(s,'a',{type:'skipIcon',icon:s.action.groups[0].icons[0]});
      }
    } else assert.equal(s.river.length,1);
    assert.deepEqual(s.players[0].hand.filter(c=>c.id.startsWith('reward')).map(c=>c.value),def.moneyCards);
    assert.ok(s.players[0].suitcase.some(c=>c.id==='job'));
    assert.equal(s.turn,1);
    assert.equal(s.piles.money.length,0);
  }
});

test('job reward selection is validated and paid only at its chosen point, including legacy replay and undo', async () => {
  const {decide,project,replay}=await import('../server/corleone/room.mjs');
  const game=fixture();
  game.publicJobs[0]={id:'deal',kind:'job',type:'backroomDeal',color:'yellow'};
  const goods=['x','y'].map(id=>({kind:'good',good:'booze',id}));
  game.players[0].hand=goods;
  game.piles.money=[money('two',2),money('one',1)];
  const start=[
    {type:'RoomCreated',payload:{name:'赏金',host:{id:'a'}}},
    {type:'PlayerJoined',payload:{player:{id:'b'}}},
    {type:'CorleoneStarted',payload:{game}},
  ];
  const cmd={type:'completeJob',card:'deal',cards:['x','y'],rewardFirst:true};
  for(const rewardCount of [-1,3,0.5,null,'1']){
    assert.throws(()=>decide(replay(start),'a',{...cmd,rewardCount}),/赏金张数/);
  }
  for(const rewardCount of [0,1,2]){
    for(const rewardFirst of [true,false]){
      const events=[...start];
      const act=command=>events.push(...decide(replay(events),'a',command));
      act({...cmd,rewardCount,rewardFirst});
      const afterPayment=replay(events);
      const bills=game.piles.money.slice(0,rewardCount);
      assert.deepEqual(afterPayment.game.players[0].hand,rewardFirst?bills:[]);
      assert.deepEqual(project(afterPayment,'a').icons,['backroomDeal']);
      act({type:'useIcon',icon:'backroomDeal',cards:[]});
      const result=replay(JSON.parse(JSON.stringify(events)));
      assert.deepEqual(result.game.players[0].hand,bills);
      assert.equal(project(result,'a').turn.ready,true);
      act({type:'undoStep'});
      assert.deepEqual(replay(events).game,afterPayment.game);
    }
  }
  const oldStep=command=>({type:'CorleoneStep',payload:{actor:'a',command,draws:[],automaticControlIncome:true}});
  const old=[...start,oldStep(cmd)];
  assert.deepEqual(project(replay(old),'a').icons,['money2','money2']);
  old.push(oldStep({type:'useIcon',icon:'money2'}),oldStep({type:'useIcon',icon:'money2'}));
  assert.deepEqual(project(replay(old),'a').icons,['backroomDeal']);
});

test('2–4 families finish all four acts using the six-tile configuration', async () => {
  const {components,startGame} = await import('../server/corleone/setup.mjs');
  for (const count of [2,3,4]) {
    const seats = Array.from({length:count},(_,i)=>({id:'seat'+i}));
    let s=startGame(seats,components,()=>0);
    let steps=0;
    while (s.phase!=='finished') {
      assert.ok(++steps<1000);
      if (s.phase==='familyBusiness') {
        const actor=s.players[s.turn];
        if (s.action) {
          const group=s.action.groups[0];
          s=familyAction(s,group.id,{type:'skipIcon',icon:group.icons[0]});
        } else {
          const figure=actor.reserve[0];
          const space=figure==='thug'
            ? s.board.turfs.flatMap(t=>t.businesses).find(id=>!s.board.placements.some(p=>p.space===id))
            : familyView(s,actor.id).spaces.find(p=>p.available).space;
          s=familyAction(s,actor.id,{type:'place',figure,space,controllerFirst:false});
        }
      } else if (s.phase==='turfWar') s=settle(s,s.markerOwner,{type:'controlMarker',replacement:null});
      else if (s.phase==='bid') {
        const seat=s.bids.indexOf(null);
        s=settle(s,s.players[seat].id,{type:'bid',cards:[]});
      } else if (s.phase==='tribute') {
        const limit=[5,5,6,2][s.act-1];
        const p=s.players.find(p=>p.hand.length>limit);
        s=settle(s,p.id,{type:'tribute',cards:p.hand.slice(limit).map(c=>c.id)});
      } else if (s.phase==='entracte') s=nextAct(s,()=>0);
      else assert.fail(s.phase);
    }
    assert.equal(s.act,4);
    assert.ok(s.winners.length);
  }
});


test('only the controller receives fixed goods automatically, at the order chosen by the acting family', async () => {
  const {decide,project,replay} = await import('../server/corleone/room.mjs');
  const game = fixture();
  game.board.turfs[1].control.push('b');
  game.piles.goods.push(...['one','two'].map(id=>({kind:'good',good:'bloodMoney',id})));
  const events = [
    {type:'RoomCreated',payload:{name:'收益',host:{id:'a'}}},
    {type:'PlayerJoined',payload:{player:{id:'b'}}},
    {type:'CorleoneStarted',payload:{game}},
  ];
  const act = (id,command) => events.push(...decide(replay(events),id,command));
  const placement = {type:'place',figure:'thug',space:'printed-2'};
  assert.throws(()=>decide(replay(events),'a',placement), /领取收益的先后/);
  act('a',{...placement,controllerFirst:false});
  const placed = replay(events);
  assert.deepEqual(project(placed,'a').icons,['bloodMoney']);
  assert.deepEqual(placed.game.players.map(p=>p.hand.length),[0,0]);
  act('a',{type:'useIcon',icon:'bloodMoney'});
  const settled = replay(JSON.parse(JSON.stringify(events)));
  assert.equal(project(settled,'a').turn.ready,true);
  assert.deepEqual(settled.game.players.map(p=>p.hand.map(c=>c.id)),[['one'],['two']]);
  assert.deepEqual(project(settled,'b').turn.steps.at(-1).otherIncome,
    [{id:'b',gained:['bloodMoney'],deposited:[]}]);
  act('a',{type:'undoStep'});
  assert.deepEqual(replay(events).game,placed.game);
  act('a',{type:'undoStep'});
  act('a',{...placement,controllerFirst:true});
  const controllerFirst = replay(events);
  assert.deepEqual(controllerFirst.game.players.map(p=>p.hand.map(c=>c.id)),[[],['one']]);
  assert.deepEqual(project(controllerFirst,'a').icons,['bloodMoney']);

  const legacy = events.slice(0,3);
  legacy.push({type:'CorleoneStep',payload:{actor:'a',command:{...placement,controllerFirst:false},draws:[]}});
  legacy.push({type:'CorleoneStep',payload:{actor:'a',command:{type:'useIcon',icon:'bloodMoney'},draws:[]}});
  assert.deepEqual(project(replay(legacy),'b').icons,['bloodMoney']);
});

test('the controller takes the first-player marker and cash without a separate action', () => {
  const game = fixture();
  game.board.turfs[2].control.push('b');
  game.piles.money.push(money('one',1),money('two',1));
  for (const controllerFirst of [true,false]) {
    let s = familyAction(game,'a',{type:'place',figure:'thug',space:'printed-3',controllerFirst});
    assert.equal(familyView(s,'a').firstPlayerId,controllerFirst?'b':'a');
    assert.deepEqual(familyView(s,'a').icons,['first','money1']);
    assert.equal(s.players[1].hand.length,controllerFirst?1:0);
    s = familyAction(s,'a',{type:'useIcon',icon:'first'});
    s = familyAction(s,'a',{type:'useIcon',icon:'money1'});
    assert.equal(familyView(s,'a').firstPlayerId,controllerFirst?'a':'b');
    assert.deepEqual(s.players.map(p=>p.hand.length),[1,1]);
    assert.equal(s.action,undefined);
  }
});

test('legacy automatic handoffs replay; a new final action waits for its owner after the controller responds', async () => {
  const {decide,project,replay} = await import('../server/corleone/room.mjs');
  const game = fixture();
  game.players.forEach(p => { p.reserve=['thug']; });
  game.board.turfs[0].control.push('a');
  const events = [
    {type:'RoomCreated',payload:{name:'旧牌桌',host:{id:'a'}}},
    {type:'PlayerJoined',payload:{player:{id:'b'}}},
    {type:'CorleoneStarted',payload:{game}},
    {type:'CorleoneAction',payload:{actor:'a',command:{type:'place',figure:'thug',space:'printed-2'},draws:[]}},
    {type:'CorleoneAction',payload:{actor:'a',command:{type:'skipIcon',icon:'bloodMoney'},draws:[]}},
  ];
  const act=(id,command)=>events.push(...decide(replay(events),id,command));
  assert.equal(project(replay(events),'b').actingPlayerId,'b');
  act('b',{type:'place',figure:'thug',space:'printed-1',controllerFirst:false});
  act('b',{type:'skipIcon',icon:'job'});
  assert.equal(project(replay(events),'a').actingPlayerId,'a');
  act('a',{type:'useIcon',icon:'job'});
  assert.equal(project(replay(events),'b').offeredJobs,undefined);
  act('a',{type:'keepJob',card:'j1'});
  const ready=replay(events);
  assert.equal(ready.game.phase,'familyBusiness');
  assert.equal(project(ready,'b').turn.owner,'b');
  assert.throws(()=>decide(ready,'a',{type:'endTurn'}));
  act('a',{type:'undoStep'});
  assert.equal(project(replay(events),'a').offeredJobs.length,2);
  act('a',{type:'keepJob',card:'j2'});
  act('b',{type:'endTurn'});
  const settled=replay(JSON.parse(JSON.stringify(events)));
  assert.equal(settled.game.phase,'bid');
  assert.equal(settled.turnLog[0].steps.at(-1).actor,'a');
});
