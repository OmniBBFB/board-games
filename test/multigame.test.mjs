import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server/app.mjs';
import {newSetup} from '../server/survive.mjs';

test('one identity owns typed rooms and old Acquire events survive restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'board-games-')),filename=join(dir,'games.sqlite');let app=createApp({filename,requirePresence:false}),base;
 const listen=async()=>{await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port;};
 const request=async(path,body,cookie)=>{const res=await fetch(base+path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};};
 try{
  await listen();const host=await request('/api/register',{username:'shared_host',nickname:'房主',password:'test-password'}),guest=await request('/api/register',{username:'shared_guest',nickname:'朋友',password:'test-password'});const cookie=host.cookie;
  assert.deepEqual((await request('/api/games',null,cookie)).data.games.map(g=>g.id),['acquire','survive','harbor','corleone']);
  const a=await request('/api/rooms',{name:'旧朋友桌'},cookie),b=await request('/api/rooms',{name:'新海岛',gameType:'survive'},cookie);assert.equal(a.data.room.gameType,'acquire');assert.equal(b.data.room.gameType,'survive');const id=b.data.room.id;
  assert.deepEqual((await request('/api/rooms',null,cookie)).data.rooms.map(r=>r.gameType).sort(),['acquire','survive']);assert.equal((await request('/api/rooms?game=acquire',null,cookie)).data.rooms.length,1);assert.equal((await request('/api/rooms?game=survive',null,cookie)).data.rooms.length,1);
  assert.equal((await request('/api/rooms',{name:'无效',gameType:'other'},cookie)).status,400);assert.equal((await request('/api/rooms?game=other',null,cookie)).status,400);
  const join=await request('/api/rooms/'+id+'/join',{},guest.cookie);assert.equal(join.data.room.players.length,2);
  const cmd={commandId:randomUUID(),expectedRevision:join.data.room.revision,command:{type:'start'}},started=await request('/api/rooms/'+id+'/commands',cmd,cookie);assert.equal(started.status,200);assert.equal(started.data.room.phase,'setupExplorers');assert.equal(started.data.room.self.reserve.length,20);
  assert.equal((await request('/api/rooms/'+id+'/commands',cmd,cookie)).data.duplicate,true);assert.equal((await request('/api/rooms/'+id+'/preview',null,cookie)).status,403);assert.equal((await request('/api/rooms/'+id+'/events',null,cookie)).status,404);
  const state=app.store.load(id),before=started.data.room;await app.close();app=createApp({filename,requirePresence:false});await listen();assert.deepEqual(app.store.load(id),state);const restored=(await request('/api/rooms/'+id,null,cookie)).data.room;assert.deepEqual(restored,before);assert.equal((await request('/api/me',null,cookie)).data.user.id,host.data.user.id);
  const legacy='ABC234';app.store.append(legacy,0,randomUUID(),host.data.user.id,'legacy-create',[{type:'RoomCreated',payload:{name:'历史 Acquire',host:host.data.user}}],{create:true});assert.equal((await request('/api/rooms/'+legacy,null,cookie)).data.room.gameType,'acquire');
  for(const path of ['/','/acquire','/survive','/harbor','/corleone'])assert.equal((await fetch(base+path)).status,200);
  assert.match((await fetch(base+'/island/geometry.js')).headers.get('content-type'),/javascript/);
  assert.equal((await fetch(base+'/harbor/board.webp')).headers.get('content-type'),'image/webp');
 }finally{await app.close();await rm(dir,{recursive:true,force:true});}
});

