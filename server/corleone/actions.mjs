import {randomInt} from 'node:crypto';
import {placeFigure, addControl, matchesJobCost} from '../corleone.mjs';
import {shuffle} from './entracte.mjs';
import {beginSettlement} from './settlement.mjs';
import ledger from './rules.json' with {type: 'json'};

import jobs from './components/jobs.json' with {type:'json'};
import allies from './components/allies.json' with {type:'json'};

const cashIcons = ['money1','money2','money3','money5'];
const goodIcons = ['gun','booze','bloodMoney','narcotics'];

function requireRule(ok, message) {
  if (!ok) throw new Error(message);
}

export function endFamilyTurn(state) {
  delete state.action;
  for (let offset = 1; offset <= state.players.length; offset++) {
    const seat = (state.turn + offset) % state.players.length;
    if (state.players[seat].reserve.length) {
      state.turn = seat;
      return state;
    }
  }
  return beginSettlement(state);
}

function money(state, player, value, destination = player.hand) {
  const pile = state.piles.money;
  const available = pile.reduce((best, card) =>
    card.value <= value && card.value > best ? card.value : best, 0);
  if (available) destination.push(...pile.splice(pile.findIndex(c => c.value === available), 1));
}

function drawJob(state, nextInt) {
  const deck = state.decks.jobs;
  if (!deck.length) {
    deck.push(...state.piles.jobDiscard.splice(0));
    shuffle(deck,nextInt);
  }
  return deck.pop();
}

function handCards(player, ids, count) {
  requireRule(Array.isArray(ids) && ids.length === count && new Set(ids).size === count, '请选择正确数量的牌');
  return ids.map(id => {
    const card = player.hand.find(c => c.id === id);
    requireRule(card, '只能选择自己的手牌');
    return card;
  });
}

function pay(state, player, cards) {
  for (const card of cards) {
    const pile = {money:'money', good:'goods', job:'jobDiscard', ally:'removed'}[card.kind];
    state.piles[pile].push(card);
    player.hand.splice(player.hand.indexOf(card), 1);
  }
}

function collectGood(state, player, good) {
  const index = state.piles.goods.findIndex(c => c.good === good);
  if (index >= 0) player.hand.push(...state.piles.goods.splice(index, 1));
}

function useIcon(state, player, icon, cmd, nextInt) {
  if (icon === 'suitcase') {
    const [card] = handCards(player, cmd.cards, 1);
    requireRule(card.kind === 'money', '只能将现金放入箱中');
    player.hand.splice(player.hand.indexOf(card), 1);
    player.suitcase.push(card);
    state.revealedMoney = {playerId:player.id, value:card.value};
  } else if (icon === 'bank1') {
    money(state,player,1,player.suitcase);
  } else if (icon === 'chooseGood') {
    requireRule(['gun','bloodMoney','booze'].includes(cmd.good), '请选择普通货物');
    collectGood(state,player,cmd.good);
  } else if (icon === 'first') {
    state.first = state.players.indexOf(player);
  } else if (icon === 'job') {
    const drawn = [drawJob(state, nextInt), drawJob(state, nextInt)].filter(Boolean);
    if (drawn.length === 2) state.action.offeredJobs = drawn;
    else player.hand.push(...drawn);
  } else if (cashIcons.includes(icon)) {
    money(state, player, Number(icon.at(-1)));
  } else if (goodIcons.includes(icon)) {
    collectGood(state, player, icon);
  } else if (['exchange1','exchange2','exchange3','exchangeGoods'].includes(icon)) {
    const goods = icon === 'exchangeGoods';
    const count = goods ? 1 : Number(icon.at(-1));
    if (goods) requireRule(['gun','booze','bloodMoney'].includes(cmd.good), '请选择普通货物');
    pay(state, player, handCards(player, cmd.cards, count));
    if (goods) collectGood(state, player, cmd.good);
    else {
      if (count === 3) money(state, player, 3);
      money(state, player, 5);
    }
  } else resolveJob(state,player,icon,cmd);
}

