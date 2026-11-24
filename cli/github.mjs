#!/usr/bin/env node
// 做什么：ahub ingest --repo —— 抓「公开」GitHub 仓库里的资产形态文件（ORD-011）：
//         SKILL.md / AGENTS.md / CLAUDE.md / *.prompt / prompts/**/*.md / skills/**/*（≤40KB）
//         / 单文件工具（*.js|ts|py|go ≤8KB 且首行注释含 工具|util|helper）/ package.json·pyproject.toml 所在目录 → scaffold
//         生成合规 manifest：status=pending + quarantine=true，license 只认 {MIT, Apache-2.0, CC-BY-4.0} 否则 NOASSERTION（不许猜）
// 依赖什么：node 内置 fetch / fs / path / crypto；cli/ingest.mjs 导出的推断与工具函数；
//         环境变量 AHUB_GITHUB_BASE（默认 https://api.github.com，离线测试的唯一入口）/ AHUB_BASE / AHUB_TOKEN
// 怎么删：删除本文件并还原 cli/ahub.mjs 里 ingest 的 --repo 分支即可
// 断点续抓：.tmp/ingest-state.json 存 {repo, ref, files:{path:{sha256}}, done:[]}（done=上次构建的完整候选）；
//         同 repo 重跑命中即整批复用，跳过树/内容抓取，输出 resumed:true, skipped:N

import fs from 'node:fs/promises';
import path from 'node:path';
import { inferType, inferReusePoints, DESC_TPL, slugOf, langOf, clip, sha256, api, SECRET_PATTERNS } from './ingest.mjs';

