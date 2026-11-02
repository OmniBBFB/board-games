import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import puppeteer from 'puppeteer-core';
import {createApp} from '../server/app.mjs';
const app=createApp({filename:':memory:',entryCode:'acquire'});let browser;
const chrome=[process.env.CHROME_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p));
const run=promisify(execFile),captureScript=join(process.env.HALLMARK_SKILL||'/home/csc/.agents/skills/hallmark','scripts/capture.mjs');
async function capture(page,name){if(!existsSync(captureScript))return;await page.bringToFront();await page.evaluate(()=>document.title='Acquire entry verification');const r=await run(process.execPath,[captureScript,'--cdp',new URL(browser.wsEndpoint()).port,'--target','Acquire entry verification','--out',resolve('artifacts/entry'),'--name',name]);console.log(r.stdout.trim());}
try{
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+app.server.address().port;
 browser=await puppeteer.launch({executablePath:chrome,headless:true});const context=await browser.createBrowserContext(),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.setViewport({width:1440,height:900});await page.goto(base+'/?room=ABC234',{waitUntil:'networkidle0'});
 assert.equal(await page.$$eval('input',els=>els.length),1);assert.match(page.url(),/\/entry\?/);await mkdir('artifacts/entry',{recursive:true});await capture(page,'desktop');
 await page.type('#entry-code','wrong');await page.click('#entry-submit');await page.waitForFunction(()=>document.getElementById('entry-feedback').textContent.includes('口令不正确'));await page.click('#entry-code');await page.keyboard.down('Control');await page.keyboard.press('A');await page.keyboard.up('Control');await page.keyboard.press('Backspace');await page.type('#entry-code','acquire');await page.click('#entry-submit');await page.waitForSelector('#auth-screen:not([hidden])',{visible:true,timeout:10000});assert.equal(new URL(page.url()).searchParams.get('room'),'ABC234');assert.equal(await page.$('#entry-form'),null);
 assert.ok((await context.cookies()).some(c=>c.name==='acquire_entry'&&c.httpOnly));await page.reload({waitUntil:'networkidle0'});assert.equal(await page.$('#entry-form'),null);
 const mobileContext=await browser.createBrowserContext(),phone=await mobileContext.newPage();await phone.setViewport({width:390,height:844});await phone.goto(base,{waitUntil:'networkidle0'});assert.equal(await phone.$$eval('input',els=>els.length),1);assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await capture(phone,'phone');
 if(existsSync(captureScript)){const lint=await run(process.execPath,[join(captureScript,'../sloplint.mjs'),'public/entry.css','public/live.css','demo/styles.css','demo/themes/newsprint','--scope','app','--render','--url',base+'/entry','--json']);console.log(lint.stdout.trim());}assert.deepEqual(errors,[]);console.log('PASS one visible code field, incorrect-code feedback, acquire entry, invite preservation, refresh persistence and phone layout');
}finally{if(browser)await browser.close();await app.close();}
