// ORD-009 验收门：相似度阈值标定脚本是否真跑出可用结论。零依赖、只读（除临时）。
// 用法：node tools/gate-calibrate.mjs
import { existsSync, readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "tools/calibrate-similarity.mjs");
const DOC = join(ROOT, "docs/SIMILARITY.md");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

ok("存在 tools/calibrate-similarity.mjs", existsSync(SCRIPT));
ok("存在 docs/SIMILARITY.md", existsSync(DOC));
ok("server/similarity.mjs 未被改动（阈值常量仍在 scan 里）", /0\.62/.test(readFileSync(join(ROOT, "server/scan.mjs"), "utf8")) && /0\.45/.test(readFileSync(join(ROOT, "server/scan.mjs"), "utf8")));

function runJson() {
  const r = spawnSync(process.execPath, [SCRIPT, "--json"], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  const txt = `${r.stdout || ""}${r.stderr || ""}`.trim();
  const starts = [...txt.matchAll(/[[{]/g)].map((m) => m.index);
  let parsed = null;
  for (const s of starts) {
    try { parsed = JSON.parse(txt.slice(s)); break; } catch { /* next */ }
  }
  return { exit: r.status, txt, parsed };
}

if (existsSync(SCRIPT)) {
  const dbBefore = existsSync(join(ROOT, "data/db.json")) ? readFileSync(join(ROOT, "data/db.json"), "utf8") : "";
  const a = runJson();
  ok("脚本退出码 0", a.exit === 0, `exit=${a.exit} ${a.txt.slice(-160)}`);
  ok("--json 输出可解析", !!a.parsed, a.txt.slice(0, 120));
  const p = a.parsed || {};
  for (const f of ["positive", "negative", "recommended", "conservative", "f1", "precision", "recall", "curve"]) {
    ok(`输出含 ${f}`, p[f] !== undefined, JSON.stringify(p[f])?.slice(0, 60));
  }
  ok("正样本 ≥20", Number(p.positive) >= 20, String(p.positive));
  ok("负样本 ≥20", Number(p.negative) >= 20, String(p.negative));
  ok("recommended 在 0.40~0.85", Number(p.recommended) >= 0.4 && Number(p.recommended) <= 0.85, String(p.recommended));
  ok("conservative ≥ recommended", Number(p.conservative) >= Number(p.recommended), `${p.conservative} vs ${p.recommended}`);
  ok("f1/precision/recall 在 0~1", [p.f1, p.precision, p.recall].every((x) => Number(x) >= 0 && Number(x) <= 1), `${p.f1}/${p.precision}/${p.recall}`);
  ok("curve 至少 30 个点", Array.isArray(p.curve) && p.curve.length >= 30, `curve=${p.curve?.length}`);

  const b = runJson();
  ok("两次运行结果一致（确定性）", a.txt === b.txt, a.txt === b.txt ? "" : "输出不稳定");
  const dbAfter = existsSync(join(ROOT, "data/db.json")) ? readFileSync(join(ROOT, "data/db.json"), "utf8") : "";
  ok("未改动 data/db.json", dbBefore === dbAfter);
}

if (existsSync(DOC)) {
  const doc = readFileSync(DOC, "utf8");
  ok("文档含样本量", /(positive|正样本)[^\n]{0,20}\d+/i.test(doc), "缺样本量");
  ok("文档含推荐阈值", /\d\.\d{2}/.test(doc), "缺阈值数字");
  ok("文档含方法说明", /方法|method|Jaccard|trigram/i.test(doc));
  ok("文档给出建议（建议/建议维持）", /建议/.test(doc));
  ok("文档 ≥600 字节", statSync(DOC).size >= 600, `${statSync(DOC).size}B`);
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
