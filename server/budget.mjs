// 做什么：响应体积预算断言（W-01）。统一写 JSON 响应、算字节、设规范响应头；超预算时
//         测试模式（AHUB_STRICT_BUDGET=1）抛错，生产模式按最省 token 方式截断并 console.warn
// 依赖什么：无
// 怎么删：删除后各端点需自行 setHeader，预算不再被机器校验

/** 各端点预算（字节），来源：SPEC §4 响应预算列 + W-01 */
export const BUDGETS = {
  list: 2048,
  detail: 8192,
  file: 8192,
  upload: 256,
  reuse: 128,
  me: 256,
  stats: 512,
  error: 512,
};

export function strictMode() {
  return process.env.AHUB_STRICT_BUDGET === '1';
}

const COMMON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'x-hub-spec,x-hub-bytes,x-hub-budget,x-reciprocity,x-hub-tokens-est,x-sha256',
};

function byteLen(text) {
  return Buffer.byteLength(text, 'utf8');
}

function longestArrayKey(obj) {
  let key = null;
  let len = 0;
  for (const [k, v] of Object.entries(obj || {})) {
    if (Array.isArray(v) && v.length > len) {
      key = k;
      len = v.length;
    }
  }
  return key;
}

function longestStringPath(obj, prefix = '') {
  let best = null;
  const walk = (node, path) => {
    if (typeof node === 'string') {
      if (!best || node.length > best.text.length) best = { path, text: node };
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((v, i) => walk(v, [...path, i]));
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) walk(v, [...path, k]);
    }
  };
  walk(obj, prefix);
  return best;
}

function setPath(obj, path, value) {
  if (path.length === 0) return value;
  let node = obj;
  for (let i = 0; i < path.length - 1; i += 1) node = node[path[i]];
  node[path[path.length - 1]] = value;
  return obj;
}

/** 逐步收缩响应体直到不超预算：先砍最长数组的尾部元素，再砍最长字符串 */
export function fitBody(payload, budget) {
  let body = payload;
  let text = JSON.stringify(body);
  let guard = 0;
  while (byteLen(text) > budget && guard < 500) {
    guard += 1;
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const key = longestArrayKey(body);
      if (key && body[key].length > 0) {
        body = { ...body, [key]: body[key].slice(0, -1) };
        text = JSON.stringify(body);
        continue;
      }
    }
    const hit = longestStringPath(body);
    if (hit && hit.text.length > 1) {
      const cut = Math.max(1, Math.floor(hit.text.length / 2));
      body = setPath(Array.isArray(body) ? body : { ...body }, hit.path, hit.text.slice(0, cut));
      text = JSON.stringify(body);
      continue;
    }
    break;
  }
  return { body, text, fit: byteLen(text) <= budget };
}

/** 估算节省 token 数：资产级 = regenerate - reuse，多个相加 */
export function savedTokens(assets) {
  const list = Array.isArray(assets) ? assets : [assets];
  return list.reduce((sum, a) => {
    const cost = (a && a.tokenCost) || {};
    const diff = Number(cost.regenerate || 0) - Number(cost.reuse || 0);
    return sum + (diff > 0 ? diff : 0);
  }, 0);
}

export function applyCommonHeaders(res, { bytes, budget, reciprocity, tokensEst }) {
  res.setHeader('x-hub-spec', 'W-01');
  res.setHeader('x-hub-bytes', String(bytes));
  res.setHeader('x-hub-budget', String(budget));
  res.setHeader('x-reciprocity', reciprocity || 'ok');
  res.setHeader('x-hub-tokens-est', String(tokensEst || 0));
}

/** 规范响应头对象（writeHead 前合并，避免 headers already sent） */
export function hubHeaders({ bytes, budget, reciprocity, tokensEst }) {
  return {
    'x-hub-spec': 'W-01',
    'x-hub-bytes': String(bytes),
    'x-hub-budget': String(budget),
    'x-reciprocity': reciprocity || 'ok',
    'x-hub-tokens-est': String(tokensEst || 0),
  };
}

/** 写一个受预算约束的 JSON 响应 */
export function sendJson(res, payload, { status = 200, budget = 512, reciprocity = 'ok', tokensEst = 0, extra = {} } = {}) {
  const strict = strictMode();
  let { body, text, fit } = fitBody(payload, budget);
  if (!fit && strict) {
    throw new Error(`budget exceeded: ${byteLen(text)} > ${budget}`);
  }
  if (!fit) {
    console.warn(`[budget] 响应超预算，已截断：${byteLen(JSON.stringify(payload))}B > ${budget}B`);
  }
  const bytes = byteLen(text);
  res.writeHead(status, {
    ...COMMON_HEADERS,
    ...extra,
    ...hubHeaders({ bytes, budget, reciprocity, tokensEst }),
  });
  res.end(text);
  return bytes;
}

/** 写一个错误体：{code, message, detail?} */
export function sendError(res, status, code, message, { detail, budget = BUDGETS.error, reciprocity = 'ok', tokensEst = 0, extra = {} } = {}) {
  const payload = { code, message };
  if (detail !== undefined && detail !== null) payload.detail = detail;
  return sendJson(res, payload, { status, budget, reciprocity, tokensEst, extra });
}

/** 文件正文原样输出：不算 JSON 预算，但仍补齐规范响应头 */
export function sendRaw(res, status, body, { contentType, budget = BUDGETS.file, reciprocity = 'ok', tokensEst = 0, extra = {} } = {}) {
  const bytes = Buffer.byteLength(body, 'utf8');
  res.writeHead(status, {
    'content-type': contentType || 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'x-hub-spec,x-hub-bytes,x-hub-budget,x-reciprocity,x-hub-tokens-est,x-sha256',
    ...extra,
    ...hubHeaders({ bytes, budget, reciprocity, tokensEst }),
  });
  res.end(body);
  return bytes;
}
