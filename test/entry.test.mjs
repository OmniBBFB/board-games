import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
test('one-field entry code gates APIs, keeps player authentication and survives restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'acquire-entry-')),filename=join(dir,'entry.sqlite');let app=createApp({filename,entryCode:'acquire'});
 const listen=async()=>{await new Promise(r=>app.server.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+app.server.address().port;};
 try{
  let base=await listen();
  let r=await fetch(base+'/?room=ABC234',{redirect:'manual'});assert.equal(r.status,302);assert.equal(r.headers.get('www-authenticate'),null);assert.equal(r.headers.get('location'),'/entry?next=%2F%3Froom%3DABC234');
  r=await fetch(base+'/entry');const html=await r.text();assert.equal((html.match(/<input /g)||[]).length,1);assert.match(html,/name="code"/);
  assert.equal((await fetch(base+'/entry.js')).status,200);assert.equal((await fetch(base+'/styles.css')).status,200);
  r=await fetch(base+'/api/me');assert.equal(r.status,401);assert.equal((await r.json()).code,'ENTRY_REQUIRED');
  r=await fetch(base+'/api/entry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'incorrect'})});assert.equal(r.status,401);assert.equal(r.headers.get('set-cookie'),null);assert.equal(r.headers.get('www-authenticate'),null);
  r=await fetch(base+'/api/entry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'acquire',next:'/?room=ABC234'})});assert.equal(r.status,200);assert.equal((await r.json()).next,'/?room=ABC234');const cookie=r.headers.get('set-cookie').split(';')[0];assert.match(r.headers.get('set-cookie'),/HttpOnly/);assert.ok(!cookie.includes('acquire=acquire'));
  assert.equal((await fetch(base+'/',{headers:{Cookie:cookie}})).status,200);
  r=await fetch(base+'/api/me',{headers:{Cookie:cookie}});assert.equal(r.status,401);assert.equal((await r.json()).code,undefined);
  r=await fetch(base+'/api/register',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify({username:'entry_player',nickname:'朋友',password:'test-password'})});assert.equal(r.status,200);
  const playerCookie=r.headers.get('set-cookie').split(';')[0];r=await fetch(base+'/api/me',{headers:{Cookie:playerCookie}});assert.equal((await r.json()).code,'ENTRY_REQUIRED');
  r=await fetch(base+'/api/me',{headers:{Cookie:cookie+'; '+playerCookie}});assert.equal((await r.json()).user.username,'entry_player');
  r=await fetch(base+'/api/entry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'acquire',next:'//untrusted.example'})});assert.equal((await r.json()).next,'/');
  r=await fetch(base+'/entry?next=%2F%3Froom%3DABC234',{method:'POST',redirect:'manual',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'code=acquire'});assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/?room=ABC234');
  await app.close();app=createApp({filename,entryCode:'acquire'});base=await listen();assert.equal((await fetch(base+'/',{headers:{Cookie:cookie}})).status,200);
  await app.close();app=createApp({filename,entryCode:'changed'});base=await listen();assert.equal((await fetch(base+'/',{redirect:'manual',headers:{Cookie:cookie}})).status,302);
 }finally{await app.close();await rm(dir,{recursive:true,force:true});}
});
