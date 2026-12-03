import * as acquire from './game.mjs';
import * as survive from './survive.mjs';
import * as corleone from './corleone/room.mjs';
import * as harbor from './harbor.mjs';
import {GAMES} from '../public/games.js';

export {GAMES};
const engines = new Map([['acquire', acquire], ['survive', survive], ['harbor', harbor], ['corleone', corleone]]);
export const gameType = state => state?.gameType || 'acquire';
const engine = state => engines.get(gameType(state));
export const decide = (state,...args) => engine(state).decide(state,...args);
export const project = (state,...args) => ({...engine(state).project(state,...args),gameType:gameType(state)});
export const preview = (state,...args) => engine(state).preview(state,...args);
export function replay(events) {
  const type = events[0]?.payload.gameType || 'acquire';
  const rules = engines.get(type);
  if (!rules) throw new Error('Unsupported game type');
  return rules.replay(events);
}
