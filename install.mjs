#!/usr/bin/env node
// 做什么：把 ahub 装成全局命令（像 npm/git）：写三种壳垫片到 ~/.aihub-bin，
//         Windows 下把该目录追加进「用户」PATH（reg.exe 直改 HKCU，不用 setx 防 1024 字符截断）。
//         只动用户级环境变量，绝不碰系统 PATH。
// 依赖什么：node 内置 fs/path/os/child_process/url；Windows 仅调系统自带 reg.exe
// 怎么删：删本文件与 %USERPROFILE%\.aihub-bin\ 整个目录；PATH 条目可在「编辑账户环境变量」手动移除 .aihub-bin
// 规范：docs/SPEC-v1.md 工具层 · AGENTS.md 零第三方依赖

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOME = path.dirname(fileURLToPath(import.meta.url)); // AIHub 仓库根（本文件必须在仓库根）
const binDir = path.join(os.homedir(), '.aihub-bin');

const entry = path.join(HOME, 'cli', 'ahub.mjs');
if (!fs.existsSync(entry)) {
  console.error(`[error] 找不到 ${entry} —— 请整个仓库一起用，不要单独拷 install.mjs`);
  process.exit(1);
}

fs.mkdirSync(binDir, { recursive: true });
// 三种壳的垫片：cmd（cmd.exe）、ps1（PowerShell）、无扩展名（POSIX sh）
fs.writeFileSync(path.join(binDir, 'ahub.cmd'), `@echo off\r\nnode "${entry}" %*\r\n`, 'utf8');
fs.writeFileSync(path.join(binDir, 'ahub.ps1'), `& node "${entry}" @args\n`, 'utf8');
fs.writeFileSync(path.join(binDir, 'ahub'), `#!/bin/sh\nexec node "${entry.replace(/\\/g, '/')}" "$@"\n`, 'utf8', { mode: 0o755 });

if (process.platform === 'win32') {
  // 读当前用户 PATH（HKCU\Environment；键不存在 = 用户 PATH 为空，属正常）
  const q = spawnSync('reg', ['query', 'HKCU\\Environment', '/v', 'Path'], { encoding: 'utf8' });
  const line = (q.stdout || '').split(/\r?\n/).find((l) => /REG_(?:EXPAND_)?SZ/i.test(l)) || '';
  const m = line.match(/REG_(?:EXPAND_)?SZ\s+(.*)$/i);
  const cur = m ? m[1].trim() : '';
  const parts = cur.split(';').filter(Boolean);
  if (parts.some((p) => p.trim().toLowerCase() === binDir.toLowerCase())) {
    console.log(`[skip] 用户 PATH 已含 ${binDir}`);
  } else {
    const next = [...parts, binDir].join(';');
    const add = spawnSync('reg', ['add', 'HKCU\\Environment', '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', next, '/f'], { encoding: 'utf8' });
    if (add.status === 0) console.log(`[path] 已追加进用户 PATH：${binDir}`);
    else console.log(`[warn] PATH 写入失败（exit ${add.status}）；请手动把 ${binDir} 加入用户 PATH`);
  }
  console.log(`[done] 垫片已写入 ${binDir}（ahub.cmd / ahub.ps1 / ahub）`);
  console.log(`[note] 已开着的终端手动刷新一次：set "PATH=%PATH%;${binDir}"（或重开终端）`);
} else {
  console.log(`[done] 垫片已写入 ${binDir}（ahub）`);
  console.log(`[note] 确保在 PATH：export PATH="${binDir}:$PATH"（写进 ~/.bashrc 或 ~/.zshrc）`);
}
console.log('[next] 任意项目里跑一次：ahub init   # 写 .aihub/config.json，之后 ahub search / install / upload 免配置');
