# Acquire 朋友桌

中文、朋友房、真人实时联机的 Acquire 项目。当前交付为 **三套可切换的本地交互演示**，尚未实现账号、真实联机或服务端事件存储。

## 预览

需要 Node.js 20+，没有第三方运行依赖，预览无需 npm install。开发用的浏览器检查依赖 puppeteer-core，已通过 package-lock.json 锁定。

```sh
npm run dev
```

打开：

- 复古报刊：http://127.0.0.1:4173/?theme=newsprint
- 证券终端：http://127.0.0.1:4173/?theme=console
- 彩色桌游：http://127.0.0.1:4173/?theme=hum

也可以直接在浏览器打开 demo/index.html。顶部随时切换主题；偏好只在本机保存，切换不会重置示例对局。URL 中指定的主题优先于本机偏好。

## 可试操作

1. 默认选中 8D，查看并购和本人的股票处置预览（演示不执行并购）。
2. 选 6E 并放置，尝试购股，每回合合计最多 3 股；只有确认买入才扣款。
3. 买入后，公告显示 6 秒再清空；刷新不回看，页面不提供交易历史。
4. 结束回合后更换 1D：它会连接两家安全公司，属于永久非法地块。
5. 重置后选择 6C 可体验成立 Continental 及创办人奖励。
6. 手机纵向显示棋盘与手牌，操作区和股价表在下方；不必点小棋盘格，通过手牌和确认按钮完成操作。

所有金额和玩家均为示例。示例只有本人的私有数据，没有对手手牌、余额和持股。演示不持久化游戏进度。

需求见 [docs/requirements.md](docs/requirements.md)，后续 event sourcing 和隐私边界见 [docs/architecture.md](docs/architecture.md)。

## 检查

```sh
npm run check
npm run test:demo
```

交互检查需要可用的 Chrome/Chromium 和 puppeteer-core（从本地、全局或 HALLMARK_PUPPETEER 查找），不自动安装依赖。Hallmark 渲染检查与截图保存在 .hallmark 和 artifacts 下，记录见 docs/validation.md。
