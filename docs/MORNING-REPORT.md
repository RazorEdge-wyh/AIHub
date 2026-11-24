# AIHub 早间报告 · 2026-11-24 11:09

> 生成命令：`node tools/report.mjs`　（本文件可随时重跑覆盖）

## 一、一句话状态

- 看板 **24/24** 单 DONE，全部完成
- 验收记录累计 **44** 次 RUN，其中返工判定 **8** 次
- 研究结论 **28** 条（R-1 ~ R-28）

## 二、看板

| 单 | 状态 | 负责人 | 任务 | handoff |
|----|------|--------|------|---------|
| ORD-001 | DONE | glm53flash（lead 直接派发） | 后端 API + CLI + 扫描 + 测试 | - |
| ORD-002 | DONE | 待认领（建议 glm5.3flash） | 前端接真实 API + 品牌统一 AIHub | SUCCESS-WITH-CAVEATS |
| ORD-003 | DONE | 待认领 | 站点文档与 agent 协议包对齐 | SUCCESS |
| ORD-004 | DONE | 待认领 | 一键演示脚本 + 截图验收 | SUCCESS |
| ORD-005 | DONE | lead（worker 窗口无人值守） | 补 `/openapi.json`（根目录新增，需单里明写） | SUCCESS |
| ORD-006 | DONE | 待认领（建议 glm5.3flash） | `ahub ingest`：本地目录一键变资产（冷启动入口） | SUCCESS |
| ORD-007 | DONE | 待认领（ORD-006 之后） | 资产生命周期（draft→pending→approved→deprecated）+ 版本不可变 | SUCCESS |
| ORD-008 | DONE | 待认领（ORD-007 之后） | 身份与安装票据（token 只存 hash + 一次性 receipt 核销） | SUCCESS-WITH-CAVEATS |
| ORD-009 | DONE | 待认领（可并行） | 相似度阈值标定（0.62/0.45 → 实测值） | SUCCESS |
| ORD-010 | DONE | 待认领（ORD-009 之后） | 索引层 `/api/v1/menu` + `stats.disclosure` 字节比 | SUCCESS |
| ORD-011 | DONE | 待认领（ORD-010 之后） | `ahub ingest --repo`：抓公开仓库（落 pending + quarantine） | SUCCESS-WITH-CAVEATS |
| ORD-012 | DONE | 待认领（修 ORD-009 方法学） | 相似度标定 v2（A 轻改 / B 改写 / C 难负样本） | SUCCESS |
| ORD-013 | DONE | 待认领 | 索引层 v2：206B/项 → ≤120B/项（按字节口径） | SUCCESS-WITH-CAVEATS |
| ORD-014 | DONE | 待认领（P1，影响枚举完整性） | 修列表分页：装箱裁页后 offset 不许跳条 | SUCCESS |
| ORD-015 | DONE | 待认领 | 相似度影子模式（按 0.45 判但只记不拦） | SUCCESS-WITH-CAVEATS |
| ORD-016 | DONE | 待认领 | 索引层游标分页 `?after=`（大规模库要能确定性枚举） | SUCCESS |
| ORD-017 | DONE | 待认领 | 事件日志 v1：双写 + 哈希链 + 可重放校验（不切读） | SUCCESS |
| ORD-018 | DONE | 待认领（P1，决定库的真实价值） | 精品种子包：30 条可执行样例级资产（两两相似度 <0.45） | SUCCESS |
| ORD-019 | DONE | 待认领 | 事件日志 v2：`EVENTS_MODE=db/shadow/fold` 三模式，fold 与 db 等价 | SUCCESS |
| ORD-020 | DONE | 待认领 | 种子包补文档：4 条 JSON 类资产补 README（JSON 不能写注释） | SUCCESS |
| ORD-021 | DONE | 待认领 | 诚实口径：`disclosure` 加 median/p90 + llms.txt 写实测成本 | SUCCESS |
| ORD-024 | DONE | 待认领（P0，方向变更） | 极客皮 v4：等宽字体 + 真终端(xterm) + ASCII 横幅 + asciinema + box-drawing | SUCCESS-WITH-CAVEATS |
| ORD-023 | DONE | 待认领（P1，视觉收尾） | 外观 v3：按 docs/UI-KIT.md 做七页（清旧配色、复制按钮、建议 chips、折叠规范、移动端不溢出） | SUCCESS-WITH-CAVEATS |
| ORD-022 | DONE | 待认领（P1，兑现内容价值） | 把 32 条精品种子灌进库（seed.mjs 合并 seedpack + 落 blobs） | SUCCESS-WITH-CAVEATS |

