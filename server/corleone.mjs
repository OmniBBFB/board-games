import ledger from './corleone/rules.json' with {type: 'json'};

const {rules} = ledger;

// CMON GDF001, pp. 8–9. Businesses placed here precede Act I's opening.
export function setupRules(playerCount) {
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 5) {
    throw new RangeError('需要 2 至 5 名玩家');
  }
  return structuredClone(rules.setup.value[playerCount - 2]);
}

// GDF001 pp. 10–11, 15. The park has only a business back and no control stack.
export const turfNames = rules.turfs.value;

// Round spaces on the printed board, north to south, west to east within each row.
// The two Queens/Brooklyn spaces are separate legal placements.
const familySpaces = rules.familySpaces.value;

export function createBoard(playerCount) {
  setupRules(playerCount);
  return {
    playerCount,
    turfs: turfNames.map((name, index) => ({
      id: index + 1, name, control: [], businesses: [`printed-${index + 1}`],
    })),
    placements: [],
  };
}

// GDF001 pp. 8, 10, 12, 22. Tile identities come from the shuffled decks.
export function openBusiness(board, tile) {
  const turf = board.turfs.find(turf => turf.businesses.length === 1);
  if (!turf) throw new Error('所有街区均已有新增商铺');
  turf.businesses.push(tile);
  return turf.id;
}

export function actRules(act) {
  if (!Number.isInteger(act) || act < 1 || act > 4) throw new RangeError('幕数应为 1 至 4');
  return {...rules.acts.value[act - 1]};
}

// Returns the businesses whose abilities may be used. Callers resolve ability choices.
// family=null denotes neutral influence even when a player moves an ally figure.
export function placeFigure(board, {family, figure, space}) {
  const front = ['thug', 'unionBoss'].includes(figure);
  if (!front && !['don', 'consigliere', 'heir', 'mayor', 'policeChief'].includes(figure)) {
    throw new Error('未知人物');
  }
  if (['mayor', 'policeChief', 'unionBoss'].includes(figure) !== (family === null)) {
    throw new Error('人物阵营不符');
  }
  const neutral = family === null;
  const previous = neutral && board.placements.find(p => p.figure === figure);
  if (figure === 'policeChief') {
    if (!board.turfs.some(t => t.id === space)) throw new Error('街区无效');
    if (previous) board.placements.splice(board.placements.indexOf(previous), 1);
    board.placements.push({family, figure, space: null, turfs: [space]});
    return {side: null, businesses: []};
  }
  const turf = front && board.turfs.find(turf => turf.businesses.includes(space));
  if (!front && board.playerCount === 2 && rules.threePlusSpaces.value.includes(space)) {
    throw new Error('该站位需要至少三名玩家');
  }
  const adjacent = front ? turf && [turf.id] : familySpaces[space];
  if (!adjacent || (!front && !Number.isInteger(space))) throw new Error('站位无效');
  if (board.placements.some(p => p.space === space)) throw new Error('站位已占用');
  const businesses = front ? [space] : adjacent.flatMap(id =>
    id === 'park' ? ['park'] : board.turfs[id - 1].businesses);
  if (previous) board.placements.splice(board.placements.indexOf(previous), 1);
  board.placements.push({family, figure, space, turfs: adjacent.filter(Number.isInteger)});
  return {side: front ? 'front' : 'back', businesses};
}

// GDF001 p. 19. Null also represents a neutral victory or a tie.
export function turfWarWinner(board, turfId) {
  const influence = new Map();
  for (const piece of board.placements) {
    if (piece.turfs.includes(turfId)) {
      influence.set(piece.family, (influence.get(piece.family) || 0) + 1);
    }
  }
  const ranking = [...influence].sort((a, b) => b[1] - a[1]);
  if (!ranking.length || ranking[0][1] === ranking[1]?.[1]) return null;
  return ranking[0][0];
}

// GDF001 p. 23. On equal counts, the higher marker of the tied families wins.
export function turfDominance(control) {
  const counts = new Map();
  for (const id of control) counts.set(id, (counts.get(id) || 0) + 1);
  const highest = Math.max(0, ...counts.values());
  return {leader:control.findLast(id => counts.get(id) === highest) ?? null, counts:Object.fromEntries(counts)};
}

// GDF001 p. 16, illustrated Shakedown card. Deck multiplicity still unverified.
export const shakedown = rules.shakedown.value;

export function matchesJobCost(cost, payment) {
  if (cost.length !== payment.length) return false;
  const outstanding = [...cost];
  for (const good of payment) {
    if (good === 'narcotics') continue;
    const index = outstanding.indexOf(good);
    if (index === -1) return false;
    outstanding.splice(index, 1);
  }
  return true;
}

// Resolve in numeric order. When the ninth marker is already on the board,
// keep this turf pending until the winner chooses a marker to move or declines.
export function resolveTurfWar(board, turfId, replacement, act) {
  const turf = board.turfs.find(turf => turf.id === turfId);
  if (!turf) throw new Error('街区无效');
  const winner = turfWarWinner(board, turfId);
  if (winner === null) return {placed: false};
  return addControl(board, turfId, winner, replacement, act, 'turfWar');
}

export function addControl(board, turfId, winner, replacement, act, reason) {
  const turf = board.turfs.find(t => t.id === turfId);
  if (!turf) throw new Error('街区无效');
  const onBoard = board.turfs.flatMap(turf => turf.control).filter(owner => owner === winner).length;
  const change = {family:winner, act, reason, to:turfId};
  if (onBoard >= rules.markerSupply.value) {
    if (replacement === undefined) return {needsMarkerChoice: winner};
    if (replacement === null) return {placed: false};
    const source = board.turfs.find(turf => turf.id === replacement.turf);
    if (!Number.isInteger(replacement.index) || source?.control[replacement.index] !== winner) {
      throw new Error('只能移动自己的控制标记');
    }
    source.control.splice(replacement.index, 1);
    change.from = source.id;
  }
  turf.control.push(winner);
  if (act != null) (board.controlHistory ??= []).push(change);
  return {placed: true, winner};
}
