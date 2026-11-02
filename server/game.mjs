import {randomInt} from 'node:crypto';

export const COMPANIES = [
  {id:'tower',name:'Tower',letter:'T',tier:0}, {id:'luxor',name:'Luxor',letter:'L',tier:0},
  {id:'american',name:'American',letter:'A',tier:1}, {id:'festival',name:'Festival',letter:'F',tier:1},
  {id:'worldwide',name:'Worldwide',letter:'W',tier:1}, {id:'imperial',name:'Imperial',letter:'I',tier:2},
  {id:'continental',name:'Continental',letter:'C',tier:2}
];
export const TILES = [...'ABCDEFGHI'].flatMap(row=>Array.from({length:12},(_,i)=>(i+1)+row));
const ids=COMPANIES.map(c=>c.id);
export class GameError extends Error {constructor(message,status=400){super(message);this.status=status;}}
const requireRule=(condition,message)=>{if(!condition)throw new GameError(message);};
const player=(s,id)=>s.players.find(p=>p.id===id);
export const size=(s,id)=>Object.values(s.board).filter(c=>c===id).length;
export function priceFor(tier,n){if(n<2)return 0;return ((n<=5?n:n<=10?6:n<=20?7:n<=30?8:n<=40?9:10)+tier)*100;}
export const price=(s,id)=>priceFor(COMPANIES.find(c=>c.id===id).tier,size(s,id));
export function neighbours(tile){const x=parseInt(tile),y=tile.at(-1).charCodeAt(0);return [[x-1,y],[x+1,y],[x,y-1],[x,y+1]].filter(([a,b])=>a>=1&&a<=12&&b>=65&&b<=73).map(([a,b])=>a+String.fromCharCode(b));}
export function shuffledDeck(){const deck=[...TILES];for(let i=deck.length-1;i>0;i--){const j=randomInt(i+1);[deck[i],deck[j]]=[deck[j],deck[i]];}return deck;}
export function inspectTile(s,tile){
  if(!TILES.includes(tile)||Object.hasOwn(s.board,tile))return {type:'invalid'};
  const connected=new Set([tile]),queue=[tile];
  while(queue.length){for(const t of neighbours(queue.shift()))if(s.board[t]==='independent'&&!connected.has(t)){connected.add(t);queue.push(t);}}
  const touching=[...new Set([...connected].flatMap(neighbours).map(t=>s.board[t]).filter(id=>ids.includes(id)))];
  const available=ids.filter(id=>!size(s,id));
  const type=touching.filter(id=>size(s,id)>=11).length>=2?'permanent':touching.length>1?'merger':touching.length===1?'grow':connected.size>1?(available.length?'found':'temporary'):'independent';
  return {type,tiles:[...connected],companies:touching,available};
}
// Printed Tycoon info card, indexed by share price / $100. It is not a multiplier.
const tycoonSecondary=[0,0,1500,2200,3000,3700,4200,5000,5700,6200,7000,7700,8200];
export function bonusRates(mode,unitPrice){return mode==='tycoon'?[unitPrice*10,tycoonSecondary[unitPrice/100],unitPrice*5]:[unitPrice*10,unitPrice*5];}
export function bonuses(s,id,unitPrice=price(s,id)){
  const owners=s.players.filter(p=>p.stocks[id]>0).sort((a,b)=>b.stocks[id]-a.stocks[id]);
  if(!owners.length)return [];
  const first=owners.filter(p=>p.stocks[id]===owners[0].stocks[id]);
  const round=n=>Math.ceil(n/100)*100;
  if(s.mode==='tycoon'){
    const [primary,secondary,tertiary]=bonusRates('tycoon',unitPrice);
    const pay=(group,amount)=>group.map(p=>({playerId:p.id,amount}));
    if(owners.length===1)return pay(first,primary+tertiary);
    // Rulebook p.9 explicitly divides primary/secondary ties by TWO;
    // tertiary ties divide by the number of tied owners. Keep this rule literal.
    if(first.length>1){
      const next=owners.filter(p=>p.stocks[id]<first[0].stocks[id]);
      const third=next.filter(p=>p.stocks[id]===next[0]?.stocks[id]);
      return [...pay(first,round((primary+secondary)/2)),...pay(third,round(tertiary/third.length))];
    }
    const second=owners.filter(p=>p.stocks[id]===owners[1].stocks[id]);
    if(second.length>1)return [...pay(first,primary),...pay(second,round((secondary+tertiary)/2))];
    const rest=owners.slice(2),third=rest.filter(p=>p.stocks[id]===rest[0]?.stocks[id]);
    return [...pay(first,primary),...pay(second,secondary),...pay(third,round(tertiary/third.length))];
  }
  if(first.length>1)return first.map(p=>({playerId:p.id,amount:round(unitPrice*15/first.length)}));
  if(owners.length===1)return [{playerId:owners[0].id,amount:unitPrice*15}];
  const second=owners.filter(p=>p.stocks[id]===owners[1].stocks[id]);
  return [{playerId:first[0].id,amount:unitPrice*10},...second.map(p=>({playerId:p.id,amount:round(unitPrice*5/second.length)}))];
}
export function canEnd(s){const active=ids.filter(id=>size(s,id));return active.length>0&&(active.every(id=>size(s,id)>=11)||active.some(id=>size(s,id)>=41));}
export function actingPlayer(s){if(s.status==='lobby')return s.hostId;if(s.status!=='playing')return null;return s.phase==='dispose'?s.merger.queue[0]:s.players[s.turn].id;}

