import {randomInt} from 'node:crypto';
import {GameError} from '../game.mjs';
import {components, missingComponents, startGame} from './setup.mjs';
import {businessView, endFamilyTurn, familyAction, familyView, spaceView} from './actions.mjs';
import {settle, settlementView} from './settlement.mjs';
import {canUndo, describeStep} from './turn.mjs';
import {nextAct} from './entracte.mjs';
import {turfDominance} from '../corleone.mjs';
import ledger from './rules.json' with {type:'json'};

function runEvent(type, game, actor, command, nextInt, {automaticControlIncome = false, automaticJobReward = false} = {}) {
  if (type === 'CorleoneStep') {
    return familyAction(game,actor,command,nextInt,{waitForConfirmation:true,automaticControlIncome,automaticJobReward});
  }
  let next;
  if (type === 'CorleoneTurnEnded') next = endFamilyTurn(structuredClone(game));
  else if (game.phase === 'familyBusiness') next = familyAction(game,actor,command,nextInt,{automaticControlIncome:false,automaticJobReward:false});
  else next = settle(game,actor,command);
  return next.phase === 'entracte' ? nextAct(next,nextInt) : next;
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
  const {game,draft} = state;
  if (command.type === 'undoStep') {
    if (!canUndo(state,actor)) throw new GameError('当前没有可撤回的行动');
    return [{type:'CorleoneStepUndone',payload:{actor}}];
  }
  let type = 'CorleoneAction';
  if (command.type === 'endTurn') {
    if (actor !== draft?.owner || !draft.steps.length || game.action) throw new GameError('请先完成本次行动');
    type = 'CorleoneTurnEnded';
  } else if (game.phase === 'familyBusiness') {
    if (draft?.steps.length && !game.action) throw new GameError('请先确认结束回合');
    type = 'CorleoneStep';
  }
  const draws = [];
  const nextInt = n => {
    const cursor = (draft?.cursor ?? 0) + draws.length;
    const value = (type === 'CorleoneStep' ? draft?.random[cursor+'/'+n] : undefined) ?? randomInt(n);
    draws.push(value);
    return value;
  };
  // Old events recorded each income claim as a separate command.
  const incomeRule = type === 'CorleoneStep' ? {automaticControlIncome:true} : {};
  if (type === 'CorleoneStep' && command.type === 'completeJob') incomeRule.automaticJobReward = true;
  try { runEvent(type,game,actor,command,nextInt,incomeRule); }
  catch (e) { throw new GameError(e.message); }
  return [{type,payload:{actor,command:structuredClone(command),draws,...incomeRule}}];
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
      case 'CorleoneStepUndone': {
        const step = state.draft.steps.pop();
        state.game = step.before;
        state.draft.cursor = step.cursor;
        break;
      }
      case 'CorleoneStep':
      case 'CorleoneTurnEnded':
      case 'CorleoneAction': {
        const before = state.game;
        if (type === 'CorleoneStep' && !state.draft) {
          state.draft = {owner:before.players[before.turn].id,steps:[],random:{},cursor:0};
        }
        const draft = state.draft;
        let index = 0;
        state.game = runEvent(type,before,payload.actor,payload.command,n => {
          const value = payload.draws[index++];
          if (!Number.isInteger(value) || value < 0 || value >= n) throw new Error('随机记录无效');
          if (type === 'CorleoneStep') draft.random[(draft.cursor+index-1)+'/'+n] = value;
          return value;
        }, payload);
        if (index !== payload.draws.length) throw new Error('随机记录数量不符');
        if (type === 'CorleoneStep') {
          const note = describeStep(before,state.game,payload.actor,payload.command);
          draft.steps.push({before,cursor:draft.cursor,note});
          draft.cursor += index;
        }
        if (type === 'CorleoneTurnEnded') {
          (state.turnLog ??= []).push({act:before.act,owner:draft.owner,steps:draft.steps.map(s=>s.note)});
          delete state.draft;
        }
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
  const draft = state.draft;
  const turn = draft?.steps.length ? {
    owner:draft.owner, ready:!game.action, canUndo:canUndo(state,viewer),
    steps:draft.steps.map(s=>s.note),
  } : null;
  for (const turf of view.board.turfs) turf.dominance = turfDominance(turf.control);
  return {...base,...view,turn,turnLog:state.turnLog ?? [],supply,publicJobs:structuredClone(game.publicJobs),
    bonusPerAward:ledger.rules.endgame.value.bonus,
    spaces:view.spaces ?? spaceView(game),businesses:view.businesses ?? businessView(game),players:view.players.map((p,i)=>({...p,nickname:state.players[i].nickname}))};
}

export function preview() { throw new GameError('无额外预览',403); }
