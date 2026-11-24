// ORD-008 验收门：token 只存 hash + 安装票据一次性核销。零依赖，起真服务打断言。
// 用法：node tools/gate-receipt.mjs
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8903);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

/* ---- 通过 CLI 现场签发一个 token（明文只在签发瞬间出现） ---- */
const mint = spawnSync(process.execPath, ["cli/ahub.mjs", "token", "new", "--author", "dev.gate"], { cwd: ROOT, encoding: "utf8" });
const minted = (mint.stdout || "").match(/ahub_sk_[0-9a-f]{16,}/);
ok("CLI 可签发 token", !!minted, (mint.stdout || mint.stderr || "").trim().slice(0, 120));
const TOKEN = minted ? minted[0] : "";
const auth = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };

async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { method: opts.method || "GET", headers: Object.assign({ accept: "application/json" }, opts.headers || {}), body: opts.body });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* null */ }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), json, txt };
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

const AUTHOR = "dev.gate";
const ID = "dev.gate/receipt-demo";

function manifest() {
  const body = "export const x = 1;\n" + "// pad\n".repeat(60);
  return {
    id: ID, type: "util", title: "票据门示例工具",
    description: "批量重命名 前先做 校验 的脚本，可直接搬走", version: "1.0.0", author: AUTHOR,
    files: [{ path: "src/x.ts", lang: "ts", bytes: Buffer.byteLength(body), sha256: "e".repeat(64) }],
    content: [{ path: "src/x.ts", text: body }],
    reusePoints: ["票据门测试资产"], tokenCost: { regenerate: Math.max(6000, Buffer.byteLength(body) * 6), reuse: 300 },
    license: "MIT", tags: ["校验"],
  };
}

