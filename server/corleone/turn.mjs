// Only public facts cross the room projection. Never include a command's card IDs,
// private offers or discarded job names in the history seen by other families.
export function describeStep(before, after, actor, command) {
  const player = before.players.find(p => p.id === actor);
  const hand = after.players.find(p => p.id === actor).hand;
  const type = command.type;
  const icon = ['useIcon','skipIcon'].includes(type) ? command.icon : null;
  const step = {actor,type};
  if (type === 'place') {
    step.figure = command.figure;
    step.space = command.space;
  }
  if (type === 'completeJob' || type === 'playAlly') {
    const card = [...player.hand, ...before.publicJobs].find(c => c?.id === command.card);
    step.cardType = card.type;
  }
  if (icon) step.icon = icon;
  if (after.river?.length > (before.river?.length ?? 0)) {
    step.removed = after.river.slice(before.river?.length ?? 0).map(p=>({figure:p.figure,space:p.space}));
  }
  const publicKind = c => c.kind === 'money' ? 'money'+c.value : c.kind === 'good' ? c.good : c.kind;
  // A private transfer can finish a job and pay its public bounty in the same step.
  if (['offerDiscard','pickDiscard','giveCash'].includes(icon)) {
    const reward = before.action.groups.find(g => g.jobReward);
    if (reward && !after.action?.groups.some(g => g.jobReward)) {
      const oldHand = before.players.find(p => p.id === reward.id).hand;
      const newHand = after.players.find(p => p.id === reward.id).hand;
      const gained = newHand.filter(c => c.kind === 'money' && !oldHand.some(old => old.id === c.id)
        && !(icon === 'giveCash' && command.cards.includes(c.id))).map(publicKind);
      if (gained.length) {
        if (actor === reward.id) step.gained = gained;
        else step.otherIncome = [{id:reward.id,gained,deposited:[]}];
      }
    }
    return step;
  }
  step.gained = hand.filter(c => !player.hand.some(old => old.id === c.id)).map(publicKind);
  const played = type === 'completeJob' || type === 'playAlly' ? command.card : null;
  step.spent = player.hand.filter(c => c.id !== played && !hand.some(next => next.id === c.id)).map(publicKind);
  // Publicly revealed deposits include their denominations.
  if (icon === 'suitcase' || icon === 'backroomDeal') {
    step.deposited = step.spent;
    delete step.spent;
  }
  const otherIncome = [];
  const additions = (old, next) => next.filter(c => !old.some(previous => previous.id === c.id)).map(publicKind);
  for (const previous of before.players.filter(p => p.id !== actor)) {
    const next = after.players.find(p => p.id === previous.id);
    const gained = additions(previous.hand, next.hand);
    const deposited = additions(previous.suitcase, next.suitcase.filter(c => c.kind === 'money'));
    if (gained.length || deposited.length) otherIncome.push({id:next.id,gained,deposited});
  }
  if (otherIncome.length) step.otherIncome = otherIncome;
  const firstPlayerId = after.players[after.first].id;
  if (firstPlayerId !== actor && (before.first !== after.first || type === 'useIcon' && icon === 'first')) {
    step.firstPlayerId = firstPlayerId;
  }
  return step;
}

export function canUndo(state, viewer) {
  const last = state.draft?.steps.at(-1);
  return Boolean(last && (last.note.actor === viewer || state.draft.owner === viewer));
}
