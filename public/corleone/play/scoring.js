import {area,jobColors,name,node} from './kit.js';

export function showTurfControl(body,room,turf,who){
  const owner=turf.control.at(-1);
  if(owner==null)body.append(node('p','当前无人控制 · 地盘奖励暂无归属'));
  else{
    const {leader,counts}=turf.dominance;
    const tally=room.players.filter(p=>counts[p.id]).map(p=>p.nickname+' '+counts[p.id]+' 枚');
    const tied=Object.values(counts).filter(n=>n===counts[leader]).length>1;
    const award=room.phase==='finished'?'终局地盘奖励':'按现有标记结算';
    body.append(node('p','当前控制　'+who(owner)),
      node('p','标记从底到顶　'+turf.control.map(who).join(' → ')),
      node('p',tally.join(' · ')),
      node('p',award+'　'+who(leader)+' +$'+room.bonusPerAward+(tied?'（并列中标记最高）':''),'estimate'));
  }
  const changes=(room.board.controlHistory||[]).filter(h=>h.to===turf.id || h.from===turf.id);
  if(!changes.length)return;
  const history=node('details');
  history.append(node('summary','占有记录（'+changes.length+'）'));
  for(const h of changes){
    const move=h.from==null?'放置标记':h.from===h.to?'将本区标记移到顶层':
      h.from===turf.id?'将标记移至'+area(h.to):'从'+area(h.from)+'移入标记';
    history.append(node('p','第 '+h.act+' 幕 · '+name(h.reason)+' · '+who(h.family)+move));
  }
  body.append(history);
}

export function showScores(section,room,who){
  section.append(node('strong','获胜家族　'+room.winners.map(who).join('、')));
  const bonus=room.bonusPerAward;
  for(const row of room.scores){
    const group=node('div','','score-family');
    const heading=node('div','','score-total');
    heading.append(node('b',who(row.id)),node('b','$'+row.total));
    group.append(heading,node('p','箱中现金　$'+row.cash),
      node('p','地盘奖励　$'+row.turfs*bonus+(row.turfs?' · '+row.turfIds.map(area).join('、'):'')),
      node('p','任务奖励　$'+row.colors*bonus+(row.colors?' · '+row.jobColors.map(j=>jobColors[j.color]+' '+j.count+' 张').join('、'):'')));
    section.append(group);
  }
  if(room.scores.filter(row=>row.total===room.scores[0].total).length>1){
    section.append(node('small','总额并列时，先比较获得地盘奖励的数量。'));
  }
}