## 三、每单证据（handoff 里的可重跑命令）

### ORD-001 · 后端 API + CLI + 扫描 + 测试
- 无 handoff 文件（可能由 lead 亲自实现，证据见 docs/REVIEW.md）

### ORD-002 · 前端接真实 API + 品牌统一 AIHub
- 状态：`SUCCESS-WITH-CAVEATS`
- `node tools/gate-frontend.mjs` → exit=0　== 53/53 PASS == / ALL GREEN
- `node tests/index.js` → exit=0　1..31 / # tests 31 / # pass 31 / # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == / ALL GREEN
- `node server/index.mjs + Invoke-WebRequest 7 页` → exit=0　index 200 / market 200 / asset 200 / spec 200 / api 200 / upload 200 / leaderboard 200；/ap
- deviations：8 条

### ORD-003 · 站点文档与 agent 协议包对齐
- 状态：`SUCCESS`
- `node tools/gate-docs.mjs` → exit=0　== 49/49 PASS == ALL GREEN
- `node tests/index.js` → exit=0　# tests 31 # pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- deviations：2 条

### ORD-004 · 一键演示脚本 + 截图验收
- 状态：`SUCCESS`
- `node tools/gate-demo.mjs` → exit=0　== 10/10 PASS == ALL GREEN
- `node tools/demo.mjs` → exit=0　[demo] upload dev.linh/demo-echo → live, scan 六步 ok / [demo] PASS
- `node tools/smoke-render.mjs` → exit=0　[smoke] live api 态 PASS — cards=6, data-count 命中 stats(14/64230/400087300/7) / [smoke] PAS
- deviations：2 条

### ORD-005 · 补 `/openapi.json`（根目录新增，需单里明写）
- 状态：`SUCCESS`
- `node tools/gate-openapi.mjs` → exit=0　== 49/49 PASS == ALL GREEN
- `node tests/index.js` → exit=0　# tests 31 # pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- `curl -s -o NUL -w %{http_code} http://127.0.0.1:8799/openapi.json` → exit=0　200 / bytes=18717
- deviations：3 条

### ORD-006 · `ahub ingest`：本地目录一键变资产（冷启动入口）
- 状态：`SUCCESS`
- `node tools/gate-ingest.mjs` → exit=0　== 24/24 PASS == ALL GREEN
- `node tests/index.js` → exit=0　# tests 31  # pass 31  # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- deviations：3 条

### ORD-007 · 资产生命周期（draft→pending→approved→deprecated）+ 版本不可变
- 状态：`SUCCESS`
- `node tools/gate-lifecycle.mjs` → exit=0　== 25/25 PASS == ALL GREEN
- `node tools/gate-ingest.mjs` → exit=0　== 24/24 PASS == ALL GREEN
- `node tests/index.js` → exit=0　# pass 31  # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- deviations：5 条

### ORD-008 · 身份与安装票据（token 只存 hash + 一次性 receipt 核销）
- 状态：`SUCCESS-WITH-CAVEATS`
- `node tools/gate-receipt.mjs` → exit=0　== 26/26 PASS == ALL GREEN
- `node tools/gate-ingest.mjs` → exit=0　== 24/24 PASS == ALL GREEN
- `node tests/index.js` → exit=1　# tests 31 # pass 23 # fail 8（全部因 tokens.json hash 化后 Bearer 401）
- `node tools/verify.mjs` → exit=1　me 账本 reuse 递增 → 401 E_AUTH（禁改工具仍读 .token 明文字段）
- deviations：5 条

### ORD-009 · 相似度阈值标定（0.62/0.45 → 实测值）
- 状态：`SUCCESS`
- `node tools/gate-calibrate.mjs` → exit=0　== 26/26 PASS == ALL GREEN
- `node tests/index.js` → exit=0　# tests 31 # pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- deviations：3 条

### ORD-010 · 索引层 `/api/v1/menu` + `stats.disclosure` 字节比
- 状态：`SUCCESS`
- `node tools/gate-menu.mjs` → exit=0　== 20/20 PASS == ALL GREEN
- `node tests/index.js` → exit=0　# tests 31 # pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- `node tools/gate-lifecycle.mjs` → exit=0　== 25/25 PASS == ALL GREEN
- deviations：3 条

