import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server/app.mjs';
async function listen(app){await new Promise(r=>app.server.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+app.server.address().port;}
function client(base){let cookie='';return {get cookie(){return cookie;},set cookie(c){cookie=c;},async request(path,{method='GET',body,headers={}}={}){const response=await fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...headers},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];return {status:response.status,data:await response.json()};}};}
async function stream(base,id,cookie){
 const controller=new AbortController(),response=await fetch(base+'/api/rooms/'+id+'/stream',{headers:{Cookie:cookie},signal:controller.signal});assert.equal(response.status,200);const reader=response.body.getReader(),events=[];let buffer='';
 const pump=(async()=>{try{for(;;){const {value,done}=await reader.read();if(done)break;buffer+=new TextDecoder().decode(value);let end;while((end=buffer.indexOf('\n\n'))>=0){const chunk=buffer.slice(0,end);buffer=buffer.slice(end+2);if(chunk.startsWith(':'))continue;const type=chunk.match(/^event: (.+)$/m)?.[1],data=chunk.match(/^data: (.+)$/m)?.[1];if(type&&data)events.push({type,data:JSON.parse(data)});}}}catch(e){if(e.name!=='AbortError')throw e;}})();
 async function wait(predicate){const deadline=Date.now()+4000;while(Date.now()<deadline){const found=events.find(predicate);if(found)return found;await new Promise(r=>setTimeout(r,10));}throw Error('SSE condition timed out');}
 await wait(e=>e.type==='view');return {events,wait,async close(){controller.abort();await pump;}};
}
test('accounts, realtime rooms, private views, stale/duplicate commands, disconnect and durable restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'acquire-test-')),filename=join(dir,'game.sqlite');let app=createApp({filename}),connections=[];
 try{
  let base=await listen(app);let clients=Array.from({length:3},()=>client(base));const users=[];
  for(let i=0;i<3;i++){const r=await clients[i].request('/api/register',{method:'POST',body:{username:'player'+i,password:'a-long-test-password',nickname:'朋友'+i}});assert.equal(r.status,200);assert.equal(r.data.user.password,undefined);users.push(r.data.user);}
  const duplicate=await clients[0].request('/api/register',{method:'POST',body:{username:'player0',password:'a-long-test-password',nickname:'重复'}});assert.equal(duplicate.status,409);
  const anonymous=client(base);assert.equal((await anonymous.request('/api/rooms')).status,401);
  assert.equal((await anonymous.request('/api/login',{method:'POST',body:{username:'player0',password:'bad-password'}})).status,401);
  assert.equal((await clients[0].request('/api/rooms',{method:'POST',body:{name:'无效模式',mode:'other'}})).status,400);
  const create=await clients[0].request('/api/rooms',{method:'POST',body:{name:'真实朋友桌',mode:'tycoon'}});assert.equal(create.data.room.mode,'tycoon');assert.equal(create.status,201);const id=create.data.room.id;
  for(let i=1;i<3;i++)assert.equal((await clients[i].request('/api/rooms/'+id+'/join',{method:'POST',body:{}})).status,200);
  for(let i=0;i<3;i++)connections.push(await stream(base,id,clients[i].cookie));
  await connections[0].wait(e=>e.type==='view'&&e.data.players.every(p=>p.online));
  const submit=async(i,command,revision,commandId=randomUUID())=>clients[i].request('/api/rooms/'+id+'/commands',{method:'POST',body:{commandId,expectedRevision:revision,command}});
  let lobby=(await clients[0].request('/api/rooms/'+id)).data.room;
  assert.equal((await submit(1,{type:'setMode',mode:'classic'},lobby.revision)).status,400);
  assert.equal((await submit(0,{type:'setMode',mode:'other'},lobby.revision)).status,400);
  let changed=await submit(0,{type:'setMode',mode:'classic'},lobby.revision);assert.equal(changed.data.room.mode,'classic');
  await connections[1].wait(e=>e.type==='view'&&e.data.mode==='classic');
  changed=await submit(0,{type:'setMode',mode:'tycoon'},changed.data.room.revision);assert.equal(changed.data.room.mode,'tycoon');
  lobby=changed.data.room;assert.equal((await clients[0].request('/api/rooms')).data.rooms[0].mode,'tycoon');
  assert.equal((await submit(1,{type:'start'},lobby.revision)).status,400);
  const started=await submit(0,{type:'start'},lobby.revision);assert.equal(started.status,200);assert.equal(started.data.room.mode,'tycoon');assert.equal(started.data.room.initialTiles.length,3);assert.equal((await submit(0,{type:'setMode',mode:'classic'},started.data.room.revision)).status,400);
  const views=[];for(const c of clients)views.push((await c.request('/api/rooms/'+id)).data.room);
  for(const v of views){assert.equal(v.self.cash,6000);assert.equal(v.self.hand.length,6);assert.equal(v.deck,undefined);assert.ok(v.players.every(p=>!('hand'in p)&&!('cash'in p)&&!('stocks'in p)));}
  const actor=users.findIndex(u=>u.id===views[0].actingPlayerId),other=(actor+1)%3,selected=views[actor].self.legalTiles.find(t=>!['permanent','temporary'].includes(t.type)).tile,commandId=randomUUID();
  assert.equal((await submit(other,{type:'place',tile:selected},views[0].revision)).status,400);
  const placed=await submit(actor,{type:'place',tile:selected,playerId:users[other].id},views[0].revision,commandId);assert.equal(placed.status,200);
  const eventCount=app.store.readEvents(id).length;
  const repeat=await submit(actor,{type:'place',tile:selected,playerId:users[other].id},views[0].revision,commandId);assert.equal(repeat.status,200);assert.equal(repeat.data.duplicate,true);assert.equal(app.store.readEvents(id).length,eventCount);
  assert.equal((await submit(actor,{type:'place',tile:'12I'},views[0].revision,commandId)).status,409);
  assert.equal((await submit(actor,{type:'endTurn'},views[0].revision)).status,409);
  const privatePreview=await clients[other].request('/api/rooms/'+id+'/preview?tile='+selected);assert.equal(privatePreview.status,400);
  assert.equal((await clients[0].request('/api/rooms/'+id+'/events')).status,404);
  const countBeforeDisconnect=app.store.readEvents(id).length;await connections[other].close();
  await connections[actor].wait(e=>e.type==='view'&&e.data.paused===true);
  const paused=(await clients[actor].request('/api/rooms/'+id)).data.room;assert.equal(paused.paused,true);
  assert.equal((await submit(actor,{type:'endTurn'},paused.revision)).status,409);assert.equal(app.store.readEvents(id).length,countBeforeDisconnect);
  connections[other]=await stream(base,id,clients[other].cookie);const reconnected=(await clients[actor].request('/api/rooms/'+id)).data.room;assert.equal(reconnected.paused,false);
  assert.equal(connections[other].events.some(e=>e.type==='announcement'),false);
  let v=reconnected;if(v.phase==='found'){const r=await submit(actor,{type:'found',company:v.choices[0]},v.revision);assert.equal(r.status,200);v=r.data.room;}
  if(v.phase==='buy'&&v.companies.some(c=>c.size)){
    const c=v.companies.find(c=>c.size),r=await submit(actor,{type:'buy',stocks:{[c.id]:1}},v.revision);assert.equal(r.status,200);v=r.data.room;
    await connections[other].wait(e=>e.type==='announcement'&&e.data.text.includes('买入'));
    const snapshot=(await clients[other].request('/api/rooms/'+id)).data.room;assert.equal(snapshot.announcements,undefined);assert.equal(snapshot.events,undefined);
  }
  const persisted=app.store.load(id),cookies=clients.map(c=>c.cookie);
  for(const c of connections)await c.close();connections=[];await app.close();app=createApp({filename});base=await listen(app);clients=cookies.map(cookie=>{const c=client(base);c.cookie=cookie;return c;});
  assert.deepEqual(app.store.load(id),persisted);
  const after=(await clients[actor].request('/api/rooms/'+id));assert.equal(after.status,200);assert.equal(after.data.room.revision,persisted.revision);assert.equal(after.data.room.paused,true);
  assert.equal((await clients[actor].request('/api/me')).data.user.id,users[actor].id);
  assert.equal((await clients[actor].request('/api/rooms/'+id+'/commands',{method:'POST',headers:{Origin:'https://untrusted.example'},body:{commandId:randomUUID(),expectedRevision:persisted.revision,command:{type:'endTurn'}}})).status,403);
  assert.equal((await clients[actor].request('/api/logout',{method:'POST',body:{}})).status,200);assert.equal((await clients[actor].request('/api/me')).status,401);
  assert.notEqual(app.store.db.prepare('SELECT password_hash FROM users LIMIT 1').get().password_hash,'a-long-test-password');
 }finally{for(const c of connections)await c.close();await app.close();await rm(dir,{recursive:true,force:true});}
});
