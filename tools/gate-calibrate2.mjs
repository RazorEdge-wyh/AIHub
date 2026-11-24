// ORD-012 验收门：标定 v2（难样本）是否真的区分了 A/B/C 三类并给出有依据的阈值。零依赖。
// 用法：node tools/gate-calibrate2.mjs
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "tools/calibrate-similarity.mjs");
const DOC = join(ROOT, "docs/SIMILARITY.md");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

ok("存在 tools/calibrate-similarity.mjs", existsSync(SCRIPT));
ok("server/scan.mjs 阈值未被改动", /0\.62/.test(readFileSync(join(ROOT, "server/scan.mjs"), "utf8")) && /0\.45/.test(readFileSync(join(ROOT, "server/scan.mjs"), "utf8")));

function run(args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: "utf8", timeout: 180000 });
  const txt = `${r.stdout || ""}${r.stderr || ""}`.trim();
  let parsed = null;
  const starts = [...txt.matchAll(/[[{]/g)].map((m) => m.index);
  for (const s of starts) { try { parsed = JSON.parse(txt.slice(s)); break; } catch { /* next */ } }
  return { exit: r.status, txt, parsed };
}

if (existsSync(SCRIPT)) {
  /* 向后兼容：默认模式仍能跑 */
  const base = run(["--json"]);
  ok("默认模式仍可用", base.exit === 0 && base.parsed?.positive >= 20, `exit=${base.exit}`);

  /* --hard 模式 */
  const hard = run(["--hard", "--json"]);
  ok("--hard 退出码 0", hard.exit === 0, `exit=${hard.exit} ${hard.txt.slice(-160)}`);
  ok("--hard 输出可解析", !!hard.parsed, hard.txt.slice(0, 120));
  const p = hard.parsed || {};
  ok('mode=="hard"', p.mode === "hard", String(p.mode));
  for (const cat of ["A", "B", "C"]) {
    ok(`含 ${cat} 类统计`, p[cat] && Number(p[cat].n) > 0, JSON.stringify(p[cat] || {}));
  }
  ok("A/B/C 都有 mean/min/max", ["A", "B", "C"].every((c) => p[c] && p[c].mean !== undefined && p[c].min !== undefined && p[c].max !== undefined));
  ok("B 类（改写正样本）≥2×资产数", Number(p.B?.n) >= 28, String(p.B?.n));
  ok("C 类（难负样本）≥10", Number(p.C?.n) >= 10, String(p.C?.n));
  ok("给出 overlap 布尔", typeof p.overlap === "boolean", String(p.overlap));
  ok("给出 recommended 数值", Number(p.recommended) > 0.2 && Number(p.recommended) <= 0.95, String(p.recommended));
  ok("给出 note 说明", typeof p.note === "string" && p.note.length > 0, String(p.note || "").slice(0, 60));
  ok("B 平均分高于 C 平均分", Number(p.B?.mean) > Number(p.C?.mean), `B=${p.B?.mean} C=${p.C?.mean}`);

  const hard2 = run(["--hard", "--json"]);
  ok("--hard 两次输出一致", hard.txt === hard2.txt);
}

if (existsSync(DOC)) {
  const doc = readFileSync(DOC, "utf8");
  ok("文档含 v2/难样本小节", /v2|难样本|hard/i.test(doc));
  ok("文档写了重叠结论", /重叠|overlap|不可分/i.test(doc));
  ok("文档写了局限（样本量/14 条）", /局限|样本量|14\s*条|N\s*(很小|小)/.test(doc));
  ok("文档有具体建议数字", /\d\.\d{2}/.test(doc));
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
