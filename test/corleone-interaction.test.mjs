import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesJobCost, placeFigure} from '../server/corleone.mjs';
import {startGame, components} from '../server/corleone/setup.mjs';
import {familyView} from '../server/corleone/actions.mjs';
import {beginSettlement, settlementView} from '../server/corleone/settlement.mjs';
import {cardMapTargets, hasAction, jobPayment, movementPlan, pickPlan} from '../public/corleone/play/interaction.js';

const seats = [{id:'a'}, {id:'b'}];
const goods = types => types.map((good,id) => ({id,kind:'good',good}));

test('job choices enumerate distinct goods spent, including optional narcotics', () => {
  for (const [cost,types,expected] of [
    [['bloodMoney','bloodMoney'], ['bloodMoney','bloodMoney','bloodMoney'], ['bloodMoney,bloodMoney']],
    [['bloodMoney','bloodMoney'], ['bloodMoney','bloodMoney','narcotics'], ['bloodMoney,bloodMoney','bloodMoney,narcotics']],
    [['bloodMoney','gun','booze'], ['bloodMoney','gun','narcotics'], ['bloodMoney,gun,narcotics']],
    [['booze','gun'], ['booze','gun','narcotics','narcotics'], ['booze,gun','booze,narcotics','gun,narcotics','narcotics,narcotics']],
    [['gun','gun'], ['narcotics','booze'], []],
  ]) {
    const hand = goods(types);
    const {choices,missing} = jobPayment(cost,hand);
    assert.deepEqual(choices.map(({ids}) => {
      assert.equal(new Set(ids).size, ids.length);
      const paid = ids.map(id => hand[id].good);
      assert.ok(matchesJobCost(cost,paid));
      return paid.sort().join(',');
    }).sort(), expected);
    assert.equal(missing.length > 0, !choices.length);
  }
});

test('first-act chief chooses a numbered turf before displacing someone', () => {
  const game = startGame(seats,components,()=>0);
  game.players[0].hand.push({id:'chief',type:'policeChief',effect:'displace',kind:'ally'});
  placeFigure(game.board,{family:'b',figure:'thug',space:'printed-2'});
  const room = familyView(game,'a'), player = room.players[0];
  const plan = fields => movementPlan(room,player,{mode:'ally',fields:{card:'chief',...fields}});
  assert.equal(plan({}).valid,false);
  assert.deepEqual(plan({}).pieces,[]);
  for (const {id} of room.board.turfs) {
    assert.equal(plan({turf:id}).valid,id!==2);
  }
  assert.equal(plan({turf:2,target:'printed-2',destination:'printed-2'}).valid,false);
  assert.equal(plan({turf:2,target:'printed-2',destination:'printed-7'}).valid,true);
});

test('mayor and Shakedown use their own legal map targets in a two-player game', () => {
  const game=startGame(seats,components,()=>0);
  game.players[0].hand.push({kind:'ally',id:'mayor',type:'mayor',effect:'control'});
  game.publicJobs[0]={kind:'job',id:'job',type:'shakedown'};
  placeFigure(game.board,{figure:'thug',family:'b',space:'printed-2'});
  placeFigure(game.board,{figure:'don',family:'b',space:0});
  const room=familyView(game,'a'), me=room.players[0];
  const mayor=cardMapTargets(room,me,{mode:'ally',fields:{card:'mayor'},space:5});
  assert.ok(mayor.spaces.includes(5));
  assert.ok(!mayor.spaces.includes(0) && !mayor.spaces.includes(1));
  assert.deepEqual(mayor.turfs,[7,6]);
  const job=cardMapTargets(room,me,{mode:'job',fields:{card:'job'}});
  assert.ok(job.spaces.includes('printed-2'));
  assert.ok(job.spaces.includes(room.board.turfs[0].businesses[1]));
});

test('settlement shows both reserves and lets only outstanding bidders select cash', () => {
  const game = startGame(seats,components,()=>0);
  for (const p of game.players) {
    p.reserve=[];
    p.suitcase=p.hand.filter(c=>c.kind==='money');
    p.hand=p.hand.filter(c=>c.kind!=='money');
  }
  const state = beginSettlement(game);
  const room = settlementView(state,'a'), player=room.players[0];
  assert.deepEqual(room.players.map(p=>p.reserve),[[],[]]);
  assert.equal(room.players[1].suitcase,undefined);
  const plan=pickPlan(room,player,{mode:'bid'});
  assert.equal(plan.max,player.suitcase.length);
  assert.ok(player.suitcase.every(plan.accept));
  assert.equal(plan.accept({kind:'job'}),false);
  player.submitted=true;
  assert.equal(hasAction(room,player.id),false);
  assert.equal(pickPlan(room,player,{mode:'bid'}),null);
});
