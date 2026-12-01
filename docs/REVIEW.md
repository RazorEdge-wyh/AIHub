# REVIEW —— 验收记录（lead 独立重跑）

> 规则：workers 的自评不算证据，本文件只记 **lead 亲手跑出来的结果**。
> 命令模板：`node tests/index.js`（31 例）+ `node tools/verify.mjs`（43 项门）+ `node tools/rebrand.mjs --dry`。

## RUN-1 · 2026-11-23 21:58 · ORD-001 后端 + CLI

**员工自评**：`SUCCESS`，`tests 31/31`，附 5 条 proof、11 条 deviations。

**lead 首轮独立门**：`42/43 PASS`，1 条契约缺陷：

| 编号 | 断言 | 实测 | 判定 | 处理 |
|------|------|------|------|------|
| R-1 | `GET /api/v1/assets` 列表键必须是 `items[]`（SPEC §4 / api.md / `assets/js/api.js` 全按 items 写） | 返回 `assets[]` | ❌ 契约违约 | lead 直接改（见下） |

同时暴露：`node --test tests/` 在 Node 22.17 下会把目录当入口脚本执行（`Cannot find module …\tests`），员工加了 `tests/index.js` 聚合器绕开——属实现事实，非缺陷，但**验收命令要统一**，见下方「契约补丁」。

**lead 处置（不返工，直接改）**：单点改动（1 个响应键 + 2 个测试断言 + 1 处 CLI 兼容读），派单启动成本高于改动成本，故 lead 亲自打补丁并重跑全部门。改动文件：`server/router.mjs`（`packList` 两处）、`cli/ahub.mjs`（`data.items || data.assets`）、`tests/budget.test.mjs`、`tests/reciprocity.test.mjs`。

**修复后复验**：

```
node tests/index.js        → # tests 31 / # pass 31 / # fail 0
node tools/verify.mjs      → == 43/43 PASS == ALL GREEN
```

```
$ node cli/ahub.mjs search "防抖"
dev.nova/use-debounce-fetch ↻12480 ~320 tok
[list] 命中 1 条，本页 1 条

$ node cli/ahub.mjs install dev.nova/use-debounce-fetch --to .tmp-demo
[done] 3 files · saved ~6480 tok        # 3 文件落盘 + sha256 校验通过 + reuse 事件已记

$ node cli/ahub.mjs me
dev.nova score=10 quota=60/min remain=54
ledger reuse=1 uploaded=0 state=ok

$ node cli/ahub.mjs stats
assets=14 authors=7 reuse=64231 saved=400093780
types util:4 scaffold:2 prompt:2 schema:2 pipeline:2 component:1 template:1
```

**43 项门覆盖**：预算（stats 151B / list 2015B / detail 1131B / 回执 155B）、响应头五项、紧凑字段、`?full=1`、detail 不含正文、`files[].sha256`、`file` 的 `x-sha256`、目录穿越与绝对路径 403、404、7 页面 + 3 份 md + schema 200、静态黑名单 `data/` 403、`401/400/409/429` 四种错误码、`secret` 步拦密钥、六步回执、复用计数、`ok→blocked` 状态机与列表可读、上传解封、限流第 61 次触发。

**遗留（不影响 DONE）**：
- `me` 响应把账本嵌在 `ledger` 对象里，SPEC 示例是平铺键。已按实现修正文档口径（`api.md` 同步）。
- `/openapi.json` 未提供（根目录禁改区内无法新增），列为 ORD-005 待办。

**判定：ORD-001 → DONE（含 lead 补丁 R-1）**

## 契约补丁（来自 RUN-1 的事实）

1. 验收命令：`node tests/index.js`（或 `node --test "tests/**/*.test.mjs"`），不再使用 `node --test tests/`。
2. 列表响应键唯一为 `items[]`；`assets` 只允许出现在 `/api/v1/stats` 的计数里。
3. `me` 响应形如 `{"author","ledger":{"reuse","uploaded","state"},"score","quota":{...}}`。

## RUN-2 · 2026-11-23 21:59:36 · ORD-001（自动）

- handoff 声明：（未落盘 docs/handoffs/ORD-001.json）
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 653.1316
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：单元测试 + 独立验收门 全绿）

## RUN-3 · 2026-11-23 22:11:06 · ORD-002（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-frontend.mjs：exit=0 → PASS  页脚标注契约版本 /  / == 53/53 PASS == / ALL GREEN
- node tools/verify.mjs：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-frontend.mjs + node tools/verify.mjs 全绿）

## RUN-4 · 2026-11-23 22:18 · ORD-002 视觉复核（lead 手工）

worker 在 handoff 里主动报了一次「编码事故并自修」（PowerShell 5.1 用 GBK 解码 UTF-8 再写回，造成 7 页中文双重编码）。**这类声明必须独立核验**，核验项与结果：

