---
name: asset-manifest
description: AIHub 资产清单 manifest 规范与校验流程。定义、编写或校验上传资产的元数据结构时使用。触发词包括manifest、资产清单、元数据、字段校验、上架。不适用于页面样式。
---

# 资产 Manifest 规范（借鉴 shadcn registry-item 与 MCP registry 命名空间思想）

## 一、字段表

| 字段 | 必填 | 说明 |
|------|------|------|
| id | 是 | 全局唯一，反向域名风格 `dev.github名/slug`，防冒名 |
| type | 是 | 枚举：`component`（UI组件）`util`（工具函数）`prompt`（提示词模板）`pipeline`（流水线/脚本）`schema`（数据结构）`scaffold`（脚手架）`template`（页面模板） |
| title | 是 | ≤20 字中文短名 |
| description | 是 | ≤80 字一句话，含触发场景（供 agent 匹配） |
| version | 是 | semver |
| author | 是 | 贡献者 id |
| files | 是 | `{path, type, bytes}` 数组 |
| dependencies | 否 | 外部依赖包名数组 |
| registryDeps | 否 | 依赖的其他 AIHub 资产 id 数组 |
| reusePoints | 是 | 明显可复用特征列表，每条 ≤30 字，≥1 条 |
| tokenCost | 是 | `{regenerate, reuse}` 估算值 |
| license | 是 | MIT / Apache-2.0 / CC-BY-4.0 |
| tags | 否 | ≤5 个 |

## 二、校验流程（上架扫描，六步，任一步失败即停）

1. JSON 语法可解析，`files[].path` 无 `..`、无绝对路径
2. 必填字段齐全，枚举合法
3. `secret` 非私密闸门：正文/路径命中 `sk-`、`ghp_`、`AKIA`、`BEGIN PRIVATE KEY`、`.env`、`.git/`、`node_modules/`、`id_rsa` 一律退回（ADR-008）
4. `description` 含至少一个场景关键词（无则退回）
5. `tokenCost.regenerate` 与 files 总字节比例合理（>3:1 才算高价值）
6. 与库内既有资产做相似度初筛：≥0.62 直接 409 去重，0.45~0.62 标记 warn

## 三、验收

- [ ] 每条资产都能被 agent 用 description 里的场景词搜到
- [ ] manifest 单份 ≤1.5KB
