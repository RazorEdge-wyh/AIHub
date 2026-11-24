// ORD-015 验收门：影子模式必须"判但不拦"，strict 模式必须回到旧行为。零依赖。
// 用法：node tools/gate-shadow.mjs
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8910);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

/* 现场造一对"落在 0.45~0.62 波段"的 manifest：以种子资产的文本为底做渐进改写，
   用服务端同一个相似度实现（import）验证分数确实落在波段内 —— 波段由库判定，不靠猜。 */
const sim = await import(pathToFileURL(join(ROOT, "server/similarity.mjs")).href);
const scoreFn = sim.similarityScore;
const db = JSON.parse(readFileSync(join(ROOT, "data/db.json"), "utf8"));
const assets = (db.assets || []).filter((a) => a.status === "approved" || a.status === undefined);
const base = assets[0];
const baseText = sim.assetText(base);
const words = (base.description || "").split(/[，。,；;、\s]+/).filter(Boolean);

function textOf(title, desc, points, tags) {
  return sim.assetText({ title, description: desc, reusePoints: points, tags });
}

let bandManifest = null;
if (typeof scoreFn === "function") {
  const filler = "无关填充文本用于稀释相似度避免命中判定阈值";
  outer:
  for (const a of assets) {
    for (let keep = 0; keep <= (a.description || "").length; keep += 2) {
      for (const pad of [0, 6, 12, 18, 24, 30, 36, 42]) {
        const desc = ((a.description || "").slice(0, keep) + filler.repeat(Math.ceil(pad / filler.length)).slice(0, pad)).slice(0, 80);
        if ([...desc].length < 6) continue;
        const s = scoreFn(textOf(a.title + "（变体）", desc, a.reusePoints, a.tags), baseText);
        if (s >= 0.45 && s < 0.62) {
          bandManifest = {
            id: "dev.gate/shadow-band-demo",
            type: a.type,
            title: (a.title + "（变体）").slice(0, 40),
            description: desc,
            version: "1.0.0",
            author: "dev.linh",
            files: [{ path: "src/pad.ts", lang: "ts", bytes: 2400, sha256: "f".repeat(64) }],
            content: [{ path: "src/pad.ts", text: "export const pad = 1;\n" + "// pad\n".repeat(80) }],
            reusePoints: a.reusePoints || [],
            tokenCost: { regenerate: 9000, reuse: 300 },
            license: "MIT",
            tags: a.tags || [],
          };
          ok(`取样命中 0.45~0.62 波段（score=${s.toFixed(4)}）`, true, `asset=${a.id} keep=${keep} pad=${pad}`);
          break outer;
        }
      }
    }
  }
}
ok("能构造 0.45~0.62 波段样本", !!bandManifest, bandManifest ? "" : "构造失败：搜索引擎未能在 14 条种子上找到波段样本");

/* token 必须可重签：strict 阶段前会跑 server/seed.mjs 重置 tokens.json，旧 token 会 401。
   （这是本门曾经的第二个结构性缺陷：mint 一次后不再重建，导致 strict 阶段必然失败。） */
function mintToken(author) {
  const r = spawnSync(process.execPath, [join(ROOT, "cli/ahub.mjs"), "token", "new", "--author", author], { cwd: ROOT, encoding: "utf8" });
  const m = (r.stdout || "").match(/ahub_sk_[0-9a-f]{16,}/);
  return m ? m[0] : "";
}
let auth = { authorization: "Bearer " + mintToken("dev.linh"), "content-type": "application/json" };

function startServer(env = {}) {
  const s = spawn(process.execPath, ["server/index.mjs"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), ...env }, stdio: ["ignore", "pipe", "pipe"] });
  return s;
}
async function waitUp() {
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    try { const r = await fetch(BASE + "/api/v1/stats"); if (r.ok) return true; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}
async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { method: opts.method || "GET", headers: Object.assign({ accept: "application/json" }, opts.headers || {}), body: opts.body });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* null */ }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), json };
}

let server = startServer();
try {
  const up = await waitUp();
  ok("服务启动（shadow 默认）", up, up ? `:${PORT}` : "no response");
  if (!up) throw new Error("server not up");

  const cfg = await req("/api/v1/similarity");
  ok("GET /api/v1/similarity 200", cfg.status === 200, String(cfg.status));
  ok("默认 mode=shadow", cfg.json?.mode === "shadow", String(cfg.json?.mode));
  ok("dup=0.62 未变", Number(cfg.json?.dup) === 0.62, String(cfg.json?.dup));
  ok("shadow=0.45", Number(cfg.json?.shadow) === 0.45, String(cfg.json?.shadow));
  ok("配置响应 ≤256B", cfg.bytes <= 256, `${cfg.bytes}B`);

  if (bandManifest) {
    const up1 = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(bandManifest) });
    ok("波段样本在 shadow 模式下 201（不拦）", up1.status === 201, `${up1.status} ${up1.json?.code || ""}`);
    ok("scan.similarity 标 shadow:", String(up1.json?.scan?.similarity || "").startsWith("shadow:"), String(up1.json?.scan?.similarity));
    const det = await req("/api/v1/assets/" + encodeURIComponent(bandManifest.id));
    ok("资产落库并记录 shadowOf", det.status === 200 && typeof det.json?.shadowOf === "string" && det.json.shadowOf.length > 0, String(det.json?.shadowOf));
  }

  /* strict 模式：同一样本必须回到旧行为（warn，不拦） */
  server.kill();
  await new Promise((r) => setTimeout(r, 600));
  spawnSync(process.execPath, ["server/seed.mjs"], { cwd: ROOT, encoding: "utf8" });
  auth = { authorization: "Bearer " + mintToken("dev.linh"), "content-type": "application/json" }; // seed 重置了 tokens.json，必须重签
  server = startServer({ SIMILARITY_MODE: "strict" });
  const up2ok = await waitUp();
  ok("服务启动（strict 模式）", up2ok);
  if (up2ok) {
    const cfg2 = await req("/api/v1/similarity");
    ok("strict 模式被读取", cfg2.json?.mode === "strict", String(cfg2.json?.mode));
    if (bandManifest) {
      const up3 = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(bandManifest) });
      ok("strict 下同样本仍是 201（warn 不拦）", up3.status === 201, `${up3.status} ${up3.json?.code || ""}`);
      ok("strict 下标 warn:", String(up3.json?.scan?.similarity || "").startsWith("warn:"), String(up3.json?.scan?.similarity));
    }
  }

  /* 高相似仍然 409（DUP 行为不许动） */
  const dupManifest = Object.assign({}, bandManifest || {}, { id: "dev.gate/shadow-dup-demo", description: base.description, title: base.title });
  const up4 = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(dupManifest) });
  ok("高相似仍 409 E_DUPLICATE", up4.status === 409 && up4.json?.code === "E_DUPLICATE", `${up4.status} ${up4.json?.code}`);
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
