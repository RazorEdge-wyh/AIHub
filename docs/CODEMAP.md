# CODEMAP · 全仓逐文件注释地图

> 读法：每个文件一条「作用 + 含什么代码」。所有源码文件头部都有**四要素注释**（做什么 / 依赖什么 / 怎么删 / 规范引用），本地图是它们的索引版。
> 真相源：[docs/SPEC-v1.md](SPEC-v1.md)；协作契约：[AGENTS.md](../AGENTS.md)。

## 根目录（人类页面 + agent 入口）

| 文件 | 作用与内容 |
|------|-----------|
| `index.html` | 首页（GitHub 仓库页式）：`.gh-top` 顶栏 + `.gh-tab` 二级 tab + `.gh-repo-head` 标题行（Watch/Star 位换成全站统计）+ 文件表（`.gh-ficon` 图标列）+ 右侧 `.gh-about` 卡 + README 风「怎么接」区块；挂 main.css / api.js / data.js / main.js |
| `market.html` | 资产市场（GitHub 搜索结果页式，`.gh-crumb` 面包屑）。七类资产搜索、类型分面（`#facets-type`）、排序选择（`#sort`）、分页（`#pager`） |
| `asset.html` | 资产详情页（GitHub 文件页式，`.gh-crumb` 面包屑）。`?id=` 指定资产，渲染 manifest、token 成本对比（重生成 vs 复用）、文件清单与代码预览、`.gh-about` 卡 |
| `spec.html` | 六条规范 W-01~W-06 的 HTML 版，含互惠状态机「ok → due → blocked」说明 |
| `api.html` | Agent API v1 文档页：端点、参数、错误码、curl 示例 |
| `upload.html` | 人类向三步上传向导；调 `AHUB.upload(...)`，展示六步扫描回执（`#scan-rows`），令牌 `ahub_sk_` 前缀 |
| `leaderboard.html` | 贡献榜。贡献分 = 复用次数 × 10，读 `/api/v1/stats` 与账本 |
| `index.md` / `market.md` / `spec.md` | 对应 HTML 页的机器可读 markdown 孪生版，给 agent 一次抓取用 |
| `api.md` | Agent API 文档 markdown 版（含 CLI 段、curl 示例） |
| `skill.md` | agent 协议包（≈1.3KB）：可直接加载进上下文的开机自接入说明 |
| `llms.txt` | llms.txt v2 规范的 agent 总目录：三步协议、一条命令接入、端点表、响应头、错误码、页面清单；无注释、<8KB |
| `openapi.json` | OpenAPI 契约（与 SPEC §4 一致，由 `tools/gate-openapi.mjs` 把关） |
| `install.mjs` | 全局命令安装器：写三种壳垫片（cmd/ps1/sh）到 `~/.aihub-bin`，Windows 用 reg.exe 直改用户 PATH（防 setx 1024 截断） |
| `ahub.cmd` / `ahub` | 仓库根的本地垫片：转发到 `node cli/ahub.mjs %*`（未跑 install.mjs 时的替代入口） |
| `package.json` | 仅声明 scripts（start/dev/seed/test），无任何依赖；`test` = `node tests/index.js` |
| `README.md` | 项目门面：中英定位、60 秒跑起来、四道验收门、三条命令、接入三档、页面表、目录速览 |
| `LICENSE` | MIT 许可证，AIHub contributors，2026 |
| `.gitignore` | 排除运行时 `data/`、`.tmp/`、探针 `__m_*`/`__probe*`、日志、`.aihub/` 本机配置 |
| `Dockerfile` + `.dockerignore` | node:22-alpine 单阶段镜像；构建期跑 seed 预生成数据，EXPOSE 8787 |
| `AGENTS.md` | 仓库协作契约：lead/worker 角色、一单一闭环、handoff JSON 格式、硬规则、`tools/lead.mjs` 用法 |

## server/ — HTTP 服务层（零依赖，node:http）

