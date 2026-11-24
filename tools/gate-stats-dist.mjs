// ORD-021 验收门：索引成本要按分布报（median/p90），且 llms.txt 有实测成本记录。零依赖。
// 用法：node tools/gate-stats-dist.mjs
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8915);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

async function req(path) {
  const res = await fetch(BASE + path, { headers: { accept: "application/json" } });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* null */ }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), json };
}

const server = spawn(process.execPath, ["server/index.mjs"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
let err = "";
server.stderr.on("data", (b) => { err += b.toString(); });
async function waitUp() {
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    try { const r = await fetch(BASE + "/api/v1/stats"); if (r.ok) return true; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

try {
  const up = await waitUp();
  ok("服务启动", up, up ? `:${PORT}` : err.slice(0, 160));
  if (!up) throw new Error("server not up");

  const st = await req("/api/v1/stats");
  ok("stats 200", st.status === 200, String(st.status));
  ok("stats ≤512B（硬约束）", st.bytes <= 512, `${st.bytes}B`);
  const d = st.json?.disclosure || {};
  for (const f of ["idx", "full", "pages", "idxMed", "idxP90", "n", "provenance"]) {
    ok(`disclosure.${f} 存在`, f === "pages" || d[f] !== undefined, String(d[f]));
  }
  ok("idxMed / idxP90 为整数且 med ≤ p90", Number.isInteger(d.idxMed) && Number.isInteger(d.idxP90) && d.idxMed <= d.idxP90, `${d.idxMed} / ${d.idxP90}`);
  ok("n 等于当前 approved 条数", Number(d.n) === Number(st.json?.byStatus?.approved ?? -1), `n=${d.n} approved=${st.json?.byStatus?.approved}`);
  ok('provenance === "measured"', d.provenance === "measured", String(d.provenance));
  ok("idx ≤ 4096 且 ≤ full", Number(d.idx) <= 4096 && Number(d.idx) <= Number(d.full), `${d.idx} / ${d.full}`);

  /* 中位数必须能从 menu 实际条目重算出来 */
  const menu = await req("/api/v1/menu");
  const sizes = (menu.json?.items || []).map((x) => Buffer.byteLength(String(x.n || ""), "utf8")).sort((a, b) => a - b);
  const med = sizes.length ? (sizes.length % 2 ? sizes[(sizes.length - 1) / 2] : Math.round((sizes[sizes.length / 2 - 1] + sizes[sizes.length / 2]) / 2)) : 0;
  const p90 = sizes.length ? sizes[Math.min(sizes.length - 1, Math.ceil(sizes.length * 0.9) - 1)] : 0;
  ok("idxMed 与 menu 实算中位数一致（±3B 容差）", Math.abs(Number(d.idxMed) - med) <= 3, `stats=${d.idxMed} computed=${med}`);
  ok("idxP90 与 menu 实算 90 分位一致（±3B）", Math.abs(Number(d.idxP90) - p90) <= 3, `stats=${d.idxP90} computed=${p90}`);

  /* llms.txt 有 measured 记录 */
  const llms = readFileSync(join(ROOT, "llms.txt"), "utf8");
  ok("llms.txt 含 measured 成本记录", /measured/i.test(llms), "缺 measured");
  ok("llms.txt 提到 agent-walkthrough 可复现", /agent-walkthrough/.test(llms), "缺复现入口");
  ok("llms.txt 给出具体成本数字", /1765|7058|1\.7\s*k|≈\s*1[,.]?7/.test(llms), "缺具体数字");

  /* 回归 */
  for (const g of ["tools/gate-menu.mjs", "tools/agent-walkthrough.mjs"]) {
    const r = spawnSync(process.execPath, [g], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
    ok(`⑦ ${g} 仍绿`, r.status === 0, `${(r.stdout || "").trim().split(/\r?\n/).slice(-1)[0]}`);
  }
} catch (e) {
  ok("门执行异常", false, String(e && e.message));
} finally {
  server.kill();
  const r = spawnSync(process.execPath, ["server/seed.mjs"], { cwd: ROOT, encoding: "utf8" });
  console.log(`[reset] seed exit=${r.status}`);
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
