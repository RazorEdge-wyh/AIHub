// 做什么：滑动窗口限流——带 token 60 次/分钟，第 61 次 429 E_RATE；匿名按 IP 120 次/分钟
// 依赖什么：tests/helpers.mjs、server/ratelimit.mjs 的 reset（只在测试里用）
// 说明：内存实现，每个测试文件一个进程，窗口天然干净

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootHub, call } from './helpers.mjs';

let hub;
let token;

before(async () => {
  hub = await bootHub({ strict: false });
  token = hub.tokenOf('dev.mocha');
  const limit = await import('../server/ratelimit.mjs');
  limit.reset();
});

after(async () => {
  await hub.close();
});

test('第 61 次带 token 请求回 429 E_RATE 且带 retry-after', async () => {
  for (let i = 1; i <= 60; i += 1) {
    const res = await call(hub.base, '/api/v1/me', { token });
    assert.equal(res.status, 200, `第 ${i} 次应放行`);
  }
  const blocked = await call(hub.base, '/api/v1/me', { token });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.json.code, 'E_RATE');
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
});

test('匿名按 IP 120 次/分钟，第 121 次 429', async () => {
  const limit = await import('../server/ratelimit.mjs');
  limit.reset();
  for (let i = 1; i <= 120; i += 1) {
    const res = await call(hub.base, '/api/v1/stats');
    assert.equal(res.status, 200, `第 ${i} 次应放行`);
  }
  const blocked = await call(hub.base, '/api/v1/stats');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.json.code, 'E_RATE');
});
