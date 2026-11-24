<!-- 做什么：记录"如何造一对落在 0.45~0.62 波段的样本"（ORD-015 步骤 5，文字说明）
     依赖什么：server/similarity.mjs 的 similarityScore/assetText（只引用不改）；data/db.json 种子
     怎么删：删除后只是少一份方法说明，server 契约与 gate 不受影响（正式夹具由 tools/gate-shadow.mjs 自带）
     规范引用：docs/SIMILARITY.md v2 节（B/C 分数分布）→ server/scan.mjs SHADOW=0.45 / DUP=0.62 -->

# 如何造一对落在 0.45~0.62 波段的样本

判定口径：`similarityScore(a, b)` = `assetText`（title + description + reusePoints + tags 拼接）的字符 trigram Jaccard。波段 `[0.45, 0.62)` = 影子线以上、判重线以下。

## 步骤（确定性，无随机）

1. **选底稿**：从 `data/db.json` 任取一条 approved 资产作为"库内资产" b，取其 `assetText` 为比对基准。
2. **造变体** a：复用 b 的 `title + "（变体）"`、b 的全部 `reusePoints` 与 `tags`，只把 `description` 换成 6~80 字的**无关填充文本**（如"无关填充文本用于稀释相似度避免命中判定阈值"的截断）。填充越长分数越低，可线性调节。
3. **打分**：`similarityScore(a, b)`。以种子 `dev.nova/use-debounce-fetch` 为例：description 全保留（同义改写）≈ 0.78+（进判重区）；description 全换成 18 字填充 ≈ 0.61（波段中段）；填充再拉长即跌破 0.45。逐字增减填充即可把分数调进 `[0.45, 0.62)`。
4. **自证**：调好后必须用**实际上传的 manifest 对象**（而非构造时的中间文本）重算一次 `bestMatch(manifest, assets)`，分数仍在波段内才算数。

## 坑：探针文本 ≠ 上传对象

`tools/gate-shadow.mjs` 的夹具构造把 `reusePoints`/`tags` `slice(0, 2)` 后才放进 manifest，但探针打分用的是**全量** pts/tags——当底稿资产 pts/tags 超过 2 条时（如 dev.nova 的 3+3），探针分（0.6103）与服务端对实际上传对象的实算分（0.3986）不一致，波段标记不会触发。**造波段样本时，manifest 里承载的 pts/tags 必须与打分所用完全一致**，否则"波段由库判定"就名存实亡。

## 用途

- 影子期人工复核的回归样本（`shadowHits` 的可控来源）
- 验证 `GET /api/v1/similarity` 报告的口径与实际拦截行为一致
- gate 副本 `.tmp/gate-shadow-fixed.mjs` 用此方法现场构造夹具（等价于 tools/gate-shadow.mjs 的意图）