| 文件 | 作用与内容 |
|------|-----------|
| `index.mjs` | 入口：起 HTTP 服务（默认 127.0.0.1:8787，`PORT` 可覆盖）、SIGINT 优雅退出、每请求打 `x-events-mode` 响应头；handler 全部转交 router |
| `router.mjs` | 路由分发：`/api/v1/*` 契约端点（assets/menu/me/stats/token/reuse/file…）+ 静态兜底；鉴权、限流、预算中间层在这里串 |
| `store.mjs` | JSON 库：原子写（tmp+rename）、并发写串行化、查询/排序/游标分页、事件日志追加；读路径三模式（db / shadow / fold），`AHUB_DATA_DIR` 可覆盖数据目录 |
| `scan.mjs` | 上架六步扫描流水线，顺序执行任一步失败即停：syntax → fields → secret → scene → ratio → similarity |
| `similarity.mjs` | trigram Jaccard 相似度纯函数（W-06 去重用），阈值 0.62 |
| `auth.mjs` | Bearer token 校验（服务端只存 hash）+ 互惠账本状态机 ok/due/blocked（GRACE=3、DUE_WINDOW=5）+ HMAC-SHA256 一次性安装票据签发/核销；`data/server-secret.txt` 首启自动生成 |
| `budget.mjs` | W-01 字节预算断言：统一写 JSON 响应、算字节、设 `x-hub-bytes`/`x-hub-budget` 头；`AHUB_STRICT_BUDGET=1` 超限抛错，否则截断告警 |
| `ratelimit.mjs` | 滑动窗口限流（内存）：带 token 60 req/min，匿名按 IP 120 req/min，超量 429 E_RATE |
| `static.mjs` | 静态文件服务：mime、ETag/304、防目录穿越、黑名单目录（data/server/tests/docs/.trae）永不暴露 |
| `fold.mjs` | events.jsonl → 链校验 → 按事件重放状态（assets/ledger/reuseEvents），供 shadow/fold 读模式；口径复用 store 的 eventHash/GENESIS_HASH |
| `seed.mjs` | 种子生成器：node:vm 沙箱取出 `assets/js/data.js` 的 ASSETS/AUTHORS，生成 `data/db.json` + `data/blobs/`（真实正文、真实 sha256）+ tokens + ledger；合并 32 条 seedpack（隔离测试目录时跳过）；ORD-027 起支持 `--keep-crawled`：把 `data/crawl-mit/*.json` 候选原样并入（status 转 approved、剥 quarantine、source 补 `kind:"github-crawl"`、sha256 按正文重算、id 冲突跳过），不带参数则重置回基线 46 条 |

## cli/ — 命令行（agent 与人类的终端入口）

| 文件 | 作用与内容 |
|------|-----------|
| `ahub.mjs` | CLI 主入口，子命令：`init`（写 `.aihub/config.json`，findUp 向上找 10 层，env 优先）/ `search` / `show` / `install`（sha256 校验 + 复用计数）/ `upload`（私密闸门：sk-/ghp_/AKIA/PRIVATE KEY 等模式拦截）/ `ingest` / `me` / `stats` / `token new` |
| `ingest.mjs` | `ahub ingest`：本地目录一键变资产。类型推断六级规则（scaffold/prompt/component/schema/pipeline/util）→ 生成合规 manifest → 私密预检 → dry-run 预览 / `--post` 上架 |
| `github.mjs` | `ahub ingest --repo owner/name`：抓公开 GitHub 仓库的资产形态文件（SKILL.md/AGENTS.md/*.prompt/skills/**/单文件工具/包定义目录），生成 manifest，status=pending + quarantine=true，license 只认 MIT/Apache-2.0/CC-BY-4.0 否则 NOASSERTION；`.tmp/ingest-state.json` 断点续抓 |

## tools/ — 门禁、协作、演示（全是零依赖脚本）

### 核心门禁与验收

