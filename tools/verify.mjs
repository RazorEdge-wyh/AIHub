// 独立验收门（lead 用）：起服务 → 打全部关键断言 → 打印 PASS/FAIL 表 → 复位数据
// 用法：node tools/verify.mjs            （PORT 默认 8899，不影响 8787）
//      node tools/verify.mjs --keep      （不复位 data/）
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const PORT = Number(process.env.PORT || 8899);
const BASE = `http://127.0.0.1:${PORT}`;
const KEEP = process.argv.includes("--keep");

// 每次运行用唯一后缀，避免上次残留资产触发「同 id 需版本递增」的误判
const RUN_TAG = Date.now().toString(36).slice(-6);
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || "" });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
}

async function req(path, opts = {}) {
  const res = await fetch(BASE + path, {
    method: opts.method || "GET",
    headers: Object.assign({ accept: "application/json" }, opts.headers || {}),
    body: opts.body,
  });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { json = null; }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), h: res.headers, json, txt };
}

function ledgerRead(author) {
  const l = JSON.parse(readFileSync("data/ledger.json", "utf8"));
  const arr = l.entries || l.ledger || (Array.isArray(l) ? l : Object.values(l)[0]);
  return (arr || []).find((e) => e.authorId === author || e.author === author) || null;
}
// ORD-008 之后 tokens.json 只存 hash：现场用 CLI 签发（常量说明见 docs/SPEC-v1.1-lifecycle.md）
const _minted = new Map();
function tokenOf(author) {
  if (_minted.has(author)) return { token: _minted.get(author) };
  const r = spawnSync(process.execPath, ["cli/ahub.mjs", "token", "new", "--author", author], { cwd: process.cwd(), encoding: "utf8" });
  const m = (r.stdout || "").match(/ahub_sk_[0-9a-f]{16,}/);
  const t = m ? m[0] : "";
  _minted.set(author, t);
  return { token: t };
}

const server = spawn(process.execPath, ["server/index.mjs"], {
  env: Object.assign({}, process.env, { PORT: String(PORT) }),
  stdio: ["ignore", "pipe", "pipe"],
});
let srvErr = "";
server.stderr.on("data", (b) => { srvErr += b.toString(); });

async function waitUp(ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(BASE + "/api/v1/stats"); if (r.ok) return true; } catch {}
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

