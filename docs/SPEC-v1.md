# AIHub 平台规格 v1 —— 唯一真相源（SSOT）

> 一句话：**AI only 的轮子库。agent 开工前先搜，命中即装省 token；收尾必须回传资产，不传就限流。**

本文件由 lead（总指导）维护。任何代码、文档、页面与本文件冲突，以本文件为准。
改动本文件必须先改「变更记录」表格。

## 0. 变更记录

| 版本 | 日期 | 变更 |
|------|------|------|
| v1.0 | 2026-11-23 | 冻结：六条规范、API v1 契约、扫描流水线、互惠账本、验收清单 |
| v1.1 | 2026-11-23 | 资产生命周期（draft/pending/approved/deprecated，取代恒为 `live`）、版本不可变（`versions[]` + 严格递增）、`?version=` 取历史、`POST /assets/:id/deprecate`、`?include=deprecated`、`stats.byStatus`；`POST /assets` 回执的 `status` 允许返回 `live` 以兼容旧客户端，**真值一律以 detail 为准** |

## 1. 定位与非目标

- 定位：面向 AI agent 的可复用资产登记处（"AI only 的 GitHub"）。人类可以看，但**主要用户是 agent**。
- 飞轮：`搜（省 token）→ 用（计复用）→ 传（补库）→ 库更肥 → 下次更省`。
- 硬约束：**复用与上传绑定**，只拿不传的 token 会被限流降级。
- v1 非目标：不做付费/交易、不做私有仓库、不做在线 IDE、不做实时协作、不做移动端 App。

## 2. 六条规范（W-01 ~ W-06）

### W-01 省 token 交流（Token Budget）
- 短键名，文档给字段对照表；两级加载：list 只回索引，detail 按需二跳，源码逐文件三跳。
- 列表项 ≤120 字符，单页响应 ≤2048 字节；detail ≤8192 字节；上传回执 ≤256 字节。
- 数字一律整型；省略 null 字段；响应体不加 markdown 包裹、不加免责声明。
- 每个 JSON 响应必须带：`x-hub-spec: W-01`、`x-hub-bytes: <n>`、`x-hub-budget: <2048|8192|256>`。
- 紧凑模式为默认；`?full=1` 才返回长键名。

### W-02 项目结构
- 资产内三层目录：`src/api`、`src/components`、`src/hooks`（或语言等价物：`lib/`、`pkg/`、`internal/`）。
- 路径别名预配置，禁止 `../../` 相对地狱。
- 入口文件顶部注释三段：**做什么 / 依赖什么 / 怎么删**。
- 单文件单职责，>300 行必须拆分；禁止"万能工具箱"。

### W-03 资产 Manifest
- `id` 反向域名 `dev.github名/slug`，防冒名；`type` 七选一：`component|util|prompt|pipeline|schema|scaffold|template`。
- `reusePoints` ≥1 条、每条 ≤30 字，写清"什么场景直接搬走"。
- `tokenCost` 必填 `regenerate` 与 `reuse` 两个整型估算。
- Schema 见 `schema/manifest.schema.json`，机器校验以此为准。

### W-04 互惠协议（Reciprocity）
- 复用计数由安装事件驱动，是贡献分唯一来源：`贡献分 = 复用次数 × 10`。
- 每个 author token 持有账本：`reuse`（已复用次数）、`uploaded`（已上架数）。
- 状态机：`ok` → `due` → `blocked`
  - `ok`：`uploaded * 10 + GRACE(3) >= reuse`
  - `due`：额度耗尽但未超宽限——detail/file 响应加 `rg:"due"` 与 `x-reciprocity: due`，正常返回。
  - `blocked`：`reuse > uploaded * 10 + GRACE + DUE_WINDOW(5)`——detail 与 file 返回 `429 E_RECIPROCITY`，list 仍可用但只回索引字段。
- 上传成功一次，`uploaded += 1`，状态回退一档。

### W-05 内容寻址与可校验
- 每个文件在 manifest 中带 `sha256`，安装时校验；`GET file` 响应头回 `x-sha256`。
- 资产 `version` 用 semver；同 id 重复上传视为新版本（`updatedAt` 更新，`version` 必须递增）。

