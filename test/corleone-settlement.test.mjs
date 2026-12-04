import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoard} from '../server/corleone.mjs';
import {beginSettlement, settle, settlementView} from '../server/corleone/settlement.mjs';

const money = (id, value) => ({id, kind: 'money', value});
const ally = id => ({id, kind: 'ally'});
const job = (id, color) => ({id, kind: 'job', color});
function fixture(act) {
  return {
    act, first: 1, board: createBoard(3), allies: act === 4 ? [] : [ally('x'), ally('y')],
    piles: {money: [], goods: [], jobDiscard: [], removed: []},
    players: ['a','b','c'].map(id => ({
      id, hand: [], suitcase: [money(id + '2', 2)], playedAllies: [],
    })),
  };
}

test('sealed bids reveal simultaneously, resolve ties from the horse head and charge recipients only', () => {
  let state = beginSettlement(fixture(1));
  const submit = id => { state = settle(state, id, {type: 'bid', cards: [id+'2']}); };
  assert.throws(() => settle(state, 'a', {type: 'bid', cards: ['c2']}));
  submit('a');
  assert.equal(settlementView(state, 'b').players[0].bid, undefined);
  assert.equal(settlementView(state, 'b').players[0].suitcase, undefined);
  assert.equal(settlementView(state, 'a').players[0].bid, 2);
  assert.throws(() => submit('a'));
  submit('c');
  submit('b');
  assert.deepEqual(settlementView(state).players.map(p => p.bid), [2,2,2]);
  assert.throws(() => settle(state, 'a', {type: 'pickAlly', card: 'x'}));
  state = settle(state, 'b', {type: 'pickAlly', card: 'y'});
  state = settle(state, 'c', {type: 'pickAlly', card: 'x'});
  assert.equal(state.phase, 'entracte');
  assert.equal(state.players[0].suitcase.length, 1);
  assert.deepEqual(state.piles.money.map(c => c.id), ['b2','c2']);
});

test('zero bids award no allies and used allies return before the hand limit is applied', () => {
  const game = fixture(1);
  game.players[0].hand = Array.from({length:5}, (_,i) => money('m'+i, 1));
  game.players[0].playedAllies.push(ally('used'));
  let state = beginSettlement(game);
  for (const id of ['a','b','c']) state = settle(state, id, {type:'bid', cards:[]});
  assert.equal(state.phase, 'tribute');
  assert.equal(state.allies.length, 2);
  state = settle(state, 'a', {type:'tribute', cards:['used']});
  assert.equal(state.phase, 'entracte');
  assert.deepEqual(state.piles.removed, [ally('used')]);
});

test('final tribute skips bribery, routes discards and scores tied stacks and job colors', () => {
  const game = fixture(4);
  game.board.turfs[0].control = ['b','a','b','a','c'];
  game.players[0].hand = [money('end',3), ally('old'), job('uncompleted','blue')];
  game.players[1].hand = [money('five',5),money('three',3)];
  game.players[0].suitcase.push(job('doneA','green'));
  game.players[1].suitcase.push(job('doneB','green'));
  let state = beginSettlement(game);
  assert.equal(state.phase, 'tribute');
  state = settle(state,'a',{type:'tribute',cards:['uncompleted']});
  assert.equal(state.phase,'finished');
  assert.deepEqual(state.scores.map(({id,total}) => [id,total]), [['a',15],['b',15],['c',2]]);
  assert.deepEqual(settlementView(state,'b').scores.map(({cash,turfIds,jobColors}) => [cash,turfIds,jobColors]), [
    [5,[1],[{color:'green',count:1}]], [10,[],[{color:'green',count:1}]], [2,[],[]],
  ]);
  assert.deepEqual(state.winners,['a']);
  assert.deepEqual(state.piles.jobDiscard, [job('uncompleted','blue')]);
  assert.deepEqual(state.piles.removed,[ally('old')]);
});

test('a full control supply pauses settlement at the correct turf and resumes only once', () => {
  const game = fixture(1);
  game.board.turfs[0].control = Array(9).fill('a');
  game.board.placements = [{family:'a', figure:'thug', space:'printed-2', turfs:[2]}];
  let state = beginSettlement(game);
  assert.equal(state.markerOwner,'a');
  assert.equal(state.turf,2);
  assert.throws(() => settle(state,'b',{type:'controlMarker',replacement:null}));
  state = settle(state,'a',{type:'controlMarker',replacement:{turf:1,index:0}});
  assert.equal(state.phase,'bid');
  assert.equal(state.board.turfs[0].control.length,8);
  assert.deepEqual(state.board.turfs[1].control,['a']);
  assert.deepEqual(state.board.controlHistory,[{family:'a',to:2,from:1,act:1,reason:'turfWar'}]);
  assert.throws(() => settle(state,'a',{type:'controlMarker',replacement:null}));
});

test('entracte retains public jobs, recycles discards, returns figures and opens the next business', async () => {
  const {nextAct} = await import('../server/corleone/entracte.mjs');
  const game = fixture(1);
  game.publicJobs = [job('keep','gray'), null, null];
  game.board.turfs[0].businesses.push('first');
  game.board.placements.push({family:null, figure:'policeChief', turfs:[1]});
  game.river = ['don'];
  game.piles.jobDiscard.push(job('recycle','green'));
  game.decks = {jobs:[job('new','blue')], allies:{2:Array.from({length:6}, (_,i)=>ally('ii'+i))},
    businesses:{blue:['second'],red:['fourth']}};
  let state = beginSettlement(game);
  for (const id of ['a','b','c']) state = settle(state,id,{type:'bid',cards:[]});
  state = nextAct(state, () => 0);
  assert.equal(state.phase,'familyBusiness');
  assert.equal(state.turn,1);
  assert.deepEqual(state.board.placements,[]);
  assert.deepEqual(state.river,[]);
  assert.deepEqual(state.publicJobs.map(card => card.id),['keep','new','recycle']);
  assert.equal(state.allies.length,2);
  assert.equal(state.piles.removed.length,6);
  assert.equal(state.players[0].reserve.at(-1),'consigliere');
  assert.equal(state.board.turfs[1].businesses[1],'second');
  state.act = 3;
  state.phase = 'entracte';
  state = nextAct(state);
  assert.deepEqual(state.allies,[]);
  assert.equal(state.players[0].reserve.at(-1),'heir');
});
