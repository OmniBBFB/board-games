import {area,node,button,icon,markFamily,name,pieceName} from './kit.js';
const towns=[[20,81],[78,77],[53,17],[83,35],[23,15],[40,43],[16,51]];
const spots=[[37,12],[12,30],[30,28],[44,30],[56,32],[33,38],[62,44],[26,52],[75,53],[89,56],[30,60],[42,63],[14,66],[48,80]];
const park=[36,21];
const numberedArea=id=>id==='park'?'中央公园（仅后场）':id+'号 '+area(id);
export function board(room,draft,choose,inspect,caption,showGrid,movement,cardTargets) {
  const wrap=node('div','','map-scroll'),map=node('div','','map-print');
  wrap.append(map);
  function pin(n,[x,y]){n.style.left=x+'%';n.style.top=y+'%';map.append(n);}
  const pieces=room.board.placements;
  const who=p=>(room.players.find(x=>x.id===p.family)?.nickname || '中立')+' '+pieceName(p.figure);
  const labels=new Map();
  const lines=document.createElementNS('http://www.w3.org/2000/svg','svg');
  lines.setAttribute('viewBox','0 0 100 100');
  lines.setAttribute('preserveAspectRatio','none');
  lines.setAttribute('aria-hidden','true');
  lines.classList.add('influence-lines');
  map.append(lines);
  // The base grid survives hover/focus previews. Occupied stations still
  // belong to this game's network, while disabled two-player stations do not.
  const network=lines.cloneNode(false);
  network.classList.add('network');map.insertBefore(network,lines);
  const parkLabel=button('中央公园',()=>inspect('park'),'park-label');
  parkLabel.disabled=Boolean(movement?.chief || cardTargets?.turfs.length);
  parkLabel.title='只提供后场收益，不参与地盘争夺';
  labels.set('park',parkLabel);pin(parkLabel,park);
  const spaces=room.spaces || [];
  const pins=new Map();
  const active=spaces.filter(s=>s.available || pieces.some(p=>p.space===s.space));
  function connect(s,id,layer=lines){
    const [x,y]=spots[s.space],[tx,ty]=id==='park'?park:towns[id-1];
    const line=document.createElementNS(lines.namespaceURI,'line');
    for(const [attr,v] of Object.entries({x1:x,y1:y,x2:tx,y2:ty}))line.setAttribute(attr,v);
    line.dataset.station=String(s.space+1);
    line.style.stroke='var(--district-'+id+')';
    layer.append(line);
  }
  if(showGrid){
    for(const s of active)for(const id of s.turfs)connect(s,id,network);
  }
  function markMove(b,space,isPiece){
    if(!movement)return;
    const source=isPiece && movement.pieces.some(p=>p.space===space);
    const destination=!isPiece && movement.destinations.includes(space) && movement.piece?.figure!=='policeChief';
    b.classList.toggle('move-source',source);
    b.classList.toggle('move-destination',destination);
    if(source && movement.piece?.space===space)b.classList.add('move-selected');
    if(destination && draft.fields.destination===space)b.classList.add('move-selected');
    b.disabled=!source&&!destination;
  }
  function markCardTarget(b,kind,id){
    if(!cardTargets)return;
    const district=kind==='district';
    if(district && !cardTargets.turfs.length)return;
    const legal=district?cardTargets.turfs.includes(id):cardTargets.kind===kind && cardTargets.spaces.includes(id);
    const selected=legal && (district?draft.fields.turf:draft.space)===id;
    b.disabled=!legal;
    b.classList.toggle('move-destination',legal);
    b.classList.toggle('move-selected',selected);
    if(legal)b.setAttribute('aria-pressed',String(selected));
  }
  function reset(){
    lines.replaceChildren();
    for(const n of [...labels.values(),...pins.values()])n.classList.remove('in-range');
  }
  function showDistrict(id){
    reset();
    const adjacent=active.filter(s=>s.turfs.includes(id));
    labels.get(id)?.classList.add('in-range');
    for(const s of adjacent){pins.get(s.space)?.classList.add('in-range');connect(s,id);}
    caption.hidden=false;
    caption.textContent=numberedArea(id)+'　相邻站位 '+adjacent.map(s=>s.space+1).join('、');
  }
  function bindPreview(element,preview){
    element.onpointerenter=element.onfocus=preview;
    element.onpointerleave=element.onblur=restore;
  }
  function restore(){
    if(draft.inspect==='park'||Number.isInteger(draft.inspect))showDistrict(draft.inspect);
    else show(spaces.find(s=>s.space===(draft.inspect?.station ?? draft.space)));
  }
  bindPreview(parkLabel,()=>showDistrict('park'));
  function show(s){
    reset();
    const piece=s && pieces.find(p=>p.space===s.space);
    const enabled=s && (s.available || piece);
    for(const [id,n] of labels)n.classList.toggle('in-range',Boolean(enabled && s.turfs.includes(id)));
    caption.hidden=!s;
    if(!s)return;
    const prefix='站位 '+(s.space+1)+'　';
    caption.textContent=prefix+(enabled?(piece?who(piece)+' / ':'')+s.turfs.map(numberedArea).join('、'):'该站位本局停用');
    if(!enabled)return;
    for(const id of s.turfs)connect(s,id);
  }
  for(const t of room.board.turfs){
    const town=node('section','','town');
    town.style.setProperty('--district-color','var(--district-'+t.id+')');
    labels.set(t.id,town);
    const shops=node('div','','stores');
    for(const [i,id] of t.businesses.entries()){
      const def=room.businesses[id],p=pieces.find(x=>x.space===id);
      const b=button('',()=>choose('shop',id),'shop');
      const desc=area(t.id)+(i?' 新商铺':' 初始商铺')+' / 前场 '+def.front.map(name).join('、')+' / 后场 '+def.back.map(name).join('、')+(p?' / '+who(p):'');
      b.setAttribute('aria-label',desc);b.title=desc;
      if(p){markFamily(b,room,p.family);b.append(icon(p.family==null?'ally':'thug'));}
      else for(const k of def.front)b.append(icon(k));
      b.classList.toggle('candidate',!p && draft.mode==='shop');
      b.classList.toggle('target',draft.space===id);
      markMove(b,id,Boolean(p));markCardTarget(b,'shop',id);shops.append(b);
    }
    const owner=t.control.at(-1);
    const badge=button(area(t.id),()=>inspect(t.id),'district');
    badge.prepend(node('b',String(t.id),'district-number'));
    markCardTarget(badge,'district',t.id);
    if(movement?.chief){
      badge.classList.add('chief-district');
      const selected=draft.fields.turf===t.id;
      badge.setAttribute('aria-pressed',String(selected));
      if(selected)badge.append(node('small','局长预选'));
    }
    bindPreview(badge,()=>showDistrict(t.id));
    if(owner!=null){
      const flag=node('small',room.players.find(p=>p.id===owner)?.nickname || '中立','owner');
      markFamily(flag,room,owner);badge.append(flag);
    }
    const police=pieces.find(p=>p.space===null && p.turfs.includes(t.id));
    if(police)badge.append(node('small',name(police.figure)));
    if(movement?.piece?.figure==='policeChief' && movement.destinations.includes(t.id)){
      badge.classList.add('move-destination');
      if(draft.fields.destination===t.id)badge.classList.add('move-selected');
    }
    if(police && movement?.pieces.includes(police)){
      const pick=button('警察局长',()=>choose('piece',null),'move-source');town.append(pick);
    }
    town.append(shops,badge);pin(town,towns[t.id-1]);
  }

  for(const s of spaces){
    const p=pieces.find(x=>x.space===s.space);
    const b=button(p?'':String(s.space+1),()=>choose('spot',s.space),'station');
    b.title=(p?who(p):s.available?'空站位':'本局关闭')+' / '+s.turfs.map(numberedArea).join('、');
    b.setAttribute('aria-label','站位 '+(s.space+1)+' '+b.title);
    pins.set(s.space,b);
    bindPreview(b,()=>show(s));
    if(p){markFamily(b,room,p.family);b.append(icon(p.family==null?'ally':'family'));}
    b.classList.toggle('candidate',s.available && draft.mode==='spot');
    b.classList.toggle('closed',!s.available && !p);
    b.classList.toggle('target',draft.space===s.space);
    markMove(b,s.space,Boolean(p));
    markCardTarget(b,'spot',s.space);
    if(!active.includes(s))b.disabled=true;
    pin(b,spots[s.space]);
  }
  restore();
  return wrap;
}
