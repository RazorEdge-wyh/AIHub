---
name: llms-txt-forge
description: 生成符合 llms.txt v2 规范的 agent 入口文件。为网站创建或更新根目录 llms.txt 与 llms-full.txt 时使用。触发词包括llms.txt、agent入口、markdown索引、机器可读。不适用于普通人类页面内容。
---

# llms.txt 生成规范（v2，llmstxt.org）

## 一、结构（顺序固定）

```markdown
# 站点名
> 一句话说明这个站是什么、agent 该怎么用。

自由段落或列表（使用须知、要点）。

## 分组名
- [标题](相对URL或.md链接)：一句话描述

## Optional
- [次要资源](url)：上下文紧张时可跳过
```

- H1 与 blockquote 必需，其余可选
- 链接指向 markdown 版页面（`page.html` 同路径提供 `page.md`），不要指向臃肿 HTML
- `## Optional` 节收纳可跳过内容

## 二、配套动作

1. 根目录同时产出 `llms.txt`（目录，几 KB）与 `llms-full.txt`（全文合订）
2. 各页面 `<head>` 加 `<link rel="alternate" type="text/markdown" href="page.md">` 与 `<link rel="describedby" href="/llms.txt">`
3. 本静态站无法服务端生成 .md 时，把关键内容（规范、API）直接写成 .md 文件放站点内

## 三、验收

- [ ] agent 一次 fetch llms.txt 即能决定要不要深入、去哪页
- [ ] 文件 ≤8KB，无 HTML 噪音
