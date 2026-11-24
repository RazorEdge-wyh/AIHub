#!/usr/bin/env node
// 做什么：相似度阈值标定（ORD-009 默认模式 + ORD-012 --hard 难样本模式）：用 data/db.json 自家语料构造样本对，
//         sweep 0.30→0.95 输出 precision/recall/f1 曲线，给出 recommended（hard 模式按 A/B/C 三类给出重叠结论）
// 依赖什么：node:fs；server/similarity.mjs 的导出（import，不复制实现）；data/db.json（只读）；不联网、无随机
// 怎么删：删除后只是少一个标定工具，server 契约与阈值不受影响（阈值调整是下一个单的事）

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { similarityScore } from '../server/similarity.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ---------------- 样本构造（全确定性：不随机、不联网） ---------------- */

/** 同义替换表：按序命中前 2 处做替换（「同义替换 2 处」变异） */
const SYNONYMS = [
  ['复用', '重复使用'],
  ['直接', '拿来即可'],
  ['上传', '提交'],
  ['用户', '使用者'],
  ['基于', '通过'],
  ['组件', '构件'],
  ['脚本', '小程序'],
  ['模板', '样板'],
  ['校验', '验证'],
  ['生成', '产出'],
];

/** 三种轻改共用：取 title+description+reusePoints 拼接（与单子口径一致，不含 tags） */
function baseText(a) {
  return [a.title || '', a.description || '', ...(a.reusePoints || [])].join(' ');
}

function mutateSynonym(text) {
  let out = String(text);
  let changed = 0;
  for (const [from, to] of SYNONYMS) {
    if (changed >= 2) break;
    if (out.includes(from)) {
      out = out.replace(from, to);
      changed += 1;
    }
  }
  return out;
}

function mutateReorder(a) {
  // 语序调换：reusePoints → description → title
  return [...(a.reusePoints || []), a.description || '', a.title || ''].join(' ');
}

function mutateAppend(text) {
  return `${text} 本资产已在本地演示环境完整跑通两次，可直接上手试用。`;
}

/** 构造样本对：正 = 每资产 3 对轻改；负 = 同 type 不同资产全部两两组合 */
function buildPairs(assets) {
  const pos = [];
  const neg = [];
  for (const a of assets) {
    const base = baseText(a);
    pos.push({ kind: 'synonym', score: similarityScore(base, mutateSynonym(base)) });
    pos.push({ kind: 'reorder', score: similarityScore(base, mutateReorder(a)) });
    pos.push({ kind: 'append', score: similarityScore(base, mutateAppend(base)) });
  }
  for (let i = 0; i < assets.length; i += 1) {
    for (let j = i + 1; j < assets.length; j += 1) {
      /* 负样本 = 全部两两组合（单子示例 negative=91=C(14,2)）：同 type 与跨 type 均为不应判重的配对 */
      neg.push({ score: similarityScore(baseText(assets[i]), baseText(assets[j])) });
    }
  }
  return { pos, neg };
}

/* ---------------- Sweep 与指标 ---------------- */

const round2 = (x) => Math.round(x * 100) / 100;

/** 0.30 → 0.95 步长 0.01：对每个阈值算 tp/fp/fn → p/r/f1 */
function sweep(posScores, negScores) {
  const curve = [];
  for (let i = 30; i <= 95; i += 1) {
    const t = round2(i / 100);
    const tp = posScores.filter((s) => s >= t).length;
    const fp = negScores.filter((s) => s >= t).length;
    const fn = posScores.length - tp;
    const p = tp + fp > 0 ? tp / (tp + fp) : 0;
    const r = posScores.length > 0 ? tp / posScores.length : 0;
    const f1 = p + r > 0 ? (2 * p * r) / (p + r) : 0;
    curve.push({ t, p: round2(p), r: round2(r), f1: round2(f1), fp, fn });
  }
  return curve;
}

