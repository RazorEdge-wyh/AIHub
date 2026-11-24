// 做什么：单文件正文端点——sha256 可校验、路径穿越 403、文件缺失 404、资产不存在 404
// 依赖什么：tests/helpers.mjs（临时数据目录便于删除 blob 造 404）
// 说明：x-sha256 以真实落盘字节计算，必须与 detail.files[].sha256 一致（W-05）

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { bootHub, call } from './helpers.mjs';

const ID = 'dev.nova/use-debounce-fetch';
const FILE = 'src/useDebounceFetch.ts';

let hub;

before(async () => {
  hub = await bootHub({ strict: false });
});

after(async () => {
  await hub.close();
});

test('取文件正文字节与 sha256 一致', async () => {
  const detail = await call(hub.base, `/api/v1/assets/${ID}`);
  const declared = detail.json.files.find((f) => f.path === FILE);
  assert.ok(declared, 'manifest 里应有该文件');

  const res = await call(hub.base, `/api/v1/assets/${ID}/file?path=${encodeURIComponent(FILE)}`);
  assert.equal(res.status, 200);
  assert.ok(res.raw.length > 0);
  const digest = crypto.createHash('sha256').update(res.raw, 'utf8').digest('hex');
  assert.equal(digest, declared.sha256);
  assert.equal(res.headers.get('x-sha256'), declared.sha256);
  assert.equal(res.headers.get('x-hub-bytes'), String(res.bytes));
  assert.equal(res.headers.get('x-hub-budget'), '8192');
});

test('路径穿越与越界路径一律 403', async () => {
  for (const bad of ['../db.json', '..%2Fdb.json', '/etc/passwd', 'src/../../tokens.json', 'server/index.mjs']) {
    const res = await call(hub.base, `/api/v1/assets/${ID}/file?path=${encodeURIComponent(bad)}`);
    assert.equal(res.status, 403, `path=${bad} 应 403，实际 ${res.status}`);
    assert.equal(res.json.code, 'E_FORBIDDEN');
  }
});

test('缺 path 参数 → 403', async () => {
  const res = await call(hub.base, `/api/v1/assets/${ID}/file`);
  assert.equal(res.status, 403);
  assert.equal(res.json.code, 'E_FORBIDDEN');
});

test('正文缺失 → 404', async () => {
  await fs.rm(path.join(hub.dir, 'blobs', ID, FILE));
  const res = await call(hub.base, `/api/v1/assets/${ID}/file?path=${encodeURIComponent(FILE)}`);
  assert.equal(res.status, 404);
  assert.equal(res.json.code, 'E_NOT_FOUND');
});

test('资产不存在 → 404', async () => {
  const res = await call(hub.base, '/api/v1/assets/dev.ghost/nope');
  assert.equal(res.status, 404);
  assert.equal(res.json.code, 'E_NOT_FOUND');
});
