export const $=id=>document.getElementById(id);
export const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function api(path,{method='GET',body}={}) {
  const response=await fetch('/api'+path,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  const data=await response.json();
  if(!response.ok){if(['ENTRY_REQUIRED','INVITE_REQUIRED'].includes(data.code))location.replace((data.code==='INVITE_REQUIRED'?'/invite':'/entry')+'?next='+encodeURIComponent(location.pathname+location.search));const error=Error(data.error||'操作未完成，请重试。');error.status=response.status;throw error;}return data;
}
export async function roomInvite(id) {
  const {path}=await api('/rooms/'+encodeURIComponent(id)+'/invite',{method:'POST',body:{}});
  return new URL(path,location.origin).href;
}
export async function copyRoomInvite(id) {
  const link=await roomInvite(id);
  try{await navigator.clipboard.writeText(link);return true;}
  catch{window.prompt('复制邀请链接发给朋友',link);return false;}
}
export {gamePath} from '../games.js';
export const glyph=kind=>icon(kind).replace(/^<svg[^>]*>/,'').replace(/<\/svg>$/,'');
export function icon(kind,extra='') {
  const paths={
    explorer:'<circle cx="0" cy="-10" r="5"/><path d="M-5-4H5L10 5 6 8 4 4 5 15H-1L-2 6-3 15H-9L-7 3-10 7-14 4Z"/>',
    raft:'<path d="M-19-7H17L21 5 15 11H-15L-21 4Z"/><path class="icon-detail" d="M-13-4-9 7M-5-4-1 8M3-4 7 8M11-4 15 5"/>',
    shark:'<path d="M-21 4Q-8-9 3-3L8-15 14-2 23 4 14 10-6 10-17 15-14 7Z"/><circle class="eye" cx="13" cy="3" r="2"/>',
    serpent:'<path d="M-17 13Q-12 8-10 3Q-15-8-8-15Q0-24 11-15L20-10 17-3 6-4Q-1 0 3 7Q8 13 15 9L20 14Q5 25-6 13Z"/><circle class="eye" cx="8" cy="-11" r="2"/>',
    kaiju:'<path d="M-17 15-13 4-19-1-13-7-12-15-5-12 0-21 7-14 14-15 14-7 20-2 15 5 17 15H7L5 8H-3L-6 15Z"/><circle class="eye" cx="5" cy="-8" r="2"/>',
    forest:'<path d="M0-19 12-1H6L17 12H3V20H-3V12H-17L-6-1H-12Z"/>',
    mountain:'<path d="M-22 17 0-21 23 17Z"/><path class="snow" d="M-8-7 0-21 9-6 3-10-1-6-5-11Z"/>',
    volcano:'<path d="M-23 18-10-10H10L23 18Z"/><path class="lava" d="M-9-10H10L6 5 0-3-5 8Z"/><path class="icon-detail" d="M-9-17-16-26M0-20V-30M10-17 17-26"/>',
    beach:'<path d="M-19 12Q0-5 20 12Z"/><path class="icon-detail" d="M-2 9Q4-5 1-17M1-14Q-9-22-13-14M1-14Q11-23 16-16"/>',
    rescue:'<path d="M-19 13Q0-4 20 13Z"/><path class="icon-detail" d="M0 10V-20"/><path d="M2-20 18-13 2-6Z"/>',
    paddles:'<path d="M-13 16 10-16 17-12-6 20Z"/><path d="M-18 13-9 19-1 5-9 0Z"/>',
    dolphin:'<path d="M-23 5Q-9-13 4-7L10-18 13-8 23-1 15 5 3 3Q-5 3-9 12L-15 19-17 9Z"/><circle class="eye" cx="14" cy="-1" r="2"/>',
    dive:'<path class="icon-detail" d="M0-24V9M-9 0 0 10 9 0M-22 18Q-14 11-7 18T8 18T23 18"/>',
    dice:'<rect x="-17" y="-17" width="34" height="34" rx="7"/><circle class="eye" cx="-8" cy="-8" r="3"/><circle class="eye" cx="0" cy="0" r="3"/><circle class="eye" cx="8" cy="8" r="3"/>',
    repellent:'<path d="M0-23 19-14 16 7Q11 19 0 24Q-12 17-17 6L-19-14Z"/><path class="icon-detail" d="M-8 0-1 8 11-8"/>',
    whirlpool:'<path class="icon-detail" d="M-23-2Q-8-27 14-12Q32 0 13 16Q-4 30-18 10Q-27-5-9-12Q6-20 13-4Q18 8 4 11Q-9 13-8 1Q-4-8 2-2"/>',
    water:'<path class="icon-detail" d="M-23-3Q-16-10-8-3T7-3T23-3M-16 10Q-8 3 0 10T16 10"/>'
  };
  return '<svg viewBox="-30 -32 60 64" aria-hidden="true" class="game-icon '+extra+'">'+(paths[kind]||paths.water)+'</svg>';
}
