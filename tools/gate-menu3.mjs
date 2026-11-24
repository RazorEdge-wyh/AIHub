// ORD-016 验收门：索引层游标分页——现场灌 45 条资产，验证"不重不漏、每页守预算"。
// 用法：node tools/gate-menu3.mjs
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8911);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
const sha = (s) => createHash("sha256").update(s).digest("hex");

const token = (() => {
  const r = spawnSync(process.execPath, [join(ROOT, "cli/ahub.mjs"), "token", "new", "--author", "dev.linh"], { cwd: ROOT, encoding: "utf8" });
  const m = (r.stdout || "").match(/ahub_sk_[0-9a-f]{16,}/);
  return m ? m[0] : "";
})();
const token2 = (() => {
  const r = spawnSync(process.execPath, [join(ROOT, "cli/ahub.mjs"), "token", "new", "--author", "dev.nova"], { cwd: ROOT, encoding: "utf8" });
  const m = (r.stdout || "").match(/ahub_sk_[0-9a-f]{16,}/);
  return m ? m[0] : "";
})();
const authOf = (i) => ({ authorization: "Bearer " + (i % 2 === 0 ? token : token2), "content-type": "application/json" });
const auth = authOf(0);

async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { method: opts.method || "GET", headers: Object.assign({ accept: "application/json" }, opts.headers || {}), body: opts.body });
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

/* 合成 45 条互不相似的资产：每条带唯一 token，保证 trigram 重叠极低 */
function synth(i) {
  const uniq = `zeta${i} omega${i * 7} kappa${i * 13}`;
  const body = `export const v${i} = "${uniq}";\n` + `// ${uniq}\n`.repeat(30);
  return {
    id: `dev.gate/bulk-${String(i).padStart(2, "0")}`,
    type: "util",
    title: `批量合成工具 ${i} ${uniq}`.slice(0, 40),
    description: `${uniq} 批量重命名 前先做 校验 的脚本骨架`.slice(0, 80),
    version: "1.0.0",
    author: "dev.linh",
    files: [{ path: `src/u${i}.ts`, lang: "ts", bytes: Buffer.byteLength(body), sha256: sha(body) }],
    content: [{ path: `src/u${i}.ts`, text: body }],
    reusePoints: [`合成用例 ${i}`],
    tokenCost: { regenerate: Math.max(5000, Buffer.byteLength(body) * 6), reuse: 300 },
    license: "MIT",
    tags: [`合成${i}`],
  };
}

try {
  const up = await waitUp();
  ok("服务启动", up, up ? `:${PORT}` : err.slice(0, 160));
  if (!up) throw new Error("server not up");

  let uploaded = 0;
  for (let i = 0; i < 45; i++) {
    const r = await req("/api/v1/assets", { method: "POST", headers: authOf(i), body: JSON.stringify(synth(i)) });
    if (r.status === 201) uploaded++;
  }
  ok("合成资产上传 ≥40 条（交替双 token 避开 60/min 限流）", uploaded >= 40, `uploaded=${uploaded}`);

  const st = await req("/api/v1/stats");
  const total = Number(st.json?.byStatus?.approved ?? 0);
  ok("approved 总数 ≥ 50", total >= 50, `total=${total}`);

  /* 不带游标：仍守预算，且应截断（有 next） */
  const first = await req("/api/v1/menu");
  ok("第一页 ≤4096B", first.bytes <= 4096, `${first.bytes}B`);
  const firstItems = first.json?.items || [];
  ok("第一页发生截断（items < total）", firstItems.length < total, `items=${firstItems.length} total=${total}`);
  ok("第一页给 next 游标", typeof first.json?.next === "string" && first.json.next.length > 0, String(first.json?.next));
  ok("total 是全量而非本页", Number(first.json?.total) === total, `${first.json?.total} vs ${total}`);

  /* 用游标翻完全集：不重不漏 */
  const seen = new Set();
  let cursor = null;
  let pages = 0;
  let dup = 0;
  let stop = false;
  while (!stop && pages < 40) {
    const r = await req("/api/v1/menu?limit=60" + (cursor ? `&after=${encodeURIComponent(cursor)}` : ""));
    pages++;
    ok(`第 ${pages} 页 ≤4096B`, r.bytes <= 4096, `${r.bytes}B`);
    for (const x of r.json?.items || []) {
      if (seen.has(x.id)) dup++;
      seen.add(x.id);
    }
    cursor = r.json?.next || null;
    if (!cursor) stop = true;
  }
  ok("游标能翻完", stop, `pages=${pages}`);
  ok("翻页不重", dup === 0, `dup=${dup}`);
  ok("翻页不漏（收齐全量）", seen.size === total, `collected=${seen.size} / ${total}`);
  ok("页数合理（≥2）", pages >= 2, `pages=${pages}`);

  /* 非法游标 */
  const bad = await req("/api/v1/menu?after=dev.nobody/nope");
  ok("未知游标 400 E_VALIDATION", bad.status === 400 && bad.json?.code === "E_VALIDATION", `${bad.status} ${bad.json?.code} ${bad.json?.detail || ""}`);

  /* disclosure 契约 */
  const st2 = await req("/api/v1/stats");
  const d = st2.json?.disclosure || {};
  ok("disclosure.idx 是单页字节", Number(d.idx) <= 4096 && Math.abs(Number(d.idx) - first.bytes) <= 40, `idx=${d.idx} first=${first.bytes}`);
  ok("disclosure.pages 存在", Number(d.pages) >= 2, String(d.pages));
  ok("stats ≤512B", st2.bytes <= 512, `${st2.bytes}B`);

  /* 旧门不能破（先把数据复位到 14 条种子：旧门假设索引能装下全量） */
  server.kill();
  spawnSync(process.execPath, ["server/seed.mjs"], { cwd: ROOT, encoding: "utf8" });
  for (const g of ["tools/gate-menu.mjs", "tools/gate-menu2.mjs"]) {
    const r = spawnSync(process.execPath, [g], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
    ok(`${g} 仍绿`, r.status === 0, `${(r.stdout || "").trim().split(/\r?\n/).slice(-1)[0]}`);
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
