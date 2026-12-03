import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {createHash,randomBytes,randomInt,randomUUID,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {GameError} from './game.mjs';
import {GAMES,replay,gameType} from './games.mjs';
const scrypt=promisify(scryptCallback);
export const digest=text=>createHash('sha256').update(text).digest('hex');
const fail=(condition,message,status=400)=>{if(!condition)throw new GameError(message,status);};
const randomToken=()=>randomBytes(32).toString('hex');
const isToken=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const validNickname=value=>typeof value==='string'&&value.trim().length>=1&&value.trim().length<=24&&!/[\u0000-\u001f]/.test(value);
export function openStore(filename){
  if(filename!==':memory:')mkdirSync(dirname(filename),{recursive:true});
  const db=new DatabaseSync(filename);db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,nickname TEXT NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL,created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS events(room_id TEXT NOT NULL REFERENCES rooms(id),sequence INTEGER NOT NULL,command_id TEXT NOT NULL,actor_id TEXT NOT NULL,type TEXT NOT NULL,payload TEXT NOT NULL,schema_version INTEGER NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(room_id,sequence));
    CREATE TABLE IF NOT EXISTS commands(room_id TEXT NOT NULL REFERENCES rooms(id),command_id TEXT NOT NULL,actor_id TEXT NOT NULL,digest TEXT NOT NULL,result_revision INTEGER NOT NULL,PRIMARY KEY(room_id,command_id));
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS entry_sessions(token_hash TEXT PRIMARY KEY,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS access_links(token_hash TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id),room_id TEXT REFERENCES rooms(id),expires_at INTEGER NOT NULL,
      CHECK(user_id IS NULL OR room_id IS NULL));
    CREATE TABLE IF NOT EXISTS room_invite_guests(room_id TEXT NOT NULL REFERENCES rooms(id),browser_hash TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES users(id),
      PRIMARY KEY(room_id,browser_hash));`);
  const cleanUser=u=>u?{id:u.id,username:u.username,nickname:u.nickname}:null;
  const readEvents=id=>db.prepare('SELECT type,payload,schema_version FROM events WHERE room_id=? ORDER BY sequence').all(id).map(e=>{if(e.schema_version!==1)throw new Error('Unsupported event schema');return {type:e.type,payload:JSON.parse(e.payload)};});
  function load(id){const events=readEvents(id);if(!events.length)throw new GameError('找不到这间朋友房。',404);return replay(events);}
  function duplicate(roomId,commandId,actorId,hash){
    const result=db.prepare('SELECT * FROM commands WHERE room_id=? AND command_id=?').get(roomId,commandId);
    if(result)fail(result.actor_id===actorId&&result.digest===hash,'操作编号已被使用，请刷新牌桌。',409);return Boolean(result);
  }
  function transaction(work){
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=work();db.exec('COMMIT');return result;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function appendEvents(roomId,expected,commandId,actorId,hash,events,{create=false}={}){
    if(create)db.prepare('INSERT INTO rooms(id,created_at) VALUES(?,?)').run(roomId,Date.now());
    if(duplicate(roomId,commandId,actorId,hash))return {duplicate:true};
    const actual=db.prepare('SELECT COALESCE(MAX(sequence),0) AS n FROM events WHERE room_id=?').get(roomId).n;
    fail(actual===expected,'牌桌已经更新，请按最新状态操作。',409);
    const insert=db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?,?)'),now=Date.now();
    events.forEach((e,i)=>insert.run(roomId,actual+i+1,commandId,actorId,e.type,JSON.stringify(e.payload),1,now));
    db.prepare('INSERT INTO commands VALUES(?,?,?,?,?)').run(roomId,commandId,actorId,hash,actual+events.length);
    return {duplicate:false};
  }
  function needsSeat(state,userId){
    fail(state.status!=='deleted','这间牌桌已由房主删除。',410);
    if(state.players.some(player=>player.id===userId))return false;
    fail(state.status==='lobby'&&state.players.length<GAMES.find(game=>game.id===gameType(state)).maxPlayers,
      '牌桌已经开局或人数已满。',409);
    return true;
  }
  function join(state,id,user){
    if(!needsSeat(state,user.id))return false;
    appendEvents(id,state.revision,randomUUID(),user.id,'join',[{type:'PlayerJoined',payload:{player:cleanUser(user)}}]);
    return true;
  }
  function session(userId){
    const token=randomToken(),now=Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at<?').run(now);
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),userId,now+30*86400000);
    return token;
  }
  function entrySession(codeHash){
    const token=randomToken(),now=Date.now();
    db.prepare('DELETE FROM entry_sessions WHERE expires_at<?').run(now);
    db.prepare('INSERT INTO entry_sessions VALUES(?,?,?)').run(digest(token),codeHash,now+30*86400000);
    return token;
  }
  function issueLink(userId,roomId){
    const token=randomToken(),now=Date.now();
    db.prepare('DELETE FROM access_links WHERE expires_at<=?').run(now);
    if(userId)db.prepare('DELETE FROM access_links WHERE user_id=?').run(userId);
    db.prepare('INSERT INTO access_links VALUES(?,?,?,?)').run(digest(token),userId,roomId,now+86400000);
    return token;
  }
  function readLink(token){
    const link=isToken(token)&&db.prepare('SELECT user_id,room_id FROM access_links WHERE token_hash=? AND expires_at>?').get(digest(token),Date.now());
    fail(link,'邀请链接已使用、过期或无效，请向发起人要一条新链接。',410);
    return link;
  }
  function createGuest(nickname,username){
    fail(validNickname(nickname),'昵称需要 1–24 个可见字符。');
    const user={id:randomUUID(),username,nickname:nickname.trim()};
    db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run(user.id,user.username,user.nickname,randomBytes(16).toString('hex'),randomBytes(64).toString('hex'),Date.now());
    return user;
  }
  function invitedGuest(roomId,browserKey){
    if(!isToken(browserKey))return null;
    return cleanUser(db.prepare('SELECT users.id,users.username,users.nickname FROM room_invite_guests JOIN users ON users.id=user_id WHERE room_id=? AND browser_hash=?')
      .get(roomId,digest(browserKey)));
  }
  return {
    db,load,readEvents,duplicate,session,entrySession,
    append(...args){return transaction(()=>appendEvents(...args));},
    joinRoom(id,user){return transaction(()=>join(load(id),id,user));},
    listRooms(userId,type){return db.prepare('SELECT id FROM rooms ORDER BY created_at DESC').all().flatMap(({id})=>{const s=load(id);return s.status!=='deleted'&&(!type||gameType(s)===type)&&s.players.some(p=>p.id===userId)?[{id,name:s.name,gameType:gameType(s),mode:gameType(s)==='acquire'?s.mode||'classic':null,status:s.status,count:s.players.length,hostId:s.hostId}]:[];});},
    async register({username,password,nickname}){
      fail(typeof username==='string'&&/^[a-zA-Z0-9_]{3,32}$/.test(username),'账号使用 3–32 位英文字母、数字或下划线。');
      fail(typeof password==='string'&&password.length>=8&&password.length<=128,'密码需要 8–128 个字符。');
      fail(validNickname(nickname),'昵称需要 1–24 个可见字符。');
      const salt=randomBytes(16).toString('hex'),hash=await scrypt(password,salt,64),id=randomUUID();
      try{db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run(id,username.toLowerCase(),nickname.trim(),salt,hash.toString('hex'),Date.now());}
      catch(e){if(e.errcode===2067||String(e.code).includes('CONSTRAINT'))throw new GameError('这个账号已被使用。',409);throw e;}
      return {id,username:username.toLowerCase(),nickname:nickname.trim()};
    },
    async authenticate({username,password}){
      fail(typeof username==='string'&&typeof password==='string'&&username.length<=32&&password.length<=128,'账号或密码不正确。',401);
      const u=db.prepare('SELECT * FROM users WHERE username=?').get(username.toLowerCase()),hash=await scrypt(password,u?.salt||'invalid-account-salt',64);
      fail(u&&timingSafeEqual(hash,Buffer.from(u.password_hash,'hex')),'账号或密码不正确。',401);return cleanUser(u);
    },
    issuePersonalLink(username){
      const user=username&&db.prepare('SELECT id FROM users WHERE username=?').get(username.toLowerCase());
      fail(!username||user,'找不到这个账号。',404);
      return transaction(()=>issueLink(user?.id??null,null));
    },
    issueRoomLink(id,userId){
      return transaction(()=>{
        const state=load(id);
        fail(state.players.some(player=>player.id===userId),'你不是这间朋友房的成员。',403);
        fail(state.status==='lobby','只有等待开局时可以创建邀请链接。',409);
        return issueLink(null,id);
      });
    },
    inspectLink(token,viewer,browserKey){
      const link=readLink(token);
      if(link.room_id){
        const state=load(link.room_id);
        const user=viewer||invitedGuest(link.room_id,browserKey);
        needsSeat(state,user?.id);
        return {roomName:state.name,needsNickname:!user};
      }
      const user=link.user_id&&db.prepare('SELECT nickname FROM users WHERE id=?').get(link.user_id);
      return {nickname:user?.nickname??null,needsNickname:!user};
    },
    redeemLink({token,nickname,browserKey},viewer,codeHash){
      return transaction(()=>{
        const link=readLink(token);
        let user,roomType,joined=false;
        if(link.room_id){
          const state=load(link.room_id);
          user=viewer;
          if(!user){
            fail(isToken(browserKey),'请用浏览器重新打开邀请链接。');
            // The same browser can retry after an interrupted response without taking another seat.
            user=invitedGuest(link.room_id,browserKey);
            if(!user){
              needsSeat(state,null);
              const guestName=(nickname==null||nickname==='')?'访客 '+randomInt(1000,10000):nickname;
              user=createGuest(guestName,'guest_'+randomBytes(12).toString('hex'));
              db.prepare('INSERT INTO room_invite_guests VALUES(?,?,?)').run(link.room_id,digest(browserKey),user.id);
            }
          }
          joined=join(state,link.room_id,user);
          roomType=gameType(state);
        }else{
          user=link.user_id
            ? cleanUser(db.prepare('SELECT id,username,nickname FROM users WHERE id=?').get(link.user_id))
            : createGuest(nickname,'guest_'+randomBytes(12).toString('hex'));
          db.prepare('DELETE FROM access_links WHERE token_hash=?').run(digest(token));
        }
        return {sessionToken:session(user.id),entryToken:codeHash?entrySession(codeHash):null,
          roomId:link.room_id,roomType,joined};
      });
    },
    userForToken(token){if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;const hash=digest(token),u=db.prepare('SELECT users.* FROM users JOIN sessions ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>?').get(hash,Date.now());return u?{...cleanUser(u),sessionHash:hash}:null;},
    revoke(token){if(token)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(token));},
    validSession(hash){return Boolean(db.prepare('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?').get(hash,Date.now()));},
    validEntry(token,codeHash){return typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)&&Boolean(db.prepare('SELECT 1 FROM entry_sessions WHERE token_hash=? AND code_hash=? AND expires_at>?').get(digest(token),codeHash,Date.now()));},
    close(){db.close();}
  };
}