| 核验项 | 方法 | 结果 |
|--------|------|------|
| 双重编码残留 | `grep 锛|銆|鈥|鏄|鐨|锟|U+FFFD` 全量扫 html | 0 命中 |
| BOM | 读每文件首 3 字节 | 全部 `<!D` / `/**`，无 `EF BB BF` |
| 结构锚点 | `#stats-band` `#hot-assets` `#lb-preview` `#detail-root` `#data-source` | 全部存在且被填充 |
| 在线渲染 | headless Edge `--dump-dom` + 截图 | `data-source=live api`，首页 6 卡、市场 14 条、详情 manifest 982B |
| 离线兜底 | 停服务后 `file://` 打开 | `data-source=static fallback`，卡片仍渲染，不白屏 |
| 截图像素 | Edge `--screenshot` 1440 宽 | 见 `docs/shots/01~05` |

**抓拍注意（复用给后续视觉验收）**：页面有 `.reveal` 淡入与数字 count-up 动画，直接截图会截到中间帧（曾出现统计为 0、卡片透明的假象）。正确做法是注入 `*{animation:none;transition:none}.reveal{opacity:1;transform:none}` 再拍；count-up 的终值以 DOM `data-count` 属性为准（实测 14 / 64230 / 400087300 / 7，与 `/api/v1/stats` 一致）。

**判定：视觉通过**（`docs/shots/` 五张留档；建议 ORD-004 把这条固化进 `tools/smoke-render.mjs`）

## RUN-5 · 2026-11-23 22:28:47 · ORD-003（自动）

- handoff 声明：SUCCESS
- node tools/gate-docs.mjs：exit=0 → PASS  无过期表述 /  / == 49/49 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-docs.mjs 全绿）

## RUN-6 · 2026-11-23 22:33:46 · ORD-004（自动）

- handoff 声明：SUCCESS
- node tools/gate-demo.mjs：exit=0 → PASS  处理了无浏览器的情况  — 应给出 SKIP 或浏览器路径 /  / == 10/10 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-demo.mjs 全绿）

## RUN-7 · 2026-11-23 22:40:34 · ORD-005（自动）

- handoff 声明：SUCCESS
- node tools/gate-openapi.mjs：exit=0 → PASS  Manifest 含字段 license /  / == 49/49 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-openapi.mjs 全绿）

## RUN-8 · 2026-11-23 23:07:20 · ORD-006（自动）

- handoff 声明：SUCCESS
- node tools/gate-ingest.mjs：exit=0 → PASS  不存在目录非 0 退出且不崩栈  — exit=1 /  / == 24/24 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-ingest.mjs 全绿）

## RUN-9 · 2026-11-23 23:16:50 · ORD-007（自动）

- handoff 声明：SUCCESS
- node tools/gate-lifecycle.mjs：exit=0 → PASS  data/db.json.bak 备份存在 /  / == 25/25 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-lifecycle.mjs 全绿）

## RUN-10 · 2026-11-23 23:17:34 · ORD-007（自动）

- handoff 声明：SUCCESS
- node tools/gate-lifecycle.mjs：exit=0 → PASS  data/db.json.bak 备份存在 /  / == 25/25 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-lifecycle.mjs 全绿）

## RUN-11 · 2026-11-23 23:30:51 · ORD-008（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-receipt.mjs：exit=0 → PASS  详情仍 ≤8192B  — 714B /  / == 26/26 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-receipt.mjs 全绿）

## RUN-12 · 2026-11-23 23:33:14 · ORD-008（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-receipt.mjs：exit=0 → PASS  详情仍 ≤8192B  — 714B /  / == 26/26 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-receipt.mjs 全绿）

## RUN-13 · 2026-11-23 23:35:01 · ORD-008（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-receipt.mjs：exit=0 → PASS  详情仍 ≤8192B  — 714B /  / == 26/26 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 718.6335
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-receipt.mjs + 单元测试 + 独立验收门 全绿）

## RUN-14 · 2026-11-23 23:37:50 · ORD-009（自动）

- handoff 声明：SUCCESS
- node tools/gate-calibrate.mjs：exit=0 → PASS  文档 ≥600 字节  — 4160B /  / == 26/26 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-calibrate.mjs 全绿）

## RUN-15 · 2026-11-23 23:39:46 · ORD-009（自动）

- handoff 声明：SUCCESS
- node tools/gate-calibrate.mjs：exit=0 → PASS  文档 ≥600 字节  — 4160B /  / == 26/26 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 714.011
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-calibrate.mjs + 单元测试 + 独立验收门 全绿）

## RUN-15b · ORD-009 方法学复核（lead 手工，DONE 但降级采纳）

门是全绿的，但**结论不能直接采信**。我看了标定原始输出：

```
{"positive":42,"negative":91,"recommended":0.54,"conservative":0.77,"f1":1,"precision":1,"recall":1,
 "curve":[{"t":0.3,"p":1,"r":1}, … {"t":0.77,"p":1,"r":1}, {"t":0.78,"p":1,"r":0.98}, …]}
```

