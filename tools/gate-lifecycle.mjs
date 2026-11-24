// ORD-007 验收门：资产生命周期 + 版本不可变。零依赖，起真服务打断言。
// 用法：node tools/gate-lifecycle.mjs
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8902);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

// ORD-008 之后 tokens.json 只存 hash，明文不可回读：现场用 CLI 签发一个（明文只在签发瞬间存在）
const tok = (() => {
  try {
    const r = spawnSync(process.execPath, [join(ROOT, "cli/ahub.mjs"), "token", "new", "--author", "dev.linh"], { cwd: ROOT, encoding: "utf8" });
    const m = (r.stdout || "").match(/ahub_sk_[0-9a-f]{16,}/);
    return m ? m[0] : "";
  } catch { return ""; }
})();
const auth = { authorization: "Bearer " + tok, "content-type": "application/json" };

async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { method: opts.method || "GET", headers: Object.assign({ accept: "application/json" }, opts.headers || {}), body: opts.body });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* keep null */ }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), json, txt, h: res.headers };
}

function manifest(id, version, extra = {}) {
  const body = `export const v = "${version}";\n` + "// padding line for ratio\n".repeat(40);
  return {
    id, type: "util", title: "生命周期门示例 " + version,
    description: "批量重命名 前先做 校验 的脚本骨架，可直接搬走",
    version, author: "dev.linh",
    files: [{ path: "src/a.ts", lang: "ts", bytes: Buffer.byteLength(body), sha256: "d".repeat(64) }],
    content: [{ path: "src/a.ts", text: body }],
    reusePoints: ["生命周期门测试资产"],
    tokenCost: { regenerate: Math.max(6000, Buffer.byteLength(body) * 6), reuse: 300 },
    license: "MIT", tags: ["校验"],
    ...extra,
  };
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

const ID = "dev.linh/gate-lifecycle-demo";

try {
  const up = await waitUp();
  ok("服务启动", up, up ? `:${PORT}` : err.slice(0, 160));
  if (!up) throw new Error("server not up");

  /* 1. 首次上传 → approved + versions[1] */
  const a = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(manifest(ID, "1.0.0")) });
  ok("首次上传 201", a.status === 201, `${a.status} ${a.json?.code || ""}`);
  ok("回执 ≤256B", a.bytes <= 256, `${a.bytes}B`);
  const d1 = await req(`/api/v1/assets/${encodeURIComponent(ID)}`);
  ok("详情默认 200 且 approved", d1.status === 200 && (d1.json?.status === "approved" || d1.json?.status === undefined), String(d1.json?.status));
  ok("详情含 versions[]", Array.isArray(d1.json?.versions) && d1.json.versions.length >= 1, JSON.stringify(d1.json?.versions)?.slice(0, 80));

  /* 2. 版本递增 → 200/201 且 versions 变长，旧版本可取 */
  const b = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(manifest(ID, "1.1.0")) });
  ok("版本递增上传成功", b.status === 201, `${b.status} ${b.json?.code || ""}`);
  const d2 = await req(`/api/v1/assets/${encodeURIComponent(ID)}`);
  ok("versions 长度 ≥2", Array.isArray(d2.json?.versions) && d2.json.versions.length >= 2, JSON.stringify(d2.json?.versions)?.slice(0, 120));
  ok("默认取最新版本", String(d2.json?.version) === "1.1.0", String(d2.json?.version));
  const old = await req(`/api/v1/assets/${encodeURIComponent(ID)}?version=1.0.0`);
  ok("历史版本可取", old.status === 200 && String(old.json?.version) === "1.0.0", `${old.status} ${old.json?.version}`);
  const bad = await req(`/api/v1/assets/${encodeURIComponent(ID)}?version=9.9.9`);
  ok("不存在版本 404", bad.status === 404, String(bad.status));

  /* 3. 版本号不递增 → 400 */
  const dup = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(manifest(ID, "1.0.0")) });
  ok("重复版本号被拒 400", dup.status === 400 && dup.json?.code === "E_VALIDATION", `${dup.status} ${dup.json?.code} ${dup.json?.detail || ""}`);

  /* 4. draft/pending 语义 */
  const draftId = "dev.linh/gate-lifecycle-draft";
  const dr = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(manifest(draftId, "0.1.0", { status: "draft" })) });
  ok("draft 上传 201", dr.status === 201, `${dr.status} ${dr.json?.code || ""}`);
  const listDefault = await req("/api/v1/assets?q=" + encodeURIComponent("生命周期门"));
  const ids = (listDefault.json?.items || []).map((x) => x.id);
  ok("默认列表不含 draft", !ids.includes(draftId), JSON.stringify(ids));
  const listDraft = await req("/api/v1/assets?status=draft&q=" + encodeURIComponent("生命周期门"));
  const draftIds = (listDraft.json?.items || []).map((x) => x.id);
  ok("?status=draft 能筛出来", draftIds.includes(draftId), JSON.stringify(draftIds));

  /* 5. deprecate */
  const dep = await req(`/api/v1/assets/${encodeURIComponent(ID)}/deprecate`, { method: "POST", headers: auth, body: "{}" });
  ok("deprecate 200", dep.status === 200, `${dep.status} ${dep.json?.code || ""}`);
  ok("deprecate 回执 ≤128B", dep.bytes <= 128, `${dep.bytes}B`);
  const afterDep = await req("/api/v1/assets?q=" + encodeURIComponent("生命周期门"));
  ok("deprecated 不出现在默认列表", !(afterDep.json?.items || []).some((x) => x.id === ID), "still listed");
  const incl = await req("/api/v1/assets?include=deprecated&q=" + encodeURIComponent("生命周期门"));
  ok("?include=deprecated 能取回", (incl.json?.items || []).some((x) => x.id === ID), "missing");
  const dep2 = await req(`/api/v1/assets/${encodeURIComponent(ID)}/deprecate`, { method: "POST", headers: auth, body: "{}" });
  ok("deprecate 幂等", dep2.status === 200, String(dep2.status));

  /* 6. stats byStatus */
  const st = await req("/api/v1/stats");
  ok("stats 含 byStatus", st.json?.byStatus && typeof st.json.byStatus === "object", JSON.stringify(st.json?.byStatus));
  ok("stats ≤512B", st.bytes <= 512, `${st.bytes}B`);

  /* 7. 预算没被破坏 */
  const l = await req("/api/v1/assets");
  ok("列表仍 ≤2048B", l.bytes <= 2048, `${l.bytes}B`);
  const dd = await req(`/api/v1/assets/${encodeURIComponent(ID)}`);
  ok("详情仍 ≤8192B", dd.bytes <= 8192, `${dd.bytes}B`);

  /* 8. 种子数据兼容 */
  const seedAsset = await req("/api/v1/assets/dev.nova/use-debounce-fetch");
  ok("种子资产仍可取", seedAsset.status === 200, String(seedAsset.status));
  const backup = existsSync(join(ROOT, "data/db.json.bak"));
  ok("data/db.json.bak 备份存在", backup, backup ? "" : "缺少回滚备份");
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
