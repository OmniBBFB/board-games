// GDF001 pp. 12, 18, 22. The caller records the resolved draws for replay.
import {randomInt} from 'node:crypto';
import {actRules, openBusiness, setupRules} from '../corleone.mjs';

export function shuffle(cards, nextInt) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = nextInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export function nextAct(game, nextInt = randomInt) {
  if (game.phase !== 'entracte' || game.act >= 4) throw new Error('当前不能换幕');
  const state = structuredClone(game);
  state.act++;
  const act = actRules(state.act);
  const setup = setupRules(state.players.length);
  state.board.placements = [];
  state.river = [];
  for (const player of state.players) {
    player.reserve = [...setup.perFamily.availableFigures, 'consigliere'];
    if (state.act === 4) player.reserve.push('heir');
  }
  for (let i = 0; i < setup.publicJobs; i++) {
    if (state.publicJobs[i]) continue;
    if (!state.decks.jobs.length) {
      state.decks.jobs = state.piles.jobDiscard.splice(0);
      shuffle(state.decks.jobs, nextInt);
    }
    state.publicJobs[i] = state.decks.jobs.pop() ?? null;
  }
  state.piles.removed.push(...state.allies.splice(0));
  if (act.bribery) {
    const allies = state.decks.allies[state.act];
    shuffle(allies, nextInt);
    state.allies = allies.splice(0, setup.publicAllies);
    state.piles.removed.push(...allies.splice(0));
  }
  const tile = state.decks.businesses[act.businessColor].pop();
  if (!tile) throw new Error('缺少本幕开业所需商铺');
  openBusiness(state.board, tile);
  state.phase = 'familyBusiness';
  state.turn = state.first;
  delete state.bids;
  delete state.pickOrder;
  delete state.turf;
  return state;
}
