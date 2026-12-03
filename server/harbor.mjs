import {randomInt} from 'node:crypto';
import {GameError} from './game.mjs';
import {CARGO, DOCKS, ROUTES} from '../public/harbor/board.js';
import {GAMES} from '../public/games.js';

const {minPlayers, maxPlayers} = GAMES.find(game => game.id === 'harbor');
const CREW_PER_PLAYER = 2;
const DOCK_CAPACITY = 2;
const STARTING_COINS = 4;
const PAY_PER_ROUND = 2;

const CONTRACTS = [
  [
    ['车站食堂', 4, 'grain', 'grain'],
    ['织布行出货', 4, 'cloth', 'cloth'],
    ['修造第一浮桥', 4, 'timber', 'timber'],
    ['市集周末备货', 5, 'grain', 'cloth'],
    ['运河船坞供货', 5, 'grain', 'timber'],
    ['补做码头遮棚', 5, 'cloth', 'timber'],
  ],
  [
    ['城北粮仓', 4, 'grain', 'grain'],
    ['河畔戏院', 4, 'cloth', 'cloth'],
    ['海事学校', 5, 'grain', 'timber'],
    ['帆船行的订单', 5, 'cloth', 'timber'],
    ['修补救生艇', 8, 'cloth', 'timber', 'timber'],
    ['修复站前栈台', 4, 'timber', 'timber'],
  ],
  [
    ['码头杂货铺', 4, 'grain', 'grain'],
    ['重开造纸厂', 4, 'timber', 'timber'],
    ['河口商船补给', 5, 'grain', 'cloth'],
    ['邮轮软装', 5, 'cloth', 'timber'],
    ['北岸秋季展销', 8, 'grain', 'cloth', 'cloth'],
    ['制作船员制服', 4, 'cloth', 'cloth'],
  ],
  [
    ['冬衣联运', 4, 'cloth', 'cloth'],
    ['山岬木栈道', 4, 'timber', 'timber'],
    ['节日集市', 5, 'grain', 'cloth'],
    ['修建港务仓', 5, 'cloth', 'timber'],
    ['年度补给船', 8, 'grain', 'grain', 'timber'],
    ['冬季食堂储粮', 4, 'grain', 'grain'],
  ],
];

const cargoLedger = () => Object.fromEntries(Object.keys(CARGO).map(kind => [kind, 0]));
function newMarket(playerCount) {
  const contractCount = Math.max(5, playerCount + 1);
  return CONTRACTS.map((day, round) => day.slice(0, contractCount).map(([name, points, ...cargo], index) => {
    const cost = cargoLedger();
    for (const kind of cargo) cost[kind]++;
    return {id: `contract-${round + 1}-${index + 1}`, name, points, cost};
  }));
}

const event = (type, payload) => ({type, payload});
const requireRule = (condition, message, status) => {
  if (!condition) throw new GameError(message, status);
};
const player = (state, id) => state.players.find(seat => seat.id === id);
const routesFor = (state, id) => Object.values(state.routes).filter(owner => owner === id).length;
const market = state => state.contracts[state.round - 1];
const affordable = (seat, contract) =>
  Object.keys(CARGO).every(kind => seat.cargo[kind] >= contract.cost[kind]);

function turnOrder(state) {
  const first = (state.first + state.round - 1) % state.players.length;
  return [...state.players.slice(first), ...state.players.slice(0, first)].map(seat => seat.id);
}
export function actingPlayer(state) {
  if (state.phase === 'dispatch') {
    return turnOrder(state)[state.dispatchCount % state.players.length];
  }
  if (state.phase === 'delivery') return state.deliveryOrder[state.deliveryIndex];
  return null;
}
function availableDocks(state, id) {
  return DOCKS.filter(({id: dock}) =>
    state.crews[dock].length < DOCK_CAPACITY && !state.crews[dock].includes(id));
}
function newRound(state) {
  state.phase = 'dispatch';
  state.dispatchCount = 0;
  state.crews = Object.fromEntries(DOCKS.map(dock => [dock.id, []]));
  state.bids = {};
  state.auction = null;
  state.deliveryOrder = [];
  state.deliveryIndex = 0;
}
function rankings(state) {
  return state.players.map(seat => {
    const routes = routesFor(state, seat.id);
    const savings = Math.floor(seat.coins / 3);
    return {id: seat.id, reputation: seat.reputation, districts: seat.districts, routes, savings,
      total: seat.reputation + seat.districts + routes + savings};
  }).sort((a, b) => b.total - a.total).map((row, _, rows) => ({
    ...row, place: rows.findIndex(seat => seat.total === row.total) + 1,
  }));
}

