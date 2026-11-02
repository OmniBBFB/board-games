# 演示验证记录（2026-10-28）

本轮仅验证本地演示，不代表正式多人服务已完成。

## 自动检查

- `npm run check`：JavaScript 语法检查通过。
- `node tools/check-demo.mjs`：12 项浏览器交互检查通过。
- 三种主题分别覆盖 320、390、768、1280、1440、1920px 宽度，页面与棋盘无横向溢出。
- 主题切换保留当前地块和示例现金；主题偏好持久化；URL 指定主题优先。
- 非法地块不能提前放置；并购预览仅含本人处置数据；弹窗关闭清空内容。
- 普通落地、成立公司及创办人奖励、最多 3 股购股、扣款和持股更新正确。
- 未确认购股清单阻止结束回合；交易公告 6 秒后清空，浏览器仅保存主题偏好，刷新不补发公告。
- 回合末补齐手牌并更换永久非法地块；换牌后保持 6 张，演示停在本人回合结束。
- 股价表、Escape 关闭和焦点恢复通过，无浏览器运行时异常。

## Hallmark

对 demo 全部 11 份 HTML/CSS 文件及三主题实际 URL 执行 `sloplint --scope app --render`。

最终结果：**0 FAIL / 0 REFLEX / 0 WARN / 0 waiver**，共生成 20 张检查截图，包括三个主题的 1280×800、1440×900、1920×1080 和手机完整页面。最终截图在根目录 `.hallmark/shots/`；直接打开静态文件的截图在 `demo/.hallmark/shots/`。

使用 app screen 分支，没有营销页 hero。Codex 环境按 Hallmark harness 约定进行 in-thread finish review，未使用子代理。

人工复核结论：ship。4 项问题均已解决：桌面手牌超出首屏；小字号及地块坐标与公司字母挤压；深色独立地块对比度不足；彩色主题字重过多。桌面保留棋盘、市场与本人操作的三级布局；手机将操作和股价表置于棋盘及手牌下方。公司名称和字母辅助颜色识别。

## 交付截图

| 主题 | 桌面 | 手机 |
|---|---|---|
| 复古报刊 | [newsprint-desktop.png](../artifacts/newsprint-desktop.png) | [newsprint-phone.png](../artifacts/newsprint-phone.png) |
| 证券终端 | [console-desktop.png](../artifacts/console-desktop.png) | [console-phone.png](../artifacts/console-phone.png) |
| 彩色桌游 | [hum-desktop.png](../artifacts/hum-desktop.png) | [hum-phone.png](../artifacts/hum-phone.png) |

## 限制

本轮不含账号注册登录、网络通信、完整并购执行、终局规则引擎或 event store。隐私检查只能证明演示没有对手资产和客户端交易历史；正式版需要另行验证按身份过滤的服务端投影与重连协议。配图来自示例产品本身，没有外部图片素材。字体采用本机 CJK 字体和同类回退，跨平台字形可能略有差异。