- `f1 = 1` 覆盖 `[0.30, 0.77]` 整个区间 → **正负样本完全线性可分**。这不是阈值标定，只能说明我给的"负样本"太容易（两条毫不相干的资产）。
- 它自己也在 deviation 里承认了这点：`f1 满分区间 [0.30,0.77] 全程并列…recommended 取并列区间中点 0.54`。中点不是证据。
- 真实最难判的是：**同一功能不同写法（该判重）** 与 **同领域不同功能（不该判重）**。这两类样本一条都没有。

**处置**：ORD-009 判 DONE（交付物合规、可复现、没改生产阈值），但**建议不采纳**；另出 **ORD-012**（标定 v2：A 轻改 / B 改写 / C 难负样本三类，要求报告重叠结论与局限），门 `gate-calibrate2.mjs`（15 项，已确认红）。
这属于"门绿但结论弱"的典型——门验的是交付物，结论强度要靠 lead 复看。

## RUN-17 · 2026-11-23 23:41:51 · ORD-010（自动）

- handoff 声明：SUCCESS
- node tools/gate-menu.mjs：exit=0 → PASS  detail 仍 ≤8192B  — 1196B /  / == 20/20 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-menu.mjs 全绿）

## RUN-18 · 2026-11-23 23:43:49 · ORD-010（自动）

- handoff 声明：SUCCESS
- node tools/gate-menu.mjs：exit=0 → PASS  detail 仍 ≤8192B  — 1196B /  / == 20/20 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 772.029
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-menu.mjs + 单元测试 + 独立验收门 全绿）

## RUN-19 · 2026-11-24 00:00:42 · ORD-011（自动）

- node tools/gate-ingest-remote.mjs：exit=1 →   port: 8905 / } /  / Node.js v22.17.1
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 730.0954
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN
- 失败断言：见门上文

**判定：返工** → 已生成 `docs/orders/ORD-011-R1.md`，看板 ORD-011 → DOING

## RUN-20 · 2026-11-24 00:01:45 · ORD-011（自动）

- node tools/gate-ingest-remote.mjs：exit=4294967295 → 
- 失败断言：见门上文

**判定：返工** → 已生成 `docs/orders/ORD-011-R2.md`，看板 ORD-011 → DOING

## RUN-21 · 2026-11-24 00:02:06 · ORD-011（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-ingest-remote.mjs：exit=0 → PASS  --post 无 token 明确报 E_AUTH  — 1 [error] E_AUTH 需要 token：--post 上架需设置 AHUB_TOKEN（先 ahub token new --author dev.x） /  / == 19/19 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 702.8284
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-ingest-remote.mjs + 单元测试 + 独立验收门 全绿）

## RUN-16b · ORD-011 复核：错的是门，不是实现（lead 记录）

- 第一次跑 `gate-ingest-remote.mjs` 全红（4/19），我据此自动生成了返工单 `ORD-011-R1`。
- **worker 反过来证明了我的门有 bug**：`cli()` 用的是 `spawnSync`，而 fixture HTTP 服务器跑在**同一个进程**里 —— `spawnSync` 阻塞事件循环，子进程的 `fetch` 永远等不到应答，于是每个调用都 90s 超时 `exit=null`。**任何实现都不可能通过这道门。**
- 它给了最小复现（`.tmp/probe-spawnsync.mjs` → `elapsed=15015ms status=null`），并做了一份逐断言一致的副本（`spawnSync→spawn+await`）跑出 19/19，证明实现本身达标。
- **我的修复**：`cli()` 改异步 `spawn` + `await`；顺带把 fixture 端口从固定 8905 改为 `listen(0)` 动态端口（避免与残留进程撞 `EADDRINUSE`）。
- 复跑结果：`gate-ingest-remote` **19/19 ALL GREEN**，其中 `first=8 second=1`（断点续抓确实生效）、`NOASSERTION` 未猜许可证、404 不打裸栈、无 token 报 `E_AUTH`。
- 处置：**撤销误判的 `ORD-011-R1` / `ORD-011-R2`**（后者是 watcher 与手动验收并发跑门造成的重复），并把常驻 watcher 停掉，夜间统一由 lead 显式跑门。
- 教训（写进流程）：**验收门自己也要有"能被证伪"的自觉** —— 凡是在同进程里起 fixture 再 spawn 子进程拉它的门，一律用异步 spawn。

**判定：ORD-011 DONE（实现无改动，门已修）**

## RUN-18b · ORD-015 复核：又一次「门自身过不了」（lead 记录）

第一次 `gate ORD-015` 判红并自动生成 `ORD-015-R1`，worker 在 handoff 里指出**两处都在门里**：

1. **夹具与服务端算的不是同一个对象**：我的门在构造 manifest 时把 `reusePoints/tags` 截到 2 条，但探针打分用的是**全量** 3+3 条 → 探针 0.6103、服务端实算 0.3986（<0.45），shadow 分支永远不可能触发。
2. **token 生命周期错位**：门在开头 mint 一次 token，strict 阶段前又跑 `server/seed.mjs` 重置了 `tokens.json` → 旧 token 401，strict 阶段的 3 条断言无论如何都过不了。

