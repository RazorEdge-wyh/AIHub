// 品牌统一替换工具（ADR-005）：WheelHub/whub → AIHub/ahub
// 用法：node tools/rebrand.mjs [--dry]
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join, extname, relative } from "node:path";

const ROOT = process.cwd();
const DRY = process.argv.includes("--dry");
const SKIP_DIRS = new Set(["node_modules", ".git", "data", "tmp", ".tmp-install", "tools"]);
// 这些文件里的旧名字是有意保留的历史说明（ADR-005 记录改名原因）
const SKIP_FILES = new Set(["docs\\DECISIONS.md", "docs/DECISIONS.md"].map((s) => join(ROOT, s)));
const EXTS = new Set([".html", ".md", ".txt", ".js", ".mjs", ".css", ".json"]);

const RULES = [
  [/wheelhub\.dev/g, "aihub.dev"],
  [/WheelHub/g, "AIHub"],
  [/WHEELHUB/g, "AIHUB"],
  [/\bwhub_sk_/g, "ahub_sk_"],
  [/\bwhub\b/g, "ahub"],
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (EXTS.has(extname(p))) out.push(p);
  }
  return out;
}

let total = 0;
const rows = [];
for (const file of walk(ROOT)) {
  if (SKIP_FILES.has(file)) continue;
  const src = readFileSync(file, "utf8");
  let out = src;
  let hits = 0;
  for (const [re, to] of RULES) {
    const m = out.match(re);
    if (m) hits += m.length;
    out = out.replace(re, to);
  }
  if (hits > 0) {
    total += hits;
    rows.push(`${String(hits).padStart(4)}  ${relative(ROOT, file)}`);
    if (!DRY) writeFileSync(file, out, "utf8");
  }
}
console.log(rows.sort().join("\n"));
console.log(`${DRY ? "[dry] " : ""}files=${rows.length} replacements=${total}`);
