# AIHub Terminal（本项目主题）

终端极客主题：单色暗底 + 一个信号色，靠等宽字体与结构线建立层级，不靠渐变与阴影。
这是 `theme-factory` 的 theme 文件格式，用来把"为什么长这样"固化成可复用的设计系统。

## Color Palette

- **Ink Black**: `#0a0e10` — 页面底色（近黑，带一点绿调，不是纯黑）
- **Panel**: `#11171a` — 面板 / 终端容器底色
- **Foreground**: `#cfd8d3` — 主文字（冷灰绿，避免纯白刺眼）
- **Dim**: `#6f7f78` — 次要文字 / 元信息
- **Rule**: `#1d2a26` — 细规线与分隔
- **Mint**: `#6ef2b0` — 唯一主强调色（可用 / 命中 / 正向数值）
- **Amber**: `#f2c14e` — 次强调（待办 / 注意 / 编号）
- **Magenta**: `#f06bdb` — 点缀，全站 ≤2 处

## Typography

- **Headers / Data / Body**: JetBrains Mono（自托管 woff2，Regular 400 / Medium 500 / Bold 700）
- 层级只靠字号、字重与留白；**不用彩色单词、不用衬线斜体强调**
- 数字一律 `font-variant-numeric: tabular-nums`

## Structure

- 圆角 ≤2px，无投影，无毛玻璃，无扫描线氛围背景
- 结构信息用 1px 线承载：顶线 `Ink Black`，分隔线 `Rule`
- 代码块与终端用 `Panel` 底 + `Rule` 边框，左上语言标签，右上复制按钮

## Motion

- 只有一次入场；光标 `steps(1)` 硬闪；过渡 120–200ms
- `prefers-reduced-motion` 下全部关掉，数字直接写终值（不做 count-up）

## Best Used For

开发者工具、注册表 / 索引类站点、CLI 产品文档、需要"可核对数字"的落地页。

## 反面清单（本项目明确不做）

- ASCII 方块字横幅 / figlet 大 Logo（"AI 生成极客感"的签名）
- 假终端键值行（`creed:` / `saved:` 这类把文案伪装成 CLI 输出的写法）
- 巨型数字当主视觉（数字要有，但不该占半屏）
- 靛蓝→紫渐变、渐变文字标题
- 每节标题上方的装饰性 kicker
- macOS 红黄绿窗口点、玻璃拟态顶栏
- 装饰性扫描线 / 噪点 / 光晕
- 弹跳式 hover、600ms 缓动条
