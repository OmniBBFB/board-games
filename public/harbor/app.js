import {$, api, esc, roomInvite} from '../island/common.js';
import {GAMES, gamePath} from '../games.js';
import {CARGO, DOCKS, ROUTES} from './board.js';

const {minPlayers} = GAMES.find(game => game.id === 'harbor');
const STATUS = {lobby: '等待开局', playing: '进行中', finished: '已结束'};
const docks = new Map(DOCKS.map(dock => [dock.id, dock]));
const dockButtons = new Map();
let me, room, source;
let connected = false;
let busy = false;
let selectedDock = '';
let bidDraft = '';
const error = message => setText('global-error', message);
const player = id => room.players.find(seat => seat.id === id);
const name = id => player(id)?.nickname ?? '玩家';
const canAct = () => connected && !busy && room?.status === 'playing' && !room.paused;
const isMyTurn = () => room.actingPlayerId === me.id;
const disabled = condition => condition ? ' disabled' : '';
const chip = seat => '<span class="crew-chip" data-owner="' + seat.index + '">' + (seat.index + 1) + '</span>';

function setText(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
}
function setMarkup(id, markup) {
  const target = $(id);
  if (target.renderedMarkup !== markup) {
    target.innerHTML = markup;
    target.renderedMarkup = markup;
  }
}

function screen(key) {
  for (const name of ['rooms', 'lobby', 'table']) $(name + '-screen').hidden = key !== name;
  $('room-actions').hidden = key === 'rooms';
}
function disconnect() {
  source?.close();
  source = null;
  connected = false;
}

async function showRooms() {
  disconnect();
  room = null;
  screen('rooms');
  history.replaceState(null, '', '/harbor');
  setMarkup('room-list', '<p role="status">正在读取牌桌…</p>');
  try {
    const {rooms} = await api('/rooms?game=harbor');
    if (room) return;
    setMarkup('room-list', rooms.length ? '<ul>' + rooms.map(item =>
      '<li><a href="/harbor?room=' + item.id + '"><strong>' + esc(item.name) + '</strong><span>' +
      item.count + ' 人 / ' + STATUS[item.status] + '</span></a></li>').join('') + '</ul>'
      : '<p class="muted">还没有港口牌桌。创建一桌后就能发出邀请。</p>');
  } catch (e) {
    setMarkup('room-list', '<p class="feedback">读取牌桌失败，请刷新重试。</p>');
    error(e.message);
  }
}

function accept(view) {
  if (room?.id === view.id && view.revision < room.revision) return;
  if (room?.id !== view.id || room?.round !== view.round || room?.phase !== view.phase) {
    selectedDock = '';
    bidDraft = '';
  }
  room = view;
  if (!room.self?.docks.includes(selectedDock)) selectedDock = '';
  render();
}

async function enter(id, join = true) {
  const {room: view} = await api('/rooms/' + encodeURIComponent(id) + (join ? '/join' : ''),
    join ? {method: 'POST', body: {}} : {});
  const path = gamePath(view.gameType) + '?room=' + view.id;
  if (view.gameType !== 'harbor') {
    location.assign(path);
    return;
  }
  disconnect();
  history.replaceState(null, '', path);
  accept(view);
  const stream = new EventSource('/api/rooms/' + view.id + '/stream');
  source = stream;
  stream.addEventListener('view', event => {
    if (source !== stream) return;
    connected = true;
    accept(JSON.parse(event.data));
  });
  stream.addEventListener('deleted', async () => {
    if (source !== stream) return;
    await showRooms();
    error('房主已删除这张牌桌。');
  });
  stream.onerror = () => {
    if (source !== stream) return;
    connected = false;
    render();
  };
}

async function lobbyRequest(work) {
  if (busy) return;
  busy = true;
  error('');
  const buttons = [...document.querySelectorAll('.room-forms form button')];
  for (const button of buttons) button.disabled = true;
  try {
    await work();
  } catch (e) {
    error(e.message);
  } finally {
    busy = false;
    for (const button of buttons) button.disabled = false;
    if (room) render();
  }
}