function shopGroups(state, player, side, shops, controllerFirst) {
  const icons = shops.flatMap(id => {
    const definition = ledger.rules.printedBusinesses.value[id] ?? state.businessDefinitions?.[id];
    requireRule(definition && Array.isArray(definition[side]), '缺少该商铺的核实数据');
    return definition[side];
  });
  const groups = [{id:player.id, icons}];
  if (side === 'front') {
    const turf = state.board.turfs.find(t => t.businesses.includes(shops[0]));
    const controller = turf.control.at(-1);
    if (controller != null && controller !== player.id) {
      requireRule(typeof controllerFirst === 'boolean', '请选择控制家族领取收益的先后');
      const tribute = {id:controller, icons:[...icons], controlIncome:true};
      if (controllerFirst) groups.unshift(tribute);
      else groups.push(tribute);
    }
  }
  return groups;
}

function applyAlly(state, player, ally, cmd) {
  const board = state.board;
  if (ally.type === 'unionBoss') {
    const spot = placeFigure(board,{family:null,figure:ally.type,space:cmd.space});
    const groups = shopGroups(state,player,'front',spot.businesses,cmd.controllerFirst);
    const own = groups.find(group => group.id === player.id);
    own.icons = Array.from({length:ally.repeat}, () => own.icons).flat();
    return groups;
  }
  if (ally.type === 'mayor') {
    const spot = placeFigure(board,{family:null,figure:ally.type,space:cmd.space});
    if (ally.effect !== 'backs') {
      const mayor = board.placements.find(p => p.figure === 'mayor');
      requireRule(mayor.turfs.includes(cmd.turf),'选择市长相邻的地盘');
      const result = addControl(board,cmd.turf,player.id,cmd.replacement,state.act,'mayor');
      requireRule(result.needsMarkerChoice == null,'请选择自己的控制标记');
    }
    return ally.effect === 'control' ? [] : shopGroups(state,player,'back',spot.businesses);
  }
  if (ally.type === 'policeChief') {
    placeFigure(board,{family:null,figure:ally.type,space:cmd.turf});
    const inTurf = board.placements.filter(p => p.figure !== 'policeChief' && p.turfs.includes(cmd.turf));
    if (ally.effect === 'displace') {
      const movable = inTurf.filter(p => {
        if (['thug','unionBoss'].includes(p.figure)) {
          return board.turfs.some(t => t.businesses.some(b => !board.placements.some(q => q.space === b)));
        }
        return ledger.rules.familySpaces.value.some((_,i) =>
          !(board.playerCount === 2 && ledger.rules.threePlusSpaces.value.includes(i)) &&
          !board.placements.some(q => q.space === i));
      });
      if (movable.length) {
        const piece = movable.find(p => p.space === cmd.target);
        requireRule(piece && piece.space !== cmd.destination,'请选择可驱离的人物和新站位');
        board.placements.splice(board.placements.indexOf(piece),1);
        placeFigure(board,{...piece,space:cmd.destination});
      }
    } else {
      let targets = inTurf.filter(p => p.family != null && p.family !== player.id);
      if (ally.effect === 'removeEnemy' && targets.length) {
        targets = targets.filter(p => p.space === cmd.target);
        requireRule(targets.length === 1,'请选择一名敌方人物');
      }
      state.river.push(...targets);
      board.placements = board.placements.filter(p => !targets.includes(p));
    }
    return [];
  }
  const count = ally.repeat === 'controlledTurfs'
    ? board.turfs.filter(t => t.control.at(-1) === player.id).length : ally.repeat;
  return [{id:player.id,icons:Array(count).fill(ally.effect)}];
}

function destinations(board, piece) {
  if (piece.figure === 'policeChief') return board.turfs.map(t=>t.id);
  const spaces = ['thug','unionBoss'].includes(piece.figure) ? board.turfs.flatMap(t=>t.businesses)
    : ledger.rules.familySpaces.value.flatMap((_,i) =>
      board.playerCount === 2 && ledger.rules.threePlusSpaces.value.includes(i) ? [] : [i]);
  return spaces.filter(space=>!board.placements.some(p=>p.space === space));
}

