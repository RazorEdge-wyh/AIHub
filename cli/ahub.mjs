#!/usr/bin/env node
// 做什么：AIHub CLI（零第三方依赖）：init / search / show / install / upload / ingest / me / stats / token new
// 依赖什么：node 内置 fetch / fs / crypto / path / url / child_process；环境变量 AHUB_BASE、AHUB_TOKEN；
//         init 子命令在项目目录写 .aihub/config.json（同目录树内后续命令自动读，env 优先）；
//         ingest 子命令在 ./ingest.mjs
// 怎么删：删除后只是少了命令行入口，HTTP 契约不受影响

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cmdIngest } from './ingest.mjs';
import { cmdIngestRepo } from './github.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');

/* ---- 接入配置发现：环境变量 > 最近 .aihub/config.json（从 cwd 向上找 10 层）> 默认值 ---- */
function findUp(rel) {
  let dir = process.cwd();
  for (let i = 0; i < 10; i += 1) {
    const p = path.join(dir, rel);
    try {
      if (fsSync.existsSync(p)) return p;
    } catch {}
    const parent = path.dirname(dir);
    if (parent === dir) return '';
    dir = parent;
  }
  return '';
}

let CONF = {};
try {
  const confPath = findUp('.aihub/config.json');
  if (confPath) CONF = JSON.parse(fsSync.readFileSync(confPath, 'utf8')) || {};
} catch {}

const BASE = (process.env.AHUB_BASE || CONF.base || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const TOKEN = process.env.AHUB_TOKEN || (() => {
  const p = findUp('.aihub/token');
  if (!p) return '';
  try { return fsSync.readFileSync(p, 'utf8').trim(); } catch { return ''; }
})();

/* ---------------- 基础工具 ---------------- */

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.next', '.turbo', 'coverage']);
const SECRET_PATTERNS = [
  { name: 'sk-', re: /sk-[A-Za-z0-9_-]{4,}/ },
  { name: 'ghp_', re: /ghp_[A-Za-z0-9]{8,}/ },
  { name: 'gho_', re: /gho_[A-Za-z0-9]{8,}/ },
  { name: 'AKIA', re: /AKIA[0-9A-Z]{8,}/ },
  { name: 'PRIVATE KEY', re: /-----BEGIN PRIVATE KEY-----/ },
  { name: 'xoxb-', re: /xoxb-[A-Za-z0-9-]{4,}/ },
];
const SECRET_PATHS = ['.env', '.git/', 'node_modules/', 'id_rsa'];

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const die = (msg, code = 1) => {
  console.error(`[error] ${msg}`);
  process.exit(code);
};

function headers(extra = {}) {
  const h = { ...extra };
  if (TOKEN) h.authorization = `Bearer ${TOKEN}`;
  return h;
}

async function api(pathname, { method = 'GET', body, raw = false } = {}) {
  const init = { method, headers: headers(body ? { 'content-type': 'application/json' } : {}) };
  if (body) init.body = JSON.stringify(body);
  const res = await fetch(`${BASE}${pathname}`, init);
  if (raw) return res;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error((json && json.message) || `HTTP ${res.status}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) args[key] = true;
      else {
        args[key] = next;
        i += 1;
      }
    } else args._.push(a);
  }
  return args;
}

const LANG = { ts: 'ts', tsx: 'tsx', js: 'js', mjs: 'js', cjs: 'js', json: 'json', md: 'md', py: 'py', css: 'css', html: 'html', yml: 'yaml', yaml: 'yaml', sh: 'sh', sql: 'sql', vue: 'vue' };
const langOf = (p) => LANG[String(p).split('.').pop().toLowerCase()] || 'txt';

/* ---------------- 命令实现 ---------------- */

async function cmdSearch(args) {
  const q = args._[1] || '';
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (args.type) params.set('type', String(args.type));
  if (args.sort) params.set('sort', String(args.sort));
  params.set('size', String(args.size || 20));
  const data = await api(`/api/v1/assets?${params.toString()}`);
  if (args.json) {
    console.log(JSON.stringify(data));
    return;
  }
  const list = data.items || data.assets || [];
  if (list.length === 0) {
    console.log(`[empty] 没有命中「${q}」的资产，可换个词或上传新资产`);
    return;
  }
  for (const item of list) console.log(`${item.id} ↻${item.reuse} ~${item.cost} tok`);
  console.log(`[list] 命中 ${data.total ?? list.length} 条，本页 ${list.length} 条`);
}

async function cmdShow(args) {
  const id = args._[1];
  if (!id) die('用法：ahub show <id>');
  const d = await api(`/api/v1/assets/${id}`);
  console.log(`${d.id}  v${d.version}  ${d.type}  ↻${d.reuseCount}`);
  console.log(d.title);
  console.log(d.description);
  for (const p of d.reusePoints || []) console.log(`- ${p}`);
  for (const f of d.files || []) console.log(`  ${f.path} (${f.bytes}B) ${String(f.sha256).slice(0, 12)}…`);
  console.log(`[install] ${d.installCmd}`);
}

async function cmdInstall(args) {
  const id = args._[1];
  const to = args.to || args['--to'] || `./${String(id || 'asset').replace(/[^\w.-]+/g, '-')}`;
  if (!id) die('用法：ahub install <id> --to <dir>');
  const detail = await api(`/api/v1/assets/${id}`);
  const files = detail.files || [];
  if (files.length === 0) die('该资产没有可安装文件');
  await fs.mkdir(to, { recursive: true });
  let written = 0;
  let bytes = 0;
  for (const f of files) {
    if (f.path.includes('..') || f.path.startsWith('/')) die(`非法路径：${f.path}`);
    const res = await api(`/api/v1/assets/${id}/file?path=${encodeURIComponent(f.path)}`, { raw: true });
    if (!res.ok) {
      const text = await res.text();
      die(`拉取失败 ${f.path}: HTTP ${res.status} ${text}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const digest = sha256(buf);
    const want = String(f.sha256 || '');
    if (want && digest !== want) die(`sha256 校验失败：${f.path}\n  本地 ${digest}\n  清单 ${want}`);
    const target = path.join(to, f.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, buf);
    written += 1;
    bytes += buf.length;
  }
  let saved = 0;
  try {
    const receipt = await api(`/api/v1/assets/${id}/reuse`, {
      method: 'POST',
      body: { projectId: process.cwd(), bytes },
    });
    saved = Number(receipt.saved || 0);
  } catch (err) {
    console.log(`[warn] 复用计数失败：${err.message}`);
    const cost = detail.tokenCost || {};
    saved = Math.max(0, Number(cost.regenerate || 0) - Number(cost.reuse || 0));
  }
  console.log(`[done] ${written} files · saved ~${saved} tok`);
}

async function walk(dir, base = dir, out = []) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const ent of entries) {
    if (ent.name.startsWith('.') && ent.name !== '.env.example') {
      if (ent.isDirectory()) continue;
    }
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      await walk(full, base, out);
    } else if (ent.isFile()) {
      const rel = path.relative(base, full).split(path.sep).join('/');
      out.push({ rel, full });
    }
  }
  return out;
}

