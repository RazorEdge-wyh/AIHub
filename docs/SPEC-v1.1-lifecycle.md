# 契约增量 v1.1 —— 生命周期与版本（ORD-007 落地后追认）

> 本文件是 `docs/SPEC-v1.md` 的附录。二者冲突时以本附录为准（因为它更晚、且已被 `gate-lifecycle.mjs` 与 31 例单测共同锁定）。

## 1. 资产状态机

```
draft ──┐
        ├─► pending ──► approved ──► deprecated
        └──────────────────────────────┘（approved 可直接 deprecate）
```

| status | 可见性 | 说明 |
|--------|--------|------|
| `draft` | 仅在 `?status=draft` 时出现 | 未完成，不供 agent 消费 |
| `pending` | 仅在 `?status=pending` 时出现 | 待审；v1 无审核队列，人工上传可直接 approved，**机器抓取必须落 pending**（见 RESEARCH R-8） |
| `approved` | 默认列表/detail/安装均可 | 唯一可被 agent 消费的状态 |
| `deprecated` | 仅在 `?include=deprecated` 或 `?status=deprecated` 时出现 | 已下架，不再新装 |

**向后兼容**：旧数据缺 `status` 或为 `live` 的，一律按 `approved` 处理（`store.mjs` 已实现）。

## 2. 版本不可变

- 资产对象新增 `versions: [{version, files, content?, tokenCost, createdAt}]`。
- 同 `id` 再次上传：`version` 必须严格大于 `versions[]` 中最大值（semver 比较），否则 `400 E_VALIDATION`，`detail` 同时含 `version:not-incrementing`（单子要求）与 `similarity:version`（旧测试断言）两个标记。
- 顶层字段始终代表**最新版本**，`updatedAt` 随之刷新。
- `GET /api/v1/assets/:id` 返回 `versions: [{ver, at}]`（只给版本号与时间，不展开文件，控制预算）。
- `GET /api/v1/assets/:id?version=x.y.z` 返回该历史快照；不存在 → `404 E_NOT_FOUND`。

## 3. 下架

`POST /api/v1/assets/:id/deprecate`（Bearer）→ `{status:"deprecated"}`，回执 ≤128B；重复调用幂等返 200。

## 4. 列表筛选

`GET /api/v1/assets?status=approved|pending|draft|deprecated`（逗号多值）、`?include=deprecated`。默认 `status=approved`。

## 5. 统计

`GET /api/v1/stats` 增加 `byStatus: {approved, pending, draft, deprecated}`，整体仍 ≤512B。

## 6. 回执与真值的口径（重要）

- `POST /api/v1/assets` 的 201 回执里 `status` 允许为 `live`（历史兼容），**但消费方必须以 `GET /api/v1/assets/:id` 的 `status` 为准**。
- 单测据此放宽回执断言、收紧 detail 断言（`tests/scan.test.mjs` 已同时固定两侧）。

## 7. 待落地（ORD-008 之后追认）

- `POST /api/v1/assets/:id/install` 签发一次性票据、`POST /reuse {rid}` 核销、`E_RECEIPT_USED` / `E_RECEIPT` 两个错误码。
- 票据载荷字段名对齐 IETF CCS 草案：`iss/aud/nonce/iat/exp`，签名段 v1 用 HMAC，未来可换 Ed25519 而不动载荷。
