import {randomInt,randomUUID} from 'node:crypto';
import {GameError} from './game.mjs';
import {ISLAND,SERPENT_STARTS,layoutFor} from '../public/island/geometry.js';

export const COLORS=['coral','gold','blue','violet','orange'];
export const VALUES=[1,1,2,2,3,3,4,4,5,5];
// Rulebook p.8: front terrain and back effect are one physical tile.
export const TILE_CONFIGURATION={
  beach:{shark:3,kaiju:3,raft:1,paddles:2,dolphin:3,dice:2,repellent:2},
  forest:{shark:3,kaiju:2,raft:3,whirlpool:2,dolphin:1,dive:2,dice:2,repellent:1},
  mountain:{whirlpool:4,volcano:4}
};
export const ABILITIES=['paddles','dolphin','dive','dice','repellent'];
export const CREATURE_NAMES={serpent:'海蛇',shark:'鲨鱼',kaiju:'怪兽'};
const board=s=>layoutFor(s.layoutVersion??1);
const near=(s,id)=>board(s).neighbours(id);
const rule=(condition,message)=>{if(!condition)throw new GameError(message);};
const own=(s,id)=>s.players.find(p=>p.id===id);
const explorer=(s,id)=>s.explorers.find(p=>p.id===id);
const creature=(s,id)=>s.creatures.find(p=>p.id===id);
const raft=(s,id)=>s.rafts.find(p=>p.id===id);
const remaining=(s,owner)=>s.explorers.filter(p=>p.owner===owner&&p.status==='active');
const peopleAt=(s,cell)=>s.explorers.filter(p=>p.cell===cell&&p.status==='active');
const creaturesAt=(s,cell)=>s.creatures.filter(p=>p.cell===cell);
const raftAt=(s,cell)=>s.rafts.find(p=>p.cell===cell&&cell!==null);
const passengers=(s,id)=>s.explorers.filter(p=>p.status==='active'&&p.raftId===id);
export const terrain=(s,id)=>board(s).rescues.includes(id)?'rescue':s.volcanoCells.includes(id)?'volcano':s.tiles.find(t=>t.cell===id)?.terrain||'water';
const kaijuAt=(s,cell)=>creaturesAt(s,cell).some(c=>c.kind==='kaiju');
const walkable=(s,cell)=>Boolean(board(s).cell[cell])&&terrain(s,cell)!=='volcano'&&!kaijuAt(s,cell);
const water=(s,cell)=>Boolean(board(s).cell[cell])&&terrain(s,cell)==='water';
const emptyWater=(s,cell)=>water(s,cell)&&!raftAt(s,cell)&&!peopleAt(s,cell).length&&!creaturesAt(s,cell).length;
export function controls(s,owner,boat) {
  const counts=Object.fromEntries(s.players.map(p=>[p.id,passengers(s,boat.id).filter(e=>e.owner===p.id).length]));
  return !passengers(s,boat.id).length||counts[owner]>0&&Object.values(counts).every(n=>n<=counts[owner]);
}
export function shuffled(items) {
  const result=[...items];for(let i=result.length-1;i>0;i--){const j=randomInt(i+1);[result[i],result[j]]=[result[j],result[i]];}return result;
}
export function newSetup(s) {
  const tiles=shuffled(Object.entries(TILE_CONFIGURATION).flatMap(([front,backs])=>Object.entries(backs).flatMap(([back,n])=>Array.from({length:n},()=>({id:randomUUID(),terrain:front,back}))))).map((tile,i)=>({...tile,cell:ISLAND[i]}));
  const used=s.players.map(p=>p.color),extra=COLORS.filter(c=>!used.includes(c));
  const explorers=s.players.flatMap((p,i)=>[p.color,...(s.players.length===2?[extra[i]]:[])].flatMap(color=>shuffled(VALUES).map((value,n)=>({id:randomUUID(),owner:p.id,color,value,label:n+1,cell:null,raftId:null,status:'reserve'}))));
  const rafts=Array.from({length:12},(_,i)=>({id:'raft-'+(i+1),cell:null}));
  const creatures=[...SERPENT_STARTS.map((cell,i)=>({id:'serpent-'+(i+1),kind:'serpent',cell})),...Array.from({length:6},(_,i)=>({id:'shark-'+(i+1),kind:'shark',cell:null})),...Array.from({length:2},(_,i)=>({id:'kaiju-'+(i+1),kind:'kaiju',cell:null}))];
  return {layoutVersion:2,tiles,explorers,rafts,creatures};
}
export function applyEvent(state,{type,payload:d}) {
  let s=state;
  if(type==='RoomCreated')s={layoutVersion:2,gameType:'survive',name:d.name,hostId:d.host.id,players:[{id:d.host.id,nickname:d.host.nickname,color:COLORS[0],cards:[]}],status:'lobby',phase:'lobby',revision:0,turn:0,first:0,round:1,steps:3,swam:[],tiles:[],explorers:[],rafts:[],creatures:[],volcanoCells:[],queue:[],response:null,die:null,skill:null,removed:0,lastAction:null};
  else {
    if(!s)throw Error('Island stream must begin with RoomCreated');
    if(type==='PlayerJoined')s.players.push({id:d.player.id,nickname:d.player.nickname,color:COLORS.find(c=>!s.players.some(p=>p.color===c)),cards:[]});
    else if(type==='RoomDeleted'){s.status='deleted';s.phase='deleted';}
    else if(type==='IslandColorChosen')own(s,d.playerId).color=d.color;
    else if(type==='IslandGameStarted'){s.layoutVersion=d.layoutVersion||1;s.tiles=structuredClone(d.tiles);s.explorers=structuredClone(d.explorers);s.rafts=structuredClone(d.rafts);s.creatures=structuredClone(d.creatures);s.first=d.first;s.turn=d.first;s.status='playing';s.phase='setupExplorers';s.setupRafts={};}
    else if(type==='IslandExplorerPlaced'){const p=explorer(s,d.id);p.cell=d.cell;p.status='active';s.lastAction={kind:'place',cell:d.cell,pieceId:d.id};}
    else if(type==='IslandRaftPlaced'){raft(s,d.id).cell=d.cell;s.setupRafts[d.owner]=(s.setupRafts[d.owner]||0)+1;s.lastAction={kind:'raft',cell:d.cell,pieceId:d.id};}
    else if(type==='IslandPhaseChanged'){s.phase=d.phase;s.response=d.response||null;}
    else if(type==='IslandSetupTurnChanged')s.turn=d.turn;
    else if(type==='IslandActionSpent'){s.steps-=d.count;if(d.swimmer)s.swam.push(d.swimmer);}
    else if(type==='IslandExplorerMoved'){const p=explorer(s,d.id);p.cell=d.cell;p.raftId=d.raftId||null;if(board(s).rescues.includes(d.cell)){p.status='rescued';p.cell=null;p.raftId=null;}s.lastAction={kind:p.status==='rescued'?'rescue':'move',cell:d.cell,from:d.from,pieceId:d.id};}
    else if(type==='IslandRaftMoved'){const boat=raft(s,d.id);boat.cell=d.cell;for(const p of passengers(s,d.id))p.cell=d.cell;s.lastAction={kind:'sail',cell:d.cell,from:d.from,pieceId:d.id};}
    else if(type==='IslandExplorerBoarded')explorer(s,d.id).raftId=d.raftId;
    else if(type==='IslandExplorersEliminated'){for(const id of d.ids){const p=explorer(s,id);p.cell=null;p.raftId=null;p.status='eliminated';}s.lastAction={kind:'attack',cell:d.cell};}
    else if(type==='IslandRaftDestroyed'){for(const p of passengers(s,d.id))p.raftId=null;raft(s,d.id).cell=null;}
    else if(type==='IslandCreatureMoved'){const c=creature(s,d.id);c.cell=d.cell;s.lastAction={kind:c.kind,cell:d.cell,from:d.from,pieceId:d.id};}
    else if(type==='IslandCreatureRemoved')creature(s,d.id).cell=null;
    else if(type==='IslandTileSunk'){s.tiles=s.tiles.filter(t=>t.id!==d.id);s.removed++;s.lastAction={kind:'sink',cell:d.cell,terrain:d.terrain};}
    else if(type==='IslandAbilityGained')own(s,d.owner).cards.push({...d.card});
    else if(type==='IslandAbilityUsed'){const p=own(s,d.owner);p.cards=p.cards.filter(card=>card.id!==d.id);s.lastAction={kind:d.kind,cell:d.cell||null};}
    else if(type==='IslandEffectRevealed'){s.lastEffect={kind:d.kind,cell:d.cell,revision:s.revision+1};}
    else if(type==='IslandVolcanoErupted')s.volcanoCells.push(d.cell);
    else if(type==='IslandResolutionQueued'){s.queue=structuredClone(d.tasks);s.resumePhase=d.resumePhase;}
    else if(type==='IslandTaskFinished')s.queue.shift();
    else if(type==='IslandTaskReplaced')s.queue.splice(0,1,...structuredClone(d.tasks));
    else if(type==='IslandReactionPassed')s.queue[0].declined.push(d.owner);
    else if(type==='IslandRelocationChosen')s.queue[0].items=s.queue[0].items.filter(item=>item.id!==d.id);
    else if(type==='IslandDieRolled'){s.die={kind:d.kind,remaining:d.kind==='serpent'?1:2,moved:false,pieceId:null,resume:d.resume};s.lastRoll={kind:d.kind,revision:s.revision+1};}
    else if(type==='IslandCreatureStepSpent'){s.die.remaining--;s.die.moved=true;s.die.pieceId=d.id;}
    else if(type==='IslandDieCompleted')s.die=null;
    else if(type==='IslandSkillStarted')s.skill={kind:d.kind,pieceId:d.pieceId,remaining:2,moved:false};
    else if(type==='IslandSkillStepSpent'){s.skill.remaining--;s.skill.moved=true;}
    else if(type==='IslandSkillCompleted')s.skill=null;
    else if(type==='IslandRisingWatersStarted')s.sinksLeft=d.count;
    else if(type==='IslandSinkSpent')s.sinksLeft--;
    else if(type==='IslandTurnStarted'){s.turn=d.turn;s.round=d.round;s.steps=3;s.swam=[];s.noAdventurers=d.noAdventurers;s.phase='action';s.die=null;s.skill=null;}
    else if(type==='IslandGameFinished'){s.status='finished';s.phase='finished';s.results=d.results;s.endReason=d.reason;s.queue=[];s.response=null;s.skill=null;s.die=null;}
    else throw Error('Unsupported island event: '+type);
  }
  s.revision++;return s;
}
export const replay=events=>events.reduce((s,event)=>applyEvent(s,event),null);
export function actingPlayer(s) {
  if(s.status==='lobby')return s.hostId;
  if(s.status!=='playing')return null;
  return s.phase==='response'?s.response.owner:s.players[s.turn].id;
}
function affected(s,c) {
  const people=peopleAt(s,c.cell);
  if(c.kind==='shark')return people.filter(p=>!p.raftId);
  return people;
}
function interacts(s,c) {
  return affected(s,c).length>0||(c.kind!=='shark'&&Boolean(raftAt(s,c.cell)))||(c.kind==='kaiju'&&creaturesAt(s,c.cell).some(other=>other.id!==c.id));
}
function creatureDestinations(s,c) {
  return near(s,c.cell).filter(id=>c.kind==='kaiju'?Boolean(board(s).cell[id])&&!['rescue','volcano'].includes(terrain(s,id)):water(s,id)&&!kaijuAt(s,id));
}
function explorerDestination(s,p,to,{free=false}={}) {
  if(!p||p.status!=='active'||!walkable(s,to)||!near(s,p.cell).includes(to))return null;
  const boat=raftAt(s,to),aboard=boat&&passengers(s,boat.id).length<3?boat.id:null;
  const swim=(terrain(s,p.cell)==='water'&&!p.raftId)||(terrain(s,to)==='water'&&!aboard);
  if(!free&&swim&&s.swam.includes(p.id))return null;
  return {raftId:aboard,swim};
}
const boatDestinations=(s,boat)=>near(s,boat.cell).filter(id=>water(s,id)&&!kaijuAt(s,id)&&!raftAt(s,id));

