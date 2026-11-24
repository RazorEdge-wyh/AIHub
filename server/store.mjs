// 做什么：JSON 库读写（原子写 tmp+rename、并发写串行化）、查询、排序与索引、事件日志、读路径三模式
// 依赖什么：node:fs/promises、node:path、node:url；数据目录由 AHUB_DATA_DIR 覆盖（默认 ./data）
// 怎么删：删除后所有端点无数据源；data/ 里的 JSON 仍可被 seed 重建

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { foldState, compareFoldWithDb } from './fold.mjs';

export const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));

/** 数据目录：默认仓库根下 data/，测试用 AHUB_DATA_DIR 指向临时目录 */
export function dataDir() {
  return path.resolve(process.env.AHUB_DATA_DIR || path.join(ROOT, 'data'));
}

export function hubPaths() {
  const dir = dataDir();
  return {
    dir,
    db: path.join(dir, 'db.json'),
    ledger: path.join(dir, 'ledger.json'),
    tokens: path.join(dir, 'tokens.json'),
    receipts: path.join(dir, 'receipts.json'),
    blobs: path.join(dir, 'blobs'),
  };
}

/* ---------------- 原子写：tmp + rename，同文件写串行化 ---------------- */

const writeQueues = new Map();
let tmpSeq = 0;

async function doWrite(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  tmpSeq += 1;
  const tmp = `${file}.tmp.${process.pid}.${tmpSeq}`;
  const handle = await fs.open(tmp, 'w');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(tmp, file);
}

/** 串行化同文件的写入，避免并发写互相覆盖 */
export function writeJsonAtomic(file, value) {
  const prev = writeQueues.get(file) || Promise.resolve();
  const run = prev.then(() => doWrite(file, `${JSON.stringify(value, null, 2)}\n`));
  writeQueues.set(file, run.catch(() => {}));
  return run;
}

export async function writeTextAtomic(file, text) {
  const prev = writeQueues.get(file) || Promise.resolve();
  const run = prev.then(() => doWrite(file, text));
  writeQueues.set(file, run.catch(() => {}));
  return run;
}

export async function readJson(file, fallback) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export async function readText(file) {
  return fs.readFile(file, 'utf8');
}

/* ---------------- 库表 ---------------- */

const EMPTY_DB = { site: { name: 'AIHub', version: '1.0.0' }, authors: [], assets: [], reuseEvents: [] };

export async function loadDb() {
  const db = await readJson(hubPaths().db, null);
  if (!db) return { ...EMPTY_DB };
  return {
    site: db.site || EMPTY_DB.site,
    authors: Array.isArray(db.authors) ? db.authors : [],
    assets: Array.isArray(db.assets) ? db.assets : [],
    reuseEvents: Array.isArray(db.reuseEvents) ? db.reuseEvents : [],
  };
}

/* ---------------- ORD-019 读路径三模式（RESEARCH.md R-26：双写 → shadow-read 比对 → 切读） ----------------
 * EVENTS_MODE 三枚举（未知值保守回退 db）：
 *   db     （默认）照旧读 db.json，行为零变化；
 *   shadow 仍读 db.json 作为响应，但每次顺带 fold 事件链做比对，check=match|mismatch（mismatch 只 console.warn，
 *          绝不改变响应内容）；fold 链不可用时 check=mismatch；
 *   fold   只读 fold(events)（db.json 降级为快照：site/authors 等无事件覆盖的静态参考仍取快照值）；
 *          fold 链不可用时回退 db（保命，不让整个服务 500）。
 * 返回 { mode, check, db }：check 仅 shadow 模式有值，其余为 null。 */

/** 当前读模式：EVENTS_MODE 环境变量，非三枚举一律回退 db（最保守可回滚） */
export function eventsMode() {
  const m = String(process.env.EVENTS_MODE || 'db').trim().toLowerCase();
  return m === 'shadow' || m === 'fold' ? m : 'db';
}

/** 三模式读状态：router 的读路径一律用它替代 loadDb()，db 模式下结果与 loadDb 完全一致 */
export async function loadState() {
  const mode = eventsMode();
  const db = await loadDb();
  if (mode === 'db') return { mode, check: null, db };
  let folded = null;
  try {
    folded = await foldState();
  } catch (err) {
    console.warn(`warn: events-fold-failed ${err && err.message}`);
  }
  if (mode === 'fold') {
    if (!folded) return { mode, check: null, db }; // fold 不可用 → 回退 db 快照
    return { mode, check: null, db: { ...db, assets: folded.assets, reuseEvents: folded.reuseEvents } };
  }
  /* shadow：响应一律用 db 原读法，fold 只做比对告警 */
  if (!folded) return { mode, check: 'mismatch', db };
  const diff = compareFoldWithDb(folded, db, await loadLedger());
  const check = diff ? 'mismatch' : 'match';
  if (diff) console.warn(`warn: events-shadow-mismatch at ${diff}`); // 只告警，不改响应
  return { mode, check, db };
}

