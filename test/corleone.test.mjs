import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actRules, createBoard, matchesJobCost, openBusiness, placeFigure,
  resolveTurfWar, setupRules, shakedown, turfWarWinner,
} from '../server/corleone.mjs';

test('setup matches the four player-count columns in GDF001 pp. 8–9', () => {
  for (const [count, jobs, allies, thugs, turfs] of [
    [2, 2, 1, 3, []], [3, 3, 2, 2, []],
    [4, 3, 3, 2, [1]], [5, 4, 4, 2, [1, 2, 3]],
  ]) {
    const rules = setupRules(count);
    assert.equal(rules.publicJobs, jobs);
    assert.equal(rules.publicAllies, allies);
    assert.deepEqual(rules.initialBlueBusinessTurfs, turfs);
    assert.deepEqual(rules.perFamily.availableFigures, ['don', ...Array(thugs).fill('thug')]);
    assert.deepEqual(rules.perFamily.moneyCards, [1, 2, 3]);
    assert.equal(rules.perFamily.controlMarkers, 9);
    assert.equal(rules.perFamily.privateJobs, 2);
  }
});


test('four-player setup and openings use turfs 1 through 5 (pp. 8, 13)', () => {
  const board = createBoard(4);
  assert.equal(openBusiness(board, 'setup-blue'), 1);
  for (const act of [1, 2, 3, 4]) {
    const rules = actRules(act);
    assert.equal(rules.handLimit, [5, 5, 6, 2][act - 1]);
    assert.equal(rules.bribery, act < 4);
    assert.equal(rules.newFigure, [null, 'consigliere', null, 'heir'][act - 1]);
    assert.equal(rules.businessColor, act <= 2 ? 'blue' : 'red');
    assert.equal(openBusiness(board, rules.businessColor + act), act + 1);
  }
});

test('p. 11 examples distinguish park income from numbered turf influence', () => {
  const board = createBoard(4);
  const move = (family, space) => placeFigure(board, {family, figure: 'don', space});
  assert.deepEqual(move('yellow', 5).businesses, ['printed-7', 'printed-6', 'park']);
  assert.deepEqual(move('green', 6).businesses, ['printed-6', 'printed-4']);
  assert.throws(() => move('blue', 6), /占用/);
  assert.equal(turfWarWinner(board, 6), null);
  assert.equal(turfWarWinner(board, 4), 'green');
  assert.deepEqual(board.placements[0].turfs, [7, 6]);
});

test('p. 19 example awards Midtown to green and leaves Chelsea tied with neutral', () => {
  const board = createBoard(4);
  for (const [family, figure, space] of [
    ['green', 'don', 6], ['green', 'consigliere', 10], ['green', 'thug', 'printed-6'],
    ['blue', 'don', 3], ['blue', 'consigliere', 7], ['blue', 'thug', 'printed-7'],
    ['yellow', 'don', 1], [null, 'mayor', 5], [null, 'policeChief', 7],
  ]) placeFigure(board, {family, figure, space});
  assert.equal(turfWarWinner(board, 6), 'green');
  assert.equal(turfWarWinner(board, 7), null);
  placeFigure(board, {family: null, figure: 'policeChief', space: 2});
  assert.equal(turfWarWinner(board, 7), 'blue');
});

test('p. 16 Shakedown accepts exact goods or narcotics as substitutes', () => {
  assert.equal(matchesJobCost(shakedown.cost, ['gun', 'booze', 'bloodMoney']), true);
  assert.equal(matchesJobCost(shakedown.cost, ['narcotics', 'gun', 'narcotics']), true);
  assert.equal(matchesJobCost(shakedown.cost, ['gun', 'gun', 'narcotics']), false);
  assert.equal(matchesJobCost(shakedown.cost, ['narcotics']), false);
});


test('spent marker supply gives the winner a choice, preserving buried markers', () => {
  const board = createBoard(4);
  placeFigure(board, {family: 'blue', figure: 'thug', space: 'printed-2'});
  board.turfs[0].control = [...Array(9).fill('blue'), 'green'];
  assert.deepEqual(resolveTurfWar(board, 2), {needsMarkerChoice: 'blue'});
  assert.deepEqual(resolveTurfWar(board, 2, null), {placed: false});
  assert.throws(() => resolveTurfWar(board, 2, {turf: 1, index: 9}));
  assert.equal(resolveTurfWar(board, 2, {turf: 1, index: 3}).winner, 'blue');
  assert.equal(board.turfs[0].control.at(-1), 'green');
  assert.deepEqual(board.turfs[1].control, ['blue']);
});

test('two-player board closes exactly the six printed 3+ spaces', () => {
  for (let space = 0; space < 14; space++) {
    const move = board => placeFigure(board, {family: 'blue', figure: 'don', space});
    if ([1, 4, 7, 9, 11, 12].includes(space)) assert.throws(() => move(createBoard(2)), /三名/);
    else move(createBoard(2));
    move(createBoard(3));
  }
});
