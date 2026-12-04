import {movementPlan,jobPayment,paymentSummary} from './interaction.js';
import {area,backs,button,icon,jobColors,name,pieceName,node,payout,title} from './kit.js';

export function commands(ctx,menu,detail){
  const {r,me,d,refresh,submit,buttons}=ctx;
  const options=[],fields=d.fields;
  const nickname=id=>r.players.find(p=>p.id===id)?.nickname || '中立';
  const shops=r.board.turfs.flatMap(t=>t.businesses.map((id,i)=>[id,area(t.id)+(i?' 新商铺':' 初始商铺')]));
  const pieces=r.board.placements;
  const free=shops.filter(([id])=>!pieces.some(p=>p.space===id));
  const spots=(r.spaces||[]).filter(s=>s.available).map(s=>[s.space,(s.space+1)+' / '+s.turfs.map(area).join('、')]);
  const turfs=r.board.turfs.map(t=>[t.id,area(t.id)]);
  const markers=r.board.turfs.flatMap(t=>t.control.flatMap((id,index)=>id===me.id?[[{turf:t.id,index},area(t.id)+' 第 '+(index+1)+' 枚']]:[]));
  const cards=()=>[...d.cards];
  function preview(icons,other=[],otherAt=0){
    detail.append(node('p','预计可领　'+payout(icons,r.supply,other,otherAt),'estimate'));
    for(const k of new Set(icons)){
      const chip=node('span','','gain');const n=icons.filter(v=>v===k).length;
      chip.append(icon(k),name(k)+(n>1?' ×'+n:''));detail.append(chip);
    }
  }
  function field(key,label,choices){
    const holder=node('label',label),s=node('select');holder.append(s);detail.append(holder);
    const current=key==='space'?d.space:fields[key];
    let index=choices.findIndex(([v])=>JSON.stringify(v)===JSON.stringify(current));
    if(index<0)index=0;
    choices.forEach(([,t],i)=>s.add(new Option(t,String(i))));
    s.selectedIndex=choices.length?index:-1;
    function assign(v){if(key==='space')d.space=v;else fields[key]=v;}
    assign(choices[index]?.[0]);
    s.onchange=()=>{
      if(key==='card' || key==='turf'){
        d.cards.clear();
        delete fields.target;
        delete fields.destination;
      }
      if(key==='card'){
        delete d.paymentChoice;
        delete fields.turf;
        delete fields.rewardCount;
        d.space=undefined;
      }
      if(key==='space')d.inspect=null;
      assign(choices[s.selectedIndex][0]);
      refresh();
    };
    return choices[index]?.[0];
  }
  function add(key,label,build){options.push({key,label,build});}
  function confirm(label,payload,valid=true){const b=button(label,()=>submit(payload()),'confirm');b.disabled=r.paused||!valid;buttons.append(b);return b;}
  function ordered(always=false){
    const controller=r.board.turfs.find(t=>t.businesses.includes(d.space))?.control.at(-1);
    if(always || controller!=null && controller!==me.id)field('controllerFirst','前场领取顺序',[[false,'行动家族先'],[true,'控制家族先']]);
    else fields.controllerFirst=false;
  }
  function prior(space){
    const owner=r.board.turfs.find(t=>t.businesses.includes(space))?.control.at(-1);
    return fields.controllerFirst && owner!=null && owner!==me.id ? r.businesses[space].front : [];
  }
  function attach(key,entries,fallback){
    if(!entries.length)return;
    field(key,fallback,entries.map(x=>[x.id,title(x)]));
  }
  function pieceOptions(list){return list.map(p=>[p.space,nickname(p.family)+' '+pieceName(p.figure)+' / '+p.turfs.map(area).join('、')]);}
  function mapMove(){
    const m=movementPlan(r,me,d);
    if(!m)return true;
    detail.append(node('p',m.message,'move-instruction'));
    if(m.piece && !m.valid)detail.append(node('small','此效果必须移至另一个空位。'));
    return m.valid;
  }
  function markerField(){field('replacement','控制标记',[[null,'放弃放置'],...markers]);}
  const myTurn=r.actingPlayerId===me.id;
  if(r.phase==='familyBusiness' && myTurn){
    if(r.offeredJobs){
      detail.classList.add('offer-grid');
      for(const c of r.offeredJobs){
        const selected=fields.keep===c.id;
        const b=button('',()=>{fields.keep=c.id;refresh();},'offer');
        b.setAttribute('aria-pressed',String(selected));
        b.append(node('strong',title(c)),node('small',(jobColors[c.color]||c.color)+'任务'),node('span','费用　'+c.cost.map(name).join('、')),node('span','收益　'+c.moneyCards.map(v=>'$'+v).join(' + ')),node('p',c.effect));
        detail.append(b);
      }
      menu.append(node('p','从两张任务中保留一张'));
      confirm('确认保留任务',()=>({type:'keepJob',card:fields.keep}),Boolean(fields.keep));return;
    }else if(r.icons){
      for(const k of new Set(r.icons))add(k,name(k),()=>{
        preview([k]);
        if(['exchangeGoods','chooseGood'].includes(k))field('good','领取货物',['gun','booze','bloodMoney'].map(x=>[x,name(x)]));
        if(['intimidation','carBomb'].includes(k))field('turf','目标街区',turfs);
        if(k==='intimidation' && markers.length>=9)markerField();
        if(k==='extortion')field('victim','目标家族',r.players.filter(p=>p.id!==me.id).map(p=>[p.id,p.nickname]));
        if(k==='pickDiscard')field('pick','入箱',[[null,'不取牌'],...r.discards.map(c=>[c.id,title(c)])]);
        const enemies=pieces.filter(p=>p.family!=null && p.family!==me.id);
        if(k==='takeTheCannoli')field('target','打手',pieceOptions(enemies.filter(p=>p.figure==='thug')));
        if(k==='driveByShooting'){
          const choices=[[null,'不选择'],...pieceOptions(enemies)];
          field('a','第一目标',choices);field('b','第二目标',choices.filter(([id])=>id===null||pieces.find(p=>p.space===id)?.family!==pieces.find(p=>p.space===fields.a && fields.a!==null)?.family));
        }
        const valid=mapMove();
        if(k==='muscleIn' && fields.target!==undefined && fields.destination!=null && typeof fields.destination==='string')ordered(true);
        confirm('执行'+name(k),()=>({type:'useIcon',icon:k,...fields,cards:cards(),targets:[fields.a,fields.b].filter(x=>x!=null)}),valid);
        if(!r.mandatory)confirm('放弃此收益',()=>({type:'skipIcon',icon:k}));
      });
    }else{
      add('shop','派遣打手',()=>{
        field('space','商铺前场',[[undefined,'选择空商铺'],...free]);
        if(d.space==null)return detail.append(node('p','点选空商铺，预览前场收益。'));
        ordered();
        preview(r.businesses[d.space].front,prior(d.space));
        confirm('确认派遣打手',()=>({type:'place',figure:'thug',space:d.space,controllerFirst:fields.controllerFirst}));
      });
      const family=me.reserve.filter(k=>k!=='thug');
      add('spot','派遣成员',()=>{
        field('space','圆形站位',[[undefined,'选择空站位'],...spots]);
        if(d.space==null)return detail.append(node('p','点选空圆位，预览相邻后场收益。'));
        preview(backs(r,d.space));confirm('确认派遣成员',()=>({type:'place',figure:family[0],space:d.space}));
      });
      const jobs=[...me.hand,...r.publicJobs].filter(c=>c?.kind==='job');
      if(jobs.length)add('job','完成任务',()=>{
        attach('card',jobs,'任务牌');const c=jobs.find(j=>j.id===fields.card);
        const payment=jobPayment(c.cost,me.hand);
        detail.append(node('p','费用　'+c.cost.map(name).join('、')),node('p',c.effect),node('p',paymentSummary(payment),'payment-status'));
        let selected=payment.choices.length===1?payment.choices[0]:null;
        if(payment.choices.length>1){
          selected=payment.choices.find(option=>option.key===d.paymentChoice);
          for(const option of payment.choices){
            const pick=button(option.label,()=>{d.paymentChoice=option.key;refresh();},'payment-choice');
            pick.setAttribute('aria-pressed',String(option===selected));detail.append(pick);
          }
        }
        let front=[],controller;
        if(c.type==='shakedown'){
          field('space','勒索目标',shops);ordered();
          detail.append(node('p','可直接点选地图上的商铺，包括已有打手的商铺。','move-instruction'));
          front=r.businesses[d.space].front;
          controller=r.board.turfs.find(t=>t.businesses.includes(d.space)).control.at(-1);
        }
        const amounts=c.moneyCards;
        const choices=Array.from({length:amounts.length},(_,i)=>{
          const count=amounts.length-i, bills=amounts.slice(0,count).map(v=>'$'+v).join(' + ');
          return [count,(i===0?'全部领取':'只领 '+count+' 张')+'（'+bills+'）'];
        });
        const count=field('rewardCount','领取赏金',[...choices,[0,'跳过赏金']]);
        field('rewardFirst','赏金顺序',[[true,'先拿赏金'],[false,'先用能力']]);
        const cash=amounts.slice(0,count).map(v=>'money'+v);
        const other=controller!=null && controller!==me.id?front:[];
        const otherAt=(fields.rewardFirst?cash.length:0)+(fields.controllerFirst?0:front.length);
        preview(fields.rewardFirst?[...cash,...front]:[...front,...cash],other,otherAt);
        confirm('确认支付并执行',()=>({type:'completeJob',...fields,controllerFirst:!!fields.controllerFirst,space:d.space,cards:selected.ids}),Boolean(selected));
      });
      const allies=me.hand.filter(c=>c.kind==='ally');
      if(allies.length)add('ally','使用盟友',()=>{
        attach('card',allies,'盟友');const c=allies.find(x=>x.id===fields.card);
        let effects=[],earlier=[],valid=true;
        if(c.type==='unionBoss'){
          field('space','商铺',free);ordered();
          if(d.space!=null){effects=Array(c.repeat).fill(r.businesses[d.space].front).flat();earlier=prior(d.space);}
        }else if(c.type==='mayor'){
          field('space','圆形站位',spots);const s=r.spaces.find(s=>s.space===d.space);
          valid=Boolean(s);
          detail.append(node('p',c.effect==='backs'?'可直接点选地图上的空站位。':'可在地图上点选空站位，再点相邻街区放置控制标记。','move-instruction'));
          if(c.effect!=='backs'){field('turf','控制相邻地盘',turfs.filter(([id])=>s?.turfs.includes(id)));if(markers.length>=9)markerField();}
          if(c.effect!=='control')effects=backs(r,d.space);
        }else if(c.type==='policeChief'){
          field('turf','局长前往',c.act===1?[[undefined,'选择编号街区'],...turfs.map(([id,label])=>[id,id+'号 '+label])]:turfs);
          if(c.act===1)valid=mapMove();
          if(c.act===2)field('target','目标人物',pieceOptions(pieces.filter(p=>p.turfs.includes(fields.turf)&&p.family!=null&&p.family!==me.id)));
        }else effects=Array(c.repeat==='controlledTurfs'?r.board.turfs.filter(t=>t.control.at(-1)===me.id).length:c.repeat).fill(c.effect);
        preview(effects,earlier);confirm('确认使用盟友',()=>({type:'playAlly',...fields,space:d.space}),valid);
      });
    }
  }
  if(r.phase==='bid'&&!me.submitted)add('bid','提交暗标',()=>{detail.append(node('p','从箱中勾选现金，可空标。'));confirm('提交出价',()=>({type:'bid',cards:cards()}));});
  if(r.phase==='tribute'&&me.hand.length>r.handLimit)add('tribute','进贡',()=>{detail.append(node('p','从手牌选 '+(me.hand.length-r.handLimit)+' 张弃牌。'));confirm('确认进贡',()=>({type:'tribute',cards:cards()}));});
  if(r.phase==='pickAlly'&&r.picking===me.id)for(const c of r.allies)add(c.id,title(c),()=>confirm('收下盟友',()=>({type:'pickAlly',card:c.id})));
  if(r.phase==='turfWar'&&r.markerOwner===me.id)add('marker','地盘标记',()=>{markerField();confirm('确认标记',()=>({type:'controlMarker',replacement:fields.replacement}));});
  const choosingAction=r.phase==='familyBusiness' && myTurn && !r.icons && !r.offeredJobs;
  if(choosingAction && !d.mode)d.mode=me.reserve.some(k=>k!=='thug') && spots.length?'spot':'shop';
  const chosen=options.find(o=>o.key===d.mode) || (!choosingAction ? options[0] : null);
  if(chosen && !d.mode)d.mode=chosen.key;
  for(const o of options){
    // Tasks and allies are prepared by reading the corresponding card.
    if(choosingAction && !['shop','spot'].includes(o.key))continue;
    const b=button(o.label,()=>{
      d.cardInfo=null;d.inspect=null;d.mode=o.key;d.reading=false;d.space=undefined;d.fields={};d.cards.clear();refresh();
    },chosen===o?'selected':'');
    if(choosingAction){
      const thug=o.key==='shop';
      b.disabled=r.paused || (thug ? !me.reserve.includes('thug') || !free.length : !me.reserve.some(f=>f!=='thug') || !spots.length);
      b.replaceChildren(icon(thug?'thug':'family'),node('span',thug?'打手':'家族成员'),
        node('b',String(me.reserve.filter(f=>(f==='thug')===thug).length)));
    }
    menu.append(b);
  }
  if(!options.length)menu.append(node('p',r.phase==='finished'?'已结算':'等待其他家族'));
  if(chosen)chosen.build();
  else detail.append(node('p',r.paused?'等待玩家重新连接':options.length?'点选地图预览派遣收益，或从牌面准备任务与盟友行动。':'可以查看地图和公开牌。'));
}