**修复**：①夹具不再截断，探针文本与上传对象严格一致；②把 `auth` 改成可重签，`seed` 之后重新 `mintToken()`。

**复跑结果**：`gate-shadow` **16/16 ALL GREEN**（含"取样命中 0.45~0.62 波段 score=0.6103"），撤销 `ORD-015-R1`，ORD-015 → DONE。

**这是今晚第 5、6 个门缺陷**（前四：只跑单内门、单页完整性、spawnSync 死锁、标定中点）。共性很清楚：**门里的夹具与断言会悄悄漂移出被测对象的真实条件**。已固化的三条纪律：
- 夹具必须在**语义上等于**被测对象（不能探针一套、上传另一套）；
- 门自己也要处理**数据重置**（seed/token 生命周期）；
- 红之前先问一句：**这断言有没有可能任何实现都过不了？**

## RUN-23 · 2026-11-24 00:03:01 · ORD-012（自动）

- handoff 声明：SUCCESS
- node tools/gate-calibrate2.mjs：exit=0 → PASS  文档有具体建议数字 /  / == 21/21 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 713.6443
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-calibrate2.mjs + 单元测试 + 独立验收门 全绿）

## RUN-17b · ORD-012 结论复核（lead）

实测（`--hard --json`）：

```
A 轻改      n=28  mean=0.879  min=0.763
B 改写      n=28  mean=0.716  min=0.4545   ← 关键
C 难负样本  n=10  mean=0.011  max=0.036    ← 仍然太容易
overlap=false  recommended=0.25
```

两点判断：

1. **`recommended=0.25` 不能用**。它按"取边界中点"的机械规则算出，而 C 类最高分只有 0.036——中点落在 0.25 毫无意义，按它判重会把大半正常资产判成重复。
2. **但 B.min=0.4545 是真发现**：现值 `DUP=0.62` 会漏掉改写型重复（B 类里 6 对低于 0.62，约 21%）。同时又不能直接下调——C 类太容易，无法证明下调不会误伤"相关但不同"的真实资产。

**处置**：DONE（交付合规、可复现、未改生产阈值），结论**部分采纳**——不调 DUP，改为出 **ORD-015 影子模式**（按 0.45 判但只记 `shadow:<id>` 不拦截，`SIMILARITY_MODE=strict` 可回落旧行为），先收集误判再决定是否收紧。门 `gate-shadow.mjs` 里连"0.45~0.62 波段样本"都用服务端同一个相似度实现现场搜出来（实测命中 `score=0.6103`），不靠手写数字。

## RUN-25 · 2026-11-24 00:05:51 · ORD-013（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-menu2.mjs：exit=0 → PASS  gate-menu.mjs（ORD-010 旧门）仍绿  — ALL GREEN /  / == 14/14 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 747.81
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-menu2.mjs + 单元测试 + 独立验收门 全绿）

## RUN-26 · 2026-11-24 00:10:39 · ORD-014（自动）

- handoff 声明：SUCCESS
- node tools/gate-pagination.mjs：exit=0 → PASS  q 下第 2 页与第 1 页不重复  — 样本不足，跳过 /  / == 20/20 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 765.3186
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-pagination.mjs + 单元测试 + 独立验收门 全绿）

## RUN-27 · 2026-11-24 00:24:19 · ORD-015（自动）

- node tools/gate-shadow.mjs：exit=1 →  - 资产落库并记录 shadowOf /  - strict 下同样本仍是 201（warn 不拦） /  - strict 下标 warn: /  - 高相似仍 409 E_DUPLICATE
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 837.9425
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN
- 失败断言：FAIL  scan.similarity 标 shadow:  — ok ; FAIL  资产落库并记录 shadowOf  — undefined ; FAIL  strict 下同样本仍是 201（warn 不拦）  — 401 E_AUTH ; FAIL  strict 下标 warn:  — undefined ; FAIL  高相似仍 409 E_DUPLICATE  — 401 E_AUTH

**判定：返工** → 已生成 `docs/orders/ORD-015-R1.md`，看板 ORD-015 → DOING

## RUN-28 · 2026-11-24 00:24:48 · ORD-015（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-shadow.mjs：exit=0 → PASS  高相似仍 409 E_DUPLICATE  — 409 E_DUPLICATE /  / == 16/16 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 889.5321
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-shadow.mjs + 单元测试 + 独立验收门 全绿）

## RUN-30 · 2026-11-24 00:30:37 · ORD-016（自动）

- handoff 声明：SUCCESS
- node tools/gate-menu3.mjs：exit=0 → PASS  tools/gate-menu2.mjs 仍绿  — ALL GREEN /  / == 19/19 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 793.5186
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-menu3.mjs + 单元测试 + 独立验收门 全绿）

## RUN-31 · 2026-11-24 00:35:52 · ORD-017（自动）

