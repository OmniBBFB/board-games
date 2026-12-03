import * as acquire from './game.mjs';
import * as survive from './survive.mjs';
import * as corleone from './corleone/room.mjs';
import {GAMES} from '../public/games.js';

export {GAMES};
const engines = new Map([['acquire', acquire], ['survive', survive], ['corleone', corleone]]);
export const gameType = state => state?.gameType || 'acquire';
const engine = state => engines.get(gameType(state));
export const decide = (state,...args) => engine(state).decide(state,...args);
export const project = (state,...args) => ({...engine(state).project(state,...args),gameType:gameType(state)});
export const preview = (state,...args) => engine(state).preview(state,...args);
export function replay(events) {
  const type = events[0]?.payload.gameType || 'acquire';
  // Retired rooms can remain in backups and in existing SQLite event streams.
  if (type === 'harbor') return {gameType:type, status:'deleted', players:[], revision:events.length};
  const rules = engines.get(type);
  if (!rules) throw new Error('Unsupported game type');
  return rules.replay(events);
}
