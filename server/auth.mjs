// 做什么：Bearer token 校验（只存 hash，服务端比对）+ W-04 互惠账本状态机（ok/due/blocked）
//         + 一次性安装票据（HMAC-SHA256 签发/核销，ORD-008）
// 依赖什么：server/store.mjs 的 tokens.json / ledger.json；node:crypto；data/server-secret.txt（首次启动自动生成）
// 怎么删：删除后所有 Bearer 端点失去鉴权，账本限流与票据核销失效

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadTokens, saveTokens, hubPaths } from './store.mjs';

/** W-04 常量：宽限 3 次复用，到期窗口 5 次 */
export const GRACE = 3;
export const DUE_WINDOW = 5;
/** 每次上架的“倍率”：uploaded * 10 */
export const UPLOAD_UNIT = 10;
/** 安装票据有效期（毫秒）：10 分钟 */
export const RECEIPT_TTL = 600000;
/** HMAC 签名截断长度：32 hex = 128bit，满足强度且让回执 ≤160B */
const SIG_LEN = 32;

const sha256hex = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/** 服务器 HMAC 密钥：data/server-secret.txt，首次启动自动生成 32 字节 hex */
let _secret = '';
export function serverSecret() {
  if (_secret) return _secret;
  const file = path.join(hubPaths().dir, 'server-secret.txt');
  try {
    _secret = fs.readFileSync(file, 'utf8').trim();
  } catch {
    _secret = '';
  }
  if (!/^[0-9a-f]{64}$/.test(_secret)) {
    _secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, `${_secret}\n`, 'utf8');
  }
  return _secret;
}

/** 启动迁移：发现旧明文形态（{token,...}）立即重写为 hash 形态，明文不再落盘 */
async function migrateTokens() {
  const table = await loadTokens();
  const arr = table.tokens || [];
  if (!arr.some((t) => t.token && !t.hash)) return;
  const hashed = {
    tokens: arr.map((t) => ({
      hash: t.hash || sha256hex(t.token),
      authorId: t.authorId,
      createdAt: t.createdAt,
    })),
  };
  await saveTokens(hashed);
  console.log('[migrate] tokens -> hashed');
}
await migrateTokens();
serverSecret(); // 启动即确保 HMAC 密钥文件存在

/** token 查询：传入明文做 sha256 后与表内 hash 比对；兼容迁移前旧表的 t.token 直比 */
export async function resolveToken(token) {
  if (!token) return null;
  const table = await loadTokens();
  const digest = sha256hex(token);
  const hit = (table.tokens || []).find((t) => t.hash === digest || (!t.hash && t.token === token));
  if (!hit) return null;
  return { token, authorId: hit.authorId, createdAt: hit.createdAt };
}

/** 请求身份：无 token 返回 null（匿名可读） */
export async function identify(req) {
  return resolveToken(bearerOf(req));
}

/** 从 Authorization 头取 Bearer token */
export function bearerOf(req) {
  const raw = req.headers.authorization || req.headers.Authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(String(raw).trim());
  return m ? m[1].trim() : '';
}

/**
 * 账本状态机：
 *  ok      : uploaded*10 + GRACE >= reuse
 *  due     : 额度耗尽但未超宽限窗口（uploaded*10+GRACE < reuse <= uploaded*10+GRACE+DUE_WINDOW）
 *  blocked : reuse > uploaded*10 + GRACE + DUE_WINDOW
 */
export function ledgerState(entry) {
  const reuse = Number((entry && entry.reuse) || 0);
  const uploaded = Number((entry && entry.uploaded) || 0);
  const quota = uploaded * UPLOAD_UNIT + GRACE;
  if (reuse > quota + DUE_WINDOW) return 'blocked';
  if (reuse > quota) return 'due';
  return 'ok';
}

/** 上传成功一次：uploaded += 1，状态回退一档（额度 +10） */
export function applyUpload(entry) {
  const next = { ...entry, uploaded: Number(entry.uploaded || 0) + 1, updatedAt: new Date().toISOString() };
  return { entry: next, state: ledgerState(next) };
}

/** 复用一次：reuse += 1；kind='verified'（票据核销）计入 verified，否则计入 unverified */
export function applyReuse(entry, kind = 'unverified') {
  const next = {
    ...entry,
    reuse: Number(entry.reuse || 0) + 1,
    verified: Number(entry.verified || 0) + (kind === 'verified' ? 1 : 0),
    unverified: Number(entry.unverified || 0) + (kind === 'verified' ? 0 : 1),
    updatedAt: new Date().toISOString(),
  };
  return { entry: next, state: ledgerState(next) };
}

/** 贡献分 = 复用次数 × 10（W-04） */
export function contributionScore(entry) {
  return Number((entry && entry.reuse) || 0) * UPLOAD_UNIT;
}

/** 签发一次性安装票据：payload = {a,i,t,n}，base64url + HMAC 截断签名，形如 <body>.<sig> */
export function signReceipt(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', serverSecret()).update(body).digest('hex').slice(0, SIG_LEN);
  return `${body}.${sig}`;
}

/** 验票：签名错 / 结构坏 → {ok:false,reason:'sig'}；资产不匹配与过期由调用方按 payload 判 */
export function verifyReceipt(rid) {
  const s = String(rid || '');
  const dot = s.lastIndexOf('.');
  if (dot <= 0) return { ok: false, reason: 'sig' };
  const body = s.slice(0, dot);
  const sig = s.slice(dot + 1);
  const expect = crypto.createHmac('sha256', serverSecret()).update(body).digest('hex').slice(0, SIG_LEN);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expect, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: 'sig' };
  let payload = null;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'sig' };
  }
  if (!payload || typeof payload !== 'object' || !payload.i || !payload.n || !payload.t) return { ok: false, reason: 'sig' };
  return { ok: true, payload };
}

/** 票据是否过期（exp = t + RECEIPT_TTL） */
export function receiptExpired(payload) {
  return Date.now() > Number(payload.t || 0) + RECEIPT_TTL;
}