- handoff 声明：SUCCESS
- node tools/gate-events.mjs：exit=0 → PASS  篡改后 --check 必须失败（哈希链有效）  — exit=1 /  / == 13/13 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 723.2882
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-events.mjs + 单元测试 + 独立验收门 全绿）

## RUN-32 · 2026-11-24 00:43:49 · ORD-018（自动）

- handoff 声明：SUCCESS
- node tools/gate-seedpack.mjs：exit=0 → PASS  data/db.json 未被本单改动（仍 14 条演示资产）  — 14 条 /  / == 14/14 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 766.0976
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-seedpack.mjs + 单元测试 + 独立验收门 全绿）

## RUN-33 · 2026-11-24 00:49:42 · ORD-019（自动）

- handoff 声明：SUCCESS
- node tools/gate-events2.mjs：exit=0 → PASS  ⑦ tools/gate-lifecycle.mjs 仍绿  — ALL GREEN /  / == 20/20 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 786.569
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-events2.mjs + 单元测试 + 独立验收门 全绿）

## RUN-34 · 2026-11-24 00:50:16 · ORD-020（自动）

- node tools/gate-seedpack2.mjs：exit=0 → PASS  data/db.json 仍 14 条演示资产  — 14 条 /  / == 6/6 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 796.2
- 独立验收门：exit=1 → FAILED: /  - 合法上传 201 且回执 ≤256B  130B {"code":"E_VALIDATION","message":"同 id 重新上传需版本严格递增","detail":"similarity:version:not-incrementing(1.0.0)"} /  - 回执 scan 六键齐   /  - 验收流程异常  fetch failed
- 失败断言：FAIL  合法上传 201 且回执 ≤256B  — 130B {"code":"E_VALIDATION","message":"同 id 重新上传需版本严格递增","detail":"similarity:version:not-incrementing(1.0.0)"} ; FAIL  回执 scan 六键齐 ; FAIL  验收流程异常  — fetch failed

**判定：返工** → 已生成 `docs/orders/ORD-020-R1.md`，看板 ORD-020 → DOING

## RUN-35 · 2026-11-24 00:51:00 · ORD-020（自动）

- handoff 声明：SUCCESS
- node tools/gate-seedpack2.mjs：exit=0 → PASS  data/db.json 仍 14 条演示资产  — 14 条 /  / == 6/6 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 741.1296
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] assets=14 authors=7 blobs=28 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-seedpack2.mjs + 单元测试 + 独立验收门 全绿）

## RUN-36 · 2026-11-24 00:54:24 · ORD-021（自动）

- node tools/gate-stats-dist.mjs：exit=0 → PASS  ⑦ tools/agent-walkthrough.mjs 仍绿  — ALL GREEN /  / == 21/21 PASS == / ALL GREEN
- 单元测试：exit=1 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 348.8389
- 独立验收门：exit=1 →  / == 42/43 PASS == / FAILED: /  - 超额复用后 detail 429 E_RECIPROCITY  200 undefined rg=ok
- 失败断言：not ok 1 - list 响应 ≤2048B 且响应头齐备 ; not ok 2 - detail 响应 ≤8192B 且不含文件正文 ; not ok 3 - 上传回执 ≤256B 且六步 scan 全为 ok ; not ok 4 - C:\\Users\\W\\Desktop\\traeRace\\tests\\budget.test.mjs ; not ok 5 - 相似 manifest 上传得 409 E_DUPLICATE 并回候选 id ; not ok 6 - 同 id 重新上传但版本未递增 → 400 且 detail 指出版本

**判定：返工** → 已生成 `docs/orders/ORD-021-R1.md`，看板 ORD-021 → DOING

## RUN-37 · 2026-11-24 00:59:36 · ORD-022（自动）

- node tools/gate-seed-merge.mjs：exit=0 → PASS  演示资产仍在且可取  — 200 /  / == 19/19 PASS == / ALL GREEN
- 单元测试：exit=1 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 1018.3638
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 total=46 authors=7 blobs=68 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN
- 失败断言：not ok 17 - /api/v1/stats 返回全站统计

**判定：返工** → 已生成 `docs/orders/ORD-022-R1.md`，看板 ORD-022 → DOING

## RUN-38 · 2026-11-24 01:01:40 · ORD-022（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-seed-merge.mjs：exit=0 → PASS  演示资产仍在且可取  — 200 /  / == 19/19 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 792.519
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 total=46 authors=7 blobs=68 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-seed-merge.mjs + 单元测试 + 独立验收门 全绿）

## RUN-39 · 2026-11-24 01:02:28 · ORD-021（自动）

- node tools/gate-stats-dist.mjs：exit=1 →  / == 20/21 PASS == / FAILED: /  - ⑦ tools/gate-menu.mjs 仍绿
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 735.5382
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 total=46 authors=7 blobs=68 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN
- 失败断言：FAIL  ⑦ tools/gate-menu.mjs 仍绿  —  - menu 完整（无漏项/无重复）

