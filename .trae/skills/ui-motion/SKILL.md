---
name: ui-motion
description: CSS 动效编排规范。为页面设计加载动画、过渡、微交互、数字滚动时使用。触发词包括动效、动画、过渡、微交互、加载动画、stagger。不适用于业务逻辑代码。
---

# UI 动效编排（UI Motion）

## 一、总原则

- 一次精心编排的页面加载胜过散落的微交互：进场用 stagger（子项 animation-delay 递增 40~60ms）
- 时长表：微反馈 120ms / 常规过渡 200ms / 大块进场 320ms，超过 400ms 就该砍
- 终端工业风用 `steps()` 或线性缓动，禁 bounce/elastic；普通 UI 用 ease-out

## 二、必做项

1. **进场**：`.reveal` 类 + `@keyframes rise`（opacity 0→1，translateY 8px→0）
2. **数字滚动**：统计大数字用 requestAnimationFrame 计数器，800ms 内完成，避免 CLS（容器先占位）
3. **hover**：所有可点击元素有 hover + active 反馈（亮度/位移/描边），transition ≤150ms
4. **复制反馈**：按钮点击后文字变"已复制"，1.2s 后还原
5. **呼吸元素**：光标闪烁用 steps(1) 的 opacity 切换（1.06s 周期），营造终端感

## 三、红线

- 尊重 `@media (prefers-reduced-motion: reduce)`——关闭位移类动画，保留 opacity
- 动画属性只用 transform/opacity，不用 width/height/top/left
- 禁止页面滚动劫持