export function applyEvent(state, {type, payload: fact}) {
  if (type === 'RoomCreated') {
    return {gameType: 'harbor', name: fact.name, hostId: fact.host.id, status: 'lobby',
      phase: 'lobby', revision: 1, players: [{...fact.host}]};
  }
  switch (type) {
    case 'PlayerJoined':
      state.players.push({...fact.player});
      break;
    case 'RoomDeleted':
      state.status = 'deleted';
      break;
    case 'HarborStarted':
      state.status = 'playing';
      state.first = fact.first;
      state.contracts = structuredClone(fact.contracts);
      state.round = 1;
      state.routes = {};
      for (const seat of state.players) {
        seat.coins = fact.coins;
        seat.cargo = cargoLedger();
        seat.reputation = 0;
        seat.districts = 0;
      }
      newRound(state);
      break;
    case 'HarborCrewDispatched':
      state.crews[fact.dock].push(fact.playerId);
      player(state, fact.playerId).cargo[fact.cargo]++;
      if (fact.route) state.routes[fact.route] = fact.playerId;
      state.dispatchCount++;
      if (state.dispatchCount === state.players.length * CREW_PER_PLAYER) state.phase = 'bid';
      break;
    case 'HarborBidSealed':
      state.bids[fact.playerId] = fact.amount;
      break;
    case 'HarborAuctionResolved':
      state.auction = fact;
      if (fact.winner) player(state, fact.winner).coins -= fact.price;
      state.deliveryOrder = fact.order;
      state.phase = 'delivery';
      break;
    case 'HarborContractDelivered': {
      const seat = player(state, fact.playerId);
      for (const [kind, quantity] of Object.entries(fact.cost)) seat.cargo[kind] -= quantity;
      seat.reputation += fact.points;
      market(state).find(contract => contract.id === fact.contractId).deliveredBy = fact.playerId;
      state.deliveryIndex++;
      break;
    }
    case 'HarborDeliverySkipped':
      state.deliveryIndex++;
      break;
    case 'HarborRoundClosed':
      for (const {id, income} of fact.pay) player(state, id).coins += income;
      for (const {id} of fact.districts) player(state, id).districts++;
      if (state.round === state.contracts.length) {
        state.phase = 'finished';
        state.status = 'finished';
        state.results = rankings(state);
      } else {
        state.round++;
        newRound(state);
      }
      break;
    default:
      throw new Error(`Unknown harbor event: ${type}`);
  }
  state.revision++;
  return state;
}

export function replay(events) {
  return events.reduce(applyEvent, null);
}

function dispatch(state, actor, dockId) {
  const dock = availableDocks(state, actor).find(option => option.id === dockId);
  requireRule(dock, '这个站点已满，或你已经在这里派过工。');
  const route = ROUTES.find(({id, from, to}) =>
    !state.routes[id] && (
      (from === dock.id && state.crews[to].includes(actor)) ||
      (to === dock.id && state.crews[from].includes(actor))
    ));
  return event('HarborCrewDispatched', {playerId: actor, dock: dock.id, cargo: dock.cargo, route: route?.id ?? null});
}

function sealBid(state, actor, amount) {
  requireRule(!Object.hasOwn(state.bids, actor), '你已经密封了本轮报价。');
  requireRule(Number.isSafeInteger(amount) && amount >= 0 && amount <= player(state, actor).coins,
    '报价必须是 0 到你当前硬币数之间的整数。');
  const events = [event('HarborBidSealed', {playerId: actor, amount})];
  const bids = {...state.bids, [actor]: amount};
  const order = turnOrder(state);
  if (order.every(id => Object.hasOwn(bids, id))) {
    const price = Math.max(...order.map(id => bids[id]));
    const winner = price > 0 ? order.find(id => bids[id] === price) : null;
    const deliveryOrder = winner ? [winner, winner, ...order.filter(id => id !== winner)] : order;
    events.push(event('HarborAuctionResolved', {
      winner, price, bids: order.map(id => ({id, amount: bids[id]})), order: deliveryOrder,
    }));
  }
  return events;
}

