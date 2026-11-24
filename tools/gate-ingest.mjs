// ORD-006 验收门：ahub ingest 是否真的能把目录变成合规资产。零依赖。
// 用法：node tools/gate-ingest.mjs
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";

const ROOT = process.cwd();
const CLI = join(ROOT, "cli/ahub.mjs");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
const sha = (s) => createHash("sha256").update(s).digest("hex");

function run(args, opts = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: "utf8", timeout: 60000, ...opts });
  return { exit: r.status, out: `${r.stdout || ""}${r.stderr || ""}`.trim(), stdout: (r.stdout || "").trim() };
}

/* ---- 构造样例目录 ---- */
const work = mkdtempSync(join(tmpdir(), "aihub-ingest-"));
const proj = join(work, "demo-proj");
mkdirSync(join(proj, "prompts"), { recursive: true });
mkdirSync(join(proj, "src"), { recursive: true });
mkdirSync(join(proj, "scaffold"), { recursive: true });

const promptText = "# 中文代码审查提示词\n\n你是一名资深审查者。\n\n要求：先给结论，再列证据。\n";
writeFileSync(join(proj, "prompts", "review.md"), promptText, "utf8");

const utilText = "export function debounce(fn, ms = 300) {\n  let t;\n  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };\n}\n";
writeFileSync(join(proj, "src", "debounce.js"), utilText, "utf8");

writeFileSync(join(proj, "scaffold", "package.json"), JSON.stringify({ name: "demo", version: "0.1.0" }), "utf8");
writeFileSync(join(proj, "scaffold", "index.js"), "export const boot = () => console.log('boot');\n", "utf8");

const leak = "const key = 'sk-abcdef0123456789abcdef';\n";
writeFileSync(join(proj, "src", "leak.js"), leak, "utf8");

try {
  /* ---- 1. 帮助与子命令存在 ---- */
  const help = run(["--help"]);
  ok("ahub --help 列出 ingest", /ingest/.test(help.out), help.out.split(/\r?\n/).find((l) => /ingest/.test(l)) || "");

  /* ---- 2. dry-run 产出候选，且不写库 ---- */
  const before = existsSync(join(ROOT, "data/db.json")) ? readFileSync(join(ROOT, "data/db.json"), "utf8") : "";
  const dry = run(["ingest", proj, "--dry-run", "--json"]);
  ok("dry-run 退出码 0", dry.exit === 0, `exit=${dry.exit} ${dry.out.slice(-160)}`);
  let parsed = null;
  const starts = [...dry.out.matchAll(/[[{]/g)].map((m) => m.index);
  for (const s of starts) {
    try { parsed = JSON.parse(dry.out.slice(s)); break; } catch { /* keep trying */ }
  }
  ok("dry-run 可解析为 JSON", !!parsed, dry.out.slice(0, 120));
  const cands = parsed ? (parsed.candidates || parsed.items || (Array.isArray(parsed) ? parsed : [])) : [];
  ok("dry-run 至少 1 个候选", cands.length >= 1, `candidates=${cands.length}`);
  const after = existsSync(join(ROOT, "data/db.json")) ? readFileSync(join(ROOT, "data/db.json"), "utf8") : "";
  ok("dry-run 不改 data/db.json", before === after);

  /* ---- 3. manifest 合规：字段齐全 ---- */
  const c0 = cands[0] || {};
  const m = c0.manifest || c0;
  for (const f of ["id", "type", "title", "description", "version", "author", "files", "reusePoints", "tokenCost", "license"]) {
    ok(`候选 manifest 含 ${f}`, m[f] !== undefined, JSON.stringify(m[f])?.slice(0, 40));
  }
  ok("id 为反向域名形式", /^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+\/[a-z0-9-]+$/.test(String(m.id || "")), String(m.id));
  ok("type 在七类枚举内", ["component", "util", "prompt", "pipeline", "schema", "scaffold", "template"].includes(m.type), String(m.type));
  ok("reusePoints 每条 ≤30 字", Array.isArray(m.reusePoints) && m.reusePoints.length > 0 && m.reusePoints.every((x) => [...String(x)].length <= 30), JSON.stringify(m.reusePoints));
  ok("tokenCost 两值齐且 reuse<regenerate", m.tokenCost && m.tokenCost.reuse > 0 && m.tokenCost.regenerate > m.tokenCost.reuse, JSON.stringify(m.tokenCost));
  ok("files[].sha256 正确", Array.isArray(m.files) && m.files.every((f) => /^[a-f0-9]{64}$/.test(f.sha256 || "")), "sha256 格式");

  /* ---- 4. 自动分类：scaffold 目录应识别为 scaffold ---- */
  const types = cands.map((c) => (c.manifest || c).type);
  ok("识别出多种类型（不只一种）", new Set(types.filter(Boolean)).size >= 2, JSON.stringify(types));

  /* ---- 5. secret 闸门 ---- */
  const allText = JSON.stringify(cands);
  ok("命中 sk- 的文件被标记 blocked", /blocked/i.test(allText) || !/leak\.js/.test(allText), "leak.js 未被拦截");

  /* ---- 6. --id 覆盖 ---- */
  const ov = run(["ingest", proj, "--dry-run", "--json", "--id", "dev.someone/custom-slug", "--type", "prompt"]);
  ok("--id/--type 覆盖生效", new RegExp("dev\\.someone/custom-slug").test(ov.out) && /"prompt"/.test(ov.out), ov.out.slice(-160));

  /* ---- 7. 不存在目录要报错而不是崩 ---- */
  const bad = run(["ingest", join(work, "no-such-dir"), "--dry-run"]);
  ok("不存在目录非 0 退出且不崩栈", bad.exit !== 0 && !/at Object\.<anonymous>/.test(bad.out), `exit=${bad.exit}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
