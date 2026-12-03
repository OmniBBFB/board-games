import {area,node,button,icon,name} from './kit.js';
const towns=[[20,81],[78,77],[53,17],[83,35],[23,15],[40,43],[16,51]];
const spots=[[37,12],[12,30],[30,28],[44,30],[56,32],[33,38],[62,44],[26,52],[75,53],[89,56],[30,60],[42,63],[14,66],[48,80]];
export function board(room,draft,choose,inspect) {
  const wrap=node('div','','map-scroll'),map=node('div','','map-print');
  wrap.append(map);
  function pin(n,[x,y]){n.style.left=x+'%';n.style.top=y+'%';map.append(n);}
  const pieces=room.board.placements;
  const who=p=>(room.players.find(x=>x.id===p.family)?.nickname || '中立')+' '+name(p.figure);
  for(const t of room.board.turfs){
    const town=node('section','','town');
    const shops=node('div','','stores');
    for(const [i,id] of t.businesses.entries()){
      const def=room.businesses[id],p=pieces.find(x=>x.space===id);
      const b=button('',()=>choose('shop',id),'shop');
      const desc=area(t.id)+(i?' 新商铺':' 初始商铺')+' / 前场 '+def.front.map(name).join('、')+' / 后场 '+def.back.map(name).join('、')+(p?' / '+who(p):'');
      b.setAttribute('aria-label',desc);b.title=desc;
      for(const k of def.front)b.append(icon(k));
      if(p)b.append(node('small',name(p.figure)));
      b.classList.toggle('target',draft.space===id);
      shops.append(b);
    }
    const owner=t.control.at(-1);
    const badge=button(area(t.id),()=>inspect(t.id),'district');
    if(owner!=null)badge.append(node('small',room.players.find(p=>p.id===owner)?.nickname || '中立'));
    const police=pieces.find(p=>p.space===null && p.turfs.includes(t.id));
    if(police)badge.append(node('small',name(police.figure)));
    town.append(shops,badge);pin(town,towns[t.id-1]);
  }
  for(const s of room.spaces || []){
    const p=pieces.find(x=>x.space===s.space);
    const b=button(p?name(p.figure):String(s.space+1),()=>choose('spot',s.space),'station');
    b.title=(p?who(p):s.available?'空站位':'本局关闭')+' / '+s.turfs.map(area).join('、');
    b.setAttribute('aria-label','站位 '+(s.space+1)+' '+b.title);
    b.classList.toggle('closed',!s.available);b.classList.toggle('target',draft.space===s.space);pin(b,spots[s.space]);
  }
  return wrap;
}