function deliver(state, actor, command) {
  let delivery;
  if (command.type === 'skipDelivery') {
    delivery = event('HarborDeliverySkipped', {playerId: actor});
  } else {
    const contract = market(state).find(item => item.id === command.contractId && !item.deliveredBy);
    requireRule(contract && affordable(player(state, actor), contract), '合同已经交付，或你手里的货物不足。');
    delivery = event('HarborContractDelivered', {
      playerId: actor, contractId: contract.id, cost: contract.cost, points: contract.points,
    });
  }
  const events = [delivery];
  if (state.deliveryIndex + 1 === state.deliveryOrder.length) {
    const pay = state.players.map(seat => ({
      id: seat.id, income: PAY_PER_ROUND + Math.min(2, routesFor(state, seat.id)),
    }));
    const districts = Object.entries(state.crews).filter(([, crews]) => crews.length === 1)
      .map(([dock, [id]]) => ({dock, id}));
    events.push(event('HarborRoundClosed', {pay, districts}));
  }
  return events;
}

export function decide(state, actor, command) {
  requireRule(state.status !== 'deleted', '这间牌桌已由房主删除。', 410);
  requireRule(player(state, actor), '你不是这间朋友房的成员。', 403);
  if (command.type === 'deleteRoom') {
    requireRule(actor === state.hostId, '只有房主可以删除牌桌。', 403);
    return [event('RoomDeleted', {playerId: actor})];
  }
  if (command.type === 'start') {
    requireRule(state.status === 'lobby' && actor === state.hostId, '只有房主可以从等待室开局。');
    const count = state.players.length;
    requireRule(count >= minPlayers && count <= maxPlayers, `需要 ${minPlayers} 至 ${maxPlayers} 位玩家。`);
    return [event('HarborStarted', {first: randomInt(count), contracts: newMarket(count), coins: STARTING_COINS})];
  }
  requireRule(state.status === 'playing', '牌桌当前不能继续行动。');
  if (state.phase === 'bid' && command.type === 'bid') return sealBid(state, actor, command.amount);

  requireRule(actor === actingPlayer(state), '请等待轮到你。');
  if (state.phase === 'dispatch' && command.type === 'dispatch') return [dispatch(state, actor, command.dockId)];
  if (state.phase === 'delivery' && ['deliver', 'skipDelivery'].includes(command.type)) {
    return deliver(state, actor, command);
  }
  throw new GameError('当前阶段不能执行这个操作。');
}

export function project(state, viewer) {
  const seat = player(state, viewer);
  requireRule(seat, '你不是这间朋友房的成员。', 403);
  const view = {
    name: state.name, hostId: state.hostId, status: state.status, phase: state.phase, revision: state.revision,
    players: state.players.map(({id, nickname, reputation, districts}, index) => ({
      id, nickname, index, reputation: reputation ?? 0,
      districts: districts ?? 0,
      routes: state.routes ? routesFor(state, id) : 0,
    })),
  };
  if (state.status !== 'playing' && state.status !== 'finished') return view;
  const active = actingPlayer(state);
  return {
    ...view, round: state.round, totalRounds: state.contracts.length,
    firstPlayerId: turnOrder(state)[0], actingPlayerId: active, crews: state.crews, routes: state.routes,
    contracts: market(state), auction: state.auction, results: state.results,
    bidPlayers: Object.keys(state.bids),
    self: {
      coins: seat.coins, cargo: seat.cargo, bid: state.bids[viewer] ?? null,
      docks: state.phase === 'dispatch' && active === viewer ? availableDocks(state, viewer).map(dock => dock.id) : [],
      deliverable: state.phase === 'delivery' && active === viewer
        ? market(state).filter(contract => !contract.deliveredBy && affordable(seat, contract)).map(contract => contract.id)
        : [],
    },
  };
}

export function preview() {
  throw new GameError('这款游戏没有额外的牌面预览。', 403);
}
