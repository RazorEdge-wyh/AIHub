// ORD-004 验收门：demo 与 smoke-render 是否真的存在且能跑。零依赖。
// 用法：node tools/gate-demo.mjs
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

const needs = ["tools/demo.mjs", "tools/smoke-render.mjs"];
for (const f of needs) ok(`存在 ${f}`, existsSync(join(ROOT, f)));

function run(file, timeout) {
  const r = spawnSync(process.execPath, [file], { cwd: ROOT, encoding: "utf8", timeout });
  const txt = `${r.stdout || ""}${r.stderr || ""}`.trim();
  const tail = txt.split(/\r?\n/).filter(Boolean).slice(-3).join(" / ");
  return { exit: r.status, txt, tail };
}

if (existsSync(join(ROOT, "tools/demo.mjs"))) {
  const d = run("tools/demo.mjs", 180000);
  ok("demo.mjs 退出码 0", d.exit === 0, `exit=${d.exit} ${d.tail}`);
  ok("demo 打印真实统计", /assets=\d+/.test(d.txt) && /saved=\d+/.test(d.txt), d.tail);
  ok("demo 覆盖 install 与 upload", /install/i.test(d.txt) && /upload/i.test(d.txt), d.tail);
  ok("demo 打印 PASS", /PASS/i.test(d.txt), "缺少结论行");
}

if (existsSync(join(ROOT, "tools/smoke-render.mjs"))) {
  const s = run("tools/smoke-render.mjs", 180000);
  ok("smoke-render 退出码 0", s.exit === 0, `exit=${s.exit} ${s.tail}`);
  ok("断言了 live api 态", /live api/.test(s.txt), "没抓到在线态");
  ok("断言了 static fallback 态", /static fallback/.test(s.txt), "没抓到离线兜底态");
  ok("处理了无浏览器的情况", /SKIP/.test(s.txt) || /msedge|chrome/i.test(s.txt), "应给出 SKIP 或浏览器路径");
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
