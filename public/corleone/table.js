import {allyEffect,area,button,icon,markFamily,name,node,title} from './play/kit.js';
import {commands} from './play/actions.js';
import {board} from './play/board.js';

let screen, previous, draft, lastView;
function section(caption,cls){
  const el=node('section','',cls);
  el.append(node('h2',caption));return el;
}
function fresh(){return {mode:null,space:undefined,fields:{},cards:new Set(),inspect:null,zoom:1};}
export function renderGame(parent,r,viewer,send,manage){
  const me=r.players.find(p=>p.id===viewer);
  if(!screen){
    for(let child=parent;child.parentElement && child!==document.body;child=child.parentElement){
      for(const peer of child.parentElement.children)if(peer!==child)peer.inert=true;
    }
    const root=parent.attachShadow({mode:'open'});
    screen=node('div','','empire-screen');root.append(screen);
    const css=document.createElement('link');css.rel='stylesheet';css.href='/corleone/play/screen.css';root.prepend(css);
  }
  const key=r.id+'/'+r.revision;
  if(previous!==key){draft=fresh();previous=key;}
  const snapshot=JSON.stringify(r);
  if(lastView===snapshot)return;
  lastView=snapshot;
  const d=draft;
  const who=id=>r.players.find(p=>p.id===id)?.nickname || '中立';
  const inTurn=r.actingPlayerId===viewer;
  function inspectCard(card){
    const dialog=node('dialog','','card-sheet');
    dialog.setAttribute('aria-label',title(card)+'牌面');
    dialog.append(node('small',card.kind==='ally'?'第 '+card.act+' 幕盟友':'任务牌'),node('h2',title(card)));
    if(card.kind==='job'){
      dialog.append(node('p','所需货物　'+card.cost.map(name).join('、')),
        node('p','赏金　'+card.moneyCards.map(v=>'$'+v).join(' + ')),node('p',card.effect));
    }else dialog.append(node('p',allyEffect(card)));
    dialog.append(button('关闭',()=>dialog.close()));
    dialog.onclose=()=>dialog.remove();
    screen.getRootNode().append(dialog);
    dialog.showModal();
  }
  function refresh(){
    const top=screen.querySelector('.map-scroll')?.scrollTop||0,left=screen.querySelector('.map-scroll')?.scrollLeft||0;
    const railScroll=screen.querySelector('.ledger')?.scrollTop||0;
    const sideScroll=screen.querySelector('.supply')?.scrollTop||0;
    const dockScroll=screen.querySelector('.details')?.scrollTop||0;
    const handScroll=screen.querySelector('.card-row')?.scrollLeft||0;
    const focus=screen.getRootNode().activeElement;
    const controlSelector='button, select, a';
    const focusIndex=focus && [...screen.querySelectorAll(controlSelector)].indexOf(focus);
    screen.replaceChildren();
    const head=node('header','','play-head');
    const brand=node('strong','柯里昂帝国','wordmark');brand.prepend(icon('suitcase'));
    const current=r.actingPlayerId??r.picking??r.markerOwner;
    head.append(brand,node('span','第 '+r.act+' 幕 / 4'),node('b',name(r.phase)),
      node('span',r.paused?'对局暂停':current!=null?(current===viewer?'你的回合':who(current)+'行动'):r.phase==='finished'?'已结束':'同时结算','turn'));
    const back=node('a','离开牌桌');back.href='/corleone';head.append(back);
    const supply=section('公共供应','supply');
    function stock(k,label,n){
      const row=node('div','','stock-line');row.append(icon(k),node('span',label),node('b',String(n)));supply.append(row);
    }
    supply.append(node('h3','金库'));
    for(const v of [1,2,3,5])stock('money','$'+v,r.supply.cash[v]||0);
    supply.append(node('h3','货物'));
    for(const k of ['gun','booze','bloodMoney','narcotics'])stock(k,name(k),r.supply.goods[k]||0);
    supply.append(node('h3','公共牌堆'));
    stock('job','任务',r.supply.jobs);stock('job','弃牌',r.supply.discardedJobs);
    r.supply.allies.forEach((n,i)=>stock('ally','第 '+(i+1)+' 幕',n));
    const legend=node('p','点街区查看相邻站位，点圆位查看影响范围。占位颜色对应家族总览，中央公园只提供后场收益。','hint');supply.append(legend);

    const nextTurf=r.act<4 && r.board.turfs.find(t=>t.businesses.length===1);
    if(nextTurf)supply.append(node('h3','下一幕开业'),node('p',nextTurf.id+'号 '+area(nextTurf.id)),node('small','按街区编号，优先填最低编号的空铺位。'));
    const ledger=node('aside','','ledger');
    const roster=section('家族总览','roster'),table=node('table');
    const hdr=node('tr');for(const h of ['家族','手牌','待派','地盘'])hdr.append(node('th',h));table.append(hdr);
    for(const p of r.players){
      const row=node('tr');row.classList.toggle('mine',p.id===viewer);
      const controls=r.board.turfs.filter(t=>t.control.at(-1)===p.id).length;
      for(const val of [p.nickname+(p.id===viewer?'（你）':''),p.handCount,p.reserve?.length??'—',controls])row.append(node('td',String(val)));
      markFamily(row.firstChild,r,p.id);
      table.append(row);
    }
    roster.append(table);ledger.append(roster);
    if(me.reserve?.length){
      const reserve=section('待派人物','reserve');
      for(const figure of new Set(me.reserve)){
        const piece=node('span',name(figure)+' ×'+me.reserve.filter(f=>f===figure).length);
        piece.prepend(icon('ally'));reserve.append(piece);
      }
      ledger.append(reserve);
    }
    function selectCard(c){
      d.mode=c.kind;d.fields={card:c.id};d.space=undefined;d.inspect=null;refresh();
    }
    const market=section('公共任务','market'),contracts=node('div','','contracts');
    for(const c of r.publicJobs){
      if(!c){contracts.append(node('span','空位','empty'));continue;}
      const b=button('',()=>{if(inTurn&&!r.icons&&!r.offeredJobs&&!r.paused)selectCard(c);else inspectCard(c);},'contract '+c.color);
      b.append(node('b',title(c)),node('small',c.cost.map(name).join('、')),node('strong','赏金 $'+c.moneyCards.reduce((a,b)=>a+b,0)));
      contracts.append(b);
    }
    market.append(contracts);ledger.append(market);
    const allies=section('本幕盟友','allies');
    for(const c of r.allies||[]){const item=button(title(c),()=>inspectCard(c));item.prepend(icon('ally'));allies.append(item);}
    if(!r.allies?.length)allies.append(node('p','无公开盟友'));
    ledger.append(allies);
    const intel=section('地盘档案','intel');
    const district=d.inspect==='park'||Number.isInteger(d.inspect)?d.inspect:null;
    if(district!==null){
      const adjacent=r.spaces.filter(s=>s.turfs.includes(district));
      intel.append(node('p','相邻站位　'+adjacent.map(s=>s.space+1).join('、')));
    }
    if(district==='park')intel.append(node('h3','中央公园'),node('p','只提供后场收益：存入一张现金。'));
    else if(d.inspect?.kind)intel.append(node('b',title(d.inspect)),node('p',d.inspect.effect));
    else {
      const spot=r.spaces?.find(s=>s.space===d.inspect?.station);
      const turf=r.board.turfs.find(t=>t.id===(spot?.turfs.find(Number.isInteger) ?? d.inspect)) || r.board.turfs[0];
      intel.append(node('h3',turf.id+'号 '+area(turf.id)+' / '+turf.name),node('p',turf.control.length?'控制家族　'+who(turf.control.at(-1)):'尚无家族控制'));
      for(const id of turf.businesses){
        const def=r.businesses[id],p=r.board.placements.find(x=>x.space===id);
        intel.append(node('p','前场　'+def.front.map(name).join('、')+'\n后场　'+def.back.map(name).join('、')+(p?'\n占位　'+who(p.family)+' '+name(p.figure):'')));
      }
    }
    ledger.append(intel);
    const bag=section('我的手提箱','bag');bag.append(node('p',me.suitcase?.map(title).join('、')||'空'));
    if(r.revealedMoney){const fact=r.revealedMoney;bag.append(node('p','公开入箱　'+who(fact.playerId)+'　'+(fact.values??[fact.value]).map(v=>'$'+v).join('、')));}
    ledger.append(bag);
    const settings=node('details','','room-settings');
    settings.append(node('summary','牌桌设置'),node('p',r.name+' / '+r.id));
    const feedback=node('small','');
    settings.append(button('复制邀请链接',async()=>{
      try{if(await manage.invite())feedback.textContent='已复制邀请链接';}
      catch(error){feedback.textContent=error.message;}
    }),feedback);
    if(r.hostId===viewer)settings.append(button('删除牌桌',async()=>{
      if(!window.confirm('删除这间牌桌？'))return;
      try{await send({type:'deleteRoom'});}catch(error){feedback.textContent=error.message;}
    }));
    ledger.append(settings);
    if(r.scores?.length){const scores=section('最终结算','scores');scores.append(node('strong','获胜家族　'+r.winners.map(who).join('、')));for(const s of r.scores)scores.append(node('p',who(s.id)+'　$'+s.total));ledger.prepend(scores);}

    const hand=section(r.phase==='bid'||r.icons?.includes('giveCash')?'箱中出价现金':'我的手牌','hand');
    const strip=node('div','','card-row'),inCase=r.phase==='bid'||r.icons?.includes('giveCash');
    for(const c of inCase?me.suitcase.filter(c=>c.kind==='money'):me.hand){
      const selected=d.cards.has(c.id);
      const b=button('',()=>{
        if(['job','ally'].includes(c.kind) && !inTurn && r.phase!=='tribute'){inspectCard(c);return;}
        if(d.cards.has(c.id))d.cards.delete(c.id);else d.cards.add(c.id);
        if(inTurn&&!r.icons&&!r.offeredJobs&&!r.paused&&['job','ally'].includes(c.kind)&&r.phase==='familyBusiness'){
          d.mode=c.kind;d.fields={card:c.id};d.cards.delete(c.id);
        }
        refresh();
      },'hand-tile '+c.kind);
      b.setAttribute('aria-pressed',String(selected || d.fields.card===c.id));b.title=c.effect||title(c);
      b.append(node('small',name(c.kind)),icon(c.good||c.kind),node('strong',title(c)));
      if(['job','ally'].includes(c.kind)){
        const group=node('div','','hand-piece');
        const info=button('牌面',()=>inspectCard(c),'read-card');
        info.setAttribute('aria-label','查看'+title(c)+'牌面');
        group.append(b,info);strip.append(group);
      }else strip.append(b);
    }
    if(!strip.children.length)strip.append(node('small','空'));hand.append(strip);
    if(inCase){
      for(const c of me.hand.filter(c=>['job','ally'].includes(c.kind)))hand.append(button('查看'+title(c),()=>inspectCard(c),'read-card'));
    }
    const menu=section('行动','menu'),details=section('行动详情','details');
    const alerts=node('p','','alert');alerts.role='alert';details.append(alerts);
    async function submit(cmd){
      if(r.paused||d.busy)return;
      d.busy=true;
      try{await send(cmd);}catch(error){alerts.textContent=error.message;}finally{d.busy=false;}
    }
    commands({r,me,d,refresh,submit},menu,details);
    const stage=node('section','','stage');
    const caption=node('div','','influence-caption');
    const surface=board(r,d,(kind,id)=>{
      if(kind==='shop')d.inspect=r.board.turfs.find(t=>t.businesses.includes(id)).id;
      if(inTurn&&!r.icons&&!r.offeredJobs&&!r.paused&&r.phase==='familyBusiness'){
        const free=kind==='shop'?me.reserve.includes('thug')&&!r.board.placements.some(p=>p.space===id):
          me.reserve.some(f=>f!=='thug')&&r.spaces.find(s=>s.space===id)?.available;
        if(free){d.mode=kind;d.fields={};d.space=id;}
      }
      if(kind==='spot')d.inspect={station:id};
      refresh();
    },id=>{d.inspect=id;refresh();},caption);
    const zoom=node('div','','zoom');
    for(const [label,change] of [['+',.25],['−',-.25],['适配',0]]){
      const b=button(label,()=>{d.zoom=change?Math.min(2,Math.max(1,d.zoom+change)):1;refresh();});b.title=change>0?'放大地图':change<0?'缩小地图':'恢复地图比例';zoom.append(b);
    }
    surface.firstChild.style.width=surface.firstChild.style.height=d.zoom*100+'%';
    stage.append(surface,zoom,caption);
    const dock=node('div','','command-dock');dock.append(hand,menu,details);
    screen.append(head,supply,stage,ledger,dock);
    if(typeof focusIndex==='number' && focusIndex>=0) screen.querySelectorAll(controlSelector)[focusIndex]?.focus({preventScroll:true});
    surface.scrollTo(left,top);ledger.scrollTop=railScroll;supply.scrollTop=sideScroll;details.scrollTop=dockScroll;strip.scrollLeft=handScroll;
  }
  refresh();
}
