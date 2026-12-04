# 朋友桌 / Board Games

同一个入口口令和账号，在主页选择 Acquire、《逃离绝命岛》或《教父：柯里昂帝国》。`/acquire` 提供经典与大亨模式，`/survive` 提供 2024 新版、2 至 5 人朋友房，`/corleone` 提供 2 至 4 人家族牌桌。原有账号与 Acquire 对局无需迁移，旧 `/?room=房间码` 链接会自动进入对应游戏。

线上入口为 **https://bg.omnibbfb.top**。旧域名自动跳转，原有账号和对局沿用。推送 `main` 后 CI 检查并发布镜像；配置一次 GitHub 部署授权后自动更新服务器，详见 [部署说明](docs/deployment.md)。

```sh
npm run dev
# http://127.0.0.1:4173
```

逃离绝命岛使用独立的规则引擎、六角棋盘和 Squeeze 游戏界面，提供移动／登船／沉没／生物／技能动画及手机操作控件。开局布置时查看自己的宝藏，放下后分值不再出现在对局视图；技能内容仅持有者可见，攻击响应、中断和强制移动均写入事件，可重启恢复。

规则与组件依据、特殊交互见 [逃离绝命岛规则基线](docs/survive-rules.md)，模块和验收方式见 [多游戏实现](docs/multigame.md)。

《教父：柯里昂帝国》使用四幕规则。当前六块临时商铺支持 2 至 4 人开局。从首版文字牌桌到当前本地样桌的截图与设计取舍，见[牌桌修改与决策记录](docs/corleone-design-history.md)。

Acquire 原有功能：

中文、朋友房、真人实时联机。可选经典或大亨模式，复古报刊为默认视觉；地块手牌、现金与持股仅本人可见。每一步存为领域事件，支持断线重连与服务重启恢复。

## 本地运行

需要 Node.js 22.13+。运行服务没有第三方依赖。

```sh
npm run dev
```

打开 http://127.0.0.1:4173，创建账号后建房或使用房间码入座。每人使用独立身份。测试同一台电脑时使用不同浏览器或隔离的浏览器配置，同一普通浏览器的标签页会共享登录身份。

数据默认保存在 data/acquire.sqlite（已忽略）；DATABASE_PATH 可指定其他位置。生产环境设置 PUBLIC_URL=https://bg.omnibbfb.top 后会使用 Secure 会话 Cookie。实时更新使用 SSE + HTTP 命令；部署时关闭代理缓冲。

朋友房可以发一条邀请链接给所有同事。新朋友可填写昵称，或直接用默认访客名入座。已有会话的玩家用原身份入座。用 `INVITE_LOGIN_ONLY=1 npm run dev` 可试全站免密模式，再运行 `npm run invite -- --new` 生成房主链接。已有账号可用 `npm run invite -- --user <账号>` 生成恢复链接。启动和签发需要指向同一数据库。

创建朋友房时选择游戏模式，房主也可在开局前修改。经典与大亨使用不同股东奖金表，详见 [规则差异](docs/rules-modes.md)。

此前三主题演示在 /demo/index.html；也可用 npm run dev:demo 单独启动。

## 检查与本地 CI

```sh
npm ci
bash ci/check.sh
bash ci/check.sh --ui
bash ci/check.sh --ui --image
```

默认入口执行语法与规则/服务端测试。--ui 使用本机 Chrome/Chromium 和开发依赖 puppeteer-core；可通过 CHROME_PATH 指定浏览器。--image 构建镜像。已准备 .github/workflows/ci.yml，默认提供 GitHub Actions 工作流；本轮没有推送或触发远程 CI；工作区已有 origin，工作流提交后可在对应平台启用。其他平台可复用 ci/check.sh。

## 镜像与部署

Dockerfile 以非 root 用户运行，SQLite 数据目录为 /app/data，服务端口 3000，健康检查 /healthz。Compose 与 Nginx 配置在 deploy/。

日常推送 `main` 后由 GitHub Actions 检查、发布 GHCR 镜像并自动更新服务器。维护脚本 `tools/release.py` 会递归核对镜像与源码、上传镜像、备份配置和数据库、重放现有牌桌，然后只更新原 `acquire` Compose 服务并测试/重载 Nginx。入口口令通过 SITE_ACCESS_CODE 配置并在升级时保留；本机发布信息保存在被忽略的 `.local/`。旧 `tools/deploy.py` 仅作为首次单游戏部署的历史工具保留。

已上线：https://bg.omnibbfb.top。入口口令沿用原配置，之后创建或登录同一玩家账号，选择游戏。Nginx 不弹出用户名和密码窗口；https://acquire.omnibbfb.top 保留路径与邀请参数跳转。

详细需求见 [docs/requirements.md](docs/requirements.md)，实现约束见 [docs/architecture.md](docs/architecture.md)，验证记录见 [docs/validation.md](docs/validation.md)。上线与回滚记录见 [docs/deployment.md](docs/deployment.md)。