async function send(command) {
  if (busy || !room || (command.type !== 'deleteRoom' && (!connected || room.paused))) return;
  busy = true;
  error('');
  const id = room.id;
  const phase = room.phase;
  const round = room.round;
  const path = '/rooms/' + id;
  const commandId = crypto.randomUUID();
  render();
  try {
    let data;
    for (;;) {
      const expectedRevision = room.revision;
      try {
        data = await api(path + '/commands', {method: 'POST', body: {commandId, expectedRevision, command}});
        break;
      } catch (e) {
        if (e.status !== 409 || command.type !== 'bid' || room?.id !== id || !connected) throw e;
        const fresh = (await api(path)).room;
        if (room?.id !== id) throw e;
        accept(fresh);
        if (room.phase !== 'bid' || room.round !== round || room.self.bid !== null ||
          room.paused || room.revision <= expectedRevision) throw e;
      }
    }
    if (data.deleted) {
      await showRooms();
      return;
    }
    if (room?.id !== id) return;
    accept(data.room);
    if (command.type === 'dispatch') selectedDock = '';
    if (room.status === 'finished') $('results-heading').focus();
    else if (phase !== room.phase || round !== room.round) $('turn-heading').focus();
  } catch (e) {
    if (room?.id !== id) return;
    if (e.status === 410) {
      await showRooms();
      error(e.message);
      return;
    }
    error(e.message);
    try {
      const {room: fresh} = await api(path);
      if (room?.id === id) accept(fresh);
    } catch {
      // A disconnected stream will ask for a fresh view automatically.
    }
  } finally {
    busy = false;
    if (room) render();
  }
}

function seatList(lobby) {
  return room.players.map(seat => {
    const status = !seat.online ? (lobby ? '未连接' : '等待重连')
      : room.phase === 'bid' ? (room.bidPlayers.includes(seat.id) ? '已封标' : '出价中')
      : room.actingPlayerId === seat.id ? '行动中' : lobby ? '已入座' : '';
    const points = lobby ? '' : '<span class="seat-points small">' +
      (seat.reputation + seat.districts) + ' 分 / ' + seat.routes + ' 航线</span>';
    return '<li' + (room.actingPlayerId === seat.id ? ' data-active' : '') + '>' +
      chip(seat) + '<strong>' + esc(seat.nickname) + (seat.id === me.id ? '（你）' : '') + '</strong>' +
      (status ? '<span class="seat-status">' + status + '</span>' : '') + points + '</li>';
  }).join('');
}

function renderLobby() {
  screen('lobby');
  setText('lobby-name', room.name);
  setText('lobby-code', room.id);
  setMarkup('lobby-players', seatList(true));
  $('start-button').hidden = room.hostId !== me.id;
  const short = room.players.length < minPlayers;
  const offline = !connected || room.players.some(seat => !seat.online);
  $('start-button').disabled = busy || short || offline;
  setText('lobby-status', short ? '至少需要 ' + minPlayers + ' 位玩家。' : offline ? '等待玩家连接。'
    : room.hostId === me.id ? '朋友们都已连接。' : '等待房主开局。');
}

function setupBoard() {
  const markers = $('dock-markers');
  for (const dock of DOCKS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dock';
    button.dataset.dock = dock.id;
    button.style.left = dock.x + '%';
    button.style.top = dock.y + '%';
    button.innerHTML = '<strong>' + dock.name + '</strong><span class="dock-cargo">' + CARGO[dock.cargo] +
      '</span><span class="dock-crews" aria-hidden="true" hidden></span>';
    markers.append(button);
    dockButtons.set(dock.id, button);
  }
}

function renderBoard() {
  const line = (from, to) => ' x1="' + from.x + '" y1="' + from.y + '" x2="' + to.x + '" y2="' + to.y + '"';
  setMarkup('route-lines', ROUTES.map(route => {
    const coordinates = line(docks.get(route.from), docks.get(route.to));
    const owner = player(room.routes[route.id]);
    return '<line class="route-shadow"' + coordinates + '/><line class="route-line"' + coordinates +
      (owner ? ' data-owner="' + owner.index + '"' : '') + '/>';
  }).join(''));
  setMarkup('route-owners', ROUTES.map(route =>
    '<li>' + docks.get(route.from).name + '—' + docks.get(route.to).name + '：' +
    (room.routes[route.id] ? esc(name(room.routes[route.id])) : '开放') + '</li>').join(''));

  for (const [id, button] of dockButtons) {
    const dock = docks.get(id);
    const crews = room.crews[id];
    button.disabled = !canAct() || !room.self.docks.includes(id);
    if (button.disabled) button.removeAttribute('aria-pressed');
    else button.setAttribute('aria-pressed', String(id === selectedDock));
    const markers = button.lastElementChild;
    markers.hidden = crews.length === 0;
    markers.innerHTML = crews.map(id => chip(player(id))).join('');
    button.setAttribute('aria-label', dock.name + '，' + CARGO[dock.cargo] + '，' +
      (crews.length ? crews.map(name).join('、') + '已派工' : '暂未派工'));
  }
}

