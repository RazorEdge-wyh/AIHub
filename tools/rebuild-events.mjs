#!/usr/bin/env node
// 做什么：ORD-017 事件日志重放校验。--check 校验哈希链（seq 严格递增、prev_hash 接链、hash 重算相符）
//         并 fold(events) 与 db.json 的 assets / ledger.json 的 entries 做深度相等比较；
//         --fold-out <file> 把 fold 结果写盘（调试用）。文件超 20MB 打 warn: events-large。
// 依赖什么：node:fs/promises、node:path；server/store.mjs 的 eventHash/eventFile/dataDir（复用同一 hash 口径，不复制实现）
// 怎么删：删除后只是少一个对账工具，server 契约不受影响（events.jsonl 仍在写，只是没了校验入口）
// 用法：node tools/rebuild-events.mjs --check | node tools/rebuild-events.mjs --fold-out /tmp/fold.json

import fs from 'node:fs/promises';
import path from 'node:path';
import { dataDir, eventFile, eventHash, GENESIS_HASH } from '../server/store.mjs';

const args = process.argv.slice(2);
const modeCheck = args.includes('--check');
const foldOutIdx = args.indexOf('--fold-out');
const foldOut = foldOutIdx >= 0 ? args[foldOutIdx + 1] : '';
if (!modeCheck && !foldOut) {
  console.log('用法：node tools/rebuild-events.mjs --check | --fold-out <file>');
  process.exit(2);
}

/** 深度比较，返回首个差异的键路径；相等返回 null。对象逐键比，数组按索引逐元素比（payload 为逐字复制，
 *  索引序即语义序），原始值用 Object.is */
function firstDiff(a, b, p) {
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

async function main() {
  const dir = dataDir();
  const file = eventFile();
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch {
    console.log(`mismatch: 事件文件不存在 ${file}`);
    process.exit(1);
  }
  if (raw.length > 20 * 1024 * 1024) console.log('warn: events-large');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const events = [];
  for (let i = 0; i < lines.length; i += 1) {
    try {
      events.push(JSON.parse(lines[i]));
    } catch {
      console.log(`mismatch at events[line ${i + 1}] 不是合法 JSON`);
      process.exit(1);
    }
  }

  /* 1) 链校验：seq 严格递增、prev_hash 接链、hash 可重算（防篡改） */
  let prev = GENESIS_HASH;
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (Number(e.seq) !== i + 1) {
      console.log(`mismatch at events[line ${i + 1}].seq=${e.seq} 期望 ${i + 1}`);
      process.exit(1);
    }
    if (String(e.prev_hash) !== prev) {
      console.log(`mismatch at events[line ${i + 1}].prev_hash 断链`);
      process.exit(1);
    }
    const re = eventHash(prev, { seq: e.seq, t: e.t, kind: e.kind, actor: e.actor, payload: e.payload });
    if (re !== String(e.hash)) {
      console.log(`mismatch at events[line ${i + 1}].hash 重算不符（内容被篡改或口径不一致）`);
      process.exit(1);
    }
    prev = String(e.hash);
  }

  /* 2) fold：按事件重放状态（payload 携带完整后态，直接落位；genesis 只占链头不入状态） */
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

  /* 3) 对账：fold vs db.json.assets + ledger.json.entries（资产按 id、账本按 authorId 转键控对象后深度相等；
        fold 用 map 是因为 replace-by-id 不保序，数组顺序不承载状态语义） */
  const db = JSON.parse(await fs.readFile(path.join(dir, 'db.json'), 'utf8'));
  const ledgerJson = JSON.parse(await fs.readFile(path.join(dir, 'ledger.json'), 'utf8').catch(() => null)) || { entries: [] };
  const dbAssets = Object.fromEntries((db.assets || []).map((a) => [a.id, a]));
  const dbLedger = Object.fromEntries((ledgerJson.entries || []).map((e) => [e.authorId, e]));
  const diff = firstDiff(assets, dbAssets, 'assets') || firstDiff(ledger, dbLedger, 'ledger');
  if (diff) {
    console.log(`mismatch at ${diff}`);
    process.exit(1);
  }

  const stateSize = Object.keys(assets).length + Object.keys(ledger).length + reuseEvents.length;
  if (foldOut) {
    await fs.mkdir(path.dirname(path.resolve(foldOut)), { recursive: true });
    await fs.writeFile(foldOut, `${JSON.stringify({ assets: Object.values(assets), ledger: Object.values(ledger), reuseEvents }, null, 2)}\n`, 'utf8');
    console.log(`fold-out → ${foldOut} (assets=${Object.keys(assets).length} ledger=${Object.keys(ledger).length} reuseEvents=${reuseEvents.length})`);
  }
  if (modeCheck) {
    console.log(`match events=${events.length} state=${stateSize}`);
  }
}

await main();
