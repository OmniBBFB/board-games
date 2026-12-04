import {area,backs,button,name,node,payout,title} from './kit.js';

export function commands(ctx,menu,detail){
  const {r,me,d,refresh,submit}=ctx;
  const options=[],fields=d.fields;
  const nickname=id=>r.players.find(p=>p.id===id)?.nickname || '中立';
  const shops=r.board.turfs.flatMap(t=>t.businesses.map((id,i)=>[id,area(t.id)+(i?' 新商铺':' 初始商铺')]));
  const pieces=r.board.placements;
  const free=shops.filter(([id])=>!pieces.some(p=>p.space===id));
  const spots=(r.spaces||[]).filter(s=>s.available).map(s=>[s.space,(s.space+1)+' / '+s.turfs.map(area).join('、')]);
  const turfs=r.board.turfs.map(t=>[t.id,area(t.id)]);
  const markers=r.board.turfs.flatMap(t=>t.control.flatMap((id,index)=>id===me.id?[[{turf:t.id,index},area(t.id)+' 第 '+(index+1)+' 枚']]:[]));
  const cards=()=>[...d.cards];
  const preview=(icons,prior=[])=>detail.append(node('p','预计可领　'+payout(icons,r.supply,prior),'estimate'));
  function field(key,label,choices){
    const holder=node('label',label),s=node('select');holder.append(s);detail.append(holder);
    const current=key==='space'?d.space:fields[key];
    let index=choices.findIndex(([v])=>JSON.stringify(v)===JSON.stringify(current));
    if(index<0)index=0;
    choices.forEach(([,t],i)=>s.add(new Option(t,String(i))));
    s.selectedIndex=choices.length?index:-1;
    function assign(v){if(key==='space')d.space=v;else fields[key]=v;}
    assign(choices[index]?.[0]);
    s.onchange=()=>{if(key==='space')d.inspect=null;assign(choices[s.selectedIndex][0]);refresh();};
    return choices[index]?.[0];
  }
  function add(key,label,build){options.push({key,label,build});}
  function confirm(label,payload){const b=button(label,()=>submit(payload()),'confirm');b.disabled=r.paused;detail.append(b);}
  function ordered(){field('controllerFirst','前场领取顺序',[[false,'行动家族先'],[true,'控制家族先']]);}
  function prior(space){
    const owner=r.board.turfs.find(t=>t.businesses.includes(space))?.control.at(-1);
    return fields.controllerFirst && owner!=null && owner!==me.id ? r.businesses[space].front : [];
  }
  function attach(key,entries,fallback){
    if(!entries.length)return;
    field(key,fallback,entries.map(x=>[x.id,title(x)]));
  }
  function pieceOptions(list){return list.map(p=>[p.space,nickname(p.family)+' '+name(p.figure)+' / '+p.turfs.map(area).join('、')]);}
  function relocations(p){
    if(!p)return [];
    if(p.figure==='policeChief')return turfs;
    return ['thug','unionBoss'].includes(p.figure)?free:spots;
  }
  function markerField(){field('replacement','控制标记',[[null,'放弃放置'],...markers]);}
  const myTurn=r.actingPlayerId===me.id;
  if(r.phase==='familyBusiness' && myTurn){
    if(r.offeredJobs){
      for(const c of r.offeredJobs)add(c.id,title(c),()=>{detail.append(node('p',c.effect));confirm('保留任务',()=>({type:'keepJob',card:c.id}));});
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
        if(['muscleIn','muscledOut'].includes(k)){
          const list=k==='muscleIn'?pieces.filter(p=>p.family===me.id):pieces;
          field('target','移动人物',pieceOptions(list));
          const p=list.find(p=>p.space===fields.target);
          const dest=relocations(p);
          if(k==='muscleIn'&&p)dest.push([p.space,'原位']);
          field('destination','目的地',dest);ordered();
        }
        confirm('执行'+name(k),()=>({type:'useIcon',icon:k,...fields,cards:cards(),targets:[fields.a,fields.b].filter(x=>x!=null)}));
        if(!r.mandatory)confirm('放弃此收益',()=>({type:'skipIcon',icon:k}));
      });
    }else{
      if(me.reserve.includes('thug') && free.length)add('shop','派遣打手',()=>{
        field('space','商铺前场',free);ordered();
        preview(r.businesses[d.space].front,prior(d.space));
        confirm('确认派遣打手',()=>({type:'place',figure:'thug',space:d.space,controllerFirst:fields.controllerFirst}));
      });
      const family=[...new Set(me.reserve.filter(k=>k!=='thug'))];
      if(family.length && spots.length)add('spot','派遣成员',()=>{
        field('figure','家族成员',family.map(k=>[k,name(k)]));field('space','圆形站位',spots);
        preview(backs(r,d.space));confirm('确认派遣成员',()=>({type:'place',figure:fields.figure,space:d.space}));
      });
      const jobs=[...me.hand,...r.publicJobs].filter(c=>c?.kind==='job');
      if(jobs.length)add('job','完成任务',()=>{
        attach('card',jobs,'任务牌');const c=jobs.find(j=>j.id===fields.card);
        detail.append(node('p','支付 '+c.cost.map(name).join('、')+'。'+c.effect));
        if(c.type==='shakedown'){field('space','勒索目标',shops);ordered();}
        field('rewardFirst','赏金顺序',[[true,'先拿赏金'],[false,'先用能力']]);
        preview([...c.moneyCards.map(v=>'money'+v),...(c.type==='shakedown'?r.businesses[d.space].front:[])]);
        confirm('支付并完成',()=>({type:'completeJob',...fields,controllerFirst:!!fields.controllerFirst,space:d.space,cards:cards()}));
      });
      const allies=me.hand.filter(c=>c.kind==='ally');
      if(allies.length)add('ally','使用盟友',()=>{
        attach('card',allies,'盟友');const c=allies.find(x=>x.id===fields.card);
        let effects=[],earlier=[];
        if(c.type==='unionBoss'){
          field('space','商铺',free);ordered();
          if(d.space!=null){effects=Array(c.repeat).fill(r.businesses[d.space].front).flat();earlier=prior(d.space);}
        }else if(c.type==='mayor'){
          field('space','圆形站位',spots);const s=r.spaces.find(s=>s.space===d.space);
          if(c.effect!=='backs'){field('turf','控制相邻地盘',turfs.filter(([id])=>s?.turfs.includes(id)));if(markers.length>=9)markerField();}
          if(c.effect!=='control')effects=backs(r,d.space);
        }else if(c.type==='policeChief'){
          field('turf','街区',turfs);
          if(c.act!==3){
            const targets=pieces.filter(p=>p.turfs.includes(fields.turf)&&p.figure!=='policeChief'&&(c.act===1||p.family!=null&&p.family!==me.id));
            field('target','目标人物',pieceOptions(targets));
            if(c.act===1)field('destination','移动至',relocations(targets.find(p=>p.space===fields.target)));
          }
        }else effects=Array(c.repeat==='controlledTurfs'?r.board.turfs.filter(t=>t.control.at(-1)===me.id).length:c.repeat).fill(c.effect);
        preview(effects,earlier);confirm('确认使用盟友',()=>({type:'playAlly',...fields,space:d.space}));
      });
    }
  }
  if(r.phase==='bid'&&!me.submitted)add('bid','提交暗标',()=>{detail.append(node('p','从箱中勾选现金，可空标。'));confirm('提交出价',()=>({type:'bid',cards:cards()}));});
  if(r.phase==='tribute'&&me.hand.length>r.handLimit)add('tribute','进贡',()=>{detail.append(node('p','从手牌选 '+(me.hand.length-r.handLimit)+' 张弃牌。'));confirm('确认进贡',()=>({type:'tribute',cards:cards()}));});
  if(r.phase==='pickAlly'&&r.picking===me.id)for(const c of r.allies)add(c.id,title(c),()=>confirm('收下盟友',()=>({type:'pickAlly',card:c.id})));
  if(r.phase==='turfWar'&&r.markerOwner===me.id)add('marker','地盘标记',()=>{markerField();confirm('确认标记',()=>({type:'controlMarker',replacement:fields.replacement}));});
  const chosen=options.find(o=>o.key===d.mode);
  for(const o of options)menu.append(button(o.label,()=>{d.inspect=null;d.mode=o.key;d.space=undefined;d.fields={};refresh();},chosen===o?'selected':''));
  if(!options.length)menu.append(node('p',r.phase==='finished'?'已结算':'等待其他家族'));
  if(chosen)chosen.build();
  else detail.append(node('p',r.paused?'等待玩家重新连接':options.length?'选择一项行动，或点选地图上的商铺与站位。':'可以查看地图和公开牌。'));
}
