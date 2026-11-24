// 新 agent 视角的端到端走查（dogfooding）：完全按 llms.txt / skill.md 的描述去用这个站，不读源码。
// 用法：node tools/agent-walkthrough.mjs [--port 8791] [--q 防抖]
// 每一步都断言"响应 ≤ 该端点的字节预算"，最后打印这次"消费"的 token 估算。
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const PORT = Number(arg("--port", "8791"));
const BASE = `http://127.0.0.1:${PORT}`;
const Q = arg("--q", "防抖");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
let spent = 0;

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
async function get(path, opts = {}) {
  const res = await fetch(BASE + path, { method: opts.method || "GET", headers: Object.assign({ accept: "application/json" }, opts.headers || {}), body: opts.body });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* null */ }
  const bytes = Buffer.byteLength(txt, "utf8");
  spent += bytes;
  return { status: res.status, bytes, json, txt, h: res.headers };
}

const token = (() => {
  const r = spawnSync(process.execPath, [join(ROOT, "cli/ahub.mjs"), "token", "new", "--author", "dev.linh"], { cwd: ROOT, encoding: "utf8" });
  const m = (r.stdout || "").match(/ahub_sk_[0-9a-f]{16,}/);
  return m ? m[0] : "";
})();
const auth = { authorization: "Bearer " + token, "content-type": "application/json" };

try {
  const up = await waitUp();
  ok("① 服务可达", up, up ? `:${PORT}` : err.slice(0, 160));
  if (!up) throw new Error("server not up");

  /* ② 按 llms.txt 找入口（agent 会先读它） */
  const llms = await get("/llms.txt");
  ok("② GET /llms.txt 200", llms.status === 200, String(llms.status));
  ok("② llms.txt 里能找到 /api/v1/menu 与 skill.md", llms.txt.includes("/api/v1/menu") && llms.txt.includes("skill.md"), "缺入口说明");

  /* ③ 索引层：一行一资产，先看全貌 */
  const menu = await get("/api/v1/menu");
  ok("③ GET /api/v1/menu 200", menu.status === 200, String(menu.status));
  ok("③ menu ≤4096B", menu.bytes <= 4096, `${menu.bytes}B`);
  const items = menu.json?.items || [];
  ok("③ menu 有内容", items.length > 0, `${items.length} 条`);
  const picked = items.find((x) => String(x.n || "").includes(Q)) || items[0];
  ok("③ 能在索引里定位到候选", !!picked, picked ? `${picked.id} → ${picked.n}` : "空");

  /* ④ 两跳：detail（不含正文） */
  const detail = await get(`/api/v1/assets/${encodeURIComponent(picked.id)}`);
  ok("④ GET detail 200", detail.status === 200, String(detail.status));
  ok("④ detail ≤8192B", detail.bytes <= 8192, `${detail.bytes}B`);
  ok("④ detail 不含文件正文", !/export function useDebounceFetch/.test(detail.txt), "疑似把正文塞进 detail");
  const fpath = detail.json?.files?.[0]?.path;
  ok("④ detail 给出 files[].path", !!fpath, String(fpath));

  /* ⑤ 三跳：单文件正文 + sha256 校验 */
  const file = await get(`/api/v1/assets/${encodeURIComponent(picked.id)}/file?path=${encodeURIComponent(fpath)}`);
  ok("⑤ GET file 200", file.status === 200, String(file.status));
  ok("⑤ 响应带 x-sha256", file.h.has("x-sha256"), String(file.h.get("x-sha256") || "").slice(0, 12));

  /* ⑥ 安装 → 票据 → 核销（agent 复用的完整路径） */
  const inst = await get(`/api/v1/assets/${encodeURIComponent(picked.id)}/install`, { method: "POST", headers: auth, body: "{}" });
  ok("⑥ POST install 200", inst.status === 200, `${inst.status} ${inst.json?.code || ""}`);
  ok("⑥ install 回执 ≤160B", inst.bytes <= 160, `${inst.bytes}B`);
  const rid = inst.json?.rid;
  ok("⑥ 拿到 rid", !!rid, String(rid || "").slice(0, 24));
  if (rid) {
    const r1 = await get(`/api/v1/assets/${encodeURIComponent(picked.id)}/reuse`, { method: "POST", headers: auth, body: JSON.stringify({ rid }) });
    ok("⑥ 带 rid 核销 200", r1.status === 200, `${r1.status} ${r1.json?.code || ""}`);
    const r2 = await get(`/api/v1/assets/${encodeURIComponent(picked.id)}/reuse`, { method: "POST", headers: auth, body: JSON.stringify({ rid }) });
    ok("⑥ 重放被拒 409 E_RECEIPT_USED", r2.status === 409 && r2.json?.code === "E_RECEIPT_USED", `${r2.status} ${r2.json?.code}`);
  }

  /* ⑦ 账本（互惠状态可见） */
  const me = await get("/api/v1/me", { headers: auth });
  ok("⑦ GET /me 200", me.status === 200, String(me.status));
  ok("⑦ me ≤256B", me.bytes <= 256, `${me.bytes}B`);
  ok("⑦ 账本含 reuse/uploaded/state", !!(me.json?.ledger?.reuse !== undefined && me.json?.ledger?.state), JSON.stringify(me.json?.ledger));

  /* ⑧ 上传回执（agent 收尾要回传资产） */
  const RUN_TAG = Date.now().toString(36).slice(-6);
const body = `export const w = "${RUN_TAG}";\n` + `// walkthrough ${RUN_TAG}\n`.repeat(30);
  const manifest = {
    id: "dev.linh/walkthrough-" + RUN_TAG, type: "util", title: "走查用示例工具 " + RUN_TAG,
    description: "走查示例 " + RUN_TAG + "，批量重命名 前先 校验", version: "1.0.0", author: "dev.linh",
    files: [{ path: "src/w.ts", lang: "ts", bytes: Buffer.byteLength(body), sha256: "b".repeat(64) }],
    content: [{ path: "src/w.ts", text: body }],
    reusePoints: ["走查用例"], tokenCost: { regenerate: 8000, reuse: 320 }, license: "MIT", tags: ["走查"],
  };
  const up1 = await get("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(manifest) });
  ok("⑧ POST 上传 201", up1.status === 201, `${up1.status} ${up1.json?.code || ""}`);
  ok("⑧ 回执 ≤256B", up1.bytes <= 256, `${up1.bytes}B`);
  ok("⑧ 回执 scan 六键齐", up1.json?.scan && ["syntax", "fields", "secret", "scene", "ratio", "similarity"].every((k) => up1.json.scan[k]), JSON.stringify(up1.json?.scan || {}));

  /* ⑨ 全站统计（agent 判断库是否值得用） */
  const st = await get("/api/v1/stats");
  ok("⑨ GET stats 200", st.status === 200, String(st.status));
  ok("⑨ stats ≤512B", st.bytes <= 512, `${st.bytes}B`);
} catch (e) {
  ok("走查执行异常", false, String(e && e.message));
} finally {
  server.kill();
  spawnSync(process.execPath, ["server/seed.mjs"], { cwd: ROOT, encoding: "utf8" });
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
console.log(`[cost] 本次走查共消费 ${spent} 字节 ≈ ${Math.round(spent / 4)} token（按英文 4B/token 粗估，中文偏高）`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