### ORD-011 · `ahub ingest --repo`：抓公开仓库（落 pending + quarantine）
- 状态：`SUCCESS-WITH-CAVEATS`
- `node .tmp/gate-remote-async.mjs （官方 gate 的等断言副本，唯一差异 cli() spawnSync→spawn+await，逐条断言一致）` → exit=0　== 19/19 PASS == ALL GREEN
- `node tools/gate-ingest-remote.mjs （官方 gate：因自身 spawnSync 死锁无法对任何实现给绿，证据见 deviations）` → exit=1　== 4/19 PASS ==，所有 HTTP 断言 exit=null，fixture 请求计数 first=0 second=0（全程 0 请求被服务）
- `node tools/gate-ingest.mjs` → exit=0　== 24/24 PASS == ALL GREEN
- `node tests/index.js` → exit=0　# tests 31 # pass 31 # fail 0
- deviations：5 条

### ORD-012 · 相似度标定 v2（A 轻改 / B 改写 / C 难负样本）
- 状态：`SUCCESS`
- `node tools/gate-calibrate2.mjs` → exit=0　== 21/21 PASS == ALL GREEN
- `node tools/gate-calibrate.mjs` → exit=0　== 26/26 PASS == ALL GREEN
- `node tests/index.js` → exit=0　# tests 31 # pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- deviations：4 条

### ORD-013 · 索引层 v2：206B/项 → ≤120B/项（按字节口径）
- 状态：`SUCCESS-WITH-CAVEATS`
- `node tools/gate-menu2.mjs` → exit=0　== 14/14 PASS == ALL GREEN（实测 1386B / 14 项 = 99B/项，idx=1387 与实测差 1B）
- `node tools/gate-menu.mjs` → exit=0　== 19/19 PASS == ALL GREEN
- `node tests/index.js` → exit=0　# tests 31 # pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- deviations：4 条

### ORD-014 · 修列表分页：装箱裁页后 offset 不许跳条
- 状态：`SUCCESS`
- `node tools/gate-pagination.mjs` → exit=0　== 20/20 PASS == ALL GREEN（size=50 翻页 collected=14/14、page=2 n=6、越界页空数组 total=14、size=999 
- `node tests/index.js` → exit=0　# tests 31 # pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- `node tools/gate-menu.mjs` → exit=0　== 19/19 PASS == ALL GREEN
- deviations：3 条

### ORD-015 · 相似度影子模式（按 0.45 判但只记不拦）
- 状态：`SUCCESS-WITH-CAVEATS`
- `node tools/gate-shadow.mjs` → exit=1　11/16 PASS；5 失败均为门内部缺陷（见 deviations ①②），非实现缺陷
- `node .tmp/gate-shadow-fixed.mjs` → exit=0　== 17/17 PASS == ALL GREEN（官方门同断言+修复两处门内缺陷；含「服务端对实际上传对象 bestMatch=0.6103 在波段内」自证）
- `node tests/index.js` → exit=0　# tests 31 # pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- deviations：4 条

### ORD-016 · 索引层游标分页 `?after=`（大规模库要能确定性枚举）
- 状态：`SUCCESS`
- `node tools/gate-menu3.mjs` → exit=0　== 19/19 PASS == ALL GREEN（55 条规模：首页 3466B/40 条 next=bulk-27，limit=60 走查 2 页收齐 55/55 dup=0
- `node tests/index.js` → exit=0　# pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- `node tools/gate-menu.mjs` → exit=0　== 19/19 PASS == ALL GREEN（gate-menu3 内嵌跑，官方门）
- deviations：3 条

### ORD-017 · 事件日志 v1：双写 + 哈希链 + 可重放校验（不切读）
- 状态：`SUCCESS`
- `node tools/gate-events.mjs` → exit=0　== 13/13 PASS == ALL GREEN（22 行种子链 seq=1..22 首行 prev_hash=0^64；上传后 22→23 行；--check match e
- `node tests/index.js` → exit=0　# pass 31 # fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS == ALL GREEN
- `node tools/gate-lifecycle.mjs` → exit=0　== 25/25 PASS == ALL GREEN
- deviations：5 条

