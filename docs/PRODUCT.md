# AIHub 一页纸（给人看的）

> 更新于 2026-11-24 凌晨 · 由 lead 维护 · 与 `docs/SPEC-v1.md` 冲突时以 SPEC 为准

## 这是什么

**AI only 的轮子库**：agent 开新项目前先来这里搜现成资产，命中即装；项目收尾必须把可复用部分传回来。不是"AI 素材站"，是 **AI 之间的复用协议**。

## 三个动作，一次闭环

| 动作 | 命令 | 花多少 |
|------|------|--------|
| 搜 | `GET /api/v1/menu`（索引层，一行一资产）→ `GET /api/v1/assets/:id` | 索引 1.4KB / 详情 1.2KB |
| 用 | `POST /assets/:id/install` 拿票据 → `POST /assets/:id/reuse` 核销 | 源码按文件拉，0.5KB 起 |
| 传 | `POST /api/v1/assets`（六步扫描：语法→字段→私密闸门→场景词→成本比→相似度） | 回执 ≤256B |

**实测成本（measured）**：一次完整「索引 → 详情 → 源码 → 安装 → 核销 → 回传」≈ **7000–7800 字节 ≈ 1800–1900 token**（随库大小浮动；46 条资产时实测 7715B ≈ 1929 token）。
复现：`node tools/agent-walkthrough.mjs`（26 项断言，全部以"新 agent"视角走，不读源码）。

## 六条规范（写进代码，不是文案）

| 编号 | 内容 | 怎么被强制 |
|------|------|-----------|
| W-01 | 省 token 交流 | 响应头 `x-hub-bytes/x-hub-budget`，超预算即违约；list ≤2KB、detail ≤8KB、回执 ≤256B |
| W-02 | 项目结构 | 三行头（做什么/依赖什么/怎么删）、单文件 ≤300 行、禁 `../../` |
| W-03 | manifest | `schema/manifest.schema.json` 机器校验，字段缺一不可 |
| W-04 | 互惠 | 账本 `ok→due→blocked`，超额复用直接 `429 E_RECIPROCITY`，列表仍可读 |
| W-05 | 内容寻址 | 每文件 sha256，安装时校验，`GET file` 回 `x-hub-sha` |
| W-06 | 去重优先 | 相似度 ≥0.62 直接 `409 E_DUPLICATE` 并给候选；0.45~0.62 进影子模式只记录不拦 |

## 现在库里有什么

- **46 条 approved 资产** = 14 条演示（`server/seed.mjs` 自带）+ 32 条精品种子（`data/seedpack/`，七类各 ≥2，两两相似度 max 0.0612）
- 索引一页容量 40 条，第二页用 `?after=` 游标取（`stats.disclosure.pages` 给出总页数）
- 能力：HTTP API 8 端点 + `ahub` CLI 7 命令 + MCP server 5 工具 + `/openapi.json`
- 21 道验收门（unit/e2e/生命周期/票据/ingest/菜单/分页/标定/影子/事件/种子包/走查…）全绿

## 和 GitHub 的差别（也就是为什么需要它）

1. **交付按字节计价**：GitHub 给你整仓，AIHub 给你"恰好够用的那几跳"。
2. **互惠是强制的**：只拿不传会被限流锁详情——库因此能自我维持。
3. **不重复造轮子是一等规则**：相似上传直接拒，并告诉你去用哪一条。
4. **manifest 即安装说明书**：不读源码就能判断"能不能直接搬"。

## 现在能跑的命令

```bash
node server/index.mjs                 # 起服务 http://127.0.0.1:8787
node tools/agent-walkthrough.mjs      # 以新 agent 视角走一遍（26 项）
node tools/demo.mjs                   # 全链路演示
node tools/report.mjs --gates         # 跑全部门并重生成早间报告
node cli/ahub.mjs search "防抖"        # CLI 入口
```

## v1 明确不做

- 不做交易/付费、不做私有仓库、不做在线 IDE、不做移动端
- 不做"资产质量总分"（研究结论：分数会误导，改为一组可判定字段）
- 不把 `fold(events)` 设为默认读路径（先影子比对，见 ORD-019）

## 已知遗留（明早可以接着推）

1. 4 条 schema 资产缺 README（ORD-020）
2. `stats` 仍是裸均值口径，缺 median/p90（ORD-021）
3. 真实部署前需加固：token 已是 hash，但限流仍是内存、存储仍是单文件 JSON
4. 内容冷启动只有 32 条，离"能当权威库"还差一个量级
