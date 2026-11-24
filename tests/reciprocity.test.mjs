// 做什么：互惠账本状态机 ok → due → blocked，blocked 时 detail/file 回 429 E_RECIPROCITY，上传后回落
// 依赖什么：tests/helpers.mjs
// 常量：GRACE=3、DUE_WINDOW=5、每上传一次额度 +10（W-04）

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootHub, call, uploadFixture } from './helpers.mjs';

const ASSET = 'dev.frost/markdown-table-of-content';

let hub;
let token;

before(async () => {
  hub = await bootHub({ strict: false });
  token = hub.tokenOf('dev.linh');
});

after(async () => {
  await hub.close();
});

async function reuse(times) {
  let last = null;
  for (let i = 0; i < times; i += 1) {
    last = await call(hub.base, `/api/v1/assets/${ASSET}/reuse`, {
      method: 'POST',
      token,
      body: { projectId: 'tests/reciprocity', bytes: 128 },
    });
    assert.equal(last.status, 200);
  }
  return last;
}

test('连续复用把账本从 ok 推到 due 再到 blocked，上传一次后回落', async () => {
  /* 初始 ok */
  const first = await reuse(1);
  assert.equal(first.json.ledger.state, 'ok');

  /* 复用 4 次：0*10+3=3 额度耗尽 → due */
  await reuse(3);
  const dueDetail = await call(hub.base, `/api/v1/assets/${ASSET}`, { token });
  assert.equal(dueDetail.status, 200);
  assert.equal(dueDetail.headers.get('x-reciprocity'), 'due');
  assert.equal(dueDetail.json.rg, 'due');

  /* 继续到 9 次：9 > 0*10 + 3 + 5 → blocked */
  await reuse(5);
  const me = await call(hub.base, '/api/v1/me', { token });
  assert.equal(me.json.ledger.reuse, 9);
  assert.equal(me.json.ledger.state, 'blocked');

  const blockedDetail = await call(hub.base, `/api/v1/assets/${ASSET}`, { token });
  assert.equal(blockedDetail.status, 429);
  assert.equal(blockedDetail.json.code, 'E_RECIPROCITY');
  assert.equal(blockedDetail.headers.get('x-reciprocity'), 'blocked');

  const blockedFile = await call(hub.base, `/api/v1/assets/${ASSET}/file?path=toc.js`, { token });
  assert.equal(blockedFile.status, 429);
  assert.equal(blockedFile.json.code, 'E_RECIPROCITY');

  /* list 仍可用，但只回索引字段 */
  const blockedList = await call(hub.base, '/api/v1/assets?full=1', { token });
  assert.equal(blockedList.status, 200);
  const item = blockedList.json.items[0];
  assert.deepEqual(Object.keys(item).sort(), ['cost', 'id', 'name', 'one_line', 'reuse', 't', 'ver']);

  /* 上传一次 → uploaded=1，额度 +10，状态回 ok */
  const fixture = uploadFixture({ manifest: { id: 'dev.test/reciprocity-restore' } });
  const up = await call(hub.base, '/api/v1/assets', { method: 'POST', token, body: fixture });
  assert.equal(up.status, 201);

  const afterUpload = await call(hub.base, `/api/v1/assets/${ASSET}`, { token });
  assert.equal(afterUpload.status, 200);
  assert.equal(afterUpload.headers.get('x-reciprocity'), 'ok');
  assert.equal(afterUpload.json.rg, undefined);

  const meAfter = await call(hub.base, '/api/v1/me', { token });
  assert.equal(meAfter.json.ledger.uploaded, 1);
  assert.equal(meAfter.json.ledger.state, 'ok');
  assert.equal(meAfter.json.score, 90);
});

test('无 token 拍 detail 仍可读（可选鉴权）', async () => {
  const res = await call(hub.base, `/api/v1/assets/${ASSET}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-reciprocity'), 'ok');
});

test('无 token 上传 → 401 E_AUTH', async () => {
  const fixture = uploadFixture({ manifest: { id: 'dev.test/no-token' } });
  const res = await call(hub.base, '/api/v1/assets', { method: 'POST', body: fixture });
  assert.equal(res.status, 401);
  assert.equal(res.json.code, 'E_AUTH');
});
