const token = location.hash.slice(1);
const next = new URLSearchParams(location.search).get('next');
const form = document.getElementById('invite-form');
const heading = document.getElementById('invite-heading');
const message = document.getElementById('invite-message');
const field = document.getElementById('invite-nickname-field');
const nickname = document.getElementById('invite-nickname');
const button = document.getElementById('invite-submit');
const feedback = document.getElementById('invite-feedback');
const retryKey = 'friends_table_invite_browser';

function browserKey() {
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), value => value.toString(16).padStart(2, '0')).join('');
  try {
    const saved = sessionStorage.getItem(retryKey);
    if (saved && /^[a-f0-9]{64}$/.test(saved)) return saved;
    sessionStorage.setItem(retryKey, key);
  } catch {
    // A key still survives retries in this tab when storage is blocked.
  }
  return key;
}
const key = browserKey();

async function request(action, fields = {}) {
  const response = await fetch('/api/invite/' + action, {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({token, browserKey: key, ...fields}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '暂时无法使用邀请链接。');
  return data;
}

async function enter() {
  button.disabled = true;
  feedback.textContent = '';
  try {
    const result = await request('redeem', {nickname: nickname.value, next});
    try { sessionStorage.removeItem(retryKey); } catch {}
    location.replace(result.next);
  } catch (error) {
    feedback.textContent = error.message;
    button.disabled = false;
  }
}

form.onsubmit = event => {
  event.preventDefault();
  enter();
};

if (token) {
  message.textContent = '正在检查邀请…';
  try {
    const invitation = await request('inspect');
    if (invitation.roomName) heading.textContent = '加入「' + invitation.roomName + '」';
    if (invitation.needsNickname) {
      message.textContent = invitation.roomName ? '可以直接用访客名入座，也可以填个昵称。' : '选一个昵称，创建你的牌桌身份。';
      field.hidden = false;
      nickname.required = !invitation.roomName;
    } else {
      message.textContent = invitation.nickname ? '以「' + invitation.nickname + '」的身份登录。' : '正在入座…';
    }
    if (invitation.roomName) button.textContent = '加入牌桌';
    form.hidden = false;
    if (nickname.required) nickname.focus();
    if (invitation.roomName && !invitation.needsNickname) await enter();
  } catch (error) {
    message.textContent = '请向发起人确认邀请链接。';
    feedback.textContent = error.message;
  }
}
