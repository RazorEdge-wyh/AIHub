// 前端数据 + 种子源生成器
// 用法：node tools/gen-frontend-data.mjs
// 产出 assets/js/data.js 里的两个全局：
//   window.AHUB_DATA —— 前端兜底快照（46 条摘要，接口不可用时页面仍可用）
//   window.WH_DATA   —— 种子源（演示资产 14 条元数据；server/seed.mjs 用它重放正文）
// 为什么两个：服务端过去直接解析前端脚本取种子，这不合理；但 seed 的正文是 buildAssetFiles() 合成的，
// 只需要元数据就能重放。于是把"前端快照"和"种子元数据"放在同一份生成物里，来源都是 data/db.json。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const DB = join(ROOT, "data/db.json");
if (!existsSync(DB)) {
  console.error("缺 data/db.json：先跑 node server/seed.mjs");
  process.exit(1);
}
const db = JSON.parse(readFileSync(DB, "utf8"));
// 演示资产的文件清单以 data/demo-files.json 为准（唯一真相源，显式可审）
const INV_PATH = join(ROOT, "data/demo-files.json");
const INV = existsSync(INV_PATH) ? JSON.parse(readFileSync(INV_PATH, "utf8")).assets : {};
const all = db.assets || [];
const demo = all.filter((a) => !String(a.id).startsWith("dev.seed/"));

/* 前端摘要：id / n（一行摘要）/ 类型 / 作者 / 复用数 */
const summaries = all.map((a) => ({
  id: a.id,
  n: [a.title, a.type, `↻${a.reuseCount || 0}`].filter(Boolean).join(" · "),
  title: a.title,
  type: a.type,
  author: a.author,
  reuse: a.reuseCount || 0,
}));

/* 种子元数据：seed.mjs 只认这些字段，正文由 buildAssetFiles() 合成 */
const seedAssets = demo.map((a) => ({
  id: a.id,
  type: a.type,
  title: a.title,
  description: a.description,
  version: a.version || (a.versions && a.versions[0] && a.versions[0].version) || "1.0.0",
  author: a.author,
  dependencies: a.dependencies || [],
  registryDeps: a.registryDeps || [],
  reusePoints: Array.isArray(a.reusePoints) ? a.reusePoints : (a.reusePoints ? [a.reusePoints] : []),
  tokenCost: a.tokenCost || { regenerate: 0, reuse: 0 },
  license: a.license || "MIT",
  tags: a.tags || [],
  reuseCount: a.reuseCount || 0,
  files: (INV[a.id] || (a.files && a.files.length ? a.files : [{ path: "README.md", lang: "md" }]))
    .map((f) => ({ path: f.path, type: f.lang || f.type || "md" })),
  codePreview: a.codePreview,
  createdAt: a.createdAt,
}));
const authors = [...new Set(seedAssets.map((a) => a.author))];

const now = new Date().toISOString();
const body = `// 自动生成，勿手改：node tools/gen-frontend-data.mjs（来源 data/db.json，生成于 ${now}）
// AHUB_DATA = 前端兜底快照（${summaries.length} 条摘要）；WH_DATA = 种子元数据（${seedAssets.length} 条演示资产）
window.AHUB_DATA = ${JSON.stringify({ generatedAt: now, source: "data/db.json", count: summaries.length, assets: summaries })};
window.WH_DATA = ${JSON.stringify({ ASSETS: seedAssets, AUTHORS: authors })};
`;
mkdirSync(join(ROOT, "assets/js"), { recursive: true });
writeFileSync(join(ROOT, "assets/js/data.js"), body, "utf8");
console.log(`[data.js] summaries=${summaries.length} seedAssets=${seedAssets.length} authors=${authors.length} bytes=${Buffer.byteLength(body, "utf8")}`);
