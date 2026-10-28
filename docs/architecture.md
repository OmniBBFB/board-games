# 正式版实现约束

本文是后续实现设计，当前只有 demo，没有上线服务。

## 状态与事件

服务端是唯一裁决者。流程为已认证 command → 读取对局 revision → 纯规则校验 → 原子追加 event batch → 重放更新 state → 生成各玩家视图 → 广播视图和必要的即时公告。失败的命令不能写入半步事件。

事件信封建议包含 gameId、sequence、commandId、actorId、type、payload、schemaVersion、createdAt。唯一约束 (gameId, sequence) 与 (gameId, commandId) 防止并发和重复执行；客户端附 expectedRevision，过期命令返回最新的本人视图后重新操作。

GameStarted 记录真实洗牌结果/抽牌顺序，重放不重新产生随机数。地块抽取事件为服务端私有；状态快照包含最后 sequence 和版本，快照可删除并从原始事件恢复。账号密码哈希与会话放身份存储，不进入游戏事件。

典型事件：GameStarted、TilePlaced、CompanyFounded、MergerStarted、SurvivorChosen、ShareholderBonusesPaid、SharesDisposed、StocksPurchased、TileDrawn、UnplayableTilesExchanged、TurnEnded、GameEndDeclared、GameSettled。实际实现可以合并必须原子执行的事实，但不能只持久化最终状态假装 event sourcing。

## 公开与私人投影

公开视图只有棋盘、公司规模、公司库存、股价、轮次、席位、连接状态与当前待操作玩家。本人投影额外含本人的手牌、现金、持股、可操作命令和预览。对手私有字段完全省略，不以 CSS 隐藏，不依靠前端脱敏。

落点提示和结算预览由服务端计算；预览结果只返回请求者有权知道的信息，不能通过任意试探查询其他玩家资产。并购奖金仅在真正触发时结算并短暂公开。

即时公告从已提交事件产生，只向当时在线玩家推送，不写成可查询的公告历史，不由客户端重放原始事件生成。重连只取最新状态投影，不补发旧公告。服务器保留底层交易事实满足恢复需求。

## 身份与重连

账号唯一、密码使用有盐慢哈希；昵称仅作展示。会话采用 HttpOnly Cookie；服务端从会话确定 actorId，不接受客户端自报身份。房间以用户 ID 绑定席位；站点入口口令独立于玩家密码。

同席位的多标签页/设备要有明确的活动会话策略，不允许并发重复行动；所有命令仍必须幂等。玩家断开时暂停新操作，重连验证会话后恢复本人投影与当前待决策，不重置对局。

## 主题

用户已选择 Newsprint 复古报刊为正式版默认主题。另两套主题保留为备选，不再把三主题比较作为进入对局前的步骤。

主题通过 CSS tokens 和独立 theme.css 改变材质、字体、密度、边缘和状态样式，共用 DOM 与交互。正式版应继续复用同一个规则引擎和实时协议，主题不拥有游戏状态。公司字母/名称始终存在，不能只用颜色区分公司。
