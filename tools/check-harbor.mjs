import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import puppeteer from 'puppeteer-core';
import {createApp} from '../server/app.mjs';
import {actingPlayer, project} from '../server/harbor.mjs';

const playerCount = Number(process.env.HARBOR_TEST_PLAYERS ?? 3);
assert.ok([2, 3, 4, 5].includes(playerCount), 'HARBOR_TEST_PLAYERS must be 2, 3, 4, or 5.');
const phoneIndex = playerCount - 1;
const openingDocks = [['rail','pier'], ['works','headland'], ['terrace','market'], ['pier','rail'], ['headland','works']];
const dir = await mkdtemp(join(tmpdir(), 'harbor-browser-'));
const filename = join(dir, 'friends.sqlite');
const output = playerCount === 3 ? 'artifacts/harbor' : 'artifacts/harbor-' + playerCount;
const chrome = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find(path => path && existsSync(path));
const contexts = [], pages = [], users = [], errors = [];
let app = createApp({filename, inviteOnly: true});
let browser, base;
const visible = (page, selector) => page.waitForSelector(selector, {visible: true});
const ready = (page, selector) => page.waitForFunction(
  selector => document.querySelector(selector)?.matches(':enabled'), {}, selector);
async function listen(port = 0) {
  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(port, '127.0.0.1', () => {
      app.server.off('error', reject);
      resolve();
    });
  });
  base = 'http://127.0.0.1:' + app.server.address().port;
}
async function openPage(context, width = 1440, height = 950) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.setViewport({width, height});
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) errors.push(message.text());
  });
  return page;
}
async function acceptInvite(page, nickname) {
  await visible(page, '#invite-submit');
  if (nickname) await page.type('#invite-nickname', nickname);
  await page.click('#invite-submit');
}
const myId = page => page.evaluate(async () => (await (await fetch('/api/me')).json()).user.id);
const connection = (page, text) => page.waitForFunction(
  text => document.getElementById('connection-status').textContent.includes(text), {}, text);

