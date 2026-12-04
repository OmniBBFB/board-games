// GDF001 pp. 19–23. Each physical card has a unique id; seats are clockwise.
import {actRules, resolveTurfWar} from '../corleone.mjs';
import ledger from './rules.json' with {type: 'json'};

function requireRule(condition, message) {
  if (!condition) throw new Error(message);
}

function selectedCards(cards, ids) {
  requireRule(Array.isArray(ids) && new Set(ids).size === ids.length, '选牌无效');
  const selected = ids.map(id => cards.find(card => card.id === id));
  requireRule(selected.every(Boolean), '只能选择自己持有的牌');
  return selected;
}

function discard(state, card) {
  const pile = {ally: 'removed', job: 'jobDiscard', money: 'money', good: 'goods'}[card.kind];
  requireRule(pile, '未知牌型');
  state.piles[pile].push(card);
}

function scoreGame(state) {
  const scores = state.players.map(({id, suitcase}) => ({
    id, cash: suitcase.reduce((n, card) => n + (card.kind === 'money' ? card.value : 0), 0),
    turfs: 0, colors: 0,
  }));
  for (const {control} of state.board.turfs) {
    if (!control.length) continue;
    const counts = new Map();
    for (const id of control) counts.set(id, (counts.get(id) || 0) + 1);
    const highest = Math.max(...counts.values());
    const winner = control.findLast(id => counts.get(id) === highest);
    scores.find(row => row.id === winner).turfs++;
  }
  const {colors, bonus} = ledger.rules.endgame.value;
  for (const color of colors) {
    const counts = state.players.map(({suitcase}) =>
      suitcase.filter(card => card.kind === 'job' && card.color === color).length);
    const highest = Math.max(...counts);
    counts.forEach((n, i) => { if (n > 0 && n === highest) scores[i].colors++; });
  }
  for (const row of scores) row.total = row.cash + bonus * (row.turfs + row.colors);
  scores.sort((a, b) => b.total - a.total || b.turfs - a.turfs);
  state.scores = scores;
  state.winners = scores.filter(s => s.total === scores[0].total && s.turfs === scores[0].turfs)
    .map(s => s.id);
  state.phase = 'finished';
}

function finishTribute(state) {
  if (state.players.some(p => p.hand.length > actRules(state.act).handLimit)) return;
  if (state.act < 4) {
    state.phase = 'entracte';
    return;
  }
  for (const player of state.players) {
    for (const card of player.hand.splice(0)) {
      if (card.kind === 'money') player.suitcase.push(card);
      else discard(state, card);
    }
  }
  scoreGame(state);
}

function startTribute(state) {
  state.phase = 'tribute';
  for (const player of state.players) player.hand.push(...player.playedAllies.splice(0));
  finishTribute(state);
}

function advanceWars(state) {
  while (state.turf <= state.board.turfs.length) {
    const result = resolveTurfWar(state.board, state.turf);
    if (result.needsMarkerChoice != null) {
      state.markerOwner = result.needsMarkerChoice;
      return;
    }
    state.turf++;
  }
  if (actRules(state.act).bribery) state.phase = 'bid';
  else startTribute(state);
}

// Input is the authoritative state immediately after the last family action.
export function beginSettlement(game) {
  const state = structuredClone(game);
  state.phase = 'turfWar';
  state.turf = 1;
  state.bids = state.players.map(() => null);
  state.pickOrder = [];
  advanceWars(state);
  return state;
}

function bid(state, seat, ids) {
  requireRule(state.phase === 'bid' && state.bids[seat] === null, '当前不能出价');
  const cards = selectedCards(state.players[seat].suitcase, ids);
  requireRule(cards.every(card => card.kind === 'money'), '只能使用手提箱中的现金');
  state.bids[seat] = {ids: [...ids], total: cards.reduce((sum, card) => sum + card.value, 0)};
  if (state.bids.includes(null)) return;
  const seats = state.players.map((_, i) => (i + state.first) % state.players.length);
  seats.sort((a, b) => state.bids[b].total - state.bids[a].total);
  state.pickOrder = seats.slice(0, state.allies.length).filter(i => state.bids[i].total > 0);
  if (state.pickOrder.length) state.phase = 'pickAlly';
  else startTribute(state);
}

// A rejected command leaves the input untouched. The same commands replay identically.
export function settle(game, playerId, action) {
  const state = structuredClone(game);
  const seat = state.players.findIndex(p => p.id === playerId);
  requireRule(seat >= 0, '未知玩家');
  const player = state.players[seat];
  switch (action.type) {
    case 'controlMarker':
      requireRule(state.phase === 'turfWar' && state.markerOwner === playerId, '当前不能移动标记');
      requireRule(action.replacement !== undefined, '请选择标记或放弃');
      resolveTurfWar(state.board, state.turf, action.replacement);
      state.turf++;
      delete state.markerOwner;
      advanceWars(state);
      break;
    case 'bid':
      bid(state, seat, action.cards);
      break;
    case 'pickAlly': {
      requireRule(state.phase === 'pickAlly' && state.pickOrder[0] === seat, '未轮到选择盟友');
      const index = state.allies.findIndex(card => card.id === action.card);
      requireRule(index >= 0, '盟友不可用');
      const paid = selectedCards(player.suitcase, state.bids[seat].ids);
      for (const card of paid) discard(state, card);
      player.suitcase = player.suitcase.filter(card => !paid.includes(card));
      player.hand.push(...state.allies.splice(index, 1));
      state.pickOrder.shift();
      if (!state.pickOrder.length) startTribute(state);
      break;
    }
    case 'tribute': {
      requireRule(state.phase === 'tribute', '当前不能进贡');
      const count = player.hand.length - actRules(state.act).handLimit;
      const cards = selectedCards(player.hand, action.cards);
      requireRule(count > 0 && count === cards.length, '请恰好弃至本幕手牌上限');
      for (const card of cards) discard(state, card);
      player.hand = player.hand.filter(card => !cards.includes(card));
      finishTribute(state);
      break;
    }
    default: throw new Error('未知结算指令');
  }
  return state;
}

export function settlementView(state, viewer) {
  const revealed = state.bids.every(bid => bid !== null);
  return structuredClone({
    phase: state.phase, act: state.act, handLimit: actRules(state.act).handLimit, allies: state.allies, board: state.board,
    markerOwner: state.markerOwner, turf: state.turf,
    picking: state.players[state.pickOrder[0]]?.id,
    players: state.players.map((player, i) => ({
      id: player.id, reserve: player.reserve, handCount: player.hand.length, submitted: state.bids[i] !== null,
      bid: revealed || player.id === viewer ? state.bids[i]?.total : undefined,
      hand: player.id === viewer ? player.hand : undefined,
      suitcase: player.id === viewer ? player.suitcase : undefined,
    })),
    scores: state.scores, winners: state.winners,
  });
}
