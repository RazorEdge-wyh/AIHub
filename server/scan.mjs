// 做什么：上架扫描流水线（6 步，顺序执行，任一步失败即停）
//         syntax → fields → secret → scene → ratio → similarity（SPEC §5 / ADR-008）
// 依赖什么：schema/manifest.schema.json（只读）、server/similarity.mjs、node:fs/promises
// 怎么删：删除后 POST /api/v1/assets 无法守住库质量，其余端点不受影响

import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './store.mjs';
import { bestMatch, similarityScore } from './similarity.mjs';

/** 六步顺序 */
export const STEPS = ['syntax', 'fields', 'secret', 'scene', 'ratio', 'similarity'];

/** W-06 阈值 */
export const DUP_THRESHOLD = 0.62;
export const WARN_THRESHOLD = 0.45;
/** ORD-015 影子阈值：与 WARN 同值但语义独立——warn=回执提示，shadow=影子观测（判但只记不拦） */
export const SHADOW_THRESHOLD = 0.45;

/** ORD-015 模式开关：SIMILARITY_MODE=strict 回旧行为（波段标 warn），默认 shadow（判但只记不拦）；
 *  运行时读取而非模块常量，保证测试/gate 用环境变量起服即可切换 */
export function similarityMode() {
  return String(process.env.SIMILARITY_MODE || '').trim().toLowerCase() === 'strict' ? 'strict' : 'shadow';
}
/** 第 5 步高价值比 */
export const RATIO_MIN = 3;

/** ADR-008 私密闸门：token 形态 */
export const SECRET_PATTERNS = [
  { name: 'sk-', re: /sk-[A-Za-z0-9_-]{4,}/ },
  { name: 'ghp_', re: /ghp_[A-Za-z0-9]{8,}/ },
  { name: 'gho_', re: /gho_[A-Za-z0-9]{8,}/ },
  { name: 'AKIA', re: /AKIA[0-9A-Z]{8,}/ },
  { name: 'PRIVATE KEY', re: /-----BEGIN PRIVATE KEY-----/ },
  { name: 'xoxb-', re: /xoxb-[A-Za-z0-9-]{4,}/ },
];

/** ADR-008 私密闸门：路径形态 */
export const SECRET_PATHS = ['.env', '.git/', 'node_modules/', 'id_rsa'];

/** 场景词表：中文词组 + 英文动词/名词 */
export const SCENE_WORDS = [
  '防抖', '节流', '请求', '钩子', '组件', '模板', '提示词', '脚手架', '流水线', '校验', '清洗',
  '目录', '重试', '登录', '路由', '表格', '表单', '上传', '下载', '导出', '分页', '缓存', '解析',
  '生成', '封装', '转换', '检索', '搜索', '鉴权', '权限', '日志', '监控', '统计', '截图', '爬取',
  '抓取', '压缩', '拆分', '合并', '通知', '消息', '队列', '任务', '定时', '调度', '测试', '文档',
  '配置', '样式', '主题', '动画', '画布', '图表', '富文本', '编辑器', '树形', '拖拽', '弹窗', '加载',
  '骨架', '虚拟', '滚动', '水印', '裁剪', '国际化', '翻译', '检索', '索引', '备份', '迁移', '同步',
  'api', 'http', 'fetch', 'request', 'retry', 'hook', 'hooks', 'component', 'template', 'prompt',
  'scaffold', 'pipeline', 'schema', 'validator', 'parse', 'clean', 'cache', 'router', 'form', 'table',
  'upload', 'export', 'paginate', 'pagination', 'log', 'monitor', 'stats', 'chart', 'editor', 'scrape',
  'crawl', 'zip', 'split', 'merge', 'notify', 'queue', 'task', 'cron', 'scheduler', 'test', 'doc',
  'docs', 'config', 'style', 'theme', 'animate', 'canvas', 'drag', 'modal', 'loading', 'skeleton',
  'virtual', 'scroll', 'watermark', 'crop', 'i18n', 'translate', 'util', 'cli', 'sdk', 'adapter',
  'debounce', 'throttle', 'auth', 'jwt', 'otp', 'barcode', 'pdf', 'markdown', 'json', 'yaml', 'sql',
  'stream', 'websocket', 'rpc', 'graphql', 'rbac', 'acl', 'mock', 'fixture', 'benchmark', 'lint',
  'build', 'deploy', 'docker', 'ci', 'migration', 'index', 'backup', 'sync', 'echo', 'echoes',
];

let schemaCache = null;

