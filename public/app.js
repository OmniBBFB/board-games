(() => {
'use strict';
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>'$'+Number(n||0).toLocaleString('en-US');
let me=null,room=null,source=null,selected=null,cart={},sell=0,trade=0,busy=false,registering=false,actionKey='',lastFocus,pendingDeletion=null;
const deletedRooms=new Set();
const PHASES={place:'放置地块',found:'成立公司',survivor:'选择存续公司',acquisition:'选择收购顺序',dispose:'处置股票',buy:'购买股票',exchange:'回合末换地块',finished:'对局结束'};
const TYPES={permanent:'永久非法',temporary:'暂时不能放',merger:'触发并购',grow:'扩大公司',found:'成立公司',independent:'独立酒店',invalid:'无法放置'};
const timers=new Set();
async function api(path,{method='GET',body}={}){const response=await fetch('/api'+path,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});const data=await response.json();if(!response.ok){if(['ENTRY_REQUIRED','INVITE_REQUIRED'].includes(data.code))location.replace((data.code==='INVITE_REQUIRED'?'/invite':'/entry')+'?next='+encodeURIComponent(location.pathname+location.search));const error=Error(data.error||'操作未完成，请稍后重试。');error.status=response.status;throw error;}return data;}
function error(message){$('global-error').textContent=message||'';}
function screens(name){$('delete-room-button').hidden=!['lobby','table'].includes(name)||room?.hostId!==me?.id;for(const key of ['auth','rooms','lobby','table'])$(key+'-screen').hidden=key!==name;}
function setIdentity(){for(const id of ['account-label','home-button','logout-button'])$(id).hidden=!me;$('account-label').textContent=me?.nickname||'';}
function clearAnnouncements(){for(const timer of timers)clearTimeout(timer);timers.clear();$('announcement').textContent='';$('announcement').hidden=true;}
function announce({text,expiresAt}){const duration=Math.min(6000,expiresAt-Date.now());if(duration<=0)return;const p=document.createElement('p');p.textContent=text;$('announcement').append(p);while($('announcement').children.length>3)$('announcement').firstElementChild.remove();$('announcement').hidden=false;const timer=setTimeout(()=>{p.remove();timers.delete(timer);if(!$('announcement').children.length)$('announcement').hidden=true;},duration);timers.add(timer);}
function theme(name){if(!['newsprint','console','hum'].includes(name))name='newsprint';document.documentElement.dataset.theme=name;$('theme-styles').href='/themes/'+name+'/theme.css';$('theme-select').value=name;try{localStorage.setItem('acquire.liveTheme',name);}catch{}}
function disconnect(){source?.close();source=null;clearAnnouncements();}
function memberName(id){return room?.players.find(p=>p.id===id)?.nickname||'玩家';}
const modeLabel=mode=>mode==='tycoon'?'大亨模式':'经典模式';
function company(id){return room.companies.find(c=>c.id===id);}
function accept(view){if(room&&room.id!==view.id)return;if(room&&JSON.stringify(room)===JSON.stringify(view))return;const key=view.id+':'+view.phase+':'+view.actingPlayerId+':'+view.merger?.company;if(key!==actionKey){cart={};sell=0;trade=0;actionKey=key;}room=view;if(!view.self.hand?.includes(selected))selected=view.self.hand?.[0]||null;renderRoom();}
async function enter(id,join=false){error('');disconnect();const data=await api('/rooms/'+encodeURIComponent(id)+(join?'/join':''),join?{method:'POST',body:{}}:{});if(data.room.gameType!=='acquire'){const {gamePath}=await import('/games.js');location.assign(gamePath(data.room.gameType)+'?room='+data.room.id);return;}room=null;selected=null;actionKey='';const url=new URL(location.href);url.searchParams.set('room',data.room.id);history.replaceState(null,'',url);accept(data.room);source=new EventSource('/api/rooms/'+room.id+'/stream');source.addEventListener('view',event=>accept(JSON.parse(event.data)));source.addEventListener('deleted',event=>{handleDeleted(JSON.parse(event.data).roomId).catch(e=>error(e.message));});source.addEventListener('announcement',event=>announce(JSON.parse(event.data)));source.onerror=()=>{clearAnnouncements();if(room){room.paused=true;renderRoom();if(room.status==='lobby')$('lobby-status').textContent='连接中断，正在重新连接…';}};}
async function rooms(){disconnect();room=null;actionKey='';screens('rooms');const url=new URL(location.href);url.searchParams.delete('room');history.replaceState(null,'',url);$('room-list').textContent='正在读取你的牌桌…';try{const data=await api('/rooms?game=acquire');$('room-list').innerHTML=data.rooms.length?'<table class="rooms-table"><thead><tr><th scope="col">牌桌</th><th scope="col">状态</th><th scope="col" class="room-count">人数</th><th scope="col">操作</th></tr></thead><tbody>'+data.rooms.map(r=>'<tr><td>'+esc(r.name)+' <span class="small muted num">'+r.id+'</span><br><span class="small muted">'+modeLabel(r.mode)+'</span></td><td>'+({lobby:'等待开局',playing:'正在对局',finished:'已结束'}[r.status])+'</td><td class="num room-count">'+r.count+'</td><td><button type="button" data-open-room="'+r.id+'">回到牌桌</button>'+(r.hostId===me.id?' <button type="button" class="quiet" data-delete-room="'+r.id+'">删除</button>':'')+'</td></tr>').join('')+'</tbody></table>':'<p class="rooms-empty">还没有牌桌。创建一间朋友房，邀请大家入座。</p>';}catch(e){$('room-list').textContent='牌桌读取失败，请刷新重试。';error(e.message);}}
function playersHTML(){return room.players.map((p,i)=>'<div class="player '+(p.id===me.id?'self':'')+'"><span class="avatar">'+esc(p.nickname.slice(0,1))+'</span><div><strong>'+esc(p.nickname)+(p.id===me.id?'（你）':'')+'</strong><span class="small muted">'+(!p.online?'等待重连':p.id===room.actingPlayerId&&room.status==='playing'?'正在操作':'在线')+'</span></div><span class="seat num">'+String(i+1).padStart(2,'0')+'</span></div>').join('');}
function renderRoom(){
 if(!room)return;
 if(room.status==='lobby'){screens('lobby');$('lobby-name').textContent=room.name+' / '+modeLabel(room.mode);$('lobby-mode').value=room.mode;$('lobby-mode').disabled=busy||room.hostId!==me.id;$('lobby-mode-help').textContent=(room.mode==='tycoon'?'按官方大亨奖金表，向前三位股东发奖；独占与并列按大亨规则结算。':'按经典奖金表，向第一、第二股东发奖。')+(room.hostId===me.id?'房主可在开局前更改。':'由房主在开局前设置。');$('lobby-code').textContent=room.id;$('lobby-players').innerHTML='<section class="players" aria-label="已入座的朋友">'+playersHTML()+'</section>';$('start-button').hidden=room.hostId!==me.id;$('start-button').disabled=busy||room.players.length<3||room.players.some(p=>!p.online);$('lobby-status').textContent=room.players.length<3?'已有 '+room.players.length+' 人，至少需要 3 人开始。':room.players.some(p=>!p.online)?'等待所有朋友连接后即可开局。':room.hostId===me.id?'朋友们已连接，可以开始。':'朋友们已连接，等待房主开局。';return;}
 screens('table');$('table-screen').dataset.revision=room.revision;$('table-title').textContent=room.name;$('table-description').textContent='朋友房 '+room.id+' / '+modeLabel(room.mode)+' / 第 '+room.round+' 轮';$('connection-status').textContent=room.status==='finished'?'对局已结束':room.paused?'暂停，等待玩家重连':room.ending?'本回合后结算':'玩家已连接';$('players').dataset.count=room.players.length;$('players').innerHTML=playersHTML();
 $('setup-note').textContent='开局的 '+room.initialTiles.length+' 块地块用于决定先手，按规则留在棋盘上；相邻也不会自动成立公司。';
 $('occupied-count').textContent=Object.keys(room.board).length+' / 108 格';
 $('market-body').innerHTML=room.companies.map(c=>'<tr title="库存 '+c.available+' 股"><td><span class="company-name company-'+c.id+'"><i class="company-square" aria-hidden="true"></i>'+c.letter+' '+c.name+'</span></td><td class="num">'+(c.size||'未成立')+'</td><td class="num">'+(c.price?money(c.price):'—')+'</td></tr>').join('');
 let html='<span class="axis" aria-hidden="true"></span>';for(let c=1;c<=12;c++)html+='<span class="axis" aria-hidden="true">'+c+'</span>';
 for(const r of 'ABCDEFGHI'){html+='<span class="axis" aria-hidden="true">'+r+'</span>';for(let c=1;c<=12;c++){const tile=c+r,id=room.board[tile],item=id&&id!=='independent'?company(id):null,chosen=selected===tile,info=room.self.legalTiles.find(t=>t.tile===tile);html+='<div class="cell '+(item?'occupied company-'+id+(item.size>=11?' safe':''):id?'independent':'')+(info?' available':'')+(chosen?' selected':'')+(chosen&&['permanent','temporary'].includes(info?.type)?' blocked':'')+'" data-coordinate="'+tile+'" title="'+tile+(item?' / '+item.name:'')+(room.initialTiles.includes(tile)?' / 开局抽签地块':'')+'"><span class="tile-code">'+tile+'</span>'+(item?'<span class="tile-letter">'+item.letter+'</span>':'')+'</div>';}}
 $('board').innerHTML=html;$('board').setAttribute('aria-label','9 行 12 列棋盘。'+room.companies.filter(c=>c.size).map(c=>c.name+' '+c.size+' 格').join('；'));
 $('hand').innerHTML=room.self.legalTiles.map(info=>'<button type="button" class="hand-tile '+(info.type==='permanent'?'illegal':'')+'" data-tile="'+info.tile+'" aria-pressed="'+(selected===info.tile)+'" aria-label="'+info.tile+'，'+TYPES[info.type]+'"><strong>'+info.tile+'</strong><span>'+({permanent:'待换',temporary:'暂缓',merger:'并购',invalid:'已占用'}[info.type]||'可放置')+'</span></button>').join('');
 $('cash').textContent=money(room.self.cash);$('portfolio').innerHTML=room.companies.filter(c=>room.self.stocks[c.id]).map(c=>'<span class="holding company-'+c.id+'"><i class="company-square" aria-hidden="true"></i>'+c.letter+' <span class="num">'+room.self.stocks[c.id]+'</span> 股</span>').join('')||'<span class="small muted">尚未持有股票</span>';
 $('turn-step').textContent=PHASES[room.phase];$('declare-button').hidden=room.status!=='playing'||room.turnPlayerId!==me.id||!room.canEnd||room.ending;$('declare-button').disabled=busy||room.paused;
 $('game-results').hidden=room.status!=='finished';if(room.results){$('game-results').innerHTML='<h2>这盘生意，做完了。</h2><ol class="result-list">'+room.results.map(r=>'<li>'+esc(memberName(r.playerId))+' / 第 '+r.rank+' 名</li>').join('')+'</ol><p>你的最终资产：<span class="num">'+money(room.self.cash)+'</span>。其他玩家的资产明细继续保密。</p>';}
 renderActions();
}
const active=()=>!busy&&!room.paused&&room.status==='playing'&&room.actingPlayerId===me.id;
function renderActions(){
 const info=room.self.legalTiles.find(t=>t.tile===selected),isActive=active(),disabled=isActive?'':' disabled';
 $('board-caption').textContent=selected?selected+' / '+TYPES[info.type]:'选择你的地块，查看对应落点。';
 if(room.status==='finished'){$('turn-actions').innerHTML='<div class="action-stack"><h3>对局已结束。</h3><p>排名见棋盘下方。可以回到“我的牌桌”另开一局。</p></div>';return;}
 if(room.actingPlayerId!==me.id){$('turn-actions').innerHTML='<div class="action-stack"><h3>等待 '+esc(memberName(room.actingPlayerId))+'。</h3><p>'+PHASES[room.phase]+'进行中。你的手牌和资产仍然仅你可见。</p></div>';return;}
 let content='';
 if(room.paused)content+='<p class="small muted">有玩家尚未连接，请等待重连。</p>';
 if(room.phase==='place'){
  const noLegal=room.self.legalTiles.every(t=>['permanent','temporary'].includes(t.type));
  content+='<strong class="selected-coordinate num">'+esc(selected||'—')+'</strong><h3>'+esc(info?TYPES[info.type]:'没有可放置的地块')+'</h3><p>'+esc(info?.type==='permanent'?'只能在回合结束时更换这张地块。':info?.type==='temporary'?'七家公司均在场，这张地块需要保留。':info?.type==='merger'?'放置后按顺序结算并购、奖金与股票处置。':'放置地块后，可以买入在场公司的股票。')+'</p><button type="button" class="primary full" data-command="'+(noLegal?'pass':'place')+'"'+(!isActive||!noLegal&&(!info||['permanent','temporary','invalid'].includes(info.type))?' disabled':'')+'>'+(noLegal?'跳过无法落地的回合':'放置 '+esc(selected||'地块'))+'</button>';
 }else if(['found','survivor','acquisition'].includes(room.phase)){
  content+='<form id="choice-form" class="choice-form"><label for="company-choice">'+PHASES[room.phase]+'</label><select id="company-choice" name="company"'+disabled+'>'+room.choices.map(id=>'<option value="'+id+'">'+company(id).name+'</option>').join('')+'</select><button type="submit" class="primary full"'+disabled+'>确认选择</button></form>';
 }else if(room.phase==='dispose'){
  const m=room.merger,shares=room.self.stocks[m.company];
  content+='<form id="dispose-form" class="choice-form"><h3>'+company(m.company).name+' 被收购。</h3><p>你持有 '+shares+' 股。可组合出售、换股和保留。</p><label for="dispose-sell">出售股数（每股 '+money(m.unitPrice)+'）</label><input type="number" id="dispose-sell" name="sell" min="0" max="'+shares+'" step="1" value="'+sell+'"'+disabled+'><label for="dispose-trade">换入 '+company(m.survivor).name+' 股数（2:1）</label><input type="number" id="dispose-trade" name="trade" min="0" max="'+Math.min(Math.floor(shares/2),company(m.survivor).available)+'" step="1" value="'+trade+'"'+disabled+'><p id="dispose-summary" class="small muted"></p><button type="submit" class="primary full"'+disabled+'>确认处置</button></form>';
 }else if(room.phase==='buy'){
  const count=Object.values(cart).reduce((a,b)=>a+b,0),total=room.companies.reduce((n,c)=>n+(cart[c.id]||0)*c.price,0);
  content+='<h3>选几股好公司。</h3><p class="small muted">本回合已买 '+room.self.bought+' / 3 股。</p>'+room.companies.filter(c=>c.size).map(c=>'<div class="buy-row company-'+c.id+'"><span><i class="company-square" aria-hidden="true"></i> '+c.letter+' '+c.name+' <span class="num muted">'+money(c.price)+'</span></span><div class="quantity-control"><button type="button" data-quantity="-1" data-company="'+c.id+'" aria-label="减少 '+c.name+' 一股"'+(!isActive||!cart[c.id]?' disabled':'')+'>−</button><output class="num">'+(cart[c.id]||0)+'</output><button type="button" data-quantity="1" data-company="'+c.id+'" aria-label="增加 '+c.name+' 一股"'+(!isActive||room.self.bought+count>=3||(cart[c.id]||0)>=c.available||total+c.price>room.self.cash?' disabled':'')+'>+</button></div></div>').join('')+'<div class="cart-total"><span>合计</span><strong class="num">'+money(total)+'</strong></div><button type="button" class="primary full" data-command="buy"'+(!isActive||!count?' disabled':'')+'>确认买入</button><button type="button" class="quiet full" data-command="endTurn"'+disabled+'>结束回合</button>';
 }else if(room.phase==='exchange'){
  content+='<h3>回合末检查。</h3><p>永久非法地块：'+room.exchangeEligible.map(esc).join('、')+'。换到的新非法地块需下回合再换。</p><button type="button" class="primary full" data-command="exchange"'+disabled+'>更换这些地块</button><button type="button" class="quiet full" data-command="keepTiles"'+disabled+'>保留地块并结束</button>';
 }
 $('turn-actions').innerHTML='<div class="action-stack">'+content+'</div>';
 if(room.phase==='dispose')updateDisposal();
}
function updateDisposal(){const total=room.self.stocks[room.merger.company],remaining=total-sell-trade*2;$('dispose-summary').textContent=remaining<0?'股票数量不足，请减少出售或换股数量。':'保留 '+remaining+' 股；出售收入 '+money(sell*room.merger.unitPrice)+'。';}
async function command(value){if(busy)return;busy=true;error('');renderRoom();try{const data=await api('/rooms/'+room.id+'/commands',{method:'POST',body:{commandId:crypto.randomUUID(),expectedRevision:room.revision,command:value}});cart={};accept(data.room);}catch(e){error(e.message);try{accept((await api('/rooms/'+room.id)).room);}catch{} }finally{busy=false;renderRoom();}}
async function guarded(fn){error('');try{await fn();}catch(e){error(e.message);}}
function openDialog(title,html){lastFocus=document.activeElement;$('dialog-title').textContent=title;$('dialog-content').innerHTML=html;$('detail-dialog').showModal();$('close-dialog').focus();}
async function showPreview(){await guarded(async()=>{const result=(await api('/rooms/'+room.id+'/preview'+(selected?'?tile='+encodeURIComponent(selected):''))).preview;openDialog('本人结算预览','<div class="dialog-copy"><p>按当前公开股价估算，仅本人可见。</p><dl class="preview-lines"><div><dt>现金</dt><dd>'+money(result.cash)+'</dd></div><div><dt>在场公司股票</dt><dd>'+money(result.stocksValue)+'</dd></div><div><dt>合计</dt><dd>'+money(result.total)+'</dd></div></dl>'+(result.tile?.companies.length?'<h3>'+esc(selected)+' 相关公司</h3>'+result.tile.companies.map(c=>'<p>'+company(c.id).name+'：'+c.size+' 格；你持有 '+c.ownShares+' 股；按当前股价变现 '+money(c.price*c.ownShares)+'。</p>').join(''):'')+'<p class="dialog-caption">未计入尚未结算的股东奖金，不代表最终得分。并购处置时会单独显示出售和换股金额。</p></div>');});}
async function handleDeleted(id){
 if(deletedRooms.has(id))return;deletedRooms.add(id);
 if(pendingDeletion?.id===id)$('detail-dialog').close();
 if(room?.id===id){disconnect();room=null;selected=null;}
 await rooms();error('牌桌已由房主删除。');
}
async function askDeletion(id){
 const target=(await api('/rooms/'+id)).room;
 if(target.hostId!==me.id)throw Error('只有房主可以删除牌桌。');
 pendingDeletion={id:target.id,revision:target.revision};
 openDialog('删除牌桌','<div class="dialog-copy"><p>确定删除「'+esc(target.name)+'」？删除后将从所有成员的牌桌列表移除，当前对局不能继续。</p><p id="delete-feedback" class="form-feedback" role="status"></p><div class="delete-actions"><button type="button" id="delete-cancel">取消</button><button type="button" class="primary" id="delete-confirm">删除牌桌</button></div></div>');
 $('delete-cancel').onclick=()=>$('detail-dialog').close();
 $('delete-confirm').onclick=async()=>{
  if(!pendingDeletion)return;const target={...pendingDeletion},button=$('delete-confirm');button.disabled=true;button.textContent='删除中…';$('delete-feedback').textContent='';
  try{await api('/rooms/'+target.id+'/commands',{method:'POST',body:{commandId:crypto.randomUUID(),expectedRevision:target.revision,command:{type:'deleteRoom'}}});$('detail-dialog').close();await handleDeleted(target.id);}
  catch(e){
   if(e.status===410){$('detail-dialog').close();await handleDeleted(target.id);return;}
   const feedback=$('delete-feedback');if(feedback)feedback.textContent=e.message;
   if(e.status===409){try{pendingDeletion={id:target.id,revision:(await api('/rooms/'+target.id)).room.revision};}catch{}}
   if(button.isConnected){button.disabled=false;button.textContent='删除牌桌';}
  }
 };
}

function rules(){openDialog((room?modeLabel(room.mode):'Acquire')+'玩法速查','<div class="dialog-copy"><ol class="rules-list"><li>放一张地块，处理公司成立、扩张或并购。</li><li>每回合最多买入 3 股在场公司股票。</li><li>补手牌，并在回合末选择是否更换永久非法地块。</li></ol><p>公司达到 11 格即为安全公司，不能被收购。不能连接两家安全公司；暂时无法成立第八家公司的地块需要保留。</p><p>并购按规模决定存续公司，规模相同时由触发者选择。被收购股票可保留、出售，或按 2:1 换股。普通回合不能自由卖股。</p><p>开局时每人先抽一块地并放到棋盘上，以最接近 1A 的地块决定先手（先比字母，再比数字）。这些地块留在棋盘上；即使相邻，也要等后续落地才会成立公司。</p><p>全部在场公司安全，或有公司达到 41 格时，当前玩家可以宣布在本回合后结束。</p><p>经典模式发放第一、第二股东奖金；大亨模式发放前三位，第二股东金额按专用表查询。大亨独占股东拿第一加第三奖金；仅两位股东时不另发第三奖金。开局后模式不再更改。</p><p>本朋友房隐藏地块、现金与持股。交易与并购奖金仅在发生时短暂公告。</p><p class="dialog-caption"><a href="https://renegadegamestudios.com/content/File%20Storage%20for%20site/Rulebooks/Acquire/Acquire_RGS_Rulebook_WEB.pdf" target="_blank" rel="noopener noreferrer">阅读官方规则书</a></p></div>');}
function prices(){
 const mode=room?.mode||$('room-mode').value||'classic',tycoon=mode==='tycoon',secondary=[1500,2200,3000,3700,4200,5000,5700,6200,7000,7700,8200],bands=['2','3','4','5','6–10','11–20','21–30','31–40','41+'];
 const sizeLabel=(price,tier)=>bands[price/100-tier-2]||'—';
 openDialog(modeLabel(mode)+' / 股价与奖金','<div class="table-scroll"><table class="price-table"><thead><tr><th scope="col">Tower / Luxor<br>规模</th><th scope="col">American / Festival / Worldwide<br>规模</th><th scope="col">Imperial / Continental<br>规模</th><th scope="col">股价</th><th scope="col">第一奖金</th><th scope="col">第二奖金</th>'+(tycoon?'<th scope="col">第三奖金</th>':'')+'</tr></thead><tbody>'+Array.from({length:11},(_,i)=>{const price=(i+2)*100;return '<tr>'+[0,1,2].map(t=>'<td class="num">'+sizeLabel(price,t)+'</td>').join('')+'<td class="num">'+money(price)+'</td><td class="num">'+money(price*10)+'</td><td class="num">'+money(tycoon?secondary[i]:price*5)+'</td>'+(tycoon?'<td class="num">'+money(price*5)+'</td>':'')+'</tr>';}).join('')+'</tbody></table></div><div class="dialog-copy"><p>'+ (tycoon?'大亨：独占拿第一 + 第三奖金；仅两位股东且无并列时，第三奖金不发。':'经典：第一奖金为股价 × 10，第二为股价 × 5；独占拿两份。')+'</p><p>'+(tycoon?'按官方规则书：第一并列，各得（第一 + 第二）÷ 2，下一档股东分第三奖金；第二并列，各得（第二 + 第三）÷ 2，下一档不发；第三并列均分第三奖金。第一、第二并列按书中固定除以 2 执行。':'第一并列时合并两份奖金均分，不另发第二；第二并列均分第二奖金。')+'分配时向上取整至 $100。</p></div>');
}
function authMode(value){registering=value;$('register-tab').setAttribute('aria-pressed',String(value));$('login-tab').setAttribute('aria-pressed',String(!value));$('nickname-field').hidden=!value;$('nickname').required=value;$('identity-title').textContent=value?'创建你的牌桌身份':'回到你的牌桌';$('identity-submit').textContent=value?'创建身份':'登录';$('password').autocomplete=value?'new-password':'current-password';$('identity-form').action=value?'/api/register':'/api/login';$('identity-feedback').textContent='';}
$('login-tab').onclick=()=>authMode(false);$('register-tab').onclick=()=>authMode(true);
$('identity-form').addEventListener('submit',async e=>{e.preventDefault();const button=$('identity-submit');button.disabled=true;$('identity-feedback').textContent='正在验证身份…';try{const data=await api(registering?'/register':'/login',{method:'POST',body:{username:$('username').value,password:$('password').value,nickname:$('nickname').value}});me=data.user;$('password').value='';setIdentity();const invited=new URLSearchParams(location.search).get('room');if(invited)await enter(invited,true);else await rooms();}catch(err){$('identity-feedback').textContent=err.message;}finally{button.disabled=false;}});
$('create-form').addEventListener('submit',e=>{e.preventDefault();guarded(async()=>{const data=await api('/rooms',{method:'POST',body:{name:$('room-name').value,mode:$('room-mode').value}});await enter(data.room.id);});});
$('join-form').addEventListener('submit',e=>{e.preventDefault();guarded(()=>enter($('room-code').value.trim().toUpperCase(),true));});
$('room-list').onclick=e=>{const remove=e.target.closest('[data-delete-room]');if(remove){guarded(()=>askDeletion(remove.dataset.deleteRoom));return;}const button=e.target.closest('[data-open-room]');if(button)guarded(()=>enter(button.dataset.openRoom));};
$('home-button').onclick=()=>guarded(rooms);$('refresh-rooms').onclick=()=>guarded(rooms);$('logout-button').onclick=()=>guarded(async()=>{await api('/logout',{method:'POST',body:{}});disconnect();room=null;me=null;setIdentity();screens('auth');});
$('delete-room-button').onclick=()=>guarded(()=>askDeletion(room.id));
$('copy-room').onclick=()=>guarded(async()=>{const {copyRoomInvite}=await import('/island/common.js');if(await copyRoomInvite(room.id))$('lobby-status').textContent='邀请链接已复制，可以发给朋友。';});
$('lobby-mode').onchange=e=>command({type:'setMode',mode:e.target.value});
$('start-button').onclick=()=>command({type:'start'});$('declare-button').onclick=()=>command({type:'declareEnd'});
$('hand').onclick=e=>{const button=e.target.closest('[data-tile]');if(button){selected=button.dataset.tile;renderRoom();document.querySelector('[data-tile="'+selected+'"]').focus({preventScroll:true});}};
$('turn-actions').addEventListener('input',e=>{if(e.target.id==='dispose-sell')sell=Number(e.target.value);if(e.target.id==='dispose-trade')trade=Number(e.target.value);if(room.phase==='dispose')updateDisposal();});
$('turn-actions').addEventListener('click',e=>{const button=e.target.closest('button');if(!button||button.disabled)return;const type=button.dataset.command;if(type){if(type==='buy')command({type,stocks:cart});else if(type==='endTurn'&&Object.values(cart).some(Boolean))error('购股清单尚未确认，请先买入或将数量归零。');else if(type==='place')command({type,tile:selected});else if(type==='exchange'||type==='keepTiles')command({type:'exchange',tiles:type==='exchange'?room.exchangeEligible:[]});else command({type});}if(button.dataset.quantity){const id=button.dataset.company;cart[id]=Math.max(0,(cart[id]||0)+Number(button.dataset.quantity));if(!cart[id])delete cart[id];renderActions();}});
$('turn-actions').addEventListener('submit',e=>{e.preventDefault();if(e.target.id==='choice-form')command({type:room.phase,company:$('company-choice').value});if(e.target.id==='dispose-form')command({type:'dispose',sell,trade});});
$('rules-button').onclick=rules;$('prices-button').onclick=prices;$('preview-button').onclick=showPreview;$('theme-select').onchange=e=>theme(e.target.value);
$('close-dialog').onclick=()=>$('detail-dialog').close();$('detail-dialog').addEventListener('close',()=>{$('dialog-content').textContent='';pendingDeletion=null;lastFocus?.focus({preventScroll:true});});window.addEventListener('pagehide',disconnect);
let saved;try{saved=localStorage.getItem('acquire.liveTheme');}catch{}theme(saved||'newsprint');
(async()=>{try{me=(await api('/me')).user;setIdentity();const id=new URLSearchParams(location.search).get('room');if(id)await enter(id,true);else await rooms();}catch(e){if(e.status!==401)error(e.message);setIdentity();screens('auth');}})();
})();
