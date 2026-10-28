import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
import {randomInt,randomUUID} from 'node:crypto';
import {openStore,digest} from './store.mjs';
import {GameError,decide,project,preview,applyEvent} from './game.mjs';
const base=fileURLToPath(new URL('../',import.meta.url));
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png'};
const cookieToken=req=>{const value=req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith('acquire_session='));return value?.slice('acquire_session='.length);};
const clean=u=>({id:u.id,username:u.username,nickname:u.nickname});
export function createApp({filename=resolve(base,'data/acquire.sqlite'),publicUrl=process.env.PUBLIC_URL||'',secureCookies=publicUrl.startsWith('https:'),requirePresence=true}={}){
  const store=openStore(filename),streams=new Map(),limits=new Map();
  const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
  function allStreams(){return [...streams.values()].flatMap(set=>[...set]);}
  const online=(id,userId)=>[...(streams.get(id)||[])].some(c=>c.userId===userId);
  function view(id,userId){const s=store.load(id),v=project(s,userId);v.id=id;v.players=v.players.map(p=>({...p,online:online(id,p.id)}));v.paused=s.status==='playing'&&requirePresence&&v.players.some(p=>!p.online);return v;}
  const send=(connection,event,data)=>connection.res.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n');
  function broadcast(id,events=[]){
    for(const c of streams.get(id)||[])send(c,'view',view(id,c.userId));
    const s=store.load(id),name=id=>s.players.find(p=>p.id===id)?.nickname||'玩家',company=id=>project(s,s.hostId).companies.find(c=>c.id===id)?.name||id;
    for(const event of events){const d=event.payload;let text;
      if(event.type==='StocksPurchased')text=name(d.playerId)+' 买入 '+d.items.map(i=>company(i.company)+' '+i.count+' 股').join('、')+'，支付 $'+d.total.toLocaleString('en-US')+'。';
      if(event.type==='SharesDisposed'&&(d.sell||d.trade))text=name(d.playerId)+' 处置 '+company(d.company)+'：'+(d.sell?'出售 '+d.sell+' 股，收入 $'+(d.sell*d.unitPrice).toLocaleString('en-US')+'。':'')+(d.trade?'换入 '+d.trade+' 股 '+company(d.survivor)+'。':'');
      if(event.type==='AcquisitionStarted'&&d.bonuses.length)text=company(d.company)+' 股东奖金：'+d.bonuses.map(b=>name(b.playerId)+' $'+b.amount.toLocaleString('en-US')).join('，')+'。';
      if(text)for(const c of streams.get(id)||[])send(c,'announcement',{text,expiresAt:Date.now()+6000});
    }
  }
  function throttle(req){const key=req.socket.remoteAddress||'local',now=Date.now(),entry=limits.get(key);if(!entry||now>entry.until){limits.set(key,{until:now+600000,count:1});return;}entry.count++;if(entry.count>40)throw new GameError('尝试次数过多，请稍后重试。',429);}
  async function body(req){
    if(!req.headers['content-type']?.startsWith('application/json'))throw new GameError('请求需要使用 JSON 格式。',415);
    if(req.headers.origin){const allowed=publicUrl?new URL(publicUrl).origin:'http://'+req.headers.host;if(req.headers.origin!==allowed)throw new GameError('请求来源不匹配。',403);}
    let data='',length=0;for await(const chunk of req){length+=chunk.length;if(length>8192)throw new GameError('请求内容过长。',413);data+=chunk;}
    try{const value=JSON.parse(data);if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{throw new GameError('请求内容无效。');}
  }
  function setSession(res,userId){const token=store.session(userId);res.setHeader('Set-Cookie','acquire_session='+token+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000'+(secureCookies?'; Secure':''));}
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost'),parts=url.pathname.split('/').filter(Boolean);
      if(url.pathname==='/healthz'){store.db.prepare('SELECT 1').get();json(res,200,{ok:true});return;}
      if(parts[0]!=='api'){
        if(!['GET','HEAD'].includes(req.method))throw new GameError('不支持的请求方式。',405);
        if(url.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
        let directory=resolve(base,'public'),path=decodeURIComponent(url.pathname);
        if(path.startsWith('/demo/')){directory=resolve(base,'demo');path=path.slice(5);}
        else if(path==='/styles.css'||path.startsWith('/themes/'))directory=resolve(base,'demo');
        const filename=resolve(directory,'.'+(path==='/'?'/index.html':path));
        if(!filename.startsWith(directory+sep)||!MIME[extname(filename)])throw new GameError('找不到这个页面。',404);
        let data;try{data=await readFile(filename);}catch{throw new GameError('找不到这个页面。',404);}
        res.writeHead(200,{'Content-Type':MIME[extname(filename)],'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});res.end(req.method==='HEAD'?undefined:data);return;
      }
      if(req.method==='POST'&&['register','login'].includes(parts[1])&&parts.length===2){
        throttle(req);const values=await body(req),user=parts[1]==='register'?await store.register(values):await store.authenticate(values);setSession(res,user.id);json(res,200,{user});return;
      }
      const user=store.userForToken(cookieToken(req));if(!user)throw new GameError('请先登录你的身份。',401);
      if(parts[1]==='me'&&parts.length===2&&req.method==='GET'){json(res,200,{user:clean(user)});return;}
      if(parts[1]==='logout'&&req.method==='POST'){await body(req);store.revoke(cookieToken(req));res.setHeader('Set-Cookie','acquire_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'+(secureCookies?'; Secure':''));for(const c of allStreams())if(c.sessionHash===user.sessionHash)c.res.end();json(res,200,{ok:true});return;}
      if(parts[1]!=='rooms')throw new GameError('找不到这个接口。',404);
      if(parts.length===2&&req.method==='GET'){json(res,200,{rooms:store.listRooms(user.id)});return;}
      if(parts.length===2&&req.method==='POST'){
        const values=await body(req),name=values.name?.trim();if(typeof name!=='string'||name.length<1||name.length>32)throw new GameError('牌桌名称需要 1–32 个字符。');
        const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let id;do{id=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('');}while(store.db.prepare('SELECT 1 FROM rooms WHERE id=?').get(id));
        store.append(id,0,randomUUID(),user.id,'create',[{type:'RoomCreated',payload:{name,host:clean(user)}}],{create:true});json(res,201,{room:view(id,user.id)});return;
      }
      const id=(parts[2]||'').toUpperCase();if(!/^[A-Z2-9]{6}$/.test(id))throw new GameError('房间码应为 6 位字母或数字。',404);
      if(parts[3]==='join'&&req.method==='POST'){
        await body(req);const s=store.load(id);if(!s.players.some(p=>p.id===user.id)){
          if(s.status!=='lobby'||s.players.length>=6)throw new GameError('牌桌已经开局或人数已满。',409);
          store.append(id,s.revision,randomUUID(),user.id,'join',[{type:'PlayerJoined',payload:{player:clean(user)}}]);broadcast(id);
        }json(res,200,{room:view(id,user.id)});return;
      }
      const current=store.load(id);project(current,user.id);
      if(parts.length===3&&req.method==='GET'){json(res,200,{room:view(id,user.id)});return;}
      if(parts[3]==='preview'&&req.method==='GET'){json(res,200,{preview:preview(current,user.id,url.searchParams.get('tile')||null)});return;}
      if(parts[3]==='stream'&&req.method==='GET'){
        res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.flushHeaders();
        const c={userId:user.id,sessionHash:user.sessionHash,res};if(!streams.has(id))streams.set(id,new Set());streams.get(id).add(c);broadcast(id);
        req.on('close',()=>{streams.get(id)?.delete(c);if(!streams.get(id)?.size)streams.delete(id);if(!server.closing)broadcast(id);});return;
      }
      if(parts[3]==='commands'&&req.method==='POST'){
        const data=await body(req);if(typeof data.commandId!=='string'||!/^[a-zA-Z0-9_.-]{16,96}$/.test(data.commandId)||!Number.isSafeInteger(data.expectedRevision)||!data.command||typeof data.command.type!=='string')throw new GameError('操作缺少有效的编号或版本。');
        const hash=digest(JSON.stringify(data.command));
        if(store.duplicate(id,data.commandId,user.id,hash)){json(res,200,{room:view(id,user.id),duplicate:true});return;}
        if(requirePresence&&(current.status==='playing'||data.command.type==='start')&&current.players.some(p=>!online(id,p.id)))throw new GameError('有玩家尚未连接，牌桌暂停等待重连。',409);
        if(current.revision!==data.expectedRevision)throw new GameError('牌桌已经更新，请按最新状态操作。',409);
        const events=decide(current,user.id,data.command);store.append(id,current.revision,data.commandId,user.id,hash,events);broadcast(id,events);json(res,200,{room:view(id,user.id)});return;
      }
      throw new GameError('找不到这个接口。',404);
    }catch(error){if(res.headersSent){res.end();return;}json(res,error instanceof GameError?error.status:500,{error:error instanceof GameError?error.message:'操作未完成，请稍后重试。'});if(!(error instanceof GameError))console.error('Request failed:',error.name,error.code||'internal');}
  });
  server.closing=false;
  const heartbeat=setInterval(()=>{for(const c of allStreams()){if(store.validSession(c.sessionHash))c.res.write(': keepalive\n\n');else c.res.end();}const now=Date.now();for(const [key,e]of limits)if(e.until<now)limits.delete(key);},15000);heartbeat.unref();
  return {server,store,async close(){server.closing=true;clearInterval(heartbeat);for(const c of allStreams())c.res.end();await new Promise(resolve=>{const deadline=setTimeout(()=>server.closeAllConnections(),3000);deadline.unref();server.close(()=>{clearTimeout(deadline);resolve();});server.closeIdleConnections();});store.close();}};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const app=createApp({filename:process.env.DATABASE_PATH||resolve(base,'data/acquire.sqlite')});
  app.server.listen(Number(process.env.PORT||4173),process.env.HOST||'127.0.0.1',()=>console.log('Acquire: http://'+(process.env.HOST||'127.0.0.1')+':'+app.server.address().port));
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit(0)));
}
