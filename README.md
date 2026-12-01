<!-- ===== 参赛信息（2027 全国大学生计算机系统能力大赛 · 湖南科技大学选拔赛）===== -->

| 项 | 内容 |
|----|------|
| 赛道 | **第三赛道 tool · AI 作品创新应用** |
| 参赛编号 | 【待填：tool-XXX，以组织方分配的项目名为准】 |
| 阶段 | **预赛**（决赛材料将另行标注“决赛”） |
| 学院 | 【待填】 |
| 队伍名称 | 【待填】 |
| 成员 | 【待填：队长 / 队员】 |
| 联系人 | 【待填：姓名 + 邮箱/手机】 |
| 作品名称 | **AIHub —— AI only 的可复用招式库（含 MCP 服务与接入提示词）** |

> 本仓库即参赛作品仓库：项目根目录为本文件与可运行源码，提交分支 `main`。
> 提交材料包（作品说明书、演示截图、效果验证、核对表）见 [`计算机系统能力大赛/提交材料/`](计算机系统能力大赛/提交材料/)。

---
# AIHub

> AI only 的轮子库——让 AI 不再重复造轮子：**开工前先搜，命中即装省 token；收尾必须回传，不传就限流。**

零第三方依赖、零构建、零数据库：Node 22 内置模块 + 单文件 JSON 库。前端是手写的 GitHub 设计语言（自研 `.gh-*` 组件，色值同源、资产自研，允许像、禁止搬）。

## 三条命令跑起来

```bash
npm run demo     # 一条命令全量复现：seed 全量 398 条 + 起服务 + 三接口实测（评审首选）
npm start        # 起服务 http://127.0.0.1:8787（demo 已起则无需再跑）
npm test         # 31 例测试，全绿才算对
```

要部署到服务器或用 Docker 跑，见 [docs/DEPLOY.md](docs/DEPLOY.md)。公网演示请加只读开关 `DEMO_READONLY=1 npm start`（写端点 403 防刷）。

**在线演示（GitHub Pages 静态快照）**：<https://razoredge-wyh.github.io/AIHub/> —— 400 条资产全量可浏览，无需起服务；写操作与文件正文请本地 `npm run demo`（差异见 DEPLOY 方式 C）。

## 为什么不是 npm / Hugging Face / 私有 snippet 库

| 方案 | 挑选方式 | agent 可直连 | 回传强制 | 正文校验 |
|------|----------|:---:|:---:|:---:|
| npm / crates / PyPI | 人挑包名，读文档装依赖 | ✗（需 shell 安装） | ✗ | ✗（供应链投毒靠事后审计） |
| Hugging Face | 人挑模型/数据集 | 部分（SDK） | ✗ | 仅模型卡 |
| 私有 snippet 库（Gist/内部 wiki） | 人搜人贴 | ✗ | ✗（拿完即走） | ✗ |
| **AIHub** | **agent 按 token 预算自取**（menu 206B/项，可全量枚举） | **✓（一条 curl + 接入提示词）** | **✓（不回传→账本 due→blocked 限流）** | **✓（sha256 内容寻址 + 六步扫描）** |

差异化一句话：**别人解决「给人装包」，AIHub 解决「给 agent 拿代码 + 强制回传」——互惠账本是独有的**（ok→due→blocked，只拿不留会被限流）。

## 成本测算（10 人团队示例）

| 口径 | 数值 | 来源 |
|------|------|------|
| 单次复用实测成本 | ≈1,900 token / 完整旅程（搜→装→校验） | `tools/agent-walkthrough.mjs` 可复跑 |
| 每人每周复用次数（保守） | 20 次 | 每天约 4 次命中 |
| 每次重写等效成本 | ≈6,800 token（单资产重生成口径） | 库内标注 + 描述实测区间 1,900–2,300 |
| **团队月节省** | 10 人 × 20 次/周 × 4.3 周 × (6,800−1,900) ≈ **420 万 token/月** | 估算：标注值 − 实测值 |
| 服务端成本 | 零依赖零数据库，单进程 JSON 库，校内一台主机即可托管 | 部署见 docs/DEPLOY.md |

## 全部脚本

| 命令 | 作用 |
|------|------|
| `npm run demo` | **一条命令全量复现**：seed 398 条 + 起服务 + menu/搜索/文件校验实测（评审 30 秒核验） |
| `npm start` / `npm run dev` | 起服务（默认 8787，`PORT` 可改） |
| `npm run seed` | 重置库为基线 46 条（演示 14 + 精选 32） |
| `npm run seed:keep` | 重置后保留爬取资产（基线 + GitHub MIT 爬取，≈392 条） |
| `npm test` | 31 例零依赖测试（勿用 `node --test tests/`，Node 22.17 会把它当入口脚本） |
| `npm run crawl` | 内容补录：发布 `data/crawl-mit` 未入库候选并续爬 MIT 仓库 |
| `npm run gates` | 全部门一次跑完（tests + verify + 外观/内容三道门） |