async function cmdUpload(args) {
  const dir = args._[1];
  if (!dir) die('用法：ahub upload <dir> --id <id> --type <type> [--title <title>]');
  if (!TOKEN) die('需要 AHUB_TOKEN（先 ahub token new --author dev.x）', 2);
  const entries = await walk(dir);
  if (entries.length === 0) die(`目录为空：${dir}`);

  const files = [];
  const content = [];
  const blocked = [];
  for (const ent of entries) {
    const badPath = SECRET_PATHS.find((m) => ent.rel.includes(m));
    if (badPath) {
      blocked.push(`${ent.rel} (路径含 ${badPath})`);
      continue;
    }
    const buf = await fs.readFile(ent.full);
    const text = buf.toString('utf8');
    const hit = SECRET_PATTERNS.find((p) => p.re.test(text));
    if (hit) {
      blocked.push(`${ent.rel} (正文命中 ${hit.name})`);
      continue;
    }
    files.push({ path: ent.rel, lang: langOf(ent.rel), bytes: buf.length, sha256: sha256(buf) });
    content.push({ path: ent.rel, text });
  }
  if (blocked.length > 0) {
    for (const b of blocked) console.error(`[block] ${b}`);
    die(`本地私密闸门拦下 ${blocked.length} 个文件，请移除后重试`);
  }
  if (files.length > 40) die(`文件数 ${files.length} 超过 manifest 上限 40，请拆分资产`);

  const me = await api('/api/v1/me');
  const totalBytes = files.reduce((s, f) => s + f.bytes, 0);
  const author = me.author;
  const slug = String(dir).replace(/[\\/]+$/, '').split(/[\\/]/).pop().replace(/^\.+/, '').replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'pkg';
  const id = String(args.id || `dev.${slug}/${slug}`);
  const type = String(args.type || 'util');
  const title = String(args.title || `${slug} 复用包`);
  const readme = content.find((c) => /readme/i.test(c.path));
  const firstLine = readme
    ? (readme.text.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#')) || '')
    : '';
  const description = String(firstLine || `${title}，可直接搬运的 ${type} 资产`).slice(0, 80);
  const regenerate = Math.min(2_000_000, Math.max(1, Math.ceil(totalBytes * 3.6)));
  const reuseCost = Math.max(1, Math.ceil(totalBytes / 8));

  const manifest = {
    id,
    type,
    title: title.slice(0, 40),
    description,
    version: String(args.version || '1.0.0'),
    author,
    files,
    dependencies: [],
    registryDeps: [],
    reusePoints: ['整目录直接复用，不用重写', `按 ${type} 约定放置即可`],
    tokenCost: { regenerate, reuse: reuseCost },
    license: 'MIT',
    tags: [type, slug].filter(Boolean).slice(0, 5),
  };
  try {
    const receipt = await api('/api/v1/assets', { method: 'POST', body: { manifest, content } });
    console.log(JSON.stringify(receipt));
  } catch (err) {
    const extra = err.body && err.body.detail ? ` (${err.body.detail})` : '';
    die(`上传被拒：${err.status || ''} ${err.body && err.body.code ? err.body.code : ''} ${err.message}${extra}`);
  }
}

async function cmdMe() {
  const me = await api('/api/v1/me');
  console.log(`${me.author} score=${me.score} quota=${me.quota.limit}/min remain=${me.quota.remain}`);
  console.log(`ledger reuse=${me.ledger.reuse} uploaded=${me.ledger.uploaded} state=${me.ledger.state}`);
}

async function cmdStats() {
  const s = await api('/api/v1/stats');
  const types = Object.entries(s.types || {}).map(([k, v]) => `${k}:${v}`).join(' ');
  console.log(`assets=${s.assets} authors=${s.authors} reuse=${s.reuse} saved=${s.saved}`);
  if (types) console.log(`types ${types}`);
}

/* ---------------- init：一条命令接入（像 npm init / git init） ---------------- */

async function cmdInit(args) {
  const base = String(args.base || BASE).replace(/\/+$/, '');
  const cwd = process.cwd();
  const dir = path.join(cwd, '.aihub');
  await fs.mkdir(dir, { recursive: true });

  // 1) 探活（2s 超时）；--start 时从 AIHub 仓库后台拉起服务再复探 10s
  const probe = async (ms) => {
    try {
      const r = await fetch(`${base}/api/v1/stats`, { signal: AbortSignal.timeout(ms) });
      return r.ok;
    } catch { return false; }
  };
  let up = await probe(2000);
  if (!up && args.start) {
    const log = path.join(dir, 'server.log');
    const out = fsSync.openSync(log, 'a');
    const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.mjs')], {
      cwd: ROOT,
      detached: true,
      stdio: ['ignore', out, out],
      windowsHide: true,
    });
    child.unref();
    for (let i = 0; i < 40 && !up; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      up = await probe(1000);
    }
    console.log(`[start] 服务已后台拉起（日志 ${log}）`);
  }

  // 2) 写项目配置：同目录树内所有 ahub 命令自动读它（env 优先）
  const conf = { base, project: path.basename(cwd), createdAt: new Date().toISOString(), status: up ? 'connected' : 'offline' };
  await fs.writeFile(path.join(dir, 'config.json'), `${JSON.stringify(conf, null, 2)}\n`, 'utf8');
  console.log(`[init] ${up ? '已接入' : '离线写入'} —— ${base}`);
  console.log(`[conf] ${path.join(dir, 'config.json')}`);

  // 3) token：--token / AHUB_TOKEN 校验一次；--save-token 才落盘 .aihub/token（默认不落盘）
  const token = String(args.token || process.env.AHUB_TOKEN || '');
  if (token) {
    if (args['save-token']) await fs.writeFile(path.join(dir, 'token'), `${token}\n`, 'utf8');
    try {
      const res = await fetch(`${base}/api/v1/me`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2000) });
      const me = await res.json();
      console.log(`[token] 有效 —— 作者 ${me.author}，状态 ${me.ledger ? me.ledger.state : 'ok'}`);
    } catch {
      console.log('[warn] token 校验没过（服务未起或 token 无效），配置已照写');
    }
  } else {
    console.log('[token] 未提供；要上传时再接：ahub init --token ahub_sk_... --save-token');
  }

  // 4) 拉 agent 协议包到本地（离线可读，best effort）
  if (up) {
    try {
      const r = await fetch(`${base}/skill.md`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) await fs.writeFile(path.join(dir, 'skill.md'), await r.text(), 'utf8');
    } catch {}
  }

  console.log('[next] ahub search 防抖              # 开工前先搜');
  console.log('[next] ahub install <id> --to <dir>  # 命中就装');
  console.log('[next] ahub upload <dir> --id dev.<你>/<slug>  # 收尾传回');
  if (!up && !args.start) {
    console.log(`[hint] 服务没响应。本机可跑 ahub init --start，或直接 node ${path.join(ROOT, 'server', 'index.mjs')}`);
  }
}

