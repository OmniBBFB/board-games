import test from 'node:test';
import assert from 'node:assert/strict';
import {actingPlayer, decide, project, replay} from '../server/harbor.mjs';

function lobby(count) {
  const users = Array.from({length: count}, (_, i) => ({id: 'player-' + i, nickname: '朋友' + i}));
  const ids = users.map(user => user.id);
  const events = [{type: 'RoomCreated', payload: {name: '港口测试', host: users[0]}}];
  events.push(...users.slice(1).map(player => ({type: 'PlayerJoined', payload: {player}})));
  const state = () => replay(events);
  const command = (id, value) => events.push(...decide(state(), id, value));
  const start = () => {
    command(ids[0], {type: 'start'});
    events.at(-1).payload.first = 0;
  };
  return {ids, events, state, command, start};
}

test('harbor enforces player count, turn order, dock space and adjacent routes', () => {
  assert.throws(lobby(1).start, /2 至 5/);
  assert.throws(lobby(6).start, /2 至 5/);
  const {ids: [a, b, c], command, state, start} = lobby(3);
  assert.throws(() => command(b, {type: 'start'}), /房主/);
  start();
  assert.throws(() => command(b, {type: 'dispatch', dockId: 'rail'}), /等待/);
  command(a, {type: 'dispatch', dockId: 'rail'});
  command(b, {type: 'dispatch', dockId: 'rail'});
  assert.throws(() => command(c, {type: 'dispatch', dockId: 'rail'}), /已满/);
  command(c, {type: 'dispatch', dockId: 'works'});
  assert.throws(() => command(a, {type: 'dispatch', dockId: 'rail'}), /派过工/);
  command(a, {type: 'dispatch', dockId: 'pier'});
  command(b, {type: 'dispatch', dockId: 'pier'});
  command(c, {type: 'dispatch', dockId: 'headland'});
  assert.deepEqual(state().routes, {'rail-pier': a, 'works-headland': c});
  assert.equal(state().phase, 'bid');
  assert.equal(project(state(), c).self.cargo.timber, 2);
});

test('sealed bids stay private, ties use lead order and contracts score exactly once', () => {
  const {ids: [a, b, c], command, state, start} = lobby(3);
  start();
  for (const [actor, id] of [[a, 'rail'], [b, 'rail'], [c, 'works'], [a, 'pier'], [b, 'pier'], [c, 'headland']]) {
    command(actor, {type: 'dispatch', dockId: id});
  }
  for (const amount of [-1, 5, 0.5, '2', null]) assert.throws(() => command(a, {type: 'bid', amount}), /整数/);
  command(a, {type: 'bid', amount: 3});
  assert.throws(() => command(a, {type: 'bid', amount: 0}), /已经密封/);
  const visible = project(state(), b);
  assert.deepEqual(visible.bidPlayers, [a]);
  assert.equal(visible.auction, null);
  assert.equal(visible.self.bid, null);
  assert.equal(visible.players.some(seat => 'coins' in seat || 'cargo' in seat || 'bid' in seat), false);
  assert.equal('bids' in visible, false);
  assert.equal(project(state(), a).self.bid, 3);
  command(b, {type: 'bid', amount: 3});
  command(c, {type: 'bid', amount: 0});
  assert.deepEqual(state().deliveryOrder, [a, a, b, c]);
  assert.deepEqual(state().players.map(seat => seat.coins), [1, 4, 4]);
  assert.deepEqual(project(state(), b).auction.bids.map(bid => bid.amount), [3, 3, 0]);

  command(a, {type: 'deliver', contractId: 'contract-1-4'});
  assert.throws(() => command(a, {type: 'deliver', contractId: 'contract-1-4'}), /已经交付/);
  command(a, {type: 'skipDelivery'});
  assert.throws(() => command(b, {type: 'deliver', contractId: 'contract-1-4'}), /已经交付/);
  command(b, {type: 'skipDelivery'});
  command(c, {type: 'deliver', contractId: 'contract-1-3'});
  const closed = state();
  assert.deepEqual(closed.players.map(seat => [seat.coins, seat.reputation, seat.districts]), [[4, 5, 0], [6, 0, 0], [7, 4, 2]]);
  assert.equal(closed.round, 2);
  assert.equal(actingPlayer(closed), b);
  assert.ok(Object.values(closed.crews).every(seats => seats.length === 0));
  assert.equal(project(closed, c).self.bid, null);
});

for (const count of [2, 3, 4, 5]) {
  test(`harbor plays four rounds and replays without mutating facts for ${count} players`, () => {
    const {ids, events, command, state, start} = lobby(count);
    start();
    const initial = JSON.stringify(events);
    const s = state();
    assert.equal(JSON.stringify(events), initial);
    assert.deepEqual(s, state());
    for (let round = 1; round <= 4; round++) {
      assert.equal(state().round, round);
      assert.equal(state().contracts[round - 1].length, count === 5 ? 6 : 5);
      assert.equal(actingPlayer(state()), ids[(round - 1) % count]);
      for (let i = 0; i < count * 2; i++) {
        const current = state();
        const actor = actingPlayer(current);
        const dockId = project(current, actor).self.docks[i % project(current, actor).self.docks.length];
        assert.ok(dockId);
        command(actor, {type: 'dispatch', dockId});
      }
      for (const actor of ids) command(actor, {type: 'bid', amount: 0});
      assert.equal(state().auction.winner, null);
      for (let i = 0; i < count; i++) {
        const current = state();
        const actor = actingPlayer(current);
        const [contractId] = project(current, actor).self.deliverable;
        command(actor, contractId ? {type: 'deliver', contractId} : {type: 'skipDelivery'});
      }
    }
    const finished = state();
    assert.equal(finished.status, 'finished');
    assert.ok(finished.results.some(row => row.reputation > 0));
    assert.equal(finished.results.length, count);
    assert.equal(finished.results[0].place, 1);
    for (const row of finished.results) {
      assert.equal(row.total, row.reputation + row.districts + row.routes + row.savings);
    }
    assert.throws(() => command(ids[0], {type: 'dispatch', dockId: 'rail'}), /不能继续/);
    assert.throws(() => command(ids[1], {type: 'deleteRoom'}), /房主/);
    command(ids[0], {type: 'deleteRoom'});
    assert.equal(state().status, 'deleted');
  });
}
