---
name: seo-meta-kit
description: 静态页面 SEO 与社交分享 meta 检查清单。编写或审查页面 head 时使用。触发词包括SEO、meta、og标签、分享卡片、canonical、favicon。不适用于运行时性能调优。
---

# Meta/SEO 检查清单

## 一、每页必写（按 2026 有效标签）

```html
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>页面标题（30~60字符）| 站名</title>
<meta name="description" content="120~160字符，广告腔，含价值点">
<link rel="canonical" href="绝对URL">
<meta property="og:title" content="...">
<meta property="og:description" content="≤200字符">
<meta property="og:image" content="绝对URL，1200×630">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0d1117">
```

## 二、禁用（已失效）

- `meta keywords`（Google 2009 年起忽略）、`revisit-after`、`meta author`（改用 JSON-LD）、`http-equiv refresh`

## 三、其他

- `<html lang="zh-CN">`
- favicon 用内联 SVG data URI 或 `/favicon.svg`
- og:image 必须绝对 URL——相对路径是分享卡片翻车的第一大原因
- 结构化数据：站点首页可加 WebSite + SearchAction JSON-LD
