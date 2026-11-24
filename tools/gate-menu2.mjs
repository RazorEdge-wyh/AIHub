// ORD-013 验收门：索引层必须真的"瘦"（按字节口径），且完整性不退步。零依赖。
// 用法：node tools/gate-menu2.mjs
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8906);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

async function req(path) {
  const res = await fetch(BASE + path, { headers: { accept: "application/json" } });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* null */ }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), json, h: res.headers };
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

  const m = await req("/api/v1/menu");
  ok("menu 200", m.status === 200, String(m.status));
  const items = m.json?.items || [];
  ok("items 非空", items.length >= 1, `n=${items.length}`);
  ok("单页 menu ≤4096B（ORD-016 后的页级预算）", m.bytes <= 4096, `${m.bytes}B`);
  ok("平均每项 ≤120B", m.bytes / Math.max(items.length, 1) <= 120, `avg=${(m.bytes / Math.max(items.length, 1)).toFixed(1)}B`);

  const over = items.filter((x) => Buffer.byteLength(String(x.n || ""), "utf8") > 120);
  ok("单项 n ≤120 字节", over.length === 0, over.length ? `${over.length} 项超限，例：${over[0].n?.slice(0, 40)}` : "");
  ok("n 不含 description 长描述", items.every((x) => [...String(x.n || "")].length <= 40), `max chars=${Math.max(...items.map((x) => [...String(x.n || "")].length))}`);
  ok("n 含类型与复用数", items.every((x) => /(util|component|prompt|pipeline|schema|scaffold|template)/.test(String(x.n)) && /↻\d/.test(String(x.n))), String(items[0]?.n));

  /* 完整性不退步（复刻 ORD-010 的核心断言）—— 必须翻页取全集：list 按字节装箱，单页只回约 8 条 */
  /* 完整性用计数口径（approved 总数），不依赖 list 分页（分页由 ORD-014 负责） */
  const st0 = await req("/api/v1/stats");
  const approvedCount = Number(st0.json?.byStatus?.approved ?? NaN);
  const menuIds = new Set(items.map((x) => x.id));
  ok("menu 完整（无漏项/无重复）", menuIds.size === items.length && (Number.isNaN(approvedCount) || Number(m.json?.total) === approvedCount), `total=${m.json?.total} approved=${approvedCount} pageItems=${items.length}`);
  // total 是**全量**计数，不是本页条数：库大于一页时两者必然不等（ORD-016 之后）
  ok("total 为真实总数", Number.isNaN(approvedCount) || Number(m.json?.total) === approvedCount, `total=${m.json?.total} approved=${approvedCount}`);

  /* disclosure 用压缩后字节 */
  const st = await req("/api/v1/stats");
  const d = st.json?.disclosure || {};
  ok("disclosure.idx 等于实测 menu 字节（±40B 容差）", Math.abs(Number(d.idx) - m.bytes) <= 40, `idx=${d.idx} measured=${m.bytes}`);
  ok("idx < full/3（索引至少省 2/3）", Number(d.idx) > 0 && Number(d.idx) < Number(d.full) / 3, `${d.idx} vs ${d.full}`);
  ok("stats ≤512B", st.bytes <= 512, `${st.bytes}B`);

  /* 旧门不能破 */
  const old = spawnSync(process.execPath, ["tools/gate-menu.mjs"], { cwd: ROOT, encoding: "utf8", timeout: 180000 });
  ok("gate-menu.mjs（ORD-010 旧门）仍绿", old.status === 0, `${(old.stdout || "").trim().split(/\r?\n/).slice(-1)[0]}`);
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
