// 做什么：去重优先（W-06）——上传与库内资产高度相似的 manifest 必须 409 E_DUPLICATE 并回候选 id
// 依赖什么：tests/helpers.mjs
// 说明：相似度 = title+description+reusePoints+tags 拼接文本的 trigram Jaccard，阈值 0.62

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootHub, call, sha256 } from './helpers.mjs';

let hub;

before(async () => {
  hub = await bootHub({ strict: false });
});

after(async () => {
  await hub.close();
});

async function copyOfExisting(id, newId) {
  const detail = await call(hub.base, `/api/v1/assets/${id}`);
  assert.equal(detail.status, 200);
  const text = 'x'.repeat(240);
  return {
    manifest: {
      id: newId,
      type: detail.json.type,
      title: detail.json.title,
      description: detail.json.description,
      version: '1.0.0',
      author: 'dev.nova',
      files: [{ path: 'src/copy.js', lang: 'js', bytes: 240, sha256: sha256(text) }],
      dependencies: [],
      registryDeps: [],
      reusePoints: detail.json.reusePoints,
      tokenCost: { regenerate: 900, reuse: 30 },
      license: 'MIT',
      tags: detail.json.tags,
    },
    content: [{ path: 'src/copy.js', text }],
  };
}

test('相似 manifest 上传得 409 E_DUPLICATE 并回候选 id', async () => {
  const body = await copyOfExisting('dev.nova/use-debounce-fetch', 'dev.test/debounce-copy');
  const res = await call(hub.base, '/api/v1/assets', {
    method: 'POST',
    token: hub.tokenOf('dev.nova'),
    body,
  });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, 'E_DUPLICATE');
  assert.equal(res.json.detail, 'dev.nova/use-debounce-fetch');
});

test('同 id 重新上传但版本未递增 → 400 且 detail 指出版本', async () => {
  const body = await copyOfExisting('dev.frost/markdown-table-of-content', 'dev.frost/markdown-table-of-content');
  const res = await call(hub.base, '/api/v1/assets', {
    method: 'POST',
    token: hub.tokenOf('dev.nova'),
    body,
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'E_VALIDATION');
  assert.match(res.json.detail, /similarity:version/);
});

test('差异化 manifest 不被误杀（201 approved）', async () => {
  const text = 'y'.repeat(300);
  const body = {
    manifest: {
      id: 'dev.test/pdf-merge-cli',
      type: 'pipeline',
      title: 'PDF 合并批处理流水线',
      description: '批量合并多份 pdf 并生成目录索引',
      version: '1.0.0',
      author: 'dev.nova',
      files: [{ path: 'lib/merge_pdf.js', lang: 'js', bytes: 300, sha256: sha256(text) }],
      dependencies: [],
      registryDeps: [],
      reusePoints: ['pdf 批量合并一行命令跑完'],
      tokenCost: { regenerate: 1200, reuse: 60 },
      license: 'MIT',
      tags: ['pdf', '合并'],
    },
    content: [{ path: 'lib/merge_pdf.js', text }],
  };
  const res = await call(hub.base, '/api/v1/assets', {
    method: 'POST',
    token: hub.tokenOf('dev.nova'),
    body,
  });
  assert.equal(res.status, 201);
  assert.ok(['live', 'approved'].includes(res.json.status), `回执 status=${res.json.status}`);
});
