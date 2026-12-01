# BOARD —— 文件看板（唯一任务调度源）

> 规则见 `AGENTS.md`。认领 = 在任务单首行写 `claim: <名字> @ <时间>` 并把行移到 DOING。
> 本文件由 lead 维护状态；worker 只在自己的单子里写 claim 与 handoff。

## 状态列

| 列 | 含义 |
|----|------|
| BACKLOG | 已拆单，未认领 |
| DOING | 已认领，正在做（同一 worker 只允许 1 单） |
| REVIEW | 已 handoff，等 lead 独立验收 |
| DONE | lead 验收通过并记入 `docs/REVIEW.md` |
| BLOCKED | 需要 lead 决策或改契约 |

## 当前看板

| 单号 | 任务 | 交付物 | 负责人 | 状态 |
|------|------|--------|--------|------|
| ORD-001 | 后端 API + CLI + 扫描 + 测试 | `server/**` `cli/ahub.mjs` `tests/**` `data/**` | glm53flash（lead 直接派发） | DONE（自动门全绿） |
| ORD-002 | 前端接真实 API + 品牌统一 AIHub | `*.html` `assets/js/api.js` 接线、`spec.html` `api.html` `upload.html` 改写 | 待认领（建议 glm5.3flash） | DONE（自动门全绿） |
| ORD-003 | 站点文档与 agent 协议包对齐 | `llms.txt` `skill.md` `spec.md` `api.md` 与 SPEC 一致性检查 | 待认领 | DONE（自动门全绿） |
| ORD-004 | 一键演示脚本 + 截图验收 | `tools/demo.mjs`（起服务、跑全链路、打印省 token 报告） | 待认领 | DONE（自动门全绿） |
| ORD-005 | 补 `/openapi.json`（根目录新增，需单里明写） | `openapi.json` | lead（worker 窗口无人值守） | DONE（49/49） |
| ORD-006 | `ahub ingest`：本地目录一键变资产（冷启动入口） | `cli/ahub.mjs` 新增 ingest、可加 `cli/ingest.mjs` | 待认领（建议 glm5.3flash） | DONE（自动门全绿） |
| ORD-007 | 资产生命周期（draft→pending→approved→deprecated）+ 版本不可变 | `server/store.mjs` `server/router.mjs` `server/seed.mjs` | 待认领（ORD-006 之后） | DONE（自动门全绿） |
| ORD-008 | 身份与安装票据（token 只存 hash + 一次性 receipt 核销） | `server/auth.mjs` `server/router.mjs` `server/seed.mjs` `data/tokens.json` | 待认领（ORD-007 之后） | DONE（自动门全绿） |
| ORD-009 | 相似度阈值标定（0.62/0.45 → 实测值） | `tools/calibrate-similarity.mjs` `docs/SIMILARITY.md` | 待认领（可并行） | DONE（自动门全绿） |
| ORD-010 | 索引层 `/api/v1/menu` + `stats.disclosure` 字节比 | `server/router.mjs` `server/store.mjs` `llms.txt` `api.md` | 待认领（ORD-009 之后） | DONE（自动门全绿） |
| ORD-011 | `ahub ingest --repo`：抓公开仓库（落 pending + quarantine） | `cli/ahub.mjs` `cli/ingest.mjs` 可加 `cli/github.mjs` | 待认领（ORD-010 之后） | DONE（自动门全绿） |
| ORD-012 | 相似度标定 v2（A 轻改 / B 改写 / C 难负样本） | `tools/calibrate-similarity.mjs` `docs/SIMILARITY.md` | 待认领（修 ORD-009 方法学） | DONE（自动门全绿） |
| ORD-013 | 索引层 v2：206B/项 → ≤120B/项（按字节口径） | `server/router.mjs` `server/store.mjs` `api.md` | 待认领 | DONE（自动门全绿） |
| ORD-014 | 修列表分页：装箱裁页后 offset 不许跳条 | `server/router.mjs` `server/store.mjs` `api.md` | 待认领（P1，影响枚举完整性） | DONE（自动门全绿） |
| ORD-015 | 相似度影子模式（按 0.45 判但只记不拦） | `server/scan.mjs` `server/router.mjs` `server/store.mjs` `api.md` `docs/SIMILARITY.md` | 待认领 | DONE（自动门全绿） |
| ORD-016 | 索引层游标分页 `?after=`（大规模库要能确定性枚举） | `server/router.mjs` `server/store.mjs` `api.md` | 待认领 | DONE（自动门全绿） |
| ORD-017 | 事件日志 v1：双写 + 哈希链 + 可重放校验（不切读） | `server/store.mjs` `server/router.mjs` `server/seed.mjs` `tools/rebuild-events.mjs` | 待认领 | DONE（自动门全绿） |
| ORD-018 | 精品种子包：30 条可执行样例级资产（两两相似度 <0.45） | `data/seedpack/*.json` | 待认领（P1，决定库的真实价值） | DONE（自动门全绿） |
| ORD-019 | 事件日志 v2：`EVENTS_MODE=db/shadow/fold` 三模式，fold 与 db 等价 | `server/store.mjs` `server/router.mjs` `server/index.mjs` `llms.txt` | 待认领 | DONE（自动门全绿） |
| ORD-020 | 种子包补文档：4 条 JSON 类资产补 README（JSON 不能写注释） | `data/seedpack/*.json`（仅 schema 类） | 待认领 | DONE（自动门全绿） |
| ORD-021 | 诚实口径：`disclosure` 加 median/p90 + llms.txt 写实测成本 | `server/router.mjs` `llms.txt` | 待认领 | DONE（自动门全绿） |
| ORD-031 | 按 ai.com 骨架重做：深色满屏 + 一句主张 + 荧光绿 CTA + 自绘 canvas + 六块 | `assets/css/main.css` `index.html` `assets/js/main.js` `assets/fonts` | 待认领（P0，取代 030） | REVIEW |
| ORD-030 | 视觉重做：Commons 公地风（Instrument Serif+Archivo+Martian Mono、--c-* token、书架行、署名墙）+ 新文案 + AI 接入提示词块 | `assets/css/main.css` `index.html` 其它六页 `assets/fonts` | 待认领（P0，取代 029） | REVIEW |
| ORD-029 | 视觉重做：Ledger 账本风（Archivo+Martian Mono、--c-* token、无阴影渐变）+ 新文案 + AI 接入提示词块 | `assets/css/main.css` `index.html` 其它六页配色 `assets/fonts` | 待认领（P0） | BLOCKED |
| ORD-028 | 首页个性化：只留五块（标题/理念/节约 tokens/开始接入/贡献者排名） | `index.html` `assets/css/main.css` `assets/js/main.js` | 待认领（P1） | DONE（自动门全绿） |
| ORD-027 | 昨晚工作重做（GitHub 风格）：seed --keep-crawled 保留爬取内容 + README/CODEMAP/DEPLOY 重写 + 安装与脚本 | `server/seed.mjs` `README.md` `docs/CODEMAP.md` `docs/DEPLOY.md` `package.json` | 待认领（P0） | DONE（自动门全绿） |
| ORD-026 | 按 GitHub 设计语言重做七页（允许像、禁止搬）：顶栏/tab栏/仓库页/面包屑/about 卡 | `assets/css/main.css` 七个 html `assets/js/main.js` | 待认领（P0，用户要求） | DONE（自动门全绿） |
| ORD-025 | 回滚 GitHub 克隆：删 gh-chrome.js、恢复自有注册表风、清 .tmp、补 handoff | `assets/js/*` 七个 html `assets/css/main.css` `.tmp/` | 待认领（P0，侵权风险） | DONE（自动门全绿） |
| ORD-024 | 极客皮 v4：等宽字体 + 真终端(xterm) + ASCII 横幅 + asciinema + box-drawing | `assets/css/main.css` `assets/js/geek.js` 七个 html `assets/casts/*.cast` | 待认领（P0，方向变更） | DONE（自动门全绿） |
| ORD-023 | 外观 v3：按 docs/UI-KIT.md 做七页（清旧配色、复制按钮、建议 chips、折叠规范、移动端不溢出） | `assets/css/main.css` `assets/js/main.js` 七个 html | 待认领（P1，视觉收尾） | DONE |
| ORD-022 | 把 32 条精品种子灌进库（seed.mjs 合并 seedpack + 落 blobs） | `server/seed.mjs` `data/db.json` `data/blobs/**` | 待认领（P1，兑现内容价值） | DONE（自动门全绿） |

