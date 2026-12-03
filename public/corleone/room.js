import {$,api,copyRoomInvite,esc,gamePath} from '../island/common.js';

import {renderGame} from './table.js';

import {GAMES} from '../games.js';
const config = GAMES.find(game=>game.id==='corleone');
let me, room, stream;
function report(error) {
  if (error.status === 401) {
    location.replace('/?next=/corleone' + (roomCode() ? '&room=' + encodeURIComponent(roomCode()) : ''));
  } else $('error').textContent = error.message;
}
function roomCode() { return new URLSearchParams(location.search).get('room'); }
function render(view) {
  if (room?.id === view.id && room.revision > view.revision) return;
  room = view;
  $('table').hidden = false;
  $('lobby').hidden = true;
  $('room-name').textContent = view.name;
  $('code').textContent = '房间码 ' + view.id;
  const waiting = view.status === 'lobby';
  document.body.dataset.tableState = waiting ? 'waiting' : 'active';
  const seats = view.players.map((p,i)=>{
    const roles = [p.id===me.id?'你':'',p.id===view.hostId?'房主':'',p.online?'在线':'离线'];
    return '<li><b class="seat-number">'+(i+1)+'</b><span><strong>'+esc(p.nickname)+'</strong><small>'+roles.filter(Boolean).join(' / ')+'</small></span></li>';
  });
  if (waiting) {
    for (let i=seats.length;i<config.maxPlayers;i++) seats.push('<li class="vacant"><b class="seat-number">'+(i+1)+'</b>空席</li>');
  }
  $('players').innerHTML=seats.join('');
  $('waiting-note').textContent = waiting ? (view.players.length<config.minPlayers ? '再邀请一位朋友即可开局。' : view.hostId===me.id ? '人数已齐，可以开局。' : '等待房主开局。') : '';
  if (view.status !== 'lobby') {
    $('notice').textContent = view.paused ? '等待其他玩家重新连接' : '';
    renderGame($('game'), view, me.id, action => command(action), {invite:()=>copyRoomInvite(view.id)});
  }
  $('remove').hidden = view.hostId !== me.id;
  $('start').hidden = view.status !== 'lobby' || view.hostId !== me.id;
  $('start').disabled = Boolean(view.pendingComponents?.length) || view.players.length < 2;
}
async function enter(id) {
  const {room:view} = await api('/rooms/'+encodeURIComponent(id)+'/join',{method:'POST',body:{}});
  if (view.gameType !== 'corleone') return location.assign(gamePath(view.gameType)+'?room='+view.id);
  history.replaceState(null,'','/corleone?room='+view.id);
  render(view);
  stream?.close();
  stream = new EventSource('/api/rooms/'+view.id+'/stream');
  stream.addEventListener('view', e => render(JSON.parse(e.data)));
  stream.addEventListener('deleted', () => location.replace('/corleone'));
}
async function boot() {
  ({user:me} = await api('/me'));
  if (roomCode()) return enter(roomCode());
  const {rooms} = await api('/rooms?game=corleone');
  $('rooms').innerHTML = rooms.map(r => '<li><a href="/corleone?room='+esc(r.id)+'">'+esc(r.name)+'</a> · '+r.count+' 人</li>').join('');
  $('lobby').hidden = false;
}
async function command(action) {
  const response = await api('/rooms/'+room.id+'/commands',{method:'POST',body:{
    commandId:crypto.randomUUID(),expectedRevision:room.revision,command:typeof action === 'string' ? {type:action} : action,
  }});
  if (response.deleted) location.replace('/corleone');
  else render(response.room);
}
$('create').onsubmit = async e => {
  e.preventDefault();
  try {
    const {room} = await api('/rooms',{method:'POST',body:{gameType:'corleone',name:e.target.elements.name.value.trim()}});
    await enter(room.id);
  } catch (error) { report(error); }
};
$('join').onsubmit = e => { e.preventDefault(); enter(e.target.elements.code.value.trim().toUpperCase()).catch(report); };
$('invite').onclick = async () => { try { if (await copyRoomInvite(room.id)) $('error').textContent='邀请链接已复制'; } catch(error) { report(error); } };
$('start').onclick = () => command('start').catch(report);
$('remove').onclick = () => { if (confirm('删除这间牌桌？')) command('deleteRoom').catch(report); };
boot().catch(report);
