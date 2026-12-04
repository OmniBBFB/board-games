import {randomInt} from 'node:crypto';
import {GameError} from '../game.mjs';
import {components, missingComponents, startGame} from './setup.mjs';
import {businessView, familyAction, familyView, spaceView} from './actions.mjs';
import {settle, settlementView} from './settlement.mjs';
import {nextAct} from './entracte.mjs';

function applyMove(game, actor, command, nextInt) {
  let next = game.phase === 'familyBusiness' ? familyAction(game,actor,command,nextInt)
    : settle(game,actor,command);
  if (next.phase === 'entracte') next = nextAct(next,nextInt);
  return next;
}

export function decide(state, actor, command, catalog = components) {
  if (state.status === 'deleted') throw new GameError('牌桌已删除',410);
  if (!state.players.some(p=>p.id===actor)) throw new GameError('你不是房间成员',403);
  if (command.type === 'deleteRoom' || command.type === 'start') {
    if (actor !== state.hostId) throw new GameError('仅限房主操作',403);
    if (command.type === 'deleteRoom') return [{type:'RoomDeleted',payload:{playerId:actor}}];
    if (state.status !== 'lobby') throw new GameError('当前无法开局');
    try {
      return [{type:'CorleoneStarted',payload:{game:startGame(state.players,catalog)}}];
    } catch (e) { throw new GameError(e.message); }
  }
  if (state.status !== 'playing') throw new GameError('当前不在对局中');
  const draws = [];
  const nextInt = n => {
    const value = randomInt(n);
    draws.push(value);
    return value;
  };
  try { applyMove(state.game,actor,command,nextInt); }
  catch (e) { throw new GameError(e.message); }
  return [{type:'CorleoneAction',payload:{actor,command:structuredClone(command),draws}}];
}

export function replay(events) {
  let state;
  for (const {type,payload} of events) {
    switch (type) {
      case 'RoomCreated':
        state = {gameType:'corleone',name:payload.name,hostId:payload.host.id,
          players:[{...payload.host}],revision:0,status:'lobby'};
        break;
      case 'PlayerJoined': state.players.push({...payload.player}); break;
      case 'RoomDeleted': state.status = 'deleted'; break;
      case 'CorleoneStarted':
        state.game = structuredClone(payload.game);
        state.status = 'playing';
        break;
      case 'CorleoneAction': {
        let index = 0;
        state.game = applyMove(state.game,payload.actor,payload.command,n => {
          const value = payload.draws[index++];
          if (!Number.isInteger(value) || value < 0 || value >= n) throw new Error('随机记录无效');
          return value;
        });
        if (index !== payload.draws.length) throw new Error('随机记录数量不符');
        if (state.game.phase === 'finished') state.status = 'finished';
        break;
      }
      default: throw new Error('未知教父事件');
    }
    state.revision++;
  }
  return state;
}

export function project(state, viewer) {
  if (!state.players.some(p=>p.id===viewer)) throw new GameError('你不是房间成员',403);
  const base = {name:state.name,hostId:state.hostId,status:state.status,revision:state.revision};
  if (!state.game) return {...base,phase:'lobby',players:structuredClone(state.players),
    pendingComponents:missingComponents()};
  const view = state.game.phase === 'familyBusiness' ? familyView(state.game,viewer)
    : settlementView(state.game,viewer);
  const game=state.game;
  function counts(cards,key) {
    const result={};
    for (const card of cards) result[card[key]]=(result[card[key]] ?? 0)+1;
    return result;
  }
  const supply={
    jobs:game.decks.jobs.length, discardedJobs:game.piles.jobDiscard.length,
    allies:[1,2,3].map(act=>game.decks.allies?.[act]?.length ?? 0),
    cash:counts(game.piles.money,'value'), goods:counts(game.piles.goods,'good'),
  };
  return {...base,...view,supply,publicJobs:structuredClone(game.publicJobs),
    spaces:view.spaces ?? spaceView(game),businesses:view.businesses ?? businessView(game),players:view.players.map((p,i)=>({...p,nickname:state.players[i].nickname}))};
}

export function preview() { throw new GameError('无额外预览',403); }
