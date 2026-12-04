export const text={
  familyBusiness:'家族行动',bid:'暗标竞价',tribute:'进贡',turfWar:'地盘争夺',pickAlly:'选择盟友',finished:'终局',
  money:'现金',good:'货物',job:'任务',ally:'盟友',gun:'枪械',booze:'酒',bloodMoney:'血钱',narcotics:'毒品',
  thug:'打手',don:'家主',consigliere:'顾问',heir:'继承人',mayor:'市长',unionBoss:'工会会长',policeChief:'警察局长',
  taxAdvisor:'税务顾问',smallTimeBookie:'小庄家',hiredMuscle:'雇佣打手',familyAccountant:'家族会计',policeEvidenceManager:'证物管理员',capo:'头目',hollywoodProducer:'制片人',familySoldier:'家族士兵',hotelOwner:'酒店老板',
  shakedown:'勒索',cantRefuse:'无法拒绝',backroomDeal:'密室交易',extortion:'敲诈',muscledOut:'驱离',muscleIn:'重新派遣',intimidation:'威慑',takeTheCannoli:'带走甜点',driveByShooting:'飞车袭击',carBomb:'汽车炸弹',
  giveCash:'交出箱中现金',offerDiscard:'弃一张手牌',pickDiscard:'选牌入箱',first:'取得先手',suitcase:'存入一张现金',bank1:'直接入箱 $1',chooseGood:'选择普通货物',exchangeGoods:'弃一张换货物',exchange1:'弃一张得 $5',exchange2:'弃两张得 $5',exchange3:'弃三张得 $8'
};
export const name=k=>text[k] || (/^money[1235]$/.test(k)?'$'+k.slice(-1):k);
export const title=c=>c.kind==='money'?'$'+c.value:name(c.type||c.good);
export function node(tag,content='',cls='') {
  const n=document.createElement(tag);n.className=cls;n.textContent=content;return n;
}
export function button(content,fn,cls='') {
  const n=node('button',content,cls);n.type='button';n.onclick=fn;return n;
}
const shapes={
  money:'<rect x="2" y="6" width="20" height="13" rx="2"/><circle cx="12" cy="12.5" r="3.5"/>',
  job:'<path d="M5 2h10l5 5v15H5z M15 2v6h5 M8 12h8m-8 4h6"/>',
  ally:'<circle cx="12" cy="8" r="4"/><path d="M3 21q0-8 9-8t9 8z M5 6h14"/>',
  gun:'<path d="M2 6h20v5H11l-3 9H4l3-9H2z"/>',
  booze:'<path d="M10 2h4v6l3 4v10H7V12l3-4z M8 14h8v4H8z"/>',
  bloodMoney:'<path d="M2 8h20v12H2z M12 3q-7 8 0 10 7-2 0-10z"/>',
  narcotics:'<path d="m6 11 6-7a5 5 0 018 7l-7 8a5 5 0 01-8-7z M8 9l7 6"/>',
  suitcase:'<path d="M2 8h20v13H2z M8 8V4h8v4 M2 13h20"/>',
  exchange:'<path d="M2 8h18l-5-5 M22 16H4l5 5"/>'
};
export function icon(k) {
  const key=shapes[k]?k:k.startsWith('money')||k==='bank1'?'money':k==='first'?'ally':'exchange';
  const n=node('span','','symbol '+key);n.title=name(k);n.setAttribute('aria-label',name(k));
  n.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+shapes[key]+'</svg>';return n;
}
export const areas=['','华尔街','布鲁克林','上东区','皇后区','上西区','中城','切尔西'];
export const area=id=>areas[id] || '中央公园';
export function backs(room,space) {
  return room.spaces?.find(s=>s.space===space)?.turfs.flatMap(t=>t==='park'?['suitcase']:room.board.turfs.find(x=>x.id===t).businesses.flatMap(b=>room.businesses[b].back)) || [];
}
export function payout(effects,supply,first=[]) {
  const cash={...supply.cash},goods={...supply.goods},result=new Map();
  let jobs=supply.jobs+supply.discardedJobs;
  for(const [i,e] of [...first,...effects].entries()) {
    let key=name(e),n=1;
    if(/^money[1235]$/.test(e)||e==='bank1'){
      n=[5,3,2,1].find(v=>v<=Number(e.at(-1))&&cash[v]>0) || 0;
      if(n)cash[n]--;
      key=e==='bank1'?'入箱现金':'现金';
    }else if(['booze','bloodMoney','gun','narcotics'].includes(e)){
      n=goods[e]>0?1:0;if(n)goods[e]--;
    }else if(e==='job'){n=jobs>0?1:0;if(n)jobs--;}
    if(i>=first.length && n)result.set(key,(result.get(key)||0)+n);
  }
  return [...result].map(([k,n])=>k+(k.includes('现金')&&['入箱现金','现金'].includes(k)?' $':' ×')+n).join('，') || '无直接收益';
}

export function markFamily(element,room,id) {
  const seat=room.players.findIndex(p=>p.id===id);
  element.style.setProperty('--family',seat<0?'var(--neutral-piece)':'var(--seat-'+(seat+1)+')');
  element.classList.add('family-mark');
}

export function allyEffect(card) {
  const effects={
    displace:'将警察局长放到一个街区，并将该街区一名可移动人物移至新的空位。',
    removeEnemy:'将警察局长放到一个街区，移除该街区一名对手人物。',
    removeAllEnemies:'将警察局长放到一个街区，移除该街区所有对手人物。',
    backs:'将市长放在圆形站位，使用相邻商铺的后场收益。',
    control:'将市长放在圆形站位，在一个相邻街区放置控制标记。',
    backsAndControl:'将市长放在圆形站位，在一个相邻街区放置控制标记，并使用相邻商铺的后场收益。',
    front:'将工会会长放入商铺，使用该商铺的前场收益',
    bank1:'从公库将 $1 直接放入手提箱', chooseGood:'领取一张自选普通货物',
    suitcase:'将一张手中现金放入手提箱',
  };
  const effect=effects[card.effect] || '从公库领取 '+name(card.effect);
  if(card.repeat==='controlledTurfs')return '每控制一个街区，'+effect+'一次。';
  if(card.repeat>1)return effect+'，共 '+card.repeat+' 次。';
  return effect.endsWith('。')?effect:effect+'。';
}
