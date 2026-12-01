# vendor/ —— 外部参考库（只读）

这里放的是从 GitHub 拉下来的高分 AI / 终端界面库，**只作参考或本地静态资源，不参与构建**。
本站在零构建约束下运行（`node server/index.mjs` 直接吐静态文件），没有打包器、没有 npm 依赖。

## 第一批：AI 界面组件（方向：纸感规格表，已被 ORD-024 取代）

| 目录 | 仓库 | 星数 | 许可 | 体积 | 为什么装它 |
|------|------|------|------|------|-----------|
| `prompt-kit/` | [ibelick/prompt-kit](https://github.com/ibelick/prompt-kit) | 3161 | MIT | 1.6MB | AI 界面的原子组件（消息、输入、代码块、思维链）结构最干净 |
| `langui/` | [CommandCodeAI/langui](https://github.com/CommandCodeAI/langui) | 3145 | MIT | 3.2MB | **纯 HTML 组件**（prompt-inputs / prompt-messages / suggestions），可直接抄结构 |
| `magic-mcp/` | [21st-dev/magic-mcp](https://github.com/21st-dev/magic-mcp) | 6650 | ISC | 56KB | 产品形态参考：「组件 registry + MCP 检索」的成熟实现 |

## 第二批：终端极客（ORD-024 使用，含**运行时**本地资源）

| 目录 | 仓库 / 来源 | 星数 | 许可 | 体积 | 用途 |
|------|------------|------|------|------|------|
| `xterm/` | [xtermjs/xterm.js](https://github.com/xtermjs/xterm.js) 5.5.0 UMD | 21382 | MIT | 288KB | **运行时**：首页真终端，逐行打字跑 `ahub` 命令 |
| `asciinema-player/bundle/` | [asciinema/asciinema-player](https://github.com/asciinema/asciinema-player) 3.8.0 UMD | 2933 | Apache-2.0 | 217KB | **运行时**：播放 `assets/casts/*.cast` 录制 |
| `figlet.js/fonts/` | [patorjk/figlet.js](https://github.com/patorjk/figlet.js) | 3044 | MIT | 113KB | 6 个 `.flf` 字体；横幅已**预生成**到 `assets/ascii/aihub.txt`，运行时不引 figlet |
| `lipgloss/` | [charmbracelet/lipgloss](https://github.com/charmbracelet/lipgloss) | 12051 | MIT | 672KB | 只读参考：Charm 的终端配色与留白思路 |
| `../../assets/fonts/` | [JetBrains/JetBrainsMono](https://github.com/JetBrains/JetBrainsMono) woff2 | 13201 | OFL-1.1 | 275KB | **运行时**：全站等宽字体（Regular/Medium/Bold 三个 woff2，未克隆 100MB 仓库） |

> 字体与 UMD 产物是**单个文件直取**（raw / npm 包）而非整仓克隆，避免把 100MB 的字体仓库拖进来。

## 第三批：GitHub 官方站皮（前端 GitHub 化重做使用，**运行时**本地资源）

| 目录 / 文件 | 来源 | 许可 | 体积 | 用途 |
|------|------|------|------|------|
| `github/assets/*.css`（22 个） | github.com 首页 + topics/javascript 页 `<head>` 原样抓取（2026-11-24） | GitHub UI © GitHub, Inc.；Primer 部分 MIT | ~4.5MB | **运行时**：全部页面样式基座，经 `assets/css/main.css` @import 装配 |
| `github/assets/MonaSansVF-*.woff2` 等 3 个字体 | github.githubassets.com 直取（woff2 单文件） | SIL OFL-1.1（Mona Sans / Hubot Sans） | ~700KB | **运行时**：官方 @font-face 相对路径引用，按哈希原名存放 |
| `.tmp/frag-home-*.html`（生成 gh-chrome.js） | github.com 营销头/脚 SSR 片段 | 同上 | — | header/footer 标记数据，清洗掉埋点属性与外链图片后由 main.js 注入 |

> GitHub 的页面标记与样式版权归 GitHub, Inc.，此处按「本地学习/对照实现」用途自托管；对外部署前需替换为自有皮肤（后续差异化阶段）。

## 第四批：网页动画库（丝滑升级轮使用，**运行时**本地资源）

| 目录 / 文件 | 来源 | 许可 | 体积 | 用途 |
|------|------|------|------|------|
| `anime/anime.esm.min.js` | [juliangarnier/anime](https://github.com/juliangarnier/anime) v4.5.0 ESM min（75k★） | MIT | 118KB | **运行时**：滚动入场引擎（`animate(el, { opacity:[0,1], translateY:[18,0], ease:"outExpo" })`），`assets/js/main.js` 经动态 `import()` 接管 `.h-block` 入场；加载失败回落 CSS 过渡 |
| `anime/LICENSE.md` | 同上 | MIT | 1KB | 版权头保留 |

## 纪律

1. **只读**：不修改 `vendor/**` 的第三方内容；需要改造就在 `assets/` 里另写。
2. **不引入依赖**：不装 npm 包、不加打包步骤。`xterm` / `asciinema-player` 的 UMD 已自托管，用 `<script src="vendor/...">` 直接引；**禁止任何外部 CDN**（门会查）。
3. **许可**：MIT / MIT / ISC / MIT / Apache-2.0 / MIT / OFL-1.1，均可改造；派生文件请在注释里标注来源。
4. **升级**：`git -C vendor/<name> pull --ff-only`；`xterm` 与 `asciinema` 的 UMD 按版本号重新直取即可。

## 各仓库里最值得看的地方

- `prompt-kit/components/prompt-kit/`：`chat-container.tsx`（贴底滚动）、`code-block.tsx`（复制按钮 + 语言标签）、`chain-of-thought.tsx`
- `langui/public/components/components-prompt-inputs/`、`components-prompt-messages/`、`components-prompt-suggestions/`：**可直接读的 HTML**
- `xterm/xterm.js`：`new Terminal({ fontFamily:"JetBrains Mono", theme:{...} })` 的 theme 字段就是终端配色入口
- `asciinema-player/bundle/`：`AsciinemaPlayer.create(url, el, { cols, rows, autoPlay:false })`
- `lipgloss/README.md`：终端 UI 的间距/边框/颜色分层原则（不引代码，只学做法）