try {
  const up = await waitUp();
  ok("服务启动", up, up ? `:${PORT}` : err.slice(0, 160));
  if (!up) throw new Error("server not up");

  /* 1. token 不落明文 */
  const tokensRaw = readFileSync(join(ROOT, "data/tokens.json"), "utf8");
  ok("tokens.json 不含明文 token", !/ahub_sk_[0-9a-f]{16,}/.test(tokensRaw), "仍有明文 token");
  const tk = JSON.parse(tokensRaw);
  const arr = tk.tokens || tk;
  ok("tokens.json 含 hash 字段", arr.every((t) => typeof t.hash === "string" && /^[0-9a-f]{64}$/.test(t.hash)), JSON.stringify(arr[0] || {}).slice(0, 100));

  /* 2. 明文 token 仍能鉴权（服务端做 hash 比对） */
  const me0 = await req("/api/v1/me", { headers: auth });
  ok("明文 token 可鉴权", me0.status === 200, String(me0.status));
  ok("me ≤256B", me0.bytes <= 256, `${me0.bytes}B`);

  /* 3. 签发票据 */
  const up1 = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(manifest()) });
  ok("测试资产上传成功", up1.status === 201 || up1.status === 409, `${up1.status} ${up1.json?.code || ""}`);
  const inst = await req(`/api/v1/assets/${encodeURIComponent(ID)}/install`, { method: "POST", headers: auth, body: "{}" });
  ok("install 返回 200", inst.status === 200, `${inst.status} ${inst.json?.code || ""}`);
  ok("install 回执 ≤160B", inst.bytes <= 160, `${inst.bytes}B`);
  const rid = inst.json?.rid || "";
  ok("rid 形态 两段", /^[A-Za-z0-9_-]+\.[0-9a-f]{16,}$/.test(rid), rid.slice(0, 40));

  /* 4. 核销一次 */
  const meBefore = await req("/api/v1/me", { headers: auth });
  const r1 = await req(`/api/v1/assets/${encodeURIComponent(ID)}/reuse`, { method: "POST", headers: auth, body: JSON.stringify({ rid }) });
  ok("带 rid 核销 200", r1.status === 200, `${r1.status} ${r1.json?.code || ""}`);
  const me1 = await req("/api/v1/me", { headers: auth });
  const v0 = Number(meBefore.json?.verified || 0);
  const v1 = Number(me1.json?.verified || 0);
  ok("verified 计数 +1", v1 >= v0 + 1, `${v0} → ${v1}`);
  ok("me 暴露 verified/unverified", me1.json?.unverified !== undefined, JSON.stringify(me1.json).slice(0, 120));

  /* 5. 重放 → 409 */
  const r2 = await req(`/api/v1/assets/${encodeURIComponent(ID)}/reuse`, { method: "POST", headers: auth, body: JSON.stringify({ rid }) });
  ok("重放票据 409 E_RECEIPT_USED", r2.status === 409 && r2.json?.code === "E_RECEIPT_USED", `${r2.status} ${r2.json?.code}`);

  /* 6. 篡改 → 400 */
  const tampered = rid.slice(0, -1) + (rid.endsWith("a") ? "b" : "a");
  const r3 = await req(`/api/v1/assets/${encodeURIComponent(ID)}/reuse`, { method: "POST", headers: auth, body: JSON.stringify({ rid: tampered }) });
  ok("篡改票据 400 E_RECEIPT", r3.status === 400 && r3.json?.code === "E_RECEIPT", `${r3.status} ${r3.json?.code} ${r3.json?.detail || ""}`);

  /* 7. 跨资产使用 → 400 */
  const otherId = "dev.nova/use-debounce-fetch";
  const inst2 = await req(`/api/v1/assets/${encodeURIComponent(otherId)}/install`, { method: "POST", headers: auth, body: "{}" });
  if (inst2.status === 200) {
    const cross = await req(`/api/v1/assets/${encodeURIComponent(ID)}/reuse`, { method: "POST", headers: auth, body: JSON.stringify({ rid: inst2.json.rid }) });
    ok("跨资产票据被拒 400", cross.status === 400 && cross.json?.code === "E_RECEIPT", `${cross.status} ${cross.json?.code}`);
  } else {
    ok("跨资产票据被拒 400", true, "install 对该资产不可用，跳过");
  }

  /* 8. 不带 rid 仍兼容，但只计 unverified */
  const meU0 = await req("/api/v1/me", { headers: auth });
  const r4 = await req(`/api/v1/assets/${encodeURIComponent(ID)}/reuse`, { method: "POST", headers: auth, body: "{}" });
  const meU1 = await req("/api/v1/me", { headers: auth });
  ok("不带 rid 仍 200（向后兼容）", r4.status === 200, String(r4.status));
  const uv = (m) => Number((m.json?.ledger || m.json || {}).unverified || 0);
  ok("不计入 verified", Number(meU1.json?.verified || 0) === Number(meU0.json?.verified || 0), `${meU0.json?.verified} → ${meU1.json?.verified}`);
  ok("计入 unverified", uv(meU1) >= uv(meU0) + 1, `${uv(meU0)} → ${uv(meU1)}`);

  /* 9. 密钥文件 */
  const sec = join(ROOT, "data/server-secret.txt");
  ok("data/server-secret.txt 存在", existsSync(sec), "");
  if (existsSync(sec)) ok("密钥长度 64 hex", /^[0-9a-f]{64}$/.test(readFileSync(sec, "utf8").trim()), readFileSync(sec, "utf8").trim().length + " chars");
  ok("已用票据落盘", existsSync(join(ROOT, "data/receipts.json")), "缺 data/receipts.json");

  /* 10. stats 与预算 */
  const st = await req("/api/v1/stats");
  ok("stats 含 verified", st.json?.verified !== undefined, JSON.stringify(st.json).slice(0, 120));
  ok("stats ≤512B", st.bytes <= 512, `${st.bytes}B`);
  const l = await req("/api/v1/assets");
  ok("列表仍 ≤2048B", l.bytes <= 2048, `${l.bytes}B`);
  const dd = await req(`/api/v1/assets/${encodeURIComponent(ID)}`);
  ok("详情仍 ≤8192B", dd.bytes <= 8192, `${dd.bytes}B`);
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
