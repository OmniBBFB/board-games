import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
import {digest} from '../server/store.mjs';

const browserKey = () => randomBytes(32).toString('hex');

async function fixture(test, options={}) {
  const dir=await mkdtemp(join(tmpdir(),'friends-invite-'));
  const filename=join(dir,'test.sqlite');
  let app,base;
  async function restart(settings=options) {
    if(app)await app.close();
    app=createApp({filename,requirePresence:false,...settings});
    await new Promise((resolve,reject)=>{
      app.server.once('error',reject);
      app.server.listen(0,'127.0.0.1',resolve);
    });
    base='http://127.0.0.1:'+app.server.address().port;
  }
  test.after(async()=>{if(app)await app.close();await rm(dir,{recursive:true,force:true});});
  await restart();
  async function request(path,{body,cookie,headers={}}={}) {
    const response=await fetch(base+path,{method:body?'POST':'GET',redirect:'manual',headers:{
      ...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...headers,
    },body:body?JSON.stringify(body):undefined});
    const data=response.headers.get('content-type')?.includes('json')?await response.json():null;
    const cookies=response.headers.getSetCookie();
    return {status:response.status,data,cookies,cookie:cookies.map(item=>item.split(';')[0]).join('; '),location:response.headers.get('location')};
  }
  return {get store(){return app.store;},restart,request};
}
const send=(request,path,body,cookie)=>request(path,{body,cookie});
const inspect=(request,token,cookie,proof)=>send(request,'/api/invite/inspect',{token,browserKey:proof},cookie);
const redeem=(request,token,fields={},cookie)=>send(request,'/api/invite/redeem',{token,...fields},cookie);

test('personal recovery is one-time, keeps the original account and survives migration',async t=>{
  const site=await fixture(t,{inviteOnly:false,entryCode:''});
  const {request}=site;
  const credentials={username:'legacy_player',nickname:'老朋友',password:'test-password'};
  const prior=await send(request,'/api/register',credentials);
  const table=await send(request,'/api/rooms',{name:'去年的牌桌',gameType:'acquire'},prior.cookie);
  const id=table.data.room.id;
  const stale=site.store.issuePersonalLink('legacy_player');
  const token=site.store.issuePersonalLink('legacy_player');
  assert.equal(site.store.db.prepare('SELECT token_hash FROM access_links').get().token_hash,digest(token));
  await site.restart({inviteOnly:true,entryCode:'legacy-code'});
  assert.equal((await request('/?room='+id)).location,'/invite?next=%2F%3Froom%3D'+id);
  assert.equal((await request('/api/me',{cookie:prior.cookie})).data.user.id,prior.data.user.id);
  assert.equal((await send(request,'/api/entry',{code:'legacy-code'})).data.code,'INVITE_REQUIRED');
  assert.equal((await send(request,'/api/login',credentials,prior.cookie)).data.code,'INVITE_REQUIRED');
  assert.equal((await inspect(request,stale)).status,410);
  assert.equal((await request('/invite')).status,200);
  assert.deepEqual((await inspect(request,token)).data,{nickname:'老朋友',needsNickname:false});
  const foreign=await request('/api/invite/redeem',{body:{token},headers:{Origin:'https://unrelated.example'}});
  assert.equal(foreign.status,403);
  const attempts=await Promise.all([
    redeem(request,token,{next:'/?room='+id}),
    redeem(request,token,{next:'/?room='+id}),
  ]);
  assert.deepEqual(attempts.map(item=>item.status).sort(),[200,410]);
  const recovered=attempts.find(item=>item.status===200);
  assert.equal(recovered.data.next,'/?room='+id);
  assert.match(recovered.cookies[0],/HttpOnly; SameSite=Lax/);
  assert.equal((await request('/api/me',{cookie:recovered.cookie})).data.user.id,prior.data.user.id);
  assert.equal((await request('/api/rooms',{cookie:recovered.cookie})).data.rooms[0].id,id);
});