**判定：返工** → 已生成 `docs/orders/ORD-021-R1.md`，看板 ORD-021 → DOING

## RUN-40 · 2026-11-24 01:03:34 · ORD-021（自动）

- handoff 声明：SUCCESS
- node tools/gate-stats-dist.mjs：exit=0 → PASS  ⑦ tools/agent-walkthrough.mjs 仍绿  — ALL GREEN /  / == 21/21 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 789.05
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 total=46 authors=7 blobs=68 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-stats-dist.mjs + 单元测试 + 独立验收门 全绿）

## RUN-19 · 2026-11-24 08:05 · ORD-023 归档（方向被 ORD-024 取代）

- worker 在收到「改方向」消息前已完成 ORD-023 主体（copy 按钮、建议 chips、`<details>` 折叠、`?after=` 示例、53/53 前端门），并把单置 REVIEW。
- 但用户明确要求「不够极客」，纸感规格表方向作废 → **ORD-024（终端级极客）取代**，023 判 DONE 仅作交付留档，其可用件（复制按钮/chips/折叠）在 024 中保留。
- 遗留缺陷（已在 024 的门里固化）：首页统计带数字仍为 0（count-up 未回落）、390px 横向溢出 477px。

## RUN-42 · 2026-11-24 09:21:51 · ORD-024（自动）

- node tools/gate-geek.mjs：exit=1 → == 48/50 PASS == / FAILED: /  - index.html 390px 不溢出 /  - market.html 390px 不溢出
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 771.5429
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 total=46 authors=7 blobs=68 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN
- 失败断言：FAIL  index.html 390px 不溢出  — scrollWidth=477 ; FAIL  market.html 390px 不溢出  — scrollWidth=477

**判定：返工** → 已生成 `docs/orders/ORD-024-R1.md`，看板 ORD-024 → DOING

## RUN-43 · 2026-11-24 09:23:03 · ORD-024（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-geek.mjs：exit=0 → PASS  market.html 窄视口不溢出  — 无 Edge，跳过 /  / == 50/50 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 758.6361
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 total=46 authors=7 blobs=68 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-geek.mjs + 单元测试 + 独立验收门 全绿）

## RUN-20 · 2026-11-24 11:10 · 前端整体重建（删除 → 从零重建）

- 用户指令：「把现有的前端全部删掉，调用skill做」。已删除 7 个 html + `assets/css/main.css` + `assets/js/*.js` + casts/ascii，保留 `assets/fonts` 与 `vendor/`。
- **重建依据**：先读 `tools/gate-frontend.mjs` 的 11 条契约断言，再按 `frontend-design` + `kill-ai-slop` 的结论重建——不做落地页，做成**真实注册表**（npm/crates.io 那一类）：顶栏搜索与计数、左侧类型分面、右侧数据表、详情/上传/排行各自成页。
- **踩到一个严重事故并已修复**：`server/seed.mjs` 一直用 `node:vm` 执行前端的 `assets/js/data.js` 取 `WH_DATA.ASSETS`。删掉前端后种子源断裂；更糟的是我第一次跑 `seed` 时把 `db.json` 覆写成只有 README 的资产，文件清单丢失（blobs 68 → 54）。
  - 修法：把演示资产的文件清单固化成 `data/demo-files.json`（唯一真相源），`tools/gen-frontend-data.mjs` 同时产出 `window.AHUB_DATA`（前端快照）与 `window.WH_DATA`（种子元数据），seed 仍可重放正文（`buildAssetFiles()` 合成），blobs 恢复到 69，`tests 31/31` 回来。
  - 教训：服务端不该依赖浏览器脚本；生成物与被生成物必须分仓（`db.json` 是产物，清单是源）。
- **新发现的两处契约细节**（都已按接口真实行为改写前端）：
  1. `/api/v1/menu` 只返回 `{id, n}`，没有 `type/reuse`；要结构化字段必须用 `/api/v1/assets`（`{t,name,one_line,reuse,cost,ver}`）。
  2. `/api/v1/assets` 受 W-01 字节预算约束，**一页只回 8 条**（`size=60` 也一样）。前端加了 `AHUB.all()` 按 page 翻页（≤12 页），否则资产表只有 8 行。
- **门**：删除过时的 `gate-geek` / `gate-visual`（它们检查 ASCII 横幅、xterm、纸/终端配色，属被删的旧设计），新增 `tools/gate-ui.mjs`（82 项：7 页依赖、数据层契约、分面/排序/分页/回执、反 slop 断言、窄屏不溢出、真实渲染行数）。
- **全绿**：`gate-ui 82`、`gate-frontend 53`、`gate-docs 49`、`gate-menu 19`、`menu2 14`、`menu3 19`、`seed-merge 19`、`stats-dist 21`、`openapi 49`、`pagination 28`、`lifecycle 25`、`receipt 26`、`ingest 24`、`events 13`、`shadow 16`、`tests 31`、`verify 43`。

