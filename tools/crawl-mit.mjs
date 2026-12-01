#!/usr/bin/env node
// 做什么：MIT 资产长任务爬虫——从 GitHub 搜 stars>500 的 MIT 项目（明显可复用的高星库），
//         抓资产形态文件（SKILL.md/AGENTS.md/CLAUDE.md/*.prompt/prompts/**/skills/**/单文件工具/package.json+README 脚手架），
//         生成合规 manifest（pending+quarantine，license=MIT）先落盘 data/crawl-mit/，
//         再 POST /api/v1/assets 收录入库（v1 语义 pending 直通 approved，前台可见）。
//         断点续爬：data/crawl-state.json 记 pool/cursor/done/failed/postedIds，中断重跑自动跳过已完成仓库。
// 依赖什么：node 内置 fetch/fs/path/crypto；复用 cli/ingest.mjs 导出的 inferType/inferReusePoints/SECRET_PATTERNS/slugOf/langOf/clip/sha256；
//         .aihub/token（`node cli/ahub.mjs token new --author crawl.mit` 生成）或环境变量 AHUB_TOKEN；
//         未认证 GitHub core 仅 60 req/h —— 故每仓库只花 1 次树请求（truncated 直接跳过不 BFS），
//         正文一律走 raw.githubusercontent.com（CDN，不计 API 配额），搜索走独立 10 req/min 配额。
// 怎么删：删除本文件 + data/crawl-state.json + data/crawl-mit/ 即清理全部痕迹；
//         已入库资产可用 `node cli/ahub.mjs` 管理端或直接删 data/ 后 seed 重置。
// 规范：docs/SPEC-v1.md §5 六步扫描 · AGENTS.md 零第三方依赖 · cli/github.mjs（ORD-011）manifest 形态
// 用法：node tools/crawl-mit.mjs [--target 100] [--pool 150] [--limit N 只处理 N 个仓库]
//       [--dry 只落盘不入库] [--publish-only 只发布已落盘未发布的候选]

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inferType, inferReusePoints, DESC_TPL, slugOf, langOf, clip, sha256, SECRET_PATTERNS } from '../cli/ingest.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA, 'crawl-state.json');
const PACK_DIR = path.join(DATA, 'crawl-mit');

const GH = (process.env.AHUB_GITHUB_BASE || 'https://api.github.com').replace(/\/+$/, '');
const RAW = (process.env.AHUB_RAW_BASE || 'https://raw.githubusercontent.com').replace(/\/+$/, '');
const BASE = (process.env.AHUB_BASE || 'http://127.0.0.1:8787').replace(/\/+$/, '');

/** 解析 CLI 参数：--key value 形式，未知 flag 当布尔 */
function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) args[key] = true;
      else { args[key] = next; i += 1; }
    } else args._.push(a);
  }
  return args;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TARGET_DEFAULT = 100;

/* ---------------- 节流与限流（搜索 10/min；core 60/h；raw 80ms 间隔） ---------------- */

