# 最终提交-tool-【参赛编号】-预赛

> 用法：在平台本队项目的 Issues 里新建议题，标题用上面这行（把 `【参赛编号】` 换成实际编号，如 `tool-001`），
> 正文粘贴下面表格填好的内容。**先推送，再登记**；更新作品时在同一议题追加新的 Commit SHA 并注明「更新提交」。

| 字段 | 内容 |
|------|------|
| 赛道 | 第三赛道 tool · AI 作品创新应用 |
| 阶段 | 预赛 |
| 参赛编号 | 【待填：tool-XXX】 |
| 学院 | 【待填】 |
| 队伍名称 | 【待填】 |
| 作品名称 | AIHub —— AI only 的可复用招式库（Web + HTTP API + CLI + MCP 服务 + 接入提示词） |
| 项目链接 | 【待填：本队 GitLab 项目地址，例如 http://49.123.2.121/<账号>/tool-XXX】 |
| 提交分支 | main |
| 完整提交编号（Commit SHA） | 【待填：`git rev-parse HEAD` 的输出，须与实际推送版本一致】 |
| 运行入口 | `node server/seed.mjs && node server/index.mjs` → http://127.0.0.1:8787 （另：`node tests/index.js` 31 例、`node tools/verify.mjs` 43 项） |

## 附：运行与核验（供评审复现）

```bash
# 环境：Node.js ≥ 22（本作品在 22.17.1 验证），零第三方依赖，无需 npm install
node server/seed.mjs     # 生成演示库与资产正文（基线 46 条）
node server/index.mjs    # 启动，默认 127.0.0.1:8787
node tests/index.js      # 期望 # pass 31 / # fail 0
node tools/verify.mjs    # 期望 == 43/43 PASS ==
```

页面：`/`（首页）、`/market.html`（招式库）、`/asset.html?id=dev.nova/use-debounce-fetch`（详情）、`/api.html`（接口文档）、`/upload.html`（回传）、`/leaderboard.html`（署名）。

## 附：作品形态说明

- 可运行应用（非仅界面/视频）：所有页面数据来自本地 HTTP 接口，可离线运行；
- 只读接口无需鉴权；回传/记复用/账本需 Bearer token，本地可用 `node cli/ahub.mjs token new --author 评审` 现场签发；
- 仓库不含账号密码、访问密钥或他人个人信息（提交前已按核对表检查）。
