import {area,name,pieceName} from './kit.js';
export function hasAction(r,id){
  const me=r.players.find(p=>p.id===id);
  if(!me || r.paused || r.phase==='finished')return false;
  if(r.phase==='bid')return !me.submitted;
  if(r.phase==='tribute')return me.hand.length>r.handLimit;
  if(r.phase==='pickAlly')return r.picking===id;
  if(r.phase==='turfWar')return r.markerOwner===id;
  return r.actingPlayerId===id;
}
export function pickPlan(r,me,d){
  if(!hasAction(r,me.id)||r.turn?.ready||r.offeredJobs)return null;
  const any=()=>true,cash=c=>c.kind==='money';
  const mode=d.mode;
  if(r.phase==='bid')return {min:0,max:me.suitcase.filter(cash).length,accept:cash};
  if(r.phase==='tribute'){const n=me.hand.length-r.handLimit;return {min:n,max:n,accept:any};}
  if(r.icons?.includes(mode)){
    if(mode==='backroomDeal')return {min:0,max:3,accept:cash};
    if(mode==='giveCash'){const n=Math.min(3,me.suitcase.filter(cash).length);return {min:n,max:n,accept:cash};}
    const n={suitcase:1,exchange1:1,exchange2:2,exchange3:3,exchangeGoods:1,offerDiscard:1}[mode];
    if(n)return {min:n,max:n,accept:mode==='suitcase'?cash:any};
  }
  return null;
}
// Enumerate quantities by good, so swapping two copies of the same card is one choice.
export function jobPayment(cost,hand){
  const stock=type=>hand.filter(c=>c.kind==='good' && c.good===type);
  const wild=stock('narcotics');
  const ordinary=[...new Set(cost)].filter(type=>type!=='narcotics').map(type=>({
    type,need:cost.filter(g=>g===type).length,cards:stock(type)
  }));
  const choices=[];
  function visit(index,paid,replacements){
    if(replacements.length>wild.length)return;
    if(index===ordinary.length){
      const cards=[...paid,...wild.slice(0,replacements.length)];
      const counts=new Map();
      for(const c of cards)counts.set(c.good,(counts.get(c.good)||0)+1);
      const label=[...counts].map(([k,n])=>name(k)+(n>1?' ×'+n:'')).join(' ＋ ');
      const substitute=replacements.filter(k=>k!=='narcotics');
      choices.push({key:JSON.stringify([...counts]),ids:cards.map(c=>c.id),
        label:label+(substitute.length?'（代'+substitute.map(name).join('、')+'）':'')});
      return;
    }
    const {type,need,cards}=ordinary[index];
    for(let n=Math.min(need,cards.length);n>=0;n--){
      visit(index+1,paid.concat(cards.slice(0,n)),replacements.concat(Array(need-n).fill(type)));
    }
  }
  const requiredWild=cost.filter(k=>k==='narcotics');
  visit(0,[],requiredWild);
  const deficits=ordinary.flatMap(({type,need,cards})=>Array(Math.max(0,need-cards.length)).fill(type));
  const missing=requiredWild.concat(deficits).slice(wild.length);
  return {choices,missing};
}
export function paymentSummary({choices,missing}){
  if(!choices.length)return '货物不足 · 还缺 '+missing.map(name).join('、');
  if(choices.length===1)return '自动支付　'+choices[0].label;
  return '有 '+choices.length+' 种支付组合，请选择一种。';
}

export function cardMapTargets(room,player,draft){
  if(draft.mode==='job'){
    const card=[...player.hand,...room.publicJobs].find(c=>c?.id===draft.fields.card);
    if(card?.type==='shakedown')return {kind:'shop',spaces:room.board.turfs.flatMap(t=>t.businesses),turfs:[]};
  }
  if(draft.mode==='ally'){
    const card=player.hand.find(c=>c.id===draft.fields.card);
    if(card?.type==='mayor'){
      const spots=room.spaces.filter(s=>s.available);
      const adjacent=spots.find(s=>s.space===draft.space)?.turfs || [];
      return {kind:'spot',spaces:spots.map(s=>s.space),turfs:card.effect==='backs'?[]:adjacent.filter(Number.isInteger)};
    }
  }
  return null;
}
function pointName(room,position,isChief){
  if(isChief)return area(position);
  if(typeof position==='number')return (position+1)+' 号站位';
  const turf=room.board.turfs.find(t=>t.businesses.includes(position));
  return area(turf.id)+'商铺';
}

export function movementPlan(room,player,draft){
  if(!hasAction(room,player.id) || room.turn?.ready)return null;
  const {mode,fields}=draft;
  const chief=mode==='ally' && player.hand.some(card=>
    card.id===fields.card && card.type==='policeChief' && card.effect==='displace');
  const reuse=mode==='muscleIn';
  if(!chief && !(room.icons?.includes(mode) && (reuse || mode==='muscledOut')))return null;

  const {placements,turfs}=room.board;
  const occupied=new Set(placements.map(piece=>piece.space));
  const freeShops=turfs.flatMap(turf=>turf.businesses).filter(shop=>!occupied.has(shop));
  const freeStations=room.spaces.filter(station=>station.available).map(station=>station.space);
  function places(piece){
    if(piece.figure==='policeChief')return turfs.map(t=>t.id).filter(id=>id!==piece.turfs[0]);
    const free=['thug','unionBoss'].includes(piece.figure)?freeShops:freeStations;
    return reuse?[piece.space,...free]:free;
  }
  const candidates=placements.filter(piece=>{
    if(reuse && piece.family!==player.id)return false;
    if(chief && (piece.figure==='policeChief' || !piece.turfs.includes(fields.turf)))return false;
    return places(piece).length>0;
  });
  const piece=candidates.find(p=>p.space===fields.target);
  const destinations=piece?places(piece):[];
  const isChief=piece?.figure==='policeChief';
  const origin=isChief?piece.turfs[0]:piece?.space;
  const needsDistrict=chief && !turfs.some(t=>t.id===fields.turf);
  let message;
  if(needsDistrict){
    message='先点地图上任一编号街区（1–7），决定警察局长去哪里。';
  }else if(piece){
    const to=fields.destination===origin?'原位':pointName(room,fields.destination,isChief);
    message=pieceName(piece.figure)+' · '+pointName(room,origin,isChief)+' → '+to;
  }else if(chief){
    message=area(fields.turf)+(candidates.length?'有可驱离的人物。点高亮棋子，再点同类型空位。':'没有可驱离的人物，可直接确认放置局长。');
  }else{
    message=candidates.length?'在地图点选棋子，再点高亮的目的地。':'该范围内没有可移动人物。';
  }
  return {chief,pieces:candidates,piece,destinations,message,
    valid:!needsDistrict && (piece?destinations.includes(fields.destination):!candidates.length)};
}