export async function saveDb(db) {
  return writeJsonAtomic(hubPaths().db, db);
}

export async function loadLedger() {
  const ledger = await readJson(hubPaths().ledger, null);
  if (ledger && Array.isArray(ledger.entries)) return ledger;
  return { entries: [], updatedAt: new Date().toISOString() };
}

export async function saveLedger(ledger) {
  const next = { ...ledger, updatedAt: new Date().toISOString() };
  await writeJsonAtomic(hubPaths().ledger, next);
  return next;
}

export async function loadTokens() {
  const tokens = await readJson(hubPaths().tokens, null);
  if (tokens && Array.isArray(tokens.tokens)) return tokens;
  return { tokens: [] };
}

export async function saveTokens(tokens) {
  return writeJsonAtomic(hubPaths().tokens, tokens);
}

/** 已核销票据 nonce 列表（只保留最近 500 个），防一次性票据重放 */
export async function loadReceipts() {
  const r = await readJson(hubPaths().receipts, null);
  if (r && Array.isArray(r.used)) return r;
  return { used: [] };
}

export async function saveReceipts(receipts) {
  const next = { used: (receipts.used || []).slice(-500), updatedAt: new Date().toISOString() };
  await writeJsonAtomic(hubPaths().receipts, next);
  return next;
}

/* ---------------- ORD-017 事件日志：append-only 哈希链（data/events.jsonl） ----------------
 * 事件形状（键序固定，hash 以此为口径）：
 *   行 = { seq, t, kind, actor, payload, prev_hash, hash }
 *   hash = sha256(prev_hash + JSON.stringify({seq,t,kind,actor,payload}))
 *   首行 prev_hash = "0".repeat(64)；seq 从 1 起严格递增；只 append 不重写。
 * 读路径不改（仍读 db.json）——本模块只做「写入留痕 + 可校验」。
 * 20MB 上限提示：warn: events-large（分段压缩留到下一单） */

export function eventFile() {
  return path.join(dataDir(), 'events.jsonl');
}

/** 事件 hash：sha256(prev_hash + JSON.stringify({seq,t,kind,actor,payload}))，键序与声明顺序一致 */
export function eventHash(prevHash, body) {
  return crypto.createHash('sha256').update(String(prevHash) + JSON.stringify(body), 'utf8').digest('hex');
}

export const GENESIS_HASH = '0'.repeat(64);

/** 读链尾（最后一行）：{ seq, hash }；文件不存在/为空 → { seq: 0, hash: GENESIS_HASH } */
export async function readEventTail() {
  try {
    const raw = await fs.readFile(eventFile(), 'utf8');
    const lines = raw.split(/\r?\n/).filter(Boolean);
    const last = lines.length ? JSON.parse(lines[lines.length - 1]) : null;
    if (last && last.seq !== undefined && last.hash) return { seq: Number(last.seq), hash: String(last.hash) };
  } catch { /* 文件不存在或半行损坏 → 视为空链（append-only 场景下只在首建时发生） */ }
  return { seq: 0, hash: GENESIS_HASH };
}

const eventQueues = new Map(); // 按事件文件串行化，避免并发 append 读到同一链尾导致断链

/** 追加一条事件（串行化；任何失败 catch 后 console.warn 返回 null，不影响 db.json 主流程） */
export function appendEvent({ kind, actor, payload }) {
  const file = eventFile();
  const prev = eventQueues.get(file) || Promise.resolve();
  const run = prev.then(async () => {
    try {
      try {
        const st = await fs.stat(file);
        if (st.size > 20 * 1024 * 1024) console.warn('warn: events-large'); // 超 20MB 提示（单子硬边界）
      } catch { /* 不存在则跳过大小检查 */ }
      const tail = await readEventTail();
      const seq = tail.seq + 1;
      const t = new Date().toISOString();
      const body = { seq, t, kind, actor, payload }; // 键序即 hash 口径，勿改
      const hash = eventHash(tail.hash, body);
      const line = JSON.stringify({ seq, t, kind, actor, payload, prev_hash: tail.hash, hash });
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.appendFile(file, `${line}\n`, 'utf8');
      return { seq, hash };
    } catch (err) {
      console.warn(`warn: events-append-failed ${err && err.message}`);
      return null;
    }
  });
  eventQueues.set(file, run.catch(() => {}));
  return run;
}

/** 取（或惰性创建）某作者的账本条目，默认 reuse=0 / uploaded=0 */
export function ledgerEntry(ledger, authorId) {
  let entry = ledger.entries.find((e) => e.authorId === authorId);
  if (!entry) {
    entry = { authorId, reuse: 0, uploaded: 0, updatedAt: new Date().toISOString() };
    ledger.entries.push(entry);
  }
  return entry;
}

export function findById(assets, id) {
  return (assets || []).find((a) => a.id === id) || null;
}

/* ---------------- 查询 ---------------- */

