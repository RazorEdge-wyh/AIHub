// 做什么：静态站点与 agent 文档可达性——7 个页面全 200、/llms.txt 200、黑名单目录 403
// 依赖什么：tests/helpers.mjs
// 说明：静态根为仓库根目录，黑名单 data|server|tests|docs|.trae|node_modules 永不暴露

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootHub, call } from './helpers.mjs';

const PAGES = ['index.html', 'market.html', 'asset.html', 'upload.html', 'leaderboard.html', 'spec.html', 'api.html'];
const DOCS = ['/llms.txt', '/spec.md', '/api.md', '/skill.md', '/schema/manifest.schema.json'];

let hub;

before(async () => {
  hub = await bootHub({ strict: false });
});

after(async () => {
  await hub.close();
});

test('7 个 html 页面全部 200 且是 text/html', async () => {
  for (const page of PAGES) {
    const res = await call(hub.base, `/${page}`);
    assert.equal(res.status, 200, `/${page} 应 200`);
    assert.match(res.headers.get('content-type'), /^text\/html/);
    assert.ok(Number(res.headers.get('content-length')) > 0);
    assert.match(res.headers.get('etag'), /^W\//);
  }
});

test('根路径回落到 index.html', async () => {
  const res = await call(hub.base, '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/html/);
});

test('/llms.txt 与 agent 文档、schema 均可取', async () => {
  for (const file of DOCS) {
    const res = await call(hub.base, file);
    assert.equal(res.status, 200, `${file} 应 200`);
    assert.ok(res.bytes > 0);
  }
});

test('黑名单目录与穿越请求一律 403', async () => {
  for (const bad of ['/data/db.json', '/server/index.mjs', '/docs/SPEC-v1.md', '/tests/helpers.mjs', '/.trae/x', '/node_modules/x']) {
    const res = await call(hub.base, bad);
    assert.equal(res.status, 403, `${bad} 应 403，实际 ${res.status}`);
  }
  const traversal = await call(hub.base, '/assets/../data/db.json');
  assert.equal(traversal.status, 403);
});

test('ETag 命中返回 304', async () => {
  const first = await call(hub.base, '/index.html');
  const etag = first.headers.get('etag');
  const res = await fetch(`${hub.base}/index.html`, { headers: { 'if-none-match': etag } });
  assert.equal(res.status, 304);
});

test('/api/v1/stats 返回全站统计', async () => {
  const res = await call(hub.base, '/api/v1/stats');
  assert.equal(res.status, 200);
  // 资产数不是契约常量：ORD-022 把 32 条精品种子合并进库后是 46；
  // 这里只断言"至少包含 14 条演示资产"，避免每次扩库都要改测试。
  assert.ok(res.json.assets >= 14, `assets=${res.json.assets}`);
  assert.ok(res.json.authors >= 7);
  assert.ok(res.json.reuse > 0);
  assert.equal(res.headers.get('x-hub-budget'), '512');
});
