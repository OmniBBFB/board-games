export const text={
  familyBusiness:'家族行动',bid:'暗标竞价',tribute:'进贡',turfWar:'地盘争夺',pickAlly:'选择盟友',finished:'终局',
  money:'现金',good:'货物',job:'任务',ally:'盟友',gun:'枪械',booze:'酒',bloodMoney:'血钱',narcotics:'毒品',
  rose:'柯里昂帝国',family:'家族成员',thug:'打手',don:'家主',consigliere:'顾问',heir:'继承人',mayor:'市长',unionBoss:'工会会长',policeChief:'警察局长',
  taxAdvisor:'税务顾问',smallTimeBookie:'小庄家',hiredMuscle:'雇佣打手',familyAccountant:'家族会计',policeEvidenceManager:'证物管理员',capo:'头目',hollywoodProducer:'制片人',familySoldier:'家族士兵',hotelOwner:'酒店老板',
  shakedown:'勒索',cantRefuse:'无法拒绝',backroomDeal:'密室交易',extortion:'敲诈',muscledOut:'驱离',muscleIn:'重新派遣',intimidation:'威慑',takeTheCannoli:'带走甜点',driveByShooting:'飞车袭击',carBomb:'汽车炸弹',
  giveCash:'交出箱中现金',offerDiscard:'弃一张手牌',pickDiscard:'选牌入箱',first:'取得先手',suitcase:'存入一张现金',bank1:'直接入箱 $1',chooseGood:'选择普通货物',exchangeGoods:'弃一张换货物',exchange1:'弃一张得 $5',exchange2:'弃两张得 $5',exchange3:'弃三张得 $8'
};
export const name=k=>text[k] || (/^money[1235]$/.test(k)?'$'+k.slice(-1):k);
export const title=c=>c.kind==='money'?'$'+c.value:name(c.type||c.good);
export const pieceName = figure => ['don','consigliere','heir'].includes(figure) ? '家族成员' : name(figure);
export function node(tag,content='',cls='') {
  const n=document.createElement(tag);n.className=cls;n.textContent=content;return n;
}
export function button(content,fn,cls='') {
  const n=node('button',content,cls);n.type='button';n.onclick=fn;return n;
}
const shapes={
 rose:'<path d="m4 9 4-6 6 1 5-1 2 6-5 6-6 1-6-4z"/><path d="m7 8 3-2 6 1-2 5-4-1-1-3 4 1 M13 15l-1 7m1-4 5-2"/>',
 money:'<path d="M2 6h20v13H2z"/><path d="M5 9h2m10 7h2"/><ellipse cx="12" cy="12.5" rx="3.2" ry="4"/>',
 job:'<path d="M4 3h12l4 4v14H4z"/><path d="M15 3v5h5 M7 11h8 M7 14h5"/><circle cx="16" cy="17" r="2"/>',
 ally:'<path d="M4 21q1-6 8-7 7 1 8 7z"/><path d="M8 8v1a4 4 0 0 0 8 0V8 M5 7h14l-4-4-5 1-2 3"/>',
 gun:'<path d="M3 7h18v5H11l-3 8H4l3-9H3z"/><path d="M11 12h4l-2 3h-3 M16 8v3"/>',
 booze:'<path d="M9 2h6v6l3 4v9H6v-9l3-4z"/><path d="M9 5h6 M7 14h10v4H7z"/>',
 bloodMoney:'<path d="M2 8h20v12H2z"/><path d="M12 3s-4 6-4 8a4 4 0 0 0 8 0c0-2-4-8-4-8z M4 17h3"/>',
 narcotics:'<path d="m5 11 6-7a5 5 0 0 1 8 7l-6 7a5 5 0 0 1-8-7z"/><path d="m8 8 8 6"/>',
 suitcase:'<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M8 7V4h8v3 M2 12q10 4 20 0 M11 12h2v4h-2z"/>',
 first:'<path d="M4 21h15V9l-3-5-3-2v4l-3-2-6 9 3 2 5-3-6 9z"/><circle cx="12" cy="8" r=".7"/>',
 exchange:'<path d="M2 8h17l-4-4 M22 16H5l4 4" fill="none"/>',
 thug:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 16v-6h10v6 M6 10h12l-2-3H8z"/>',
 family:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="2.6"/><path d="M7 17q1-4 5-4t5 4"/>'
};
export function icon(k) {
  const key=shapes[k]?k:k.startsWith('money')||k==='bank1'?'money':'exchange';
  const n=node('span','','symbol '+key);n.title=name(k);n.setAttribute('aria-label',name(k));
  n.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+shapes[key]+'</svg>';return n;
}
export const areas=['','华尔街','布鲁克林','上东区','皇后区','上西区','中城','切尔西'];
export const area=id=>areas[id] || '中央公园';
export const jobColors={green:'绿色',blue:'蓝色',gray:'灰色',yellow:'黄色'};
export function backs(room,space) {
  return room.spaces?.find(s=>s.space===space)?.turfs.flatMap(t=>t==='park'?['suitcase']:room.board.turfs.find(x=>x.id===t).businesses.flatMap(b=>room.businesses[b].back)) || [];
}
export function payout(effects,supply,other=[],otherAt=0) {
  const cash={...supply.cash},goods={...supply.goods},result=new Map();
  let jobs=supply.jobs+supply.discardedJobs;
  const sequence=[...effects.slice(0,otherAt),...other,...effects.slice(otherAt)];
  for(const [i,e] of sequence.entries()) {
    let key=name(e),n=1;
    if(/^money[1235]$/.test(e)||e==='bank1'){
      n=[5,3,2,1].find(v=>v<=Number(e.at(-1))&&cash[v]>0) || 0;
      if(n)cash[n]--;
      key=e==='bank1'?'入箱现金':'现金';
    }else if(['booze','bloodMoney','gun','narcotics'].includes(e)){
      n=goods[e]>0?1:0;if(n)goods[e]--;
    }else if(e==='job'){n=jobs>0?1:0;if(n)jobs--;}
    if((i<otherAt || i>=otherAt+other.length) && n)result.set(key,(result.get(key)||0)+n);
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
