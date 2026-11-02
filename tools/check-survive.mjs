import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import puppeteer from 'puppeteer-core';
import {createApp} from '../server/app.mjs';
import {replay,actingPlayer} from '../server/survive.mjs';
const run=promisify(execFile),dir=await mkdtemp(join(tmpdir(),'survive-browser-')),filename=join(dir,'game.sqlite'),out=resolve('artifacts/survive'),skill=process.env.HALLMARK_SKILL||'/home/csc/.agents/skills/hallmark';
const chrome=[process.env.CHROME_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p));
let app=createApp({filename}),browser,base;const pages=[],contexts=[],users=[],errors=[];
const listen=async(port=0)=>{await new Promise(r=>app.server.listen(port,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port;};
const visible=(page,selector)=>page.waitForSelector(selector,{visible:true,timeout:15000});
async function capture(page,name){await page.bringToFront();await page.evaluate(()=>{document.title='Survive verification';scrollTo(0,0);});await writeFile(join(out,name+'.html'),await page.content());if(!existsSync(join(skill,'scripts/capture.mjs')))return;const r=await run(process.execPath,[join(skill,'scripts/capture.mjs'),'--cdp',new URL(browser.wsEndpoint()).port,'--target','Survive verification','--out',out,'--name',name]);console.log(r.stdout.trim());}
async function layout(page){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
try{
 await listen();await mkdir(out,{recursive:true});browser=await puppeteer.launch({executablePath:chrome,headless:true});
 for(let i=0;i<3;i++){
  const context=await browser.createBrowserContext(),page=await context.newPage();contexts.push(context);pages.push(page);page.on('pageerror',error=>errors.push(error.message));await page.setViewport({width:1440,height:1000});await page.goto(base,{waitUntil:'networkidle0'});if(i===0){await capture(page,'login-desktop');await layout(page);}
  await page.click('#register-tab');await page.type('#username','island_browser_'+i);await page.type('#nickname','海岛朋友'+i);await page.type('#password','browser-test-password');await page.click('#identity-submit');await visible(page,'#games-screen');users.push(await page.evaluate(async()=>((await(await fetch('/api/me')).json()).user.id)));
  if(i===0){await capture(page,'games-desktop');await page.setViewport({width:390,height:844});await layout(page);await capture(page,'games-phone');await page.setViewport({width:1440,height:1000});await page.click('#choose-acquire');await visible(page,'#rooms-screen');assert.equal(await page.$eval('#auth-screen',e=>e.hidden),true);await page.goto(base,{waitUntil:'networkidle0'});await visible(page,'#games-screen');}
  await page.click('#choose-survive');await visible(page,'#rooms-screen');
 }
 console.log('PASS shared portal identities, game picker and Acquire account reuse');
 await pages[0].type('#room-name','今晚逃离这座岛');await pages[0].click('#create-form button');await visible(pages[0],'#lobby-screen');const id=await pages[0].$eval('#lobby-code',el=>el.textContent);
 for(const page of pages.slice(1)){await page.type('#room-code',id);await page.click('#join-form button');await visible(page,'#lobby-screen');}
 await pages[0].waitForFunction(()=>!document.getElementById('start-button').disabled);await capture(pages[0],'lobby-desktop');await pages[0].click('#start-button');for(const page of pages)await visible(page,'#table-screen');
 const pageFor=owner=>pages[users.indexOf(owner)];
 async function view(page){return page.evaluate(async id=>(await(await fetch('/api/rooms/'+id)).json()).room,id);}
 async function clickCommand(page,selector){const before=app.store.load(id).revision;await page.waitForFunction(selector=>{const e=document.querySelector(selector);return e&&!e.disabled;},{timeout:10000},selector);await page.click(selector);await page.waitForFunction(revision=>Number(document.getElementById('table-screen')?.dataset.revision)>revision||document.getElementById('global-error').textContent.length>0,{timeout:10000},before);assert.equal(await page.$eval('#global-error',el=>el.textContent),'');}
 async function selectTarget(page,pieceId,to){if(pieceId&&await page.$('#piece-select'))await page.select('#piece-select',pieceId);if(to)await page.select('#destination-select',to);await clickCommand(page,'#confirm-action');}
 let captures=new Set(),commands=0;const skillsUsed={};
 while(app.store.load(id).status==='playing'&&commands++<1500){
  const s=app.store.load(id),actor=actingPlayer(s),page=pageFor(actor),v=await view(page);await page.waitForFunction(revision=>Number(document.getElementById('table-screen').dataset.revision)>=revision,{},v.revision);
  if(s.phase==='setupExplorers'){
   if(!captures.has('setup')){await capture(page,'setup-desktop');captures.add('setup');}
   await selectTarget(page,null,v.self.choices[commands%v.self.choices.length]);
  }else if(s.phase==='setupRafts')await selectTarget(page,null,v.self.choices[commands%v.self.choices.length]);
  else if(s.phase==='action'){
   assert.equal(await page.$$eval('#reserve-pieces [data-reserve]',els=>els.length),0);assert.equal(v.explorers.some(p=>'value'in p),false);
   if(!captures.has('game')){
    await capture(page,'game-desktop');await writeFile(join(out,'game.html'),await page.content());await page.setViewport({width:390,height:844});await layout(page);await capture(page,'game-phone');await page.setViewport({width:1440,height:1000});
    const other=users.findIndex(owner=>owner!==actor),before=app.store.load(id),port=app.server.address().port;
    await pages[other].close();await page.waitForFunction(()=>document.getElementById('connection-status').textContent.includes('重连'));assert.equal(await page.$eval('#end-action',e=>e.disabled),true);
    const rejoin=await contexts[other].newPage();await rejoin.setViewport({width:1440,height:1000});pages[other]=rejoin;rejoin.on('pageerror',error=>errors.push(error.message));await rejoin.goto(base+'/?room='+id,{waitUntil:'domcontentloaded'});await visible(rejoin,'#table-screen');await page.waitForFunction(()=>document.getElementById('connection-status').textContent==='朋友们已连接');assert.equal(app.store.load(id).revision,before.revision);
    await app.close();app=createApp({filename});await listen(port);for(const p of pages)await p.waitForFunction(()=>document.getElementById('connection-status').textContent==='朋友们已连接',{timeout:20000});assert.deepEqual(app.store.load(id),before);captures.add('game');console.log('PASS disconnect pause, legacy root invitation routing and server restart');
   }
   const usable=v.self.cards.find(card=>card.kind!=='repellent'&&(card.kind==='dice'||v.self.abilityTargets[card.kind]?.length));
   if(usable){await page.click('[data-card="'+usable.id+'"]');skillsUsed[usable.kind]=(skillsUsed[usable.kind]||0)+1;if(usable.kind==='dice'){await page.waitForFunction(revision=>Number(document.getElementById('table-screen').dataset.revision)>revision,{},v.revision);}else{if(usable.kind==='dive')await page.select('#destination-select',v.self.abilityTargets.emptyWater[0]);await clickCommand(page,'#confirm-action');}continue;}
   const move=v.self.moves.find(move=>app.store.load(id).explorers.some(p=>p.id===move.pieceId))||v.self.moves[0];
   if(move&&s.steps>0&&commands%3!==0)await selectTarget(page,move.pieceId,move.to);else await clickCommand(page,'#end-action');
  }else if(s.phase==='skillMove'){if(v.self.moves.length)await selectTarget(page,v.self.moves[0].pieceId,v.self.moves[0].to);else await clickCommand(page,'#finish-skill');}
  else if(s.phase==='sink')await selectTarget(page,null,v.self.choices[commands%v.self.choices.length]);
  else if(s.phase==='roll')await clickCommand(page,'#roll-die');
  else if(s.phase==='creature'){const move=v.self.moves[commands%v.self.moves.length];if(move)await selectTarget(page,move.pieceId,move.to);else await clickCommand(page,'#finish-creature');}
  else if(s.phase==='response'){if(!captures.has('response')){await capture(page,'response-desktop');captures.add('response');}await clickCommand(page,v.self.cards.some(c=>c.kind==='repellent')?'[data-respond]':'#pass-response');}
  else if(s.phase==='relocation'){const item=v.self.relocations.find(item=>item.paths.length);assert.ok(item);await selectTarget(page,item.id,item.paths[0].at(-1));}
  else if(['boarding','interactionOrder','summon','summonRaft'].includes(s.phase))await selectTarget(page,v.self.choices[0]);
  else assert.fail('Unexpected phase '+s.phase);
 }
 assert.equal(app.store.load(id).status,'finished');assert.deepEqual(replay(app.store.readEvents(id)),app.store.load(id));for(const page of pages){await visible(page,'#game-results');await layout(page);}await capture(pages[0],'results-desktop');assert.deepEqual(errors,[]);console.log('PASS complete real three-player game through browser controls ('+commands+' commands), private projections and event replay');
 console.log(JSON.stringify({commands,captures:[...captures],skillsUsed,browserErrors:errors.length}));
}finally{if(browser)await browser.close();await app.close();await rm(dir,{recursive:true,force:true});}