function resolveJob(state,player,icon,cmd) {
  const board = state.board;
  const active = state.players[state.turn];
  const enemies = board.placements.filter(p=>p.family != null && p.family !== player.id);
  const groups = state.action.groups;
  const follow = (id,next) => groups.splice(1,0,{id,icons:[next],mandatory:true});
  if (icon === 'extortion') {
    requireRule(state.players.some(p=>p.id===cmd.victim && p.id!==player.id),'请选择其他家族');
    follow(cmd.victim,'giveCash');
  } else if (icon === 'giveCash') {
    const cash = player.suitcase.filter(c=>c.kind==='money');
    const selected = handCards({hand:cash},cmd.cards,Math.min(3,cash.length));
    player.suitcase = player.suitcase.filter(c=>!selected.includes(c));
    active.hand.push(...selected);
  } else if (icon === 'cantRefuse') {
    state.action.discards = [];
    follow(player.id,'pickDiscard');
    for (let n=state.players.length-1;n>0;n--) {
      const other = state.players[(state.turn+n)%state.players.length];
      if (other.hand.length) follow(other.id,'offerDiscard');
    }
  } else if (icon === 'offerDiscard') {
    const [card] = handCards(player,cmd.cards,1);
    player.hand.splice(player.hand.indexOf(card),1);
    state.action.discards.push(card);
  } else if (icon === 'pickDiscard') {
    const offered = state.action.discards;
    const chosen = offered.find(c=>c.id===cmd.pick);
    requireRule(!cmd.pick || chosen,'请选择本次弃出的牌');
    if (chosen) player.suitcase.push(chosen);
    for (const c of offered.filter(c=>c!==chosen)) {
      state.piles[{money:'money',good:'goods',ally:'removed',job:'jobDiscard'}[c.kind]].push(c);
    }
    delete state.action.discards;
  } else if (icon === 'backroomDeal') {
    requireRule(Array.isArray(cmd.cards) && cmd.cards.length<=3,'最多三张现金');
    const cash = handCards(player,cmd.cards,cmd.cards.length);
    requireRule(cash.every(c=>c.kind==='money'),'请选择现金');
    player.hand = player.hand.filter(c=>!cash.includes(c));
    player.suitcase.push(...cash);
    state.revealedMoney = {playerId:player.id,values:cash.map(c=>c.value)};
  } else if (icon === 'intimidation') {
    const result = addControl(board,cmd.turf,player.id,cmd.replacement,state.act,'intimidation');
    requireRule(result.needsMarkerChoice == null,'请选择标记或放弃');
  } else if (icon === 'muscledOut' || icon === 'muscleIn') {
    const reuse = icon === 'muscleIn';
    const eligible = board.placements.filter(p=>(!reuse || p.family===player.id) &&
      (reuse || destinations(board,p).some(d=>d!==(p.figure==='policeChief'?p.turfs[0]:p.space))));
    if (!eligible.length) return;
    const piece = eligible.find(p=>p.space===cmd.target);
    requireRule(piece,'请选择棋盘上的人物');
    const origin = piece.figure==='policeChief'?piece.turfs[0]:piece.space;
    requireRule(reuse || cmd.destination!==origin,'必须移至新位置');
    board.placements.splice(board.placements.indexOf(piece),1);
    const spot = placeFigure(board,{...piece,space:cmd.destination});
    if (reuse) groups.splice(1,0,...shopGroups(state,player,spot.side,spot.businesses,cmd.controllerFirst));
  } else {
    let targets;
    if (icon === 'carBomb') {
      requireRule(board.turfs.some(t=>t.id===cmd.turf),'请选择地盘');
      targets = enemies.filter(p=>p.turfs.includes(cmd.turf));
    } else if (icon === 'takeTheCannoli') {
      const thugs = enemies.filter(p=>p.figure==='thug');
      targets = thugs.filter(p=>p.space===cmd.target);
      requireRule(!thugs.length || targets.length===1,'请选择敌方打手');
    } else if (icon === 'driveByShooting') {
      requireRule(Array.isArray(cmd.targets) && cmd.targets.length<=2,'最多两个目标');
      targets = enemies.filter(p=>cmd.targets.includes(p.space));
      requireRule(targets.length===cmd.targets.length && new Set(targets.map(p=>p.family)).size===targets.length,'每个对手最多一枚棋子');
    } else throw new Error('未知任务');
    state.river.push(...targets);
    board.placements = board.placements.filter(p=>!targets.includes(p));
  }
}

