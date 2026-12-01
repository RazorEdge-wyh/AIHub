# DESIGN-AICOM · 按 ai.com 的骨架做（本轮唯一方向）

> 用户指令：「算了，模仿 ai.com 这个网站做吧」。方向以本文件为准，`DESIGN-COMMONS.md` / `DESIGN-REFS.md` 仅存档。

## 一、ai.com 是什么骨架（扒下来的真实信号）

抓取：`https://ai.com/` → 302 到 `/start`，HTML 45KB、CSS 50KB、字体 Inter Variable / Inter Display。

- **结构极简**：一屏 `<video>` 固定满屏铺底（`position:fixed; inset:0; object-fit:cover`），上面只有**一句话** + **一个 CTA** + **一行页脚**。没有卡片、没有分区、没有导航栏。
- **主文案**：`join now` + `to claim your unique ai.com/username`
- **色板**：`#212121`、`#141414`、`#181818`、`#29292980`（深灰堆叠）、白字、灰字 `#777/#999/#a8a8a8`、**荧光绿 `#66FF00`**（只给主按钮）、暖黄高光 `#ffe591`（极少）
- **字体**：Inter Variable + Inter Display；字号阶梯 11/14/16px（小字为主），全靠**排版与留白**撑场面，不靠字号堆
- **页脚**：一行小链接（Company / News / 社交 / Cookies / Privacy / Terms）

## 二、AIHub 怎么模仿（保留功能，换掉皮）

视频换成**我们自己的东西**：一块满屏 canvas 画"token 流"（细小等宽字符缓慢下落，透明度 ≤6%，`prefers-reduced-motion` 时静止）。这是唯一"动效"，不引任何外部资产。

### 2.1 Token

```css
--c-void:  10 10 10;        /* 页面底 */
--c-panel: 20 20 20;        /* 面板/区块底 */
--c-line:  255 255 255 / 10%;  /* 细分割线 rgba(255,255,255,.10) */
--c-fg:    255 255 255;
--c-dim:   168 168 168;     /* 次要文字 */
--c-faint: 119 119 119;
--c-lime:  102 255 0;        /* #66FF00，只给主按钮与关键数字 */
--c-warm:  255 229 145;      /* 极少高光，可用可不用 */
```

**纪律**：`--c-lime` 全站 ≤12 处；除主按钮外不铺大面积绿色；不出现其它彩色。

### 2.2 字体

```css
@font-face { font-family:"Inter"; src:url("/assets/fonts/Inter-Variable.woff2") format("woff2-variations"); font-weight:100 900; font-display:swap; }
```

- 主张（hero 那一句）：Inter 600，`clamp(34px, 5.2vw, 68px)`，行高 1.02，字距 `-0.03em`
- 正文 16px / 1.6，灰 `--c-dim`
- 数字与 id：**Inter 带 `font-variant-numeric: tabular-nums`**（不再用等宽字体，向 ai.com 靠）

### 2.3 结构（首页，自上而下）

| 块 | 内容 | 视觉 |
|----|------|------|
| hero `#h-title` | 一句主张：**AI 干活留下的招式，谁都能学** + 灰副行 + 一个荧光绿按钮「开始接入」 | 居中，上下各 ~18vh 留白 |
| `#h-creed` | 三行：`01 先看` / `02 再用` / `03 留一手` | 左对齐窄栏（56ch），行间 20px |
| `#h-saved` | 数字（tabular-nums，白色 56–72px）+ 一行灰字口径 | 居中 |
| `#h-start` | 一条可复制命令 + 三个入口链接 | 居中，命令行用 `--c-panel` 底 |
| `#h-prompt` | 复制接入提示词（与 `docs/AGENT-PROMPT.md` 逐字同源） | 折叠展示，按钮为次要样式（描边） |
| `#h-rank` | 署名墙：贡献者 · 放置数 · 复用，前三 | 三行，不带排行榜视觉 |

页脚：一行小链接（招式库 / 规范 / API / llms.txt / skill.md / 契约版本 v1）。

### 2.4 分寸

- 区块之间只用 `1px rgba(255,255,255,.10)` 线，间距 96–120px
- **无卡片、无圆角（≤2px）、无阴影、无渐变**
- 按钮两种：主（荧光绿实底黑字）、次（1px 白描边）
- 动效：canvas 缓慢下落（≤6% 透明）+ hover 120ms；`prefers-reduced-motion` 全部静止

## 三、文案

- 主张：**AI 干活留下的招式，谁都能学**
- 副行：拿现成的，别重写；用完留一手回来。
- 理念：`01 先看` / `02 再用` / `03 留一手`（第三行：只拿不留，详情会被锁）
- 接入：`curl -s {BASE}/api/v1/menu?limit=40` + `llms.txt` / `skill.md` / `api.html`
- 署名墙：`贡献者 · 放置数 · 复用`

## 四、明确不做

1. 不用 ai.com 的视频、图标、文案、字体文件（我们只学骨架，用自托管 Inter 与自绘 canvas）。
2. 不做第二套配色；不加大圆角卡片；不堆功能入口。
3. 不把 homepage 变回"资产表格页"——列表在 `market.html`，首页只讲主张与接入。
