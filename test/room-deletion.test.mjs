import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
import {applyEvent,decide,project,replay} from '../server/game.mjs';
const created={type:'RoomCreated',payload:{name:'待删除牌桌',host:{id:'host',nickname:'房主'}}};
test('only the host may delete a lobby, playing or finished room and deletion replays',()=>{
 for(const status of ['lobby','playing','finished']){
  const s=replay([created,{type:'PlayerJoined',payload:{player:{id:'guest',nickname:'朋友'}}}]);s.status=status;
  assert.throws(()=>decide(s,'guest',{type:'deleteRoom'}),e=>e.status===403);
  const events=decide(s,'host',{type:'deleteRoom'});assert.equal(events.length,1);assert.equal(events[0].type,'RoomDeleted');
  const result=events.reduce(applyEvent,structuredClone(s));assert.equal(result.status,'deleted');assert.throws(()=>project(result,'host'),e=>e.status===410);
  assert.equal(replay([created,...events]).status,'deleted');assert.throws(()=>decide(result,'host',{type:'start'}),/删除/);
 }
});
async function listen(app){await new Promise(r=>app.server.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+app.server.address().port;}
async function stream(base,id,cookie){
 const controller=new AbortController(),response=await fetch(base+'/api/rooms/'+id+'/stream',{headers:{Cookie:cookie},signal:controller.signal});assert.equal(response.status,200);const reader=response.body.getReader(),events=[];let buffer='';
 const pump=(async()=>{try{for(;;){const {value,done}=await reader.read();if(done)return;buffer+=new TextDecoder().decode(value);let end;while((end=buffer.indexOf('\n\n'))>=0){const chunk=buffer.slice(0,end);buffer=buffer.slice(end+2);const type=chunk.match(/^event: (.+)$/m)?.[1],data=chunk.match(/^data: (.+)$/m)?.[1];if(type&&data)events.push({type,data:JSON.parse(data)});}}}catch(e){if(e.name!=='AbortError')throw e;}})();
 async function wait(predicate){for(let i=0;i<200;i++){const found=events.find(predicate);if(found)return found;await new Promise(r=>setTimeout(r,10));}throw Error('SSE timed out');}
 await wait(e=>e.type==='view');return {events,wait,async close(){controller.abort();await pump;}};
}
test('host can delete a disconnected game; guests cannot; SSE, idempotency and restart preserve deletion',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'acquire-delete-')),filename=join(dir,'data.sqlite');let app=createApp({filename}),connections=[];
 try{
  let base=await listen(app);const cookies=[];
  async function request(i,path,body){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookies[i]?{Cookie:cookies[i]}:{})},body:body?JSON.stringify(body):undefined});if(r.headers.get('set-cookie'))cookies[i]=r.headers.get('set-cookie').split(';')[0];return {status:r.status,data:await r.json()};}
  for(let i=0;i<3;i++)assert.equal((await request(i,'/api/register',{username:'delete_'+i,password:'test-delete-password',nickname:'朋友'+i})).status,200);
  const room=(await request(0,'/api/rooms',{name:'删除测试',mode:'tycoon'})).data.room,id=room.id;
  for(let i=1;i<3;i++)await request(i,'/api/rooms/'+id+'/join',{});
  for(let i=0;i<3;i++)connections.push(await stream(base,id,cookies[i]));
  const submit=(i,command,expectedRevision,commandId=randomUUID())=>request(i,'/api/rooms/'+id+'/commands',{command,expectedRevision,commandId});
  const lobby=(await request(0,'/api/rooms/'+id)).data.room,started=await submit(0,{type:'start'},lobby.revision);assert.equal(started.status,200);
  await connections[2].close();await connections[0].wait(e=>e.type==='view'&&e.data.paused);
  const revision=app.store.load(id).revision,count=app.store.readEvents(id).length;
  assert.equal((await submit(1,{type:'deleteRoom'},revision)).status,403);assert.equal(app.store.readEvents(id).length,count);
  assert.equal((await submit(0,{type:'deleteRoom'},revision-1)).status,409);
  const commandId=randomUUID(),removed=await submit(0,{type:'deleteRoom'},revision,commandId);assert.equal(removed.status,200);assert.deepEqual(removed.data,{deleted:true});
  const event=await connections[1].wait(e=>e.type==='deleted');assert.deepEqual(event.data,{roomId:id});
  assert.equal(app.store.readEvents(id).length,count+1);assert.equal(app.store.load(id).status,'deleted');
  const duplicate=await submit(0,{type:'deleteRoom'},revision,commandId);assert.equal(duplicate.status,200);assert.equal(duplicate.data.duplicate,true);assert.equal(app.store.readEvents(id).length,count+1);
  assert.equal((await request(0,'/api/rooms/'+id)).status,410);assert.equal((await request(1,'/api/rooms/'+id+'/join',{})).status,410);
  for(let i=0;i<3;i++)assert.deepEqual((await request(i,'/api/rooms')).data.rooms,[]);
  for(const connection of connections)await connection.close();connections=[];await app.close();app=createApp({filename});base=await listen(app);
  assert.equal((await request(0,'/api/rooms/'+id)).status,410);assert.deepEqual((await request(1,'/api/rooms')).data.rooms,[]);assert.equal(app.store.readEvents(id).length,count+1);
 }finally{for(const connection of connections)await connection.close();await app.close();await rm(dir,{recursive:true,force:true});}
});