try {
  await listen();
  await mkdir(output, {recursive: true});
  browser = await puppeteer.launch({executablePath: chrome, headless: true, args: ['--no-sandbox']});
  contexts.push(await browser.createBrowserContext());
  pages.push(await openPage(contexts[0]));
  const personalLink=base+'/invite#'+app.store.issuePersonalLink(null);
  await pages[0].goto(personalLink, {waitUntil: 'domcontentloaded'});
  await acceptInvite(pages[0], '港口好友1');
  await visible(pages[0], '#choose-harbor');
  await pages[0].click('#choose-harbor');
  await visible(pages[0], '#create-form');
  await pages[0].type('#room-name', '今晚的港口牌桌');
  await pages[0].click('#create-form button');
  await visible(pages[0], '#lobby-code');
  const id = await pages[0].$eval('#lobby-code', el => el.textContent);
  assert.match(id, /^[A-Z2-9]{6}$/);
  await pages[0].click('#share-lobby');
  await visible(pages[0], '#invite-link');
  const share=await pages[0].$eval('#invite-link', el => el.value);
  assert.equal(new URL(share).pathname, '/invite');
  assert.match(new URL(share).hash, /^#[0-9a-f]{64}$/);
  await pages[0].keyboard.press('Escape');

  for (let index = 1; index < playerCount; index++) {
    contexts.push(await browser.createBrowserContext());
    pages.push(await openPage(contexts[index], ...(index === phoneIndex ? [390, 844] : [])));
    await pages[index].goto(share, {waitUntil: 'domcontentloaded'});
    await acceptInvite(pages[index], index === 1 ? '港口好友2' : '');
    await visible(pages[index], '#lobby-code');
    assert.equal(new URL(pages[index].url()).pathname, '/harbor');
  }
  const firstGuest=await myId(pages[1]);
  await pages[1].goto(share, {waitUntil: 'domcontentloaded'});
  await visible(pages[1], '#lobby-code');
  assert.equal(await myId(pages[1]),firstGuest);
  assert.equal(app.store.load(id).players.length,playerCount);
  await pages[phoneIndex].goto(base+'/?room='+id, {waitUntil: 'domcontentloaded'});
  await visible(pages[phoneIndex], '#lobby-code');
  for (const page of pages) users.push(await myId(page));
  await ready(pages[0], '#start-button');
  await pages[0].click('#start-button');
  for (const page of pages) {
    await visible(page, '#table-screen');
    await connection(page, '实时连接');
  }
  console.log('PASS one shared link seats ' + (playerCount - 1) + ' fresh guests and preserves a returning identity');

  const pageFor = id => pages[users.indexOf(id)];
  const state = () => app.store.load(id);
  const sync = (page, revision) => page.waitForFunction(
    revision => Number(document.getElementById('table-screen').dataset.revision) >= revision, {}, revision);
  async function submit(page, button) {
    const revision = state().revision;
    await ready(page, button);
    await page.click(button);
    await sync(page, revision + 1);
    assert.equal(await page.$eval('#global-error', el => el.textContent), '');
  }
  for (const [index, page] of pages.entries()) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await page.$eval('.board-frame img', image => image.complete && image.naturalWidth === 1536), true);
    if (index === 0 || index === phoneIndex) await page.screenshot({path: join(output, index === 0 ? 'desktop.png' : 'phone.png'), fullPage: true});
  }
  const first = users.indexOf(actingPlayer(state()));
  const pauseIndex = (first + 1) % pages.length;
  const beforePause = state();
  await pages[pauseIndex].close();
  await connection(pages[first], '牌桌暂停');
  assert.equal(await pages[first].$eval('#confirm-dispatch', el => el.disabled), true);
  pages[pauseIndex] = await openPage(contexts[pauseIndex]);
  await pages[pauseIndex].goto(base + '/harbor?room=' + id, {waitUntil: 'domcontentloaded'});
  for (const page of pages) await connection(page, '实时连接');
  assert.deepEqual(state(), beforePause);
  console.log('PASS disconnect pause and same-account return');

  let commands = 0, deliveries = 0, restarted = false;
  const commandLimit = 4 * (4 * playerCount + 1);
  while (state().status === 'playing' && commands < commandLimit) {
    const before = state();
    if (before.phase === 'bid') {
      if (before.round > 1 && Object.keys(before.bids).length === 0) {
        await Promise.all(pages.map(async (page, index) => {
          await sync(page, before.revision);
          await ready(page, '#bid-amount');
          await page.type('#bid-amount', index === 0 ? '2' : '0');
        }));
        await Promise.all(pages.map(page => page.click('#bid-form button')));
        for (const page of pages) {
          await page.waitForFunction(() => document.querySelector('[data-phase="delivery"]').hasAttribute('aria-current'));
          assert.equal(await page.$eval('#global-error', el => el.textContent), '');
        }
        assert.equal(state().auction.bids.length, pages.length);
        commands += pages.length;
        continue;
      }
      const bidder = users.find(id => !Object.hasOwn(before.bids, id));
      const page = pageFor(bidder);
      await sync(page, before.revision);
      await ready(page, '#bid-amount');
      await page.type('#bid-amount', bidder === users[0] ? '2' : '0');
      await submit(page, '#bid-form button');
      if (!restarted) {
        const other = users.find(id => id !== bidder);
        await sync(pageFor(other), state().revision);
        const readView = page => page.evaluate(async id => (await (await fetch('/api/rooms/' + id)).json()).room, id);
        const publicView = await readView(pageFor(other));
        assert.equal(publicView.self.bid, null);
        assert.equal(publicView.auction, null);
        assert.deepEqual(publicView.bidPlayers, [bidder]);
        assert.equal((await readView(page)).self.bid, 2);
        assert.equal(await pageFor(other).evaluate(() => document.body.textContent.includes('报价为 2 枚')), false);
        const snapshot = state();
        const port = app.server.address().port;
        await app.close();
        app = createApp({filename, inviteOnly: true});
        await listen(port);
        for (const page of pages) await connection(page, '实时连接');
        assert.deepEqual(state(), snapshot);
        assert.equal((await readView(page)).self.bid, 2);
        assert.equal((await readView(pageFor(other))).self.bid, null);
        restarted = true;
        console.log('PASS HTTP/SSE sealed bid privacy and server restart during bidding');
      }
    } else {
      const actor = actingPlayer(before);
      const page = pageFor(actor);
      await sync(page, before.revision);
      const view = project(before, actor);
      if (before.phase === 'dispatch') {
        const targets = view.self.docks;
        const target = before.round === 1
          ? openingDocks[before.dispatchCount % playerCount][Math.floor(before.dispatchCount / playerCount)]
          : targets[commands % targets.length];
        assert.ok(targets.includes(target));
        if (commands % 2 === 0) {
          await ready(page, '[data-dock="' + target + '"]');
          await page.click('[data-dock="' + target + '"]');
        } else {
          await ready(page, '#dock-select');
          await page.select('#dock-select', target);
        }
        await submit(page, '#confirm-dispatch');
      } else {
        const [contract] = view.self.deliverable;
        await submit(page, contract ? '[data-contract="' + contract + '"]' : '#skip-delivery');
        if (contract) deliveries++;
      }
    }
    commands++;
  }
  assert.ok(restarted);
  assert.equal(state().status, 'finished');
  assert.ok(deliveries > 0);
  assert.ok(Object.keys(state().routes).length > 0);
  for (const page of pages) {
    await visible(page, '#results-panel');
    assert.equal(await page.$$eval('#results tr', rows => rows.length), playerCount);
  }
  await pages[0].screenshot({path: join(output, 'results.png'), fullPage: true});
  assert.deepEqual(errors, []);
  console.log(`PASS ${playerCount} players completed four rounds (${commands} commands, ${deliveries} deliveries), concurrent bids, mobile board and results`);
} finally {
  if (browser) await browser.close();
  await app.close();
  await rm(dir, {recursive: true, force: true});
}
