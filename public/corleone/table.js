const names = {
  cantRefuse:'无法拒绝',backroomDeal:'密室交易',extortion:'敲诈',muscledOut:'驱离',
  muscleIn:'重新派遣',intimidation:'威慑',takeTheCannoli:'带走甜点',driveByShooting:'飞车袭击',
  carBomb:'汽车炸弹',giveCash:'交出现金',offerDiscard:'弃一张牌',pickDiscard:'选择弃牌入箱',mayor:'市长',unionBoss:'工会会长',policeChief:'警察局长',hotelOwner:'酒店老板',
  familySoldier:'家族士兵',hiredMuscle:'雇佣打手',smallTimeBookie:'小庄家',
  policeEvidenceManager:'证物管理员',hollywoodProducer:'好莱坞制片人',
  bank1:'从公库直接存入 $1',chooseGood:'领取普通货物',thug:'打手',don:'家主',consigliere:'顾问',heir:'继承人',gun:'枪',booze:'酒',
  bloodMoney:'血钱',narcotics:'毒品',suitcase:'存入一张现金',first:'取得马头标记',job:'抽两张任务选一张',
  exchange1:'弃一张得 $5',exchange2:'弃两张得 $5',exchange3:'弃三张得 $3 和 $5',exchangeGoods:'弃牌换货物',
  shakedown:'勒索',taxAdvisor:'税务顾问',familyAccountant:'家族会计',capo:'头目',
};
const label = key => names[key] || (/^money\d$/.test(key) ? '领取 $'+key.at(-1) : key);
function cardName(c) {
  if (c.kind === 'money') return '$'+c.value;
  if (c.kind === 'job' && c.cost) return label(c.type)+'（'+c.cost.map(label).join('、')+' → '+c.moneyCards.map(v=>'$'+v).join(' + ')+'）';
  return label(c.type || c.good) + (c.kind === 'ally' ? ' · 第 '+c.act+' 幕' : '');
}
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function button(parent, text, fn) {
  const b = element('button',text);
  b.type = 'button';
  b.onclick = fn;
  parent.append(b);
}
function select(parent, prompt, entries) {
  const wrapper = element('label',prompt+' ');
  const input = element('select','');
  for (const [id,text] of entries) input.add(new Option(text,id));
  wrapper.append(input); parent.append(wrapper);
  return input;
}
function cards(parent, title, values) {
  const group = element('fieldset','');
  group.append(element('legend',title));
  for (const c of values) {
    const row = element('label','');
    const input = document.createElement('input');
    input.type='checkbox'; input.value=c.id;
    row.append(input,document.createTextNode(cardName(c)+' '));
    group.append(row);
  }
  parent.append(group);
  return () => Array.from(group.querySelectorAll(':checked'),el=>el.value);
}