let coreRemaining = Number.POSITIVE_INFINITY; // 最近一次 core 响应的 x-ratelimit-remaining
async function ghFetch(url, { accept = 'application/vnd.github+json' } = {}) {
  // 可选认证：设 AHUB_GITHUB_TOKEN（GitHub PAT）后 core 60/h → 5000/h，
  // 大池续爬不再被限流；未设置时保持匿名行为不变（零依赖，token 不落盘）。
  const headers = { accept, 'user-agent': 'ahub-crawl-mit' };
  if (process.env.AHUB_GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.AHUB_GITHUB_TOKEN}`;
  const res = await fetch(url, { headers });
  const rem = res.headers.get('x-ratelimit-remaining');
  if (rem !== null) coreRemaining = Number(rem);
  if (res.status === 403 || res.status === 429) {
    const resetSec = Number(res.headers.get('x-ratelimit-reset') || 0);
    const waitMs = resetSec > 0 ? resetSec * 1000 - Date.now() : 30 * 60 * 1000;
    throw Object.assign(new Error(`GitHub 限流 HTTP ${res.status}，reset 约在 ${Math.round(waitMs / 60000)} 分钟后`), { rateLimited: true, waitMs });
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: res.status, json, text };
}

/* ---------------- 断点状态（原子写 tmp+rename） ---------------- */

async function loadState() {
  try {
    const st = JSON.parse(await fs.readFile(STATE_FILE, 'utf8'));
    if (st && Array.isArray(st.pool)) return st;
  } catch {}
  return null;
}
async function saveState(st) {
  st.updatedAt = new Date().toISOString();
  const tmp = `${STATE_FILE}.tmp`;
  await fs.mkdir(DATA, { recursive: true });
  await fs.writeFile(tmp, JSON.stringify(st, null, 2), 'utf8');
  await fs.rename(tmp, STATE_FILE);
}

/* ---------------- 搜索池：MIT + stars>500，按 star 降序 ---------------- */

async function buildPool(poolSize) {
  const pool = [];
  const meta = {}; // repo → { desc, language }（搜索结果自带，免再花 core 请求）
  for (let page = 1; pool.length < poolSize && page <= 5; page += 1) {
    const url = `${GH}/search/repositories?q=license:mit+stars:%3E500&sort=stars&order=desc&per_page=100&page=${page}`;
    const r = await ghFetch(url);
    if (r.status !== 200 || !r.json || !Array.isArray(r.json.items)) break;
    for (const it of r.json.items) {
      // 只收 spdx 确认 MIT 的仓库（不许猜），去掉重名
      if (it.license && it.license.spdx_id === 'MIT' && !pool.includes(it.full_name)) {
        pool.push(it.full_name);
        meta[it.full_name] = { desc: it.description || '', language: it.language || '' };
      }
    }
    if (r.json.items.length < 100) break;
    await sleep(7000); // 搜索桶 10 req/min，隔 7s 稳过
  }
  return { pool: pool.slice(0, poolSize), meta };
}

/* ---------------- 资产形态筛选（口径与 cli/github.mjs pickShapes 一致，外加仓库级上限） ---------------- */

const SKILL_MAX_BYTES = 40 * 1024;
const TOOL_MAX_BYTES = 8 * 1024;
const README_MAX_BYTES = 64 * 1024;
const CAPS = { skillLike: 6, tools: 3, scaffolds: 3 };

function pickShapes(paths) {
  const skillLike = [];
  const tools = [];
  const scaffoldDirs = new Map(); // dir → {configs:[], readme:''}
  for (const p of paths) {
    const base = p.split('/').pop();
    if (/^(skill|agents|claude)\.md$/i.test(base) || /\.prompt$/i.test(base)) { skillLike.push(p); continue; }
    if (/\.md$/i.test(base) && /(^|\/)prompts\//.test(p)) { skillLike.push(p); continue; }
    if (/(^|\/)skills\//.test(p)) { skillLike.push(p); continue; }
    if (/(^|\/)(package\.json|pyproject\.toml|go\.mod)$/i.test(p)) {
      const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
      const cell = scaffoldDirs.get(dir) || { configs: [], readme: '' };
      cell.configs.push(p);
      scaffoldDirs.set(dir, cell);
      continue;
    }
    if (/\/readme\.md$/i.test(p) || /^readme\.md$/i.test(base)) {
      const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
      const cell = scaffoldDirs.get(dir) || { configs: [], readme: '' };
      if (!cell.readme) cell.readme = p;
      scaffoldDirs.set(dir, cell);
      continue;
    }
    tools.push(p);
  }
  return { skillLike: skillLike.slice(0, CAPS.skillLike), tools: tools.slice(0, CAPS.tools), scaffoldDirs };
}

/* ---------------- 正文抓取（raw CDN，不耗 API 配额）+ 私密闸门 ---------------- */

let lastRawAt = 0;
async function fetchRaw(repo, branch, p) {
  const wait = lastRawAt + 80 - Date.now();
  if (wait > 0) await sleep(wait);
  lastRawAt = Date.now();
  const url = `${RAW}/${repo}/${encodeURIComponent(branch)}/${p.split('/').map(encodeURIComponent).join('/')}`;
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'ahub-crawl-mit' } });
    if (res.status !== 200) return null;
    return await res.text();
  } catch { return null; }
}

function secretHit(text) {
  return SECRET_PATTERNS.find((s) => s.re.test(text)) || null;
}

/* ---------------- manifest 构建（公式与 cli/github.mjs buildCandidate 一致） ---------------- */

function buildCandidates({ repo, owner, name, branch, language, desc, blobs, shapes }) {
  const shaOf = new Map(blobs.map((b) => [b.path, b.sha]));
  const cache = new Map(); // path → text
  const candidates = [];
  const seenSlug = new Map();
  const slugFor = (base) => {
    const s0 = slugOf(String(base)) || 'pkg';
    const n = (seenSlug.get(s0) || 0) + 1;
    seenSlug.set(s0, n);
    return n === 1 ? s0 : `${s0}-${n}`;
  };

  const make = (paths, title, sourcePath) => {
    const content = [];
    for (const p of paths) {
      const text = cache.get(p);
      if (text) content.push({ path: p, text });
    }
    if (content.length === 0) return null;
    const files = content.map((c) => {
      const buf = Buffer.from(c.text, 'utf8');
      return { path: c.path, lang: langOf(c.path), bytes: buf.length, sha256: sha256(buf) };
    });
    const type = inferType(content);
    const pts = inferReusePoints(content, type);
    const description = clip(desc || (pts[0] ? `${pts[0]}（${DESC_TPL[type]}）` : DESC_TPL[type]), 80);
    const totalBytes = files.reduce((s, f) => s + f.bytes, 0);
    const reuse = 400 + files.length * 60;
    let regen = totalBytes * 6;
    if (regen <= reuse) regen = reuse * 3; // 小文件兜底：保证 reuse < regenerate
    return {
      manifest: {
        id: `dev.${owner.toLowerCase()}/${slugFor(title || sourcePath)}`,
        type,
        title: clip(title || sourcePath, 40),
        description,
        version: '0.1.0',
        author: `dev.${owner.toLowerCase()}`,
        files,
        dependencies: [],
        registryDeps: [],
        reusePoints: pts,
        tokenCost: { regenerate: regen, reuse },
        license: 'MIT',
        tags: [type, clip(owner.toLowerCase(), 12), clip(language || '', 12)].filter(Boolean).slice(0, 5),
        status: 'pending',
        quarantine: true,
        source: { repo, ref: branch, path: sourcePath },
      },
      content,
    };
  };

  const grab = async (p, maxBytes) => {
    if (cache.has(p) || !shaOf.has(p)) return;
    const text = await fetchRaw(repo, branch, p);
    if (text === null) return;
    const buf = Buffer.from(text, 'utf8');
    if (buf.length > maxBytes) return;
    if (secretHit(text)) return; // 公开仓库也不静默带密
    cache.set(p, text);
  };

  return (async () => {
    // 1) skill 类：单文件一个候选
    for (const p of shapes.skillLike) {
      await grab(p, SKILL_MAX_BYTES);
      const c = make([p], p.split('/').pop().replace(/\.[^.]+$/, ''), p);
      if (c) candidates.push(c);
    }
    // 2) 单文件工具：首行注释含 util/helper 才收
    for (const p of shapes.tools) {
      await grab(p, TOOL_MAX_BYTES);
      const text = cache.get(p);
      if (!text) continue;
      const first = text.split('\n').map((l) => l.trim()).find((l) => l.length > 0) || '';
      if (!(/^(\/\/|#|--)/.test(first) && /工具|util|helper/i.test(first))) { cache.delete(p); continue; }
      const c = make([p], p.split('/').pop().replace(/\.[^.]+$/, ''), p);
      if (c) candidates.push(c);
    }
    // 3) 脚手架：配置 + 同目录 README（根目录优先，最多 CAPS.scaffolds 个）
    const dirs = [...shapes.scaffoldDirs.entries()]
      .sort((a, b) => (a[0] === '' ? -1 : b[0] === '' ? 1 : a[0].split('/').length - b[0].split('/').length))
      .slice(0, CAPS.scaffolds);
    for (const [dir, cell] of dirs) {
      for (const p of cell.configs) await grab(p, TOOL_MAX_BYTES * 4);
      if (cell.readme) await grab(cell.readme, README_MAX_BYTES);
      const paths = [...cell.configs, cell.readme].filter(Boolean);
      const c = make(paths, dir ? dir.split('/').pop() : name, dir || '.');
      if (c) candidates.push(c);
    }
    return candidates;
  })();
}

/* ---------------- 入库发布（POST /api/v1/assets，409 视为已存在） ---------------- */

function readToken() {
  if (process.env.AHUB_TOKEN) return process.env.AHUB_TOKEN.trim();
  const p = path.join(ROOT, '.aihub', 'token');
  return fsSync.existsSync(p) ? fsSync.readFileSync(p, 'utf8').trim() : '';
}

async function publish(cands, token, st, repo) {
  let ok = 0, dup = 0, err = 0;
  for (const c of cands) {
    if (st.postedIds.includes(c.manifest.id)) { dup += 1; continue; }
    try {
      // schema 顶层白名单不含 quarantine/source（pack 落盘版保留溯源），POST 前剥掉；status 由 router 亲自摘除
      const m = { ...c.manifest };
      delete m.quarantine;
      delete m.source;
      const res = await fetch(`${BASE}/api/v1/assets`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ manifest: m, content: c.content }),
      });
      if (res.status === 201) { ok += 1; st.postedIds.push(c.manifest.id); st.stats.assetsPosted += 1; }
      else if (res.status === 409) { dup += 1; st.postedIds.push(c.manifest.id); st.stats.duplicates += 1; }
      else if (res.status === 401) {
        // 401 熔断：seed 重置会清空 data/tokens.json，继续跑只会空转——退出让人换新令牌
        console.error('[fatal] 401 E_AUTH：令牌失效（seed 重置会清 tokens.json）。请重跑 `node cli/ahub.mjs token new --author crawl.mit` 更新 .aihub/token，然后重启爬虫（会断点续爬）');
        process.exit(4);
      }
      else if (res.status === 429) { await sleep(60000); err += 1; } // 服务端限流：歇 60s，下一个候选继续
      else { err += 1; st.stats.errors += 1; const t = await res.text(); console.log(`  [post-err] ${c.manifest.id}: HTTP ${res.status} ${t.slice(0, 120)}`); }
    } catch (e) { err += 1; st.stats.errors += 1; console.log(`  [post-err] ${c.manifest.id}: ${e.message}`); }
    await sleep(250); // 远低于带 token 60/min 限流
  }
  if (ok + dup > 0) console.log(`  [posted] ${repo}: ok=${ok} dup=${dup} err=${err}`);
  return ok;
}

/* ---------------- 主流程 ---------------- */

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const target = Number(args.target || TARGET_DEFAULT);
  const poolSize = Number(args.pool || 150);
  const limit = Number(args.limit || 0);
  const dry = !!args.dry;
  const publishOnly = !!args['publish-only'];

  const token = readToken();
  if (!dry && !token && !publishOnly) console.log('[warn] 没有 .aihub/token / AHUB_TOKEN，本轮只落盘不入库（--dry 语义）');

  let st = await loadState();
  if (!st) {
    st = {
      target, poolSize, pool: [], poolMeta: {}, cursor: 0,
      done: [], failed: [], postedIds: [],
      stats: { assetsPosted: 0, duplicates: 0, errors: 0 },
      startedAt: new Date().toISOString(), updatedAt: '', finishedAt: '',
    };
    const built = await buildPool(poolSize);
    st.pool = built.pool;
    st.poolMeta = built.meta;
    console.log(`[pool] 搜到 ${st.pool.length} 个 MIT stars>500 仓库`);
    await saveState(st);
  }

  await fs.mkdir(PACK_DIR, { recursive: true });

  // 启动即查真实配额（/rate_limit 不计配额）：耗尽先睡到重置，避免第一个树请求就 403 退出
  try {
    const rl = await ghFetch(`${GH}/rate_limit`);
    coreRemaining = Number(rl.json && rl.json.resources && rl.json.resources.core ? rl.json.resources.core.remaining : Number.POSITIVE_INFINITY);
    if (coreRemaining < 1) {
      const resetSec = Number(rl.json && rl.json.resources && rl.json.resources.core ? rl.json.resources.core.reset : 0);
      let waitMs = resetSec > 0 ? resetSec * 1000 - Date.now() + 5000 : 20 * 60 * 1000;
      if (waitMs > 75 * 60 * 1000) waitMs = 75 * 60 * 1000;
      console.log(`[quota] core 余量 0，先歇 ${Math.round(waitMs / 60000)} 分钟再开爬（状态不受影响）`);
      await sleep(Math.max(waitMs, 0));
    }
  } catch {}

  /* --publish-only：跳过抓取，只把落盘候选发完 */
  if (publishOnly) {
    if (!token) { console.error('[error] --publish-only 需要 token'); process.exit(2); }
    const packs = (await fs.readdir(PACK_DIR)).filter((f) => f.endsWith('.json')).sort();
    for (const f of packs) {
      const pack = JSON.parse(await fs.readFile(path.join(PACK_DIR, f), 'utf8'));
      await publish(pack.candidates, token, st, pack.repo);
      await saveState(st);
    }
    st.finishedAt = new Date().toISOString();
    await saveState(st);
    console.log(`[done] publish-only 完成：累计 ${st.stats.assetsPosted} 条入库`);
    return;
  }

  /* 抓取主循环：每仓库 1 次 core 树请求，正文走 raw */
  while (st.done.length < target && st.cursor < st.pool.length) {
    if (limit > 0 && st.done.length + st.failed.length >= limit) break;
    const repo = st.pool[st.cursor];
    st.cursor += 1;
    const [owner, name] = repo.split('/');
    try {
      // core 配额预检：余量 <3 就睡到重置（/rate_limit 不计配额，拿真实 reset 时刻，无人值守跨小时续爬）
      if (coreRemaining < 3) {
        const rl = await ghFetch(`${GH}/rate_limit`);
        const resetSec = Number(rl.json && rl.json.resources && rl.json.resources.core ? rl.json.resources.core.reset : 0);
        let waitMs = resetSec > 0 ? resetSec * 1000 - Date.now() + 5000 : 11 * 60 * 1000;
        if (waitMs > 75 * 60 * 1000) waitMs = 75 * 60 * 1000;
        if (waitMs > 0) {
          console.log(`[quota] core 余量 ${coreRemaining}，歇 ${Math.round(waitMs / 60000)} 分钟至配额重置（状态已存）`);
          await saveState(st);
          await sleep(waitMs);
        }
      }
      // 仓库元数据并入树请求省调用：default_branch 用搜索结果的 fallback main；license 已在搜索阶段确认 MIT
      const tr = await ghFetch(`${GH}/repos/${repo}/git/trees/main?recursive=1`);
      if (tr.status !== 200) {
        // main 分支不存在则补一次 meta 拿 default_branch（多花 1 次 core，小概率路径）
        const meta = await ghFetch(`${GH}/repos/${repo}`);
        if (meta.status !== 200) throw new Error(`meta HTTP ${meta.status}`);
        const branch = String(meta.json.default_branch || 'main');
        const tr2 = await ghFetch(`${GH}/repos/${repo}/git/trees/${branch}?recursive=1`);
        if (tr2.status !== 200) throw new Error(`tree HTTP ${tr2.status}`);
        const rich = { desc: meta.json.description || '', language: meta.json.language || '' };
        await ingestRepo(repo, owner, name, branch, tr2.json, st, { dry: dry || !token, token, repoMeta: rich });
      } else if (tr.json.truncated === true) {
        throw new Error('tree truncated（超大仓库，跳过不 BFS）');
      } else {
        await ingestRepo(repo, owner, name, 'main', tr.json, st, { dry: dry || !token, token, repoMeta: st.poolMeta[repo] || {} });
      }
    } catch (e) {
      if (e.rateLimited) {
        st.cursor -= 1; // 该仓库没做完，下次重跑重试
        await saveState(st);
        console.log(`[quota] ${e.message} —— 状态已存，进程退出（exit 3），稍后重跑自动续爬`);
        process.exit(3);
      }
      st.failed.push({ repo, reason: String(e.message || e).slice(0, 160) });
      console.log(`[skip] ${repo}: ${String(e.message || e).slice(0, 90)}`);
      await saveState(st);
    }
  }

  st.finishedAt = st.done.length >= target || st.cursor >= st.pool.length ? new Date().toISOString() : '';
  await saveState(st);
  console.log(`\n[summary] 入库目标 ${st.done.length}/${target} · 落盘仓库 ${st.done.length} · 跳过 ${st.failed.length} · POST 成功 ${st.stats.assetsPosted}（重复 ${st.stats.duplicates}，错误 ${st.stats.errors}）`);
  console.log(`[state] ${STATE_FILE}`);
  console.log(`[packs] ${PACK_DIR}${path.sep}*.json`);
  if (st.done.length < target && st.cursor < st.pool.length) {
    console.log('[next] 未达目标：稍后重跑 node tools/crawl-mit.mjs 自动续爬（GitHub core 限流会自动等待）');
  }
}

/** 单仓库处理：形状筛选 → raw 抓正文 → 建候选 → 落盘 pack →（可选）发布 */
async function ingestRepo(repo, owner, name, branch, treeJson, st, { dry, token, repoMeta }) {
  const blobs = treeJson.tree.filter((e) => e.type === 'blob').map((e) => ({ path: e.path, sha: e.sha }));
  const shapes = pickShapes(blobs.map((b) => b.path));
  if (shapes.skillLike.length === 0 && shapes.tools.length === 0 && shapes.scaffoldDirs.size === 0) {
    throw new Error('没有资产形态文件');
  }
  const cands = await buildCandidates({
    repo, owner, name, branch, blobs, shapes,
    language: (repoMeta && repoMeta.language) || '',
    desc: (repoMeta && repoMeta.desc) || '',
  });
  if (cands.length === 0) throw new Error('候选为空（正文全被过滤）');
  // pack 落盘：manifest + 正文，供断点后补发布与人工审计
  const packFile = path.join(PACK_DIR, `${String(st.done.length + st.failed.length + 1).padStart(3, '0')}-${owner}-${name}.json`);
  await fs.writeFile(packFile, JSON.stringify({ repo, branch, candidates: cands }, null, 2), 'utf8');
  if (!dry) await publish(cands, token, st, repo);
  st.done.push({ repo, assets: cands.length, pack: path.basename(packFile) });
  console.log(`[ok ${st.done.length}/${st.target}] ${repo} assets=${cands.length} done=${st.done.length} failed=${st.failed.length}`);
  await saveState(st);
}

main().catch((e) => { console.error(`[fatal] ${e.message}`); process.exit(1); });