async function cmdToken(args) {
  const sub = args._[1];
  if (sub !== 'new') die('用法：ahub token new --author dev.x');
  const authorId = String(args.author || '');
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(authorId)) die('--author 需形如 dev.x');
  const file = path.join(HERE, '..', 'data', 'tokens.json');
  let table = { tokens: [] };
  try {
    table = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    die(`读不到 ${file}，先跑 node server/seed.mjs`);
  }
  // ORD-008 之后表内只存 sha256(hash)，明文不可回读 → 已有作者一律"重签"（轮换）并打印新明文。
  const token = `ahub_sk_${crypto.randomBytes(12).toString('hex')}`;
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const list = table.tokens || [];
  const idx = list.findIndex((t) => t.authorId === authorId);
  if (idx >= 0) {
    list[idx] = { hash, authorId, createdAt: new Date().toISOString() };
    table.tokens = list;
    await fs.writeFile(file, `${JSON.stringify(table, null, 2)}\n`, 'utf8');
    console.log(token);
    console.log(`[rotate] ${authorId} token 已重签（旧 token 立即失效；表内只存 hash）`);
    return;
  }
  table.tokens = [...list, { hash, authorId, createdAt: new Date().toISOString() }];
  await fs.writeFile(file, `${JSON.stringify(table, null, 2)}\n`, 'utf8');
  console.log(token);
  console.log(`[new] ${authorId} token 已写入 data/tokens.json（只存 hash）`);
}

