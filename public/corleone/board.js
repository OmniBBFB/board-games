import {emblem} from './economy.js';
// Coordinates are display geometry. Ownership, adjacency and availability come from the room.
const districts = [
  ['华尔街',280,404,'173,352 388,331 350,416 275,474 154,459'],
  ['布鲁克林',568,401,'449,330 785,296 800,303 800,490 370,490 394,417'],
  ['上东区',445,82,'418,0 548,0 560,80 513,153 407,142 380,107'],
  ['皇后区',649,225,'635,0 800,0 800,274 456,312 504,231 567,156'],
  ['上西区',235,83,'244,0 393,0 350,90 318,138 183,158'],
  ['中城',407,242,'351,168 403,159 499,169 449,254 392,310 323,318 293,266'],
  ['切尔西',200,265,'173,179 303,157 334,177 276,267 308,320 168,335 120,307'],
];
const circles = [[365,39],[205,168],[316,146],[394,147],[490,162],[344,179],[478,238],
  [284,259],[546,312],[707,293],[316,329],[374,323],[194,344],[381,411]];

function el(tag, text, cls) {
  const node=document.createElement(tag);
  if (text) node.textContent=text;
  if (cls) node.className=cls;
  return node;
}
function pin(map,node,x,y) {
  node.style.left=x/8+'%';
  node.style.top=y/4.9+'%';
  map.append(node);
}
export function drawBoard(room, nickname, label, onPlace) {
  const section=el('section',null,'atlas');
  section.append(el('h3','纽约地盘'));
  const map=el('div',null,'city-map');
  // All interpolated geometry belongs to this illustration, independent of user data.
  map.innerHTML='<svg viewBox="0 0 800 490" preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="ripples" width="34" height="13" patternUnits="userSpaceOnUse"><path d="M2 5q4 -2 8 0t8 0 M23 10h6" class="ripple"/></pattern><pattern id="streets" width="24" height="17" patternUnits="userSpaceOnUse" patternTransform="rotate(-22)"><path d="M0 2H24 M2 0V17 M13 2V17" class="street"/></pattern></defs><rect width="800" height="490" fill="url(#ripples)"/>'+
    districts.map((d,i)=>'<polygon class="land land-'+i+'" points="'+d[3]+'"/><polygon fill="url(#streets)" points="'+d[3]+'"/>').join('')+
    '<path class="park" d="M361 100l40 30-49 36-23-18z"/><text x="60" y="227" class="water-label" transform="rotate(-68 60 227)">Hudson River</text><text x="543" y="175" class="water-label" transform="rotate(-58 543 175)">East River</text></svg>';
  const markings=el('img',null,'atlas-markings');
  markings.src='/corleone/atlas-markings.svg';
  markings.alt='';
  map.append(markings);
  const detail=el('div',null,'map-detail');
  const nodes=[];
  function buttonAt(title,cls,x,y,describe) {
    const b=el('button',null,cls);
    b.type='button'; b.setAttribute('aria-label',title); b.title=title;
    b.onclick=()=>{
      for(const node of nodes) node.setAttribute('aria-pressed',String(node===b));
      detail.replaceChildren(); describe();
    };
    nodes.push(b);pin(map,b,x,y);return b;
  }
  function placement(id) {return room.board.placements.find(p=>p.space===id);}
  function occupant(piece) {return nickname(piece.family)+' '+label(piece.figure);}
  function pick(kind,id,title) {
    const b=el('button',title);b.type='button';
    b.onclick=()=>onPlace(kind,id); detail.append(b);
  }
  const mine=room.players.find(p=>p.id===room.actingPlayerId);
  const canPlace=mine?.hand && !room.icons && !room.offeredJobs && !room.paused && room.phase==='familyBusiness';
  for(const turf of room.board.turfs) {
    const [name,x,y]=districts[turf.id-1];
    const control=turf.control.length ? nickname(turf.control.at(-1))+' 控制' : '尚无控制者';
    const b=buttonAt(name+' '+turf.name,'district',x,y,()=>{
      detail.append(el('h4',name+' / '+turf.name),el('p',control));
      for(const [index,id] of turf.businesses.entries()) {
        const piece=placement(id), shop=room.businesses?.[id];
        const row=el('p',null,'shop-row');
        row.append(el('strong',index?'新增商铺':'初始商铺'),el('span',piece?occupant(piece):'空位'));
        if(shop) row.append(el('small','前场 '+shop.front.map(label).join('、')+' / 后场 '+shop.back.map(label).join('、')));
        detail.append(row);
        if(canPlace && !piece && mine.reserve.includes('thug')) pick('shop',id,'选择此商铺派出打手');
      }
      for(const p of room.board.placements.filter(p=>p.space===null && p.turfs.includes(turf.id))) detail.append(el('p',occupant(p)));
    });
    b.append(el('strong',name),el('small',turf.name));
    const strip=el('span',null,'shops-on-map');
    const descriptions=[];
    for(const [i,id] of turf.businesses.entries()) {
      const shop=room.businesses?.[id];
      if (!shop) continue;
      const tile=el('span',null,'shop-token');
      const title=(i?'新增商铺':'初始商铺')+'，前场 '+shop.front.map(label).join('、')+'，后场 '+shop.back.map(label).join('、');
      descriptions.push(title);
      tile.dataset.shop=id;
      tile.title=title;
      for(const icon of shop.front) tile.append(emblem(icon,label(icon)));
      strip.append(tile);
    }
    b.append(strip);
    b.setAttribute('aria-label',[name,...descriptions].join('。'));
    strip.addEventListener('click',event=>{
      const tile=event.target.closest('.shop-token');
      if(!tile) return;
      event.stopPropagation();
      b.click();
      if(canPlace && mine.reserve.includes('thug') && !placement(tile.dataset.shop)) onPlace('shop',tile.dataset.shop);
    });
    for(const piece of room.board.placements.filter(p=>turf.businesses.includes(p.space) || (p.space===null && p.turfs.includes(turf.id)))) {
      b.append(el('span',occupant(piece)));
    }
    if(turf.control.length) b.append(el('span',control));
  }
  for(const space of room.spaces || []) {
    const piece=placement(space.space), [x,y]=circles[space.space];
    const near=space.turfs.map(id=>id==='park'?'中央公园':districts[id-1][0]).join('、');
    const status=piece?occupant(piece):space.available?'空位':'本局停用';
    const b=buttonAt('站位 '+(space.space+1)+' '+near+' '+status,'circle',x,y,()=>{
      detail.append(el('h4','家族站位 '+(space.space+1)),el('p','相邻地盘　'+near),el('p',status));
      if(canPlace && space.available && mine.reserve.some(f=>f!=='thug')) pick('space',space.space,'选择此站位派出成员');
    });
    b.dataset.space=String(space.space);
    b.textContent=piece?label(piece.figure):space.space+1;
    b.classList.toggle('closed',!space.available && !piece);
    b.classList.toggle('occupied',Boolean(piece));
  }
  const viewport=el('div',null,'map-scroll');
  viewport.append(map);
  section.append(viewport,el('p','点街区查看商铺，点圆位查看家族成员站位。','map-key'),detail);
  nodes[0].click();
  return section;
}
