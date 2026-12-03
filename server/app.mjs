import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
import {randomInt,randomUUID} from 'node:crypto';
import {openStore,digest} from './store.mjs';
import {GameError} from './game.mjs';
import {GAMES,gameType,decide,project,preview} from './games.mjs';
import {gamePath} from '../public/games.js';
const base=fileURLToPath(new URL('../',import.meta.url));
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const routes = new Map([['/', '/portal.html'], ['/entry', '/entry.html'], ['/invite', '/invite.html'],
  ...GAMES.map(game => [game.path, game.id === 'acquire' ? '/index.html' : game.path + '.html']),
]);
const cookieToken=req=>{const value=req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith('acquire_session='));return value?.slice('acquire_session='.length);};
const clean=u=>({id:u.id,username:u.username,nickname:u.nickname});
export function createApp({filename=resolve(base,'data/acquire.sqlite'),publicUrl=process.env.PUBLIC_URL||'',secureCookies=publicUrl.startsWith('https:'),requirePresence=true,entryCode=process.env.SITE_ACCESS_CODE||'',inviteOnly=process.env.INVITE_LOGIN_ONLY==='1'}={}){
  const store=openStore(filename),streams=new Map(),limits=new Map();
  const entryHash=digest(entryCode);
  const entryAllowed=req=>!entryCode||store.validEntry(req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith('acquire_entry='))?.slice('acquire_entry='.length),entryHash);
  function nextPath(value){try{const target=new URL(typeof value==='string'?value:'/', 'http://localhost');return target.origin==='http://localhost'&&!['/entry','/invite'].includes(target.pathname)?target.pathname+target.search:'/';}catch{return '/';}}
  const entryAssets=path=>['/entry.js','/entry.css','/invite.js','/styles.css','/live.css','/favicon.ico'].includes(path)||path.startsWith('/themes/');
  const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
  function allStreams(){return [...streams.values()].flatMap(set=>[...set]);}
  const online=(id,userId)=>[...(streams.get(id)||[])].some(c=>c.userId===userId);
  function view(id,userId){const s=store.load(id),v=project(s,userId);v.id=id;v.players=v.players.map(p=>({...p,online:online(id,p.id)}));v.paused=s.status==='playing'&&requirePresence&&v.players.some(p=>!p.online);return v;}
  const send=(connection,event,data)=>connection.res.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n');
  function broadcast(id,events=[]){
    const state=store.load(id);
    if(state.status==='deleted'){
      const clients=[...(streams.get(id)||[])];streams.delete(id);
      for(const c of clients){send(c,'deleted',{roomId:id});c.res.end();}return;
    }
    for(const c of streams.get(id)||[])send(c,'view',view(id,c.userId));
    if(gameType(state)!=='acquire')return;
    const s=store.load(id),name=id=>s.players.find(p=>p.id===id)?.nickname||'玩家',company=id=>project(s,s.hostId).companies.find(c=>c.id===id)?.name||id;
    for(const event of events){const d=event.payload;let text;
      if(event.type==='StocksPurchased')text=name(d.playerId)+' 买入 '+d.items.map(i=>company(i.company)+' '+i.count+' 股').join('、')+'，支付 $'+d.total.toLocaleString('en-US')+'。';
      if(event.type==='SharesDisposed'&&(d.sell||d.trade))text=name(d.playerId)+' 处置 '+company(d.company)+'：'+(d.sell?'出售 '+d.sell+' 股，收入 $'+(d.sell*d.unitPrice).toLocaleString('en-US')+'。':'')+(d.trade?'换入 '+d.trade+' 股 '+company(d.survivor)+'。':'');
      if(event.type==='AcquisitionStarted'&&d.bonuses.length)text=company(d.company)+' 股东奖金：'+d.bonuses.map(b=>name(b.playerId)+' $'+b.amount.toLocaleString('en-US')).join('，')+'。';
      if(text)for(const c of streams.get(id)||[])send(c,'announcement',{text,expiresAt:Date.now()+6000});
    }
  }
  function throttle(req){const key=req.socket.remoteAddress||'local',now=Date.now(),entry=limits.get(key);if(!entry||now>entry.until){limits.set(key,{until:now+600000,count:1});return;}entry.count++;if(entry.count>40)throw new GameError('尝试次数过多，请稍后重试。',429);}
  async function body(req,allowForm=false){
    const form=allowForm&&req.headers['content-type']?.startsWith('application/x-www-form-urlencoded');
    if(!form&&!req.headers['content-type']?.startsWith('application/json'))throw new GameError('请求需要使用 JSON 格式。',415);
    if(req.headers.origin){const allowed=publicUrl?new URL(publicUrl).origin:'http://'+req.headers.host;if(req.headers.origin!==allowed)throw new GameError('请求来源不匹配。',403);}
    let data='',length=0;for await(const chunk of req){length+=chunk.length;if(length>8192)throw new GameError('请求内容过长。',413);data+=chunk;}
    try{const value=form?Object.fromEntries(new URLSearchParams(data)):JSON.parse(data);if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{throw new GameError('请求内容无效。');}
  }
  const authCookie=(name,token)=>name+'='+token+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000'+(secureCookies?'; Secure':'');
  function redirect(res,path,status=302){res.writeHead(status,{Location:path,'Cache-Control':'no-store'});res.end();}
  function requireInvite(res){json(res,401,{error:'请打开朋友发来的邀请链接。',code:'INVITE_REQUIRED'});}
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost'),parts=url.pathname.split('/').filter(Boolean);
      if(url.pathname==='/healthz'){store.db.prepare('SELECT 1').get();json(res,200,{ok:true});return;}
      if(req.method==='POST'&&['/api/invite/inspect','/api/invite/redeem'].includes(url.pathname)){
        throttle(req);
        const values=await body(req),viewer=store.userForToken(cookieToken(req));
        if(url.pathname.endsWith('/inspect')){json(res,200,store.inspectLink(values.token,viewer,values.browserKey));return;}
        const result=store.redeemLink(values,viewer,entryCode&&!inviteOnly?entryHash:null);
        const cookies=[authCookie('acquire_session',result.sessionToken)];
        if(result.entryToken)cookies.push(authCookie('acquire_entry',result.entryToken));
        res.setHeader('Set-Cookie',cookies);
        if(result.joined)broadcast(result.roomId);
        json(res,200,{next:result.roomId?gamePath(result.roomType)+'?room='+result.roomId:nextPath(values.next)});
        return;
      }
      const entryPost=req.method==='POST'&&['/entry','/api/entry'].includes(url.pathname);
      if(inviteOnly&&(url.pathname==='/entry'||url.pathname==='/api/entry')){
        if(url.pathname==='/api/entry')requireInvite(res);
        else redirect(res,'/invite?next='+encodeURIComponent(nextPath(url.searchParams.get('next'))));
        return;
      }
      if(entryPost){
        throttle(req);const values=await body(req,url.pathname==='/entry');
        if(entryCode&&(typeof values.code!=='string'||digest(values.code.trim())!==entryHash)){
          if(url.pathname==='/api/entry'){json(res,401,{error:'口令不正确，请重试。'});return;}
          res.writeHead(303,{Location:'/entry?error=invalid&next='+encodeURIComponent(nextPath(url.searchParams.get('next'))),'Cache-Control':'no-store'});res.end();return;
        }
        if(entryCode)res.setHeader('Set-Cookie',authCookie('acquire_entry',store.entrySession(entryHash)));
        const next=nextPath(values.next||url.searchParams.get('next'));
        if(url.pathname==='/api/entry')json(res,200,{next});else{res.writeHead(303,{Location:next,'Cache-Control':'no-store'});res.end();}return;
      }
      if(url.pathname==='/entry'&&entryAllowed(req)){
        res.writeHead(302,{Location:nextPath(url.searchParams.get('next')),'Cache-Control':'no-store'});res.end();return;
      }
      const admitted=inviteOnly?Boolean(store.userForToken(cookieToken(req))):entryAllowed(req);
      if(!admitted&&!['/entry','/invite'].includes(url.pathname)&&!entryAssets(url.pathname)){
        if(parts[0]==='api'){
          if(inviteOnly)requireInvite(res);
          else json(res,401,{error:'请输入访问口令。',code:'ENTRY_REQUIRED'});
        }else redirect(res,(inviteOnly?'/invite':'/entry')+'?next='+encodeURIComponent(url.pathname+url.search));
        return;
      }
      if(parts[0]!=='api'){
        if(!['GET','HEAD'].includes(req.method))throw new GameError('不支持的请求方式。',405);
        if(url.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
        let directory=resolve(base,'public'),path=decodeURIComponent(url.pathname);
        if(path.startsWith('/demo/')){directory=resolve(base,'demo');path=path.slice(5);}
        else if(path==='/styles.css'||path.startsWith('/themes/'))directory=resolve(base,'demo');
        const filename=resolve(directory,'.'+(routes.get(path)||path));
        if(!filename.startsWith(directory+sep)||!MIME[extname(filename)])throw new GameError('找不到这个页面。',404);
        let data;try{data=await readFile(filename);}catch{throw new GameError('找不到这个页面。',404);}
        res.writeHead(200,{'Content-Type':MIME[extname(filename)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});res.end(req.method==='HEAD'?undefined:data);return;
      }
      if(req.method==='POST'&&['register','login'].includes(parts[1])&&parts.length===2){
        if(inviteOnly){requireInvite(res);return;}
        throttle(req);const values=await body(req),user=parts[1]==='register'?await store.register(values):await store.authenticate(values);res.setHeader('Set-Cookie',authCookie('acquire_session',store.session(user.id)));json(res,200,{user});return;
      }
      const user=store.userForToken(cookieToken(req));if(!user)throw new GameError('请先登录你的身份。',401);
      if(parts[1]==='me'&&parts.length===2&&req.method==='GET'){json(res,200,{user:clean(user)});return;}
      if(parts[1]==='games'&&parts.length===2&&req.method==='GET'){json(res,200,{games:GAMES});return;}
      if(parts[1]==='logout'&&req.method==='POST'){await body(req);store.revoke(cookieToken(req));res.setHeader('Set-Cookie','acquire_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'+(secureCookies?'; Secure':''));for(const c of allStreams())if(c.sessionHash===user.sessionHash)c.res.end();json(res,200,{ok:true});return;}
      if(parts[1]!=='rooms')throw new GameError('找不到这个接口。',404);
      if(parts.length===2&&req.method==='GET'){const type=url.searchParams.get('game');if(type&&!GAMES.some(g=>g.id===type))throw new GameError('找不到这个游戏。');json(res,200,{rooms:store.listRooms(user.id,type)});return;}
      if(parts.length===2&&req.method==='POST'){
        const values=await body(req),name=values.name?.trim();if(typeof name!=='string'||name.length<1||name.length>32)throw new GameError('牌桌名称需要 1–32 个字符。');
        const type=values.gameType??'acquire';if(!GAMES.some(g=>g.id===type))throw new GameError('请选择支持的游戏。');
        const mode=values.mode??'classic';if(type==='acquire'&&!['classic','tycoon'].includes(mode))throw new GameError('请选择经典模式或大亨模式。');
        const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let id;do{id=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('');}while(store.db.prepare('SELECT 1 FROM rooms WHERE id=?').get(id));
        store.append(id,0,randomUUID(),user.id,'create',[{type:'RoomCreated',payload:{name,mode,gameType:type,host:clean(user)}}],{create:true});json(res,201,{room:view(id,user.id)});return;
      }
      const id=(parts[2]||'').toUpperCase();if(!/^[A-Z2-9]{6}$/.test(id))throw new GameError('房间码应为 6 位字母或数字。',404);
      if(parts[3]==='join'&&req.method==='POST'){
        await body(req);if(store.joinRoom(id,user))broadcast(id);
        json(res,200,{room:view(id,user.id)});return;
      }
      if(parts.length===4&&parts[3]==='invite'&&req.method==='POST'){
        await body(req);
        json(res,200,{path:'/invite#'+store.issueRoomLink(id,user.id)});
        return;
      }
      const current=store.load(id);
      if(!current.players.some(p=>p.id===user.id))throw new GameError('你不是这间朋友房的成员。',403);
      if(current.status==='deleted'&&parts[3]!=='commands')throw new GameError('这间牌桌已由房主删除。',410);
      if(current.status!=='deleted')project(current,user.id);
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
        if(store.duplicate(id,data.commandId,user.id,hash)){json(res,200,current.status==='deleted'?{deleted:true,duplicate:true}:{room:view(id,user.id),duplicate:true});return;}
        if(requirePresence&&data.command.type!=='deleteRoom'&&(current.status==='playing'||data.command.type==='start')&&current.players.some(p=>!online(id,p.id)))throw new GameError('有玩家尚未连接，牌桌暂停等待重连。',409);
        if(current.revision!==data.expectedRevision)throw new GameError('牌桌已经更新，请按最新状态操作。',409);
        const events=decide(current,user.id,data.command);store.append(id,current.revision,data.commandId,user.id,hash,events);broadcast(id,events);json(res,200,events.some(e=>e.type==='RoomDeleted')?{deleted:true}:{room:view(id,user.id)});return;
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
  app.server.listen(Number(process.env.PORT||4173),process.env.HOST||'127.0.0.1',()=>console.log('朋友桌: http://'+(process.env.HOST||'127.0.0.1')+':'+app.server.address().port));
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit(0)));
}
