# 多游戏本地实现（0.4.0）

本轮范围是游戏主体与主题，CD 按用户要求延期。没有更新服务器、镜像、DNS、证书或生产 Nginx。

## 路由与共享身份

- `/`：共享账号登录／注册与游戏选择，包含两个游戏的已有牌桌。
- `/acquire`：原有 Acquire，保留经典／大亨、三主题、私人资产与临时交易公告。
- `/survive`：2024 基础版逃离绝命岛，2 至 5 人朋友房。
- 原有 `/?room=ABC234` 邀请在登录后按房间的 `gameType` 转到正确页面。任一游戏的加入框也能识别另一款游戏的房间。
- 站点入口口令、账号密码、昵称和 HttpOnly 会话继续共用；没有新增一套账号。

## 模块

`server/games.mjs` 是规则分发点；`server/game.mjs` 保留 Acquire，`server/survive.mjs` 负责海岛规则。领域事件流的第一个 `RoomCreated.payload.gameType` 决定重放引擎，旧事件缺失该字段时按 Acquire 解释。房间列表可通过 `GET /api/rooms?game=survive` 过滤，`GET /api/games` 返回游戏目录。

`server/app.mjs` 继续提供统一身份、HTTP 命令、已认证 SSE、成员校验、版本检查和命令幂等；`server/store.mjs` 共用 SQLite 事务存储。两个游戏不共享棋盘状态，不把海岛动作送到 Acquire 引擎。

海岛事件记录洗牌、棋子私有值、投骰实际结果、技能获取／使用、每次移动、阶段切换、攻击响应、登船与强制位移的待选项。事件批次先持久化再广播。重放不重新随机化，也不从前端推断私有数据。

对外只返回完整公开棋盘、本人技能、合法动作和未放置的本人棋子值。对手的技能牌面、板块背面、游戏中的棋子值、完整事件流与内部待决队列均不返回。没有得分预览、回放界面或客户端私有日志。

## 前端

`public/portal.html` 与 `public/island/portal.js` 管理账号和选游戏；`public/survive.html` 与 `public/island/app.js` 管理海岛状态。`geometry.js` 共用六角拓扑，`common.js` 共用图标和 API。新样式使用 Hallmark 抽取的 Squeeze；Acquire 独立沿用现有主题。

支持点击棋子／高亮格，也可通过带标签的棋子与目的地下拉框操作，避免手机必须精确点击小六角格。棋子移动采用位置过渡，生物、沉没、火山有即时反馈；系统设置减少动态效果时停用动画。手机提供棋盘放大与格位显示。

## 本地运行和验证

Node.js 22.13+，`npm ci` 后执行 `npm run dev`，打开 `http://127.0.0.1:4173`。数据库默认仍使用 `data/acquire.sqlite`，避免换路径丢失已有账号；临时体验可设置 `DATABASE_PATH=/tmp/board-games-preview.sqlite`。

```sh
npm run check
npm test
npm run test:survive
npm run test:survive:design
```

完整本地入口 `bash ci/check.sh --ui` 还会回归 Acquire 与其余现有检查。浏览器需要 Chrome／Chromium，必要时指定 `CHROME_PATH`。浏览器测试使用独立临时数据库和三个隔离的身份，完整走完一局，包含共享账号、邀请路由、断线等待与服务重启。每个玩家需要独立浏览器上下文；同一普通浏览器的标签页共享登录 Cookie。

截图、真实页面快照与 Hallmark 报告写在 `artifacts/survive/`，已被 Git 忽略。设计检查仅对真实对局快照作静态渲染，不把测试账号或固定棋局接入正常产品路由。

## 部署

多游戏版本已发布至 `bg.omnibbfb.top`，旧域名保留路径与参数以 308 跳转。首次升级前保存配置与 SQLite 一致性快照，新镜像成功重放原有牌桌。CI 在主分支通过测试后发布 GHCR 镜像；部署授权配置后，通过专用受限 SSH 命令更新原 Compose 服务。部署入口开关为仓库变量 `BG_AUTO_DEPLOY=true`。详见 [deployment.md](deployment.md)。旧 Acquire 镜像不了解海岛事件，新增海岛对局后不能让旧镜像直接读取混合事件库；回滚须使用支持多游戏的镜像，不能覆盖线上数据库丢弃新事件。
