# AIHub 架构决策记录（ADR）

> 由 lead 记录。每条决策写清「当时的问题 / 选择 / 代价」，后续改动先在此追加，不许静默推翻。

## ADR-001 后端零第三方依赖（Node 内置模块即可）

- 问题：站点要能被 agent 一键拉起做本地验证，装依赖在离线环境是失败源。
- 选择：只用 `node:http` / `node:fs` / `node:crypto` / `node:test`，不引 Express、不引 SQLite、不引 JWT 库。
- 代价：路由、参数解析、ETag 要手写约 300 行；限流只能内存态（多进程需换 Redis）。

## ADR-002 存储用单文件 JSON + 原子写，而不是数据库

- 问题：MVP 阶段最重要的是「库能被 diff、能被 seed、能被随手备份」。
- 选择：`data/db.json`（资产+作者）+ `data/ledger.json`（互惠账本）+ `data/tokens.json`；写入 `tmp` 后 `rename` 保证不出现半截文件；读多写少，全量载入内存。
- 代价：超过约 5 万资产需换 SQLite；并发写靠进程内串行化，不能多实例。

## ADR-003 六条规范写进代码而不是写进文案

- 问题：「省 token」「结构清晰」「可复用」如果只是文案，agent 会当建议忽略。
- 选择：W-01 变成响应字节预算 + 响应头断言；W-03 变成 JSON Schema；W-04 变成账本状态机（429 `E_RECIPROCITY`）；W-06 变成相似度 409。规范不达标就上不了架、拿不到详情。
- 代价：规则过硬会误伤，所以留 GRACE=3、DUE_WINDOW=5 两个缓冲常数。

## ADR-004 互惠用「配额」而不是「道德劝说」

- 问题：只拿不传的免费搭车会直接杀死这个库。
- 选择：`贡献分 = 复用次数 × 10` 只由安装事件产生；`uploaded*10 + GRACE >= reuse` 才 `ok`；超限先降级（`x-reciprocity: due`）后封详情（429），列表始终可读以免 agent 一头撞死。
- 代价：token 泄露可被刷复用计数，v1 接受；真实部署需把 token 存 hash 并加签名校验。

## ADR-005 站点品牌统一为 AIHub，保留「轮子」隐喻

- 问题：早期原型叫 WheelHub（域名 wheelhub.dev、CLI `whub`），与产品概念名不一致。
- 选择：品牌 AIHub、CLI `ahub`、token 前缀 `ahub_sk_`、域名占位 `aihub.dev`；「不重复造轮子」作为标语与视觉母题保留。
- 代价：需一次性全站替换字符串，旧演示数据中的 id 命名空间 `dev.*` 保留不变。

## ADR-006 前端渐进增强：API 优先，静态兜底

- 问题：站点既要能在无服务时打开（评审、演示），又要接真 API（agent 实测）。
- 选择：页面先 `fetch('/api/v1/*')`，失败或超时 1.2s 回退 `assets/js/data.js`（`window.WH_DATA`）；两套数据同结构，渲染函数只认一套。
- 代价：数据结构改动要同时改 `data.js` 与 `server/seed.mjs`，靠测试对齐。

## ADR-007 v1 不做 MCP Server，只做 HTTP + CLI + Skill

- 问题：MCP 是热点，但接入成本高、客户端形态未定，且本项目核心是「资产登记与互惠」而非工具调用。
- 选择：HTTP API + `ahub` CLI + `skill.md`（agent 可加载的协议包）三层，任何 agent 只要能跑命令或发 HTTP 就能用。
- 代价：缺 MCP 的自动发现能力；后续可把 `ahub` 包成 MCP server（roadmap）。

## ADR-008 需求边界：只接入非私密资产

- 问题：用户概念明确要求「非私密」。
- 选择：上传扫描拒绝含密钥形态的正文（`sk-`、`ghp_`、`AKIA`、`-----BEGIN PRIVATE KEY-----`、`.env` 文件、`node_modules`），并把「许可证三选一」设为必填；私有仓库内容由上传方自行负责。
- 代价：扫描是启发式，会漏；真实部署需在 CI 侧加 secret scanning。
