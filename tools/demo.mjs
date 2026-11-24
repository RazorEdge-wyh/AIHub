// ORD-004 · 一键演示：起服务 → 全链路（统计→搜索→安装→复用→上传→账本）→ 人话报告
// 做什么：证明系统活着、真实省了多少 token；全部数字来自 API 响应，不许编
// 用法：node tools/demo.mjs [--keep]     （PORT 默认 8899，不抢 8787；--keep 跳过数据复位）
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const PORT = Number(process.env.PORT || 8899);
const BASE = `http://127.0.0.1:${PORT}`;
const KEEP = process.argv.includes("--keep");

const server = spawn(process.execPath, ["server/index.mjs"], {
  env: Object.assign({}, process.env, { PORT: String(PORT) }),
  stdio: ["ignore", "ignore", "pipe"],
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
async function req(path, opts = {}) {
  const res = await fetch(BASE + path, {
    method: opts.method || "GET",
    headers: Object.assign({ accept: "application/json" }, opts.headers || {}),
    body: opts.body,
  });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch {}
  return { status: res.status, h: res.headers, json, txt };
}
function tokenOf(author) {
  const t = JSON.parse(readFileSync("data/tokens.json", "utf8"));
  const arr = t.tokens || (Array.isArray(t) ? t : Object.values(t)[0]);
  return (arr || []).find((e) => (e.authorId || e.author) === author);
}

let pass = true;
function assert(cond, msg) { if (!cond) throw new Error(msg); }

try {
  assert(await waitUp(), `服务 8s 内未就绪：${srvErr.slice(0, 160)}`);

  // 1) 全站统计（真实数字）
  const st = await req("/api/v1/stats");
  assert(st.status === 200 && st.json && st.json.assets > 0, "stats 请求失败");
  console.log(`[demo] assets=${st.json.assets} reuse=${st.json.reuse} saved=${st.json.saved}`);

  // 2) 搜索 → 3) 详情 → 4) 取文件核对 sha256 → 5) 安装语义（省多少 token）
  const q = await req("/api/v1/assets?q=" + encodeURIComponent("防抖") + "&sort=reuse");
  assert(q.status === 200 && Array.isArray(q.json?.items) && q.json.items.length > 0, "搜索「防抖」无结果");
  const top = q.json.items[0];
  const d = await req("/api/v1/assets/" + encodeURIComponent(top.id));
  assert(d.status === 200 && Array.isArray(d.json?.files) && d.json.files.length > 0, `detail 请求失败 ${top.id}`);
  const f0 = d.json.files[0];
  const file = await req(`/api/v1/assets/${encodeURIComponent(top.id)}/file?path=${encodeURIComponent(f0.path)}`);
  assert(file.status === 200 && file.h.get("x-sha256") === f0.sha256, `file sha256 不一致：${f0.path}`);
  const savedOne = (d.json.tokenCost?.regenerate || 0) - (d.json.tokenCost?.reuse || 0);
  assert(savedOne > 0, "tokenCost 数据异常，省 token 量必须 > 0");
  console.log(`[demo] install ${top.id} → ${d.json.files.length} files, sha256 ok, saved ~${savedOne} tok`);

  // 6) 复用（带 token，真实改账本）
  const tok = tokenOf("dev.linh");
  assert(tok?.token, "tokens.json 里没有 dev.linh 的 token");
  const auth = { authorization: "Bearer " + tok.token };
  const re = await req(`/api/v1/assets/${encodeURIComponent(top.id)}/reuse`, { method: "POST", headers: auth });
  assert(re.status === 200 && re.json?.ledger, `reuse 失败 ${re.status}`);
  console.log(`[demo] reuse ${top.id} → ledger=${re.json.ledger.state}, asset reuse=${re.json.reuse}`);

  // 7) me（鉴权读账本）
  const me1 = await req("/api/v1/me", { headers: auth });
  assert(me1.status === 200 && me1.json?.ledger, "me 请求失败");

  // 8) 上传合法 manifest → 201 + 六步扫描全 ok
  const text = "export function echo(s) { return s; }\n";
  const manifest = {
    id: "dev.linh/demo-echo",
    type: "util",
    title: "演示回显函数",
    description: "字符串回显 工具 函数，演示上传链路",
    version: "1.0.0",
    author: "dev.linh",
    files: [{ path: "echo.js", lang: "js", bytes: Buffer.byteLength(text), sha256: createHash("sha256").update(text).digest("hex") }],
    content: [{ path: "echo.js", text }],
    reusePoints: ["一行回显，演示链路专用"],
    tokenCost: { regenerate: 9000, reuse: 300 },
    license: "MIT",
  };
  const up = await req("/api/v1/assets", {
    method: "POST",
    headers: Object.assign({ "content-type": "application/json" }, auth),
    body: JSON.stringify(manifest),
  });
  assert(up.status === 201, `上传失败 ${up.status}：${up.txt.slice(0, 140)}`);
  const scan = up.json?.scan || {};
  const six = ["syntax", "fields", "secret", "scene", "ratio", "similarity"];
  const sixOk = six.every((k) => scan[k] === "ok");
  console.log(`[demo] upload ${manifest.id} → ${up.json?.status || up.status}, scan ${sixOk ? "六步 ok" : JSON.stringify(scan)}`);
  assert(sixOk, `扫描六步未全 ok：${JSON.stringify(scan)}`);

  // 9) uploaded +1
  const me2 = await req("/api/v1/me", { headers: auth });
  assert(me2.status === 200, "me 二次请求失败");
  assert(me2.json.ledger.uploaded === me1.json.ledger.uploaded + 1,
    `uploaded 未 +1（${me1.json.ledger.uploaded} → ${me2.json.ledger.uploaded}）`);

  console.log("[demo] PASS");
} catch (e) {
  pass = false;
  console.log(`[demo] FAIL — ${e.message}`);
} finally {
  server.kill();
  if (!KEEP) spawnSync(process.execPath, ["server/seed.mjs"], { stdio: "ignore" });
}
process.exit(pass ? 0 : 1);
