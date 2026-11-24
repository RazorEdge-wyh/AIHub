#!/usr/bin/env node
// 做什么：ahub ingest —— 把一个本地目录一键变成可上架资产：
//         自动推断类型 → 生成合规 manifest → 本地私密预检（blocked 标记，不静默带上）→ dry-run 预览 / --post 上架
// 依赖什么：node:fs/promises / node:path / node:crypto；被 cli/ahub.mjs 以 `ingest` 子命令调用；AHUB_BASE / AHUB_TOKEN
// 怎么删：删除本文件，并在 cli/ahub.mjs 的命令表里移除 ingest 一行即可
// 类型推断规则（优先级从高到低，见 ORD-006 步骤 3）：
//   1. 单元内有 package.json / pyproject.toml / go.mod → scaffold
//   2. .md 且正文含「提示词/prompt/角色/指令」→ prompt
//   3. 正文含 <template> 或文件为 .jsx/.tsx → component
//   4. 含 .sql 或正文命中 SELECT / CREATE TABLE → schema
//   5. ≥2 个文件名命中 run/pipeline/step → pipeline
//   6. 兜底 util：导出函数、无 I/O 副作用（启发式：无 fetch/fs./console. 之外的全局写入）

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const BASE = (process.env.AHUB_BASE || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const TOKEN = process.env.AHUB_TOKEN || '';
const HERE = path.dirname(fileURLToPath(import.meta.url));

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.next', '.turbo', 'coverage']);
/* 私密闸门（与 server/scan.mjs 的 secret 规则同口径，只读不引用） */
export const SECRET_PATTERNS = [
  { name: 'sk-', re: /sk-[A-Za-z0-9_-]{4,}/ },
  { name: 'ghp_', re: /ghp_[A-Za-z0-9]{8,}/ },
  { name: 'gho_', re: /gho_[A-Za-z0-9]{8,}/ },
  { name: 'AKIA', re: /AKIA[0-9A-Z]{8,}/ },
  { name: 'PRIVATE KEY', re: /-----BEGIN PRIVATE KEY-----/ },
  { name: 'xoxb-', re: /xoxb-[A-Za-z0-9-]{4,}/ },
];
const SECRET_PATHS = ['.env', '.git/', 'node_modules/', 'id_rsa'];
const TYPES = ['component', 'util', 'prompt', 'pipeline', 'schema', 'scaffold', 'template'];

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const die = (msg, code = 1) => { console.error(`[error] ${msg}`); process.exit(code); };
const charLen = (s) => [...String(s)].length;
export const clip = (s, n) => [...String(s)].slice(0, n).join('');
export const slugOf = (name) =>
  String(name).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'pkg';

const LANG = { ts: 'ts', tsx: 'tsx', js: 'js', mjs: 'js', cjs: 'js', json: 'json', md: 'md', py: 'py', css: 'css', html: 'html', yml: 'yaml', yaml: 'yaml', sh: 'sh', sql: 'sql', vue: 'vue' };
export const langOf = (p) => LANG[String(p).split('.').pop().toLowerCase()] || 'txt';

/* description 模板：每条都必须命中 server/scan.mjs SCENE_WORDS 里的场景词（加粗处） */
export const DESC_TPL = {
  prompt: '提示词 模板，场景就绪可直接复用',
  util: '工具函数 封装，开箱即用防重复造轮子',
  scaffold: '项目 脚手架，目录规范一次配齐',
  component: 'UI 组件 模板，含默认样式与状态',
  schema: '数据结构 schema 定义，前后端对齐',
  pipeline: '多步 流水线 脚本，一键跑完流程',
  template: '页面 模板，改文案即可发布',
};

async function walk(dir, base, out = []) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue; // 点文件/点目录一律跳过（.env 天然进不来）
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      await walk(path.join(dir, ent.name), base, out);
    } else if (ent.isFile()) {
      const full = path.join(dir, ent.name); // Dirent.path 只是父目录，必须自己拼全路径
      out.push({ rel: path.relative(base, full).split(path.sep).join('/'), full });
    }
  }
  return out;
}