test('a pending hidden-card attack persists across restart and only its respondent may resolve it',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'island-response-')),filename=join(dir,'game.sqlite');let app=createApp({filename,requirePresence:false}),base;
 const listen=async()=>{await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port;};
 const request=async(path,body,cookie)=>{const response=await fetch(base+path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};};
 try{
  await listen();const host=await request('/api/register',{username:'attack_host',nickname:'房主',password:'test-password'}),guest=await request('/api/register',{username:'attack_guest',nickname:'朋友',password:'test-password'});const created=await request('/api/rooms',{name:'响应恢复测试',gameType:'survive'},host.cookie),id=created.data.room.id;await request('/api/rooms/'+id+'/join',{},guest.cookie);
  const state=app.store.load(id),setup=newSetup(state),victim=setup.explorers.find(p=>p.owner===guest.data.user.id),shark=setup.creatures.find(c=>c.kind==='shark');setup.explorers.forEach(p=>{p.status='active';p.cell='D5';});victim.cell='A7';shark.cell='A6';
  const facts=[{type:'IslandGameStarted',payload:{...setup,first:0}},{type:'IslandAbilityGained',payload:{owner:guest.data.user.id,card:{id:'secret-dolphin',kind:'dolphin'}}},{type:'IslandDieRolled',payload:{kind:'shark',resume:'endTurn'}},{type:'IslandPhaseChanged',payload:{phase:'creature'}}];app.store.append(id,state.revision,randomUUID(),host.data.user.id,'fixture',facts);
  const revision=app.store.load(id).revision,move=await request('/api/rooms/'+id+'/commands',{commandId:randomUUID(),expectedRevision:revision,command:{type:'moveCreature',pieceId:shark.id,to:'A7'}},host.cookie);assert.equal(move.status,200);assert.equal(move.data.room.phase,'response');assert.equal(move.data.room.actingPlayerId,guest.data.user.id);assert.equal(JSON.stringify(move.data.room).includes('secret-dolphin'),false);
  const pending=app.store.load(id);await app.close();app=createApp({filename,requirePresence:false});await listen();assert.deepEqual(app.store.load(id),pending);
  const command={commandId:randomUUID(),expectedRevision:pending.revision,command:{type:'respond'}};assert.equal((await request('/api/rooms/'+id+'/commands',command,host.cookie)).status,400);const response=await request('/api/rooms/'+id+'/commands',command,guest.cookie);assert.equal(response.status,200);assert.equal(response.data.room.explorers.find(p=>p.id===victim.id).status,'eliminated');assert.equal((await request('/api/rooms/'+id+'/commands',command,guest.cookie)).data.duplicate,true);
 }finally{await app.close();await rm(dir,{recursive:true,force:true});}
});

test('Corleone starts with the temporary business deck and survives reload', async () => {
  const dir = await mkdtemp(join(tmpdir(),'corleone-room-'));
  const filename = join(dir,'rooms.sqlite');
  let app = createApp({filename,requirePresence:false});
  async function listen() { await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve)); }
  async function request(path, body, cookie) {
    const result = await fetch('http://127.0.0.1:'+app.server.address().port+'/api'+path,{
      method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},
      body:body?JSON.stringify(body):undefined,
    });
    return {status:result.status,data:await result.json(),cookie:result.headers.get('set-cookie')?.split(';')[0]};
  }
  try {
    await listen();
    const host = await request('/register',{username:'corleone_host',nickname:'房主',password:'test-password'});
    const guest = await request('/register',{username:'corleone_seat',nickname:'朋友',password:'test-password'});
    const created = await request('/rooms',{gameType:'corleone',name:'纽约'},host.cookie);
    const url = '/rooms/'+created.data.room.id;
    const joined = await request(url+'/join',{},guest.cookie);
    assert.equal(joined.data.room.players.length,2);
    const start = await request(url+'/commands',{commandId:randomUUID(),expectedRevision:2,command:{type:'start'}},host.cookie);
    assert.equal(start.status,200);
    assert.equal(start.data.room.phase,'familyBusiness');
    const before = await request(url,null,host.cookie);
    await app.close(); app = createApp({filename,requirePresence:false}); await listen();
    assert.deepEqual((await request(url,null,host.cookie)).data,before.data);
  } finally { await app.close(); await rm(dir,{recursive:true,force:true}); }
});