/** 读一次机器校验 schema（只读，不修改） */
export async function loadSchema() {
  if (schemaCache) return schemaCache;
  const file = path.join(ROOT, 'schema', 'manifest.schema.json');
  schemaCache = JSON.parse(await fs.readFile(file, 'utf8'));
  return schemaCache;
}

/* ---------------- 极简 JSON Schema 校验（draft-07 子集，零依赖） ---------------- */

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function checkType(value, want) {
  const actual = typeOf(value);
  if (want === 'number') return actual === 'number' || actual === 'integer';
  if (want === 'integer') return actual === 'integer';
  return actual === want;
}

/** 校验单个节点，把错误压成 `path:reason` 短串 */
export function validateNode(value, schema, at = '', out = []) {
  if (!schema || typeof schema !== 'object') return out;
  if (schema.type && !checkType(value, schema.type)) {
    out.push(`${at || '$'}:type(${schema.type})`);
    return out;
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    out.push(`${at || '$'}:enum`);
    return out;
  }
  if (typeof value === 'string') {
    if (schema.minLength != null && value.length < schema.minLength) out.push(`${at}:minLength(${schema.minLength})`);
    if (schema.maxLength != null && value.length > schema.maxLength) out.push(`${at}:maxLength(${schema.maxLength})`);
    if (schema.pattern) {
      // 用非锚定正则模拟 JSON Schema 的部分匹配语义：pattern 自带锚点时按原样匹配
      const re = new RegExp(schema.pattern);
      if (!re.test(value)) out.push(`${at}:pattern`);
    }
  }
  if (typeof value === 'number' || Number.isInteger(value)) {
    if (schema.minimum != null && value < schema.minimum) out.push(`${at}:minimum(${schema.minimum})`);
    if (schema.maximum != null && value > schema.maximum) out.push(`${at}:maximum(${schema.maximum})`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) out.push(`${at}:minItems(${schema.minItems})`);
    if (schema.maxItems != null && value.length > schema.maxItems) out.push(`${at}:maxItems(${schema.maxItems})`);
    if (schema.items) value.forEach((item, i) => validateNode(item, schema.items, `${at}[${i}]`, out));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required || []) {
      if (!(key in value)) out.push(`${at || '$'}.${key}:required`);
    }
    const props = schema.properties || {};
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in props)) out.push(`${at || '$'}.${key}:additionalProperty`);
      }
    }
    for (const [key, sub] of Object.entries(props)) {
      if (key in value) validateNode(value[key], sub, `${at || ''}.${key}`.replace(/^\./, ''), out);
    }
  }
  return out;
}

/* ---------------- 六步扫描 ---------------- */

function isBadPath(p) {
  if (typeof p !== 'string' || p.length === 0) return true;
  if (p.startsWith('/') || p.startsWith('\\')) return true;
  if (/^[A-Za-z]:/.test(p)) return true;
  return p.includes('..');
}

function hitSecretPath(p) {
  const s = String(p || '');
  return SECRET_PATHS.find((mark) => s.includes(mark)) || '';
}

function hitSecretText(text) {
  const s = String(text || '');
  return SECRET_PATTERNS.find((p) => p.re.test(s)) || null;
}

function totalBytes(manifest) {
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  const declared = files.reduce((sum, f) => sum + (Number(f && f.bytes) || 0), 0);
  if (declared > 0) return declared;
  const content = Array.isArray(manifest.content) ? manifest.content : [];
  return content.reduce((sum, c) => sum + Buffer.byteLength(String((c && c.text) || ''), 'utf8'), 0);
}

function fail(step, message, detail) {
  return { ok: false, stop: step, error: { code: 'E_VALIDATION', message, detail } };
}

/**
 * 执行六步扫描。
 * @param {object} manifest 待上架 manifest（含可选 content）
 * @param {{assets?: object[], schema?: object}} ctx 现有资产与 schema
 * @returns {{ok:boolean, steps?:object, stop?:string, error?:object, similarity?:{id:string,score:number,state:string}}}
 */
