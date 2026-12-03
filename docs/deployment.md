# 多游戏上线与自动部署（2026-11-02）

线上地址：**https://bg.omnibbfb.top**。Acquire 与《逃离绝命岛》共用入口口令、账号和 SQLite。旧域名 `acquire.omnibbfb.top` 以 308 保留路径、查询参数跳转到新站；换域名后浏览器需在新域名重新登录，账号和对局没有重建。

当前发布镜像为 `board-games:6a5879d294c6`，源码指纹 `6a5879d294c66415161a52b071ce51037ff7d3c6758ccc7d2e5d8eb943d0ce00`。仍使用 `/root/docker/main/docker-compose.yml` 的 `acquire` 服务与 `acquire/data` 数据目录，避免移动真实数据。Nginx 配置为 `/root/docker/main/nginx/conf/acquire.conf`，共享现有通配证书。此次升级前备份位于 `/root/docker/main/archive/bg-20261102-175506-548682`。

发布前用新镜像只读重放原有 2 间牌桌、核对 5 个账号及数据库完整性。上线后 `tools/verify-deployment.py` 已验证 HTTPS、共用入口、身份仍须独立登录、两游戏页面与资源源码指纹、旧域名及 HTTP 重定向；没有创建或删除真实玩家的牌桌。

## 推送后的流程

`.github/workflows/ci.yml` 在 push、PR 或手动运行时执行 `ci/check.sh --ui --image`：语法、规则/服务端、部署辅助函数、两个游戏的浏览器流程和生产容器测试。仅 main 的 push/手动运行发布已经通过测试的那一个镜像到 `ghcr.io/omnibbfb/board-games:sha-<commit>`；部署使用推送后返回的 `@sha256:` 摘要，不能只凭 latest 或可变 tag 选择版本。

自动部署通过仓库变量 `BG_AUTO_DEPLOY=true` 启用。`production` 环境保存两个 secret：`BG_DEPLOY_SSH_KEY`、`BG_DEPLOY_KNOWN_HOSTS`，以及变量 `BG_DEPLOY_HOST`。专用 SSH key 在服务器使用 `restrict` 和固定命令 `python3 /root/docker/main/acquire/deploy/remote-release.py --ci`，不提供 shell、PTY 或转发；只允许本仓库的固定摘要镜像。该命令用当前 job 的临时 `GITHUB_TOKEN` 拉取 GHCR 私有镜像，凭据仅进入临时 Docker 配置，随后清除；不保存个人 PAT。

每次部署保存一致性数据库快照和配置、用新镜像重放历史，然后仅执行 `docker compose up -d --no-deps acquire`，检查健康状态并测试/重载 Nginx。其他服务不重建。工作流和服务器文件锁串行化发布。快照将备份副本改为 DELETE journal，允许只读容器验证，不改变线上 WAL 模式。

## 一次授权

本机已准备一次性 `bash /home/csc/app/acquire/.local/github-login.sh`，通过官方 GitHub CLI 的设备登录授权有仓库管理权限的账号。它把登录状态存入被忽略的 `.local/gh-config`。完成后助手运行本机配置工具：安装专用受限部署公钥、核对可信主机公钥、配置 production 环境的两个 secret 和 host 变量，最后启用 `BG_AUTO_DEPLOY`。私钥不进入 Git 或聊天。