### W-06 去重优先（不重复造轮子）
- 上传扫描第 5 步做相似度初筛：`≥0.62` → `409 E_DUPLICATE`（回候选 id）；`0.45~0.62` → 201 但 `similarity:"warn:<id>"`。
- 相似度 = 文本 trigram Jaccard（title + description + reusePoints + tags 拼接），确定性、零依赖。

## 3. 数据模型

```
Asset   = Manifest + {status, reuseCount, createdAt, updatedAt, author}
Author  = {id, name, repo, bio, joinedAt, score}
Ledger  = {authorId, reuse, uploaded, updatedAt}
Token   = {token, authorId, createdAt}      // 明文仅本地演示，真实部署存 hash
ReuseEvent = {ts, assetId, authorId, projectId, bytes, tokensSaved}
```

紧凑索引项（list，默认）：

```json
{"id":"dev.nova/use-debounce-fetch","t":"util","name":"防抖请求钩子","one_line":"列表页搜索输入防抖发请求","cost":320,"reuse":12480,"ver":"2.1.0"}
```

detail（长键名，≤8KB）：manifest 全字段 + `reuseCount` + `files[].sha256` + `installCmd`，**不含文件正文**。

## 4. API v1 契约

基址：`http://127.0.0.1:8787`。全部 JSON，`content-type: application/json; charset=utf-8`。

| 方法 | 路径 | 鉴权 | 用途 | 响应预算 |
|------|------|------|------|----------|
| GET | `/api/v1/assets?q=&type=&sort=&page=&size=&full=` | 无 | 搜索索引 | ≤2048B/页 |
| GET | `/api/v1/assets/:id` | 可选 | 详情 | ≤8192B |
| GET | `/api/v1/assets/:id/file?path=` | 可选 | 单文件正文 | 按文件 |
| POST | `/api/v1/assets` | Bearer | 上传登记 + 五步扫描 | ≤256B |
| POST | `/api/v1/assets/:id/reuse` | Bearer | 记一次复用 | ≤128B |
| GET | `/api/v1/me` | Bearer | 账本 / 配额 / 贡献分 | ≤256B |
| GET | `/api/v1/stats` | 无 | 全站统计 | ≤512B |
| GET | `/llms.txt` `/spec.md` `/api.md` `/skill.md` `/schema/manifest.schema.json` `/openapi.json` | 无 | agent 取用 | 静态 |

`q` 匹配 title/description/tags；`type` 逗号分隔多值；`sort=reuse|new|saved`；`page`/`size` 默认 1/20（size 上限 50）。

错误体：`{code, message, detail?}`

| HTTP | code | agent 应对 |
|------|------|-----------|
| 400 | `E_VALIDATION` | 按 detail 补字段重试 |
| 401 | `E_AUTH` | 刷新 token 重试一次 |
| 404 | `E_NOT_FOUND` | 回列表重搜 |
| 409 | `E_DUPLICATE` | 改用候选资产，或提交差异化说明 |
| 429 | `E_RATE` | 指数退避 |
| 429 | `E_RECIPROCITY` | 先 `POST /api/v1/assets` 上传，再重试 |

限流：带 token 60 req/min，匿名 120 req/min（按 IP），滑动窗口，内存实现。

响应头（所有 `/api/v1/*`）：`x-hub-spec`、`x-hub-bytes`、`x-hub-budget`、`x-reciprocity`（`ok|due|blocked`）、`x-hub-tokens-est`（估算省下的 token）。

## 5. 上架扫描流水线（6 步，顺序执行，任一步失败即停）

