// 做什么：让 `node --test tests/`（目录参数）可用。Node 22 会把目录参数当入口脚本跑，
//         这里用一个子进程把本目录全部 *.test.mjs 交给 node --test，并原样透传退出码
// 依赖什么：node:child_process / node:fs / node:path（零第三方）
// 怎么删：删除后请改用 `node --test tests/*.test.mjs` 或裸 `node --test`

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const files = fs
  .readdirSync(here)
  .filter((f) => f.endsWith('.test.mjs'))
  .sort()
  .map((f) => path.join('tests', f));

if (files.length === 0) {
  console.error('[tests] 没有找到 *.test.mjs');
  process.exit(1);
}

const child = spawnSync(process.execPath, ['--test', ...files], {
  cwd: path.resolve(here, '..'),
  stdio: 'inherit',
});

if (child.error) {
  console.error(`[tests] 启动子进程失败：${child.error.message}`);
  process.exit(1);
}
process.exit(typeof child.status === 'number' ? child.status : 1);
