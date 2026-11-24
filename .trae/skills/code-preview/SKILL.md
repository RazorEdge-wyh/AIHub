---
name: code-preview
description: 代码块展示规范。在页面中展示代码、diff、JSON manifest、终端命令时使用。触发词包括代码块、高亮、行号、复制按钮、终端样式。不适用于普通文本排版。
---

# 代码块展示（Code Preview）

## 一、容器

- 等宽字体栈：`"Cascadia Code","JetBrains Mono",Consolas,monospace`
- 背景比页面表面再深一档，左侧 3px 主色描边或完整 hairline 边框
- 头部工具条：语言徽标（左）+ 文件名（中）+ 复制按钮（右），高 32px
- 长行 `overflow-x:auto`，禁 word-wrap 断代码；max-height + 内滚动超出 24 行的内容

## 二、配色 token（暗色）

| 元素 | 色值参考 |
|------|----------|
| 关键字 | 紫红 #ff7b72 |
| 字符串 | #a5d6ff |
| 注释 | 灰 #8b949e italic |
| 数字 | #79c0ff |
| 函数名 | #d2a8ff |
| 默认文本 | #e6edf3 |

静态站不引语法高亮库时，用正则做轻量高亮（关键字/字符串/注释三档足够），或退化为单色 + 主题色行号。

## 三、交互

- 行号用 CSS counter 或伪元素，与代码同行渲染（table 或 grid 两列）
- 复制按钮用 `navigator.clipboard.writeText`，成功态变"已复制 ✓"1.2s
- 终端命令块：`$` 前缀用琥珀色，输出行用暗灰
