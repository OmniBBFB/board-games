import {area,markFamily,name,node,pieceName} from './kit.js';

function location(room,space) {
  const turf=room.board.turfs.find(t=>t.businesses.includes(space));
  return turf?turf.id+'号 '+area(turf.id)+'商铺':(space+1)+' 号站位';
}

function describe(step, room) {
  const {type,icon,space}=step;
  let lines=[];
  if(type==='place'){
    lines.push('派'+pieceName(step.figure)+'到'+location(room,space));
  }else if(type==='completeJob')lines.push('完成「'+name(step.cardType)+'」');
  else if(type==='playAlly')lines.push('使用「'+name(step.cardType)+'」');
  else if(type==='keepJob')lines.push('保留一张任务牌');
  else if(type==='skipIcon')lines.push('放弃'+name(icon));
  else if(type==='useIcon' && !step.gained?.length && !step.deposited?.length &&
    (icon!=='first' || step.firstPlayerId==null))lines.push(name(icon));
  for(const [verb,cards] of [['支出',step.spent],['获得',step.gained],['入箱',step.deposited]]){
    if(cards?.length)lines.push(verb+cards.map(name).join('、'));
  }
  for(const {id,gained,deposited} of step.otherIncome || []){
    const family=room.players.find(p=>p.id===id).nickname;
    if(gained.length)lines.push(family+'获得'+gained.map(name).join('、'));
    if(deposited.length)lines.push(family+'入箱'+deposited.map(name).join('、'));
  }
  if(step.firstPlayerId!=null)lines.push(room.players.find(p=>p.id===step.firstPlayerId).nickname+'取得先手');
  for(const piece of step.removed||[])lines.push('移除'+location(room,piece.space)+'的'+pieceName(piece.figure));
  return lines.join('，');
}

export function showLog(parent,room) {
  const list=node('div','','log-list');list.setAttribute('role','log');
  function entry(turn){
    const row=node('p','','logline');markFamily(row,room,turn.owner);
    let last;
    for(const step of turn.steps){
      if(last!=null)row.append('；');
      if(last!==step.actor)row.append(node('b',room.players.find(p=>p.id===step.actor).nickname+' '));
      row.append(describe(step,room));last=step.actor;
    }
    list.append(row);
  }
  if(room.turn){
    list.append(node('small','本回合 · 待确认','meta'));entry(room.turn);
  }
  for(const turn of [...room.turnLog].reverse()){
    list.append(node('small','第 '+turn.act+' 幕 · 已确认','meta'));entry(turn);
  }
  if(!list.childElementCount)list.append(node('p','首个回合结束后归档。','meta'));
  parent.append(list);
}
