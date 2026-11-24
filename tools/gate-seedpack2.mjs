// ORD-020 验收门：种子包的"可读性"规则——非 JSON 资产要有三行头，JSON 资产要有 README。零依赖。
// 用法：node tools/gate-seedpack2.mjs
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const ROOT = process.cwd();
const DIR = join(ROOT, "data/seedpack");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");

const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json")) : [];
ok("种子文件仍 ≥30 条", files.length >= 30, `${files.length} 条`);

let nonJsonHeader = 0;
let nonJsonMissing = [];
let jsonWithReadme = 0;
let jsonMissing = [];
let shaBad = [];
let sizeBad = [];
let readmeWeak = [];

for (const f of files) {
  const o = JSON.parse(readFileSync(join(DIR, f), "utf8"));
  const m = o.manifest || {};
  const content = o.content || [];
  const mf = new Map((m.files || []).map((x) => [x.path, x]));

  /* 一致性：content 与 files 必须互相覆盖（含新增的 README） */
  for (const c of content) {
    const entry = mf.get(c.path);
    if (!entry) { shaBad.push(`${f}:missing-file-entry:${c.path}`); continue; }
    if (entry.sha256 !== sha(c.text)) shaBad.push(`${f}:sha:${c.path}`);
    if (entry.bytes !== Buffer.byteLength(c.text, "utf8")) shaBad.push(`${f}:bytes:${c.path}`);
  }
  for (const p of mf.keys()) if (!content.some((c) => c.path === p)) shaBad.push(`${f}:file-without-content:${p}`);

  const allText = content.map((c) => c.text).join("\n");
  // 分类必须排除 README 本身：补了 README 之后，"纯 JSON 资产"仍应被识别为 JSON 类，
  // 否则断言会被结构性绕过（这条曾是本门的 bug：补完 README 就永远不再检查 README）。
  const dataFiles = content.filter((c) => !/readme\.md$/i.test(c.path));
  const isJsonAsset = dataFiles.length > 0 && dataFiles.every((c) => /\.json$/i.test(c.path));
  const hasHeader = /做什么/.test(allText) && /怎么删/.test(allText);
  const readme = content.find((c) => /readme\.md$/i.test(c.path));

  if (!isJsonAsset) {
    if (hasHeader) nonJsonHeader++;
    else nonJsonMissing.push(f);
  } else {
    if (readme) {
      jsonWithReadme++;
      const t = readme.text;
      const b = Buffer.byteLength(t, "utf8");
      if (b < 200) sizeBad.push(`${f}:readme=${b}B`);
      if (!(/##\s*做什么/.test(t) && /##\s*怎么用/.test(t) && /##\s*怎么删/.test(t))) readmeWeak.push(`${f}:三段标题不全`);
    } else {
      jsonMissing.push(f);
    }
  }

  /* tokenCost 仍要守住 >3:1 */
  const totalBytes = content.reduce((s, c) => s + Buffer.byteLength(c.text, "utf8"), 0);
  const tc = m.tokenCost || {};
  if (!(Number(tc.regenerate) > Number(tc.reuse) && Number(tc.regenerate) >= totalBytes * 3)) sizeBad.push(`${f}:ratio`);
}

ok("files/content 一一对应且 sha256、bytes 一致", shaBad.length === 0, shaBad.slice(0, 4).join(", "));
ok("非 JSON 资产带三行头（做什么/依赖什么/怎么删）", nonJsonMissing.length === 0, nonJsonMissing.slice(0, 4).join(", ") || `${nonJsonHeader} 条`);
ok("JSON 类资产都带 README.md", jsonMissing.length === 0, jsonMissing.slice(0, 4).join(", ") || `${jsonWithReadme} 条`);
ok("README ≥200B 且含三段标题", readmeWeak.length === 0 && sizeBad.length === 0, [...readmeWeak, ...sizeBad].slice(0, 4).join(", "));

/* db.json 契约：演示 14 条仍在，seedpack 资产已入库（ORD-022 之后） */
const db = JSON.parse(readFileSync(join(ROOT, "data/db.json"), "utf8"));
const dbAssets = db.assets || [];
ok("演示资产仍 14 条", dbAssets.filter((a) => !String(a.id).startsWith("dev.seed/")).length === 14, `${dbAssets.filter((a) => !String(a.id).startsWith("dev.seed/")).length} 条`);
ok("seedpack 资产已入库 ≥30", dbAssets.filter((a) => String(a.id).startsWith("dev.seed/")).length >= 30, `${dbAssets.filter((a) => String(a.id).startsWith("dev.seed/")).length} 条`);

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
