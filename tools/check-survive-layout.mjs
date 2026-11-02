import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

// Use a captured real game, without accounts or a running server. Keep the
// accepted narrow layout as the baseline while checking the wide-screen gain.
const run=promisify(execFile),before=process.argv.includes('--before');
const out=resolve('artifacts/survive/layout');await mkdir(out,{recursive:true});
const source=resolve('artifacts/survive/game-desktop.html');
const html=(await readFile(source,'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/href="\/?island\/theme.css"/g,'href="../../../public/island/theme.css"');
const target=join(out,'game.html');await writeFile(target,html);
const baselinePath=join(out,'before.json'),baseline=before?null:JSON.parse(await readFile(baselinePath,'utf8'));
const sizes=[[390,844],[768,900],[960,1080],[1100,1080],[1280,800],[1440,900],[1440,720],[1920,1080],[2560,1440]];
const chrome=[process.env.CHROME_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p));assert.ok(chrome);
const browser=await puppeteer.launch({executablePath:chrome,headless:true});
const results={},skill=process.env.HALLMARK_SKILL||'/home/csc/.agents/skills/hallmark';
try{
 const page=await browser.newPage();await page.goto(pathToFileURL(target).href,{waitUntil:'networkidle0'});
 for(const [width,height] of sizes){
  await page.setViewport({width,height});
  const box=await page.evaluate(()=>{
   const rect=selector=>{const {x,y,width,height,bottom,right}=document.querySelector(selector).getBoundingClientRect();return {x,y,width,height,bottom,right};};
   return {board:rect('#island-board'),panel:rect('.action-panel'),toolbar:rect('.board-toolbar'),caption:rect('.board-caption'),volcano:rect('#volcano-track'),shell:rect('main'),overflow:document.documentElement.scrollWidth>innerWidth};
  });
  const key=width+'x'+height;results[key]=box;assert.equal(box.overflow,false,key+' page overflow');
  assert.ok(box.board.width>0&&box.board.right<=width+1,key+' board is clipped');
  if(!before){
   if(width<=1100)for(const field of ['x','y','width','height'])assert.ok(Math.abs(box.board[field]-baseline[key].board[field])<1,key+' narrow layout changed: '+field);
   else{
    assert.ok(box.board.height>=baseline[key].board.height*(width<=1920?1.15:1),key+' wide board should grow until it reaches the existing size cap');
    assert.ok(box.board.bottom<=height-36,key+' whole board must fit with breathing room');
    assert.ok(box.volcano.bottom<=height,key+' board status should fit below the board');
    assert.ok(box.panel.x>=box.board.right,key+' panel overlaps board');
    assert.ok(box.shell.width<=1480,key+' container grew past its cap');
   }
  }
  console.log(key+': board '+box.board.width.toFixed(0)+' × '+box.board.height.toFixed(0)+', top '+box.board.y.toFixed(0)+', bottom '+box.board.bottom.toFixed(0));
  if([[1920,1080],[960,1080],[1280,800],[390,844]].some(([w,h])=>w===width&&h===height)&&existsSync(join(skill,'scripts/capture.mjs'))){
   await page.evaluate(title=>{document.title=title;scrollTo(0,0);},'Survive layout review');
   await run(process.execPath,[join(skill,'scripts/capture.mjs'),'--cdp',new URL(browser.wsEndpoint()).port,'--target','Survive layout review','--out',out,'--name',(before?'before-':'after-')+key]);
  }
 }
 if(!before){
  await page.setViewport({width:1920,height:1080});
  await page.evaluate(()=>{const board=document.getElementById('island-board');board.setAttribute('viewBox','0 0 816 728');document.getElementById('board-frame').dataset.layout='1';});
  assert.ok(await page.$eval('#island-board',el=>el.getBoundingClientRect().bottom)<=1080-36,'Legacy board must also fit');
  await page.evaluate(()=>{const frame=document.getElementById('board-frame');frame.classList.add('zoomed');});
  assert.ok(await page.$eval('#island-board',el=>el.getBoundingClientRect().width)>1000,'Manual zoom remains available');
 }
 await writeFile(before?baselinePath:join(out,'after.json'),JSON.stringify(results,null,2)+'\n');
 console.log(before?'Recorded baseline':'PASS larger wide boards, unchanged narrow layouts, status visible and manual zoom preserved');
}finally{await browser.close();}
