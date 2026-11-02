import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {createHash,randomBytes,randomUUID,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {GameError} from './game.mjs';
import {replay,gameType} from './games.mjs';
const scrypt=promisify(scryptCallback);
export const digest=text=>createHash('sha256').update(text).digest('hex');
const fail=(condition,message,status=400)=>{if(!condition)throw new GameError(message,status);};
export function openStore(filename){
  if(filename!==':memory:')mkdirSync(dirname(filename),{recursive:true});
  const db=new DatabaseSync(filename);db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,nickname TEXT NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL,created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS events(room_id TEXT NOT NULL REFERENCES rooms(id),sequence INTEGER NOT NULL,command_id TEXT NOT NULL,actor_id TEXT NOT NULL,type TEXT NOT NULL,payload TEXT NOT NULL,schema_version INTEGER NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(room_id,sequence));
    CREATE TABLE IF NOT EXISTS commands(room_id TEXT NOT NULL REFERENCES rooms(id),command_id TEXT NOT NULL,actor_id TEXT NOT NULL,digest TEXT NOT NULL,result_revision INTEGER NOT NULL,PRIMARY KEY(room_id,command_id));
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS entry_sessions(token_hash TEXT PRIMARY KEY,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL);`);
  const cleanUser=u=>u?{id:u.id,username:u.username,nickname:u.nickname}:null;
  const readEvents=id=>db.prepare('SELECT type,payload,schema_version FROM events WHERE room_id=? ORDER BY sequence').all(id).map(e=>{if(e.schema_version!==1)throw new Error('Unsupported event schema');return {type:e.type,payload:JSON.parse(e.payload)};});
  function load(id){const events=readEvents(id);if(!events.length)throw new GameError('找不到这间朋友房。',404);return replay(events);}
  function duplicate(roomId,commandId,actorId,hash){
    const result=db.prepare('SELECT * FROM commands WHERE room_id=? AND command_id=?').get(roomId,commandId);
    if(result)fail(result.actor_id===actorId&&result.digest===hash,'操作编号已被使用，请刷新牌桌。',409);return Boolean(result);
  }
  function append(roomId,expected,commandId,actorId,hash,events,{create=false}={}){
    db.exec('BEGIN IMMEDIATE');
    try{
      if(create)db.prepare('INSERT INTO rooms(id,created_at) VALUES(?,?)').run(roomId,Date.now());
      if(duplicate(roomId,commandId,actorId,hash)){db.exec('COMMIT');return {duplicate:true};}
      const actual=db.prepare('SELECT COALESCE(MAX(sequence),0) AS n FROM events WHERE room_id=?').get(roomId).n;
      fail(actual===expected,'牌桌已经更新，请按最新状态操作。',409);
      const insert=db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?,?)'),now=Date.now();
      events.forEach((e,i)=>insert.run(roomId,actual+i+1,commandId,actorId,e.type,JSON.stringify(e.payload),1,now));
      db.prepare('INSERT INTO commands VALUES(?,?,?,?,?)').run(roomId,commandId,actorId,hash,actual+events.length);
      db.exec('COMMIT');return {duplicate:false};
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  return {
    db,load,readEvents,append,duplicate,
    listRooms(userId,type){return db.prepare('SELECT id FROM rooms ORDER BY created_at DESC').all().flatMap(({id})=>{const s=load(id);return s.status!=='deleted'&&(!type||gameType(s)===type)&&s.players.some(p=>p.id===userId)?[{id,name:s.name,gameType:gameType(s),mode:gameType(s)==='acquire'?s.mode||'classic':null,status:s.status,count:s.players.length,hostId:s.hostId}]:[];});},
    async register({username,password,nickname}){
      fail(typeof username==='string'&&/^[a-zA-Z0-9_]{3,32}$/.test(username),'账号使用 3–32 位英文字母、数字或下划线。');
      fail(typeof password==='string'&&password.length>=8&&password.length<=128,'密码需要 8–128 个字符。');
      fail(typeof nickname==='string'&&nickname.trim().length>=1&&nickname.trim().length<=24&&!/[\u0000-\u001f]/.test(nickname),'昵称需要 1–24 个可见字符。');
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
    session(userId){const token=randomBytes(32).toString('hex');db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),userId,Date.now()+30*86400000);return token;},
    userForToken(token){if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;const hash=digest(token),u=db.prepare('SELECT users.* FROM users JOIN sessions ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>?').get(hash,Date.now());return u?{...cleanUser(u),sessionHash:hash}:null;},
    revoke(token){if(token)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(token));},
    validSession(hash){return Boolean(db.prepare('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?').get(hash,Date.now()));},
    entrySession(codeHash){const token=randomBytes(32).toString('hex');db.prepare('DELETE FROM entry_sessions WHERE expires_at<?').run(Date.now());db.prepare('INSERT INTO entry_sessions VALUES(?,?,?)').run(digest(token),codeHash,Date.now()+30*86400000);return token;},
    validEntry(token,codeHash){return typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)&&Boolean(db.prepare('SELECT 1 FROM entry_sessions WHERE token_hash=? AND code_hash=? AND expires_at>?').get(digest(token),codeHash,Date.now()));},
    close(){db.close();}
  };
}
