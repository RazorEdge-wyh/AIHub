// ORD-018 验收门：精品种子包——字段一致性、两两不重复、正文是真代码。零依赖、只读。
// 用法：node tools/gate-seedpack.mjs
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const DIR = join(ROOT, "data/seedpack");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");

const sim = await import(pathToFileURL(join(ROOT, "server/similarity.mjs")).href);
const TYPES = ["component", "util", "prompt", "pipeline", "schema", "scaffold", "template"];
const LICENSES = ["MIT", "Apache-2.0", "CC-BY-4.0"];
const SECRET = /sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN PRIVATE KEY/;

ok("存在 data/seedpack 目录", existsSync(DIR));
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json")) : [];
ok("种子文件 ≥30 条", files.length >= 30, `${files.length} 条`);

const entries = [];
const parseErrors = [];
for (const f of files) {
  try {
    const raw = readFileSync(join(DIR, f), "utf8");
    const obj = JSON.parse(raw);
    entries.push({ file: f, manifest: obj.manifest, content: obj.content || [] });
  } catch (e) {
    parseErrors.push(`${f}: ${e.message}`);
  }
}
ok("全部 JSON 可解析", parseErrors.length === 0, parseErrors.slice(0, 2).join("; "));

const bad = { fields: [], files: [], ratio: [], secret: [], sizes: [], ids: [], lic: [] };
for (const e of entries) {
  const m = e.manifest || {};
  for (const k of ["id", "type", "title", "description", "version", "author", "files", "reusePoints", "tokenCost", "license"]) {
    if (m[k] === undefined) bad.fields.push(`${e.file}:${k}`);
  }
  if (!TYPES.includes(m.type)) bad.fields.push(`${e.file}:type=${m.type}`);
  if (!/^dev\.seed\/[a-z0-9-]+$/.test(String(m.id || ""))) bad.ids.push(`${e.file}:${m.id}`);
  if (!LICENSES.includes(m.license)) bad.lic.push(`${e.file}:${m.license}`);
  if (!Array.isArray(m.reusePoints) || m.reusePoints.length < 1 || m.reusePoints.some((x) => [...String(x)].length > 30)) bad.fields.push(`${e.file}:reusePoints`);
  if (!Array.isArray(m.tags) || m.tags.length > 5 || m.tags.some((x) => [...String(x)].length > 12)) bad.fields.push(`${e.file}:tags`);
  if (!/^\d+\.\d+\.\d+$/.test(String(m.version || ""))) bad.fields.push(`${e.file}:version`);
  if ([...String(m.description || "")].length > 80) bad.fields.push(`${e.file}:description-too-long`);

  /* files[] 与 content[] 逐一对应 + sha256 一致 + 正文足够长 */
  const mf = new Map((m.files || []).map((x) => [x.path, x]));
  if (!mf.size) bad.files.push(`${e.file}:no-files`);
  let totalBytes = 0;
  for (const c of e.content) {
    const f = mf.get(c.path);
    if (!f) { bad.files.push(`${e.file}:content-not-listed:${c.path}`); continue; }
    if (f.sha256 !== sha(c.text)) bad.files.push(`${e.file}:sha-mismatch:${c.path}`);
    if (f.bytes !== Buffer.byteLength(c.text, "utf8")) bad.files.push(`${e.file}:bytes-mismatch:${c.path}`);
    if (Buffer.byteLength(c.text, "utf8") < 200) bad.sizes.push(`${e.file}:${c.path}=${Buffer.byteLength(c.text, "utf8")}B`);
    if (SECRET.test(c.text)) bad.secret.push(`${e.file}:${c.path}`);
    totalBytes += Buffer.byteLength(c.text, "utf8");
  }
  for (const p of mf.keys()) if (!e.content.some((c) => c.path === p)) bad.files.push(`${e.file}:file-without-content:${p}`);

  const tc = m.tokenCost || {};
  if (!(Number(tc.regenerate) > Number(tc.reuse) && Number(tc.regenerate) >= totalBytes * 3)) bad.ratio.push(`${e.file}:${tc.regenerate}/${tc.reuse} vs ${totalBytes}B`);
}

ok("必填字段齐全且枚举合法", bad.fields.length === 0, bad.fields.slice(0, 4).join(", "));
ok("files/content 一一对应且 sha256、bytes 一致", bad.files.length === 0, bad.files.slice(0, 4).join(", "));
ok("每条至少一个 ≥200B 的真正文文件", bad.sizes.length === 0, bad.sizes.slice(0, 3).join(", "));
ok("无密钥形态内容", bad.secret.length === 0, bad.secret.slice(0, 2).join(", "));
ok("tokenCost 满足 >3:1 且 reuse<regenerate", bad.ratio.length === 0, bad.ratio.slice(0, 3).join(", "));
ok("id 均为 dev.seed/<slug>", bad.ids.length === 0, bad.ids.slice(0, 3).join(", "));
ok("license 三选一", bad.lic.length === 0, bad.lic.slice(0, 3).join(", "));

/* 七类覆盖：每类 ≥2 */
const typeCount = {};
for (const e of entries) typeCount[e.manifest?.type] = (typeCount[e.manifest?.type] || 0) + 1;
const thin = TYPES.filter((t) => (typeCount[t] || 0) < 2);
ok("七类各 ≥2 条", thin.length === 0, thin.length ? `不足：${thin.map((t) => `${t}=${typeCount[t] || 0}`).join(",")}` : JSON.stringify(typeCount));

/* 两两不重复：相似度 < 0.45 */
let maxPair = { s: 0, a: "", b: "" };
for (let i = 0; i < entries.length; i++) {
  for (let j = i + 1; j < entries.length; j++) {
    const s = sim.similarityScore(sim.assetText(entries[i].manifest), sim.assetText(entries[j].manifest));
    if (s > maxPair.s) maxPair = { s, a: entries[i].file, b: entries[j].file };
  }
}
ok("两两相似度 < 0.45（不重复造轮子）", maxPair.s < 0.45, `max=${maxPair.s.toFixed(4)} ${maxPair.a} ~ ${maxPair.b}`);

/* id 唯一 */
const ids = entries.map((e) => e.manifest?.id);
ok("id 唯一", new Set(ids).size === ids.length, `unique=${new Set(ids).size}/${ids.length}`);

/* 现有种子不被污染：演示资产仍 14 条，且 seedpack 资产已入库（ORD-022 之后） */
const db = JSON.parse(readFileSync(join(ROOT, "data/db.json"), "utf8"));
const dbAssets = db.assets || [];
const demoCount = dbAssets.filter((a) => !String(a.id).startsWith("dev.seed/")).length;
const seedCount = dbAssets.filter((a) => String(a.id).startsWith("dev.seed/")).length;
ok("演示资产仍 14 条", demoCount === 14, `${demoCount} 条`);
ok("seedpack 资产已入库 ≥30", seedCount >= 30, `${seedCount} 条`);

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
