import * as acquire from './game.mjs';
import * as survive from './survive.mjs';

export const GAMES = [
  {id:'acquire',name:'Acquire',minPlayers:3,maxPlayers:6,path:'/acquire'},
  {id:'survive',name:'逃离绝命岛',minPlayers:2,maxPlayers:5,path:'/survive'}
];
export const gameType = state => state?.gameType || 'acquire';
const engine = state => gameType(state) === 'survive' ? survive : acquire;
export const decide = (state,...args) => engine(state).decide(state,...args);
export const project = (state,...args) => ({...engine(state).project(state,...args),gameType:gameType(state)});
export const preview = (state,...args) => engine(state).preview(state,...args);
export function replay(events) {
  const type = events[0]?.payload.gameType || 'acquire';
  if (!GAMES.some(game=>game.id===type)) throw new Error('Unsupported game type');
  return (type==='survive'?survive:acquire).replay(events);
}