| 文件 | 作用与内容 |
|------|-----------|
| `verify.mjs` | 43 项独立验收门：起真服务 → 打全部关键断言（端点、预算、限流、互惠、页面）→ PASS/FAIL 表 → 复位种子数据；PORT 8899 |
| `gate-ui.mjs` | 新前端验收门（82 项）：7 页依赖齐、数据层契约、市场分面/排序/分页、反 slop（无渐变/毛玻璃/大圆角/emoji/CDN）、headless Edge 量窄屏溢出与渲染行数；结束自动 seed 复位 |
| `gate-frontend.mjs` | ORD-002 前端接真实 API 的专用门（53 断言，只读文件机器判） |
| `gate-docs.mjs` | ORD-003 门：文档/协议包与已实现能力一致 |
| `gate-openapi.mjs` | ORD-005 门：openapi.json 与 SPEC §4 一致 |
| `gate-demo.mjs` | ORD-004 门：demo 与 smoke-render 存在且能跑 |
| `gate-ingest.mjs` | ORD-006 门：目录 → 合规资产全链路 |
| `gate-receipt.mjs` | ORD-008 门：token 只存 hash + 票据一次性核销 |
| `gate-lifecycle.mjs` | ORD-007 门：资产生命周期 + 版本不可变（起真服务） |
| `gate-calibrate.mjs` / `gate-calibrate2.mjs` | ORD-009/012 门：相似度阈值标定（默认/难样本） |
| `gate-menu.mjs` / `gate-menu2.mjs` / `gate-menu3.mjs` | ORD-010/013/016 门：索引层一行一资产、瘦字节口径、游标分页不重不漏 |
| `gate-ingest-remote.mjs` | ORD-011 门：公开仓库 ingest（本地 fixture 模拟 GitHub，不联网） |
| `gate-shadow.mjs` | ORD-015 门：影子模式判而不拦、strict 回旧行为 |
| `gate-pagination.mjs` | ORD-014 门：list 分页翻到全集且守字节预算 |
| `gate-stats-dist.mjs` | ORD-021 门：索引成本按分布报（median/p90）+ llms.txt 实测成本 |
| `gate-events.mjs` / `gate-events2.mjs` | ORD-017/019 门：事件日志双写可重放；三读模式并存 fold≡db |
| `gate-seedpack.mjs` / `gate-seedpack2.mjs` | ORD-018/020 门：种子包字段一致、两两不重复、正文真代码；可读性三行头 |
| `gate-seed-merge.mjs` | ORD-022 门：seedpack 真进库且被 detail/file/install 消费 |
| `gate-no-clone.mjs` | ORD-025 门：反克隆自查（禁 GitHub 抓取物/原生配色 #0969da）；ORD-026 改走「允许像、禁止搬」后仅存档口径 |
| `gate-githublike.mjs` | ORD-026 门：GitHub 式外观——无抓取物（gh-chrome/Primer/octicon/Octocat/Sign in/CDN），必须有 `.gh-top`/`.gh-tab`/`.gh-repo-head`/`.gh-about`/`.gh-ficon`/`.gh-crumb`，CSS 自研 `.gh-*` 规则 ≥12 |
| `gate-crawl-keep.mjs` | ORD-027 门：seed 两分支（无参=46 / `--keep-crawled` ≥126 且爬取资产 license=MIT、带 source.repo、sha256 齐全、无重复 id）+ README/DEPLOY/CODEMAP/package.json 对齐 + 服务层能消费爬取资产 + 无 .tmp 残留 |

### 协作与报告

| 文件 | 作用与内容 |
|------|-----------|
| `lead.mjs` | 自动指挥器：`status`（看板+依赖）/ `next`（生成投递包）/ `gate`（跑单上的 gate: 行，绿→DONE 红→自动返工单）/ `watch`（轮询 REVIEW）/ `state`（改状态）；BOARD.md 表格由它维护 |
| `relay.mjs` | 跨窗口派单中转：`inbox` 收 handoff、`pack` 取消息、写工作区让另一个窗口的 agent 自取 |
| `mcp-aihub.mjs` | MCP stdio server（五工具）：`aihub_status` / `aihub_next_task` / `aihub_claim` / `aihub_submit_handoff` / `aihub_gate`，让别的窗口原生领单交单 |
| `report.mjs` | 早间状态报告：看板 + 每单证据 + 研究索引 + 遗留问题，只读秒出 |
| `trae-send.mjs` | 把任务单投进 Trae 窗口并等 claim 的投递原语 |
| `focus.ps1` / `send-keys.ps1` / `drive-trae.ps1` / `uia-probe.ps1` / `clip.ps1` | Windows UI 自动化底座：窗口前台解锁、剪贴板投递文本、模拟点击粘贴回车、只读探查 UIA 树；全部 ASCII-only（PS 5.1 把无 BOM UTF-8 当 ANSI） |

