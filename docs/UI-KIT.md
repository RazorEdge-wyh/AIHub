# UI-KIT —— 从 vendor 蒸馏出的可落地规则（给实现者）

> 本文件是 `vendor/` 三份参考库 + 本站视觉系统 v2 的**结论**。实现时只看这一份，不必翻源码。
> 硬约束：零构建、零 npm、纯 HTML/CSS/原生 JS；`assets/js/main.js` 生成的 DOM 与 class 名不能推翻重来。

## 一、视觉系统 v2（已落地在 `assets/css/main.css` 末尾）

| token | 值 | 用途 |
|-------|-----|------|
| `--paper` | `#f4f1e9` | 页面底色（纸） |
| `--paper-2` / `--paper-3` | `#eae5d9` / `#fbf9f3` | 次级块 / 块内浅底 |
| `--ink` | `#16181a` | 主文字与结构线（石墨） |
| `--ink-2` | `#514c42` | 次要文字 |
| `--rule` | `#d3ccbc` | 细规线 |
| `--signal` | `#1f5c46` | **唯一"可用/通过"色**（深瓶绿） |
| `--sienna` | `#9c4a17` | 注意/待办（赭石，不用荧光黄） |

排版：标题 `--font-sans` 640 weight、字距 -0.015em；正文 15px/1.65；**数据一律等宽 + `tabular-nums`**。
形状：圆角最大 2px；**不用投影**；结构靠 1px 线（顶线用 `--ink`，分隔线用 `--rule`）。
动效：只保留一次入场；尊重 `prefers-reduced-motion`。

## 二、从 prompt-kit 借的三件事（结构，不是代码）

1. **贴底滚动容器**（`chat-container.tsx`）：容器 `role="log"` + 平滑贴底 + 一个"回到底部"锚点。→ 我们用在首页终端演示与 API 示例块上；纯 CSS `scroll-behavior` + 一个绝对定位按钮即可，不引库。
2. **代码块的三个细节**（`code-block.tsx`）：①语言标签在左上 ②复制按钮在右上、点击后 1.2s 显示"已复制" ③长行横向滚动而不是换行。→ 用在 `api.html` 与首页"AI 怎么接进来"。
3. **思维链条目**（`chain-of-thought.tsx`）：一条竖向细线串起编号步骤，展开/收起用 `details/summary`。→ 用在 `spec.html` 的六条规范展开。

## 三、从 langui 借的四件事（可直接抄结构）

1. **Prompt 输入框**：上半 `textarea`（无边框、`focus:outline-none`）+ 下半工具条（提交按钮右对齐），外层一个圆角容器。→ `upload.html` 的 manifest 编辑区、首页终端块下方加一个"试试搜一下"的真实输入框（提交后跳 `market.html?q=`）。
2. **消息块**：头（角色/时间）+ 体（markdown 段落）+ 脚（操作按钮），左对齐、无气泡尾巴。→ `asset.html` 的 reusePoints 与代码预览分段。
3. **建议 chips**：一排可点的短句，点击填入输入。→ `market.html` 搜索框下方的"常见场景"快捷词。
4. **侧栏历史**：折叠的分组列表（今天/本周）。→ `leaderboard.html` 左侧按作者分组的历史贡献（可选，时间不够就不做）。

## 四、从 magic-mcp 借的一件事（产品叙事）

它把 registry 讲成两句话：**"搜 1 万个组件"给 agent**、**"发布你自己的"给人**。
我们的首页与 `api.html` 应照这个双层叙事写：agent 看端点与字节预算，人看"先搜再造用完必传"的因果。

## 五、落地时的验收（门会查）

- 旧配色零残留：`assets/css/main.css` 里不得再出现 `#0d1117`、`#3ddc84`、`#ffb454` 作为生效值（注释里出现不算）。
- 七个页面全部 200，且 `data-source` 仍显示数据来源。
- 首页必须有 `#readout-num` / `#readout-assets` / `#readout-idx` 三个真实读数节点，且数值来自 `/api/v1/stats`。
- 代码块复制按钮、建议 chips、`details` 规范折叠必须真的可用（点一下有反馈）。
- 移动端 390px 宽度下无横向滚动。