export function renderGame(parent, room, viewer, send) {
  // Presence-only updates must preserve draft bids, tribute selections and targets.
  const key = [room.id,room.revision,room.paused].join('/');
  if (parent.dataset.key === key) return;
  parent.dataset.key=key;
  parent.replaceChildren();
  const self = room.players.find(p=>p.id===viewer);
  const nickname = id => room.players.find(p=>p.id===id)?.nickname || '中立';
  const turfName = id => id==='park'?'中央公园':room.board.turfs[id-1].name;
  const phases = {familyBusiness:'家族行动',turfWar:'地盘争夺',bid:'暗标',pickAlly:'选择盟友',tribute:'进贡',finished:'终局'};
  parent.append(element('h2','第 '+room.act+' 幕 · '+phases[room.phase]));
  const board = element('ul','');
  room.board.turfs.forEach(t => board.append(element('li',t.name+' · '+(t.control.length?nickname(t.control.at(-1))+' 控制':'尚无控制者'))));
  parent.append(board);
  if (room.businesses) {
    const list = element('details','');
    list.append(element('summary','查看商铺前场、后场和占位'));
    for (const turf of room.board.turfs) turf.businesses.forEach((id,i)=>{
      const shop = room.businesses[id];
      const piece = room.board.placements.find(p=>p.space===id);
      if (shop) list.append(element('p',turf.name+(i?' · 新商铺':' · 初始商铺')+
        ' — 前场 '+shop.front.map(label).join('、')+'；后场 '+shop.back.map(label).join('、')+
        (piece?' · '+nickname(piece.family)+' 占用':' · 空位')));
    });
    parent.append(list);
  }
  if (room.revealedMoney) {
    const fact = room.revealedMoney;
    const values = fact.values ?? [fact.value];
    if (values.length) parent.append(element('p','最近公开入箱：'+nickname(fact.playerId)+' '+values.map(v=>'$'+v).join('、')));
  }
  if (room.phase === 'finished') {
    for (const s of room.scores) parent.append(element('p',nickname(s.id)+' · $'+s.total+'（地盘 '+s.turfs+'，任务颜色 '+s.colors+'）'));
    parent.append(element('strong','获胜家族：'+room.winners.map(nickname).join('、')));
    return;
  }
  parent.append(element('p','手提箱：'+(self.suitcase.map(cardName).join('、') || '空')));
  const controls = element('fieldset','');
  controls.disabled=room.paused;
  parent.append(controls);
  if (room.phase === 'bid') {
    if (self.submitted) return controls.append(element('p','已提交，等待揭标'));
    const selected = cards(controls,'选择箱中的出价现金，可空标',self.suitcase.filter(c=>c.kind==='money'));
    return button(controls,'提交暗标',()=>send({type:'bid',cards:selected()}));
  }
  if (room.phase === 'pickAlly') {
    controls.append(element('p','轮到 '+nickname(room.picking)+' 选择盟友'));
    if (room.picking === viewer) room.allies.forEach(c=>button(controls,cardName(c),()=>send({type:'pickAlly',card:c.id})));
    return;
  }
  if (room.phase === 'tribute') {
    const limit = room.handLimit;
    if (self.hand.length <= limit) return controls.append(element('p','已完成进贡，等待其他家族'));
    const selected = cards(controls,'请选择 '+(self.hand.length-limit)+' 张弃牌',self.hand);
    return button(controls,'确认进贡',()=>send({type:'tribute',cards:selected()}));
  }
  if (room.phase === 'turfWar') {
    if (room.markerOwner !== viewer) return;
    room.board.turfs.forEach(t => t.control.forEach((owner,index) => {
      if (owner===viewer) button(controls,t.name+' · 从底部数第 '+(index+1)+' 枚',()=>send({type:'controlMarker',replacement:{turf:t.id,index}}));
    }));
    return button(controls,'放弃放置标记',()=>send({type:'controlMarker',replacement:null}));
  }
  controls.append(element('p','轮到 '+nickname(room.actingPlayerId)));
  if (room.actingPlayerId !== viewer) return;
  if (room.offeredJobs) {
    room.offeredJobs.forEach(c=>button(controls,cardName(c),()=>send({type:'keepJob',card:c.id})));
    return;
  }
  const payingFromCase = room.icons?.includes('giveCash');
  const hand = payingFromCase ? cards(controls,'从箱中选择现金',self.suitcase.filter(c=>c.kind==='money'))
    : cards(controls,'手牌',self.hand);
  if (room.icons) {
    const good = (room.icons.includes('exchangeGoods') || room.icons.includes('chooseGood')) && select(controls,'换取货物',['gun','booze','bloodMoney'].map(g=>[g,label(g)]));
    for (const icon of new Set(room.icons)) {
      const fields = [];
      function field(key,title,options) {
        const box = select(controls,title,options.map(([value,text])=>[JSON.stringify(value),text]));
        fields.push([key,box]);
      }
      if (['intimidation','carBomb'].includes(icon)) field('turf','地盘',room.board.turfs.map(t=>[t.id,t.name]));
      if (icon==='intimidation') {
        const markers = room.board.turfs.flatMap(t=>t.control.flatMap((id,index)=>
          id===viewer ? [[{turf:t.id,index},t.name+' · '+(index+1)]] : []));
        if (markers.length>=9) field('replacement','移用标记',[[null,'放弃放置'],...markers]);
      }
      if (icon==='extortion') field('victim','目标家族',room.players.filter(p=>p.id!==viewer).map(p=>[p.id,p.nickname]));
      if (icon==='pickDiscard') field('pick','存入箱中',[[null,'不取牌'],...room.discards.map(c=>[c.id,cardName(c)])]);
      if (['muscledOut','muscleIn','takeTheCannoli','driveByShooting'].includes(icon)) {
        const pieces = room.board.placements.filter(p => icon==='muscledOut' || (icon==='muscleIn' ? p.family===viewer :
          p.family!=null && p.family!==viewer && (icon!=='takeTheCannoli' || p.figure==='thug')));
        const options = pieces.map(p=>[p.space,nickname(p.family)+' · '+label(p.figure)+' · '+p.turfs.map(turfName).join('/')]);
        if (icon==='driveByShooting') {
          for (const key of ['firstTarget','secondTarget']) field(key,'袭击目标',[[null,'不选择'],...options]);
        } else field('target','人物',options);
        if (['muscledOut','muscleIn'].includes(icon)) {
          const places = room.spaces.map(s=>[s.space,'圆位 '+(s.space+1)+' · '+s.turfs.map(turfName).join('/')]);
          const shops = room.board.turfs.flatMap(t=>t.businesses.map((id,i)=>[id,t.name+' · 商铺 '+(i+1)]));
          field('destination','新位置',[...places,...shops,...room.board.turfs.map(t=>[t.id,'警察局长 · '+t.name])]);
          field('controllerFirst','领取顺序',[[false,'行动家族先'],[true,'控制家族先']]);
        }
      }
      button(controls,label(icon),()=>{
        const command = {type:'useIcon',icon,cards:hand(),good:good?.value};
        for (const [key,input] of fields) if (input.value) command[key]=JSON.parse(input.value);
        if (icon==='driveByShooting') command.targets=[command.firstTarget,command.secondTarget].filter(v=>v!=null);
        send(command);
      });
      if (!room.mandatory) button(controls,'放弃 '+label(icon),()=>send({type:'skipIcon',icon}));
    }
    return;
  }
  const shops = room.board.turfs.flatMap(t=>t.businesses.map((b,i)=>[b,t.name+(i?' · 新商铺':' · 初始商铺')]));
  const order = select(controls,'前场领取顺序',[['self','行动家族先'],['controller','控制家族先']]);
  if (self.reserve.includes('thug')) {
    const free = shops.filter(([id])=>!room.board.placements.some(p=>p.space===id));
    if (free.length) {
      const shop = select(controls,'商铺前场',free);
      button(controls,'派出打手',()=>send({type:'place',figure:'thug',space:shop.value,controllerFirst:order.value==='controller'}));
    }
  }
  const spaces = room.spaces.filter(s=>s.available);
  const family = [...new Set(self.reserve.filter(f=>f!=='thug'))];
  if (spaces.length && family.length) {
    const figure = select(controls,'家族成员',family.map(f=>[f,label(f)]));
    const space = select(controls,'站位',spaces.map(s=>[s.space,(s.space+1)+' · '+s.turfs.map(turfName).join(' / ')]));
    button(controls,'派出成员',()=>send({type:'place',figure:figure.value,space:Number(space.value)}));
  }
  const jobs = [...self.hand,...room.publicJobs].filter(c=>c?.kind==='job');
  if (jobs.length) {
    const card = select(controls,'任务',jobs.map(c=>[c.id,cardName(c)]));
    const target = select(controls,'勒索商铺',shops);
    const timing = select(controls,'任务结算',[['before','先领报酬'],['after','后领报酬']]);
    button(controls,'支付所选货物并完成任务',()=>send({type:'completeJob',cards:hand(),card:card.value,
      space:target.value,controllerFirst:order.value==='controller',rewardFirst:timing.value==='before'}));
  }
  for (const card of self.hand.filter(c => c.kind === 'ally')) {
    const group = element('fieldset','');
    group.append(element('legend',cardName(card)));
    controls.append(group);
    const inputs = [];
    function field(key,title,entries) {
      const input = select(group,title,entries.map(([id,name])=>[JSON.stringify(id),name]));
      inputs.push([key,input]);
    }
    const turfs = room.board.turfs.map(t=>[t.id,t.name]);
    const openShops = shops.filter(([id])=>!room.board.placements.some(p=>p.space===id));
    const openSpots = spaces.map(s=>[s.space,(s.space+1)+' · '+s.turfs.map(turfName).join(' / ')]);
    if (card.type === 'unionBoss') field('space','前场',openShops);
    if (card.type === 'mayor') {
      field('space','家族成员站位',openSpots);
      if (card.act >= 2) {
        field('turf','要控制的相邻地盘',turfs);
        const markers = room.board.turfs.flatMap(t => t.control.flatMap((owner,index) =>
          owner === viewer ? [[{turf:t.id,index},t.name+' · 从底部数第 '+(index+1)+' 枚']] : []));
        if (markers.length >= 9) field('replacement','移用标记',[[null,'放弃放置'],...markers]);
      }
    }
    if (card.type === 'policeChief') {
      field('turf','警察局长前往',turfs);
      if (card.act < 3) {
        const targets = room.board.placements.filter(p=>p.figure!=='policeChief' &&
          (card.act===1 || (p.family!=null && p.family!==viewer)));
        field('target','街区内的目标',targets.map(p=>[p.space,nickname(p.family)+' · '+label(p.figure)+' · '+p.turfs.map(turfName).join('/')]));
        if (card.act===1) field('destination','移往空位',[...openShops,...openSpots]);
      }
    }
    button(group,'使用 '+cardName(card),()=>{
      const command = {type:'playAlly',card:card.id,controllerFirst:order.value==='controller'};
      for (const [key,input] of inputs) if (input.value) command[key] = JSON.parse(input.value);
      send(command);
    });
  }
}