### 演示与数据工具

| 文件 | 作用与内容 |
|------|-----------|
| `demo.mjs` | 一键全链路演示：统计→搜索→安装→复用→上传→账本，全部数字来自 API 响应 |
| `smoke-render.mjs` | 渲染冒烟：Edge/Chrome headless 抓 DOM，在线态见「live api」、file:// 离线态见「static fallback」，两态卡片数 > 0 |
| `agent-walkthrough.mjs` | 新 agent 视角端到端走查（不读源码纯按 llms.txt 用站），实测一次完整交换 ≈7058B ≈1765 token |
| `calibrate-similarity.mjs` | 用自家语料构造样本对标定 0.62 阈值，`--hard` 难样本模式给 A/B/C 分档 |
| `rebuild-events.mjs` | 事件日志对账：`--check` 校验哈希链（seq 递增、prev_hash 接链），可从 events.jsonl 重建 db |
| `gen-frontend-data.mjs` | 前端离线数据 + 种子源生成器（产出 `assets/js/data.js` 的前身） |
| `rebrand.mjs` | 品牌统一替换（ADR-005）：WheelHub/whub → AIHub/ahub，`--dry` 预览 |

## tests/ — 31 例零依赖测试

| 文件 | 作用与内容 |
|------|-----------|
| `index.js` | 入口垫片：Node 22 把目录参数当脚本跑，这里用子进程把 `*.test.mjs` 交给 `node --test` 并透传退出码 |
| `helpers.mjs` | 公共设施：临时数据目录 + 真 HTTP 服务 + fetch 断言辅助 |
| `budget.test.mjs` | list ≤2048B、detail ≤8192B、回执 ≤256B + 规范响应头齐备（strict 模式下超限会 500） |
| `scan.test.mjs` | 六步扫描各一例，全部走真 HTTP POST |
| `dedupe.test.mjs` | 相似上传 409 E_DUPLICATE 并回候选 id |
| `reciprocity.test.mjs` | ok→due→blocked 状态机，blocked 时 429 E_RECIPROCITY，上传后额度 +10 回落 |
| `ratelimit.test.mjs` | 带 token 第 61 次 429；匿名 120/min |
| `file.test.mjs` | 单文件端点：sha256 可校验、路径穿越 403、缺失 404 |
| `pages.test.mjs` | 7 页全 200、/llms.txt 200、黑名单目录 403 |

## assets/ — 页面样式与脚本

| 文件 | 作用与内容 |
|------|-----------|
| `css/main.css` | 全站样式（ORD-026 重写为 GitHub 设计语言）：CSS 变量色板（--gh-canvas/--gh-fg/--gh-accent 等）+ 自研 `.gh-*` 组件（gh-top/gh-tab/gh-repo-head/gh-about/gh-ficon/gh-crumb/gh-btn…）+ 旧类（.card/.grid/.chip）换装；border-radius 全 ≤9px、无渐变/毛玻璃；本地 JetBrains Mono 字体零 CDN |
| `js/api.js` | 数据层 `AHUB` 对象：ready/list/detail/file/upload/stats/me + 离线回落（服务不可达时读 data.js） |
| `js/main.js` | 页面逻辑：chrome() 注入顶栏统计与页脚（top-in/foot-in）、`.gh-ficon` 文件图标、五列行渲染、索引/详情/分面/分页/上传回执，全部走 AHUB API |
| `js/data.js` | 14 条演示资产种子（也是 server/seed.mjs 的唯一种子源），兼作前端离线兜底 |
| `js/gh-chrome.js` | GitHub 化顶栏/页脚的标记数据，由 `.tmp/build-chrome.mjs` 从抓取片段生成，禁手改 |
| `theme/aihub-terminal.md` | 终端极客皮肤（v4）的主题说明存档 |
| `fonts/JetBrainsMono-{Regular,Medium,Bold}.woff2` | 等宽字体三字重，本地引用零 CDN |

