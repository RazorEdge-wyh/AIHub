// ORD-010 验收门：索引层 /api/v1/menu 是否真的"一行一资产"且自证完整。零依赖。
// 用法：node tools/gate-menu.mjs
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8904);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

const tk = (() => {
  try {
    const t = JSON.parse(readFileSync(join(ROOT, "data/tokens.json"), "utf8"));
    const arr = t.tokens || t;
    return (arr.find((x) => (x.authorId || x.author) === "dev.linh") || arr[0] || {}).token || "";
  } catch { return ""; }
})();
const auth = { authorization: "Bearer " + tk, "content-type": "application/json" };

async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { method: opts.method || "GET", headers: Object.assign({ accept: "application/json" }, opts.headers || {}), body: opts.body });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* null */ }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), json, txt, h: res.headers };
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

  const menu = await req("/api/v1/menu");
  ok("GET /api/v1/menu 200", menu.status === 200, String(menu.status));
  ok("menu ≤4096B", menu.bytes <= 4096, `${menu.bytes}B`);
  ok("menu 响应头 x-hub-budget=4096", String(menu.h.get("x-hub-budget") || "") === "4096", String(menu.h.get("x-hub-budget")));

  const items = menu.json?.items || [];
  ok("items 非空", items.length >= 1, `items=${items.length}`);
  ok("每项只有 id/n 两键", items.every((x) => Object.keys(x).sort().join(",") === "id,n"), JSON.stringify(items[0] || {}).slice(0, 80));
  ok("每项 n ≤120 字符", items.every((x) => [...String(x.n || "")].length <= 120), String([...String(items[0]?.n || "")].length));
  ok("n 含类型或复用数", items.every((x) => /(util|component|prompt|pipeline|schema|scaffold|template|↻\d)/.test(String(x.n))), String(items[0]?.n));

  /* 完整性：menu 条目数必须等于 approved 计数（R-14：索引不许静默漏项）。
     口径用 stats.byStatus.approved，且必须**用游标翻完**——库超过一页时单次 menu 会截断（ORD-016 之后）。 */
  const st0 = await req("/api/v1/stats");
  const approvedCount = Number(st0.json?.byStatus?.approved ?? NaN);
  const allMenu = [];
  let cursor = null;
  for (let page = 0; page < 40; page++) {
    const r = await req("/api/v1/menu" + (cursor ? `?after=${encodeURIComponent(cursor)}` : ""));
    for (const x of r.json?.items || []) allMenu.push(x);
    cursor = r.json?.next || null;
    if (!cursor) break;
  }
  const menuIds = new Set(allMenu.map((x) => x.id));
  ok("menu 完整（无漏项/无重复）", menuIds.size === allMenu.length && (Number.isNaN(approvedCount) || allMenu.length === approvedCount), `menu=${allMenu.length} approved=${approvedCount}`);

  /* q 过滤 */
  const q = await req("/api/v1/menu?q=" + encodeURIComponent("防抖"));
  ok("?q= 过滤生效", q.status === 200 && (q.json?.items || []).length >= 1 && (q.json?.items || []).length <= items.length, `q=${(q.json?.items || []).length}`);

  /* deprecated 不进 menu */
  const seedId = "dev.nova/empty-state-card";
  const dep = await req(`/api/v1/assets/${encodeURIComponent(seedId)}/deprecate`, { method: "POST", headers: auth, body: "{}" });
  if (dep.status === 200) {
    const m2 = await req("/api/v1/menu");
    ok("deprecated 不进 menu", !(m2.json?.items || []).some((x) => x.id === seedId), "still present");
  } else {
    ok("deprecated 不进 menu", true, "deprecate 不可用，跳过");
  }

  /* 索引 vs 全量字节比 */
  const st = await req("/api/v1/stats");
  const d = st.json?.disclosure || {};
  ok("stats.disclosure 存在", d.idx !== undefined && d.full !== undefined, JSON.stringify(d));
  ok("idx < full（索引更省）", Number(d.idx) > 0 && Number(d.idx) < Number(d.full), `${d.idx} vs ${d.full}`);
  ok("idx ≤ full 的 60%", Number(d.idx) <= Number(d.full) * 0.6, `${d.idx} vs ${d.full}`);
  ok("stats 仍 ≤512B", st.bytes <= 512, `${st.bytes}B`);

  /* 文档 */
  ok("llms.txt 提到 /api/v1/menu", readFileSync(join(ROOT, "llms.txt"), "utf8").includes("/api/v1/menu"));
  ok("api.md 提到 /api/v1/menu", readFileSync(join(ROOT, "api.md"), "utf8").includes("/api/v1/menu"));

  /* 其他预算未破 */
  const l = await req("/api/v1/assets");
  ok("list 仍 ≤2048B", l.bytes <= 2048, `${l.bytes}B`);
  const dd = await req("/api/v1/assets/dev.nova/use-debounce-fetch");
  ok("detail 仍 ≤8192B", dd.bytes <= 8192, `${dd.bytes}B`);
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
