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
  // Opponents exchanging hidden cards retain the privacy of the original rules.
  if (['offerDiscard','pickDiscard','giveCash'].includes(icon)) return step;
  const publicKind = c => c.kind === 'money' ? 'money'+c.value : c.kind === 'good' ? c.good : c.kind;
  step.gained = hand.filter(c => !player.hand.some(old => old.id === c.id)).map(publicKind);
  const played = type === 'completeJob' || type === 'playAlly' ? command.card : null;
  step.spent = player.hand.filter(c => c.id !== played && !hand.some(next => next.id === c.id)).map(publicKind);
  // Publicly revealed deposits include their denominations.
  if (icon === 'suitcase' || icon === 'backroomDeal') {
    step.deposited = step.spent;
    delete step.spent;
  }
  return step;
}

export function canUndo(state, viewer) {
  const last = state.draft?.steps.at(-1);
  return Boolean(last && (last.note.actor === viewer || state.draft.owner === viewer));
}