/** recommended：f1 最高；并列区间宽时取区间中点（距正/负分数边界最远，最稳健），保证幂等 */
function pickRecommended(curve) {
  const maxF1 = curve.reduce((m, c) => Math.max(m, c.f1), 0);
  const seg = curve.filter((c) => c.f1 === maxF1);
  const first = seg[0];
  const last = seg[seg.length - 1];
  const mid = Math.round(((first.t + last.t) / 2) * 100) / 100;
  const at = curve.find((c) => c.t === mid) || last;
  return { ...at, interval: [first.t, last.t] };
}

/** conservative：零误判（fp=0）下召回最高的阈值；并列取最高阈值（宁严勿错方向） */
function pickConservative(curve) {
  const maxR = curve.filter((c) => c.fp === 0).reduce((m, c) => Math.max(m, c.r), 0);
  const seg = curve.filter((c) => c.fp === 0 && c.r === maxR);
  return seg.length > 0 ? seg[seg.length - 1] : null;
}

/* ---------------- ORD-012 --hard 模式：A/B/C 三类难样本 ---------------- */

const round4 = (x) => Math.round(x * 10000) / 10000;

/** 措辞改写表（确定性）：B 类用，保持语义、完全换措辞 */
const REWRITES = [
  ['防抖', '连续触发合并为一次'],
  ['请求', '调用'],
  ['列表页', '集合页'],
  ['输入', '录入'],
  ['搜索', '检索'],
  ['缓存', '暂存'],
  ['上传', '入库'],
  ['重试', '失败再试'],
  ['退避', '间隔递增'],
  ['格式化', '排版整理'],
  ['字节数', '容量大小'],
  ['空状态', '无内容占位'],
  ['数据清洗', '数据整理'],
  ['代码审查', '代码检视'],
  ['预算', '开销上限'],
  ['会话', '登录态'],
  ['鉴权', '身份核验'],
  ['错误码', '异常编号'],
  ['日志', '运行记录'],
  ['文档', '说明材料'],
  ['落地页', '承接页'],
  ['脚手架', '工程骨架'],
  ['小程序', '轻应用'],
  ['组件', '部件'],
  ['钩子', '挂接函数'],
];

/** tags 换掉一半用的通用池（确定性取用） */
const TAG_POOL = ['复用方案', '替代实现', '改写版', '同域工具', '另一写法', '功能等价'];

/** 表全量替换（非只前 2 处）：B 类要「完全不同的措辞」 */
function rewriteText(t) {
  let out = String(t || '');
  for (const [from, to] of REWRITES) out = out.split(from).join(to);
  return out;
}

/** A 类轻改变体（manifest 形状，走与线上一致的 assetText 口径）：同义替换 / 语序调换 */
function variantA(a, kind) {
  if (kind === 'synonym') {
    return {
      title: mutateSynonym(a.title || ''),
      description: mutateSynonym(a.description || ''),
      reusePoints: (a.reusePoints || []).map((p) => mutateSynonym(p)),
      tags: a.tags || [],
    };
  }
  /* reorder：title/description 互换 + 复用点倒序 */
  return {
    title: a.description || '',
    description: a.title || '',
    reusePoints: [...(a.reusePoints || [])].reverse(),
    tags: a.tags || [],
  };
}

/** B 类改写变体：title 保留（同一功能名），description 换措辞，reusePoints 全部换措辞，tags 换掉一半 */
function variantB(a, deep) {
  const tags = (a.tags || []).map((t, i) => (i % 2 === 1 ? TAG_POOL[(i + (deep ? 3 : 0)) % TAG_POOL.length] : t));
  const points = (a.reusePoints || []).map((p) => rewriteText(p));
  return {
    title: a.title || '',
    description: deep ? `另一套写法：${rewriteText(a.description || '')}` : rewriteText(a.description || ''),
    reusePoints: deep ? [...points].reverse() : points,
    tags,
  };
}