test('a room share seats guests or returning members atomically and respects capacity',async t=>{
  const site=await fixture(t,{inviteOnly:true});
  const {request}=site;
  const host=await redeem(request,site.store.issuePersonalLink(null),{nickname:'房主',next:'//unrelated.example'});
  assert.equal(host.data.next,'/');
  const roomResponse=await send(request,'/api/rooms',{name:'海岛朋友房',gameType:'survive'},host.cookie);
  const id=roomResponse.data.room.id,path='/api/rooms/'+id;
  const outsider=await redeem(request,site.store.issuePersonalLink(null),{nickname:'另一桌的人'});
  assert.equal((await send(request,path+'/invite',{},outsider.cookie)).status,403);
  const issued=await send(request,path+'/invite',{},host.cookie);
  assert.match(issued.data.path,/^\/invite#[0-9a-f]{64}$/);
  const token=issued.data.path.split('#')[1];
  const proof=browserKey();
  assert.deepEqual((await inspect(request,token,null,proof)).data,{roomName:'海岛朋友房',needsNickname:true});
  assert.equal((await redeem(request,token,{browserKey:proof,nickname:'\u0000'})).status,400);
  assert.equal(site.store.load(id).players.length,1);
  const retries=await Promise.all([
    redeem(request,token,{browserKey:proof,nickname:'新朋友'}),
    redeem(request,token,{browserKey:proof,nickname:'新朋友'}),
  ]);
  for(const guest of retries){
    assert.equal(guest.status,200);
    assert.equal(guest.data.next,'/survive?room='+id);
  }
  const returning=(await request('/api/me',{cookie:retries[0].cookie})).data.user;
  assert.equal((await request('/api/me',{cookie:retries[1].cookie})).data.user.id,returning.id);
  assert.equal(site.store.load(id).players.length,2);
  assert.equal((await redeem(request,token,{},outsider.cookie)).status,200);
  const guest=await redeem(request,token,{browserKey:browserKey()});
  assert.match((await request('/api/me',{cookie:guest.cookie})).data.user.nickname,/^访客 [0-9]{4}$/);
  assert.equal((await redeem(request,token,{browserKey:browserKey(),nickname:'第五位'})).status,200);
  assert.equal(site.store.load(id).players.length,5);
  assert.equal((await redeem(request,token,{browserKey:browserKey(),nickname:'满员'})).status,409);
  assert.equal((await inspect(request,token,null,proof)).data.needsNickname,false);
  assert.equal((await redeem(request,token,{browserKey:proof})).status,200);

  assert.equal((await send(request,path+'/commands',{commandId:randomUUID(),expectedRevision:site.store.load(id).revision,command:{type:'start'}},host.cookie)).status,200);
  assert.equal((await send(request,path+'/invite',{},host.cookie)).status,409);
  assert.equal((await redeem(request,token,{},retries[0].cookie)).status,200);
  assert.equal((await redeem(request,token,{browserKey:browserKey(),nickname:'晚到的人'})).status,409);
  assert.equal(site.store.load(id).players.length,5);
});

test('a guest room link passes the old gate and expired links cannot issue a session',async t=>{
  const site=await fixture(t,{entryCode:'old-gate',inviteOnly:false});
  const {request}=site;
  const expired=site.store.issuePersonalLink(null);
  site.store.db.prepare('UPDATE access_links SET expires_at=0 WHERE token_hash=?').run(digest(expired));
  assert.equal((await redeem(request,expired,{nickname:'已过期'})).status,410);
  const host=await redeem(request,site.store.issuePersonalLink(null),{nickname:'房主'});
  assert.equal(host.cookies.length,2);
  assert.equal((await request('/api/me',{cookie:host.cookie})).data.user.nickname,'房主');
  const created=await send(request,'/api/rooms',{name:'海岛',gameType:'survive'},host.cookie);
  const issued=await send(request,'/api/rooms/'+created.data.room.id+'/invite',{},host.cookie);
  const guest=await redeem(request,issued.data.path.split('#')[1],{browserKey:browserKey()});
  assert.equal(guest.data.next,'/survive?room='+created.data.room.id);
  assert.equal((await request('/api/me',{cookie:guest.cookie})).status,200);
});