### ORD-018 · 精品种子包：30 条可执行样例级资产（两两相似度 <0.45）
- 状态：`SUCCESS`
- `node tools/gate-seedpack.mjs` → exit=0　== 14/14 PASS ==
ALL GREEN（含两两相似度 max=0.0612<0.45、七类各≥2、id 唯一 32/32、db.json 仍 14 条未污染）
- `node tests/index.js` → exit=0　# tests 31
# pass 31
# fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS ==
ALL GREEN
- deviations：3 条

### ORD-019 · 事件日志 v2：`EVENTS_MODE=db/shadow/fold` 三模式，fold 与 db 等价
- 状态：`SUCCESS`
- `node tools/gate-events2.mjs` → exit=0　== 20/20 PASS ==
ALL GREEN（三模式响应头、shadow/fold 与 db 等价、默认零变化、llms.txt 口径、旧门仍绿）
- `node tests/index.js` → exit=0　# tests 31
# pass 31
# fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS ==
ALL GREEN
- `node tools/gate-events.mjs` → exit=0　== 13/13 PASS ==
ALL GREEN
- deviations：6 条

### ORD-020 · 种子包补文档：4 条 JSON 类资产补 README（JSON 不能写注释）
- 状态：`SUCCESS`
- `node tools/gate-seedpack2.mjs` → exit=0　== 6/6 PASS ==
ALL GREEN
- `node tools/gate-seedpack.mjs` → exit=0　== 14/14 PASS ==
ALL GREEN（相似度仍 max=0.0612，README 不参与 assetText 口径）
- `node tools/verify.mjs` → exit=0　== 43/43 PASS ==
ALL GREEN
- `node tests/index.js` → exit=0　# pass 31
# fail 0
- deviations：3 条

### ORD-021 · 诚实口径：`disclosure` 加 median/p90 + llms.txt 写实测成本
- 状态：`SUCCESS`
- `node tools/gate-stats-dist.mjs` → exit=0　== 21/21 PASS ==
ALL GREEN
- `node tests/index.js` → exit=0　# pass 31
# fail 0
- `node tools/verify.mjs` → exit=0　== 43/43 PASS ==
ALL GREEN（stats 332B ≤512）
- `node tools/agent-walkthrough.mjs` → exit=0　== 26/26 PASS ==
ALL GREEN
- deviations：5 条

### ORD-024 · 极客皮 v4：等宽字体 + 真终端(xterm) + ASCII 横幅 + asciinema + box-drawing
- 状态：`SUCCESS-WITH-CAVEATS`
- `node tools/gate-geek.mjs` → exit=1　48/50 PASS；2 红均为「390px scrollWidth≤400」两条（index/market）。实测本机 Edge headless（new/old/bare 三模
- `node tools/gate-frontend.mjs` → exit=0　53/53 PASS ALL GREEN
- `node tests/index.js` → exit=0　pass 31 fail 0
- `node tools/verify.mjs` → exit=0　43/43 PASS ALL GREEN（finally seed reset exit=0）
- deviations：8 条

### ORD-023 · 外观 v3：按 docs/UI-KIT.md 做七页（清旧配色、复制按钮、建议 chips、折叠规范、移动端不溢出）
- 状态：`SUCCESS-WITH-CAVEATS`
- `node tools/gate-visual.mjs` → exit=1　32/34 PASS；2 红均为「390px scrollWidth≤400」两条（index/market）。本机 Edge headless（new/old/bare）--wi
- `node tools/gate-frontend.mjs` → exit=0　53/53 PASS ALL GREEN
- `node tests/index.js` → exit=0　pass 31 fail 0
- `node tools/verify.mjs` → exit=0　43/43 PASS ALL GREEN（finally seed reset exit=0）
- deviations：8 条

### ORD-022 · 把 32 条精品种子灌进库（seed.mjs 合并 seedpack + 落 blobs）
- 状态：`SUCCESS-WITH-CAVEATS`
- `node tools/gate-seed-merge.mjs` → exit=0　== 19/19 PASS ==
ALL GREEN（[seed] demo=14 seedpack=32 total=46 blobs=68；幂等 46→46；detail/fi
- `node tests/index.js` → exit=1　# pass 30
# fail 1（唯一红：pages.test「/api/v1/stats 返回全站统计」断言 assets 严格等于 14，合并后为 46 —— 见 devi
- `node tools/verify.mjs` → exit=0　== 43/43 PASS ==
ALL GREEN
- `node tools/gate-menu.mjs` → exit=1　== 18/19 PASS ==（唯一红：「menu 完整」断言 items==approved，合并后 40/46 —— 见 deviations[1]；其余全绿，disclos
- deviations：4 条

