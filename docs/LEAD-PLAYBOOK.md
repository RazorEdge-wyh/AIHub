# 指挥手册（Lead Playbook）—— 怎么带一个 AI 员工

> 结论先说：**别用聊天指挥 agent，用仓库指挥 agent。** 聊天是易失的、会和它的上下文打架；文件是持久的、可 diff、可验收、可回滚。
> 本手册由 lead 维护。配套文件：`AGENTS.md`（契约）、`docs/BOARD.md`（看板）、`docs/orders/ORD-*.md`（任务单）、`docs/REVIEW.md`（验收记录）。

## 一、为什么是"文件指挥"而不是"对话指挥"

| 方式 | 问题 | 结果 |
|------|------|------|
| 聊天里下指令 | 它看不到你的上下文；你以为说清了，它按自己理解做 | 澄清乒乓，4~8 轮，双方各烧上万 token |
| 文件里下指令 | 必须写清路径、步骤、边界、交付格式 | 一遍做对，出错也能指着文件说"第 3 步没做" |

业界共识也是这个方向：多 agent 编码正从"同步对话"转向"异步协同"，人的角色从**指挥者（conductor）**变成**协调者（coordinator）**——规划、派单、定期检查，而不是实时盯着每一行代码（[The Code Agent Orchestra](https://raw.githubusercontent.com/jerrylususu/bookmark-summary/refs/heads/main/202603/2026-03-29-the-code-agent-orchestra---what-makes-multi-agent-coding-work.md)、[Building an agent team](https://raw.githubusercontent.com/virastack/academy/cc13666595f862e36d97c1dfa70f688cd09b8928/content/en/ai/agent-teams.md)）。

## 二、六条指挥法则

### 法则 1：契约先行，单点权威
先冻结一份**唯一真相源**（本项目：`docs/SPEC-v1.md`），把字段名、端点、常量、验收断言全部写死。之后任何分歧都回到它，不靠记忆、不靠聊天记录。
→ 没有 SSOT 的项目，agent 每次都会重新发明一遍字段名。

### 法则 2：一单一闭环，4 组件齐全
每张任务单必须有：**上下文与目标 / 确定性步骤 / 硬边界 / 返回契约**。缺任何一项就不派。
含糊指令（"看一下为什么坏了"）实测把 7.8 轮压到 1.8 轮、token 省 78%、一次通过率 54%→96%（[One-Shot 规格协议](https://cdn.jsdelivr.net/npm/major-ai-skills@2.3.0/skills/one-shot-subagent-prompts/SKILL.md)）。

### 法则 3：出口卡验收，producer ≠ signer
它说"做完了"不算数，**你重跑命令才算数**。凡是机器能判的（测试、状态码、字节数、`grep` 命中数），一律自己跑一遍。
参考治理规范里的硬要求：每个产出声明都要有可解析的证据（命令 + 退出码、`file:line`），交接必须显式给 `SUCCESS / SUCCESS-WITH-CAVEATS / BLOCKED / FAILED`，**禁止静默半成品**（[AGENT-GOVERNANCE](https://github.com/piyushgupta27/ai-sdlc/blob/371813c2408efdb9429366807061bd53e56c29d8/AGENT-GOVERNANCE.md)）。

### 法则 4：证据制，不要形容词
"已优化""更清晰"一律无效。只认三类证据：`命令 + 退出码`、`curl 状态码/字节数`、`file:line`。
→ 本项目的预算断言就是为此而生：`x-hub-bytes` ≤ 预算，超了就是没做完。

### 法则 5：禁改区 + WIP=1，防写冲突
两个 agent 同时改 `main.js` 必然互相覆盖。用「禁改区清单 + 单里明写可改文件 + 同人同时只做一单」把写域切开。
规模上限：3~5 个 worker 用一个共享任务列表够用，再多就该分层（[agent teams](https://raw.githubusercontent.com/virastack/academy/cc13666595f862e36d97c1dfa70f688cd09b8928/content/en/ai/agent-teams.md)）。

### 法则 6：单向汇报，只在阻塞时反向
默认它埋头做完再汇报；**不许问澄清问题**（问了就罚它自己去假设 + 记 `deviations`）。只有 `BLOCKED` 允许打断你，且必须带复现命令和报错原文。
→ 这一条直接杀死"每做一步问一句"的乒乓。

## 三、任务单模板（复制即用）

```markdown
# ORD-00X 标题
order / claim / priority / depends

## 🎯 上下文与目标
先读：<文件清单，按序>
要改：<精确路径清单，其余不许动>
达成：<一句话验收标准，可判定>

## ⚡ 确定性步骤
1. ...
2. ...

## 🛑 硬边界
禁改：... / 不装依赖 / 步数上限 N / 不许问澄清

## 📋 返回契约
{"order":"ORD-00X","status":"...","proof":[{"cmd":"...","exit":0,"tail":"..."}],"files":[...],"deviations":[...],"next":[...]}
```

## 四、节奏与返工

```
冻结契约 → 派单 → claim → 实现 → handoff → 我独立验收
   通过 → DONE（写进 docs/REVIEW.md，更新 BOARD）
   不通过 → 返工单（只写"哪条断言没过 + 复现命令"），最多 2 轮
   第 3 轮还不过 → 我亲自改，并把这一单拆得更小（说明上一单颗粒度错了）
```

## 五、反模式清单（看到就当场纠正）

1. **口头改需求**：聊天里说"顺便把颜色改一下"——没进 SPEC 或单子，下一位必然不知道。
2. **让它"顺便优化"**：范围外改动是回归缺陷的主要来源。
3. **采信它的自评**："测试全绿"却没贴命令 → 一律当 FAILED。
4. **两张单同时改同一文件**：覆盖事故，且无法归因。
5. **大单**：超过 50 步的单必然半成品，拆到"一单一个可运行增量"。
6. **让它自己定义验收**：验收标准必须由 lead 写在单里，且是机器可判的。
7. **跨会话记忆**：不要指望它记得上一轮对话——把结论写进 `docs/BOARD.md` 的「已被踩过的坑」。

## 六、本项目的落地形态

| 载体 | 文件 | 谁写 | 谁读 |
|------|------|------|------|
| 契约 | `docs/SPEC-v1.md` + `schema/manifest.schema.json` | lead | 全体，开工前必读 |
| 协作规则 | `AGENTS.md` | lead | 全体，进仓库必读 |
| 调度 | `docs/BOARD.md`（BACKLOG/DOING/REVIEW/DONE/BLOCKED + claim） | lead 维护状态，worker 写 claim | 全体 |
| 任务单 | `docs/orders/ORD-*.md` | lead | 被指派的 worker |
| 验收 | `docs/REVIEW.md` | lead | 全体（含返工依据） |

这套东西的额外好处：**它本身就是本站的产品形态**——AIHub 就是这个模式的仓储层（资产登记 + 清单契约 + 互惠配额）。我们在用它造它自己。
