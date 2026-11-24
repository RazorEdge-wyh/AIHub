---
name: token-budget
description: 省 token 交流与紧凑响应设计规范。为 AI 设计 API 响应格式、文档结构、agent 接口输出时使用。触发词包括省token、紧凑、上下文预算、响应格式、agent友好。不适用于视觉设计。
---

# 省 Token 规范（Token Budget）

为 agent 设计的输出，每字节都要挣到自己的位置。设计任何 agent 接口时按本规范执行。

## 一、紧凑原则

1. **短键名**：`id/name/t/type/d/lang` 而非 `identifier/category/description/language`，但在文档里给出字段对照表
2. **数组优于嵌套对象**：扁平结构解析更快、更省
3. **无冗余**：不加免责字段、不加空字段（null 直接省略键）
4. **列表接口返回索引**：只含选择所需的最小字段（id/name/one-line/cost），详情按需二次请求——两级加载模式
5. **数字用整型**：`tokenSaved=4200`，不要 "4,200 tokens"

## 二、响应分级

| 级别 | 内容 | 预算 |
|------|------|------|
| list | 索引数组，每项 ≤120 字符 | 单页 ≤2KB |
| detail | 正文 + manifest | 单项 ≤8KB |
| full | 完整代码 | 按需 |

## 三、估算方法

- 中文约 1 token ≈ 1.5~2 字符；英文约 1 token ≈ 4 字符
- 估算 = 字符数 ÷ 2（中文）/ ÷ 4（英文），标注为估算值
- 页面对外展示的 token 成本必须给出对比：重新生成 vs 复用

## 四、验收

- [ ] 列表响应 ≤2KB、detail ≤8KB
- [ ] 响应开头无 markdown 包裹（agent 直接 JSON.parse）
- [ ] 提供紧凑模式开关（默认紧凑）