/** C 类难负样本对：同 type（14 条种子里仅 2 对共享 tag，故放宽为「同 type 或共享 ≥1 tag」并集口径） */
function buildHardPairs(assets) {
  const A = [];
  const B = [];
  const C = [];
  for (const a of assets) {
    A.push({ score: similarityScore(a, variantA(a, 'synonym')) });
    A.push({ score: similarityScore(a, variantA(a, 'reorder')) });
    B.push({ score: similarityScore(a, variantB(a, false)) });
    B.push({ score: similarityScore(a, variantB(a, true)) });
  }
  for (let i = 0; i < assets.length; i += 1) {
    for (let j = i + 1; j < assets.length; j += 1) {
      const x = assets[i];
      const y = assets[j];
      const sameType = x.type === y.type;
      const tx = new Set(x.tags || []);
      const shareTag = (y.tags || []).some((t) => tx.has(t));
      if (sameType || shareTag) C.push({ score: similarityScore(x, y) });
    }
  }
  return { A, B, C };
}

/** 类统计：n / mean / min / max（4 位小数，确定性输出） */
function statsOf(list) {
  const s = list.map((x) => x.score);
  const n = s.length;
  const mean = n > 0 ? s.reduce((sum, v) => sum + v, 0) / n : 0;
  return { n, mean: round4(mean), min: n > 0 ? round4(Math.min(...s)) : 0, max: n > 0 ? round4(Math.max(...s)) : 0 };
}

/** hard 模式 recommended：B/C 可分→边界中点；重叠→B recall≥0.8 下 fpC 最少（并列取更高阈值） */
function pickHardRecommended(bScores, cScores, B, C) {
  const sep = B.min > C.max;
  if (sep) {
    const mid = Math.round(((B.min + C.max) / 2) * 100) / 100;
    return { t: mid, note: `B 与 C 完全可分：取 B.min(${B.min}) 与 C.max(${C.max}) 的边界中点 ${mid}` };
  }
  let best = null;
  for (let i = 30; i <= 95; i += 1) {
    const t = round2(i / 100);
    const recallB = bScores.filter((s) => s >= t).length / Math.max(bScores.length, 1);
    if (recallB < 0.8) continue;
    const fpC = cScores.filter((s) => s >= t).length;
    if (!best || fpC <= best.fpC) best = { t, fpC, recallB: round2(recallB) };
  }
  if (!best) {
    /* 兜底：没有任何阈值能让 B 召回 ≥0.8 —— 取 fpC 全局最少中召回最高的阈值 */
    for (let i = 30; i <= 95; i += 1) {
      const t = round2(i / 100);
      const fpC = cScores.filter((s) => s >= t).length;
      const recallB = round2(bScores.filter((s) => s >= t).length / Math.max(bScores.length, 1));
      if (!best || fpC < best.fpC || (fpC === best.fpC && recallB > best.recallB)) best = { t, fpC, recallB };
    }
    return { t: best.t, note: `存在不可分样本：B 召回无法达到 0.8，取 fpC 最少且召回最高的阈值 ${best.t}（fpC=${best.fpC}）` };
  }
  return { t: best.t, note: `存在不可分样本：B/C 重叠，取 B recall≥0.8（${best.recallB}）下 fpC 最少（${best.fpC}）的阈值` };
}

