import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import puppeteer from 'puppeteer-core';
import {createApp} from '../server/app.mjs';
const app=createApp({filename:':memory:'}),run=promisify(execFile),out=resolve('artifacts/management'),skill=process.env.HALLMARK_SKILL||'/home/csc/.agents/skills/hallmark';let browser;
const chrome=[process.env.CHROME_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p));
async function capture(page,name){if(!existsSync(join(skill,'scripts/capture.mjs')))return;await page.bringToFront();await page.evaluate(()=>{scrollTo(0,0);document.title='Acquire management verification';});const r=await run(process.execPath,[join(skill,'scripts/capture.mjs'),'--cdp',new URL(browser.wsEndpoint()).port,'--target','Acquire management verification','--out',out,'--name',name]);console.log(r.stdout.trim());}
async function visible(page,selector){await page.waitForSelector(selector,{visible:true});}
async function assertHeader(page){
 await page.evaluate(()=>document.fonts.ready);
 const gap=await page.evaluate(()=>{const el=document.querySelector('.wordmark'),range=document.createRange();range.selectNodeContents(el);const ink=range.getBoundingClientRect(),head=el.closest('.masthead'),rect=head.getBoundingClientRect();return {lower:rect.bottom-parseFloat(getComputedStyle(head).borderBottomWidth)-ink.bottom,upper:ink.top-rect.top};});
 assert.ok(gap.lower>=12,'Wordmark must clear the double rule by 12px; gap='+gap.lower);assert.ok(gap.upper>=8,'Wordmark is clipped at top');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
}
try{
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+app.server.address().port;browser=await puppeteer.launch({executablePath:chrome,headless:true});await mkdir(out,{recursive:true});
 const contexts=[],pages=[],errors=[];
 for(let i=0;i<2;i++){
  const context=await browser.createBrowserContext(),page=await context.newPage();contexts.push(context);pages.push(page);page.on('pageerror',e=>errors.push(e.message));await page.setViewport({width:1280,height:800});await page.goto(base+'/acquire',{waitUntil:'networkidle0'});await assertHeader(page);
  await page.click('#register-tab');await page.type('#username','management_'+i);await page.type('#nickname',i?'朋友':'房主');await page.type('#password','management-test-password');await page.click('#identity-submit');await visible(page,'#rooms-screen');
 }
 console.log('PASS desktop wordmark clears the double rule');
 const [host,guest]=pages;
 await host.type('#room-name','可以删除的牌桌');await host.click('#create-form button');await visible(host,'#lobby-screen');const id=await host.$eval('#lobby-code',e=>e.textContent);
 await guest.type('#room-code',id);await guest.click('#join-form button');await visible(guest,'#lobby-screen');await visible(host,'#delete-room-button');assert.equal(await guest.$eval('#delete-room-button',e=>e.hidden),true);
 await host.click('#home-button');await visible(host,'#rooms-screen');await visible(host,'[data-delete-room="'+id+'"]');await host.click('[data-delete-room="'+id+'"]');await visible(host,'#delete-confirm');await capture(host,'delete-desktop');await host.click('#delete-cancel');assert.equal(app.store.load(id).status,'lobby');
 console.log('PASS only host sees delete controls; cancelling keeps the room');
 await host.setViewport({width:390,height:844});await assertHeader(host);await host.click('[data-delete-room="'+id+'"]');await visible(host,'#delete-confirm');assert.equal(await host.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await capture(host,'delete-phone');await host.click('#delete-confirm');await visible(host,'.rooms-empty');await visible(guest,'#rooms-screen');await guest.waitForFunction(()=>document.getElementById('global-error').textContent.includes('删除'));assert.equal(app.store.load(id).status,'deleted');assert.equal(app.store.listRooms(app.store.load(id).hostId).length,0);
 await guest.reload({waitUntil:'networkidle0'});await visible(guest,'.rooms-empty');assert.equal(new URL(guest.url()).searchParams.has('room'),false);
 console.log('PASS deleting on phone removes the room for both players and survives refresh');
 await host.setViewport({width:1280,height:800});await assertHeader(host);await capture(host,'header-desktop');await host.setViewport({width:390,height:844});await assertHeader(host);await capture(host,'header-phone');
 if(existsSync(join(skill,'scripts/sloplint.mjs'))){const lint=await run(process.execPath,[join(skill,'scripts/sloplint.mjs'),'public/live.css','demo/styles.css','demo/themes/newsprint','--scope','app','--render','--url',base+'/acquire','--json']);console.log(lint.stdout.trim());}assert.deepEqual(errors,[]);console.log('PASS Newsprint desktop/phone spacing and no browser errors');
}finally{if(browser)await browser.close();await app.close();}
