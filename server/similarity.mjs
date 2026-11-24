// 做什么：文本 trigram Jaccard 相似度（W-06），确定性、零依赖、纯函数、可单测
// 依赖什么：无（只用 JS 内置 Set/String）
// 怎么删：删除后 scan 第 6 步与上传去重失效，其余端点不受影响

/** 归一化：小写化并去掉所有空白，保证同一文本不同排版得到同一集合 */
export function normalize(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .replace(/\s+/g, '');
}

/** 生成字符 trigram 集合；不足 3 字符时退化为整串单元素集合 */
export function trigrams(text) {
  const s = normalize(text);
  const set = new Set();
  if (s.length === 0) return set;
  if (s.length < 3) {
    set.add(s);
    return set;
  }
  for (let i = 0; i + 3 <= s.length; i += 1) set.add(s.slice(i, i + 3));
  return set;
}

/** 集合或字符串入参的 Jaccard 系数，交集/并集；空集对空集记 0 */
export function jaccard(a, b) {
  const A = a instanceof Set ? a : trigrams(a);
  const B = b instanceof Set ? b : trigrams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  for (const g of small) if (big.has(g)) inter += 1;
  const union = A.size + B.size - inter;
  return union === 0 ? 0 : inter / union;
}

/** W-06 定义的比对文本：title + description + reusePoints + tags 拼接 */
export function assetText(manifest) {
  const m = manifest || {};
  const points = Array.isArray(m.reusePoints) ? m.reusePoints : [];
  const tags = Array.isArray(m.tags) ? m.tags : [];
  return [m.title || '', m.description || '', ...points, ...tags].join(' ');
}

/** 单值相似度：整段拼接文本的 trigram Jaccard（W-06 阈值判定口径） */
export function similarityScore(a, b) {
  const textA = typeof a === 'string' ? a : assetText(a);
  const textB = typeof b === 'string' ? b : assetText(b);
  return jaccard(trigrams(textA), trigrams(textB));
}

/** 几何平均：用于多字段聚合，任一因子为 0 时整体记 0 */
export function geometricMean(values) {
  const list = (values || []).filter((v) => Number.isFinite(v));
  if (list.length === 0) return 0;
  if (list.some((v) => v <= 0)) return 0;
  const logSum = list.reduce((s, v) => s + Math.log(v), 0);
  return Math.exp(logSum / list.length);
}

/** 四字段几何平均分：标题/描述/复用点/标签各自的 Jaccard 再取几何平均 */
export function fieldScore(a, b) {
  const A = a || {};
  const B = b || {};
  const parts = [
    jaccard(String(A.title || ''), String(B.title || '')),
    jaccard(String(A.description || ''), String(B.description || '')),
    jaccard((A.reusePoints || []).join(' '), (B.reusePoints || []).join(' ')),
    jaccard((A.tags || []).join(' '), (B.tags || []).join(' ')),
  ];
  return geometricMean(parts);
}

/** 在候选资产中取最高相似度，同分时按 id 字典序取最小，保证确定性 */
export function bestMatch(manifest, assets) {
  let best = { id: '', score: 0 };
  const list = Array.isArray(assets) ? assets : [];
  const ranked = list
    .filter((x) => x && x.id !== manifest.id)
    .map((x) => ({ id: x.id, score: similarityScore(manifest, x) }))
    .sort((p, q) => (q.score - p.score) || (p.id < q.id ? -1 : 1));
  if (ranked.length > 0) best = ranked[0];
  return best;
}