function dispatchActions() {
  if (!isMyTurn()) return '';
  const options = room.self.docks.map(id => {
    const {name, cargo} = docks.get(id);
    return '<option value="' + id + '"' + (selectedDock === id ? ' selected' : '') + '>' + name + ' / ' + CARGO[cargo] + '</option>';
  }).join('');
  return '<label for="dock-select">派往站点</label><div class="input-row">' +
    '<select id="dock-select"' + disabled(!canAct()) + '><option value="">请选择</option>' + options + '</select>' +
    '<button class="primary" id="confirm-dispatch"' + disabled(!canAct() || !selectedDock) + '>确认派工</button></div>';
}

function bidActions() {
  if (room.self.bid !== null) return '<p class="small muted">你的报价为 ' + room.self.bid + ' 枚，已密封。</p>';
  return '<form id="bid-form"><label for="bid-amount">出价 0 至 ' + room.self.coins + ' 枚硬币</label>' +
    '<div class="input-row"><input id="bid-amount" type="number" inputmode="numeric" min="0" max="' + room.self.coins +
    '" step="1" value="' + esc(bidDraft) + '" required' + disabled(!canAct()) + '><button class="primary" type="submit"' +
    disabled(!canAct()) + '>密封报价</button></div></form>';
}

function auctionSummary() {
  const {winner, price, bids} = room.auction;
  return '<details class="auction"><summary>' + (winner ? esc(name(winner)) + ' 以 ' + price + ' 枚赢得泊位' : '本轮无人出价') +
    '</summary><p>' + bids.map(({id, amount}) => esc(name(id)) + ' ' + amount + ' 枚').join('，') + '</p></details>';
}
function deliveryActions() {
  return (isMyTurn() ? '<button id="skip-delivery"' + disabled(!canAct()) + '>保留库存，跳过交付</button>' : '') + auctionSummary();
}

function renderAction() {
  let title, instruction, markup;
  if (room.status === 'finished') {
    title = '港口已结账';
    const winners = room.results.filter(row => row.place === 1).map(row => name(row.id));
    instruction = winners.join('、') + (winners.length > 1 ? ' 并列第一。' : ' 获胜。');
    markup = '<a href="#results-heading">查看最终排名</a>';
  } else if (room.phase === 'dispatch') {
    title = isMyTurn() ? '轮到你派工' : '等待 ' + name(room.actingPlayerId) + ' 派工';
    instruction = isMyTurn() ? '选一个站点，领取该站的货物。' : name(room.firstPlayerId) + ' 本轮先手。';
    markup = dispatchActions();
  } else if (room.phase === 'bid') {
    title = '暗标争泊位';
    instruction = room.bidPlayers.length + ' / ' + room.players.length + ' 人已封标。最高价获得优先交付和额外一次交付机会。';
    markup = bidActions();
  } else {
    title = isMyTurn() ? '轮到你交付' : '等待 ' + name(room.actingPlayerId) + ' 交付';
    instruction = isMyTurn() ? (room.self.deliverable.length ? '选一张可交付的合同，或保留库存。' : '当前库存不足以交付，可以跳过。') : '可以查看货单，准备下一次交付。';
    markup = deliveryActions();
  }
  setText('turn-heading', title);
  setText('turn-instruction', instruction);
  const bidHasFocus = document.activeElement?.id === 'bid-amount';
  setMarkup('action-controls', markup);
  if (bidHasFocus && $('bid-amount') && !$('bid-amount').disabled) $('bid-amount').focus({preventScroll: true});
  setMarkup('inventory', [['硬币', room.self.coins], ...Object.entries(CARGO).map(([key, label]) =>
    [label, room.self.cargo[key]])].map(([label, count]) => '<div><dt>' + label + '</dt><dd>' + count + '</dd></div>').join(''));
}

function renderMarket() {
  setText('market-count', '剩余 ' + room.contracts.filter(contract => !contract.deliveredBy).length + ' 份');
  setMarkup('contracts', room.contracts.map(contract => {
    const cost = Object.entries(contract.cost).filter(([, count]) => count)
      .map(([kind, count]) => CARGO[kind] + ' ×' + count).join(' / ');
    const deliverable = canAct() && room.self.deliverable.includes(contract.id);
    const declared = contract.deliveredBy
      ? '<span class="contract-owner">' + esc(name(contract.deliveredBy)) + ' 已交付</span>'
      : '<span class="contract-reward">+' + contract.points + ' 分</span>';
    return '<li' + (contract.deliveredBy ? ' data-filled' : '') + '><div><strong>' + esc(contract.name) + '</strong>' +
      '<span class="contract-cost">' + cost + '</span></div>' +
      (deliverable ? '<button class="primary" type="button" data-contract="' + contract.id +
        '" aria-label="交付' + esc(contract.name) + '，得' + contract.points + '分">交付 +' + contract.points + '</button>' : declared) + '</li>';
  }).join(''));
}