try {
  const up = await waitUp();
  check("服务启动", up, up ? `${BASE}` : srvErr.slice(0, 200) || "no response");
  if (!up) throw new Error("server not up");

  // ---- 1. 预算与响应头 ----
  const stats = await req("/api/v1/stats");
  check("GET /api/v1/stats 200", stats.status === 200);
  check("stats ≤512B", stats.bytes <= 512, `${stats.bytes}B`);
  check("响应头齐全", ["x-hub-spec", "x-hub-bytes", "x-hub-budget"].every((k) => stats.h.has(k)),
    [...stats.h.keys()].filter((k) => k.startsWith("x-")).join(","));

  const list = await req("/api/v1/assets?q=&sort=reuse");
  check("list 200 且 ≤2048B", list.status === 200 && list.bytes <= 2048, `${list.bytes}B`);
  const itemsKeyOk = Array.isArray(list.json?.items);
  const items = itemsKeyOk ? list.json.items : (list.json?.assets || []);
  check("list 契约键为 items[]（SPEC §4）", itemsKeyOk, itemsKeyOk ? `items=${items.length}` : `实际键=${Object.keys(list.json || {}).join(",")}`);
  check("紧凑字段 id/t/reuse/cost", !!(items[0]?.id && items[0].t && items[0].reuse !== undefined && items[0].cost !== undefined));

  const full = await req("/api/v1/assets?full=1&size=5");
  const fullItems = full.json?.items || full.json?.assets || [];
  check("?full=1 长键名且仍守预算", full.status === 200 && full.bytes <= 2048 && !!(fullItems[0]?.type || fullItems[0]?.t), `${full.bytes}B`);

  const id = items[0]?.id;
  const detail = await req("/api/v1/assets/" + encodeURIComponent(id));
  check("detail 200 且 ≤8192B", detail.status === 200 && detail.bytes <= 8192, `${detail.bytes}B`);
  check("detail 不含文件正文", !JSON.stringify(detail.json).includes("export function useDebounceFetch"));
  check("detail 带 files[].sha256", !!(detail.json?.files?.[0]?.sha256 || detail.json?.files?.[0]?.sha));

  // ---- 2. 文件与防穿越 ----
  const fpath = detail.json?.files?.[0]?.path;
  const file = await req(`/api/v1/assets/${encodeURIComponent(id)}/file?path=${encodeURIComponent(fpath)}`);
  check("file 200 + x-sha256", file.status === 200 && file.h.has("x-sha256"), file.h.get("x-sha256")?.slice(0, 12));
  const trav = await req(`/api/v1/assets/${encodeURIComponent(id)}/file?path=${encodeURIComponent("../db.json")}`);
  check("目录穿越 403", trav.status === 403, String(trav.status));
  const trav2 = await req(`/api/v1/assets/${encodeURIComponent(id)}/file?path=${encodeURIComponent("/etc/passwd")}`);
  check("绝对路径 403", trav2.status === 403, String(trav2.status));
  const nf = await req(`/api/v1/assets/dev.nobody/nope/file?path=a.ts`);
  check("不存在资产 404", nf.status === 404, String(nf.status));

  // ---- 3. 静态页面 ----
  for (const p of ["index.html", "market.html", "asset.html", "spec.html", "api.html", "upload.html", "leaderboard.html", "llms.txt", "skill.md", "spec.md", "api.md", "schema/manifest.schema.json"]) {
    const r = await req("/" + p);
    check(`页面 ${p} 200`, r.status === 200, String(r.status));
  }
  const blockedStatic = await req("/data/db.json");
  check("静态黑名单 data/ 不可读", blockedStatic.status === 403 || blockedStatic.status === 404, String(blockedStatic.status));

  // ---- 4. 上传：鉴权 / 校验 / 去重 / 成功 ----
  const tk = tokenOf("dev.linh");
  const auth = { authorization: "Bearer " + tk.token, "content-type": "application/json" };
  const noAuth = await req("/api/v1/assets", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  check("无 token 上传 401", noAuth.status === 401, String(noAuth.status));

  const badManifest = { id: "bad", type: "nope" };
  const bad = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(badManifest) });
  check("非法 manifest 400 E_VALIDATION", bad.status === 400 && bad.json?.code === "E_VALIDATION", bad.json?.code);

  const secretText = "const k = 'sk-abcdef0123456789';\n";
  const leak = {
    id: "dev.linh/leak-probe", type: "util", title: "泄露探针", description: "批量重命名 校验 脚本",
    version: "1.0.0", author: "dev.linh",
    files: [{ path: "a.js", lang: "js", bytes: Buffer.byteLength(secretText), sha256: "a".repeat(64) }],
    content: [{ path: "a.js", text: secretText }],
    reusePoints: ["探针"], tokenCost: { regenerate: 9000, reuse: 300 }, license: "MIT",
  };
  const leakRes = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(leak) });
  check("含密钥正文被 secret 步拦下 400", leakRes.status === 400 && String(leakRes.json?.detail || "").startsWith("secret:"), leakRes.json?.detail);

  const dupBody = JSON.parse(readFileSync("data/db.json", "utf8"));
  const dupAssets = dupBody.assets || dupBody;
  const src0 = dupAssets[0];
  const cleanClone = {
    id: "dev.linh/copy-of-" + String(src0.id).split("/")[1],
    type: src0.type, title: src0.title, description: src0.description, version: "9.9.9",
    author: "dev.linh",
    files: (src0.files || []).map((f) => ({ path: f.path, lang: f.lang, bytes: f.bytes, sha256: f.sha256 })),
    reusePoints: src0.reusePoints, tokenCost: src0.tokenCost, license: src0.license, tags: src0.tags || [],
  };
  const dup = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(cleanClone) });
  check("高相似度 409 E_DUPLICATE", dup.status === 409 && dup.json?.code === "E_DUPLICATE", `${dup.status} ${dup.json?.code} ${dup.json?.detail || ""}`);

  const body = Array.from({ length: 60 }, (_, i) => `export const pad${i} = "${"x".repeat(40)}";`).join("\n");
  const good = {
    id: "dev.linh/verify-gate-demo-" + RUN_TAG, type: "util", title: "验收门示例工具",
    description: "批量重命名 前先做 校验 的脚本骨架，可直接搬走", version: "1.0.0", author: "dev.linh",
    files: [{ path: "src/rename-check.ts", lang: "ts", bytes: Buffer.byteLength(body), sha256: "b".repeat(64) }],
    content: [{ path: "src/rename-check.ts", text: body }],
    reusePoints: ["先校验后重命名，避免半途失败", "零依赖，可单文件搬走"],
    tokenCost: { regenerate: Math.max(4000, Buffer.byteLength(body) * 6), reuse: 260 },
    license: "MIT", tags: ["重命名", "校验"],
  };
  const up1 = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(good) });
  check("合法上传 201 且回执 ≤256B", up1.status === 201 && up1.bytes <= 256, `${up1.bytes}B ${up1.txt?.slice(0, 120)}`);
  check("回执 scan 六键齐", up1.json?.scan && ["syntax", "fields", "secret", "scene", "ratio", "similarity"].every((k) => up1.json.scan[k]), JSON.stringify(up1.json?.scan));

  // ---- 5. 复用 → 账本状态机 ----
  const before = ledgerRead("dev.linh");
  const ru = await req(`/api/v1/assets/${encodeURIComponent(id)}/reuse`, { method: "POST", headers: auth, body: JSON.stringify({ projectId: "verify-gate", bytes: 2140 }) });
  check("POST reuse 200", ru.status === 200, `${ru.status} ${ru.bytes}B`);
  const afterMe = await req("/api/v1/me", { headers: { authorization: "Bearer " + tk.token } });
  const led = afterMe.json?.ledger || afterMe.json || {};
  check("me 账本 reuse 递增", afterMe.status === 200 && (led.reuse ?? 0) >= ((before?.reuse ?? 0) + 1), JSON.stringify(afterMe.json));
  check("me 响应 ≤256B", afterMe.bytes <= 256, `${afterMe.bytes}B`);

  // 推到 blocked：reuse 远大于 uploaded*10 + GRACE + DUE_WINDOW
  for (let i = 0; i < 20; i++) await req(`/api/v1/assets/${encodeURIComponent(id)}/reuse`, { method: "POST", headers: auth, body: "{}" });
  const blockedDetail = await req(`/api/v1/assets/${encodeURIComponent(id)}`, { headers: { authorization: "Bearer " + tk.token } });
  check("超额复用后 detail 429 E_RECIPROCITY", blockedDetail.status === 429 && blockedDetail.json?.code === "E_RECIPROCITY",
    `${blockedDetail.status} ${blockedDetail.json?.code} rg=${blockedDetail.h.get("x-reciprocity")}`);
  const listStillOk = await req("/api/v1/assets?q=" + encodeURIComponent("防抖"), { headers: { authorization: "Bearer " + tk.token } });
  check("blocked 时列表仍可读", listStillOk.status === 200, String(listStillOk.status));

  const body2 = Array.from({ length: 70 }, (_, i) => `export const fill${i} = "y".repeat(${i + 1});`).join("\n");
  const good2 = {
    id: "dev.linh/verify-gate-demo2-" + RUN_TAG, type: "pipeline", title: "验收门示例流水线二",
    description: "把目录树做 清洗 与 校验 后生成报告，可直接复用的流水线骨架",
    version: "1.0.1", author: "dev.linh",
    files: [{ path: "src/clean-report.ts", lang: "ts", bytes: Buffer.byteLength(body2), sha256: "c".repeat(64) }],
    content: [{ path: "src/clean-report.ts", text: body2 }],
    reusePoints: ["目录清洗与校验两步拆分，可单独复用"],
    tokenCost: { regenerate: Math.max(6000, Buffer.byteLength(body2) * 6), reuse: 280 },
    license: "Apache-2.0", tags: ["清洗", "报告"],
  };
  const up2 = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(good2) });
  check("上传一次解除封禁", up2.status === 201, `${up2.status} ${up2.json?.code || ""}`);
  const reopen = await req(`/api/v1/assets/${encodeURIComponent(id)}`, { headers: { authorization: "Bearer " + tk.token } });
  check("解除后 detail 恢复 200（状态 due）", reopen.status === 200, `rg=${reopen.h.get("x-reciprocity")}`);

  // ---- 6. 限流 ----
  const tk2 = tokenOf("dev.mocha");
  let saw429 = 0;
  for (let i = 0; i < 70; i++) {
    const r = await req("/api/v1/assets/" + encodeURIComponent(id), { headers: { authorization: "Bearer " + tk2.token } });
    if (r.status === 429) { saw429++; if (saw429 === 1) check("限流触发 429 E_RATE", r.json?.code === "E_RATE", `${i + 1}th → ${r.json?.code}`); }
  }
  check("限流确有生效", saw429 > 0, `429 次数=${saw429}`);
} catch (e) {
  check("验收流程异常", false, String(e && e.message));
} finally {
  server.kill();
  if (!KEEP) {
    const r = spawnSync(process.execPath, ["server/seed.mjs"], { encoding: "utf8" });
    console.log(`[reset] seed exit=${r.status} ${String(r.stdout || "").trim().split("\n").pop()}`);
  }
  const fail = results.filter((r) => !r.ok);
  console.log(`\n== ${results.length - fail.length}/${results.length} PASS ==`);
  console.log(fail.length ? "FAILED:\n" + fail.map((f) => " - " + f.name + "  " + f.detail).join("\n") : "ALL GREEN");
  process.exit(fail.length ? 1 : 0);
}