export function decide(state,actor,command,{setup,dice}={}) {
  rule(state&&own(state,actor),'你不是这间朋友房的成员。');
  const s=structuredClone(state),events=[];
  const emit=(type,payload={})=>{const event={type,payload};events.push(event);applyEvent(s,event);};
  rule(s.status!=='deleted','这间牌桌已删除。');
  if(command.type==='deleteRoom'){if(actor!==s.hostId)throw new GameError('只有房主可以删除牌桌。',403);emit('RoomDeleted',{playerId:actor});return events;}
  if(command.type==='setColor'){
    rule(s.status==='lobby'&&COLORS.includes(command.color)&&!s.players.some(p=>p.id!==actor&&p.color===command.color),'请选择尚未使用的颜色。');emit('IslandColorChosen',{playerId:actor,color:command.color});return events;
  }
  if(command.type==='start'){
    rule(s.status==='lobby'&&actor===s.hostId,'只有房主可以开始尚未开局的牌桌。');rule(s.players.length>=2&&s.players.length<=5,'逃离绝命岛需要 2–5 位玩家。');
    const first=command.firstPlayerId?s.players.findIndex(p=>p.id===command.firstPlayerId):0;rule(first>=0,'请选择已入座的先手玩家。');
    emit('IslandGameStarted',{...(setup||newSetup(s)),first});return events;
  }
  rule(s.status==='playing','当前没有正在进行的对局。');
  rule(actingPlayer(s)===actor,'请等待当前玩家完成操作。');
  const player=own(s,actor),currentOwner=()=>s.players[s.turn].id;
  const phase=value=>emit('IslandPhaseChanged',{phase:value});
  function finishIfNeeded() {
    if(s.status!=='playing'||s.phase.startsWith('setup'))return false;
    if(s.volcanoCells.length<3&&s.explorers.some(p=>p.status==='active'))return false;
    const results=s.players.map(p=>({playerId:p.id,score:s.explorers.filter(e=>e.owner===p.id&&e.status==='rescued').reduce((n,e)=>n+e.value,0),rescued:s.explorers.filter(e=>e.owner===p.id&&e.status==='rescued').length}));
    emit('IslandGameFinished',{reason:s.volcanoCells.length>=3?'volcanoes':'allResolved',results:results.map(p=>({...p,rank:1+results.filter(q=>q.score>p.score).length})).sort((a,b)=>a.rank-b.rank)});return true;
  }
  function beginTurn(turn,round) {emit('IslandTurnStarted',{turn,round,noAdventurers:!remaining(s,s.players[turn].id).length});}
  function nextTurn() {const turn=(s.turn+1)%s.players.length;beginTurn(turn,s.round+(turn===s.first?1:0));}
  function resume(target) {
    if(finishIfNeeded())return;
    if(target==='endTurn')nextTurn();
    else if(target==='afterSink'){if(s.sinksLeft>0)phase('sink');else phase('roll');}
    else if(target==='afterCreature'){
      if(s.die?.remaining>0&&s.die.pieceId&&creature(s,s.die.pieceId)?.cell&&creatureDestinations(s,creature(s,s.die.pieceId)).length)phase('creature');
      else completeDie();
    }else if(target==='afterSkill'){
      const skill=s.skill,piece=skill?.kind==='dolphin'?explorer(s,skill.pieceId):raft(s,skill?.pieceId);
      const canContinue=piece?.cell&&(skill?.kind==='dolphin'?water(s,piece.cell)&&!piece.raftId&&near(s,piece.cell).some(to=>explorerDestination(s,piece,to,{free:true})):controls(s,currentOwner(),piece)&&boatDestinations(s,piece).length>0);
      if(skill&&skill.remaining>0&&canContinue)phase('skillMove');
      else{if(s.skill)emit('IslandSkillCompleted');phase('action');}
    }else phase(target);
  }
  function completeDie() {const target=s.die?.resume||'endTurn';emit('IslandDieCompleted');resume(target);}
  function rollDie(target) {
    const kind=dice||['serpent','shark','kaiju'][randomInt(3)];rule(['serpent','shark','kaiju'].includes(kind),'生物骰子无效。');emit('IslandDieRolled',{kind,resume:target});
    if(s.creatures.some(c=>c.kind===kind&&c.cell&&creatureDestinations(s,c).length))phase('creature');else completeDie();
  }
  function queue(tasks,target) {emit('IslandResolutionQueued',{tasks,resumePhase:target});drain();}
  function replace(tasks) {emit('IslandTaskReplaced',{tasks});}
  function encounter(cell,mover=null) {return {kind:'encounter',cell,mover};}
  function boardTask(cell) {return {kind:'boarding',cell};}
  function killPeople(ids,cell) {if(ids.length)emit('IslandExplorersEliminated',{ids,cell});}
  function destroyRafts(cell) {for(const boat of s.rafts.filter(b=>b.cell===cell))emit('IslandRaftDestroyed',{id:boat.id});}
  function drain() {
    let guard=0;
    while(s.queue.length&&s.status==='playing'){
      if(++guard>300)throw Error('Island resolution did not converge');
      const task=s.queue[0];
      if(task.kind==='boarding'){
        const boat=raftAt(s,task.cell),swimmers=peopleAt(s,task.cell).filter(p=>!p.raftId),free=boat?3-passengers(s,boat.id).length:0;
        if(free>0&&swimmers.length>free){phase('boarding');return;}
        if(free>0)for(const p of swimmers)emit('IslandExplorerBoarded',{id:p.id,raftId:boat.id});
        emit('IslandTaskFinished');
      }else if(task.kind==='encounter'){
        const candidates=creaturesAt(s,task.cell).filter(c=>interacts(s,c));
        const moving=task.mover&&creature(s,task.mover);
        const choices=moving?.kind==='kaiju'&&candidates.some(c=>c.id===moving.id)?[moving]:candidates;
        if(choices.length>1){phase('interactionOrder');return;}
        replace(choices.length?[{kind:'attack',creatureId:choices[0].id,cell:task.cell,declined:[]}]:[]);
      }else if(task.kind==='attack'){
        const c=creature(s,task.creatureId);
        if(!c?.cell||c.cell!==task.cell||!interacts(s,c)){emit('IslandTaskFinished');continue;}
        const impacted=affected(s,c),order=[...s.players.slice(s.turn),...s.players.slice(0,s.turn)];
        const respondent=c.kind!=='serpent'&&order.find(p=>impacted.some(e=>e.owner===p.id)&&p.cards.length&&!task.declined.includes(p.id));
        if(respondent){emit('IslandPhaseChanged',{phase:'response',response:{owner:respondent.id,creatureId:c.id,cell:c.cell}});return;}
        if(c.kind==='serpent'){killPeople(impacted.map(p=>p.id),c.cell);destroyRafts(c.cell);emit('IslandTaskFinished');}
        else if(c.kind==='shark'){killPeople(impacted.map(p=>p.id),c.cell);emit('IslandTaskFinished');}
        else{
          destroyRafts(c.cell);
          const items=[...peopleAt(s,c.cell).map(p=>({id:p.id,type:'explorer',from:c.cell})),...creaturesAt(s,c.cell).filter(other=>other.id!==c.id).map(other=>({id:other.id,type:'creature',from:c.cell}))];
          replace(items.length?[{kind:'relocation',items}]:[]);
        }
      }else if(task.kind==='relocation'){
        const items=task.items.filter(item=>item.type==='explorer'?explorer(s,item.id)?.status==='active'&&explorer(s,item.id).cell===item.from:creature(s,item.id)?.cell===item.from);
        if(!items.length)emit('IslandTaskFinished');
        else if(items.length!==task.items.length)replace([{kind:'relocation',items}]);
        else{phase('relocation');return;}
      }else if(task.kind==='tileEffect'){
        emit('IslandTaskFinished');
        if(ABILITIES.includes(task.back))emit('IslandAbilityGained',{owner:currentOwner(),card:{id:task.id,kind:task.back}});
        else {
          emit('IslandEffectRevealed',{kind:task.back,cell:task.cell});
          const extra=[];
          if(task.back==='volcano'){
            killPeople(peopleAt(s,task.cell).map(p=>p.id),task.cell);for(const c of creaturesAt(s,task.cell))emit('IslandCreatureRemoved',{id:c.id});emit('IslandVolcanoErupted',{cell:task.cell});
          }else if(task.back==='whirlpool'){
            const cells=[task.cell,...near(s,task.cell).filter(id=>water(s,id))];
            for(const cell of cells){killPeople(peopleAt(s,cell).map(p=>p.id),cell);destroyRafts(cell);for(const c of creaturesAt(s,cell))emit('IslandCreatureRemoved',{id:c.id});}
          }else if(task.back==='raft')extra.push({kind:'spawnRaft',cell:task.cell});
          else extra.push({kind:'spawnCreature',creatureKind:task.back,cell:task.cell});
          if(extra.length)emit('IslandResolutionQueued',{tasks:[...extra,...s.queue],resumePhase:s.resumePhase});
        }
      }else if(task.kind==='spawnCreature'){
        if(kaijuAt(s,task.cell)&&task.creatureKind!=='kaiju'){emit('IslandTaskFinished');continue;}
        const reserve=s.creatures.find(c=>c.kind===task.creatureKind&&!c.cell);
        if(!reserve){phase('summon');return;}
        emit('IslandCreatureMoved',{id:reserve.id,cell:task.cell,from:null});replace([encounter(task.cell,reserve.id)]);
      }else if(task.kind==='spawnRaft'){
        if(kaijuAt(s,task.cell)||raftAt(s,task.cell)){emit('IslandTaskFinished');continue;}
        const reserve=s.rafts.find(b=>!b.cell);
        if(reserve){emit('IslandRaftMoved',{id:reserve.id,cell:task.cell,from:null});replace([boardTask(task.cell),encounter(task.cell)]);}
        else if(s.rafts.some(b=>!passengers(s,b.id).length)){phase('summonRaft');return;}
        else emit('IslandTaskFinished');
      }else throw Error('Unknown island resolution task');
      if(finishIfNeeded())return;
    }
    if(s.status==='playing')resume(s.resumePhase);
  }
  function moveExplorer(p,to,free=false) {
    const destination=explorerDestination(s,p,to,{free});rule(destination,'这个目的地不可到达，或本回合已游泳。');
    emit('IslandExplorerMoved',{id:p.id,from:p.cell,cell:to,raftId:destination.raftId});return destination;
  }
  function nextSetup() {
    const reserve=s.explorers.filter(p=>p.status==='reserve');
    if(!reserve.length){phase('setupRafts');emit('IslandSetupTurnChanged',{turn:s.first});return;}
    let turn=s.turn;do{turn=(turn+1)%s.players.length;}while(!reserve.some(p=>p.owner===s.players[turn].id));emit('IslandSetupTurnChanged',{turn});
  }
  if(command.type==='placeExplorer'){
    rule(s.phase==='setupExplorers','当前不是布置冒险者的阶段。');const p=explorer(s,command.pieceId);
    rule(p?.owner===actor&&p.status==='reserve','请选择你尚未放置的冒险者。');rule(s.tiles.some(t=>t.cell===command.to),'请放在出发岛的地块上。');
    const cap=s.players.length===5&&s.explorers.filter(e=>e.status==='active').length>=40?2:1;
    rule(peopleAt(s,command.to).length<cap,'布置时请先选择空地；五人局最后十个棋子可叠放。');emit('IslandExplorerPlaced',{id:p.id,cell:command.to});nextSetup();
  }else if(command.type==='placeRaft'){
    rule(s.phase==='setupRafts','当前不是布置木筏的阶段。');rule(emptyWater(s,command.to)&&near(s,command.to).some(id=>s.tiles.some(t=>t.cell===id)),'木筏需要放在紧邻出发岛的空海水格。');
    const boat=s.rafts.find(b=>!b.cell);rule(boat,'没有可用的木筏。');emit('IslandRaftPlaced',{id:boat.id,cell:command.to,owner:actor});
    const quota=s.players.length===2?4:2;
    if(s.players.every(p=>(s.setupRafts[p.id]||0)>=quota))beginTurn(s.first,1);
    else{let turn=s.turn;do{turn=(turn+1)%s.players.length;}while((s.setupRafts[s.players[turn].id]||0)>=quota);emit('IslandSetupTurnChanged',{turn});}
  }else if(command.type==='move'){
    rule(['action','skillMove'].includes(s.phase),'当前不能移动冒险者或木筏。');
    const skill=s.phase==='skillMove'?s.skill:null,p=explorer(s,command.pieceId),boat=raft(s,command.pieceId);
    if(skill)rule(skill.pieceId===command.pieceId,'请继续移动选定的棋子或木筏。');
    else rule(s.steps>0&&remaining(s,actor).length,'本回合没有可用的移动步数。');
    if(p){
      rule(p.owner===actor,'只能主动移动自己的冒险者。');if(skill)rule(skill.kind==='dolphin','此技能不能移动冒险者。');
      const dest=moveExplorer(p,command.to,Boolean(skill));if(!skill)emit('IslandActionSpent',{count:1,swimmer:dest.swim?p.id:null});
    }else{
      rule(boat?.cell&&controls(s,actor,boat),'只能移动空木筏或你控制的木筏。');if(skill)rule(skill.kind==='paddles','此技能不能移动木筏。');rule(boatDestinations(s,boat).includes(command.to),'木筏只能进入相邻、没有其他木筏的海水格。');
      emit('IslandRaftMoved',{id:boat.id,from:boat.cell,cell:command.to});if(!skill)emit('IslandActionSpent',{count:1});
    }
    if(skill)emit('IslandSkillStepSpent');
    queue([boardTask(command.to),encounter(command.to)],skill?'afterSkill':'action');
  }else if(command.type==='endAction'){
    rule(s.phase==='action','请先完成当前阶段。');emit('IslandRisingWatersStarted',{count:s.noAdventurers?2:1});phase('sink');
  }else if(command.type==='sink'){
    rule(s.phase==='sink','当前不是涨水阶段。');const rank={beach:0,forest:1,mountain:2},thin=Math.min(...s.tiles.map(t=>rank[t.terrain])),tile=s.tiles.find(t=>t.cell===command.to);
    rule(tile&&rank[tile.terrain]===thin,'请移除场上最薄的一类地块：先沙滩，再森林，最后山地。');emit('IslandTileSunk',{id:tile.id,cell:tile.cell,terrain:tile.terrain});emit('IslandSinkSpent');
    queue([boardTask(tile.cell),encounter(tile.cell),{kind:'tileEffect',...tile}],'afterSink');
  }else if(command.type==='roll'){
    rule(s.phase==='roll','当前不能投生物骰子。');rollDie('endTurn');
  }else if(command.type==='moveCreature'){
    rule(s.phase==='creature'&&s.die,'当前不需要移动生物。');const c=creature(s,command.pieceId);
    rule(c?.cell&&c.kind===s.die.kind&&(!s.die.pieceId||s.die.pieceId===c.id),'请选择骰子指定的生物；第二步不能更换生物。');rule(creatureDestinations(s,c).includes(command.to),'生物不能进入这个格子。');
    emit('IslandCreatureMoved',{id:c.id,from:c.cell,cell:command.to});emit('IslandCreatureStepSpent',{id:c.id});
    const stop=interacts(s,c);if(stop&&s.die.remaining>0)emit('IslandCreatureStepSpent',{id:c.id});queue([encounter(c.cell,c.id)],'afterCreature');
  }else if(command.type==='finishCreature'){
    rule(s.phase==='creature'&&s.die?.moved,'生物必须先移动至少一格。');completeDie();
  }else if(command.type==='finishSkill'){
    rule(s.phase==='skillMove'&&s.skill?.moved,'技能至少需要移动一格。');emit('IslandSkillCompleted');phase('action');
  }else if(command.type==='useAbility'){
    rule(s.phase==='action','请在自己的行动阶段使用技能。');const card=player.cards.find(c=>c.id===command.cardId);rule(card&&card.kind!=='repellent','请选择可在行动阶段使用的技能。');
    const c=creature(s,command.pieceId),p=explorer(s,command.pieceId),boat=raft(s,command.pieceId);
    if(card.kind==='paddles')rule(boat?.cell&&controls(s,actor,boat)&&boatDestinations(s,boat).length,'请选择空木筏或你控制的可移动木筏。');
    if(card.kind==='dolphin')rule(p?.owner===actor&&p.status==='active'&&water(s,p.cell)&&!p.raftId&&near(s,p.cell).some(to=>explorerDestination(s,p,to,{free:true})),'海豚只能帮助你的一名水中冒险者。');
    if(card.kind==='dive')rule(c?.cell&&emptyWater(s,command.to),'潜水需要把场上的生物移到一个空海水格。');
    emit('IslandAbilityUsed',{id:card.id,owner:actor,kind:card.kind});
    if(card.kind==='dice')rollDie('action');
    else if(card.kind==='dive')emit('IslandCreatureMoved',{id:c.id,from:c.cell,cell:command.to});
    else{emit('IslandSkillStarted',{kind:card.kind,pieceId:command.pieceId});phase('skillMove');}
  }else if(command.type==='respond'){
    rule(s.phase==='response'&&s.queue[0]?.kind==='attack','当前没有待响应的攻击。');
    if(command.cardId){
      const card=player.cards.find(c=>c.id===command.cardId);rule(card?.kind==='repellent','这块技能不能反制攻击。');const c=creature(s,s.response.creatureId);rule(c&&c.kind!=='serpent','这种生物不能被驱赶。');
      emit('IslandAbilityUsed',{id:card.id,owner:actor,kind:card.kind,cell:c.cell});emit('IslandCreatureRemoved',{id:c.id});emit('IslandTaskFinished');
    }else emit('IslandReactionPassed',{owner:actor});drain();
  }else if(command.type==='chooseInteraction'){
    rule(s.phase==='interactionOrder','当前不需要选择生物结算顺序。');const task=s.queue[0],c=creature(s,command.pieceId);rule(c?.cell===task.cell&&interacts(s,c),'请选择同格需要结算的生物。');
    replace([{kind:'attack',creatureId:c.id,cell:task.cell,declined:[]},encounter(task.cell)]);drain();
  }else if(command.type==='boardExplorer'){
    rule(s.phase==='boarding','当前不需要选择登船顺序。');const task=s.queue[0],boat=raftAt(s,task.cell),p=explorer(s,command.pieceId);
    rule(p?.status==='active'&&p.cell===task.cell&&!p.raftId&&boat&&passengers(s,boat.id).length<3,'请选择同格尚未登船的冒险者。');emit('IslandExplorerBoarded',{id:p.id,raftId:boat.id});drain();
  }else if(command.type==='relocate'){
    rule(s.phase==='relocation','当前不需要推开棋子。');const task=s.queue[0],item=task.items.find(p=>p.id===command.pieceId);rule(item,'请选择待推开的棋子。');
    const path=command.path||[command.to];rule(Array.isArray(path)&&path.length>0&&path.every(id=>typeof id==='string'),'请选择推开的目的地。');
    if(item.type==='explorer'){
      rule(path.length===1,'冒险者被推到相邻一格。');const p=explorer(s,item.id);moveExplorer(p,path[0],true);
    }else{
      const c=creature(s,item.id);rule(path.length<=(c.kind==='serpent'?1:2),'超过生物的移动距离。');
      for(let i=0;i<path.length;i++){rule(creatureDestinations(s,c).includes(path[i]),'推开的生物必须遵循自己的移动规则。');emit('IslandCreatureMoved',{id:c.id,from:c.cell,cell:path[i]});rule(i===path.length-1||!interacts(s,c),'生物遇到会影响的对象后立即停止。');}
    }
    emit('IslandRelocationChosen',{id:item.id});const cell=path.at(-1);emit('IslandResolutionQueued',{tasks:[boardTask(cell),encounter(cell,item.type==='creature'?item.id:null),...s.queue],resumePhase:s.resumePhase});drain();
  }else if(command.type==='summon'){
    rule(['summon','summonRaft'].includes(s.phase),'当前不需要选择替换的生物或木筏。');const task=s.queue[0];
    if(s.phase==='summon'){
      const c=creature(s,command.pieceId);rule(c?.cell&&c.kind===task.creatureKind,'请选择对应种类的生物。');emit('IslandCreatureMoved',{id:c.id,from:c.cell,cell:task.cell});replace([encounter(task.cell,c.id)]);
    }else{const boat=raft(s,command.pieceId);rule(boat?.cell&&!passengers(s,boat.id).length,'只能移动空木筏。');emit('IslandRaftMoved',{id:boat.id,from:boat.cell,cell:task.cell});replace([boardTask(task.cell),encounter(task.cell)]);}
    drain();
  }else throw new GameError('不支持的逃离绝命岛操作。');
  finishIfNeeded();return events;
}

