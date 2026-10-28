/* A deliberately local interaction demo. No accounts, opponents' private data, or event store. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const THEMES = {newsprint: '复古报刊', console: '证券终端', hum: '彩色桌游'};
  const companies = [
    {id: 'tower', name: 'Tower', letter: 'T', tier: 0, tiles: '1A 2A 3A 4A 1B 2B 3B 4B 1C 2C 3C'},
    {id: 'luxor', name: 'Luxor', letter: 'L', tier: 0, tiles: '1E 2E 3E 4E 1F 2F 3F 4F 1G 2G 3G'},
    {id: 'american', name: 'American', letter: 'A', tier: 1, tiles: '7E 8E 9E 7F 8F'},
    {id: 'festival', name: 'Festival', letter: 'F', tier: 1, tiles: '8B 9B 10B 8C 9C 10C'},
    {id: 'worldwide', name: 'Worldwide', letter: 'W', tier: 1, tiles: '11G 12G 12H'},
    {id: 'imperial', name: 'Imperial', letter: 'I', tier: 2, tiles: '5H 6H'},
    {id: 'continental', name: 'Continental', letter: 'C', tier: 2, tiles: ''}
  ];
  let state;
  let announcementTimer;
  let previousFocus;
  const money = (n) => '$' + n.toLocaleString('en-US');
  const company = (id) => companies.find(c => c.id === id);
  const size = (id) => Object.values(state.board).filter(v => v === id).length;
  function stockPrice(tier, count) {
    if (count < 2) return 0;
    const step = count <= 5 ? count : count <= 10 ? 6 : count <= 20 ? 7 : count <= 30 ? 8 : count <= 40 ? 9 : 10;
    return (step + tier) * 100;
  }
  const price = (id) => stockPrice(company(id).tier, size(id));
  function neighbours(code) {
    const col = parseInt(code, 10), row = code.slice(-1).charCodeAt(0);
    return [[col-1,row],[col+1,row],[col,row-1],[col,row+1]]
      .filter(([c,r]) => c >= 1 && c <= 12 && r >= 65 && r <= 73)
      .map(([c,r]) => String(c) + String.fromCharCode(r));
  }
  function inspectTile(code) {
    if (!code) return {type: 'none', title: '选择一张你的地块。', detail: '对应的位置会在棋盘上标记。'};
    const adjacent = [...new Set(neighbours(code).map(c => state.board[c]).filter(v => v && v !== 'independent'))];
    if (adjacent.filter(id => size(id) >= 11).length >= 2) return {type: 'illegal', title: '这两家公司，不能被连接。', detail: '会连接两家安全公司。保留到回合结束，再更换这张永久非法地块。'};
    if (adjacent.length > 1) {
      const sorted = adjacent.sort((a,b) => size(b)-size(a));
      return {type: 'merger', survivor: sorted[0], acquired: sorted.slice(1), title: '一块地，两家公司的未来。', detail: company(sorted[0]).name + ' 将收购 ' + sorted.slice(1).map(c => company(c).name).join('、') + '。先看一眼你的股票处置方案。'};
    }
    if (adjacent.length === 1) return {type: 'grow', chain: adjacent[0], title: company(adjacent[0]).name + ' 再向前一步。', detail: '公司规模将从 ' + size(adjacent[0]) + ' 格扩大到 ' + (size(adjacent[0])+1) + ' 格，股价会按新规模计算。'};
    if (neighbours(code).some(c => state.board[c] === 'independent')) {
      const available = companies.filter(c => !size(c.id));
      if (!available.length) return {type: 'temporary', title: '暂时没有可成立的公司。', detail: '七家公司均在场。这张地块需要保留，不能作为永久非法地块更换。'};
      return {type: 'found', chain: available[0].id, title: '成立 ' + available[0].name + '。', detail: '连接独立地块，成立新公司。创办人获得 1 股奖励。'};
    }
    return {type: 'independent', title: '一座新酒店，等待邻居。', detail: '这块地暂不属于任何公司。本回合放置后，仍然可以买入其他在场公司的股票。'};
  }
  function setTheme(name) {
    if (!THEMES[name]) name = 'newsprint';
    document.documentElement.dataset.theme = name;
    $('theme-styles').href = 'themes/' + name + '/theme.css';
    $('edition').textContent = '朋友桌 / ' + THEMES[name];
    document.title = 'Acquire 朋友桌 · ' + THEMES[name];
    document.querySelectorAll('[data-theme-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.themeChoice === name)));
    try { localStorage.setItem('acquire.theme', name); } catch { /* Private browsing still supports URL themes. */ }
    const url = new URL(location.href); url.searchParams.set('theme', name);
    try { history.replaceState(null, '', url); } catch { /* file: previews work without URL mutation. */ }
  }
  function reset() {
    state = {board: {}, hand: ['8D','6E','6C','11H','12C','1D'], selected: '8D', cash: 3600, holdings: {tower:2,luxor:1,american:3,festival:2,worldwide:0,imperial:0,continental:0}, bank: {tower:18,luxor:19,american:15,festival:16,worldwide:23,imperial:25,continental:25}, phase:'place', cart:{}, purchased:0, discarded:[], drawIndex:0};
    companies.forEach(c => c.tiles.split(' ').filter(Boolean).forEach(tile => state.board[tile]=c.id));
    '6B 11E 10I 5F'.split(' ').forEach(tile => state.board[tile]='independent');
    clearAnnouncement(); $('action-message').textContent=''; render();
  }
  function renderBoard() {
    let html = '<span class="axis" aria-hidden="true"></span>';
    for (let c=1;c<=12;c++) html += '<span class="axis" aria-hidden="true">' + c + '</span>';
    for (const r of 'ABCDEFGHI') {
      html += '<span class="axis" aria-hidden="true">' + r + '</span>';
      for (let c=1;c<=12;c++) {
        const code=c+r, id=state.board[code], selected=state.selected===code;
        const classes=['cell'];
        if (id) classes.push(id==='independent'?'independent':'occupied company-'+id, size(id)>=11?'safe':'');
        if (state.hand.includes(code)) classes.push('available');
        if (selected) classes.push('selected', inspectTile(code).type==='illegal'?'blocked':'');
        html += '<div class="' + classes.join(' ') + '" data-coordinate="' + code + '" title="' + code + (id?' / '+(company(id)?.name||'独立酒店'):' / 空地') + '"><span class="tile-code">' + code + '</span>' + (id&&id!=='independent'?'<span class="tile-letter">'+company(id).letter+'</span>':'') + '</div>';
      }
    }
    $('board').innerHTML=html;
    $('occupied-count').textContent=Object.keys(state.board).length;
    $('board').setAttribute('aria-label', '9 行 12 列的示例棋盘。' + companies.filter(c=>size(c.id)).map(c=>c.name+' '+size(c.id)+' 格').join('；') + '。当前选中 '+(state.selected||'无')+'。');
  }
  function renderMarket() {
    $('market-body').innerHTML=companies.map(c=>'<tr><td><span class="company-name company-'+c.id+'"><i class="company-square" aria-hidden="true"></i>'+c.name+'</span></td><td class="num">'+(size(c.id)||'未成立')+'</td><td class="num">'+(price(c.id)?money(price(c.id)):'—')+'</td></tr>').join('');
  }
  function renderHand() {
    $('hand').innerHTML=state.hand.map(tile=>{
      const info=inspectTile(tile), label=info.type==='illegal'?'待换':info.type==='merger'?'并购':info.type==='temporary'?'暂缓':'可放置';
      return '<button type="button" class="hand-tile '+(info.type==='illegal'?'illegal':'')+'" data-tile="'+tile+'" aria-pressed="'+(state.selected===tile)+'" aria-label="'+tile+'，'+label+'" '+(state.phase==='done'?'disabled':'')+'><strong>'+tile+'</strong><span>'+label+'</span></button>';
    }).join('');
  }
  function renderAssets() {
    $('cash').textContent=money(state.cash);
    $('portfolio').innerHTML=companies.filter(c=>state.holdings[c.id]).map(c=>'<span class="holding company-'+c.id+'"><i class="company-square" aria-hidden="true"></i>'+c.letter+' <span class="num">'+state.holdings[c.id]+'</span> 股</span>').join('');
  }
  const cartCount=()=>Object.values(state.cart).reduce((a,b)=>a+b,0);
  const cartCost=()=>companies.reduce((sum,c)=>sum+(state.cart[c.id]||0)*price(c.id),0);
  function renderBuy() {
    $('buy-area').hidden=state.phase!=='buy';
    $('buy-rows').innerHTML=companies.filter(c=>size(c.id)>0).map(c=>{
      const q=state.cart[c.id]||0;
      const disabled=state.purchased+cartCount()>=3 || q>=state.bank[c.id] || cartCost()+price(c.id)>state.cash;
      return '<div class="buy-row"><span>'+c.name+' <span class="num muted">'+money(price(c.id))+'</span></span><div class="quantity-control"><button type="button" data-quantity="-1" data-company="'+c.id+'" aria-label="减少 '+c.name+' 一股" '+(!q?'disabled':'')+'>−</button><output class="num">'+q+'</output><button type="button" data-quantity="1" data-company="'+c.id+'" aria-label="增加 '+c.name+' 一股" '+(disabled?'disabled':'')+'>+</button></div></div>';
    }).join('');
    $('cart-count').textContent=(state.purchased+cartCount())+' / 3 股';
    $('cart-total').textContent=money(cartCost()); $('buy-button').disabled=!cartCount();
  }
  function renderTurn() {
    const info=inspectTile(state.selected), isPlace=state.phase==='place';
    const phaseTitles={place:'放置地块',buy:'购买股票',exchange:'回合末换地块',done:'回合已结束'};
    $('turn-step').textContent=phaseTitles[state.phase];
    $('turn-heading').textContent=state.phase==='done'?'本回合完成':'轮到你了';
    $('self-status').textContent=state.phase==='done'?'等待其他玩家':phaseTitles[state.phase];
    $('selected-coordinate').textContent=state.selected||'—';
    $('selection-badge').textContent={illegal:'永久非法',merger:'触发并购',grow:'扩大公司',found:'成立公司',independent:'独立酒店',temporary:'暂时非法',none:'选择地块'}[info.type];
    $('selection-title').textContent=isPlace?info.title:state.phase==='buy'?'落地完成，选几股好公司。':state.phase==='exchange'?'先换掉无法放置的地块。':'这一步，已经走好。';
    $('selection-detail').textContent=isPlace?info.detail:state.phase==='buy'?'本回合最多买入 3 股。交易会短暂公告，其他人看不到你的资产余额。':state.phase==='exchange'?'只有连接两家安全公司的地块可以更换。新抽到的非法地块需等到下回合再换。':'演示停在这里，不会自动代替其他玩家行动。你可以重置，再试另一种选择。';
    $('place-button').hidden=!isPlace;
    $('place-button').disabled=['illegal','temporary','none'].includes(info.type);
    $('place-button').textContent=info.type==='merger'?'查看并购预览':'放置 '+(state.selected||'地块');
    $('end-button').disabled=state.phase!=='buy'; $('end-button').hidden=['exchange','done'].includes(state.phase);
    $('exchange-button').hidden=state.phase!=='exchange';
    $('buy-area').hidden=state.phase!=='buy';
    $('board-caption').textContent=state.selected?state.selected+' / '+({illegal:'连接两家安全公司，不可放置',merger:'连接两家公司，可查看并购预览',grow:'合法落点，扩大现有公司',found:'合法落点，成立新公司',independent:'合法落点，新增独立酒店',temporary:'暂不能成立第八家公司'}[info.type]||''): '本回合落地已完成。';
    document.querySelectorAll('[data-step]').forEach(el=>{const current=(isPlace?'place':state.phase==='buy'?'buy':'finish')===el.dataset.step; if(current)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');});
  }
  function render() { renderBoard();renderMarket();renderHand();renderAssets();renderTurn();renderBuy(); }
  function clearAnnouncement() { clearTimeout(announcementTimer); $('announcement').textContent='';$('announcement').hidden=true; }
  function announce(text) { clearAnnouncement();$('announcement').textContent=text;$('announcement').hidden=false;announcementTimer=setTimeout(clearAnnouncement,6000); }
  function place() {
    if(state.phase!=='place')return;
    const info=inspectTile(state.selected);
    if(info.type==='merger'){showPreview();return;}
    if(['illegal','temporary','none'].includes(info.type))return;
    const tile=state.selected;
    state.board[tile]=info.chain||'independent';
    if(info.type==='found') {
      const visited=new Set([tile]), queue=[tile];
      while(queue.length){for(const next of neighbours(queue.shift())){if(state.board[next]==='independent'&&!visited.has(next)){visited.add(next);state.board[next]=info.chain;queue.push(next);}}}
      if(state.bank[info.chain]>0){state.holdings[info.chain]++;state.bank[info.chain]--;}
      else state.cash+=price(info.chain);
    }
    state.hand=state.hand.filter(t=>t!==tile); state.selected=null; state.phase='buy';
    $('action-message').textContent='';render();$('buy-area').scrollIntoView({block:'nearest',behavior:'instant'});
  }
  function draw() {
    const preferred=['12I','2I','4I','6I','9I','12A','7A'];
    const all=[...preferred];for(const row of 'ABCDEFGHI')for(let c=1;c<=12;c++)all.push(c+row);
    for(const t of all)if(!state.board[t]&&!state.hand.includes(t)&&!state.discarded.includes(t))return t;
    return null;
  }
  function finish() {
    while(state.hand.length<6){const t=draw();if(!t)break;state.hand.push(t);}
    state.selected=null;
    state.exchangeEligible=state.hand.filter(t=>inspectTile(t).type==='illegal');
    state.phase=state.exchangeEligible.length?'exchange':'done';
    $('action-message').textContent='';render();
  }
  function exchange() {
    if(state.phase!=='exchange')return;
    for(const tile of state.exchangeEligible){state.hand=state.hand.filter(t=>t!==tile);state.discarded.push(tile);const replacement=draw();if(replacement)state.hand.push(replacement);}
    state.exchangeEligible=[];state.phase='done';state.selected=null;render();
  }
  function buy() {
    if(state.phase!=='buy'||!cartCount()||state.purchased+cartCount()>3||cartCost()>state.cash)return;
    const count=cartCount(), cost=cartCost();
    const description=companies.filter(c=>state.cart[c.id]).map(c=>c.name+' '+state.cart[c.id]+' 股').join('、');
    companies.forEach(c=>{const q=state.cart[c.id]||0;state.holdings[c.id]+=q;state.bank[c.id]-=q;});
    state.cash-=cost;state.purchased+=count;state.cart={};render();
    announce('示例玩家买入 '+description+'，支付 '+money(cost)+'。');
  }
  function openDialog(title,html) {
    previousFocus=document.activeElement;
    $('dialog-title').textContent=title;$('dialog-content').innerHTML=html;
    $('detail-dialog').showModal();$('close-dialog').focus();
  }
  function showPreview() {
    const info=inspectTile(state.selected);
    if(info.type!=='merger') {
      const value=companies.reduce((sum,c)=>sum+state.holdings[c.id]*price(c.id),0);
      openDialog('本人结算预览','<div class="dialog-copy"><p>按当前公开股价估算你的股票变现价值，仅本人可见。</p><dl class="preview-lines"><div><dt>现金</dt><dd>'+money(state.cash)+'</dd></div><div><dt>在场公司股票</dt><dd>'+money(value)+'</dd></div><div><dt>现金 + 股票</dt><dd>'+money(state.cash+value)+'</dd></div></dl><p class="small muted">此处未计入终局股东奖金，不代表最终得分。正式版由服务器按真实持股结算。</p></div>');return;
    }
    const acquired=info.acquired[0], owned=state.holdings[acquired];
    openDialog('并购预览 / '+state.selected,'<div class="dialog-copy"><p>'+company(info.survivor).name+'（'+size(info.survivor)+' 格）将收购 '+company(acquired).name+'（'+size(acquired)+' 格）。</p><dl class="preview-lines"><div><dt>你持有 '+company(acquired).name+'</dt><dd>'+owned+' 股</dd></div><div><dt>保留</dt><dd>'+owned+' 股原公司股票</dd></div><div><dt>全部出售</dt><dd>'+money(owned*price(acquired))+'</dd></div><div><dt>最多 2:1 换股</dt><dd>'+Math.min(Math.floor(owned/2),state.bank[info.survivor])+' 股 '+company(info.survivor).name+'</dd></div></dl><p class="small muted">可组合保留、出售和换股。股东奖金在正式并购中由服务器计算，演示不展示其他玩家持股，也不执行并购。</p><p class="dialog-caption">关闭预览后，选 6E 等普通地块可体验落地和购股。</p></div>');
  }
  function showPrices() {
    const rows=[[2,'2'],[3,'3'],[4,'4'],[5,'5'],[6,'6–10'],[11,'11–20'],[21,'21–30'],[31,'31–40'],[41,'41+']];
    openDialog('经典规则股价表','<div class="table-scroll"><table class="price-table"><thead><tr><th scope="col">公司规模</th><th scope="col">Tower / Luxor</th><th scope="col">American / Festival / Worldwide</th><th scope="col">Imperial / Continental</th></tr></thead><tbody>'+rows.map(([n,label])=>'<tr><th scope="row">'+label+'</th>'+[0,1,2].map(t=>'<td class="num">'+money(stockPrice(t,n))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div><p class="dialog-caption">经典模式：第一股东奖金 = 股价 × 10；第二股东奖金 = 股价 × 5。并列时按规则分配，向上取整至 $100。</p>');
  }
  function showRules() {
    openDialog('这一回合怎么走','<div class="dialog-copy"><ol class="rules-list"><li>放置一张地块，处理公司成立、扩张或并购。</li><li>买入在场公司的股票，每回合合计最多 3 股。</li><li>补一张地块；可在回合末更换永久非法地块，新抽到的非法地块下回合才能换。</li></ol><p>11 格及以上的公司为安全公司，不能被收购。连接两家安全公司的地块永久非法。</p><p>股票只能在所属公司被收购时出售或换股；终局统一结算。达到结束条件后，由当前玩家选择宣布结束。</p><p class="small muted">演示展示本人资产，不含账号、联网对局和服务端事件存储。</p><p class="dialog-caption"><a href="https://renegadegamestudios.com/content/File%20Storage%20for%20site/Rulebooks/Acquire/Acquire_RGS_Rulebook_WEB.pdf" target="_blank" rel="noopener noreferrer">阅读官方规则书</a></p></div>');
  }
  document.querySelectorAll('[data-theme-choice]').forEach(button=>button.addEventListener('click',()=>setTheme(button.dataset.themeChoice)));
  $('hand').addEventListener('click',e=>{const button=e.target.closest('[data-tile]');if(!button||state.phase==='done')return;state.selected=button.dataset.tile;$('action-message').textContent='';renderBoard();renderHand();renderTurn();document.querySelector('[data-tile="'+state.selected+'"]').focus({preventScroll:true});});
  $('buy-rows').addEventListener('click',e=>{
    const button=e.target.closest('[data-quantity]');if(!button||button.disabled||state.phase!=='buy')return;
    const id=button.dataset.company, change=Number(button.dataset.quantity), previous=state.cart[id]||0;
    if(change>0&&(state.purchased+cartCount()>=3||cartCost()+price(id)>state.cash||previous>=state.bank[id]))return;
    state.cart[id]=Math.max(0,previous+change);renderBuy();
    document.querySelector('[data-company="'+id+'"][data-quantity="'+change+'"]')?.focus({preventScroll:true});
  });
  $('place-button').addEventListener('click',place);$('preview-button').addEventListener('click',showPreview);
  $('buy-button').addEventListener('click',buy);
  $('end-button').addEventListener('click',()=>{if(cartCount()){ $('action-message').textContent='购股清单尚未确认，请先买入，或将数量归零。';return;}finish();});
  $('exchange-button').addEventListener('click',exchange);$('reset-button').addEventListener('click',reset);
  $('prices-button').addEventListener('click',showPrices);$('rules-button').addEventListener('click',showRules);
  $('close-dialog').addEventListener('click',()=>$('detail-dialog').close());
  $('detail-dialog').addEventListener('close',()=>{ $('dialog-content').textContent='';previousFocus?.focus({preventScroll:true}); });
  window.addEventListener('pagehide',clearAnnouncement);
  let savedTheme;try{savedTheme=localStorage.getItem('acquire.theme');}catch{}
  setTheme(new URLSearchParams(location.search).get('theme')||savedTheme||'newsprint');reset();
})();
