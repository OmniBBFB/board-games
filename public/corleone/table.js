import {cardMapTargets,hasAction,movementPlan,pickPlan,jobPayment,paymentSummary} from './play/interaction.js';
import {allyEffect,area,button,icon,markFamily,name,node,title} from './play/kit.js';
import {commands} from './play/actions.js';
import {board} from './play/board.js';
import {installWorkSheet} from './play/work-sheet.js';
import {showLog} from './play/log.js';
import {showScores,showTurfControl} from './play/scoring.js';

let screen, workSheet, previous, draft, lastView, gridRoom, showGrid=false;

function readToggle(storage,key){
  try{return window[storage].getItem(key)==='true';}catch{return false;}
}
function saveToggle(storage,key,value){
  try{window[storage].setItem(key,String(value));}catch{/* Keep the toggle usable in this tab. */}
}
let dark=readToggle('localStorage','corleone.dark');

function section(caption,cls){
  const el=node('section','',cls);
  el.append(node('h2',caption));return el;
}
function fresh(){return {mode:null,space:undefined,fields:{},cards:new Set(),inspect:null,cardInfo:null,zoom:1};}

export function renderGame(parent,r,viewer,send,manage){
  const me=r.players.find(p=>p.id===viewer);
  if(!screen){
    for(let child=parent;child.parentElement && child!==document.body;child=child.parentElement){
      for(const peer of child.parentElement.children)if(peer!==child)peer.inert=true;
    }
    const root=parent.attachShadow({mode:'open'});
    screen=node('div','','empire-screen');root.append(screen);
    const css=document.createElement('link');css.rel='stylesheet';css.href='/corleone/play/screen.css';root.prepend(css);
    workSheet=installWorkSheet(screen);
  }
  const gridKey='corleone.grid.'+r.id;
  if(gridRoom!==r.id){
    gridRoom=r.id;showGrid=readToggle('sessionStorage',gridKey);
  }
  // Other players can submit while this player is still assembling a bid or tribute.
  const simultaneous=(r.phase==='bid' && !me.submitted) ||
    (r.phase==='tribute' && me.hand.length>r.handLimit);
  const key=[r.id,viewer,r.act,simultaneous?r.phase:r.revision].join('/');
  if(previous!==key){draft=fresh();previous=key;}
  const snapshot=key+JSON.stringify(r);
  if(lastView===snapshot)return;
  lastView=snapshot;
  const d=draft;
  const who=id=>r.players.find(p=>p.id===id)?.nickname || '中立';
  const canStart=r.phase==='familyBusiness' && r.actingPlayerId===viewer && !r.turn &&
    !r.icons && !r.offeredJobs && !r.paused;
  if(!d.mode && r.icons?.length)d.mode=r.icons[0];
  const inCase=r.phase==='bid'||r.icons?.includes('giveCash');

  function inspectCard(card){
    d.cardInfo=card;refresh();
    if(matchMedia('(max-width:760px)').matches)screen.querySelector('.details').scrollIntoView({block:'nearest'});
  }
  function refresh(){
    const scrolls=['.map-scroll','.ledger','.supply','.card-row','.log-list'];
    const offsets=scrolls.map(s=>{const el=screen.querySelector(s);return [el?.scrollLeft||0,el?.scrollTop||0];});
    const openSettings=screen.querySelector('.room-settings')?.open;
    const returnFocus=screen.getRootNode().activeElement;
    const focusTitle=returnFocus?.getAttribute('aria-label') || returnFocus?.title;
    workSheet.setTurnReminder(hasAction(r,viewer));
    screen.replaceChildren();screen.classList.toggle('dark',dark);
    const head=node('header','','play-head');
    const brand=node('strong','柯里昂帝国','wordmark');brand.prepend(icon('rose'));
    const current=r.actingPlayerId??r.picking??r.markerOwner;
    head.append(brand,node('span','第 '+r.act+' 幕','act'),node('b',name(r.phase)),
      node('span',r.paused?'对局暂停':current!=null?(current===viewer?'你的回合':who(current)+'行动'):r.phase==='finished'?'已结束':'同时结算','turn'));
    const tools=node('div','','table-tools');
    const theme=button('深色',()=>{dark=!dark;saveToggle('localStorage','corleone.dark',dark);refresh();});
    theme.title='深色配色';theme.setAttribute('aria-pressed',String(dark));
    const network=button('全部连线',()=>{showGrid=!showGrid;saveToggle('sessionStorage',gridKey,showGrid);refresh();});
    network.title='显示本局所有站位与街区的连线';network.setAttribute('aria-pressed',String(showGrid));
    const cover=button('工作图',workSheet.open,'work-toggle');cover.title='切换项目进度表（B），按 Esc 返回';
    const back=node('a','离开牌桌');back.href='/corleone';tools.append(theme,network,cover,back);head.append(tools);
    const supply=section('公共供应','supply');
    function stock(k,label,n,card){
      const row=card?button('',()=>inspectCard(card),'stock-line'):node('div','','stock-line');
      row.append(icon(k),node('span',label),node('b',String(n)));supply.append(row);
    }
    supply.append(node('h3','金库'));
    for(const v of [1,2,3,5])stock('money','$'+v,r.supply.cash[v]||0,{kind:'money',value:v});
    supply.append(node('h3','货物'));
    for(const k of ['gun','bloodMoney','booze','narcotics'])stock(k,name(k),r.supply.goods[k]||0,{kind:'good',good:k});
    supply.append(node('h3','抽牌堆'));
    stock('job','任务',r.supply.jobs);stock('job','弃牌',r.supply.discardedJobs);
    r.supply.allies.forEach((n,i)=>stock('ally','幕 '+(i+1),n));
    const next=r.act<4 && r.board.turfs.find(t=>t.businesses.length===1);
    if(next)supply.append(node('h3','下一幕开业'),node('p',next.id+'号 '+area(next.id)));
    const ledger=node('aside','','ledger');
    const roster=section('家族席位','roster');
    for(const [i,p] of r.players.entries()){
      const b=button('',()=>{d.cardInfo={kind:'seat',player:p.id};refresh();},'seat-row');
      const identity=node('span','','identity');
      identity.append(node('b',p.nickname,'name'),node('small',(p.id===viewer?'你 · ':'')+'手牌 '+p.handCount+' 张','meta'));
      const reserve=node('span','','reserve');
      const thugs=p.reserve.filter(f=>f==='thug').length;
      for(const [k,label,n] of [['thug','打手',thugs],['family','成员',p.reserve.length-thugs]]){
        const amount=node('span','','piece-count');amount.dataset.kind=k;
        amount.append(icon(k),node('small',label),node('b',String(n)));reserve.append(amount);
      }
      markFamily(b,r,p.id);b.title=p.nickname;b.dataset.seat=p.id;
      b.append(node('b',String(i+1),'seal'),identity,reserve);roster.append(b);
    }
    ledger.append(roster);
    for(const [heading,cards,cls] of [['公共任务',r.publicJobs,'market'],['本幕盟友',r.allies,'allies']]){
      const group=section(heading,cls);
      for(const c of cards||[]){
        if(!c){group.append(node('p','空位','meta'));continue;}
        const b=button('',()=>inspectCard(c),'entry '+(cls==='market'?'contract':'ally'));
        const words=node('span','','name');words.append(node('b',title(c),'name'),node('small',c.cost?c.cost.map(name).join('、'):'第 '+c.act+' 幕','name meta'));
        b.title=title(c);b.append(icon(c.kind),words,node('strong',c.moneyCards?'$'+c.moneyCards.reduce((a,v)=>a+v,0):'›','payout'));group.append(b);
      }
      if(!cards?.length)group.append(node('p','无公开牌','meta'));
      ledger.append(group);
    }
    const log=section('对局记录','archive');showLog(log,r);ledger.append(log);
    const settings=node('details','','room-settings');settings.open=Boolean(openSettings);
    settings.append(node('summary','手提箱与牌桌设置'),node('h3','我的手提箱'));
    for(const c of me.suitcase||[])settings.append(button(title(c),()=>inspectCard(c)));
    if(!me.suitcase?.length)settings.append(node('small','空'));
    if(r.revealedMoney){const fact=r.revealedMoney;settings.append(node('p','公开入箱　'+who(fact.playerId)+'　'+(fact.values??[fact.value]).map(v=>'$'+v).join('、')));}
    const feedback=node('small','');settings.append(node('p',r.name+' / '+r.id),button('复制邀请链接',async()=>{
      try{if(await manage.invite())feedback.textContent='已复制邀请链接';}catch(error){feedback.textContent=error.message;}
    }),feedback);
    if(r.hostId===viewer)settings.append(button('删除牌桌',async()=>{
      if(!window.confirm('删除这间牌桌？'))return;
      try{await send({type:'deleteRoom'});}catch(error){feedback.textContent=error.message;}
    }));
    ledger.append(settings);
    if(r.scores?.length){
      const scores=section('最终结算','scores');showScores(scores,r,who);ledger.prepend(scores);
    }

    const hand=section(inCase?'箱中现金':'我的手牌','hand'),strip=node('div','','card-row');
    const source=inCase?me.suitcase.filter(c=>c.kind==='money'):me.hand;
    hand.firstChild.append(node('small','　'+source.length+' 张','meta'));
    const plan=pickPlan(r,me,d);
    if(plan){
      const value=source.filter(c=>d.cards.has(c.id) && c.kind==='money').reduce((sum,c)=>sum+c.value,0);
      const picks=plan.min===plan.max?'需 '+plan.max+' 张':'最多 '+plan.max+' 张';
      hand.firstChild.append(node('small','　已选 '+d.cards.size+' 张 / '+picks+(value?' · $'+value:''),'pick-count'),
        button(d.reading?'返回选牌':'查看牌面',()=>{d.reading=!d.reading;d.cardInfo=null;refresh();},'read-mode'));
    }
    for(const c of source){
      const choosing=plan && !d.reading;
      const b=button('',()=>{
        if(!choosing)return inspectCard(c);
        if(d.cards.has(c.id))d.cards.delete(c.id);else if(plan.max===1){d.cards.clear();d.cards.add(c.id);}else d.cards.add(c.id);
        d.cardInfo=null;refresh();
      },'hand-tile '+c.kind);
      b.disabled=Boolean(choosing && (!plan.accept(c)||(plan.max!==1 && d.cards.size>=plan.max && !d.cards.has(c.id))));
      b.setAttribute('aria-pressed',String(d.cards.has(c.id)||d.cardInfo?.id===c.id));
      b.title=title(c);b.append(node('small',name(c.kind)),icon(c.good||c.kind),node('strong',title(c),'name'));strip.append(b);
    }
    if(!strip.children.length)strip.append(node('small','空'));hand.append(strip);
    if(inCase){for(const c of me.hand.filter(c=>['job','ally'].includes(c.kind)))hand.append(button('查看'+title(c),()=>inspectCard(c),'read-card'));}
    const menu=section(canStart?'派遣':'行动','menu'),details=section('行动详情','details');
    const body=node('div','','detail-body'),buttons=node('div','','commands');
    const alerts=node('p',d.error||'','alert');alerts.role='alert';
    async function submit(cmd){
      if(r.paused||d.busy)return;
      d.busy=true;
      try{await send(cmd);}catch(error){if(d===draft){d.error=error.message;refresh();}}finally{d.busy=false;}
    }
    if(r.turn?.ready){
      menu.append(node('p',who(r.turn.owner)+'确认回合','meta'));
      details.firstChild.textContent='行动已结算';
      body.append(node('p',r.turn.owner===viewer?'确认结束后交接回合。':'等待行动家族确认结束回合。'));
      if(r.turn.owner===viewer)buttons.append(button('确认结束回合',()=>submit({type:'endTurn'}),'confirm'));
    }else commands({r,me,d,refresh,submit,buttons},menu,body);
    if(plan){
      const valid=d.cards.size>=plan.min && d.cards.size<=plan.max;
      const primary=buttons.querySelector('.confirm');
      if(primary&&!valid)primary.disabled=true;
    }
    const c=d.cardInfo;
    if(r.offeredJobs && !c)details.firstChild.textContent='选择保留的任务';
    if(c){
      body.replaceChildren();buttons.replaceChildren();
      if(c.kind==='seat'){
        const p=r.players.find(p=>p.id===c.player);
        details.firstChild.textContent='家族席位';
        body.append(node('b',p.nickname),node('p','手牌 '+p.handCount+' 张 · 控制 '+r.board.turfs.filter(t=>t.control.at(-1)===p.id).length+' 个街区'));
        if(p.reserve)body.append(node('p','待派打手 '+p.reserve.filter(k=>k==='thug').length+' · 家族成员 '+p.reserve.filter(k=>k!=='thug').length));
      }else if(c.kind==='district'){
        details.firstChild.textContent=c.turf==='park'?'中央公园':c.turf+'号 '+area(c.turf);
        body.append(node('p','相邻站位　'+r.spaces.filter(s=>(s.available||r.board.placements.some(p=>p.space===s.space))&&s.turfs.includes(c.turf)).map(s=>s.space+1).join('、')));
        if(c.turf==='park')body.append(node('p','仅后场 · 存入一张现金'));
        else{
          const turf=r.board.turfs.find(t=>t.id===c.turf);
          showTurfControl(body,r,turf,who);
          for(const id of turf.businesses){
            const def=r.businesses[id];body.append(node('p','前场 '+def.front.map(name).join('、')+' / 后场 '+def.back.map(name).join('、')));
          }
        }
      }else{
        details.firstChild.textContent=c.kind==='ally'?'第 '+c.act+' 幕盟友':name(c.kind)+'牌';
        const heading=node('h3',title(c));heading.prepend(icon(c.good||c.kind));body.append(heading);
        if(c.kind==='ally')body.append(node('p',allyEffect(c)));
        if(c.kind==='job')body.append(node('p','支付　'+c.cost.map(name).join('、')),node('p','赏金　'+c.moneyCards.map(v=>'$'+v).join(' + ')),node('p',c.effect));
        if(c.kind==='money')body.append(node('p','面额 $'+c.value+'。可通过入箱效果存入手提箱。'));
        if(c.kind==='good')body.append(node('p',c.good==='narcotics'?'支付任务费用时可代替一种普通货物。':'可作为一份'+name(c.good)+'支付任务费用。'));
        const playable=canStart && (me.hand.some(x=>x.id===c.id)||r.publicJobs.some(x=>x?.id===c.id));
        if(playable && c.kind==='job')body.append(node('p',paymentSummary(jobPayment(c.cost,me.hand)),'payment-status'));
        if(playable && ['job','ally'].includes(c.kind))buttons.append(button(c.kind==='job'?'准备执行任务':'准备使用盟友',()=>{
          delete d.paymentChoice;d.reading=false;d.mode=c.kind;d.fields={card:c.id};d.space=undefined;d.cards.clear();d.cardInfo=null;refresh();
        },'confirm'));
      }
      buttons.prepend(button('返回行动',()=>{d.cardInfo=null;refresh();},'back-action'));
    }
    if(r.phase==='familyBusiness'){
      const undo=button('撤回一步',()=>submit({type:'undoStep'}),'undo');
      undo.disabled=!r.turn?.canUndo;buttons.prepend(undo);
    }
    for(const b of buttons.children)if(r.paused)b.disabled=true;
    body.prepend(alerts);details.append(body,buttons);
    const stage=node('section','','stage'),caption=node('div','','influence-caption');
    const movement=movementPlan(r,me,d);
    const cardTargets=canStart ? cardMapTargets(r,me,d) : null;
    function cardPick(kind,id){
      if(!cardTargets)return false;
      if(kind==='district' && !cardTargets.turfs.length)return false;
      if(kind==='district' && cardTargets.turfs.includes(id))d.fields.turf=id;
      else if(kind===cardTargets.kind && cardTargets.spaces.includes(id))d.space=id;
      else return true;
      d.inspect=null;d.cardInfo=null;refresh();return true;
    }
    function movePick(kind,id){
      if(!movement)return false;
      const piece=movement.pieces.find(p=>p.space===id);
      d.cardInfo=null;
      if(kind==='district' && movement.piece?.figure==='policeChief' && movement.destinations.includes(id)){
        d.fields.destination=id;
      }else if(kind==='district' && movement.chief){
        if(!r.board.turfs.some(t=>t.id===id) || d.fields.turf===id)return true;
        d.fields.turf=id;delete d.fields.target;delete d.fields.destination;
      }else if(kind!=='district' && piece){
        d.fields.target=id;d.fields.destination=piece.figure==='policeChief'?piece.turfs[0]:id;
      }else if(kind!=='district' && movement.piece?.figure!=='policeChief' && movement.destinations.includes(id)){
        d.fields.destination=id;
      }
      d.inspect=null;refresh();return true;
    }
    const surface=board(r,d,(kind,id)=>{
      if(movePick(kind,id) || cardPick(kind,id))return;
      d.cardInfo=null;
      if(kind==='shop')d.inspect=r.board.turfs.find(t=>t.businesses.includes(id)).id;
      if(canStart){
        const free=kind==='shop'?me.reserve.includes('thug')&&!r.board.placements.some(p=>p.space===id):
          me.reserve.some(f=>f!=='thug')&&r.spaces.find(s=>s.space===id)?.available;
        if(free){d.mode=kind;d.fields={};d.cards.clear();d.space=id;}
      }
      if(kind==='spot')d.inspect={station:id};
      refresh();
    },id=>{
      if(movePick('district',id) || cardPick('district',id))return;
      d.inspect=id;d.cardInfo={kind:'district',turf:id};refresh();
    },caption,showGrid,movement,cardTargets);
    const zoom=node('div','','zoom');
    for(const [label,change] of [['+',.25],['−',-.25],['适配',0]]){
      const b=button(label,()=>{d.zoom=change?Math.min(2,Math.max(1,d.zoom+change)):1;refresh();});b.title=change>0?'放大地图':change<0?'缩小地图':'恢复地图比例';zoom.append(b);
    }
    surface.firstChild.style.width=surface.firstChild.style.height=d.zoom*100+'%';
    stage.append(surface,zoom,caption);
    const dock=node('div','','command-dock');dock.classList.toggle('choosing-job',Boolean(r.offeredJobs)&&!c);dock.append(hand,menu,details);
    screen.append(head,supply,stage,ledger,dock);
    if(focusTitle)[...screen.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.title)===focusTitle)?.focus({preventScroll:true});
    scrolls.forEach((s,i)=>screen.querySelector(s)?.scrollTo(...offsets[i]));
  }
  refresh();
}