function renderTable() {
  screen('table');
  $('table-screen').dataset.revision = room.revision;
  setText('room-title', room.name);
  setText('round-label', '第 ' + room.round + ' / ' + room.totalRounds + ' 轮');
  $('connection-status').dataset.paused = String(!connected || room.paused);
  setText('connection-status', !connected ? '正在重新连接…' : room.paused ? '牌桌暂停，等待玩家重连' : '实时连接');
  $('phases').hidden = room.status === 'finished';
  for (const phase of $('phases').children) {
    if (phase.dataset.phase === room.phase) phase.setAttribute('aria-current', 'step');
    else phase.removeAttribute('aria-current');
  }
  renderBoard();
  setMarkup('players', seatList(false));
  renderAction();
  renderMarket();
  $('results-panel').hidden = room.status !== 'finished';
  if (room.results) setMarkup('results', room.results.map(row => '<tr><td>' + row.place + '</td><td>' + esc(name(row.id)) +
    '</td><td>' + row.reputation + '</td><td>' + row.districts + '</td><td>' + row.routes +
    '</td><td>' + row.savings + '</td><td>' + row.total + '</td></tr>').join(''));
}

function render() {
  $('delete-room').hidden = room.hostId !== me.id;
  $('delete-room').disabled = busy;
  if (room.status === 'lobby') renderLobby();
  else renderTable();
}

function selectDock(id) {
  if (!canAct() || (id && !room.self.docks.includes(id))) return;
  selectedDock = id;
  renderBoard();
  renderAction();
}

setupBoard();
$('create-form').onsubmit = event => {
  event.preventDefault();
  lobbyRequest(async () => {
    const {room} = await api('/rooms', {method: 'POST', body: {gameType: 'harbor', name: $('room-name').value}});
    await enter(room.id, false);
  });
};
$('join-form').onsubmit = event => {
  event.preventDefault();
  lobbyRequest(() => enter($('room-code').value.trim().toUpperCase()));
};
$('refresh-rooms').onclick = () => { error(''); showRooms(); };
$('start-button').onclick = () => send({type: 'start'});
$('rules-button').onclick = () => $('rules-dialog').showModal();
$('share-lobby').onclick = async () => {
  $('share-lobby').disabled = true;
  error('');
  try {
    $('invite-link').value = await roomInvite(room.id);
    setText('invite-status', '');
    $('invite-dialog').showModal();
  } catch (e) {
    error(e.message);
  } finally {
    $('share-lobby').disabled = false;
  }
};
$('copy-invite').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('invite-link').value);
    setText('invite-status', '邀请链接已复制。');
  } catch {
    $('invite-link').select();
    setText('invite-status', '请选择并复制链接。');
  }
};
$('delete-room').onclick = () => {
  $('delete-dialog').returnValue = 'cancel';
  $('delete-dialog').showModal();
};
$('delete-dialog').onclose = () => {
  if ($('delete-dialog').returnValue === 'delete') send({type: 'deleteRoom'});
};
$('dock-markers').onclick = event => {
  const button = event.target.closest('button[data-dock]');
  if (button) selectDock(button.dataset.dock);
};
$('action-controls').onchange = event => {
  if (event.target.id === 'dock-select') {
    selectDock(event.target.value);
    $('dock-select').focus();
  }
};
$('action-controls').oninput = event => {
  if (event.target.id === 'bid-amount') bidDraft = event.target.value;
};
$('action-controls').onsubmit = event => {
  event.preventDefault();
  if (event.target.id === 'bid-form') send({type: 'bid', amount: $('bid-amount').valueAsNumber});
};
$('action-controls').onclick = event => {
  if (event.target.id === 'confirm-dispatch') send({type: 'dispatch', dockId: selectedDock});
  if (event.target.id === 'skip-delivery') send({type: 'skipDelivery'});
};
$('contracts').onclick = event => {
  const button = event.target.closest('button[data-contract]');
  if (button) send({type: 'deliver', contractId: button.dataset.contract});
};

const invite = new URLSearchParams(location.search).get('room');
try {
  me = (await api('/me')).user;
  setText('account-label', me.nickname);
  if (invite) await enter(invite.trim().toUpperCase());
  else await showRooms();
} catch (e) {
  if (e.status === 401) location.replace(invite ? '/?room=' + encodeURIComponent(invite) : '/?next=/harbor');
  else {
    await showRooms();
    error(e.message);
  }
}