首次服务器部署已经完成。专用密钥、production 环境和自动部署开关配置后，日常只需提交代码并 `git push origin main`；远程执行结果可在 [Actions](https://github.com/OmniBBFB/board-games/actions/workflows/ci.yml) 查看。PR 不发布；失败的检查不进入发布步骤。需要暂停自动更新时，把仓库变量 `BG_AUTO_DEPLOY` 设为 `false`，CI 与镜像发布仍照常工作。

## 手动发布与恢复

首次或维护时：先 `bash ci/check.sh --ui --image`，然后执行 `python3 tools/release.py --target root@<host> --identity <SSH私钥> --image acquire:check`。工具逐个核对生产文件指纹（包含海岛子目录）再上传镜像，保持入口口令、数据库路径及共享栈其他配置。自动部署脚本本身和 Nginx 配置的升级需通过此维护通道安装；日常代码推送只更新应用镜像。

失败时恢复原配置和镜像，保留当前数据库；绝不自动覆盖数据库丢弃新事件。产生海岛事件后，原单游戏 0.3.0 镜像不再能读取混合事件库，回滚须选择支持多游戏的镜像。首次迁移若已出现海岛事件且只能退回单游戏镜像，工具停止游戏服务并要求向前修复，不破坏新进度。不要 `docker compose down` 整个共享栈。

依据：[GitHub 镜像发布](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images)、[GitHub CLI 设备登录](https://cli.github.com/manual/gh_auth_login)、[加密仓库 Secret](https://cli.github.com/manual/gh_secret_set)。

---

以下为旧版上线历史，旧地址、镜像和命令不作为当前发布步骤。

# 上线记录（2026-10-29）

已上线：https://acquire.omnibbfb.top

## 已验证

- HTTPS 默认校验证书通过；匿名访问跳转单口令页面，页面只有一个输入框，无浏览器登录弹窗；正确口令进入朋友桌。
- 入口保护通过后，游戏身份仍单独要求登录（/api/me 返回 401）。首次进入时自行创建账号、密码与昵称。
- /healthz 健康，生产容器 healthy。
- 已发布 app.js 的 SHA-256 与本地已验证源码一致：9e9e6d5d9dcb2f8e9024d867b7e97c4daffd389e605f9f62b61fe601eb984811。
- 首次上线时检查 news.omnibbfb.top 返回 200；本次只更新 Acquire 服务。

## 发布位置

- SSH：sss 命令别名；它是交互式 shell 中的命令别名，不是 SSH 主机配置名。
- Compose：/root/docker/main/docker-compose.yml，新增服务 acquire。
- 镜像：acquire:4352a4033171
- 源码指纹：4352a4033171b604520427f1b475bc7e94190b268600acc6e75f6ccd159e9c37
- 镜像 ID：sha256:a0181219d1981c18024e9596c052ec99192ee5fafaee4b087de7d3fa6d5714b8
- Nginx：/root/docker/main/nginx/conf/zz-acquire.conf；配置测试通过后重载。
- 入口：应用 SITE_ACCESS_CODE 配置；Nginx auth_basic off，旧 htpasswd 文件已不参与访问验证。
- 数据：/root/docker/main/acquire/data/acquire.sqlite，持久化绑定目录，UID 1000。
- 本次升级前备份：/root/docker/main/archive/acquire-entry-20261029-150527-041344（Compose、Nginx、SQLite 一致性快照）。

目前使用单进程、单副本，在线连接在内存中管理；对局事实、身份和会话存入 SQLite。服务重启后，浏览器重新连接并恢复本人视图。不要把完整事件库暴露为前端文件。

入口页面只显示口令框，输入 acquire 即可进入。应用签发 30 天 HttpOnly、SameSite=Lax、生产 HTTPS Secure Cookie，服务端保存令牌摘要；改口令会使旧入口会话失效。玩家账号、密码与昵称仍独立保留。入口会话存入 SQLite，服务重启后可继续使用。

## 邀请链接登录

等待开局时，已入座的人可以复制一条可转发的房间链接，未登录的同事可以用访客身份入座。服务器管理者可以签发一次性个人链接来开通房主或恢复原账号。两类链接的签发有效期均为 24 小时。访客入座受开局状态和人数限制。个人链接在成功登录后失效，给同一账号重发时旧链接失效。

本地运行 `npm run invite -- --new` 可以创建第一位玩家的个人链接。给现有账号签发时使用 `npm run invite -- --user <账号>`。在包含此功能的线上镜像中，从 Compose 目录运行 `docker compose exec acquire node server/issue-link.mjs --user <账号>`。链接按服务的 `PUBLIC_URL` 生成，兑换后应用签发 30 天会话。个人链接只发给对应玩家。

新版兼容旧入口。为应用设置 `INVITE_LOGIN_ONLY: "1"` 后，匿名入口提示打开邀请链接，旧的账号密码登录及共享口令入口停用。现有有效账号会话和牌桌成员关系照常使用。启用前可先为站点管理者签发并确认个人链接。

## 维护与回滚

在服务器 /root/docker/main 下使用 docker compose 管理 acquire。首次部署 tools/deploy.py 拒绝覆盖已有服务；本次升级使用 tools/update-entry.py，先核对运行源码与镜像、备份配置和数据库，再更新服务并检查入口，失败自动恢复旧配置。

手动回滚时，从本次升级备份恢复 docker-compose.yml 与 zz-acquire.conf，执行 docker compose config --quiet、docker compose up -d --no-deps acquire，再测试并重载 Nginx。此操作恢复原有入口方式。保留当前 acquire/data，避免丢失新增账号与对局事件；数据库快照只在确有数据恢复需要时使用。不要执行 down 整个共享栈。

## CI 状态

用户此前决定稍后接入 Git 仓库；收尾时工作区已经存在 origin。本轮未操作远程仓库、未推送、未触发远程 CI。

已准备 .github/workflows/ci.yml（GitHub Actions）：push、pull request 或手动触发后执行 Node 检查、规则/服务端测试、独立浏览器实测、镜像构建与容器恢复检查。本地 ci/check.sh --image 已通过；远程运行尚未触发或验证，工作流需要提交到仓库后启用。若选其他平台，可复用 ci/check.sh。

Action 用法依据 [checkout 官方说明](https://github.com/actions/checkout) 和 [setup-node 官方说明](https://github.com/actions/setup-node)。

## 0.3.0 更新

双模式、统一七色、房主删除与 Newsprint 页眉留白已发布。线上核对入口、模式/删除标记、健康检查、客户端及三份样式文件指纹通过；容器 healthy。没有删除任何真实线上牌桌。

历史事件默认 classic；新模式变更和删除会写入 GameModeChanged、RoomDeleted。新事件产生后，旧镜像不认识这些事件，不能直接复用当前数据库降级到 0.2.1；应优先向前修复。若需恢复升级前整份数据库，须先核对并保存升级后的新增操作，避免丢失进度。