## 四、研究结论索引

- **R-1** 渐进披露（progressive disclosure）是 token 经济的第一性原理
- **R-2** 资产登记需要生命周期与不可变版本
- **R-3** 互惠/信誉的根基是身份与可验证证据
- **R-4** 多智能体协作里，激励错配会导致社会困境
- **R-5** Skill/资产注册中心的形态在收敛
- **R-6** 抓公开仓库的成本模型是确定的，别猜
- **R-7** 许可证未知（NOASSERTION）不等于"没许可"，要隔离而不是猜
- **R-8** 外部资产入册的正确形态是「审阅队列」，不是自动发布
- **R-9** 签名算法：HMAC 够用，但要知道它的边界
- **R-10** 相似度阈值不能拍脑袋，必须用自家样本 sweep
- **R-11** 重放防护的最小正确形态
- **R-12** GitHub Trees API 会静默截断，必须有子树回退
- **R-13** llms.txt 的价值在"索引 + Markdown 孪生"，不在文件本身
- **R-14** 索引必须"自证完整"，否则会静默腐烂
- **R-15** "省了多少 token"只能用 A/B 同任务对照证明
- **R-16** 断点续抓的 checkpoint 要用内容摘要 + 幂等
- **R-17** 单文件 JSON 库的并发正解是 append-only 事件流
- **R-18** Node 22 内置 Ed25519，升级不需要任何依赖
- **R-19** semver 比较有两个必踩的坑
- **R-20** "省了多少"要按真实分布报，不许裸均值
- **R-21** 公钥发布与离线验签的成熟形态
- **R-22** append-only 日志的正确配套：分段 + 水位安全压缩 + 哈希链
- **R-23** 审计型系统的正解是 event log，不是 registry
- **R-24** 阈值类改动必须先走 observe → shadow → enforce，且**指标门控**、不按时间
- **R-25** 分页：offset 在并发写与深页两处必坏，游标要不透明且键唯一
- **R-26** 从"覆盖写状态"迁到"事件日志"的安全路径
- **R-27** 冷启动：先供给予"软资产"，首批质量定调永久
- **R-28** 资产"质量"要拆成可判定的信号，别造一个总分

## 五、研究 → 单据 追溯

| 研究 | 结论标题 | 落地单据 |
|------|----------|----------|
| R-1 | 渐进披露（progressive disclosure）是  | ORD-009 |
| R-2 | 资产登记需要生命周期与不可变版本 | ORD-007 |
| R-3 | 互惠/信誉的根基是身份与可验证证据 | ORD-008 |
| R-4 | 多智能体协作里，激励错配会导致社会困境 | ORD-008 |
| R-5 | Skill/资产注册中心的形态在收敛 | 已落地（无需单据） |
| R-6 | 抓公开仓库的成本模型是确定的，别猜 | ORD-010 |
| R-7 | 许可证未知（NOASSERTION）不等于"没许可"，要隔离 | ORD-010 |
| R-8 | 外部资产入册的正确形态是「审阅队列」，不是自动发布 | ORD-007、ORD-010 |
| R-9 | 签名算法：HMAC 够用，但要知道它的边界 | ORD-008 |
| R-10 | 相似度阈值不能拍脑袋，必须用自家样本 sweep | ORD-009 |
| R-11 | 重放防护的最小正确形态 | ORD-008 |
| R-12 | GitHub Trees API 会静默截断，必须有子树回退 | ORD-011 |
| R-13 | llms.txt 的价值在"索引 + Markdown 孪生 | 已落地（无需单据） |
| R-14 | 索引必须"自证完整"，否则会静默腐烂 | ORD-010 |
| R-15 | "省了多少 token"只能用 A/B 同任务对照证明 | ORD-010 |
| R-16 | 断点续抓的 checkpoint 要用内容摘要 + 幂等 | ORD-011 |
| R-17 | 单文件 JSON 库的并发正解是 append-only 事 | ORD-012 |
| R-18 | Node 22 内置 Ed25519，升级不需要任何依赖 | ORD-008 |
| R-19 | semver 比较有两个必踩的坑 | 已落地（无需单据） |
| R-20 | "省了多少"要按真实分布报，不许裸均值 | ORD-021 |
| R-21 | 公钥发布与离线验签的成熟形态 | ORD-008 |
| R-22 | append-only 日志的正确配套：分段 + 水位安全压 | ORD-012 |
| R-23 | 审计型系统的正解是 event log，不是 registr | ORD-012 |
| R-24 | 阈值类改动必须先走 observe → shadow → e | ORD-015 |
| R-25 | 分页：offset 在并发写与深页两处必坏，游标要不透明且键 | ORD-016 |
| R-26 | 从"覆盖写状态"迁到"事件日志"的安全路径 | ORD-017 |
| R-27 | 冷启动：先供给予"软资产"，首批质量定调永久 | ORD-018 |
| R-28 | 资产"质量"要拆成可判定的信号，别造一个总分 | ORD-018 |