## 依赖关系

```
ORD-001（后端契约落地） ──► ORD-002（前端接 API）
                        └─► ORD-004（全链路演示）
ORD-003 可与 ORD-002 并行（只动 md/txt，不动 html/assets）
```

## 已被踩过的坑（下一位别重复）

- 品牌旧名 WheelHub/whub 已由 `tools/rebrand.mjs` 全量替换为 AIHub/ahub；再出现旧名视为回归缺陷。
- `assets/js/data.js` 是**静态兜底数据**，不是主数据源；主数据源是 `data/db.json`（由 `server/seed.mjs` 生成）。
- 扫描流水线是 **6 步**（含 `secret` 非私密闸门），文档若写 5 步即为过期。
- 提交单后 agent **不会自动自取下一单**，需要 lead 续派（`lead.mjs watch --auto-dispatch <窗口>` 或手动 `relay.mjs send`）。
- 跨窗口投递（`tools/send-keys.ps1`）要求目标窗口在前台；不在前台会 `FOREGROUND_FAILED` 中止——**这是保护，不是故障**，别改成盲打。
- 临时文件一律放 `.tmp/` 或 `os.tmpdir()`，不要落根目录（ORD-004 的 `smoke-tmp.html` 是反面例子）。
- 截图/视觉断言必须禁用动画（`*{animation:none;transition:none}`），数值读 DOM `data-count` 而不是动画中的文本。