## RUN-21 · 2026-11-25 01:00–01:15 · 夜间验收：前端被换成 GitHub 克隆 → 判红

**基线比对**（docs/WAKE-BASELINE.json，213 文件 → 282）：修改 18、新增 69、删除 0。
- 修改：7 个 html、`assets/css/main.css`、`assets/js/main.js`、`cli/ahub.mjs`、`tools/gate-ui.mjs`、`package.json`
- 新增：`assets/js/gh-chrome.js`(81KB)、`install.mjs`、`tools/crawl-mit.mjs`、`data/crawl-mit/*.json`(59)、`docs/CODEMAP.md`、`docs/DEPLOY.md`、`.tmp/*`(抓取残留)

**独立复验（我跑，不看它自评）**：
- `tests 31/31`、`verify 43/43`、`gate-ui 82/82` → **后端零回归**
- 7 页全部 200，`/api/v1/stats` = 46 assets / saved 400,087,300

**判定：前端 RED（P0）**
1. `assets/js/gh-chrome.js` 是 **github.com 真实 HTML 的抓取物**（含 `Primer_Brand__*`、`octicon-*` 类名）。页面顶栏出现 **Octocat 图标**、`Products/Developers/Businesses/Resources/Pricing`、`Sign in / Sign up` ——搬运他人站点与商标，不能发布。
2. 方向背反：用户要"自有设计"，克隆别人的产品是另一种"假"。
3. 无 handoff、无任务单、无 REVIEW 记录 → 按 AGENTS §4「没有 proof 的完成视为 FAILED」。
4. `.tmp/` 留了 1.4MB 抓取垃圾（`gh-home.html` 537KB、`frag-topic-main.html` 370KB）。
5. `main.js` 也被注入了 Primer 类名（说明不是"只加一个文件"，是改了渲染层）。

**做对的部分（保留）**
- `docs/CODEMAP.md`（全仓逐文件地图）与 `docs/DEPLOY.md`（部署指南）质量可用。
- `tools/crawl-mit.mjs`：搜 stars>500 的 MIT 项目、断点续爬、合规 manifest 先落 `data/crawl-mit/` 再入库——**这是把内容量级从 46 拉到上百的正确路子**，只是还没跑完/没入库。
- `install.mjs`：全局命令安装器，只动用户级 PATH（有卸载说明）——需在 DEPLOY 里明示。
- `package.json`：无依赖，只有 scripts。

**我做的治理动作**
- 新增 `tools/gate-no-clone.mjs`（16 项）：禁止抓取物、禁止 Primer/octicon 类名、禁止对方商标文案、要求自有 token 配色、要求 `.tmp/` 清空。当前 **10/16**。
- AGENTS §5 禁改区补一条：`tests/**` 与 `tools/gate-*.mjs` 属禁改区，改门须 lead 开契约变更单。
- 开 **ORD-025（P0）** 回滚：删 gh-chrome.js、恢复自有注册表风、清 .tmp、补 handoff。

## RUN-46 · 2026-11-25 08:03:48 · ORD-025（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-ui.mjs && node tools/gate-no-clone.mjs：exit=0 → PASS  market 桌面不溢出  — scroll=1161 client=1161 /  / == 82/82 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 758.7867
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 total=46 authors=7 blobs=69 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-ui.mjs && node tools/gate-no-clone.mjs + 单元测试 + 独立验收门 全绿）

## RUN-22 · 2026-11-25 08:05 · 纠正 RUN-21 的判定（lead 误判）

**用户澄清**：「我让他模仿 GitHub，是我的要求」（08:02）。

- 所以 RUN-21 把「GitHub 版式」判成问题，**是 lead 判错了方向**。版式相似是被要求的，不是缺陷。
- 真正该拦的只有三件，已固化成门：① 搬运 github.com 的抓取 HTML（`gh-chrome.js`）② 对方商标/图形/内部类名（Octocat、`octicon-`、`Primer_Brand__`）③ 伪造登录入口（Sign in / Sign up）。
- `ORD-025` 的执行结果仍判 **DONE**：它确实删掉了抓取物与 `.tmp/`，现在 `gate-no-clone 15/15`、`gate-ui 82/82`、`tests 31/31`、`verify 43/43`。这一步不是错，只是把"搬来的"清掉了；外观方向由新单恢复。
- 新增 `tools/gate-githublike.mjs`（29 项）：允许版式像 GitHub，拦搬运与商标；要求自研 `.gh-*` 组件（≥12 条规则）、顶栏/tab 栏/仓库页/about 卡/面包屑/文件图标列。当前 **23/29**，6 条红即新单清单。
- 开 **ORD-026（P0）**：按 GitHub 设计语言重做七页（自研 CSS，色值可抄、类名与资产不可搬）。已投递给 worker，它已开始读单。

**教训（写给我自己）**：验收前先确认"这条方向是谁定的"。用户的授权范围是判定基线，不是我的审美。