export function legalMoves(s,owner) {
  if(s.status!=='playing'||actingPlayer(s)!==owner)return [];
  if(s.phase==='action'&&s.steps>0&&remaining(s,owner).length)return [
    ...remaining(s,owner).flatMap(p=>near(s,p.cell).filter(to=>explorerDestination(s,p,to)).map(to=>({type:'move',pieceId:p.id,to}))),
    ...s.rafts.filter(b=>b.cell&&controls(s,owner,b)).flatMap(b=>boatDestinations(s,b).map(to=>({type:'move',pieceId:b.id,to})))
  ];
  if(s.phase==='skillMove'){
    const skill=s.skill,p=explorer(s,skill.pieceId),boat=raft(s,skill.pieceId);
    return (p?near(s,p.cell).filter(to=>explorerDestination(s,p,to,{free:true})):controls(s,owner,boat)?boatDestinations(s,boat):[]).map(to=>({type:'move',pieceId:skill.pieceId,to}));
  }
  if(s.phase==='creature')return s.creatures.filter(c=>c.cell&&c.kind===s.die.kind&&(!s.die.pieceId||s.die.pieceId===c.id)).flatMap(c=>creatureDestinations(s,c).map(to=>({type:'moveCreature',pieceId:c.id,to})));
  return [];
}
export function project(s,viewer) {
  if(s.status==='deleted')throw new GameError('这间牌桌已由房主删除。',410);
  const p=own(s,viewer);if(!p)throw new GameError('你不是这间朋友房的成员。',403);
  const active=actingPlayer(s)===viewer,task=s.queue[0],rank={beach:0,forest:1,mountain:2};
  let choices=[];
  if(active&&s.phase==='setupExplorers'){
    const cap=s.players.length===5&&s.explorers.filter(e=>e.status==='active').length>=40?2:1;choices=s.tiles.filter(t=>peopleAt(s,t.cell).length<cap).map(t=>t.cell);
  }else if(active&&s.phase==='setupRafts')choices=board(s).cells.filter(c=>emptyWater(s,c.id)&&near(s,c.id).some(id=>s.tiles.some(t=>t.cell===id))).map(c=>c.id);
  else if(active&&s.phase==='sink'){const thin=Math.min(...s.tiles.map(t=>rank[t.terrain]));choices=s.tiles.filter(t=>rank[t.terrain]===thin).map(t=>t.cell);}
  else if(active&&s.phase==='boarding')choices=peopleAt(s,task.cell).filter(e=>!e.raftId).map(e=>e.id);
  else if(active&&s.phase==='interactionOrder')choices=creaturesAt(s,task.cell).filter(c=>interacts(s,c)).map(c=>c.id);
  else if(active&&s.phase==='summon')choices=s.creatures.filter(c=>c.cell&&c.kind===task.creatureKind).map(c=>c.id);
  else if(active&&s.phase==='summonRaft')choices=s.rafts.filter(b=>b.cell&&!passengers(s,b.id).length).map(b=>b.id);
  const relocations=active&&s.phase==='relocation'?task.items.map(item=>({id:item.id,type:item.type,paths:item.type==='explorer'?near(s,item.from).filter(to=>explorerDestination(s,explorer(s,item.id),to,{free:true})).map(to=>[to]):creatureDestinations(s,creature(s,item.id)).flatMap(to=>{
    const first=[to],c=creature(s,item.id),copy=structuredClone(s);creature(copy,c.id).cell=to;
    return c.kind==='serpent'||interacts(copy,creature(copy,c.id))?[first]:[first,...creatureDestinations(copy,creature(copy,c.id)).map(end=>[to,end])];
  })})):[];
  return {layoutVersion:s.layoutVersion??1,name:s.name,gameType:'survive',hostId:s.hostId,status:s.status,phase:s.phase,revision:s.revision,round:s.round,turnPlayerId:s.players[s.turn]?.id,actingPlayerId:actingPlayer(s),steps:s.steps,swam:[...s.swam],volcanoes:s.volcanoCells.length,volcanoCells:[...s.volcanoCells],remainingTiles:s.tiles.length,
    tiles:s.tiles.map(t=>({cell:t.cell,terrain:t.terrain})),explorers:s.explorers.map(e=>({id:e.id,owner:e.owner,color:e.color,label:e.label,cell:e.cell,raftId:e.raftId,status:e.status})),rafts:structuredClone(s.rafts),creatures:structuredClone(s.creatures),
    players:s.players.map(player=>({id:player.id,nickname:player.nickname,color:player.color,cardCount:player.cards.length,rescued:s.explorers.filter(e=>e.owner===player.id&&e.status==='rescued').length,remaining:remaining(s,player.id).length})),
    self:{id:viewer,cards:structuredClone(p.cards),reserve:s.phase==='setupExplorers'?s.explorers.filter(e=>e.owner===viewer&&e.status==='reserve').map(e=>({id:e.id,color:e.color,label:e.label,value:e.value})):[],moves:legalMoves(s,viewer),choices,relocations,
      abilityTargets:active&&s.phase==='action'?{
        paddles:s.rafts.filter(b=>b.cell&&controls(s,viewer,b)&&boatDestinations(s,b).length).map(b=>b.id),
        dolphin:remaining(s,viewer).filter(e=>water(s,e.cell)&&!e.raftId&&near(s,e.cell).some(to=>explorerDestination(s,e,to,{free:true}))).map(e=>e.id),
        dive:s.creatures.filter(c=>c.cell).map(c=>c.id),emptyWater:board(s).cells.filter(c=>emptyWater(s,c.id)).map(c=>c.id)
      }:{}},
    response:s.response?{...s.response}:null,die:s.die?{...s.die}:null,skill:s.skill?{...s.skill}:null,lastAction:s.lastAction?{...s.lastAction}:null,lastEffect:s.lastEffect?{...s.lastEffect}:null,lastRoll:s.lastRoll?{...s.lastRoll}:null,sinksLeft:s.sinksLeft||0,
    results:s.results?structuredClone(s.results):null,endReason:s.endReason||null};
}
export function preview(){throw new GameError('游戏进行中不能查看冒险者分值或预览得分。',403);}
