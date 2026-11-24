// ORD-019 验收门：事件日志 v2 —— 三种读模式并存，默认不变，fold 与 db 等价。零依赖。
// 用法：node tools/gate-events2.mjs
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8914);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { method: opts.method || "GET", headers: Object.assign({ accept: "application/json" }, opts.headers || {}) });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* null */ }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), json, txt, h: res.headers };
}
function startServer(env = {}) {
  return spawn(process.execPath, ["server/index.mjs"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), ...env }, stdio: ["ignore", "pipe", "pipe"] });
}
async function waitUp() {
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    try { const r = await fetch(BASE + "/api/v1/stats"); if (r.ok) return true; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}
async function modeSnapshot() {
  const ids = new Set();
  for (let page = 1; page <= 12; page++) {
    const r = await req(`/api/v1/assets?size=50&page=${page}`);
    const items = r.json?.items || [];
    for (const x of items) ids.add(x.id);
    if (items.length === 0 || ids.size >= Number(r.json?.total || 0)) break;
  }
  const st = await req("/api/v1/stats");
  return { ids: [...ids].sort(), stats: st.json };
}

let server = startServer(); // 默认 db 模式
let dbSnap = null;
try {
  ok("① 默认模式服务启动", await waitUp(), `:${PORT}`);
  const h1 = await req("/api/v1/stats");
  ok("① 默认模式响应头 x-events-mode=db", String(h1.h.get("x-events-mode") || "") === "db", String(h1.h.get("x-events-mode")));
  dbSnap = await modeSnapshot();
  ok("① 默认模式能取到资产", dbSnap.ids.length > 0, `${dbSnap.ids.length} 条`);

  /* shadow 模式 */
  server.kill();
  await new Promise((r) => setTimeout(r, 500));
  server = startServer({ EVENTS_MODE: "shadow" });
  ok("② shadow 模式服务启动", await waitUp());
  const sh = await req("/api/v1/stats");
  ok("② 响应头 x-events-mode=shadow", String(sh.h.get("x-events-mode") || "") === "shadow", String(sh.h.get("x-events-mode")));
  ok("② 响应头 x-events-check=match（干净状态）", String(sh.h.get("x-events-check") || "") === "match", String(sh.h.get("x-events-check")));
  const shadowSnap = await modeSnapshot();
  ok("② shadow 结果与 db 模式一致（assets）", JSON.stringify(shadowSnap.ids) === JSON.stringify(dbSnap.ids), `db=${dbSnap.ids.length} shadow=${shadowSnap.ids.length}`);
  ok("② shadow stats 与 db 一致", JSON.stringify(shadowSnap.stats) === JSON.stringify(dbSnap.stats), "stats 不一致");

  /* fold 模式 */
  server.kill();
  await new Promise((r) => setTimeout(r, 500));
  server = startServer({ EVENTS_MODE: "fold" });
  ok("③ fold 模式服务启动", await waitUp());
  const fd = await req("/api/v1/stats");
  ok("③ 响应头 x-events-mode=fold", String(fd.h.get("x-events-mode") || "") === "fold", String(fd.h.get("x-events-mode")));
  const foldSnap = await modeSnapshot();
  ok("③ fold 结果与 db 一致（assets 集合）", JSON.stringify(foldSnap.ids) === JSON.stringify(dbSnap.ids), `db=${dbSnap.ids.length} fold=${foldSnap.ids.length}`);
  ok("③ fold stats 与 db 一致", JSON.stringify(foldSnap.stats) === JSON.stringify(dbSnap.stats), "stats 不一致");
  const det = await req("/api/v1/assets/dev.nova/use-debounce-fetch");
  ok("③ fold 模式下 detail 可用", det.status === 200 && det.json?.files?.length > 0, `${det.status}`);

  /* 默认行为零变化（用默认模式再取一次 stats，与 dbSnap 比） */
  server.kill();
  await new Promise((r) => setTimeout(r, 500));
  server = startServer();
  await waitUp();
  const again = await modeSnapshot();
  ok("④ 默认模式行为零变化", JSON.stringify(again.stats) === JSON.stringify(dbSnap.stats) && JSON.stringify(again.ids) === JSON.stringify(dbSnap.ids));

  /* 事件链仍自洽 */
  const chk = spawnSync(process.execPath, ["tools/rebuild-events.mjs", "--check"], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  ok("⑤ rebuild-events --check 仍 match", chk.status === 0 && /match/i.test(chk.stdout || ""), `${(chk.stdout || "").trim().split(/\r?\n/).slice(-1)[0]}`);

  /* llms.txt 口径同步 */
  const llms = readFileSync(join(ROOT, "llms.txt"), "utf8");
  ok("⑥ llms.txt 提到 menu 的 4096B 单页预算", /4096/.test(llms), "缺 4096");
  ok("⑥ llms.txt 提到 ?after= 游标", /\?after=|after=/.test(llms), "缺游标说明");
  ok("⑥ llms.txt 提到 disclosure.pages", /pages/i.test(llms), "缺 pages");

  /* 旧门不能破 */
  for (const g of ["tools/gate-events.mjs", "tools/gate-lifecycle.mjs"]) {
    const r = spawnSync(process.execPath, [g], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
    ok(`⑦ ${g} 仍绿`, r.status === 0, `${(r.stdout || "").trim().split(/\r?\n/).slice(-1)[0]}`);
  }
} catch (e) {
  ok("门执行异常", false, String(e && e.message));
} finally {
  try { server.kill(); } catch { /* ignore */ }
  const r = spawnSync(process.execPath, ["server/seed.mjs"], { cwd: ROOT, encoding: "utf8" });
  console.log(`[reset] seed exit=${r.status}`);
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
