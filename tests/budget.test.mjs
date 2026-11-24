// 做什么：预算断言——list ≤2048B、detail ≤8192B、上传回执 ≤256B，且规范响应头齐备（W-01）
// 依赖什么：tests/helpers.mjs
// 说明：AHUB_STRICT_BUDGET=1 时超预算会抛错/500，因此断言通过即证明实现真的守预算

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootHub, call, uploadFixture } from './helpers.mjs';

let hub;

before(async () => {
  hub = await bootHub({ strict: true });
});

after(async () => {
  await hub.close();
});

function assertHubHeaders(res, budget) {
  assert.equal(res.headers.get('x-hub-spec'), 'W-01');
  assert.equal(res.headers.get('x-hub-budget'), String(budget));
  assert.equal(res.headers.get('x-hub-bytes'), String(res.bytes));
  assert.ok(['ok', 'due', 'blocked'].includes(res.headers.get('x-reciprocity')));
  assert.match(res.headers.get('x-hub-tokens-est'), /^\d+$/);
}

test('list 响应 ≤2048B 且响应头齐备', async () => {
  const res = await call(hub.base, '/api/v1/assets');
  assert.equal(res.status, 200);
  assert.ok(res.bytes <= 2048, `list 实测 ${res.bytes}B`);
  assertHubHeaders(res, 2048);
  assert.ok(Array.isArray(res.json.items));
  assert.ok(res.json.items.length >= 1);
  // 紧凑索引项字段名严格为 id/t/name/one_line/cost/reuse/ver
  for (const item of res.json.items) {
    assert.deepEqual(Object.keys(item).sort(), ['cost', 'id', 'name', 'one_line', 'reuse', 't', 'ver']);
  }
});

test('detail 响应 ≤8192B 且不含文件正文', async () => {
  const res = await call(hub.base, '/api/v1/assets/dev.nova/use-debounce-fetch');
  assert.equal(res.status, 200);
  assert.ok(res.bytes <= 8192, `detail 实测 ${res.bytes}B`);
  assertHubHeaders(res, 8192);
  assert.equal(res.json.id, 'dev.nova/use-debounce-fetch');
  assert.ok(Array.isArray(res.json.files) && res.json.files.length >= 1);
  assert.ok(res.json.files.every((f) => /^[a-f0-9]{64}$/.test(f.sha256)));
  assert.equal(res.json.content, undefined);
  assert.match(res.json.installCmd, /^ahub install /);
});

test('上传回执 ≤256B 且六步 scan 全为 ok', async () => {
  const fixture = uploadFixture({ manifest: { id: 'dev.test/budget-receipt' } });
  const res = await call(hub.base, '/api/v1/assets', {
    method: 'POST',
    token: hub.tokenOf('dev.nova'),
    body: fixture,
  });
  assert.equal(res.status, 201);
  assert.ok(res.bytes <= 256, `回执实测 ${res.bytes}B`);
  assertHubHeaders(res, 256);
  // 契约 v1.1：资产真值以 detail 为准（approved）；回执 status 允许 live 向后兼容
  assert.ok(['live', 'approved'].includes(res.json.status), `回执 status=${res.json.status}`);
  assert.deepEqual(res.json.scan, {
    syntax: 'ok',
    fields: 'ok',
    secret: 'ok',
    scene: 'ok',
    ratio: 'ok',
    similarity: 'ok',
  });
});