function fixedControlIcons(state, icons) {
  // An exchange can spend a newly received card or replenish a shared pile.
  const canExchange = icons.some(icon => icon.startsWith('exchange'));
  const canBank = icons.includes('suitcase') || icons.includes('bank1');
  const canChooseGood = icons.includes('chooseGood');
  return icons.filter(icon => {
    if (icon === 'first') return true;
    if (canExchange) return false;
    if (icon === 'job') return state.decks.jobs.length + state.piles.jobDiscard.length < 2;
    if (icon === 'bank1') return !icons.some(next => cashIcons.includes(next));
    if (cashIcons.includes(icon)) return !canBank;
    return goodIcons.includes(icon) && (!canChooseGood || icon === 'narcotics');
  });
}

function advance(state, nextInt, waitForConfirmation, automaticControlIncome) {
  if (state.action.offeredJobs) return state;
  while (state.action.groups.length) {
    const group = state.action.groups[0];
    if (group.jobReward) {
      const player = state.players.find(p => p.id === group.id);
      for (const icon of group.icons.splice(0)) useIcon(state, player, icon, {}, nextInt);
    } else if (automaticControlIncome && group.controlIncome) {
      const player = state.players.find(p => p.id === group.id);
      for (const icon of fixedControlIcons(state, group.icons)) {
        group.icons.splice(group.icons.indexOf(icon), 1);
        useIcon(state, player, icon, {}, nextInt);
      }
    }
    if (group.icons.length) return state;
    state.action.groups.shift();
  }
  if (waitForConfirmation) {
    delete state.action;
    return state;
  }
  return endFamilyTurn(state);
}

