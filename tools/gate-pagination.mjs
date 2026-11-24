// ORD-014 验收门：list 分页必须能翻到全集，且不破坏字节预算。零依赖。
// 用法：node tools/gate-pagination.mjs
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8907);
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
  const total = Number(st.json?.byStatus?.approved ?? st.json?.assets ?? 0);
  ok("stats 可用", total > 0, `approved=${total}`);

  /* 1. 逐页翻，必须收集到全集且无重复 */
  const seen = new Set();
  let pages = 0;
  let dup = 0;
  for (let page = 1; page <= 12; page++) {
    const r = await req(`/api/v1/assets?size=8&page=${page}`);
    const items = r.json?.items || [];
    pages++;
    ok(`第 ${page} 页 ≤2048B`, r.bytes <= 2048, `${r.bytes}B`);
    ok(`第 ${page} 页 total 一致`, Number(r.json?.total) === total, `total=${r.json?.total}`);
    for (const x of items) {
      if (seen.has(x.id)) dup++;
      seen.add(x.id);
    }
    if (items.length === 0) break;
  }
  ok("翻页能取到全集", seen.size === total, `collected=${seen.size} / ${total}`);
  ok("翻页无重复", dup === 0, `dup=${dup}`);
  ok("页数合理（≥2）", pages >= 2, `pages=${pages}`);

  /* 1b. 关键场景：size 大于"装箱能装下的条数"时（如 size=50 实际只装 8 条），
     若下一页 offset 按 requested size 前进（50），会跳过被裁掉的 6 条 → 永远取不到。 */
  for (const size of [50, 20]) {
    const got = new Set();
    for (let page = 1; page <= 12; page++) {
      const r = await req(`/api/v1/assets?size=${size}&page=${page}`);
      const items = r.json?.items || [];
      for (const x of items) got.add(x.id);
      if (items.length === 0) break;
    }
    ok(`size=${size} 翻页仍能取全集（装箱裁页不许跳条）`, got.size === total, `collected=${got.size} / ${total}`);
  }

  /* 2. page=2 不能是空页（14 条 / size=8 时第 2 页必有内容） */
  const p2 = await req("/api/v1/assets?size=8&page=2");
  ok("page=2 非空（当总量>size 时）", total <= 8 || (p2.json?.items || []).length > 0, `n=${(p2.json?.items || []).length}`);

  /* 3. 越界页：空数组但 total 不变 */
  const beyond = await req("/api/v1/assets?size=8&page=99");
  ok("越界页返回空数组", (beyond.json?.items || []).length === 0, `n=${(beyond.json?.items || []).length}`);
  ok("越界页 total 不变", Number(beyond.json?.total) === total, String(beyond.json?.total));
  ok("越界页仍 200", beyond.status === 200, String(beyond.status));

  /* 4. size 上限 50 */
  const big = await req("/api/v1/assets?size=999");
  ok("size 超限被钳到 50", Number(big.json?.size) <= 50, `size=${big.json?.size}`);

  /* 5. 与 q 组合时 offset 仍基于过滤后的全集 */
  const q = await req("/api/v1/assets?q=" + encodeURIComponent("防抖") + "&size=1&page=1");
  const q2 = await req("/api/v1/assets?q=" + encodeURIComponent("防抖") + "&size=1&page=2");
  const qTotal = Number(q.json?.total || 0);
  ok("q 过滤后 total 一致", Number(q2.json?.total) === qTotal, `${q.json?.total} vs ${q2.json?.total}`);
  if (qTotal >= 2) {
    const a = (q.json?.items || [])[0]?.id;
    const b = (q2.json?.items || [])[0]?.id;
    ok("q 下第 2 页与第 1 页不重复", a && b && a !== b, `${a} / ${b}`);
  } else {
    ok("q 下第 2 页与第 1 页不重复", true, "样本不足，跳过");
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
