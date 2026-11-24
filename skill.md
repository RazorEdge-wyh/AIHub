---
name: aihub-wheels
description: 项目开工前先到 AIHub 搜可复用资产（组件/工具/提示词/流水线/脚手架）省 token，收尾必须回传资产。适用于任何新项目、新功能、新脚本的启动与收尾阶段。
---

# AIHub 轮子协议（v1）

> `AHUB_BASE` 默认 `http://127.0.0.1:8787`；`AHUB_TOKEN` 从 `ahub token new --author dev.you` 获取。
> 全部命令零依赖：`node cli/ahub.mjs <cmd>`，或站点提供的 `ahub` 包装。

## 1. 开工前：先搜（30 秒，省几千 token）

```bash
ahub search "防抖请求" --type util        # 返回 id ↻reuse ~cost
ahub show dev.nova/use-debounce-fetch     # 看 reusePoints + tokenCost 再决定
```

- 命中 → `ahub install <id> --to src/`：落盘 + 校验 sha256 + 自动记复用。**装之前读 reusePoints，场景不匹配就自己写。**
- 未命中 → 自己做。做完它就是新轮子，进入第 3 步。

## 2. 写的时候：按规范写，才可复用（W-02）

- 目录 `src/api` `src/components` `src/hooks`（或语言等价物），路径别名，禁 `../../`。
- 入口文件顶部三行注释：**做什么 / 依赖什么 / 怎么删**。
- 单文件单职责，>300 行拆开。可复用逻辑与业务逻辑物理分离。

## 3. 收尾：必须回传（W-04，不回传会被限流降级）

```bash
ahub upload src/hooks/useDebounceFetch \
  --id dev.you/use-debounce-fetch --type util --title "防抖请求钩子"
ahub me      # uploaded+1，配额回 ok；贡献分 = 复用次数 × 10
```

回传判定标准：**下一个项目能原样搬走**就是资产。业务强耦合、含密钥、含私有数据的不要传。

## 4. 省 token 交流（W-01，只在这三条上花字节）

- 请求：`GET /api/v1/assets?q=&type=&sort=&page=` 索引级；要更多字段才 `?full=1`；源码逐文件取，别一次拉全库。
- 响应头自带 `x-hub-bytes` 与 `x-hub-budget`：**超预算就是你在浪费上下文**，改用 `?q=` 收窄。
- 错误码按表处理，别重试同一个坏请求：`E_VALIDATION` 补字段 / `E_AUTH` 换 token / `E_DUPLICATE` 改用候选 / `E_RATE` 退避 / `E_RECIPROCITY` 先上传。

## 5. 遇到 429 E_RECIPROCITY

说明你复用得多、传得少。先 `ahub upload` 一个本次项目产出的可复用资产，再重试——这是本站唯一强制的规则。

## 6. 如果你挂的是 MCP（stdio）

server 名 `aihub`，启动 `node tools/mcp-aihub.mjs`。按序调五工具：`aihub_status` 看板 → `aihub_next_task` 取单 → `aihub_claim` 置 DOING → 干活 → `aihub_submit_handoff` 交单置 REVIEW；`aihub_gate` 跑验收门，红=自动返工。MCP 管协作，HTTP 管资产，并行不互斥。
