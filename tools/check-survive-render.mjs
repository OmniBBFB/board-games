import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile),out=resolve('artifacts/survive'),skill=process.env.HALLMARK_SKILL||'/home/csc/.agents/skills/hallmark',snapshots=[];
for(const name of ['login-desktop','games-desktop','lobby-desktop','setup-desktop','game-desktop','response-desktop','results-desktop']){
 const source=join(out,name+'.html');if(!existsSync(source)){if(name==='response-desktop')continue;throw Error('Run npm run test:survive first; missing '+source);}
 const html=(await readFile(source,'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
  .replace(/href="\/?island\/theme\.css"/g,'href="../../public/island/theme.css"')
  .replace(/src="\/?harbor\/board\.webp"/g,'src="../../public/harbor/board.webp"');
 const path=join(out,'review-'+name+'.html');await writeFile(path,html);snapshots.push(path);
}
let browser;
try{
 const chrome=[process.env.CHROME_PATH,'/usr/bin/google-chrome','/usr/bin/chromium'].find(path=>path&&existsSync(path));assert.ok(chrome);browser=await puppeteer.launch({executablePath:chrome,headless:true});
 const page=await browser.newPage();await page.setViewport({width:1440,height:1000});await page.goto(pathToFileURL(join(out,'review-game-desktop.html')).href,{waitUntil:'networkidle0'});
 const rows=await page.$$eval('#island-board > .hex',items=>Array.from({length:13},(_,row)=>items.filter(item=>item.dataset.cell[0]===String.fromCharCode(65+row)).length));
 assert.deepEqual(rows,[7,10,11,10,11,10,11,10,11,10,11,10,7]);assert.equal(await page.$$eval('#island-board > .shore',items=>items.length),4);
 console.log('PASS rendered board has exactly 129 hexes in the thirteen printed rows, plus four separate shores');
 const figures=await page.$$eval('#island-board .piece-icon,#island-board .terrain-icon',items=>items.map(item=>item.getBoundingClientRect().toJSON()));assert.ok(figures.length>0);assert.ok(figures.every(box=>box.width>0&&box.width<70&&box.height>0&&box.height<70),'An icon escaped its hex');
 for(const width of [320,390,800,1280,1920]){await page.setViewport({width,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Horizontal page overflow at '+width);}
 console.log('PASS board glyphs fit their hexes and page fits 320/390/800/1280/1920 widths');
}finally{if(browser)await browser.close();}
let report;
if(!existsSync(join(skill,'scripts/sloplint.mjs'))){console.log('SKIP Hallmark review: skill is unavailable in this environment; geometry and responsive checks above passed.');process.exit(0);}
try{const result=await run(process.execPath,[join(skill,'scripts/sloplint.mjs'),...snapshots,'public/island/theme.css','public/portal.html','public/survive.html','--scope','app','--genre','playful','--render','--json'],{maxBuffer:4*1024*1024});report=result.stdout;}
catch(error){report=error.stdout||String(error);await writeFile(join(out,'hallmark.json'),report);console.error(report);throw new Error('Hallmark findings remain; see artifacts/survive/hallmark.json');}
finally{if(existsSync('public/.hallmark'))await rename('public/.hallmark',join(out,'hallmark-generated-'+Date.now()));}
await writeFile(join(out,'hallmark.json'),report);console.log(report.trim());