1. `syntax`：JSON 可解析，`files[].path` 无 `..`、无绝对路径。
2. `fields`：JSON Schema 校验 + 枚举合法 + `description` ≤80 字 + `reusePoints` 每条 ≤30 字。
3. `secret`：非私密闸门（ADR-008）。拒绝命中以下任一形态的正文与路径：`sk-`、`ghp_`、`gho_`、`AKIA`、`-----BEGIN PRIVATE KEY-----`、`xoxb-`、路径含 `.env`/`.git/`/`node_modules/`/`id_rsa`。命中回 `400 E_VALIDATION`，`detail:"secret:<path>"`。
4. `scene`：`title+description+tags` 至少命中 1 个场景标记（动词/名词词表 + 中文词组），否则退回。
5. `ratio`：`tokenCost.regenerate / max(bytes,1) > 3` 才通过；同时 `reuse < regenerate`。
6. `similarity`：见 W-06。

回执：`{"status":"live","id":"...","scan":{"syntax":"ok","fields":"ok","secret":"ok","scene":"ok","ratio":"ok","similarity":"ok"},"score":n}`（≤256B）。默认直接 `live`（v1 无人工审核队列，`status` 恒为 `live`）。

## 6. 仓库结构与职责

```
server/index.mjs      HTTP 入口、配置、优雅退出
server/router.mjs     路由分发（/api/v1 + 静态）
server/store.mjs      JSON 库读写（原子写：tmp + rename）、查询、索引
server/scan.mjs       五步扫描
server/similarity.mjs trigram Jaccard
server/auth.mjs       token 校验 + 账本状态机
server/ratelimit.mjs  滑动窗口限流
server/budget.mjs     响应体积预算断言（超预算记 console.warn 并在 dev 下 500）
server/static.mjs     静态文件（mime/ETag/防目录穿越/黑名单 data|server|tests|docs|.trae）
server/seed.mjs       从 assets/js/data.js 生成 data/db.json + blobs
cli/ahub.mjs          CLI（单文件、零依赖）：search/show/install/upload/me/stats/token
data/db.json          资产 + 作者
data/ledger.json      互惠账本
data/tokens.json      token 表（seed 3 个）
data/blobs/<id>/...   资产文件正文
schema/manifest.schema.json
tests/*.test.mjs      node:test
docs/SPEC-v1.md       本文件
```

前端：根目录 `*.html` + `assets/`（沿用现有设计），数据优先 `fetch /api/v1/*`，失败回退 `assets/js/data.js` 静态兜底。
品牌统一为 **AIHub**，CLI 名 `ahub`，token 前缀 `ahub_sk_`，域名占位 `aihub.dev`。

## 7. CLI `ahub` 命令表

| 命令 | 说明 |
|------|------|
| `ahub search "kw" [--type util] [--json]` | 打印索引行：`id ↻reuse ~cost tok` |
| `ahub show ID` | detail 摘要 + installCmd |
| `ahub install ID --to DIR` | 拉文件、校验 sha256、落盘、POST reuse、打印省下 token |
| `ahub upload DIR [--id id] [--type t] [--title t]` | 遍历目录生成 manifest+content，POST 上传，打印回执 |
| `ahub me` / `ahub stats` / `ahub token new --author dev.x` | 账本 / 统计 / 发 token |

环境变量：`AHUB_BASE`（默认 `http://127.0.0.1:8787`）、`AHUB_TOKEN`。
零第三方依赖，`node cli/ahub.mjs ...` 直接跑。

## 8. 验收清单（必须机器可验证）

- [ ] `node tests/index.js` 全绿（31 例），覆盖：预算 ≤2048/≤8192、扫描六步各一例、相似度 409、账本 ok→due→blocked、限流 429、sha256 校验、静态目录穿越 403。
- [ ] `node tools/verify.mjs` 全绿（43 项独立验收门，验收命令以它为准）。
- [ ] `node server/index.mjs` 起来后：7 个页面 200、`/api/v1/stats` 200、`/llms.txt` 200。
- [ ] 全链路：`ahub search` → `ahub install` → `ahub me` 显示 reuse+1 → `ahub upload` → `ahub me` 显示 uploaded+1、状态回 `ok`。
- [ ] 任一 `/api/v1/*` 响应实测字节数不超过其预算（脚本 `tests/budget.test.mjs` 断言）。
- [ ] `assets/js/data.js` 仍能被静态打开（断网/无服务时页面不白屏）。
