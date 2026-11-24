// 做什么：滑动窗口限流（内存实现）。带 token 60 req/min，匿名按 IP 120 req/min
// 依赖什么：无
// 怎么删：删除后限流失效，超量请求不再 429 E_RATE

export const WINDOW_MS = 60_000;
export const TOKEN_LIMIT = 60;
export const ANON_LIMIT = 120;

/** key -> number[]（时间戳） */
const buckets = new Map();
let lastPrune = 0;

function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) return xff.split(',')[0].trim();
  return (req.socket && (req.socket.remoteAddress || '')) || 'unknown';
}

export function clientKey(req, identity) {
  if (identity && identity.authorId) return `t:${identity.authorId}`;
  return `ip:${clientIp(req)}`;
}

function prune(now) {
  if (now - lastPrune < 5_000) return;
  lastPrune = now;
  for (const [key, stamps] of buckets) {
    const alive = stamps.filter((t) => now - t < WINDOW_MS);
    if (alive.length === 0) buckets.delete(key);
    else buckets.set(key, alive);
  }
}

/** 记一次请求；返回 {allowed, limit, remaining, retryAfter(ms)} */
export function hit(key, limit) {
  const now = Date.now();
  prune(now);
  const list = (buckets.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= limit) {
    const oldest = list[0];
    buckets.set(key, list);
    return { allowed: false, limit, remaining: 0, retryAfter: Math.max(1, WINDOW_MS - (now - oldest)) };
  }
  list.push(now);
  buckets.set(key, list);
  return { allowed: true, limit, remaining: limit - list.length, retryAfter: 0 };
}

/** 供测试重置窗口 */
export function reset() {
  buckets.clear();
  lastPrune = 0;
}
