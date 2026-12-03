import {randomInt} from 'node:crypto';
import {shuffle} from './entracte.mjs';
import {createBoard, openBusiness, setupRules} from '../corleone.mjs';
import jobs from './components/jobs.json' with {type:'json'};
import allies from './components/allies.json' with {type:'json'};
import businesses from './components/businesses.json' with {type:'json'};
import money from './components/money.json' with {type:'json'};
import goods from './components/goods.json' with {type:'json'};


export const components = {jobs, allies, businesses, money, goods};

export function missingComponents(catalog = components) {
  return Object.keys(components).filter(key => {
    if (key === 'businesses' && catalog.businesses.temporaryPool) {
      const tiles = catalog.businesses.entries;
      return tiles.length !== 6 || tiles.filter(t=>t.color==='blue').length !== 4 ||
        tiles.filter(t=>t.color==='red').length !== 2;
    }
    const entries = catalog[key].entries;
    if (!entries.every(row => Number.isSafeInteger(row.count) && row.count > 0)) return true;
    if (entries.reduce((total,row) => total + row.count, 0) !== components[key].expectedTotal) return true;
    if (key === 'jobs' && entries.some(row => !jobs.entries.some(j => j.type === row.type))) return true;
    if (key === 'allies' && entries.some(row => !allies.entries.some(a => a.act === row.act && a.type === row.type))) return true;
    if (key === 'allies') return allies.expectedByAct.some((expected, index) =>
      entries.filter(row => row.act === index + 1).reduce((n,row) => n + row.count, 0) !== expected);
    return false;
  });
}

function instances(entries, kind) {
  return entries.flatMap(({count, ...properties}, i) =>
    Array.from({length:count}, (_,j) => ({...properties,kind,id:kind+'-'+i+'-'+j})));
}

export function startGame(seats, catalog = components, nextInt = randomInt) {
  const setup = setupRules(seats.length);
  if (missingComponents(catalog).length) throw new Error('基础版组件数量尚待核齐，暂时无法按原版配牌');
  const board = createBoard(seats.length);
  const piles = {money:instances(catalog.money.entries,'money'),goods:instances(catalog.goods.entries,'good'),
    removed:[],jobDiscard:[]};
  const deck = shuffle(instances(catalog.jobs.entries,'job'),nextInt);

  const publicJobs = deck.splice(0,setup.publicJobs);
  const allyCards = instances(catalog.allies.entries,'ally');
  const allyDecks = Object.fromEntries([1,2,3].map(act => [act,allyCards.filter(card => card.act === act)]));
  shuffle(allyDecks[1],nextInt);
  const allies = allyDecks[1].splice(0,setup.publicAllies);
  piles.removed.push(...allyDecks[1].splice(0));
  const tileEntries = catalog.businesses.temporaryPool
    ? catalog.businesses.entries.map(tile => ({...tile,count:catalog.businesses.temporaryPool.countPerListedTile}))
    : catalog.businesses.entries;
  const tiles = instances(tileEntries,'business');
  if (tiles.filter(t=>t.color==='blue').length < setup.initialBlueBusinessTurfs.length + 2) {
    throw new Error('临时商铺池有4块蓝色商铺，5人局需要5块。');
  }
  const businessDefinitions = Object.fromEntries(tiles.map(tile => [tile.id,{front:tile.front,back:tile.back}]));
  const businessDecks = Object.fromEntries(['blue','red'].map(color => [color,
    shuffle(tiles.filter(tile => tile.color === color).map(t => t.id),nextInt)]));
  for (let i = 0; i <= setup.initialBlueBusinessTurfs.length; i++) {
    const tile = businessDecks.blue.pop();
    if (!tile) throw new Error('蓝色商铺不足');
    openBusiness(board,tile);
  }
  const players = seats.map(seat => {
    const hand = setup.perFamily.moneyCards.map(value => {
      const index = piles.money.findIndex(c => c.value === value);
      if (index < 0) throw new Error('开局面额不足');
      return piles.money.splice(index,1)[0];
    });
    hand.push(...deck.splice(0,setup.perFamily.privateJobs));
    return {...seat,hand,reserve:[...setup.perFamily.availableFigures],suitcase:[],playedAllies:[]};
  });
  const first = nextInt(players.length);
  return {players,first,turn:first,act:1,phase:'familyBusiness',board,piles,publicJobs,allies,river:[],
    decks:{jobs:deck,allies:allyDecks,businesses:businessDecks},businessDefinitions};
}