// Each stored event is a domain fact; deterministic replay never uses randomness or client projections.
export function applyEvent(state,event){
  const {type,payload:d}=event;
  let s=state;
  if(type==='RoomCreated')s={name:d.name,mode:d.mode||'classic',initialTiles:[],hostId:d.host.id,players:[{...d.host}],status:'lobby',phase:'lobby',board:{},bank:Object.fromEntries(ids.map(id=>[id,25])),deck:[],discarded:[],turn:0,round:1,bought:0,ending:false,merger:null,revision:0};
  else {
    if(!s)throw new Error('Event stream must begin with RoomCreated');
    if(type==='RoomDeleted'){s.status='deleted';s.phase='deleted';}
    else if(type==='GameModeChanged')s.mode=d.mode;
    else if(type==='PlayerJoined')s.players.push({...d.player});
    else if(type==='PlayerLeft')s.players=s.players.filter(p=>p.id!==d.playerId);
    else if(type==='GameStarted'){
      s.mode=d.mode||s.mode||'classic';s.initialTiles=[...d.initialTiles];
      s.players=d.players.map(p=>({...p,hand:[...p.hand],stocks:Object.fromEntries(ids.map(id=>[id,0])),cash:6000}));
      s.board=Object.fromEntries(d.initialTiles.map(t=>[t,'independent']));s.deck=[...d.deck];s.turn=0;s.phase='place';s.status='playing';
    }else if(type==='TilePlaced'){
      player(s,d.playerId).hand=player(s,d.playerId).hand.filter(t=>t!==d.tile);s.board[d.tile]='independent';s.placement=d;
    }else if(type==='CompanyExpanded'){
      d.tiles.forEach(t=>s.board[t]=d.company);s.phase='buy';s.placement=null;
    }else if(type==='IndependentHotelAdded'||type==='PlacementPassed'){s.phase='buy';s.placement=null;}
    else if(type==='FoundingRequested'){s.phase='found';s.founding=d;}
    else if(type==='CompanyFounded'){
      d.tiles.forEach(t=>s.board[t]=d.company);const p=player(s,d.playerId);p.stocks[d.company]+=d.shares;s.bank[d.company]-=d.shares;p.cash+=d.cash;s.phase='buy';s.founding=null;s.placement=null;
    }else if(type==='MergerInitiated'){
      s.merger={...d,remaining:[...d.companies],queue:[],choices:[]};s.phase='survivor';
    }else if(type==='SurvivorChosen'){
      s.merger.survivor=d.company;s.merger.remaining=s.merger.remaining.filter(id=>id!==d.company);
    }else if(type==='AcquisitionOrderRequested'){s.merger.choices=d.choices;s.phase='acquisition';}
    else if(type==='AcquisitionStarted'){
      const m=s.merger;m.current=d.company;m.unitPrice=d.unitPrice;m.queue=[...d.queue];m.remaining=m.remaining.filter(id=>id!==d.company);m.choices=[];
      for(const [tile,id]of Object.entries(s.board))if(id===d.company)s.board[tile]=m.survivor;
      for(const b of d.bonuses)player(s,b.playerId).cash+=b.amount;s.phase='dispose';
    }else if(type==='SharesDisposed'){
      const p=player(s,d.playerId);p.cash+=d.sell*d.unitPrice;p.stocks[d.company]-=d.sell+d.trade*2;s.bank[d.company]+=d.sell+d.trade*2;
      p.stocks[d.survivor]+=d.trade;s.bank[d.survivor]-=d.trade;s.merger.queue.shift();
    }else if(type==='MergerCompleted'){
      s.merger.tiles.forEach(t=>s.board[t]=s.merger.survivor);s.merger=null;s.phase='buy';s.placement=null;
    }else if(type==='StocksPurchased'){
      const p=player(s,d.playerId);for(const item of d.items){p.stocks[item.company]+=item.count;s.bank[item.company]-=item.count;}p.cash-=d.total;s.bought+=d.items.reduce((n,i)=>n+i.count,0);
    }else if(type==='TilesDrawn'){
      player(s,d.playerId).hand.push(...d.tiles);s.deck.splice(0,d.tiles.length);
    }else if(type==='TurnEndPrepared'){s.phase='exchange';s.exchangeEligible=d.tiles;}
    else if(type==='UnplayableTilesExchanged'){
      const p=player(s,d.playerId);p.hand=p.hand.filter(t=>!d.discarded.includes(t));s.discarded.push(...d.discarded);p.hand.push(...d.drawn);s.deck.splice(0,d.drawn.length);s.exchangeEligible=[];
    }else if(type==='TurnEnded'){
      s.turn=(s.turn+1)%s.players.length;if(!s.turn)s.round++;s.bought=0;s.phase='place';s.exchangeEligible=[];
    }else if(type==='GameEndDeclared'){s.ending=true;}
    else if(type==='GameSettled'){
      for(const b of d.bonuses)player(s,b.playerId).cash+=b.amount;
      for(const sale of d.sales){const p=player(s,sale.playerId);p.cash+=sale.amount;s.bank[sale.company]+=p.stocks[sale.company];p.stocks[sale.company]=0;}
      s.status='finished';s.phase='finished';s.results=d.results;
    }else throw new Error('Unsupported event type: '+type);
  }
  s.revision++;return s;
}
export function replay(events){return events.reduce((s,e)=>applyEvent(s,e),null);}
export function decide(state,actor,command,{deck:providedDeck}={}){
  requireRule(state&&player(state,actor),'你不是这间朋友房的成员。');
  const s=structuredClone(state),events=[];
  const emit=(type,payload={})=>{const e={type,payload};events.push(e);applyEvent(s,e);};
  requireRule(s.status!=='deleted','这间牌桌已删除。');
  if(command.type==='deleteRoom'){
    if(actor!==s.hostId)throw new GameError('只有房主可以删除牌桌。',403);
    emit('RoomDeleted',{playerId:actor});return events;
  }
  const owner=()=>requireRule(s.players[s.turn].id===actor,'还没轮到你操作。');
  function settle(){
    const awards=ids.filter(id=>size(s,id)).flatMap(id=>bonuses(s,id));
    const sales=s.players.flatMap(p=>ids.filter(id=>size(s,id)&&p.stocks[id]).map(id=>({playerId:p.id,company:id,amount:p.stocks[id]*price(s,id)})));
    const totals=s.players.map(p=>({playerId:p.id,total:p.cash+awards.filter(b=>b.playerId===p.id).reduce((n,b)=>n+b.amount,0)+sales.filter(x=>x.playerId===p.id).reduce((n,x)=>n+x.amount,0)})).sort((a,b)=>b.total-a.total);
    emit('GameSettled',{bonuses:awards,sales,results:totals.map(p=>({...p,rank:1+totals.filter(q=>q.total>p.total).length}))});
  }
  function finishTurn(){if(s.ending)settle();else emit('TurnEnded');}
  function beginAcquisition(id){
    const m=s.merger,unitPrice=priceFor(COMPANIES.find(c=>c.id===id).tier,m.sizes[id]);
    const order=[...s.players.slice(s.turn),...s.players.slice(0,s.turn)];
    emit('AcquisitionStarted',{company:id,unitPrice,bonuses:bonuses(s,id,unitPrice),queue:order.filter(p=>p.stocks[id]>0).map(p=>p.id)});
    advanceMerger();
  }
  function advanceMerger(){
    const m=s.merger;if(m.queue.length)return;
    if(!m.remaining.length){emit('MergerCompleted');return;}
    const max=Math.max(...m.remaining.map(id=>m.sizes[id])),ties=m.remaining.filter(id=>m.sizes[id]===max);
    if(ties.length>1)emit('AcquisitionOrderRequested',{choices:ties});else beginAcquisition(ties[0]);
  }
  if(command.type==='setMode'){
    requireRule(s.status==='lobby'&&actor===s.hostId,'只有房主可以在开局前修改游戏模式。');
    requireRule(['classic','tycoon'].includes(command.mode),'请选择经典模式或大亨模式。');
    emit('GameModeChanged',{mode:command.mode});return events;
  }
  if(command.type==='start'){
    requireRule(s.status==='lobby'&&actor===s.hostId,'只有房主可以开始尚未开局的牌桌。');
    requireRule(s.players.length>=3&&s.players.length<=6,'朋友房需要 3–6 位玩家。');
    const deck=providedDeck?[...providedDeck]:shuffledDeck();
    requireRule(deck.length===108&&new Set(deck).size===108&&deck.every(t=>TILES.includes(t)),'发牌顺序无效。');
    const initial=s.players.map(p=>({id:p.id,nickname:p.nickname,tile:deck.shift()}));
    const sortTile=t=>t.at(-1).charCodeAt(0)*12+parseInt(t);
    const first=[...initial].sort((a,b)=>sortTile(a.tile)-sortTile(b.tile))[0].id;
    const firstIndex=initial.findIndex(p=>p.id===first),order=[...initial.slice(firstIndex),...initial.slice(0,firstIndex)];
    const players=order.map(p=>({id:p.id,nickname:p.nickname,hand:deck.splice(0,6)}));
    emit('GameStarted',{mode:s.mode,players,initialTiles:initial.map(p=>p.tile),deck});return events;
  }
  requireRule(s.status==='playing','当前没有正在进行的对局。');
  if(command.type==='declareEnd'){owner();requireRule(!s.ending&&canEnd(s),'尚未达到结束条件，或已宣布结束。');emit('GameEndDeclared');return events;}
  requireRule(actingPlayer(s)===actor,'请等待当前玩家完成操作。');
  const p=player(s,actor);
  if(command.type==='place'){
    requireRule(s.phase==='place','当前不是放置地块的阶段。');requireRule(p.hand.includes(command.tile),'请选择你手中的地块。');
    const info=inspectTile(s,command.tile);requireRule(!['permanent','temporary','invalid'].includes(info.type),info.type==='permanent'?'不能连接两家安全公司，请在回合末更换这张地块。':'这张地块暂时无法放置。');
    emit('TilePlaced',{playerId:actor,tile:command.tile});
    if(info.type==='found')emit('FoundingRequested',{tiles:info.tiles,available:info.available});
    else if(info.type==='grow')emit('CompanyExpanded',{company:info.companies[0],tiles:info.tiles});
    else if(info.type==='independent')emit('IndependentHotelAdded');
    else{
      const sizes=Object.fromEntries(info.companies.map(id=>[id,size(s,id)])),max=Math.max(...Object.values(sizes));
      emit('MergerInitiated',{tiles:info.tiles,companies:info.companies,sizes});
      const winners=info.companies.filter(id=>sizes[id]===max);if(winners.length===1){emit('SurvivorChosen',{company:winners[0]});advanceMerger();}
    }
  }else if(command.type==='pass'){
    requireRule(s.phase==='place'&&p.hand.every(t=>['permanent','temporary'].includes(inspectTile(s,t).type)),'仍有合法地块可以放置。');emit('PlacementPassed');
  }else if(command.type==='found'){
    requireRule(s.phase==='found'&&s.founding.available.includes(command.company),'请选择尚未成立的公司。');
    const n=s.founding.tiles.length,shares=s.bank[command.company]>0?1:0;
    emit('CompanyFounded',{playerId:actor,company:command.company,tiles:s.founding.tiles,shares,cash:shares?0:priceFor(COMPANIES.find(c=>c.id===command.company).tier,n)});
  }else if(command.type==='survivor'){
    requireRule(s.phase==='survivor','当前不需要选择存续公司。');const m=s.merger,max=Math.max(...Object.values(m.sizes));
    requireRule(m.companies.includes(command.company)&&m.sizes[command.company]===max,'请选择规模并列最大的公司。');emit('SurvivorChosen',{company:command.company});advanceMerger();
  }else if(command.type==='acquisition'){
    requireRule(s.phase==='acquisition'&&s.merger.choices.includes(command.company),'请选择待收购的并列公司。');beginAcquisition(command.company);
  }else if(command.type==='dispose'){
    requireRule(s.phase==='dispose','当前无需处置股票。');const m=s.merger,{sell,trade}=command;
    requireRule(Number.isInteger(sell)&&sell>=0&&Number.isInteger(trade)&&trade>=0,'出售与换股数量必须为非负整数。');
    requireRule(sell+trade*2<=p.stocks[m.current],'没有足够的被收购公司股票。');requireRule(trade<=s.bank[m.survivor],'存续公司没有足够的股票可供兑换。');
    emit('SharesDisposed',{playerId:actor,company:m.current,survivor:m.survivor,sell,trade,unitPrice:m.unitPrice});advanceMerger();
  }else if(command.type==='buy'){
    requireRule(s.phase==='buy','请先完成落地及并购。');requireRule(command.stocks&&typeof command.stocks==='object'&&!Array.isArray(command.stocks),'购股清单无效。');
    const entries=Object.entries(command.stocks);requireRule(entries.length>0&&entries.every(([id,n])=>ids.includes(id)&&Number.isInteger(n)&&n>0&&n<=3),'购股数量必须是 1–3 的整数。');
    const count=entries.reduce((n,[,v])=>n+v,0);requireRule(count+s.bought<=3,'每回合最多买入 3 股。');
    for(const [id,n] of entries)requireRule(size(s,id)>0&&s.bank[id]>=n,'公司尚未成立或股票库存不足。');
    const items=entries.map(([id,count])=>({company:id,count,unitPrice:price(s,id)})),total=items.reduce((n,i)=>n+i.count*i.unitPrice,0);
    requireRule(p.cash>=total,'可用现金不足。');emit('StocksPurchased',{playerId:actor,items,total});
  }else if(command.type==='endTurn'){
    requireRule(s.phase==='buy','请先完成本回合的落地与并购。');
    const count=Math.min(6-p.hand.length,s.deck.length);if(count>0)emit('TilesDrawn',{playerId:actor,tiles:s.deck.slice(0,count)});
    const illegal=p.hand.filter(t=>inspectTile(s,t).type==='permanent');
    if(illegal.length)emit('TurnEndPrepared',{tiles:illegal});else finishTurn();
  }else if(command.type==='exchange'){
    requireRule(s.phase==='exchange','只能在回合结束时更换永久非法地块。');
    const tiles=command.tiles;requireRule(Array.isArray(tiles)&&new Set(tiles).size===tiles.length&&tiles.every(t=>s.exchangeEligible.includes(t)),'只能更换本次检查出的永久非法地块。');
    emit('UnplayableTilesExchanged',{playerId:actor,discarded:tiles,drawn:s.deck.slice(0,Math.min(tiles.length,s.deck.length))});finishTurn();
  }else throw new GameError('不支持的操作。');
  return events;
}
export function project(s,viewer){
  if(s.status==='deleted')throw new GameError('这间牌桌已由房主删除。',410);
  const self=player(s,viewer);if(!self)throw new GameError('你不是这间朋友房的成员。',403);
  const m=s.merger;
  return {name:s.name,mode:s.mode||'classic',initialTiles:[...(s.initialTiles||[])],hostId:s.hostId,status:s.status,phase:s.phase,revision:s.revision,round:s.round,turnPlayerId:s.players[s.turn]?.id,actingPlayerId:actingPlayer(s),ending:s.ending,canEnd:s.status==='playing'&&canEnd(s),board:{...s.board},discarded:[...s.discarded],remainingTiles:s.deck.length,
    players:s.players.map(p=>({id:p.id,nickname:p.nickname})),companies:COMPANIES.map(c=>({...c,size:size(s,c.id),price:price(s,c.id),available:s.bank[c.id],bonuses:bonusRates(s.mode,price(s,c.id))})),
    self:s.status==='lobby'?{id:self.id}:{id:self.id,cash:self.cash,stocks:{...self.stocks},hand:[...self.hand],bought:s.players[s.turn].id===viewer?s.bought:0,legalTiles:self.hand.map(tile=>({tile,...inspectTile(s,tile)}))},
    choices:s.phase==='found'?[...s.founding.available]:s.phase==='survivor'?m.companies.filter(id=>m.sizes[id]===Math.max(...Object.values(m.sizes))):s.phase==='acquisition'?[...m.choices]:[],
    merger:m?{survivor:m.survivor||null,company:m.current||null,unitPrice:m.unitPrice||null}:null,
    exchangeEligible:s.phase==='exchange'&&s.players[s.turn].id===viewer?[...s.exchangeEligible]:[],
    results:s.results?s.results.map(r=>({playerId:r.playerId,rank:r.rank})):null};
}
export function preview(s,viewer,tile){
  const p=player(s,viewer);requireRule(p&&s.status!=='lobby','尚未开局。');
  let tilePreview=null;
  if(tile){requireRule(p.hand.includes(tile),'只能预览自己的地块。');const info=inspectTile(s,tile);tilePreview={type:info.type,companies:info.companies.map(id=>({id,size:size(s,id),price:price(s,id),ownShares:p.stocks[id]}))};}
  const stocksValue=ids.reduce((n,id)=>n+p.stocks[id]*price(s,id),0);
  return {cash:p.cash,stocksValue,total:p.cash+stocksValue,tile:tilePreview,includesBonuses:false};
}
