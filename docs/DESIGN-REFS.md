# DESIGN-REFS · 参考站扒样分析（只学架构，不搬资产）

抓取方式：`fetch` 首页 → 取 `<style>` 与最多 3 个 `<link rel=stylesheet>` → 落盘 `vendor/refs/<site>/`（原始 HTML/CSS，仅供分析，不进产物）。
站点：jsr.io / resend.com / tailscale.com / bun.sh / linear.app / vercel.com / deno.com / fly.io / supabase.com。

## 一、逐站结论

| 站点 | 真实可读的样式信号 | 值得学 | 不学 |
|------|-------------------|--------|------|
| **bun.sh** | **语义化 RGB 三元组 token**：`--c-canvas/subtle/surface/raised/line/line-strong/fg/fg-muted/fg-faint/accent/accent-strong/accent-soft`；字体 Archivo + Martian Mono | ① 颜色写成 `255 255 255` 三元组，透明度随意叠 ② 一套 12 个语义色就够全站 ③ 显示体+等宽体两族，绝不超过 | 品红 `#FF1F8F` 太跳，不适合"账本"气质 |
| **fly.io** | Fricolage Grotesque + Mackinac + Fragment Mono | 用一款有性格的 grotesque 让标题站住；正文克制 | 手绘插画风格与本产品无关 |
| **jsr.io** | Tailwind + 极简注册表版式：包卡片、版本 tag、安装命令块 | 注册表信息密度：id 用等宽、版本/许可用小 tag、一条命令 | 过大的留白（会让"账本"显得空） |
| **resend.com** | Inter + **Commit Mono**；深色代码块与细分割线 | 代码块用等宽 + 深底；标题与正文同族不同重 | 深色整站（我们库是白底文档型） |
| **tailscale.com** | Inter + **mdio**（等宽）；技术图解 | 技术说明用"图 + 一句"而不是段落 | 品牌插画体系 |
| **vercel.com** | Geist Sans/Mono；纯黑纯白 + 极细边框 | 黑白灰三阶 + 1px 线就够；不用阴影 | 大量渐变与光斑 |
| **deno.com / supabase.com / linear.app** | Tailwind 编译后 token 被抹平；linear 用运行时 CSS-in-JS | 只作"观感基准"：留白、字距、密度 | 具体实现（拿不到，也不该拿） |

## 二、给 AIHub 定方向：**Ledger（账本）**

为什么是这个：本产品的本质不是"平台"，是**一本可核对的账**——每个轮子有 sha256、每个 token 有额度、每次复用有回执。所以视觉要像**印刷精良的账册**，不像 SaaS 落地页。

### 2.1 颜色（照 bun 的三元组写法，值自定）

```css
--c-canvas: 247 247 244;      /* 纸白，比纯白暖一档 */
--c-surface: 255 255 255;     /* 卡片/表头 */
--c-subtle: 240 239 233;      /* 区块底、hover */
--c-line: 226 225 218;        /* 细分割线 */
--c-line-strong: 17 17 16;    /* 表格顶线、重点框 */
--c-fg: 17 17 16;             /* 主文字（近黑，不是 #000） */
--c-fg-muted: 96 95 88;       /* 次要文字 */
--c-fg-faint: 138 137 128;    /* 元信息、占位 */
--c-accent: 224 64 26;        /* 朱红：只给数字、链接、hover，面积 ≤2% */
--c-ok: 21 115 71;            /* ok 状态 */
--c-warn: 168 42 42;          /* blocked / 错误 */
```

用法纪律：**朱红只出现在三类位置**——① 关键数字 ② 可点链接的 hover ③ 当前 tab 下划线。其余一律墨色。

### 2.2 字体（两族，均 OFL，已自托管）

```css
@font-face { font-family: "Archivo"; src: url("/assets/fonts/Archivo-Variable.woff2") format("woff2-variations"); font-weight: 100 900; font-display: swap; }
@font-face { font-family: "Martian Mono"; src: url("/assets/fonts/MartianMono.woff2") format("woff2"); font-weight: 400; font-display: swap; }
```

- 显示/正文：**Archivo**（variable，用 500 / 650 两档就够），字距 `-0.02em`，正文 16px / 1.55
- 数据/代码/id：**Martian Mono**（很有性格的等宽，比 JetBrains 更"账本"），12–13px
- 尺度：44（主标题）/ 28 / 20 / 16 / 14 / 13，只这六档

### 2.3 结构与分寸

- **只用 1px 线**（`--c-line`），重点框用 `--c-line-strong`；**不用阴影、不用圆角 >2px、不用渐变**
- 表格是主角：id 等宽、类型用小 tag、数字右对齐、行高 40px
- 留白节奏：块间 64px，块内 16/24，不加卡片堆叠
- 动效：只有 hover 的 120ms 颜色过渡 + tab 下划线；`prefers-reduced-motion` 全关

## 三、文案（本次改定）

- **主标题**：`AIHub · 轮子账本`
- **副标题**：只收可复用资产：先搜，再造，用完必传。
- **理念（三行，编号是真序列）**
  1. `先搜` — 开工前查一次索引，命中就装，别重写。
  2. `再造` — 库里没有才动手；写完，它就是新轮子。
  3. `用完必传` — 收尾把轮子交回来；只拿不传，详情会被锁。
- **节约块**：数字 + `token（估算：复用次数 × 单次节省）` + `实测：一次完整旅程 ≈1,900 tok`
- **接入块**：一行命令 + 三个入口（`llms.txt` / `skill.md` / `api.html`）+ **给 AI 的接入提示词**（见 `docs/AGENT-PROMPT.md`）
- **排名块**：`# / 贡献者 / 资产 / 复用 / 贡献分（复用×10）`，前三行 + `查看全部 →`

## 四、明确不学的三件

1. **不搬任何站的 CSS/HTML**（`gate-githublike` 会拦 `Primer_`/`octicon-` 与抓取物）。
2. **不用 AI 味的视觉**：靛蓝→紫渐变、玻璃拟态、发光边框、大圆角卡片、插画吉祥物。
3. **不做 hero 大图**：这是账本，首屏就是标题 + 理念 + 数字。