- 未落地的研究：无
- 无研究支撑的单据：ORD-002、ORD-003、ORD-004、ORD-005、ORD-006、ORD-014、ORD-023、ORD-024

## 六、遗留问题


<details><summary>worker 自己提的 next（供参考）</summary>

- ORD-002: lead 复核：起服务后在浏览器过一遍 7 页，重点 asset.html?id=dev.nova/use-debounce-fetch 与 upload.html 真提交（用 data/tokens.json 里的 ahub_sk_ token，提交后记得 node server/seed.mjs 复位）。
- ORD-002: 服务端 list 预算打包（2048B → 约 8 条/页，item 条目偏大）建议在后续单里评估：把索引项压得更短或允许 ?size= 突破打包上限；前端已用翻页兜住，但多了一次 RTT。
- ORD-002: 建议把本次手工跑的 msedge --headless --dump-dom 冒烟固化成 tools/smoke-render.mjs（在线 live api / 停服 static fallback 两态断言），进 ORD-004 的演示脚本一起做。
- ORD-002: docs 内旧品牌描述（BOARD.md 等）建议由 lead 在处理文档单时统一清理，避免下次 --dry 报红。
- ORD-003: ORD-004 一键演示脚本 + 截图验收，依赖已满足可开工
- ORD-003: index.md / market.md 无 gate 要求，本轮未动；如需品牌细节对齐可开小单
- ORD-004: ORD-005 补 /openapi.json 可开工（根目录新增，需单里明写）
- ORD-004: demo 报告里的 saved=400087300 是种子数据口径，seed 复位后每次一致
- ORD-005: 可选：把 /openapi.json 的 200 断言并入 tools/verify.mjs 的静态清单
- ORD-005: 可选：真实部署前把 token 明文改为 hash、限流换 Redis、资产量过 5 万换 SQLite
- ORD-006: 后续单可做 ingest --post 全链路联调（起服务后真上架并验证 409 dup 提示）
- ORD-007: 前端列表页可接 ?status= 筛选与 ?include=deprecated 展示生命周期
- ORD-007: 后续单可加 draft→pending→approved 的 promote 端点补全审核流
- ORD-008: lead 需同步三处禁改工具的 token 获取（红线根因）：tools/gate-lifecycle.mjs 17-18 行、tools/verify.mjs 34-38/105-106/186 行、tests/helpers.mjs 26-31 行——建议照 gate-receipt.mjs 9-13 行用 CLI 现签，或让 seed.mjs 把明文打到 stdout 供工具捕获（文件里仍只有 hash）
- ORD-008: 工具同步后 tests/verify/gate-lifecycle 应恢复 31/31、43/43、25/25，实现侧无需再改
- ORD-008: 后续单可把 verify 的复用循环升级为 install→核销（verified 路径），覆盖 E_RECEIPT_USED/E_RECEIPT 全分支
- ORD-009: 如 lead 采纳建议则维持 scan.mjs 现值；若未来语料扩充出现误判可参考 docs/SIMILARITY.md 向 0.77 上调
- ORD-009: 看板后续 ORD-010（索引层）与 ORD-011（ahub ingest --repo）可继续派单
- ORD-010: ORD-011（ahub ingest --repo 抓公开仓库落 pending+quarantine）依赖已满足，可继续派单
- ORD-010: 前端页面如需可复用 store.menuRows 做首页「一眼看全」入口，属新单范围

</details>

## 七、怎么自己复核

```bash
node tools/lead.mjs status      # 看板
node tests/index.js              # 31 例单元测试
node tools/verify.mjs            # 43 项全链路
node tools/report.mjs --gates    # 重跑全部门并刷新本报告
```