export function familyAction(game, actor, cmd, nextInt = randomInt,
  {waitForConfirmation = false, automaticControlIncome = true, automaticJobReward = true} = {}) {
  requireRule(game.phase === 'familyBusiness', '当前不在家族行动阶段');
  const state = structuredClone(game);
  const player = state.players.find(p => p.id === actor);
  requireRule(player, '未知玩家');
  if (state.action) {
    const group = state.action.groups[0];
    requireRule(group.id === actor, '请等待其他家族结算');
    if (state.action.offeredJobs) {
      const cards = state.action.offeredJobs;
      const index = cards.findIndex(c => c.id === cmd.card);
      requireRule(cmd.type === 'keepJob' && index >= 0, '请选择一张刚抽到的任务');
      player.hand.push(...cards.splice(index, 1));
      state.piles.jobDiscard.push(...cards);
      delete state.action.offeredJobs;
    } else {
      const index = group.icons.indexOf(cmd.icon);
      requireRule(index >= 0 && ['useIcon','skipIcon'].includes(cmd.type), '请选择待结算图标');
      requireRule(!group.mandatory || cmd.type === 'useIcon', '必须领取任务报酬');
      group.icons.splice(index, 1);
      if (cmd.type === 'useIcon') useIcon(state, player, cmd.icon, cmd, nextInt);
    }
    return advance(state, nextInt, waitForConfirmation, automaticControlIncome);
  }
  requireRule(state.players[state.turn].id === actor && player.reserve.length, '当前不能行动');
  let groups;
  if (cmd.type === 'place') {
    const index = player.reserve.indexOf(cmd.figure);
    requireRule(index >= 0, '该人物不在储备中');
    const {side, businesses} = placeFigure(state.board, {family:actor,figure:cmd.figure,space:cmd.space});
    groups = shopGroups(state, player, side, businesses, cmd.controllerFirst);
    player.reserve.splice(index, 1);
  } else if (cmd.type === 'playAlly') {
    const index = player.hand.findIndex(c => c.kind === 'ally' && c.id === cmd.card);
    requireRule(index >= 0, '只能使用自己手中的盟友');
    const ally = player.hand[index];
    const definition = allies.entries.find(row => row.act === ally.act && row.type === ally.type);
    requireRule(definition, '未知盟友');
    player.playedAllies.push(...player.hand.splice(index, 1));
    groups = applyAlly(state,player,definition,cmd);
  } else if (cmd.type === 'completeJob') {
    const slot = state.publicJobs.findIndex(c => c?.id === cmd.card);
    const job = slot >= 0 ? state.publicJobs[slot] : player.hand.find(c => c.id === cmd.card);
    const definition = jobs.entries.find(row=>row.type===job?.type);
    requireRule(job?.kind === 'job' && definition, '该任务不可用');
    const cards = handCards(player, cmd.cards, definition.cost.length);
    requireRule(cards.every(c => c.kind === 'good') && matchesJobCost(definition.cost, cards.map(c => c.good)), '任务货物不符');
    if (job.type==='shakedown') requireRule(state.board.turfs.some(t => t.businesses.includes(cmd.space)), '请选择商铺前场');
    requireRule(typeof cmd.rewardFirst === 'boolean', '请选择报酬和能力的先后');
    pay(state, player, cards);
    if (slot >= 0) state.publicJobs[slot] = null;
    else player.hand.splice(player.hand.indexOf(job), 1);
    player.suitcase.push(job);
    groups = job.type==='shakedown' ? shopGroups(state, player, 'front', [cmd.space], cmd.controllerFirst)
      : [{id:actor,icons:[job.type],mandatory:true}];
    const count = cmd.rewardCount === undefined ? definition.moneyCards.length : cmd.rewardCount;
    requireRule(Number.isInteger(count) && count >= 0 && count <= definition.moneyCards.length, '赏金张数无效');
    const reward = {id:actor, icons:definition.moneyCards.slice(0,count).map(v => 'money'+v), mandatory:true};
    if (automaticJobReward) reward.jobReward = true;
    if (cmd.rewardFirst) groups.unshift(reward);
    else groups.push(reward);
  } else throw new Error('未知家族行动');
  state.action = {groups};
  return advance(state, nextInt, waitForConfirmation, automaticControlIncome);
}


export function businessView(state) {
  return Object.fromEntries(state.board.turfs.flatMap(t => t.businesses.map(id =>
      [id, ledger.rules.printedBusinesses.value[id] ?? state.businessDefinitions?.[id]])));
}

export function spaceView(state) {
  return ledger.rules.familySpaces.value.map((turfs,space) => ({
    space, turfs:[...turfs],
    available:!state.board.placements.some(p=>p.space===space) &&
      (state.board.playerCount>2 || !ledger.rules.threePlusSpaces.value.includes(space)),
  }));
}

export function familyView(state, viewer) {
  const group = state.action?.groups[0];
  const id = group?.id ?? state.players[state.turn].id;
  return structuredClone({
    act:state.act, phase:state.phase, board:state.board, actingPlayerId:id,
    firstPlayerId:state.players[state.first].id, publicJobs:state.publicJobs,
    allies:state.allies, revealedMoney:state.revealedMoney,
    businesses:businessView(state),
    spaces:spaceView(state),
    mandatory:id === viewer && Boolean(group?.mandatory),
    players:state.players.map(p => ({
      id:p.id, reserve:p.reserve, handCount:p.hand.length, playedAllies:p.playedAllies,
      hand:p.id === viewer ? p.hand : undefined, suitcase:p.id === viewer ? p.suitcase : undefined,
    })),
    icons:id === viewer ? group?.icons : undefined,
    discards:id===viewer && group?.icons.includes('pickDiscard') ? state.action.discards : undefined,
    offeredJobs:id === viewer ? state.action?.offeredJobs : undefined,
  });
}