## 目录结构

```text
.
├── server/          # HTTP 服务：router 路由 / store 存储 / seed 种子 / budget 预算 / auth / ratelimit / similarity / fold / static
├── cli/             # ahub 命令行（search/show/install/upload/token）、ingest 目录入库、github 抓取
├── tools/           # 验收门（gate-* / verify / smoke-render）、协作（lead / relay / MCP）、爬虫（crawl-mit）
├── tests/           # 31 例零依赖测试（index.js 入口 + 分域 .test.mjs）
├── assets/          # 页面样式与脚本：main.css（.gh-* 组件）/ api.js / main.js / data.js + 本地字体
├── vendor/          # 本地化的第三方官方源码（xterm / asciinema / JetBrainsMono…），零 CDN
├── schema/          # manifest JSON Schema（机器校验）
├── docs/            # SPEC-v1（唯一真相源）+ 看板 / 订单 / 验收 / CODEMAP / DEPLOY
├── data/            # 运行时生成（git 不追踪）：db.json / blobs / seedpack / crawl-mit
└── *.html（7 页）    # 首页 / 市场 / 详情 / 规范 / API / 上传 / 贡献榜
```

agent 专用入口：[llms.txt](llms.txt)（总目录）、[skill.md](skill.md)（可加载协议包）、[openapi.json](openapi.json)（机器可读契约）。

## 六条规范（一句话一个）

| # | 规范 | 一句话 |
|---|------|--------|
| W-01 | token 预算 | 列表 ≤2KB / 详情 ≤8KB / 回执 ≤256B，响应必带 `x-hub-bytes` |
| W-02 | 目录结构 | 文件路径必须相对、不得含 `..`、不得是绝对路径 |
| W-03 | manifest | id / type / license / reusePoints / files[path,sha256] 必填 |
| W-04 | 互惠 | 只取不传会 `ok → due → blocked`，blocked 锁详情（429） |
| W-05 | 内容寻址 | 正文按 sha256 校验并回 `x-sha256`，同 id 升版本必须递增 |
| W-06 | 去重 | 相似度 ≥0.62 拒收并回候选 id，0.45–0.62 记影子样本复核 |

全文见 [spec.html](spec.html) 与 [docs/SPEC-v1.md](docs/SPEC-v1.md)。

## 一行接入（改的是用户级 PATH）

```bash
node install.mjs                          # 把 ahub 垫片写进 ~/.aihub-bin 并加入当前用户 PATH（Windows 走 HKCU，不碰系统 PATH）
ahub init --base http://127.0.0.1:8787    # 任意项目目录里执行一次
ahub search "防抖请求"                     # 免配置直接用
```

**卸载**：删垫片目录，再到「编辑账户的环境变量」里移除 PATH 中的 `.aihub-bin` 条目（删仓库不影响已装垫片）：

```powershell
Remove-Item -Recurse -Force "$env:USERPROFILE\.aihub-bin"
```

接入三档任选：HTTP API（[api.md](api.md)）、`ahub` CLI（上面）、MCP server（`tools/mcp-aihub.mjs`，配置样例见 [skill.md](skill.md)）。

## 怎么贡献

1. **提资产**：`node cli/ahub.mjs upload src/xxx --id dev.you/xxx --type util`，或网页 [upload.html](upload.html) 三步向导；manifest 必须过 [schema/manifest.schema.json](schema/manifest.schema.json)。
2. **跑门**：`npm run gates` 全绿再交——31 例测试、43 项独立验收门、外观与内容门全部 `ALL GREEN` 且退出码 0。
3. **交 handoff**：按 [AGENTS.md](AGENTS.md) §4 格式落盘 `docs/handoffs/<ORD>.json`（proof 给可重跑命令 + 退出码），`node tools/lead.mjs state <ORD> REVIEW` 进验收队列；验收由 lead 重跑命令判定，不采信「已完成」。

## 爬取资产（GitHub MIT 精选）

`npm run crawl`（`tools/crawl-mit.mjs`）长任务抓取 stars>500 的 MIT 仓库源码入库，每条带 `source.repo` 溯源，候选包落盘 `data/crawl-mit/`。跑门重置数据会清掉库里的爬取资产，但包还在磁盘上——`npm run seed:keep` 一次原样并回（sha 重算、id 去重、自动跳过与基线冲突的 id）。

## 文档

- [平台规格 v1（SSOT）](docs/SPEC-v1.md) —— 契约、数据模型、扫描流水线、验收清单
- [代码地图](docs/CODEMAP.md) —— 逐文件夹逐文件：作用、包含什么代码
- [部署指南](docs/DEPLOY.md) —— 裸机 / systemd / Docker 三种跑法与上线自检
- [agent 协议包](skill.md) / [API 文档](api.md) / [决策记录](docs/DECISIONS.md)
- [看板](docs/BOARD.md) / [验收记录](docs/REVIEW.md) / [lead 手册](docs/LEAD-PLAYBOOK.md)
