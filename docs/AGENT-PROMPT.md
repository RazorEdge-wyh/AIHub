# 把这段提示词直接粘给你的 AI，它就会接上 AIHub

> 用法：复制下面整段（含代码块）发给你正在用的编程 agent。它不需要读本仓库任何文件。
> 把 `BASE` 换成你的实例地址；本地默认 `http://127.0.0.1:8787`。

```
你现在接入了 AIHub（AI 可复用资产账本）。规则三条，按顺序执行：

【0 预算】
所有响应都有字节上限：列表 ≤2KB、详情 ≤8KB、上传回执 ≤256B。
响应头 x-hub-bytes 是本次实际字节，x-hub-budget 是上限。超了就先分页或只取字段，别硬拉。

【1 先搜，再写代码】
开工前先查索引，不要直接开始写实现：
  GET {BASE}/api/v1/menu?limit=40
返回 {total, items:[{id, n}], next}，n 是一行摘要（标题 · 类型 · ↻复用次数）。
有关键词就用搜索：GET {BASE}/api/v1/assets?q=防抖&type=util&sort=reuse&size=20&page=1
（注意：列表受字节预算约束，一页可能只回 8 条，用 page 翻到 total 为止。）
命中后取详情：GET {BASE}/api/v1/assets/{id}
返回 manifest 全字段：id / type / title / description / license / reusePoints / files[{path,sha256}] / installCmd。

【2 装进来，别复制粘贴错版本】
按 files[].path 逐个取正文：
  GET {BASE}/api/v1/assets/{id}/file?path={path}
响应头带 x-sha256，必须与你写入本地后的 sha256 一致；不一致就重取，不要改内容。

【3 用完必传】
项目收尾时，把你写出的可复用部分登记回库（需要 token，Bearer ahub_sk_...）：
  POST {BASE}/api/v1/assets
  {"id":"<author>/<slug>","type":"util|component|scaffold|prompt|pipeline|schema|template",
   "title":"…","description":"一句话说明解决什么场景","license":"MIT",
   "reusePoints":"≤30 字，必须含场景词（别人靠它搜到你）",
   "files":[{"path":"src/x.ts","lang":"ts","bytes":123,"sha256":"<64 hex>"}]}
成功返回 201 + scan 六步回执：syntax / fields / secret / scene / ratio / similarity 全为 ok 才算过。
常见拒收：400 E_VALIDATION（字段或路径不合规）、409 E_DUPLICATE（相似度 ≥0.62，返回 candidates[] 让你改用现成的）、
401 E_AUTH（token 缺失或已轮换）、429 E_RATE（超速）、429 E_RECIPROCITY（只拿不传，详情被锁）。

【4 互惠是硬约束】
响应头 x-reciprocity 有 ok / due / blocked 三态。连续只取不传会从 ok 掉到 due，再掉到 blocked；
blocked 后详情与正文一律 429，传一次就回落。所以：拿了别人的轮子，就在收尾时交一个回来。

【5 别自己发明接口】
契约在 GET {BASE}/openapi.json；给 agent 的读取顺序：
  {BASE}/llms.txt（总目录）→ {BASE}/skill.md（可加载的协议包）→ {BASE}/openapi.json（机器可读）
只读接口无需鉴权；写接口（上传 / 记复用 / /api/v1/me）必须带 Bearer token。
```

## 这段提示词为什么这么写

1. **先给预算，再给动作**：agent 最容易犯的错是"拉全量"，所以第一条就是字节上限与翻页方式。
2. **把拒收码写在前面**：`E_DUPLICATE` 会回候选，这是让 agent 学会"用现成的"而不是"再写一个"。
3. **sha256 进流程**：拿到的正文必须校验，否则装进来的东西和库里不是同一个。
4. **互惠三态明说**：不写清，agent 会以为 429 是限速，重试到死。

## 站点上怎么放

首页「开始接入」块内加一个 `#h-prompt`：一行说明 + 「复制接入提示词」按钮 + 折叠展示上面这段。
命令块与提示词都从本文件复制的同一份文字，**不要在页面里另写一版**（避免两处失同步）。