function hitsQuery(asset, q) {
  if (!q) return true;
  const needle = String(q).toLowerCase();
  const hay = [asset.title, asset.description, ...(asset.tags || [])].join(' ').toLowerCase();
  return hay.includes(needle);
}

function hitsType(asset, types) {
  if (!types || types.length === 0) return true;
  return types.includes(asset.type);
}

/** 生命周期筛选：旧数据无 status 或 status='live' 一律视为 approved（向后兼容） */
function hitsStatus(asset, statuses) {
  if (!statuses || statuses.length === 0) return true;
  const s = !asset.status || asset.status === 'live' ? 'approved' : asset.status;
  return statuses.includes(s);
}

function savedOf(asset) {
  const cost = asset.tokenCost || {};
  return Math.max(0, Number(cost.regenerate || 0) - Number(cost.reuse || 0));
}

const SORTERS = {
  reuse: (a, b) => (b.reuseCount || 0) - (a.reuseCount || 0),
  new: (a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')),
  saved: (a, b) => savedOf(b) * (b.reuseCount || 0) - savedOf(a) * (a.reuseCount || 0),
};

/** 过滤+排序全集（不分页）：q 匹配 title/description/tags，type 多值，status 多值（默认只回 approved），sort=reuse|new|saved */
export function listAll(assets, { q = '', type = '', sort = 'reuse', status = 'approved' } = {}) {
  const types = String(type || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const statuses = String(status || 'approved')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const matched = (assets || []).filter((a) => hitsQuery(a, q) && hitsType(a, types) && hitsStatus(a, statuses));
  const sorter = SORTERS[sort] || SORTERS.reuse;
  matched.sort((a, b) => sorter(a, b) || (a.id < b.id ? -1 : 1));
  return matched;
}

/** 搜索索引查询（旧窗口语义，供直接调用方使用；/api/v1/assets 的路由层走 ORD-014 装箱重放分页） */
export function queryAssets(assets, { q = '', type = '', sort = 'reuse', page = 1, size = 20, status = 'approved' } = {}) {
  const matched = listAll(assets, { q, type, sort, status });
  const total = matched.length;
  const safeSize = Math.min(50, Math.max(1, Number(size) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const start = (safePage - 1) * safeSize;
  return { items: matched.slice(start, start + safeSize), total, page: safePage, size: safeSize };
}

/* ---------------- ORD-010/013 索引层：/api/v1/menu 用的行构造与查询 ---------------- */

/** menu 一行文本（ORD-013 按字节口径）：`短名 · type · ↻reuse`；短名 = title 截到 ≤16 字符（超长加 …）；不放 description，完整描述走 detail */
export function menuLine(asset) {
  const reuse = Number(asset.reuseCount || 0);
  const tail = ` · ${asset.type || ''} · ↻${reuse}`;
  const chars = [...String(asset.title || asset.id || '')];
  const short = chars.length > 16 ? `${chars.slice(0, 15).join('')}…` : chars.join('');
  if (Buffer.byteLength(short + tail, 'utf8') <= 120) return short + tail;
  /* 字节兜底：极端多字节标题时逐字收短名（tail 的 type/↻ 段永远保留） */
  let s = [...short];
  while (s.length > 1 && Buffer.byteLength(`${s.join('')}…${tail}`, 'utf8') > 120) s = s.slice(0, -1);
  return `${s.join('')}…${tail}`;
}

/** menu 行集合：只含 approved（R-14 索引自证完整，deprecated/draft/pending 不进），q 过滤，reuse 降序 */
export function menuRows(assets, { q = '' } = {}) {
  return (assets || [])
    .filter((a) => hitsStatus(a, ['approved']) && hitsQuery(a, q))
    .sort((a, b) => (b.reuseCount || 0) - (a.reuseCount || 0) || (a.id < b.id ? -1 : 1))
    .map((a) => ({ id: a.id, n: menuLine(a) }));
}

/* ---------------- blob 正文 ---------------- */

/** 相对路径安全校验：禁止绝对路径、..、盘符与反斜杠 */
export function isSafeRelPath(rel) {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 160) return false;
  if (rel.startsWith('/') || rel.startsWith('\\')) return false;
  if (rel.includes('..') || rel.includes('\\') || rel.includes(':')) return false;
  return /^[A-Za-z0-9._/-]+$/.test(rel);
}

export function blobPath(assetId, rel) {
  return path.join(hubPaths().blobs, assetId, rel);
}

export async function readBlob(assetId, rel) {
  return fs.readFile(blobPath(assetId, rel), 'utf8');
}

export async function writeBlob(assetId, rel, text) {
  const target = blobPath(assetId, rel);
  const base = path.join(hubPaths().blobs, assetId);
  const resolved = path.resolve(target);
  if (!resolved.startsWith(path.resolve(base) + path.sep)) {
    throw new Error(`非法 blob 路径: ${rel}`);
  }
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await writeTextAtomic(resolved, text);
  return resolved;
}

export function assetSavedTokens(asset) {
  return savedOf(asset);
}
