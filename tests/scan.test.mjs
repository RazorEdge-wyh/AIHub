// 做什么：六步扫描各一例（syntax / fields / secret / scene / ratio / similarity 正常通过）
// 依赖什么：tests/helpers.mjs
// 说明：全部走真 HTTP POST /api/v1/assets，任一步失败即停的语义由请求体逐条验证

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootHub, call, scanFixture } from './helpers.mjs';

let hub;
let token;

before(async () => {
  hub = await bootHub({ strict: true });
  token = hub.tokenOf('dev.nova');
});

after(async () => {
  await hub.close();
});

test('第1步 syntax：files[].path 含 .. 直接 400', async () => {
  const body = scanFixture({
    id: 'dev.test/scan-syntax',
    files: [{ path: '../escape.js', lang: 'js', bytes: 10, sha256: 'a'.repeat(64) }],
  });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'E_VALIDATION');
  assert.match(res.json.detail, /files\[\]\.path|\.\./);
});

test('第1步 syntax：绝对路径同样 400', async () => {
  const body = scanFixture({
    id: 'dev.test/scan-abs',
    files: [{ path: '/etc/crontab', lang: 'txt', bytes: 10, sha256: 'b'.repeat(64) }],
  });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'E_VALIDATION');
});

test('第2步 fields：缺 license 必填字段 400 且 detail 指出字段', async () => {
  const body = scanFixture({ id: 'dev.test/scan-fields', license: undefined });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'E_VALIDATION');
  assert.match(res.json.detail, /license/);
});

test('第2步 fields：reusePoints 超 30 字 400', async () => {
  const body = scanFixture({ id: 'dev.test/scan-fields-2', reusePoints: ['这一条复用点故意写得非常非常长超过三十个字的限制值需要再长一点点才行'] });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body });
  assert.equal(res.status, 400);
  assert.match(res.json.detail, /reusePoints/);
});

test('第3步 secret：正文含 sk-xxxx 必须 400 且 detail 以 secret: 开头', async () => {
  const body = scanFixture({
    id: 'dev.test/scan-secret',
    __content: [{ path: 'src/export-table.js', text: `const key = "sk-live-abcdef123456";\n${'x'.repeat(200)}` }],
  });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'E_VALIDATION');
  assert.ok(res.json.detail.startsWith('secret:'), `detail=${res.json.detail}`);
  assert.match(res.json.detail, /export-table\.js$/);
});

test('第3步 secret：私密路径 .env 被拦', async () => {
  const text = 'KEY=value\n';
  const body = scanFixture({
    id: 'dev.test/scan-secret-path',
    files: [{ path: '.env', lang: 'txt', bytes: text.length, sha256: 'c'.repeat(64) }],
    __content: [{ path: '.env', text }],
  });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'E_VALIDATION');
  assert.equal(res.json.detail, 'secret:.env');
});

test('第4步 scene：无场景词 400', async () => {
  const body = scanFixture({ id: 'dev.test/scan-scene', title: 'qqq', description: 'mmmmmm', tags: [] });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'E_VALIDATION');
  assert.match(res.json.detail, /^scene:/);
});

test('第5步 ratio：regenerate/bytes 不足 3 倍 400', async () => {
  const body = scanFixture({ id: 'dev.test/scan-ratio', tokenCost: { regenerate: 100, reuse: 30 } });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'E_VALIDATION');
  assert.match(res.json.detail, /^ratio/);
});

test('六步全过：201 approved 且 scan 六键均为 ok', async () => {
  const body = scanFixture({ id: 'dev.test/scan-pass' });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body });
  assert.equal(res.status, 201);
  assert.ok(['live', 'approved'].includes(res.json.status), `回执 status=${res.json.status}`);
  assert.deepEqual(Object.keys(res.json.scan), ['syntax', 'fields', 'secret', 'scene', 'ratio', 'similarity']);
  assert.ok(Object.values(res.json.scan).every((v) => v === 'ok'));
  // 落库可读
  const detail = await call(hub.base, '/api/v1/assets/dev.test/scan-pass');
  assert.equal(detail.status, 200);
  assert.equal(detail.json.version, '1.0.0');
  // 契约 v1.1：落库状态必须是 approved
  assert.equal(detail.json.status, 'approved');
});
