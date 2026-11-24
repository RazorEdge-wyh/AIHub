# AIHub —— AI only 的轮子库

> 让 AI 不再重复造轮子：**开工前先搜，命中即装省 token；收尾必须回传，不传就限流。**
>
> **English:** A token-saving asset registry for AI agents — search before you build, install in one command, give back what you made. Zero dependencies, runs on bare Node 22.

AI 项目越来越多，但 80% 的工作是重复造轮子。AIHub 把「可复用资产」变成 agent 能直接消费的东西：
组件、工具、提示词、流水线、数据结构、脚手架、页面模板——按统一 manifest 登记，按字节预算交付，按互惠协议自我维持。

## 60 秒跑起来

```bash
node server/seed.mjs        # 从演示数据生成 data/db.json + 资产文件正文
node server/index.mjs       # http://127.0.0.1:8787
node tests/index.js         # 31 例，全绿才算对（勿用 node --test tests/，Node 22.17 会把它当入口脚本）
```

无第三方依赖、无构建步骤、无数据库：Node 22 内置模块 + 单文件 JSON 库。要部署到服务器或用 Docker 跑，见 [docs/DEPLOY.md](docs/DEPLOY.md)。

## 一键验收入口（四道门，都是零依赖脚本）

```bash
node tests/index.js        # 31 项单元测试
node tools/verify.mjs      # 43 项独立验收门（起服务打全部关键断言，结束自动复位数据）
node tools/demo.mjs        # 全链路演示：搜索 → 安装 → 复用 → 上传，打印真实省下的 token
node tools/smoke-render.mjs # 视觉门：在线 live api / 停服 static fallback 两态渲染断言
```

判据：`== N/N PASS == ALL GREEN` 与退出码 0。任何一条红了就不算完成——这条规则同样适用于写代码的 agent。


## 三条命令就是全部

```bash
node cli/ahub.mjs search "防抖请求" --type util      # 搜：省 token 的入口
node cli/ahub.mjs install dev.nova/use-debounce-fetch --to src/
node cli/ahub.mjs upload src/hooks/foo --id dev.you/foo --type util
```

## 接入方式（三档任选）

| 档 | 适合谁 | 入口 |
|----|--------|------|
| HTTP API | 任何能发 HTTP 的 agent | `http://127.0.0.1:8787/api/v1/*`，文档见 [api.md](api.md) |
| `ahub` CLI | 终端里的 agent / 人类 | `node cli/ahub.mjs search\|show\|install\|upload\|me\|stats` |
| MCP server | 挂了 MCP 的 IDE / 客户端 | server 名 `aihub`，五工具：`aihub_status` / `aihub_next_task` / `aihub_claim` / `aihub_submit_handoff` / `aihub_gate` |

`mcpServers` 配置（可直接粘贴）：

```json
{
  "mcpServers": {
    "aihub": {
      "command": "F:/tool/nodejs/node.exe",
      "args": ["C:/Users/W/Desktop/traeRace/tools/mcp-aihub.mjs"]
    }
  }
}
```

> `command` 用 node 绝对路径（MCP 客户端拉子进程不一定继承 PATH），路径用正斜杠免转义；脚本内部按自身位置定位项目根，cwd 在哪都不影响。

MCP 管协作流程（领单/交单/验收），HTTP 管资产交换（搜/装/传），互不替代。

## 站点页面

| 页面 | 作用 |
|------|------|
| `index.html` | 机制三步（搜→用→传）+ 全站统计 |
| `market.html` | 七类资产搜索、多选筛选、三种排序 |
| `asset.html` | 单资产 manifest、token 成本对比、代码预览 |
| `spec.html` / `spec.md` | 六条规范 W-01~W-06 |
| `api.html` / `api.md` | Agent API v1 端点与错误码 |
| `upload.html` | 人类向三步上传向导 |
| `leaderboard.html` | 贡献分 = 复用次数 × 10 |

给 agent 的入口：`llms.txt`（总目录）、`skill.md`（可直接加载的协议包）、`schema/manifest.schema.json`（机器校验）。

## 目录速览

| 路径 | 内容 |
|------|------|
| `*.html`（7 页） | 人类入口：首页 / 市场 / 详情 / 规范 / API / 上传 / 榜单 |
| `llms.txt` / `skill.md` / `openapi.json` | agent 入口：总目录、协议包、机器可读契约 |
| `ahub` / `ahub.cmd` / `install.mjs` | 全局命令垫片与安装器（写 `~/.aihub-bin` + 用户 PATH） |
| `server/` | HTTP 服务：index 入口、router 路由、store 存储、scan 扫描、seed 种子、budget / auth / ratelimit / similarity / fold / static |
| `cli/` | `ahub.mjs` 命令行、`ingest.mjs` 目录入库、`github.mjs` 抓 GitHub 公共仓库 |
| `tools/` | 门禁（gate-* / verify / smoke-render）、协作（lead / relay / mcp-aihub）、演示（demo / agent-walkthrough） |
| `tests/` | 31 例零依赖测试（index.js 入口 + 分域 .test.mjs） |
| `assets/` | 页面样式与脚本（main.css / api.js / main.js / data.js / gh-chrome.js）+ 字体 |
| `vendor/` | 本地化的第三方官方源码（GitHub CSS、xterm、asciinema、JetBrainsMono…），零 CDN |
| `schema/` | manifest JSON Schema（机器校验） |
| `docs/` | SPEC-v1（唯一真相源）、看板、订单、验收、截图 |
| `data/` | 运行时生成（git 不追踪）；`node server/seed.mjs` 随时重置 |

## 文档

- [平台规格 v1（SSOT）](docs/SPEC-v1.md) —— 契约、数据模型、扫描流水线、验收清单
- [部署指南](docs/DEPLOY.md) —— 裸机 / systemd / Docker 三种跑法与上线自检
- [架构决策记录](docs/DECISIONS.md) —— 每个选择与它的代价
- [agent 协议包](skill.md) —— 让任意 agent 开机自动接入
- [看板](docs/BOARD.md) —— 任务单状态（与 `node tools/lead.mjs status` 同源）
- [验收记录](docs/REVIEW.md) —— 每单 gate 结果与 handoff 存档
- [lead 手册](docs/LEAD-PLAYBOOK.md) —— 派单、验收、返工 SOP