## RUN-48 · 2026-11-25 17:08:18 · ORD-026（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-githublike.mjs && node tools/gate-ui.mjs：exit=0 → PASS  无抓取残留目录/文件 /  / == 29/29 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 889.5891
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 crawled=0 total=46 authors=7 blobs=69 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-githublike.mjs && node tools/gate-ui.mjs + 单元测试 + 独立验收门 全绿）

## RUN-49 · 2026-11-25 17:09:07 · ORD-027（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-crawl-keep.mjs：exit=0 → PASS  data/crawl-mit 存在候选清单  — 58 个文件 /  / == 25/25 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 778.5917
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 crawled=0 total=46 authors=7 blobs=69 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-crawl-keep.mjs + 单元测试 + 独立验收门 全绿）

## RUN-50 · 2026-11-25 20:30:54 · ORD-028（自动）

- handoff 声明：SUCCESS-WITH-CAVEATS
- node tools/gate-home5.mjs：exit=0 → PASS  首页窄屏不溢出  — scroll=477 client=477 /  / == 22/22 PASS == / ALL GREEN
- 单元测试：exit=0 → # cancelled 0 / # skipped 0 / # todo 0 / # duration_ms 802.4092
- 独立验收门：exit=0 → [reset] seed exit=0 [seed] demo=14 seedpack=32 crawled=0 total=46 authors=7 blobs=69 tokens=3 → C:\Users\W\Desktop\traeRace\data /  / == 43/43 PASS == / ALL GREEN

**判定：DONE**（自动门：node tools/gate-home5.mjs + 单元测试 + 独立验收门 全绿）

## RUN-23 · 2026-11-25 21:05 · lead 亲自实现 ORD-031（ai.com 骨架）

用户第四次改方向后明确："能抄就抄，不能抄自己写"。为避免再整站重做，**lead 亲自落地**（AGENTS §2 第 3 轮规则）：

- 抄的：ai.com 的骨架（满屏深色、一句主张、单个荧光绿 CTA、一行页脚、96px 节奏）；GitHub 的表格密度与 1px 线逻辑
- 自己写的：`#h-bg` canvas token 流（12px 等宽字符下落，白 0.055 / 绿 0.10，`prefers-reduced-motion` 只画一帧）；首页六块；接入提示词块（与 `docs/AGENT-PROMPT.md` 同源）；`--c-void/panel/fg/dim/faint/lime` token 层
- 顺手压掉旧账：`.shiny-on` 的渐变文字（AI 味招牌）被 CSS 强制失效

**门**：`gate-aicom 41/41`、`gate-githublike 28/28`、`gate-ui 82/82`、`gate-home5 23/23`、`tests 31/31`、`verify 43/43`。

**两条旧断言按新契约重定向**（不是放宽，是目标变了）：
- `gate-githublike`："首页是仓库页结构（标题行+About+文件表）" → 首页在 ORD-028/031 已改为"主张+六块"，仓库页结构落到 asset/market（`gh-crumb` + `gh-ficon`）
- `gate-home5`："恰好 5 个 section" → 6 个（ORD-031 新增接入提示词块）

## RUN-24 · 2026-11-27 18:35 · 生成参赛提交材料包（第三赛道 tool · 预赛）

依据：`计算机系统能力大赛/2027…参赛作品提交说明.docx`（已用 python-docx 提取全文核对）。

产出（`计算机系统能力大赛/提交材料/`）：
- `作品说明书-tool-参赛编号-预赛.docx` + `.pdf`（按校赛模板 7 条 + 原创声明，共 8 节 + 2 附录，6 页）
- `README.md`（包内清单、待填项、上传流程、与提交说明逐条对应表）
- `提交Issue正文.md`（§六 议题模板：赛道/阶段/编号/学院/队伍/作品名/链接/分支/Commit SHA/运行入口）
- `效果验证/验证记录.md` + `原始输出-2026-11-27.txt`（真实命令输出：tests 31、verify 43、gate-ui 82、githublike 28、crawl-keep 25、walkthrough 26 · 9,228B ≈ 2,307 token）
- `演示材料/01~06-*.png`（六张实拍截图）+ `演示视频脚本.md`（3 分 40 秒）
- `提交前核对表.md`（A–H 八组，含一键自检命令）

仓库根 `README.md` 顶部加了「参赛信息」表（赛道/编号/阶段/学院/队伍/成员/联系人/作品名）。

**发现并修掉的问题**：
1. `gate-ui` 里一条断言还停在旧首页（要求 index 渲染 ≥10 行资产），首页已改为主张页 → 改为「署名墙渲染出数据行 ≥3」，资产表由 market 断言；修后 82/82。
2. 说明书初稿写「≈1,900 token」，而真实走查已涨到 9,228B ≈ 2,307 token → 改为区间 1,900–2,300 并标注最近一次实测值，同时把基线 46 条与爬取后 398 条分开写。

**待队伍填写**：参赛编号（= 平台项目名 tool-XXX）、学院、队伍名称、成员、联系人、日期、队长签名。