export async function runScan(manifest, ctx = {}) {
  const assets = Array.isArray(ctx.assets) ? ctx.assets : [];
  const schema = ctx.schema || (await loadSchema());

  /* 1. syntax */
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return fail('syntax', 'manifest 必须是 JSON 对象', 'manifest:object');
  }
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  if (files.length === 0) return fail('syntax', 'files 不能为空', 'files:empty');
  for (const f of files) {
    if (isBadPath(f && f.path)) return fail('syntax', 'files[].path 非法', String((f && f.path) || 'files[].path'));
  }
  for (const c of Array.isArray(manifest.content) ? manifest.content : []) {
    if (isBadPath(c && c.path)) return fail('syntax', 'content[].path 非法', String((c && c.path) || 'content[].path'));
  }

  /* 2. fields */
  const errors = validateNode(manifest, schema, '', []);
  if (errors.length > 0) return fail('fields', '字段校验未通过', errors[0]);
  const reusePoints = Array.isArray(manifest.reusePoints) ? manifest.reusePoints : [];
  if (reusePoints.length < 1) return fail('fields', 'reusePoints 至少 1 条', 'reusePoints:minItems(1)');
  if (reusePoints.some((p) => String(p).length > 30)) return fail('fields', 'reusePoints 每条 ≤30 字', 'reusePoints:maxLength(30)');
  if (String(manifest.description || '').length > 80) return fail('fields', 'description ≤80 字', 'description:maxLength(80)');

  /* 3. secret（ADR-008 非私密闸门） */
  for (const f of files) {
    const bad = hitSecretPath(f.path);
    if (bad) return fail('secret', '命中私密路径', `secret:${f.path}`);
  }
  for (const c of Array.isArray(manifest.content) ? manifest.content : []) {
    const badPath = hitSecretPath(c.path);
    if (badPath) return fail('secret', '命中私密路径', `secret:${c.path}`);
    const badText = hitSecretText(c.text);
    if (badText) return fail('secret', `正文命中 ${badText.name}`, `secret:${c.path}`);
  }
  for (const field of ['title', 'description']) {
    const badText = hitSecretText(manifest[field]);
    if (badText) return fail('secret', `正文命中 ${badText.name}`, `secret:${field}`);
  }
  for (const p of reusePoints) {
    const badText = hitSecretText(p);
    if (badText) return fail('secret', `正文命中 ${badText.name}`, 'secret:reusePoints');
  }

  /* 4. scene */
  const hay = `${manifest.title || ''} ${manifest.description || ''} ${(manifest.tags || []).join(' ')}`.toLowerCase();
  if (!SCENE_WORDS.some((w) => hay.includes(w))) {
    return fail('scene', '未命中场景标记，说明写清使用场景再上传', 'scene:no-match');
  }

  /* 5. ratio */
  const bytes = Math.max(totalBytes(manifest), 1);
  const cost = manifest.tokenCost || {};
  const regenerate = Number(cost.regenerate || 0);
  const reuseCost = Number(cost.reuse || 0);
  if (!(regenerate / bytes > RATIO_MIN)) {
    return fail('ratio', `regenerate/bytes 需 >${RATIO_MIN}`, `ratio:${Math.round((regenerate / bytes) * 100) / 100}`);
  }
  if (!(reuseCost < regenerate)) return fail('ratio', 'reuse 必须小于 regenerate', 'ratio:reuse>=regenerate');

  /* 6. similarity */
  const sameId = assets.find((a) => a.id === manifest.id);
  if (sameId) {
    const prev = String(sameId.version || '0.0.0');
    const next = String(manifest.version || '0.0.0');
    if (next.localeCompare(prev, undefined, { numeric: true }) <= 0) {
      return fail('similarity', '同 id 重新上传需版本递增', `similarity:version(${prev})`);
    }
  }
  const match = bestMatch(manifest, assets);
  if (match.score >= DUP_THRESHOLD) {
    return {
      ok: false,
      stop: 'similarity',
      error: { code: 'E_DUPLICATE', message: '库内已有高度相似资产，优先复用', detail: match.id },
      similarity: { id: match.id, score: match.score, state: 'dup' },
    };
  }

  const steps = Object.fromEntries(STEPS.map((s) => [s, 'ok']));
  /* ORD-015 三档（R-24 observe→shadow→enforce）：
     score ≥ DUP → 上面已拦（409，线上契约不动）；
     SHADOW ≤ score < DUP → shadow 模式标 `shadow:<id>`（判但只记不拦，落 shadowOf 供事后统计误判），
                            strict 模式维持旧行为标 `warn:<id>`；
     score < SHADOW → ok。
     scan.similarity 直接承载状态串（不再恒为 'ok'），供回执与审计读取 */
  let state = 'ok';
  if (match.score >= WARN_THRESHOLD) {
    state = similarityMode() === 'strict' ? `warn:${match.id}` : `shadow:${match.id}`;
    steps.similarity = state;
  }
  return { ok: true, steps, similarity: { id: match.id, score: match.score, state } };
}

/** 兼容入口：只取相似度数值（单测用） */
export function scoreOf(a, b) {
  return similarityScore(a, b);
}