async function main() {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const cmd = args._[0];
  const table = {
    init: cmdInit,
    search: cmdSearch,
    show: cmdShow,
    install: cmdInstall,
    upload: cmdUpload,
    ingest: (args) => (args.repo ? cmdIngestRepo(args) : cmdIngest(args)), // ORD-011：--repo 走远程抓取
    me: cmdMe,
    stats: cmdStats,
    token: cmdToken,
  };
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log('用法: ahub <init|search|show|install|upload|ingest|me|stats|token new> [参数]');
    console.log('init:  ahub init [--start] [--base URL] [--token ahub_sk_... --save-token] —— 项目里一键接入，写 .aihub/config.json');
    console.log('ingest: ahub ingest <dir> [--dry-run] [--json] [--id dev.x/slug] [--type util] [--post] —— 目录一键变合规资产');
    console.log('        ahub ingest --repo owner/name [--dry-run] [--json] [--post] —— 抓公开仓库资产形态文件（pending+quarantine）');
    console.log('配置优先级: AHUB_BASE/AHUB_TOKEN 环境变量 > 最近 .aihub/config.json（向上找 10 层）> 默认值');
    console.log('环境: AHUB_BASE(默认 http://127.0.0.1:8787) AHUB_TOKEN');
    return;
  }
  const fn = table[cmd];
  if (!fn) die(`未知命令：${cmd}`);
  try {
    await fn(args);
  } catch (err) {
    die(`${err.status ? `HTTP ${err.status} ` : ''}${err.message}`);
  }
}

await main();