/** --hard 主输出（人类模式表格 + --json 契约见 ORD-012 步骤 6） */
function hardMode(assets, jsonOut) {
  const { A, B, C } = buildHardPairs(assets);
  const sa = statsOf(A);
  const sb = statsOf(B);
  const sc = statsOf(C);
  const bScores = B.map((x) => x.score);
  const cScores = C.map((x) => x.score);
  const overlap = sb.min <= sc.max;
  const rec = pickHardRecommended(bScores, cScores, sb, sc);
  const result = {
    mode: 'hard',
    A: sa,
    B: sb,
    C: sc,
    overlap,
    recommended: rec.t,
    note: `${rec.note}（对照现值 0.62）`,
  };
  if (jsonOut) {
    console.log(JSON.stringify(result));
    return;
  }
  console.log(`[calibrate:hard] A=${sa.n} B=${sb.n} C=${sc.n}（评分口径：assetText = title+description+reusePoints+tags，与线上一致）`);
  for (const [name, s] of [['A 轻改正样本', sa], ['B 改写正样本', sb], ['C 难负样本', sc]]) {
    console.log(`[spread]    ${name} n=${s.n} min=${s.min.toFixed(4)} mean=${s.mean.toFixed(4)} max=${s.max.toFixed(4)}`);
  }
  console.log(`[overlap]   ${overlap ? '存在重叠（B.min ≤ C.max）' : '可分（B.min > C.max）'}`);
  /* hard sweep：正=A+B，负=C，对每个 0.05 档算 p/r/f1，供文档写「数字依据」 */
  const hardCurve = sweep([...A, ...B].map((x) => x.score), cScores);
  console.log('  t      p      r     f1    fp   fn');
  for (const c of hardCurve) {
    if ((c.t * 100) % 5 === 0 || c.t === rec.t || c.t === 0.62 || c.t === 0.45) {
      const mark = c.t === rec.t ? ' ← recommended' : c.t === 0.62 ? ' ← 现值 DUP' : c.t === 0.45 ? ' ← 现值 WARN' : '';
      console.log(`  ${c.t.toFixed(2)}  ${c.p.toFixed(2)}  ${c.r.toFixed(2)}  ${c.f1.toFixed(2)}  ${String(c.fp).padStart(3)}  ${String(c.fn).padStart(3)}${mark}`);
    }
  }
  console.log(`[recommend] recommended=${rec.t}  ${rec.note}`);
  console.log('[current]   server/scan.mjs DUP_THRESHOLD=0.62 WARN_THRESHOLD=0.45');
}

/* ---------------- 主流程 ---------------- */

function main() {
  const dbPath = path.join(ROOT, 'data', 'db.json');
  const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  const assets = Array.isArray(db.assets) ? db.assets : [];
  if (assets.length === 0) {
    console.error('[error] data/db.json 没有资产可标定');
    process.exit(1);
  }

  /* ORD-012：--hard 难样本模式（A 轻改 / B 改写 / C 难负），默认模式向后兼容 */
  if (process.argv.includes('--hard')) {
    hardMode(assets, process.argv.includes('--json'));
    return;
  }

  const { pos, neg } = buildPairs(assets);
  const posScores = pos.map((x) => x.score);
  const negScores = neg.map((x) => x.score);
  const curve = sweep(posScores, negScores);
  const rec = pickRecommended(curve);
  const con = pickConservative(curve);

  const result = {
    positive: pos.length,
    negative: neg.length,
    recommended: rec ? rec.t : null,
    conservative: con ? con.t : null,
    f1: rec ? rec.f1 : 0,
    precision: rec ? rec.p : 0,
    recall: rec ? rec.r : 0,
    curve: curve.map(({ t, p, r }) => ({ t, p, r })),
  };

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(result));
    return;
  }

  console.log(`[calibrate] positive=${pos.length} negative=${neg.length}`);
  console.log('[calibrate] 样本来源：data/db.json 全部资产（正=3 种轻改；负=全部两两配对，含跨 type）');
  const show = (arr, name) => {
    const mn = Math.min(...arr);
    const mx = Math.max(...arr);
    console.log(`[spread]    ${name} min=${mn.toFixed(4)} max=${mx.toFixed(4)}`);
  };
  show(posScores, 'positive');
  show(negScores, 'negative');
  console.log('  t      p      r     f1    fp   fn');
  for (const c of curve) {
    if ((c.t * 100) % 5 === 0 || c.t === rec?.t || c.t === con?.t) {
      const mark = c.t === rec?.t ? ' ← recommended' : c.t === con?.t ? ' ← conservative' : '';
      console.log(`  ${c.t.toFixed(2)}  ${c.p.toFixed(2)}  ${c.r.toFixed(2)}  ${c.f1.toFixed(2)}  ${String(c.fp).padStart(3)}  ${String(c.fn).padStart(3)}${mark}`);
    }
  }
  console.log(`[recommend] recommended=${rec ? rec.t : 'n/a'}（f1=${rec ? rec.f1 : 'n/a'}）  conservative=${con ? con.t : 'n/a'}（零误判下最高召回）`);
  console.log('[current]   server/scan.mjs DUP_THRESHOLD=0.62 WARN_THRESHOLD=0.45');
}

main();
