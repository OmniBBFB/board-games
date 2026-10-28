import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,dirname} from 'node:path';
import {createDemoServer} from './serve.mjs';
let puppeteer;
const roots=[process.env.HALLMARK_PUPPETEER,process.cwd()].filter(Boolean);
try { roots.push(dirname(execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim())); } catch {}
for(const root of roots){
  try{const require=createRequire(join(root,'noop.js'));puppeteer=(await import(pathToFileURL(require.resolve('puppeteer-core')))).default;break;}catch{}
}
if(!puppeteer)throw Error('Install puppeteer-core locally/globally, or set HALLMARK_PUPPETEER. No dependency was installed.');
const chrome=[process.env.CHROME_PATH,'/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));
if(!chrome)throw Error('Set CHROME_PATH to an existing Chrome/Chromium.');
const server=createDemoServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
let checks=0;
const check=(label,fn)=>{fn();checks++;console.log('PASS '+label);};
try{
 browser=await puppeteer.launch({executablePath:chrome,headless:true});
 const page=await browser.newPage();
 await page.setViewport({width:1440,height:1000});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const base='http://127.0.0.1:'+server.address().port;
 await page.goto(base+'/?theme=newsprint',{waitUntil:'networkidle0'});
 const text=selector=>page.$eval(selector,e=>e.textContent.trim());
 assert.equal(await page.$$eval('.cell',els=>els.length),108);
 assert.equal(await page.$$eval('.hand-tile',els=>els.length),6);
 check('108 board cells and 6 private hand tiles',()=>assert.equal(true,true));
 await page.click('[data-tile="1D"]');
 assert.equal(await page.$eval('#place-button',e=>e.disabled),true);
 assert.match(await text('#selection-detail'),/回合结束/);
 check('safe-company connection cannot be placed or exchanged early',()=>assert.equal(true,true));
 await page.click('[data-tile="8D"]');await page.click('#place-button');
 assert.equal(await page.$eval('#detail-dialog',e=>e.open),true);
 assert.match(await text('#dialog-content'),/Festival/);assert.match(await text('#dialog-content'),/1,800/);
 await page.click('#close-dialog');
 await page.waitForFunction(()=>document.getElementById('dialog-content').textContent==='');
 assert.equal(await text('#dialog-content'),'');
 check('merger preview only reveals own disposal values and clears on close',()=>assert.equal(true,true));
 await page.click('[data-tile="6E"]');
 const appearances=[];
 for(const theme of ['newsprint','console','hum']){
  await page.click('[data-theme-choice="'+theme+'"]');
  await page.waitForFunction(theme=>document.querySelector('#theme-styles').sheet?.href.endsWith('/'+theme+'/theme.css')&&document.documentElement.dataset.theme===theme,{},theme);
  await page.evaluate(()=>document.fonts.ready);
  appearances.push(await page.$eval('#place-button',e=>getComputedStyle(e).backgroundColor));
  assert.equal(await text('#selected-coordinate'),'6E');
  assert.equal(await text('#cash'),'$3,600');
  assert.equal(new URL(page.url()).searchParams.get('theme'),theme);
 }
 assert.equal(new Set(appearances).size,3);
 check('all three themes change visible styles without resetting the selected tile or cash',()=>assert.equal(true,true));
 await page.goto(base+'/',{waitUntil:'networkidle0'});
 assert.equal(await page.$eval('html',e=>e.dataset.theme),'hum');
 await page.goto(base+'/?theme=console',{waitUntil:'networkidle0'});
 assert.equal(await page.$eval('html',e=>e.dataset.theme),'console');
 check('theme preference persists, explicit URL takes precedence',()=>assert.equal(true,true));
 for(const theme of ['newsprint','console','hum']){
  await page.goto(base+'/?theme='+theme,{waitUntil:'networkidle0'});
  for(const width of [320,390,768,1280,1440,1920]){
   await page.setViewport({width,height:1000});
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
   assert.equal(overflow,false,theme+' page overflow at '+width);
   const boardFits=await page.$eval('#board',e=>e.scrollWidth<=e.clientWidth+1);
   assert.equal(boardFits,true,theme+' board overflow at '+width);
  }
 }
 check('all themes fit 320, 390, 768, 1280, 1440 and 1920px widths',()=>assert.equal(true,true));
 await page.setViewport({width:1440,height:1000});
 await page.click('[data-tile="6E"]');await page.click('#place-button');
 assert.equal(await page.$eval('#buy-area',e=>e.hidden),false);
 assert.equal(await page.$eval('[data-coordinate="6E"]',e=>e.classList.contains('occupied')),true);
 assert.equal(await page.$$eval('.hand-tile',els=>els.length),5);
 for(let i=0;i<3;i++)await page.click('[data-company="tower"][data-quantity="1"]');
 assert.equal(await page.$eval('[data-company="tower"][data-quantity="1"]',e=>e.disabled),true);
 assert.equal(await text('#cart-total'),'$2,100');
 assert.equal(await text('#cash'),'$3,600');
 await page.click('#end-button');assert.match(await text('#action-message'),/尚未确认/);
 await page.click('#buy-button');
 assert.equal(await text('#cash'),'$1,500');assert.match(await text('#portfolio'),/T 5 股/);
 assert.equal(await page.$eval('#announcement',e=>e.hidden),false);
 assert.equal(await page.$eval('[data-company="luxor"][data-quantity="1"]',e=>e.disabled),true);
 check('purchase limits, cash, holdings and unconfirmed-cart guard behave correctly',()=>assert.equal(true,true));
 await page.waitForFunction(()=>document.getElementById('announcement').hidden,{timeout:8000});
 assert.equal(await text('#announcement'),'');
 const stored=await page.evaluate(()=>Object.keys(localStorage));assert.deepEqual(stored,['acquire.theme']);
 check('transaction announcement expires and browser storage contains only the theme',()=>assert.equal(true,true));
 await page.click('#end-button');assert.equal(await text('#turn-step'),'回合末换地块');
 await page.click('#exchange-button');
 assert.equal(await page.$$eval('[data-tile="1D"]',els=>els.length),0);
 assert.equal(await page.$$eval('.hand-tile',els=>els.length),6);
 assert.equal(await text('#turn-step'),'回合已结束');
 check('permanently unplayable tile is exchanged only at turn end; hand returns to six',()=>assert.equal(true,true));
 await page.click('#reset-button');await page.click('[data-tile="6C"]');await page.click('#place-button');
 assert.match(await text('#portfolio'),/C 1 股/);
 const continental=await page.$eval('#market-body tr:last-child',e=>e.textContent);assert.match(continental,/2/);assert.match(continental,/400/);
 check('founding connects independent tiles and grants the founder share',()=>assert.equal(true,true));
 await page.click('#prices-button');
 assert.equal(await page.$$eval('.price-table tbody tr',els=>els.length),9);
 await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.getElementById('detail-dialog').open);await page.waitForFunction(()=>document.activeElement.id==='prices-button');assert.equal(await page.$eval('#detail-dialog',e=>e.open),false);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'prices-button');
 check('price table opens, Escape closes it and restores keyboard focus',()=>assert.equal(true,true));
 await page.reload({waitUntil:'networkidle0'});assert.equal(await text('#announcement'),'');assert.equal(await page.$eval('#announcement',e=>e.hidden),true);
 assert.deepEqual(errors,[]);
 check('reload does not replay announcements; no browser runtime errors',()=>assert.equal(true,true));
 console.log('\n'+checks+' interaction checks passed.');
} finally {if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