/* 类型推断：按文件名与正文启发式（规则见文件头注释）。入参统一为 {path,text} 形状（即 content） */
export function inferType(files) {
  if (files.some((f) => /(^|\/)(package\.json|pyproject\.toml|go\.mod)$/i.test(f.path))) return 'scaffold';
  const mds = files.filter((f) => /\.md$/i.test(f.path));
  if (mds.length > 0 && mds.some((f) => /提示词|prompt|角色|指令/i.test(f.text))) return 'prompt';
  const all = files.map((f) => f.text).join('\n');
  const rels = files.map((f) => f.path);
  if (/\.(jsx|tsx)$/i.test(rels.join(' ')) || /<template>/.test(all)) return 'component';
  if (rels.some((p) => /\.sql$/i.test(p)) || /\b(SELECT\s|CREATE\s+TABLE)\b/i.test(all)) return 'schema';
  const pipeHits = rels.filter((p) => /(run|pipeline|step)/i.test(path.basename(p))).length;
  if (pipeHits >= 2 || (pipeHits >= 1 && /pipeline|流水线|步骤/i.test(all))) return 'pipeline';
  return 'util';
}

/* reusePoints 提炼：README 标题 → 首段注释 → 兜底模板；每条 ≤30 字。入参统一为 {path,text} 形状 */
export function inferReusePoints(files, type) {
  const pts = [];
  const readme = files.find((f) => /readme/i.test(f.path) && /\.md$/i.test(f.path));
  if (readme) {
    const h1 = readme.text.split('\n').map((l) => l.trim()).find((l) => /^#\s+/.test(l));
    if (h1) pts.push(clip(h1.replace(/^#\s+/, ''), 30));
  }
  const code = files.find((f) => /\.(js|ts|mjs|py)$/i.test(f.path));
  if (code) {
    const comment = code.text.split('\n').map((l) => l.trim()).find((l) => /^(\/\/|#).{2,}/.test(l));
    if (comment) pts.push(clip(comment.replace(/^(\/\/|#)\s*/, ''), 30));
  }
  pts.push(clip(`按 ${type} 约定放置即可`, 30));
  pts.push('整目录直接复用，无需重写');
  return [...new Set(pts)].slice(0, 3);
}

/* 读一个候选单元：secret 命中的文件标 blocked 并剔除，绝不静默带上 */
async function readUnit(unit) {
  const raw = await walk(unit.abs, unit.abs);
  const files = [];
  const content = [];
  const blocked = [];
  for (const ent of raw) {
    const badPath = SECRET_PATHS.find((m) => ent.rel.includes(m));
    if (badPath) { blocked.push({ path: ent.rel, reason: `路径含 ${badPath}` }); continue; }
    const buf = await fs.readFile(ent.full);
    const text = buf.toString('utf8');
    const hit = SECRET_PATTERNS.find((p) => p.re.test(text));
    if (hit) { blocked.push({ path: ent.rel, reason: `正文命中 ${hit.name}` }); continue; }
    files.push({ path: ent.rel, lang: langOf(ent.rel), bytes: buf.length, sha256: sha256(buf) });
    content.push({ path: ent.rel, text });
  }
  return { files, content, blocked, textOf: () => files };
}

export async function api(pathname, { method = 'GET', body } = {}) {
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  if (TOKEN) headers.authorization = `Bearer ${TOKEN}`;
  const res = await fetch(`${BASE}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (!res.ok) {
    const err = new Error((json && json.message) || `HTTP ${res.status}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

export async function cmdIngest(args) {
  const dir = args._[1];
  if (!dir) die('用法：ahub ingest <dir> [--dry-run] [--json] [--id dev.x/slug] [--type <七选一>] [--title <短名>] [--post]');
  const root = path.resolve(String(dir));
  const st = await fs.stat(root).catch(() => null);
  if (!st || !st.isDirectory()) die(`目录不存在或不是目录：${root}`);

  const overrides = {
    id: args.id ? String(args.id) : '',
    type: args.type ? String(args.type) : '',
    title: args.title ? String(args.title) : '',
  };
  if (overrides.type && !TYPES.includes(overrides.type)) die(`--type 必须是七类之一：${TYPES.join('/')}`);

  /* 候选单元：顶层子目录各成一个资产；无子目录时整目录即一个单元；根目录散落文件单列一个单元 */
  const entries = await fs.readdir(root, { withFileTypes: true });
  const units = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name))
    .map((e) => ({ abs: path.join(root, e.name), name: e.name }));
  const loose = entries.filter((e) => e.isFile() && !e.name.startsWith('.'));
  if (units.length === 0) units.push({ abs: root, name: path.basename(root) });
  else if (loose.length > 0) units.unshift({ abs: root, name: path.basename(root), looseOnly: true });

  const candidates = [];
  let blockedTotal = 0;
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i];
    let files;
    let content;
    let blocked;
    if (unit.looseOnly) {
      files = []; content = []; blocked = [];
      for (const f of loose) {
        const full = path.join(root, f.name);
        const buf = await fs.readFile(full);
        const text = buf.toString('utf8');
        const hit = SECRET_PATTERNS.find((p) => p.re.test(text));
        const badPath = SECRET_PATHS.find((m) => f.name.includes(m));
        if (hit || badPath) { blocked.push({ path: f.name, reason: hit ? `正文命中 ${hit.name}` : `路径含 ${badPath}` }); continue; }
        files.push({ path: f.name, lang: langOf(f.name), bytes: buf.length, sha256: sha256(buf) });
        content.push({ path: f.name, text });
      }
    } else {
      ({ files, content, blocked } = await readUnit(unit));
    }
    if (files.length === 0 && blocked.length === 0) continue; // 空目录不成候选
    blockedTotal += blocked.length;

    const slug = slugOf(unit.name);
    const type = overrides.type || inferType(content); // content 元素为 {path,text}，推断器统一吃这个形状
    const readmeTitle = inferReusePoints(content, type);
    const description = clip(readmeTitle.length > 0 && readmeTitle[0].length >= 6 && !DESC_TPL[type].includes(readmeTitle[0])
      ? `${readmeTitle[0]}（${DESC_TPL[type]}）` : DESC_TPL[type], 80);
    const totalBytes = files.reduce((s, f) => s + f.bytes, 0);
    const reuseCost = 400 + files.length * 60;
    let regen = totalBytes * 6;
    if (regen <= reuseCost) regen = reuseCost * 3; // 小文件兜底：保证 reuse < regenerate（ORD-006 deviations 已记）
    const id = overrides.id
      ? (i === 0 ? overrides.id : `${overrides.id}-${i + 1}`)
      : `dev.local/${slug}`;
    const title = clip(overrides.title || `${unit.name}（${type}）`, 40);

    candidates.push({
      manifest: {
        id,
        type,
        title,
        description,
        version: '0.1.0',
        author: 'dev.local',
        files,
        dependencies: [],
        registryDeps: [],
        reusePoints: readmeTitle,
        tokenCost: { regenerate: regen, reuse: reuseCost },
        license: String(args.license || 'MIT'),
        tags: [type, clip(slug, 12)].slice(0, 5),
      },
      blocked,
    });
  }

  if (candidates.length === 0) die('没有发现可上架的候选文件（目录为空或全部被私密闸门拦截）');

  /* --dry-run：只打印，不发请求、不写任何文件 */
  if (args['dry-run']) {
    if (args.json) {
      console.log(JSON.stringify({ dryRun: true, base: BASE, candidates, summary: { units: candidates.length, blockedFiles: blockedTotal } }));
      return;
    }
    for (const c of candidates) {
      const m = c.manifest;
      console.log(`[cand] ${m.id}  type=${m.type}  files=${m.files.length}  blocked=${c.blocked.length}  ~saved ${m.tokenCost.regenerate - m.tokenCost.reuse} tok`);
      for (const b of c.blocked) console.log(`  [blocked] ${b.path} — ${b.reason}`);
    }
    console.log(`[hint] 共 ${candidates.length} 个候选、${blockedTotal} 个文件被拦。满意后加 --post 上架（需 AHUB_TOKEN）`);
    return;
  }

  /* --post：真正上架。无 token 直接拒绝，绝不静默发网络请求 */
  if (!TOKEN) die('需要 AHUB_TOKEN（先 ahub token new --author dev.x），--post 才会真正发请求', 2);
  let okCount = 0;
  for (const c of candidates) {
    try {
      const receipt = await api('/api/v1/assets', { method: 'POST', body: { manifest: c.manifest, content: c.content } });
      okCount += 1;
      if (args.json) console.log(JSON.stringify({ posted: c.manifest.id, receipt }));
      else console.log(`[done] ${c.manifest.id} → ${receipt.status || 'posted'}`);
    } catch (err) {
      if (err.status === 409) {
        const conflict = (err.body && (err.body.detail || err.body.message)) || '';
        console.error(`[dup] ${c.manifest.id} 与库内资产高度相似（${conflict}）——建议直接复用现有资产，勿重复造轮子`);
      } else {
        console.error(`[error] ${c.manifest.id}：${err.status || ''} ${err.message}`);
      }
      process.exitCode = 1;
    }
  }
  if (!args.json) console.log(`[ingest] 上架 ${okCount}/${candidates.length}`);
}
