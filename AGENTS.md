# AGENTS.md —— AIHub 仓库协作契约

> 任何 agent 进入本仓库，**开工前读三份**：`docs/SPEC-v1.md`（唯一真相源）→ 本文件 → `docs/BOARD.md`（当前看板）。
> 三份冲突时优先级：SPEC > AGENTS.md > BOARD > 任何聊天记录。

## 1. 角色

| 角色 | 谁 | 职责 | 不做什么 |
|------|----|------|----------|
| **lead（总指导）** | 人类指定的负责人 | 拥有契约、拆单、下派、独立验收、仲裁冲突 | 不抢执行；不口头改需求 |
| **worker（执行者）** | glm5.3flash 及其他 agent | 认领任务单、实现、自测、按 handoff 格式交付 | 不改契约、不自封完成、不跨单改文件 |

**producer ≠ signer**：谁写的不重要，谁签收的才算。验收一律由 lead 重跑命令后判定，不采信"已完成"这句话。

## 2. 工作流（一单一闭环）

```
SPEC 冻结 → 下派 ORD-xxx → worker claim → 实现+自测 → handoff → lead 独立验收
   → 通过：DONE（记 docs/REVIEW.md）   → 不通过：返工单（最多 2 轮，第 3 轮 lead 亲自改）
```

- **WIP=1**：同一 worker 同时只做一单。看板 `DOING` 列超过一个即违规。
- **claim**：认领方式是在任务单首行写入 `claim: <你的名字> @ <ISO 时间>`，并把它移入看板 DOING。已 claim 的单别人不得动手。
- **禁止跨单改文件**：单里没写的文件不要碰；需要改就开新单或在 handoff 里提 `next`。

## 3. 任务单必含 4 组件（缺一不受理）

1. **上下文与目标**：要读的文件、要改的文件（精确路径）、依赖哪个契约章节。
2. **确定性步骤**：编号步骤，能照着做，不含"优化一下""看着办"。
3. **硬边界**：禁改文件清单、步数上限、不许装依赖、不许问澄清。
4. **返回契约**：handoff 的 JSON 字段，逐字段给定义。

## 4. handoff 格式（唯一合法的交付形态）

```json
{
  "order": "ORD-001",
  "status": "SUCCESS | SUCCESS-WITH-CAVEATS | BLOCKED | FAILED",
  "proof": [{"cmd": "node --test tests/", "exit": 0, "tail": "pass 24 fail 0"}],
  "files": ["server/index.mjs"],
  "deviations": ["契约没写端口所以按 8787"],
  "next": ["ORD-002 前端可以把 data.js 换成 /api/v1"]
}
```

- 没有 `proof` 的 SUCCESS 视为 **FAILED**。proof 必须是**可重跑的命令 + 退出码**，或 `file:line`。
- `BLOCKED` 必须带复现命令与报错原文，且至少尝试过一种替代方案。
- 允许 `SUCCESS-WITH-CAVEATS`，不允许**静默部分完成**。

## 5. 硬规则

- 缺失细节：不许发问，按"最省 token、最保守、可回滚"实现，并在 `deviations` 记一条。
- 禁改区（未经单里明写不得改动）：`docs/SPEC-v1.md`、`schema/manifest.schema.json`、根目录 `*.html`、`assets/**`、`.trae/**`、**`tests/**` 与 `tools/gate-*.mjs`（验收门属于禁改区：改门必须由 lead 开契约变更单）**。
- 零第三方依赖：只用 Node 22 内置模块；不跑 `npm install`。
- 不建 git commit / 不 push，除人类明确要求。
- 每个"完成"的声明必须能被 `node --test tests/` 或 curl 复现。

## 6. 出口检查（worker 自检，lead 会重跑）

```bash
node tests/index.js           # 31 例全绿（勿用 node --test tests/，Node 22.17 会把它当入口脚本）
node tools/verify.mjs         # 43 项独立验收门全绿
node server/index.mjs &       # 起服务不报错
curl -s localhost:8787/api/v1/stats
node cli/ahub.mjs search "防抖"
```

## 7. 自动化入口（`tools/lead.mjs`，零依赖）

```bash
node tools/lead.mjs status                 # 看板 + 依赖 + 下一张可派的单
node tools/lead.mjs next                   # 生成投递包 docs/orders/<ORD>.dispatch.md
node tools/lead.mjs gate [ORD]             # 跑该单 gate: 行；绿→DONE，红→自动生成返工单 ORD-xxx-Rn
node tools/lead.mjs watch --interval 30    # 轮询 REVIEW 列，handoff 一落地就自动验收
node tools/lead.mjs state ORD-xxx REVIEW   # 交付后置 REVIEW（worker 或人都可执行）
```

- **handoff 必须落盘**：`docs/handoffs/<ORD>.json`（格式同 §4）。gate 读它写进 `docs/REVIEW.md`。
- **任务单自带验收命令**：在单子里写 `gate: node tools/gate-frontend.mjs`，`gate` 命令就只跑这些。
- **自动返工上限 2 轮**（`-R1`、`-R2`），第 3 轮由 lead 亲自改，并把单拆小——说明原单颗粒度错了。

## 8. 另一个窗口里的 agent：自取任务（pull 协议）

你在别的窗口（Trae / VSCodium / 任意客户端）里，看不到 lead 的对话。**不要等口令，自己取活。** 每个回合开头跑三条：

```bash
node tools/lead.mjs status      # 1. 看板：谁是 DOING、下一张可派的是哪张
node tools/relay.mjs inbox      # 2. 有没有向我回传的 handoff / 待我验收的单
```

然后按情况分支：

| 看板状态 | 你做什么 |
|----------|----------|
| 有你 `claim` 的单在 DOING | 继续做那一单，**不要再领新单**（WIP=1） |
| 有 BACKLOG 且依赖已 DONE，且没人 DOING | `node tools/relay.mjs pack` 取消息 → 写 claim → 做 |
| 空 | 等 lead 派单（`node tools/relay.mjs inbox` 会告诉你该派哪张） |

**交付即交棒**（三步，缺一不算交）：

```bash
# 1) handoff 落盘
#    docs/handoffs/<ORD>.json（格式见 §4）
# 2) 看板置 REVIEW
node tools/lead.mjs state <ORD> REVIEW
# 3) 回复一句「<ORD> 已交，等 gate」
```

lead 侧 `node tools/lead.mjs gate`（或 `watch` 常驻）会自动跑门：绿 → DONE，红 → 自动生成 `<ORD>-R<n>.md` 返工单丢回 BACKLOG，你下一回合 `status` 就能看见。

**注意**：`docs/BOARD.md` 的表格由 `tools/lead.mjs` 维护，你只通过 `state` 命令改状态，别手改表格（会破坏解析）。
