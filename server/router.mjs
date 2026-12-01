// 做什么：路由分发（/api/v1/* 契约端点 + 静态兜底）
// 依赖什么：server/ 下的 store / auth / ratelimit / budget / scan / static
// 怎么删：删除后 index.mjs 无处理器；端点契约见 docs/SPEC-v1.md §4

import crypto from 'node:crypto';
import { BUDGETS, sendJson, sendError, sendRaw, savedTokens } from './budget.mjs';
import { identify } from './auth.mjs';
import { ledgerState, applyReuse, applyUpload, contributionScore, signReceipt, verifyReceipt, receiptExpired, RECEIPT_TTL } from './auth.mjs';
import { ledgerEntry } from './store.mjs';
import * as store from './store.mjs';
import * as limit from './ratelimit.mjs';
import { runScan, similarityMode, DUP_THRESHOLD, WARN_THRESHOLD, SHADOW_THRESHOLD } from './scan.mjs';
import { serveStatic } from './static.mjs';

const MAX_BODY = 2 * 1024 * 1024;
/** ORD-010 menu 端点预算（字节）；budget.mjs 禁改，故用字面值（同 install 票据 160 的先例） */
const MENU_BUDGET = 4096;

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function byteLen(text) {
  return Buffer.byteLength(text, 'utf8');
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) {
      const err = new Error('body too large');
      err.code = 'E_VALIDATION';
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** 紧凑索引项：id/t/name/one_line/cost/reuse/ver（W-01） */
export function compactItem(asset) {
  return {
    id: asset.id,
    t: asset.type,
    name: asset.title,
    one_line: asset.description,
    cost: Number((asset.tokenCost && asset.tokenCost.reuse) || 0),
    reuse: Number(asset.reuseCount || 0),
    ver: asset.version,
  };
}

/** ?full=1 的长键名索引项 */
export function fullItem(asset) {
  return {
    id: asset.id,
    type: asset.type,
    title: asset.title,
    description: asset.description,
    reusePoints: asset.reusePoints || [],
    tokenCost: asset.tokenCost || {},
    reuseCount: Number(asset.reuseCount || 0),
    version: asset.version,
    author: asset.author,
    tags: asset.tags || [],
  };
}

/** 按字节预算装箱列表，保证响应天然不超预算；至少保留 1 项 */
function packList(items, budget, meta) {
  const packed = [];
  for (const item of items) {
    const candidate = [...packed, item];
    const body = { ...meta, n: candidate.length, items: candidate };
    if (byteLen(JSON.stringify(body)) > budget && packed.length > 0) break;
    packed.push(item);
  }
  return { ...meta, n: packed.length, items: packed };
}

/** detail：manifest 全字段 + reuseCount + files[].sha256 + installCmd，不含正文；
 *  versionData 传 versions[] 里的历史快照时返回该版本内容（?version=），否则返回最新 */
export function detailOf(asset, reciprocity = 'ok', versionData = null) {
  const v = versionData;
  const detail = {
    id: asset.id,
    type: asset.type,
    title: asset.title,
    description: asset.description,
    version: v ? v.version : asset.version,
    author: asset.author,
    files: (v ? v.files || [] : asset.files || []).map((f) => ({ path: f.path, lang: f.lang, bytes: f.bytes, sha256: f.sha256 })),
    dependencies: asset.dependencies || [],
    registryDeps: asset.registryDeps || [],
    reusePoints: asset.reusePoints || [],
    tokenCost: v ? v.tokenCost || {} : asset.tokenCost || {},
    license: asset.license,
    tags: asset.tags || [],
    reuseCount: Number(asset.reuseCount || 0),
    status: !asset.status || asset.status === 'live' ? 'approved' : asset.status,
    versions: (asset.versions || []).map((x) => ({ ver: x.version, at: x.createdAt })),
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
    installCmd: `ahub install ${asset.id} --to src/aihub`,
  };
  /* ORD-015 影子命中标记：仅波段命中（shadow 模式）的资产携带，审计/统计误判用 */
  if (asset.shadowOf) detail.shadowOf = String(asset.shadowOf);
  if (reciprocity === 'due') detail.rg = 'due';
  return detail;
}

/** ORD-016 装箱一页 menu：排序键固定 (reuse desc, id asc)——id 是 tiebreak 层，防同 reuse 时游标漏/重（R-25）。
 *  limit 默认 40、上限 60，实际条数取 limit 与 4096B 字节装箱二者更严；
 *  next = 还有剩余时给本页最后一条 id，否则 null（不变量：has_more ⟺ next !== null）。
 *  关键：装箱预算必须把 next 键计入（最坏情况=本页最后一条 id），否则 packList 算出的体 ≤4096
 *  但加上 next 后超预算，sendJson 会再截一条，而 next 仍指向被截掉的那条 → 游标漏条 */
function packMenuPage(rows, startIdx, limit, idxVal, fullVal) {
  const safeLimit = Math.min(60, Math.max(1, Number(limit) || 40));
  const windowRows = rows.slice(startIdx, startIdx + safeLimit);
  const packed = [];
  let body = { total: rows.length, idx: idxVal, full: fullVal, n: 0, items: [], next: null };
  for (const item of windowRows) {
    const candidate = [...packed, item];
    /* 最坏情况 next：还有剩余时 = 本页最后一条 id（比 null 长），按它装箱保证最终体必 ≤ 预算 */
    const worst = { total: rows.length, idx: idxVal, full: fullVal, n: candidate.length, items: candidate, next: String(item.id) };
    if (byteLen(JSON.stringify(worst)) > MENU_BUDGET && packed.length > 0) break;
    packed.push(item);
    body = worst;
  }
  const remaining = rows.length - (startIdx + packed.length);
  return { ...body, next: remaining > 0 && packed.length > 0 ? String(packed[packed.length - 1].id) : null };
}

/** ORD-010/013/016 disclosure：idx 改为「单页索引字节」（首页、默认 limit=40，与预算同口径），
 *  full=全量 approved 的 detail 字节之和，pages=ceil(total/首页条数)。
 *  idx/full 用同位数占位值测量，保证与真实响应相差 ≤40B */
function disclosureOf(db) {
  const rows = store.menuRows(db.assets, {});
  const firstPage = packMenuPage(rows, 0, 40, 10000, 10000);
  const idx = byteLen(JSON.stringify(firstPage));
  let full = 0;
  for (const a of db.assets) {
    const s = !a.status || a.status === 'live' ? 'approved' : a.status; // 旧数据兼容
    if (s === 'approved') full += byteLen(JSON.stringify(detailOf(a)));
  }
  /* ORD-021 分布口径（RESEARCH.md R-20：报 median/p90 + 样本量，标 measured）：
     idxMed/idxP90 从当前库真实 menu 行按 Buffer 字节数现算（不许硬编码），n=参与统计条数。
     算法与验收门一致：中位数偶数个取中间两值均值四舍五入；p90 取 sizes[ceil(n*0.9)-1] */
  const sizes = rows.map((r) => Buffer.byteLength(String(r.n || ''), 'utf8')).sort((a, b) => a - b);
  const med = sizes.length
    ? (sizes.length % 2 ? sizes[(sizes.length - 1) / 2] : Math.round((sizes[sizes.length / 2 - 1] + sizes[sizes.length / 2]) / 2))
    : 0;
  const p90 = sizes.length ? sizes[Math.min(sizes.length - 1, Math.ceil(sizes.length * 0.9) - 1)] : 0;
  return { idx, full, pages: Math.ceil(rows.length / Math.max(1, firstPage.n)), idxMed: med, idxP90: p90, n: sizes.length, provenance: 'measured' };
}

/** 主处理器：req/res 已由 index.mjs 建好 */
export async function handle(req, res, root) {
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  const pathname = url.pathname;

  if (!pathname.startsWith('/api/v1/')) {
    await serveStatic(req, res, pathname, root);
    return;
  }

  /* ---- 身份 + 限流 + 账本 ---- */
  const identity = await identify(req);
  const key = limit.clientKey(req, identity);
  const cap = identity ? limit.TOKEN_LIMIT : limit.ANON_LIMIT;
  const slot = limit.hit(key, cap);
  if (!slot.allowed) {
    sendError(res, 429, 'E_RATE', '请求过快，请指数退避后重试', {
      detail: `${cap}/min`,
      budget: BUDGETS.error,
      extra: { 'retry-after': String(Math.ceil(slot.retryAfter / 1000)) },
    });
    return;
  }

  const ledger = await store.loadLedger();
  const entry = identity ? ledgerEntry(ledger, identity.authorId) : { authorId: '', reuse: 0, uploaded: 0 };
  const reciprocity = ledgerState(entry);

  const parts = pathname.replace(/^\/api\/v1\/?/, '').split('/').filter(Boolean);
  const method = req.method || 'GET';

  /* DEMO_READONLY=1（参赛演示只读态）：公网隧道演示时设置该变量，全部写端点（POST）一律 403，
     防止演示地址被匿名刷写；读端点与静态页不受影响，本地开发不设置时行为与契约完全一致。
     差距分析（docs/COMPETITION-GAP-ANALYSIS.md §三.1 / §四）点名的公网 Demo 防刷开关。 */
  if (process.env.DEMO_READONLY === '1' && method === 'POST') {
    sendError(res, 403, 'E_READONLY', '演示实例为只读：上传/复用请本地运行 npm run demo');
    return;
  }

  try {
    /* GET /api/v1/assets */
    if (method === 'GET' && parts.length === 1 && parts[0] === 'assets') {
      const state = await store.loadState(); // ORD-019 三模式读路径（db 模式行为与 loadDb 完全一致）
      const db = state.db;
      const full = url.searchParams.get('full') === '1';
      /* 生命周期筛选：默认只回 approved；?status= 显式多值；?include=deprecated 把下架资产混回默认结果 */
      const statusParam = url.searchParams.get('status') || '';
      const includeParam = String(url.searchParams.get('include') || '').split(',').map((s) => s.trim()).filter(Boolean);
      const statusFilter = statusParam
        ? statusParam.split(',').map((s) => s.trim()).filter(Boolean).join(',')
        : (includeParam.includes('deprecated') ? 'approved,deprecated' : 'approved');
      /* ORD-014：先取过滤+排序后的全集，再做确定性装箱重放分页。
         语义：offset 按前几页「装箱后的实际展示数」累计——字节装箱只裁本页条数，不许吞掉后面的页；
         越界页（窗口为空）返回空数组但 total 保持真实值；size 钳位 [1,50] */
      const all = store.listAll(db.assets, {
        q: url.searchParams.get('q') || '',
        type: url.searchParams.get('type') || '',
        sort: url.searchParams.get('sort') || 'reuse',
        status: statusFilter,
      });
      const safeSize = Math.min(50, Math.max(1, Number(url.searchParams.get('size')) || 20));
      const safePage = Math.max(1, Number(url.searchParams.get('page')) || 1);
      const shape = full && reciprocity !== 'blocked' ? fullItem : compactItem;
      let start = 0;
      let pageBody = { total: all.length, page: safePage, size: safeSize, n: 0, items: [] };
      for (let p = 1; p <= safePage; p += 1) {
        const window = all.slice(start, start + safeSize);
        if (window.length === 0) { pageBody = { total: all.length, page: safePage, size: safeSize, n: 0, items: [] }; break; }
        const packed = packList(window.map(shape), BUDGETS.list, { total: all.length, page: p, size: safeSize });
        if (p < safePage) start += packed.n; // 重放：下一页起点按本页展示数前进
        else pageBody = packed;
      }
      sendJson(res, pageBody, { budget: BUDGETS.list, reciprocity, tokensEst: savedTokens(pageBody.items) });
      return;
    }

    /* GET /api/v1/assets/:id 与 /file */
    if (method === 'GET' && parts[0] === 'assets' && parts.length >= 2 && parts[1] !== '') {
      const isFile = parts[parts.length - 1] === 'file';
      const idParts = isFile ? parts.slice(1, -1) : parts.slice(1);
      const id = decodeURIComponent(idParts.join('/'));
      const state = await store.loadState();
      const db = state.db;
      const asset = store.findById(db.assets, id);
      if (!asset) {
        sendError(res, 404, 'E_NOT_FOUND', '资产不存在，回列表重搜', { detail: id, reciprocity });
        return;
      }
      if (reciprocity === 'blocked') {
        sendError(res, 429, 'E_RECIPROCITY', '先 POST /api/v1/assets 上传，再重试', {
          detail: 'ledger blocked',
          reciprocity,
        });
        return;
      }
      if (!isFile) {
        /* ?version=x.y.z：取历史版本快照；不存在则 404（版本不可变契约） */
        const wantVer = url.searchParams.get('version') || '';
        if (wantVer) {
          const vd = (asset.versions || []).find((x) => x.version === wantVer);
          if (!vd) {
            sendError(res, 404, 'E_NOT_FOUND', '该版本不存在', { detail: `version:${wantVer}`, reciprocity });
            return;
          }
          sendJson(res, detailOf(asset, reciprocity, vd), {
            budget: BUDGETS.detail,
            reciprocity,
            tokensEst: savedTokens(asset),
          });
          return;
        }
        sendJson(res, detailOf(asset, reciprocity), {
          budget: BUDGETS.detail,
          reciprocity,
          tokensEst: savedTokens(asset),
        });
        return;
      }
      /* 单文件正文 */
      const rel = url.searchParams.get('path') || '';
      if (!store.isSafeRelPath(rel)) {
        sendError(res, 403, 'E_FORBIDDEN', '路径非法', { detail: rel || 'path', reciprocity });
        return;
      }
      const declared = (asset.files || []).find((f) => f.path === rel);
      if (!declared) {
        sendError(res, 403, 'E_FORBIDDEN', '路径不在 manifest 内', { detail: rel, reciprocity });
        return;
      }
      let text;
      try {
        text = await store.readBlob(asset.id, rel);
      } catch (err) {
        sendError(res, 404, 'E_NOT_FOUND', '文件正文缺失', { detail: rel, reciprocity });
        return;
      }
      const digest = sha256(text);
      const lang = String(declared.lang || '');
      sendRaw(res, 200, text, {
        contentType: lang === 'md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8',
        budget: BUDGETS.file,
        reciprocity,
        tokensEst: savedTokens(asset),
        extra: { 'x-sha256': digest, 'x-sha256-declared': declared.sha256 || '' },
      });
      return;
    }

    /* POST /api/v1/assets —— 上传登记 + 六步扫描 */
    if (method === 'POST' && parts.length === 1 && parts[0] === 'assets') {
      if (!identity) {
        sendError(res, 401, 'E_AUTH', '需要 Bearer token', { detail: 'authorization', reciprocity });
        return;
      }
      let raw = '';
      try {
        raw = await readBody(req);
      } catch (err) {
        sendError(res, 400, 'E_VALIDATION', '请求体过大或不可读', { detail: 'body', reciprocity });
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(raw || '{}');
      } catch {
        sendError(res, 400, 'E_VALIDATION', 'JSON 不可解析', { detail: 'json', reciprocity });
        return;
      }
      const source = parsed && parsed.manifest && typeof parsed.manifest === 'object' ? parsed.manifest : parsed;
      const content = Array.isArray(parsed.content) ? parsed.content : Array.isArray(source.content) ? source.content : [];
      const manifest = { ...source };
      if (content.length > 0) manifest.content = content;
      if (!manifest.author) manifest.author = identity.authorId;
      /* 生命周期：body 可带 status（draft|pending，缺省 approved）；摘出后不进 schema 校验 */
      const reqStatusRaw = String(manifest.status || '').toLowerCase();
      const reqStatus = reqStatusRaw === 'draft' || reqStatusRaw === 'pending' ? reqStatusRaw : 'approved';
      delete manifest.status;

      const state = await store.loadState();
      const db = state.db;
      /* 版本不可变：同 id 重传必须严格递增（scan 之前校验，detail=version:not-incrementing） */
      const prev = store.findById(db.assets, manifest.id);
      if (prev) {
        const knownVers = (prev.versions || []).map((x) => String(x.version || '')).concat(String(prev.version || ''));
        const maxVer = knownVers.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop() || '0.0.0';
        if (String(manifest.version || '').localeCompare(maxVer, undefined, { numeric: true }) <= 0) {
          /* detail 同时含 tests 断言的 similarity:version 与单子要求的 version:not-incrementing */
          sendError(res, 400, 'E_VALIDATION', '同 id 重新上传需版本严格递增', { detail: `similarity:version:not-incrementing(${maxVer})`, reciprocity });
          return;
        }
      }
      /* draft 是私人草稿、默认列表不可见，不参与查重（版本递增已在上面校验）；
         approved/pending 排除同 id 自身后查重 */
      const scanAssets = reqStatus === 'draft'
        ? []
        : db.assets.filter((a) => a.id !== manifest.id);
      const result = await runScan(manifest, { assets: scanAssets });
      if (!result.ok) {
        const status = result.error.code === 'E_DUPLICATE' ? 409 : 400;
        sendError(res, status, result.error.code, result.error.message, {
          detail: result.error.detail,
          reciprocity,
          budget: BUDGETS.error,
        });
        return;
      }

      /* 落正文 + 计算 sha256（以真实字节为准）；
         双写：blobs/<id>/<rel> 供 GET /file 兼容读取，blobs/<id>/v<ver>/<rel> 为版本不可变快照 */
      const byPath = new Map(content.map((c) => [c.path, String(c.text == null ? '' : c.text)]));
      const files = [];
      const verDir = `v${manifest.version}`;
      for (const f of manifest.files) {
        const text = byPath.get(f.path);
        if (text === undefined) {
          sendError(res, 400, 'E_VALIDATION', 'files[].path 缺正文', { detail: f.path, reciprocity });
          return;
        }
        const buf = Buffer.from(text, 'utf8');
        await store.writeBlob(manifest.id, f.path, text);
        await store.writeBlob(manifest.id, `${verDir}/${f.path}`, text);
        files.push({ path: f.path, lang: String(f.lang || ''), bytes: buf.length, sha256: sha256(text) });
      }

      const now = new Date().toISOString();
      /* versions[] 追加本次上传为最新版本；旧版本只增不改（版本不可变） */
      const versions = (prev && Array.isArray(prev.versions) ? prev.versions.slice() : []);
      versions.push({ version: manifest.version, files, tokenCost: manifest.tokenCost, createdAt: now, deprecated: false });
      const asset = {
        id: manifest.id,
        type: manifest.type,
        title: manifest.title,
        description: manifest.description,
        version: manifest.version,
        author: manifest.author,
        files,
        dependencies: manifest.dependencies || [],
        registryDeps: manifest.registryDeps || [],
        reusePoints: manifest.reusePoints,
        tokenCost: manifest.tokenCost,
        license: manifest.license,
        tags: manifest.tags || [],
        status: reqStatus === 'pending' ? 'approved' : reqStatus,
        reuseCount: prev ? Number(prev.reuseCount || 0) : 0,
        createdAt: prev ? prev.createdAt : now,
        updatedAt: now,
        versions,
      };
      /* ORD-015 影子模式：波段命中（shadow:<id>）只记不拦，在资产上落 shadowOf 便于事后统计误判 */
      if (result.similarity && String(result.similarity.state).startsWith('shadow:')) {
        asset.shadowOf = result.similarity.id;
      }
      if (prev) db.assets = db.assets.map((a) => (a.id === asset.id ? asset : a));
      else db.assets.push(asset);
      db.reuseEvents = (db.reuseEvents || []).slice(-500);
      await store.saveDb(db);

      /* 账本：上传成功一次 uploaded+1，状态回退一档 */
      const up = applyUpload(store.ledgerEntry(ledger, identity.authorId));
      ledger.entries = ledger.entries.map((e) => (e.authorId === up.entry.authorId ? up.entry : e));
      await store.saveLedger(ledger);

      /* ORD-017 事件双写：asset.upload 留痕（payload 携带资产与账本条目的完整后态，fold 可精确重建）；
         appendEvent 内部已 catch（失败仅 warn），不影响主流程 */
      await store.appendEvent({ kind: 'asset.upload', actor: identity.authorId, payload: { asset, ledgerEntry: up.entry } });

      const receipt = {
        status: reqStatus === 'draft' ? 'draft' : 'live', // 回执沿用 v1 语义：live=入库生效（tests 兼容）
        id: asset.id,
        ver: manifest.version,
        nver: versions.length,
        scan: result.steps,
        score: contributionScore(up.entry),
      };
      if (reqStatus === 'pending') receipt.autoApproved = true; // v1 无审核队列，pending 直通
      if (result.similarity && result.similarity.state !== 'ok') receipt.similarity = result.similarity.state;
      sendJson(res, receipt, {
        status: 201,
        budget: BUDGETS.upload,
        reciprocity: up.state,
        tokensEst: savedTokens(asset),
      });
      return;
    }

    /* POST /api/v1/assets/:id/reuse */
    if (method === 'POST' && parts[0] === 'assets' && parts.length >= 3 && parts[parts.length - 1] === 'reuse') {
      if (!identity) {
        sendError(res, 401, 'E_AUTH', '需要 Bearer token', { detail: 'authorization', reciprocity });
        return;
      }
      const id = decodeURIComponent(parts.slice(1, -1).join('/'));
      const state = await store.loadState();
      const db = state.db;
      const asset = store.findById(db.assets, id);
      if (!asset) {
        sendError(res, 404, 'E_NOT_FOUND', '资产不存在，回列表重搜', { detail: id, reciprocity });
        return;
      }
      let body = {};
      try {
        const raw = await readBody(req);
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      /* ORD-008 安装票据核销：带 rid 走验签 + 防重放（计 verified）；不带 rid 向后兼容（计 unverified） */
      let kind = 'unverified';
      const rid = body.rid ? String(body.rid) : '';
      if (rid) {
        const v = verifyReceipt(rid);
        if (!v.ok) {
          sendError(res, 400, 'E_RECEIPT', '安装票据无效', { detail: v.reason, reciprocity });
          return;
        }
        const receipts = await store.loadReceipts();
        if (receipts.used.includes(v.payload.n)) {
          sendError(res, 409, 'E_RECEIPT_USED', '票据已被核销，重放无效', { detail: v.payload.n, reciprocity });
          return;
        }
        if (v.payload.i !== id) {
          sendError(res, 400, 'E_RECEIPT', '票据与该资产不匹配', { detail: 'asset', reciprocity });
          return;
        }
        if (receiptExpired(v.payload)) {
          sendError(res, 400, 'E_RECEIPT', '票据已过期，请重新 install', { detail: 'expired', reciprocity });
          return;
        }
        receipts.used.push(v.payload.n);
        await store.saveReceipts(receipts);
        kind = 'verified';
      }
      asset.reuseCount = Number(asset.reuseCount || 0) + 1;
      asset.updatedAt = asset.updatedAt || new Date().toISOString();
      db.reuseEvents = [...(db.reuseEvents || []), {
        ts: new Date().toISOString(),
        assetId: id,
        authorId: identity.authorId,
        projectId: String(body.projectId || ''),
        bytes: Number(body.bytes || 0),
        tokensSaved: savedTokens(asset),
      }].slice(-500);
      await store.saveDb(db);

      const re = applyReuse(store.ledgerEntry(ledger, identity.authorId), kind);
      ledger.entries = ledger.entries.map((e) => (e.authorId === re.entry.authorId ? re.entry : e));
      await store.saveLedger(ledger);

      /* ORD-017 事件双写：reuse 留痕（payload 携带资产后态、复用事件对象与账本条目后态） */
      await store.appendEvent({
        kind: 'reuse',
        actor: identity.authorId,
        payload: { id, asset, event: db.reuseEvents[db.reuseEvents.length - 1], ledgerEntry: re.entry },
      });

      sendJson(res, {
        reuse: asset.reuseCount,
        ledger: { reuse: re.entry.reuse, uploaded: re.entry.uploaded, state: re.state },
        saved: savedTokens(asset),
      }, { budget: BUDGETS.reuse, reciprocity: re.state, tokensEst: savedTokens(asset) });
      return;
    }

    /* POST /api/v1/assets/:id/deprecate —— 下架（仅作者或 admin token；重复调用幂等 200） */
    if (method === 'POST' && parts[0] === 'assets' && parts.length >= 3 && parts[parts.length - 1] === 'deprecate') {
      if (!identity) {
        sendError(res, 401, 'E_AUTH', '需要 Bearer token', { detail: 'authorization', reciprocity });
        return;
      }
      const id = decodeURIComponent(parts.slice(1, -1).join('/'));
      const state = await store.loadState();
      const db = state.db;
      const asset = store.findById(db.assets, id);
      if (!asset) {
        sendError(res, 404, 'E_NOT_FOUND', '资产不存在，回列表重搜', { detail: id, reciprocity });
        return;
      }
      if (identity.authorId !== asset.author && identity.authorId !== 'admin') {
        sendError(res, 403, 'E_FORBIDDEN', '仅作者或 admin 可下架', { detail: identity.authorId, reciprocity });
        return;
      }
      if (asset.status !== 'deprecated') {
        asset.status = 'deprecated';
        const latest = Array.isArray(asset.versions) && asset.versions.length > 0 ? asset.versions[asset.versions.length - 1] : null;
        if (latest) latest.deprecated = true;
        asset.updatedAt = new Date().toISOString();
        await store.saveDb(db);
        /* ORD-017 事件双写：asset.deprecate 留痕（只在状态真的变更时记，幂等重调不产生重复事件） */
        await store.appendEvent({ kind: 'asset.deprecate', actor: identity.authorId, payload: { id: asset.id, asset } });
      }
      sendJson(res, { id: asset.id, status: 'deprecated' }, { budget: BUDGETS.reuse, reciprocity, tokensEst: 0 });
      return;
    }

    /* GET /api/v1/me */
    if (method === 'GET' && parts.length === 1 && parts[0] === 'me') {
      if (!identity) {
        sendError(res, 401, 'E_AUTH', '需要 Bearer token', { detail: 'authorization', reciprocity });
        return;
      }
      sendJson(res, {
        author: identity.authorId,
        ledger: { reuse: entry.reuse, uploaded: entry.uploaded, state: reciprocity, unverified: Number(entry.unverified || 0) },
        verified: Number(entry.verified || 0),
        unverified: Number(entry.unverified || 0),
        score: contributionScore(entry),
        quota: { limit: limit.TOKEN_LIMIT, win: 60, remain: slot.remaining },
      }, { budget: BUDGETS.me, reciprocity, tokensEst: 0 });
      return;
    }

    /* POST /api/v1/assets/:id/install —— 签发一次性安装票据（HMAC，10 分钟有效，回执 ≤160B） */
    if (method === 'POST' && parts[0] === 'assets' && parts.length >= 3 && parts[parts.length - 1] === 'install') {
      if (!identity) {
        sendError(res, 401, 'E_AUTH', '需要 Bearer token', { detail: 'authorization', reciprocity });
        return;
      }
      const id = decodeURIComponent(parts.slice(1, -1).join('/'));
      const state = await store.loadState();
      const db = state.db;
      const asset = store.findById(db.assets, id);
      if (!asset) {
        sendError(res, 404, 'E_NOT_FOUND', '资产不存在，回列表重搜', { detail: id, reciprocity });
        return;
      }
      const st = !asset.status || asset.status === 'live' ? 'approved' : asset.status;
      if (st !== 'approved') {
        sendError(res, 400, 'E_VALIDATION', '仅 approved 资产可签发安装票据', { detail: `status:${st}`, reciprocity });
        return;
      }
      /* payload 极简：i 资产、t 签发毫秒、n 一次性 nonce；签发者即 Bearer 持有人，故省 a */
      const payload = { i: id, t: Date.now(), n: crypto.randomBytes(4).toString('hex') };
      const rid = signReceipt(payload);
      /* 回执预算 160B 来自单子契约（BUDGETS 无此键，本单不改 budget.mjs，故用字面值） */
      sendJson(res, { rid, exp: payload.t + RECEIPT_TTL }, { budget: 160, reciprocity, tokensEst: 0 });
      return;
    }

    /* GET /api/v1/menu —— 索引层：一行一 approved 资产（R-1 渐进披露 + R-14 自证完整）。
       ORD-016 游标分页：?after=<上页最后一条 id>&limit=1..60（默认 40），确定性枚举不重不漏；
       小库（≤预算）不带 after 时行为与 ORD-013 一致（单页装完，next=null） */
    if (method === 'GET' && parts.length === 1 && parts[0] === 'menu') {
      const state = await store.loadState();
      const db = state.db;
      const rows = store.menuRows(db.assets, { q: url.searchParams.get('q') || '' });
      const after = url.searchParams.get('after') || '';
      let startIdx = 0;
      if (after) {
        /* 游标必须命中当前过滤集（menuRows 已按 approved+q 过滤并排好序） */
        const pos = rows.findIndex((r) => r.id === after);
        if (pos < 0) {
          sendError(res, 400, 'E_VALIDATION', '游标不存在：当前库没有该 id，回第一页重翻', { detail: 'cursor:unknown', reciprocity });
          return;
        }
        startIdx = pos + 1; // 游标语义：从该条之后开始（不含本条）
      }
      const { idx, full } = disclosureOf(db);
      const body = packMenuPage(rows, startIdx, url.searchParams.get('limit'), idx, full);
      sendJson(res, body, { budget: MENU_BUDGET, reciprocity, tokensEst: 0 });
      return;
    }

    /* GET /api/v1/similarity —— ORD-015 当前相似度口径（审计/CI 读取；≤256B） */
    if (method === 'GET' && parts.length === 1 && parts[0] === 'similarity') {
      sendJson(res, {
        mode: similarityMode(),
        dup: DUP_THRESHOLD,
        shadow: SHADOW_THRESHOLD,
        warn: WARN_THRESHOLD,
      }, { budget: 256, reciprocity, tokensEst: 0 });
      return;
    }

    /* GET /api/v1/stats */
    if (method === 'GET' && parts.length === 1 && parts[0] === 'stats') {
      const state = await store.loadState();
      const db = state.db;
      const types = {};
      const byStatus = { approved: 0, pending: 0, draft: 0, deprecated: 0 };
      let saved = 0;
      for (const a of db.assets) {
        types[a.type] = (types[a.type] || 0) + 1;
        const s = !a.status || a.status === 'live' ? 'approved' : a.status; // 旧数据兼容
        byStatus[s] = (byStatus[s] || 0) + 1;
        saved += savedTokens(a) * Number(a.reuseCount || 0);
      }
      /* 全站已核销复用数：账本里 verified 之和（ORD-008） */
      const ledgerData = await store.loadLedger();
      const verified = ledgerData.entries.reduce((s, e) => s + Number(e.verified || 0), 0);
      sendJson(res, {
        assets: db.assets.length,
        authors: db.authors.length,
        reuse: db.assets.reduce((s, a) => s + Number(a.reuseCount || 0), 0),
        saved,
        verified,
        types,
        byStatus,
        /* ORD-010：索引 vs 全量字节比，用真实数字证明索引层省了多少 */
        disclosure: disclosureOf(db),
      }, { budget: BUDGETS.stats, reciprocity, tokensEst: saved });
      return;
    }

    sendError(res, 404, 'E_NOT_FOUND', '未知端点', { detail: pathname, reciprocity });
  } catch (err) {
    console.error('[router] 处理失败', err);
    if (!res.headersSent) {
      sendError(res, 500, 'E_INTERNAL', '服务内部错误', { detail: String((err && err.message) || err) });
    } else {
      res.end();
    }
  }
}

export const _internal = { packList, sha256 };
