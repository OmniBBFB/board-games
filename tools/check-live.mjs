import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import puppeteer from 'puppeteer-core';
import {createApp} from '../server/app.mjs';
const run=promisify(execFile),dir=await mkdtemp(join(tmpdir(),'acquire-browser-')),filename=join(dir,'game.sqlite');
const chrome=[process.env.CHROME_PATH,'/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));
assert.ok(chrome,'Set CHROME_PATH to an existing Chrome/Chromium.');
let app=createApp({filename}),browser;const errors=[],pages=[],contexts=[];
const captureScript=join(process.env.HALLMARK_SKILL||'/home/csc/.agents/skills/hallmark','scripts/capture.mjs');
const out=resolve('artifacts/live');await mkdir(out,{recursive:true});
async function listen(port=0){await new Promise(r=>app.server.listen(port,'127.0.0.1',r));return 'http://127.0.0.1:'+app.server.address().port;}
async function capture(page,name){if(!existsSync(captureScript))return;await page.bringToFront();const title=await page.title();await page.evaluate(()=>document.title='Acquire live verification');const result=await run(process.execPath,[captureScript,'--cdp',new URL(browser.wsEndpoint()).port,'--target','Acquire live verification','--out',out,'--name',name]);console.log(result.stdout.trim());await page.evaluate(title=>document.title=title,title);}
async function visible(page,selector){await page.waitForSelector(selector+':not([hidden])',{visible:true,timeout:15000});}
try{
 let base=await listen();browser=await puppeteer.launch({executablePath:chrome,headless:true});
 for(let i=0;i<3;i++){
  const context=await browser.createBrowserContext(),page=await context.newPage();contexts.push(context);pages.push(page);page.on('pageerror',e=>errors.push(e.message));await page.setViewport({width:1440,height:1000});await page.goto(base,{waitUntil:'networkidle0'});
  if(i===0)await capture(page,'newsprint-login');
  await page.click('#register-tab');await page.type('#username','browser_player'+i);await page.type('#nickname','浏览器朋友'+i);await page.type('#password','browser-test-password');await page.click('#identity-submit');await visible(page,'#rooms-screen');
 }
 console.log('PASS three independently registered browser identities');
 await pages[0].type('#room-name','复古报刊朋友桌');await pages[0].click('#create-form button[type="submit"]');await visible(pages[0],'#lobby-screen');const id=await pages[0].$eval('#lobby-code',e=>e.textContent);
 for(let i=1;i<3;i++){await pages[i].type('#room-code',id);await pages[i].click('#join-form button[type="submit"]');await visible(pages[i],'#lobby-screen');}
 await pages[0].waitForFunction(()=>!document.getElementById('start-button').disabled);await capture(pages[0],'newsprint-lobby');await pages[0].click('#start-button');for(const p of pages)await visible(p,'#table-screen');
 const userIds=await Promise.all(pages.map(p=>p.evaluate(async()=>((await(await fetch('/api/me')).json()).user.id))));
 const pageFor=id=>pages[userIds.indexOf(id)];
 async function currentView(p){return p.evaluate(async id=>(await(await fetch('/api/rooms/'+id)).json()).room,id);}
 async function clickCommand(p,selector){await p.waitForFunction(selector=>{const button=document.querySelector(selector);return button&&!button.disabled;},{timeout:10000},selector);const before=app.store.load(id).revision;await p.click(selector);try{await p.waitForFunction(before=>Number(document.getElementById('table-screen').dataset.revision)>before||document.getElementById('global-error').textContent.length>0,{timeout:10000},before);}catch(error){console.error('[DEBUG-acquire-ui]',JSON.stringify({selector,serverPhase:app.store.load(id).phase,serverRevision:app.store.load(id).revision,errors,dom:await p.evaluate(()=>({phase:document.getElementById('turn-step').textContent,error:document.getElementById('global-error').textContent,actions:document.getElementById('turn-actions').textContent}))}));await capture(p,'failure');throw error;}assert.equal(await p.$eval('#global-error',e=>e.textContent),'');}
 const started=app.store.load(id),actor=started.players[started.turn].id,activePage=pageFor(actor);
 let v=await currentView(activePage);await activePage.waitForFunction(rev=>Number(document.getElementById('table-screen').dataset.revision)>=rev,{},v.revision);
 const tile=v.self.legalTiles.find(t=>!['permanent','temporary'].includes(t.type)).tile;await activePage.click('[data-tile="'+tile+'"]');await clickCommand(activePage,'[data-command="place"]');
 v=await currentView(activePage);if(v.phase==='found')await clickCommand(activePage,'#choice-form button[type="submit"]');
 v=await currentView(activePage);let purchase=false;
 if(v.phase==='buy'&&v.companies.some(c=>c.size)){
  const c=v.companies.find(c=>c.size);await activePage.click('[data-company="'+c.id+'"][data-quantity="1"]');await clickCommand(activePage,'[data-command="buy"]');assert.equal(await activePage.$eval('#cash',e=>e.textContent),'$'+(6000-c.price).toLocaleString('en-US'));purchase=true;
  for(const p of pages)await p.waitForFunction(()=>document.getElementById('announcement').textContent.includes('买入'));
 }
 for(const p of pages){const view=await currentView(p);assert.ok(view.players.every(x=>!('cash'in x)&&!('stocks'in x)&&!('hand'in x)));}
 console.log('PASS browser room creation, invitation, starting, placement, founding and private asset projections');
 const otherIndex=userIds.findIndex(id=>id!==actor),cookieBefore=await contexts[otherIndex].cookies();assert.ok(cookieBefore.some(c=>c.name==='acquire_session'&&c.httpOnly));
 const revision=app.store.load(id).revision;await pages[otherIndex].close();await activePage.waitForFunction(()=>document.getElementById('connection-status').textContent.includes('重连'));
 if(v.phase==='buy')assert.equal(await activePage.$eval('[data-command="endTurn"]',e=>e.disabled),true);
 const rejoin=await contexts[otherIndex].newPage();pages[otherIndex]=rejoin;rejoin.on('pageerror',e=>errors.push(e.message));await rejoin.setViewport({width:1440,height:1000});await rejoin.goto(base+'/?room='+id,{waitUntil:'domcontentloaded'});await visible(rejoin,'#table-screen');await activePage.waitForFunction(()=>document.getElementById('connection-status').textContent==='玩家已连接');assert.equal(app.store.load(id).revision,revision);
 assert.equal(await rejoin.$eval('#announcement',e=>e.textContent),'');
 console.log('PASS disconnect pauses active controls; original identity reconnects without replaying announcements');
 const before=app.store.load(id),port=app.server.address().port;await app.close();app=createApp({filename});base=await listen(port);
 for(const p of pages)await p.waitForFunction(()=>document.getElementById('connection-status').textContent==='玩家已连接',{timeout:20000});assert.deepEqual(app.store.load(id),before);
 console.log('PASS service restart recovers the same game and browser sessions');
 if(purchase)await activePage.waitForFunction(()=>document.getElementById('announcement').hidden,{timeout:8000});
 const captures=new Set();let turns=0;
 for(let n=0;n<1000&&app.store.load(id).status==='playing';n++){
  const s=app.store.load(id),actorId=s.phase==='dispose'?s.merger.queue[0]:s.players[s.turn].id,p=pageFor(actorId),view=await currentView(p);
  await p.waitForFunction(rev=>Number(document.getElementById('table-screen').dataset.revision)>=rev,{timeout:15000},view.revision);
  if(view.canEnd&&!view.ending&&view.turnPlayerId===actorId){await clickCommand(p,'#declare-button');continue;}
  if(view.phase==='place'){
   const legal=view.self.legalTiles.filter(t=>!['permanent','temporary'].includes(t.type));
   if(legal.length){const tile=legal.find(t=>t.type==='merger')||legal[0];await p.click('[data-tile="'+tile.tile+'"]');await clickCommand(p,'[data-command="place"]');}else await clickCommand(p,'[data-command="pass"]');
   turns++;
  }else if(['found','survivor','acquisition'].includes(view.phase))await clickCommand(p,'#choice-form button[type="submit"]');
  else if(view.phase==='dispose'){
   const shares=view.self.stocks[view.merger.company];await p.click('#dispose-sell',{clickCount:3});await p.type('#dispose-sell',String(shares));await clickCommand(p,'#dispose-form button[type="submit"]');
  }else if(view.phase==='buy'){
   const candidate=view.companies.find(c=>c.size&&c.available&&c.price<=view.self.cash);
   if(view.self.bought===0&&candidate){await p.click('[data-company="'+candidate.id+'"][data-quantity="1"]');await clickCommand(p,'[data-command="buy"]');}
   else await clickCommand(p,'[data-command="endTurn"]');
  }else if(view.phase==='exchange')await clickCommand(p,'[data-command="exchange"]');
  if(turns>=20&&!captures.has('game')){
   await p.setViewport({width:1440,height:1000});await capture(p,'newsprint-game-desktop');await writeFile(join(out,'game.html'),await p.content());
   await p.setViewport({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await capture(p,'newsprint-game-phone');await p.setViewport({width:1440,height:1000});captures.add('game');
  }
 }
 assert.equal(app.store.load(id).status,'finished');
 for(const p of pages){await visible(p,'#game-results');assert.deepEqual(await p.evaluate(()=>Object.keys(localStorage)),['acquire.liveTheme']);}
 console.log('PASS complete multiplayer game through browser controls, including company decisions and final ranking ('+turns+' tile turns)');assert.deepEqual(errors,[]);console.log('PASS no browser runtime errors; browser storage only retains the theme');
}finally{if(browser)await browser.close();await app.close();await rm(dir,{recursive:true,force:true});}
