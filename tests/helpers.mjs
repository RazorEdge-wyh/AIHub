// 做什么：测试公共设施——临时数据目录 + 真 HTTP 服务（node:http）+ fetch 断言辅助
// 依赖什么：node:os / node:fs/promises / server/seed.mjs / server/index.mjs
// 怎么删：删除后 tests/*.test.mjs 无法启动服务；不属于运行时依赖

import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

/** 起一个隔离数据目录 + 真服务的组合体 */
export async function bootHub({ strict = true } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aihub-test-'));
  process.env.AHUB_DATA_DIR = dir;
  process.env.AHUB_STRICT_BUDGET = strict ? '1' : '0';

  const { seedInto } = await import('../server/seed.mjs');
  await seedInto(dir);

  const { createHubServer } = await import('../server/index.mjs');
  const server = createHubServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  // ORD-008 之后 tokens.json 只存 sha256(hash)，明文不可回读。
  // 测试侧自建一份"已知明文 + 对应 hash"的 token 表（同一隔离目录），服务端按请求读盘比对。
  const authors = ['dev.nova', 'dev.linh', 'dev.mocha'];
  const plain = new Map(authors.map((a) => [a, `ahub_sk_${crypto.randomBytes(12).toString('hex')}`]));
  await fs.writeFile(
    path.join(dir, 'tokens.json'),
    JSON.stringify({ tokens: authors.map((a) => ({ hash: sha256(plain.get(a)), authorId: a, createdAt: new Date().toISOString() })) }),
    'utf8',
  );

  const tokenOf = (authorId) => {
    const t = plain.get(authorId);
    if (!t) throw new Error(`没有 ${authorId} 的 token`);
    return t;
  };

  const close = async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  };

  return { dir, base, server, tokenOf, close };
}

/** 发请求并同时拿到原始字节数（预算断言必须用真实字节） */
export async function call(base, pathname, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const raw = await res.text();
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, raw, bytes: Buffer.byteLength(raw, 'utf8'), json };
}

/** 一个能通过六步扫描的上传夹具（240 字节正文 → regenerate/bytes=3.75） */
export function uploadFixture(extra = {}) {
  const text = 'x'.repeat(240);
  const manifest = {
    id: 'dev.test/receipt-probe',
    type: 'util',
    title: '表格导出工具',
    description: '把表格导出成 csv，直接复用即可',
    version: '1.0.0',
    author: 'dev.nova',
    files: [{ path: 'src/export-table.js', lang: 'js', bytes: 240, sha256: sha256(text) }],
    dependencies: [],
    registryDeps: [],
    reusePoints: ['表格导出直接搬走'],
    tokenCost: { regenerate: 900, reuse: 30 },
    license: 'MIT',
    tags: ['表格', '导出'],
    ...(extra.manifest || {}),
  };
  const content = extra.content || [{ path: 'src/export-table.js', text }];
  return { manifest, content };
}

/** 场景+字段都合法的上传体，正文由调用方给（用于 scan 各步用例） */
export function scanFixture(patch = {}) {
  const base = uploadFixture();
  const { __content, ...manifestPatch } = patch;
  return {
    manifest: { ...base.manifest, ...manifestPatch },
    content: __content || base.content,
  };
}
