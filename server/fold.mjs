// 做什么：ORD-019 fold(events) —— 读 events.jsonl → 链校验 → 按事件重放状态（assets/ledger/reuseEvents）。
//         供 store.loadState 的 shadow/fold 读模式使用；口径与 tools/rebuild-events.mjs 一致
//         （rebuild-events 在 tools/** 禁改区无法改造成共用 import，故 fold 在此独立成库，
//          hash/键序口径一律引用 store.mjs 的 eventHash/GENESIS_HASH，不复制实现）。
// 依赖什么：node:fs/promises；server/store.mjs 的 eventFile/GENESIS_HASH/eventHash
// 怎么删：删除后 store.loadState 的 shadow/fold 模式不可用（EVENTS_MODE 会被判定为坏模式自动回退 db），
//         事件链与双写本身不受影响；tools/rebuild-events.mjs 仍是独立对账入口。
// 规范：docs/RESEARCH.md R-26（双写 → shadow-read 比对 → 切读）；docs/orders/ORD-019.md 步骤 2

import fs from 'node:fs/promises';
import { eventFile, GENESIS_HASH, eventHash } from './store.mjs';

/** 读事件文件并校验哈希链：seq 严格递增、prev_hash 接链、hash 可重算（防篡改）。
 *  任何异常抛 Error（message 带 mismatch 定位），由调用方决定降级策略 */
export async function readEventChain() {
  const file = eventFile();
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch {
    throw new Error(`mismatch: 事件文件不存在 ${file}`);
  }
  if (raw.length > 20 * 1024 * 1024) console.warn('warn: events-large'); // 与 store.appendEvent 同口径
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const events = [];
  for (let i = 0; i < lines.length; i += 1) {
    let e;
    try {
      e = JSON.parse(lines[i]);
    } catch {
      throw new Error(`mismatch at events[line ${i + 1}] 不是合法 JSON`);
    }
    events.push(e);
  }
  let prev = GENESIS_HASH;
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (Number(e.seq) !== i + 1) throw new Error(`mismatch at events[line ${i + 1}].seq=${e.seq} 期望 ${i + 1}`);
    if (String(e.prev_hash) !== prev) throw new Error(`mismatch at events[line ${i + 1}].prev_hash 断链`);
    const re = eventHash(prev, { seq: e.seq, t: e.t, kind: e.kind, actor: e.actor, payload: e.payload });
    if (re !== String(e.hash)) throw new Error(`mismatch at events[line ${i + 1}].hash 重算不符`);
    prev = String(e.hash);
  }
  return events;
}

/** 按事件重放状态（payload 携带完整后态，直接落位；genesis 只占链头不入状态）。
 *  assets/ledger 用键控 map（replace-by-id 不保序，数组顺序不承载状态语义） */
export function foldEvents(events) {
  const assets = {};
  const ledger = {};
  const reuseEvents = [];
  for (const e of events) {
    const p = e.payload || {};
    if (e.kind === 'genesis') continue;
    if (e.kind === 'asset.upload' && p.asset) {
      assets[p.asset.id] = p.asset;
      if (p.ledgerEntry) ledger[p.ledgerEntry.authorId] = p.ledgerEntry;
    } else if (e.kind === 'asset.deprecate' && p.asset) {
      assets[p.asset.id] = p.asset;
    } else if (e.kind === 'reuse' && p.asset) {
      assets[p.asset.id] = p.asset;
      if (p.event) reuseEvents.push(p.event);
      if (p.ledgerEntry) ledger[p.ledgerEntry.authorId] = p.ledgerEntry;
    } else if (e.kind === 'upload.ledger' && p.entry) {
      ledger[p.entry.authorId] = p.entry;
    }
  }
  return { assets, ledger, reuseEvents };
}

/** 读链 + fold 一步到位，返回数组形状（assets/ledger 转数组，首插序 = 事件序，与 db.assets 序一致）。
 *  reuseEvents 与 db 写路径 slice(-500) 口径对齐，否则 shadow 比对在事件超过 500 条后必然假阳性 */
export async function foldState() {
  const events = await readEventChain();
  const { assets, ledger, reuseEvents } = foldEvents(events);
  return {
    assets: Object.values(assets),
    ledger: Object.values(ledger),
    reuseEvents: reuseEvents.slice(-500),
    eventCount: events.length,
  };
}

/** 深度比较，返回首个差异的键路径；相等返回 null。对象逐键比，数组按索引逐元素比（payload 为逐字复制，
 *  索引序即语义序），原始值用 Object.is —— 与 tools/rebuild-events.mjs 的 firstDiff 同口径 */
export function firstDiff(a, b, p) {
  if (a === b) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    return Object.is(a, b) ? null : p;
  }
  const aArr = Array.isArray(a);
  const bArr = Array.isArray(b);
  if (aArr !== bArr) return p;
  if (aArr) {
    if (a.length !== b.length) return `${p}(len ${a.length}!=${b.length})`;
    for (let i = 0; i < a.length; i += 1) {
      const d = firstDiff(a[i], b[i], `${p}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (!(k in a) || !(k in b)) return `${p}.${k}`;
    const d = firstDiff(a[k], b[k], `${p}.${k}`);
    if (d) return d;
  }
  return null;
}

/** shadow 比对：fold 结果 vs db.json（资产按 id、账本按 authorId 键控后深比）+ reuseEvents 按索引深比。
 *  返回首个差异路径（null = match）。口径与 tools/rebuild-events.mjs --check 的对账一致 */
export function compareFoldWithDb(folded, db, ledgerJson) {
  const dbAssets = Object.fromEntries((db.assets || []).map((a) => [a.id, a]));
  const dbLedger = Object.fromEntries(((ledgerJson && ledgerJson.entries) || []).map((e) => [e.authorId, e]));
  const foldAssets = Object.fromEntries((folded.assets || []).map((a) => [a.id, a]));
  const foldLedger = Object.fromEntries((folded.ledger || []).map((e) => [e.authorId, e]));
  return firstDiff(foldAssets, dbAssets, 'assets')
    || firstDiff(foldLedger, dbLedger, 'ledger')
    || firstDiff(folded.reuseEvents || [], (db.reuseEvents || []).slice(-500), 'reuseEvents');
}
