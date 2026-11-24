# 夜间迭代计划（lead 自主执行）

> 用户离开，明早检查。规则：**实现由 Trae 窗口里的 glm5.3flash 做，lead 只出单 / 投递 / 独立验收 / 研究。**
> 每轮循环：`status` → `gate`（REVIEW 单）→ 红则开返工单 → 无 DOING 则投下一单 → 研究一条 → 写 NIGHTLOG。

## 单据队列（按依赖顺序）

| 单 | 内容 | 为什么 | 验收门 |
|----|------|--------|--------|
| ORD-006 | `ahub ingest` 本地目录一键变资产 | 冷启动入口：没有内容，库就没有价值 | `gate-ingest.mjs`（24 项，**已 DONE**） |
| ORD-007 | 资产生命周期 + 版本不可变 | 研究 R-2：`live` 恒真、重传覆盖 = 真缺口 | `gate-lifecycle.mjs`（25 项，已就绪） |
| ORD-008 | 身份与安装票据（token hash + receipt 核销） | 研究 R-3/R-9/R-11：修"复用可刷"的硬伤 | `gate-receipt.mjs`（24 项，已就绪） |
| ORD-009 | 相似度阈值标定 | 研究 R-10：0.62/0.45 是拍脑袋，必须 sweep 出实测值 | `gate-calibrate.mjs`（18 项，已就绪） |
| ORD-010 | 索引层能力菜单 `/api/v1/menu` + 省 token 实测量 | 研究 R-1：渐进披露缺"索引层" | `gate-menu.mjs`（待写） |
| ORD-011 | 公开仓库 ingest（GitHub API，非私密，落 pending + quarantine） | 用户核心诉求 + 研究 R-6/R-7/R-8 | `gate-ingest-remote.mjs`（待写，离线 fixture） |

## 每单的固定纪律

1. 单必须 4 组件齐全（目标/步骤/硬边界/返回契约），带 `gate:` 行。
2. 门先写、先红，再投递——门是验收标准，不是 worker 的作业。
3. 投递用 `node tools/trae-send.mjs --order ORD-xxx`，它会等 claim，超时重试一次。
4. 交付后 lead **独立重跑**门 + `tests/index.js` + `verify.mjs`，三方一致才 DONE。
5. 同一单连续 2 轮返工 → lead 亲自改或把单拆小（记录原因）。

## 夜间风险控制

- **不删数据、不改契约之外的实现**：任何契约变更先写进 `docs/SPEC-v1.md` 变更记录。
- **投递失败不硬闯**：`FOREGROUND_FAILED` 时重试一次，再失败就等下一轮，绝不盲打。
- **不装新依赖**；不 `git commit`（用户没要求）。
- **每完成一单**在 `docs/REVIEW.md` 留 RUN 记录，`docs/NIGHTLOG.md` 记一行时间线。

## 明早检查清单（给用户）

```bash
node tools/lead.mjs status      # 看板
cat docs/NIGHTLOG.md            # 夜间时间线
cat docs/REVIEW.md              # 每单的门证据
node tests/index.js && node tools/verify.mjs   # 全站复验
```