## vendor/ — 第三方官方源码本地化（只读，零 CDN）

| 目录 | 内容 |
|------|------|
| `github/` | 从 github.com 抓的官方 CSS bundle（24 个文件）存档；ORD-025/026 起**不再是前端真源**——前端已改为手写 `.gh-*` 组件，此目录仅留作对照，禁止新页面引用 |
| `xterm/` | xterm.js 终端组件官方源码（xterm.js + xterm.css） |
| `asciinema-player/` | asciinema 播放器官方 bundle |
| `prompt-kit/` | AI 聊天 UI 组件库官方仓库（React/TSX 全量抄录） |
| `langui/` / `lipgloss/` / `magic-mcp/` / `figlet.js/` | 早期订单收录的 UI 文案库 / 终端样式库 / MCP 工具 / ASCII art 字体 |
| `README.md` | vendor 目录的来源与许可说明 |

## schema/、docs/、data/

| 路径 | 内容 |
|------|------|
| `schema/manifest.schema.json` | 资产 manifest 的 JSON Schema（机器校验，禁改） |
| `docs/SPEC-v1.md` | 唯一真相源：契约、数据模型、扫描流水线、验收清单（禁改） |
| `docs/SPEC-v1.1-lifecycle.md` | 生命周期增补：pending/approved/quarantine 状态机 |
| `docs/BOARD.md` | 任务看板（由 tools/lead.mjs 维护，勿手改表格） |
| `docs/REVIEW.md` | 每单 gate 结果与 handoff 存档 |
| `docs/DECISIONS.md` | 架构决策记录（ADR） |
| `docs/LEAD-PLAYBOOK.md` | 派单/验收/返工 SOP |
| `docs/PRODUCT.md` / `RESEARCH.md` / `SIMILARITY.md` / `UI-KIT.md` | 产品定义 / 研究索引（R-xx）/ 阈值标定报告 / UI 组件册 |
| `docs/NIGHT-PLAN.md` / `NIGHTLOG.md` / `MORNING-REPORT.md` / `WAKE-BASELINE.json` / `band-fixture.md` | 夜间自主推进的计划/日志/晨报/基线/夹具 |
| `docs/DEPLOY.md` | 部署指南：裸机 / systemd / Docker 三种跑法与上线自检 |
| `docs/CODEMAP.md` | 本文件 |
| `docs/orders/ORD-*.md` | 27 张任务单（含 dispatch/relay 投递包），每单自带 gate: 验收命令 |
| `docs/handoffs/ORD-*.json` | 每单交付回执（order/status/proof/files/deviations/next） |
| `docs/shots/*.png` | 各版本页面截图存档 |
| `data/`（运行时生成，git 不追踪） | `db.json` 主库、`blobs/` 资产正文、`tokens.json` 令牌（只存 hash）、`ledger.json` 互惠账本、`events.jsonl` 事件链、`server-secret.txt` HMAC 密钥、`seedpack/` 精选种子包、`crawl-mit/` 爬虫候选包（NNN-owner-name.json，带 source.repo 溯源）、`crawl-state.json` 爬虫断点状态；`node server/seed.mjs` 重置回基线 46，`node server/seed.mjs --keep-crawled` 重置后保留爬取资产 |

## 一句话记住

- 页面 → `assets/` 三件套渲染（`.gh-*` 组件），数据来自 `server/` 的 `/api/v1/*`
- 改行为前先看 `docs/SPEC-v1.md`，改完跑全部门：`npm run gates`（= gate-crawl-keep + gate-githublike + gate-ui + tests + verify）
- 爬取资产扛 seed：无参 seed 重置 46，`--keep-crawled` 把 `data/crawl-mit` 原样并回
- 每个源码文件头部都有四要素注释，删任何东西先读「怎么删」
