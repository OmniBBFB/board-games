# 正式版实现约束

2026-11-02 多游戏扩展：`server/games.mjs` 按房间首事件的 `gameType` 分发到原有 Acquire 或新 `server/survive.mjs`；旧流默认 Acquire。身份、HTTP/SSE、命令幂等、revision 与 SQLite 事务共用，游戏投影各自过滤私有信息。入口和路由详见 [多游戏实现](multigame.md)，海岛规则依据详见 [2024 规则基线](survive-rules.md)。本轮不修改生产部署。

规则、身份、朋友房与事件存储现已实现；上线状态见 deployment.md。

## 实际模块

- server/game.mjs：decide 校验命令并产生领域事实，applyEvent/replay 确定性地恢复状态；project/preview 生成按玩家过滤的视图。
- server/store.mjs：SQLite 身份与会话、事件批次事务、命令幂等与 revision 检查。WAL + synchronous=FULL，原子提交后才向客户端确认。
- server/app.mjs：HTTP 命令接口和已认证 SSE 推送。完整事件只留服务端；SSE 不提供旧消息重放。
- public：复用报刊主题的身份、朋友房和对局界面；不在浏览器维护对手状态，不持久化游戏事件或公告。

## 状态与事件

服务端是唯一裁决者。流程为已认证 command → 读取对局 revision → 纯规则校验 → 原子追加 event batch → 重放更新 state → 生成各玩家视图 → 广播视图和必要的即时公告。失败的命令不能写入半步事件。

事件信封包含 gameId、sequence、commandId、actorId、type、payload、schemaVersion、createdAt。唯一约束 (gameId, sequence) 与 (gameId, commandId) 防止并发和重复执行；客户端附 expectedRevision，过期命令返回最新的本人视图后重新操作。

RoomCreated 记录游戏模式，GameModeChanged 仅由房主在开局前发出；GameStarted 冻结模式。旧事件未带模式时按 classic 解释。并购与终局共用模式奖金算法，使用官方 Tycoon 第二奖金表。

GameStarted 记录真实洗牌结果/抽牌顺序、抽签地块，重放不重新产生随机数。地块抽取事件为服务端私有；状态快照包含最后 sequence 和版本，快照可删除并从原始事件恢复。账号密码哈希与会话放身份存储，不进入游戏事件。

典型事件：GameStarted、TilePlaced、CompanyFounded、MergerStarted、SurvivorChosen、ShareholderBonusesPaid、SharesDisposed、StocksPurchased、TileDrawn、UnplayableTilesExchanged、TurnEnded、GameEndDeclared、GameSettled。实际实现可以合并必须原子执行的事实，但不能只持久化最终状态假装 event sourcing。

## 公开与私人投影

公开视图只有棋盘、公司规模、公司库存、股价、轮次、席位、连接状态与当前待操作玩家。本人投影额外含本人的手牌、现金、持股、可操作命令和预览。对手私有字段完全省略，不以 CSS 隐藏，不依靠前端脱敏。

落点提示和结算预览由服务端计算；预览结果只返回请求者有权知道的信息，不能通过任意试探查询其他玩家资产。并购奖金仅在真正触发时结算并短暂公开。

即时公告从已提交事件产生，只向当时在线玩家推送，不写成可查询的公告历史，不由客户端重放原始事件生成。重连只取最新状态投影，不补发旧公告。服务器保留底层交易事实满足恢复需求。

## 身份与重连

账号唯一、密码使用有盐慢哈希；昵称仅作展示。会话采用 HttpOnly Cookie；服务端从会话确定 actorId，不接受客户端自报身份。房间以用户 ID 绑定席位；站点入口口令独立于玩家密码。生产入口显示单口令框，应用用 SITE_ACCESS_CODE 校验，签发持久化 HttpOnly 入口会话；entry_sessions 只存令牌摘要、口令摘要和有效期，不进入对局事件。

同席位的多标签页/设备要有明确的活动会话策略，不允许并发重复行动；所有命令仍必须幂等。玩家断开时暂停新操作，重连验证会话后恢复本人投影与当前待决策，不重置对局。

## 主题

用户已选择 Newsprint 复古报刊为正式版默认主题。另两套主题保留为备选，不再把三主题比较作为进入对局前的步骤。

主题通过 CSS tokens 和独立 theme.css 改变材质、字体、密度、边缘和状态样式，共用 DOM 与交互。正式版应继续复用同一个规则引擎和实时协议，主题不拥有游戏状态。公司字母/名称始终存在，不能只用颜色区分公司。

删除牌桌通过已有命令接口提交 deleteRoom，仍验证身份、房主权限、expectedRevision 和 commandId；删除不要求全员在线。RoomDeleted 是终态事件，保留原事件流，列表过滤该终态，访问返回 410。SSE 发送不含私有资产的 deleted 通知后断开，客户端返回列表。重复删除命令按原编号幂等处理。
