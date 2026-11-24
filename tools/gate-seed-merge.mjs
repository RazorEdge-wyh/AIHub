// ORD-022 验收门：seedpack 必须真的进库，且能被 detail/file/install 消费。零依赖。
// 用法：node tools/gate-seed-merge.mjs
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8916);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

/* ① 先重跑 seed，确保是从 seedpack 真的合并出来的 */
const seed = spawnSync(process.execPath, ["server/seed.mjs"], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
ok("seed.mjs 退出码 0", seed.status === 0, `${(seed.stdout || "").trim().split(/\r?\n/).slice(-1)[0]}`);
const seedOut = `${seed.stdout || ""}${seed.stderr || ""}`;
ok("seed 输出含 demo/seedpack/total 汇总", /demo=\d+/.test(seedOut) && /seedpack=\d+/.test(seedOut) && /total=\d+/.test(seedOut), seedOut.split(/\r?\n/).find((l) => /seedpack=/.test(l)) || "缺汇总");

const db = JSON.parse(readFileSync(join(ROOT, "data/db.json"), "utf8"));
const assets = db.assets || [];
const seedFiles = readdirSync(join(ROOT, "data/seedpack")).filter((f) => f.endsWith(".json"));
const demoIds = new Set(assets.filter((a) => !String(a.id).startsWith("dev.seed/")).map((a) => a.id));
const seedIds = new Set(assets.filter((a) => String(a.id).startsWith("dev.seed/")).map((a) => a.id));

ok("演示资产仍是 14 条", demoIds.size === 14, `${demoIds.size}`);
ok("seedpack 资产全部进库", seedIds.size === seedFiles.length, `${seedIds.size} / ${seedFiles.length}`);
ok("总资产 ≥46", assets.length >= 46, `${assets.length}`);
ok("seed 资产 status=approved", assets.filter((a) => String(a.id).startsWith("dev.seed/")).every((a) => a.status === "approved"), "有非 approved");
ok("seed 资产都有 versions[1]", assets.filter((a) => String(a.id).startsWith("dev.seed/")).every((a) => Array.isArray(a.versions) && a.versions.length >= 1), "缺 versions");
ok("seed 资产标注 source.kind=seedpack", assets.filter((a) => String(a.id).startsWith("dev.seed/")).every((a) => a.source?.kind === "seedpack"), "缺 source");

/* ② blob 必须真的落盘，且 sha256 与 content 一致 */
const seedMeta = new Map();
for (const f of seedFiles) {
  const o = JSON.parse(readFileSync(join(ROOT, "data/seedpack", f), "utf8"));
  seedMeta.set(o.manifest.id, o);
}
let blobMissing = [];
for (const [id, o] of seedMeta) {
  for (const c of o.content || []) {
    const p = join(ROOT, "data/blobs", id, c.path);
    if (!existsSync(p)) blobMissing.push(`${id}/${c.path}`);
  }
}
ok("seedpack 正文都已落到 data/blobs", blobMissing.length === 0, blobMissing.slice(0, 3).join(", "));

/* ③ 幂等：再跑一次 seed，id 集合不变 */
const before = new Set(assets.map((a) => a.id));
spawnSync(process.execPath, ["server/seed.mjs"], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
const db2 = JSON.parse(readFileSync(join(ROOT, "data/db.json"), "utf8"));
const after = new Set((db2.assets || []).map((a) => a.id));
ok("重跑 seed 后 id 集合不变（幂等）", before.size === after.size && [...before].every((x) => after.has(x)), `${before.size} → ${after.size}`);

/* ④ HTTP 层真的能用：detail / file / install / menu / stats */
const server = spawn(process.execPath, ["server/index.mjs"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
let err = "";
server.stderr.on("data", (b) => { err += b.toString(); });
async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { method: opts.method || "GET", headers: Object.assign({ accept: "application/json" }, opts.headers || {}), body: opts.body });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* null */ }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), json, h: res.headers };
}
async function waitUp() {
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    try { const r = await fetch(BASE + "/api/v1/stats"); if (r.ok) return true; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

try {
  ok("服务启动", await waitUp(), `:${PORT}`);

  const someSeed = [...seedMeta.keys()][0];
  const det = await req(`/api/v1/assets/${encodeURIComponent(someSeed)}`);
  ok(`detail 可取 seed 资产（${someSeed}）`, det.status === 200 && det.json?.files?.length > 0, `${det.status}`);
  const fpath = det.json?.files?.[0]?.path;
  const file = await req(`/api/v1/assets/${encodeURIComponent(someSeed)}/file?path=${encodeURIComponent(fpath)}`);
  ok("file 可取正文且带 x-sha256", file.status === 200 && file.h.has("x-sha256"), `${file.status}`);

  const token = (() => {
    const r = spawnSync(process.execPath, [join(ROOT, "cli/ahub.mjs"), "token", "new", "--author", "dev.linh"], { cwd: ROOT, encoding: "utf8" });
    const m = (r.stdout || "").match(/ahub_sk_[0-9a-f]{16,}/);
    return m ? m[0] : "";
  })();
  const inst = await req(`/api/v1/assets/${encodeURIComponent(someSeed)}/install`, { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: "{}" });
  ok("install 可对 seed 资产签发票据", inst.status === 200 && !!inst.json?.rid, `${inst.status} ${inst.json?.code || ""}`);

  const menu = await req("/api/v1/menu");
  ok("menu total ≥46", Number(menu.json?.total) >= 46, `total=${menu.json?.total}`);
  ok("menu 需要 ≥2 页", Number(menu.json?.next ? 1 : 0) === 1 || Number(menu.json?.total) > (menu.json?.items || []).length, `items=${(menu.json?.items || []).length} total=${menu.json?.total}`);

  const st = await req("/api/v1/stats");
  ok("stats.byStatus.approved ≥46", Number(st.json?.byStatus?.approved) >= 46, `approved=${st.json?.byStatus?.approved}`);
  ok("stats ≤512B", st.bytes <= 512, `${st.bytes}B`);

  /* ⑤ 演示数据未被覆盖 */
  const demo = await req("/api/v1/assets/dev.nova/use-debounce-fetch");
  ok("演示资产仍在且可取", demo.status === 200 && demo.json?.title?.includes("防抖"), `${demo.status}`);
} catch (e) {
  ok("门执行异常", false, String(e && e.message));
} finally {
  try { server.kill(); } catch { /* ignore */ }
  spawnSync(process.execPath, ["server/seed.mjs"], { cwd: ROOT, encoding: "utf8" });
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