const GH = (process.env.AHUB_GITHUB_BASE || 'https://api.github.com').replace(/\/+$/, '');
const TOKEN = process.env.AHUB_TOKEN || '';
const BASE = (process.env.AHUB_BASE || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const STATE_FILE = path.join(process.cwd(), '.tmp', 'ingest-state.json');

/** 相邻请求 ≥80ms 的节流；单文件工具大小上限 8KB；skills 上限 40KB */
const THROTTLE_MS = 80;
const TOOL_MAX_BYTES = 8 * 1024;
const SKILL_MAX_BYTES = 40 * 1024;
/** 递归树 truncated 时的子树补抓上限 */
const MAX_SUBTREE_REQUESTS = 200;
/** license 白名单：不在内一律 NOASSERTION，不许猜 */
const LICENSE_OK = new Set(['MIT', 'Apache-2.0', 'CC-BY-4.0']);

const die = (msg, code = 1) => { console.error(`[error] ${msg}`); process.exit(code); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let requestCount = 0;
let lastAt = 0;

/* ---------------- GitHub 客户端（限流节流 + 403/429 读 reset） ---------------- */

async function ghFetch(pathname, { accept = 'application/vnd.github+json' } = {}) {
  const wait = lastAt + THROTTLE_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastAt = Date.now();
  requestCount += 1;
  const res = await fetch(`${GH}${pathname}`, { headers: { accept, 'user-agent': 'ahub-ingest' } });
  const text = await res.text();
  if (res.status === 403 || res.status === 429) {
    const resetSec = Number(res.headers.get('x-ratelimit-reset') || 0);
    const waitMs = resetSec > 0 ? resetSec * 1000 - Date.now() : Number.POSITIVE_INFINITY;
    if (waitMs <= 10000) {
      await sleep(Math.max(waitMs, 0) + 50);
      return ghFetch(pathname, { accept });
    }
    die(`GitHub 限流（HTTP ${res.status}），x-ratelimit-reset=${resetSec || '未知'}，超出等待上限，退出`, 3);
  }
  let json = null;
  if (accept.includes('json')) {
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  }
  return { status: res.status, json, text, reset: res.headers.get('x-ratelimit-reset') || '' };
}

/** 递归树 truncated 时的回退：非递归根树 + 广度优先逐子树补抓（按 path 去重，兼按 tree sha 去重省请求） */
async function fetchTreeBFS(owner, name, branch) {
  const root = await ghFetch(`/repos/${owner}/${name}/git/trees/${branch}`);
  if (root.status !== 200 || !root.json) die(`目录树获取失败：HTTP ${root.status}`, 1);
  const blobs = new Map(); // path → sha（不同目录可能有相同 tree sha，按 path 去重）
  const seenSha = new Set();
  let queue = (root.json.tree || []).map((e) => ({ path: e.path, type: e.type, sha: e.sha }));
  let budget = MAX_SUBTREE_REQUESTS;
  while (queue.length > 0 && budget > 0) {
    const ent = queue.shift();
    if (ent.type === 'blob') { blobs.set(ent.path, ent.sha); continue; }
    if (ent.type !== 'tree' || seenSha.has(ent.sha)) continue;
    seenSha.add(ent.sha);
    budget -= 1;
    const sub = await ghFetch(`/repos/${owner}/${name}/git/trees/${ent.sha}`);
    if (sub.status !== 200 || !sub.json) continue;
    for (const e of sub.json.tree || []) {
      const full = `${ent.path}/${e.path}`;
      if (e.type === 'blob') blobs.set(full, e.sha);
      else if (e.type === 'tree') queue.push({ path: full, type: 'tree', sha: e.sha });
    }
  }
  return [...blobs].map(([p, sha]) => ({ path: p, sha }));
}

/* ---------------- 资产形态筛选 ---------------- */

/** 单文件工具判定：*.js|ts|py|go，首行注释含 工具/util/helper（大小在抓取后校验 ≤8KB） */
function looksLikeTool(p, text) {
  if (!/\.(js|ts|py|go)$/i.test(p)) return false;
  const first = (text || '').split('\n').map((l) => l.trim()).find((l) => l.length > 0) || '';
  return /^(\/\/|#|--)/.test(first) && /工具|util|helper/i.test(first);
}

/** 把树 blob 清单分成三类候选源：skillLike（单文件）、tools（单文件）、scaffolds（目录聚合） */
function pickShapes(paths) {
  const skillLike = [];
  const tools = [];
  const scaffoldDirs = new Map(); // dir → {configs:[], readme:''}
  for (const p of paths) {
    const base = p.split('/').pop();
    if (/^(skill|agents|claude)\.md$/i.test(base) || /\.prompt$/i.test(base)) { skillLike.push(p); continue; }
    if (/\.md$/i.test(base) && /(^|\/)prompts\//.test(p)) { skillLike.push(p); continue; }
    if (/(^|\/)skills\//.test(p)) { skillLike.push(p); continue; }
    if (/\/(package\.json|pyproject\.toml|go\.mod)$/i.test(p) || /^(package\.json|pyproject\.toml|go\.mod)$/i.test(p)) {
      const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
      const cell = scaffoldDirs.get(dir) || { configs: [], readme: '' };
      cell.configs.push(p);
      scaffoldDirs.set(dir, cell);
      continue;
    }
    if (/\/readme\.md$/i.test(p) || /^readme\.md$/i.test(base)) {
      const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
      const cell = scaffoldDirs.get(dir) || { configs: [], readme: '' };
      cell.readme = p;
      scaffoldDirs.set(dir, cell);
      continue;
    }
    tools.push(p); // 先宽进，抓到正文后再用 looksLikeTool + 大小过滤
  }
  return { skillLike, tools, scaffoldDirs };
}

/* ---------------- 断点续抓状态 ---------------- */

async function readState() {
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf8');
    const st = JSON.parse(raw);
    return st && st.repo && st.done ? st : null;
  } catch {
    return null;
  }
}

async function writeState(repo, ref, candidates, truncatedWarning = false) {
  const files = {};
  for (const c of candidates) {
    for (const f of c.manifest.files || []) files[f.path] = { sha256: f.sha256 };
  }
  await fs.mkdir(path.dirname(STATE_FILE), { recursive: true });
  await fs.writeFile(STATE_FILE, `${JSON.stringify({ repo, ref, truncatedWarning, files, done: candidates }, null, 2)}\n`, 'utf8');
}

/* ---------------- 主命令 ---------------- */

export async function cmdIngestRepo(args) {
  const repo = String(args.repo || '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) die('用法：ahub ingest --repo owner/name [--dry-run] [--json] [--post]');
  const [owner, name] = repo.split('/');
  const jsonOut = !!args.json;

  /* --post 无 token：先拒绝再联网，绝不崩栈 */
  if (args.post && !TOKEN) die('E_AUTH 需要 token：--post 上架需设置 AHUB_TOKEN（先 ahub token new --author dev.x）', 1);

  /* 配额预检：remaining < 5 直接退出（exit 3），不许硬刷 */
  const rl = await ghFetch('/rate_limit');
  const remaining = Number(rl.json && rl.json.resources && rl.json.resources.core ? rl.json.resources.core.remaining : NaN);
  if (!(remaining >= 5)) {
    die(`GitHub API 余量不足（remaining=${Number.isNaN(remaining) ? '未知' : remaining} < 5），退出以免硬刷`, 3);
  }

  /* 断点续抓：同 repo 命中即整批复用，跳过树/内容抓取 */
  const state = await readState();
  if (state && state.repo === repo && Array.isArray(state.done) && state.done.length > 0) {
    const skipped = Object.keys(state.files || {}).length;
    if (args.post) {
      await postCandidates(state.done, jsonOut);
      return;
    }
    if (jsonOut) {
      console.log(JSON.stringify({ candidates: state.done.map(({ manifest, blocked }) => ({ manifest, blocked })), truncatedWarning: !!state.truncatedWarning, resumed: true, skipped, requests: requestCount }));
    } else {
      for (const c of state.done) console.log(`[cand] ${c.manifest.id}  type=${c.manifest.type}  files=${c.manifest.files.length}（断点续抓，跳过 ${skipped} 个文件）`);
      console.log(`[hint] resumed=true skipped=${skipped} requests=${requestCount}。--post 上架（需 AHUB_TOKEN）`);
    }
    return;
  }

  /* 仓库元数据：default_branch + license.spdx_id */
  const meta = await ghFetch(`/repos/${owner}/${name}`);
  if (meta.status === 404) die(`仓库不存在或不可访问：${repo}（HTTP 404）`, 1);
  if (meta.status !== 200 || !meta.json) die(`仓库元数据获取失败：HTTP ${meta.status}`, 1);
  const branch = String(meta.json.default_branch || 'main');
  const spdx = String((meta.json.license && meta.json.license.spdx_id) || 'NOASSERTION');
  const license = LICENSE_OK.has(spdx) ? spdx : 'NOASSERTION'; // 不许猜

  /* 文件清单：recursive 优先；truncated 或失败退回 BFS 子树补抓 */
  let truncatedWarning = false;
  let blobs = [];
  const rec = await ghFetch(`/repos/${owner}/${name}/git/trees/${branch}?recursive=1`);
  if (rec.status === 200 && rec.json && rec.json.truncated === true) {
    truncatedWarning = true;
    blobs = await fetchTreeBFS(owner, name, branch);
  } else if (rec.status === 200 && rec.json && Array.isArray(rec.json.tree)) {
    blobs = rec.json.tree.filter((e) => e.type === 'blob').map((e) => ({ path: e.path, sha: e.sha }));
  } else {
    blobs = await fetchTreeBFS(owner, name, branch);
  }

  /* 正文抓取：contents API + raw Accept 优先；失败退 download_url（树 blob 自带时）；命中私密闸门一律拦下 */
  async function fetchText(p, treeSha) {
    let text = null;
    const r = await ghFetch(`/repos/${owner}/${name}/contents/${p}?ref=${encodeURIComponent(branch)}`, { accept: 'application/vnd.github.v3.raw' });
    if (r.status === 200) text = r.text;
    else if (treeSha) {
      const b = await ghFetch(`/repos/${owner}/${name}/git/blobs/${treeSha}`);
      if (b.status === 200 && b.json && b.json.content) {
        text = Buffer.from(b.json.content, 'base64').toString('utf8');
      }
    }
    if (text === null) return null;
    const hit = SECRET_PATTERNS.find((s) => s.re.test(text));
    if (hit) {
      blockedAll.push({ path: p, reason: `正文命中 ${hit.name}` }); // 公开仓库也不静默带密
      return null;
    }
    return text;
  }

  const { skillLike, tools, scaffoldDirs } = pickShapes(blobs.map((b) => b.path));
  const shaOf = new Map(blobs.map((b) => [b.path, b.sha]));
  const candidates = [];
  const seenSlug = new Map();
  const blockedAll = [];

  function slugFor(base) {
    const s0 = slugOf(String(base).replace(/\.[^.]+$/, '')) || 'pkg';
    const n = (seenSlug.get(s0) || 0) + 1;
    seenSlug.set(s0, n);
    return n === 1 ? s0 : `${s0}-${n}`;
  }

  function buildCandidate({ paths, title, sourcePath }) {
    const content = [];
    const blocked = [];
    for (const p of paths) {
      const text = cache.get(p);
      if (text === undefined || text === null) continue;
      content.push({ path: p, text });
    }
    if (content.length === 0) return null;
    const files = content.map((c) => {
      const buf = Buffer.from(c.text, 'utf8');
      return { path: c.path, lang: langOf(c.path), bytes: buf.length, sha256: sha256(buf) };
    });
    const type = inferType(content);
    const pts = inferReusePoints(content, type);
    const description = clip(pts.length > 0 && [...pts[0]].length >= 6 && !DESC_TPL[type].includes(pts[0])
      ? `${pts[0]}（${DESC_TPL[type]}）` : DESC_TPL[type], 80);
    const totalBytes = files.reduce((s, f) => s + f.bytes, 0);
    const reuseCost = 400 + files.length * 60;
    let regen = totalBytes * 6;
    if (regen <= reuseCost) regen = reuseCost * 3; // 小文件兜底：保证 reuse < regenerate
    const slug = slugFor(title || sourcePath);
    return {
      manifest: {
        id: `dev.${owner.toLowerCase()}/${slug}`,
        type,
        title: clip(title || slug, 40),
        description,
        version: '0.1.0',
        author: `dev.${owner.toLowerCase()}`,
        files,
        dependencies: [],
        registryDeps: [],
        reusePoints: pts,
        tokenCost: { regenerate: regen, reuse: reuseCost },
        license,
        tags: [type, clip(owner.toLowerCase(), 12)].slice(0, 5),
        status: 'pending',
        quarantine: true,
        source: { repo, ref: branch, path: sourcePath },
      },
      blocked,
      content, // 正文只进断点状态与 --post 请求体，--json 输出时会剥掉保持紧凑
    };
  }

  /* 抓取缓存：path → text（先于 buildCandidate 定义，供其闭包读取） */
  const cache = new Map();
  for (const p of skillLike) {
    const text = await fetchText(p, shaOf.get(p) || '');
    if (text === null) continue;
    if (Buffer.byteLength(text, 'utf8') > SKILL_MAX_BYTES) { blockedAll.push({ path: p, reason: `超 ${SKILL_MAX_BYTES}B 上限` }); continue; }
    cache.set(p, text);
  }
  for (const p of skillLike) {
    if (!cache.has(p)) continue;
    const c = buildCandidate({ paths: [p], title: p.split('/').pop().replace(/\.[^.]+$/, ''), sourcePath: p });
    if (c) candidates.push(c);
  }

  /* 单文件工具：抓正文 → 首行注释 + ≤8KB 过滤 */
  for (const p of tools) {
    const text = await fetchText(p, shaOf.get(p) || '');
    if (text === null) continue;
    if (Buffer.byteLength(text, 'utf8') > TOOL_MAX_BYTES) continue;
    if (!looksLikeTool(p, text)) continue;
    cache.set(p, text);
    const c = buildCandidate({ paths: [p], title: p.split('/').pop().replace(/\.[^.]+$/, ''), sourcePath: p });
    if (c) candidates.push(c);
  }

  /* scaffold：配置所在目录一个候选（configs + README） */
  for (const [dir, cell] of scaffoldDirs) {
    const paths = [...cell.configs, cell.readme].filter(Boolean);
    const texts = [];
    for (const p of paths) {
      const text = await fetchText(p, shaOf.get(p) || '');
      if (text !== null) cache.set(p, text);
    }
    const c = buildCandidate({ paths, title: dir ? dir.split('/').pop() : name, sourcePath: dir || '.' });
    if (c) candidates.push(c);
  }

  if (candidates.length === 0) die('没有发现资产形态文件（SKILL.md/AGENTS.md/CLAUDE.md/*.prompt/prompts/**/skills/**/单文件工具/脚手架）', 1);

  /* 断点状态落盘（dry-run 与 --post 都写，供重跑续抓）；--json 输出剥掉 content 保持紧凑 */
  await writeState(repo, branch, candidates, truncatedWarning);
  const slim = candidates.map(({ manifest, blocked }) => ({ manifest, blocked }));

  if (args.post) {
    await postCandidates(candidates, jsonOut);
    return;
  }

  /* 输出契约：--json 只输出这一段；人类模式打印表格 */
  const result = { candidates: slim, truncatedWarning, resumed: false, skipped: 0, requests: requestCount };
  if (jsonOut) {
    console.log(JSON.stringify(result));
    return;
  }
  console.log(`[repo] ${repo}@${branch}  license=${license}  requests=${requestCount}${truncatedWarning ? '  [truncatedWarning] 清单可能不完整（已子树补抓）' : ''}`);
  for (const c of candidates) {
    const m = c.manifest;
    console.log(`[cand] ${m.id}  type=${m.type}  files=${m.files.length}  src=${m.source.path}  ~saved ${m.tokenCost.regenerate - m.tokenCost.reuse} tok`);
    for (const b of c.blocked) console.log(`  [blocked] ${b.path} — ${b.reason}`);
  }
  for (const b of blockedAll) console.log(`[blocked] ${b.path} — ${b.reason}`);
  console.log(`[hint] ${candidates.length} 个候选均为 pending+quarantine。dry-run 确认后加 --post 上架（需 AHUB_TOKEN）`);
}

/* --post：走现有上传通道（AHUB_BASE / AHUB_TOKEN 与本地 ingest 同源） */
export async function postCandidates(candidates, jsonOut = false) {
  let okCount = 0;
  for (const c of candidates) {
    try {
      const receipt = await api('/api/v1/assets', { method: 'POST', body: { manifest: c.manifest, content: c.content || [] } });
      okCount += 1;
      if (jsonOut) console.log(JSON.stringify({ posted: c.manifest.id, receipt }));
      else console.log(`[done] ${c.manifest.id} → ${receipt.status || 'posted'}`);
    } catch (err) {
      if (jsonOut) console.log(JSON.stringify({ failed: c.manifest.id, error: err.message, detail: (err.body && err.body.detail) || '' }));
      else console.error(`[error] ${c.manifest.id}：${err.status || ''} ${err.message}`);
      process.exitCode = 1;
    }
  }
  if (!jsonOut) console.log(`[ingest] 上架 ${okCount}/${candidates.length}`);
  return okCount;
}
