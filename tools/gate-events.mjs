// ORD-017 验收门：事件日志双写 + 可重放校验（不切读）。零依赖。
// 用法：node tools/gate-events.mjs
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8913);
const BASE = `http://127.0.0.1:${PORT}`;
const EV = join(ROOT, "data/events.jsonl");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

const token = (() => {
  const r = spawnSync(process.execPath, [join(ROOT, "cli/ahub.mjs"), "token", "new", "--author", "dev.linh"], { cwd: ROOT, encoding: "utf8" });
  const m = (r.stdout || "").match(/ahub_sk_[0-9a-f]{16,}/);
  return m ? m[0] : "";
})();
const auth = { authorization: "Bearer " + token, "content-type": "application/json" };

async function req(path, opts = {}) {
  const res = await fetch(BASE + path, { method: opts.method || "GET", headers: Object.assign({ accept: "application/json" }, opts.headers || {}), body: opts.body });
  const txt = await res.text();
  let json = null;
  try { json = txt ? JSON.parse(txt) : null; } catch { /* null */ }
  return { status: res.status, bytes: Buffer.byteLength(txt, "utf8"), json };
}
function lines() {
  if (!existsSync(EV)) return [];
  return readFileSync(EV, "utf8").split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } });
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

function manifest(i) {
  const body = `export const e${i} = "novel${i}token";\n` + `// novel${i}\n`.repeat(40);
  return {
    id: `dev.gate/event-demo-${i}`, type: "util",
    title: `事件门示例 ${i} novel${i}`, description: `novel${i} 批量重命名 前先 校验 的骨架`,
    version: "1.0.0", author: "dev.linh",
    files: [{ path: `src/e${i}.ts`, lang: "ts", bytes: Buffer.byteLength(body), sha256: "a".repeat(64) }],
    content: [{ path: `src/e${i}.ts`, text: body }],
    reusePoints: [`事件门 ${i}`], tokenCost: { regenerate: 9000, reuse: 300 },
    license: "MIT", tags: [`ev${i}`],
  };
}

try {
  const up = await waitUp();
  ok("服务启动", up, up ? `:${PORT}` : err.slice(0, 160));
  if (!up) throw new Error("server not up");

  ok("存在 data/events.jsonl", existsSync(EV));
  const l0 = lines();
  ok("事件行非空且可解析", l0.length > 0 && l0.every(Boolean), `lines=${l0.length}`);
  ok("每行含 seq/t/kind/prev_hash/hash", l0.every((e) => e.seq !== undefined && e.t && e.kind && e.prev_hash && e.hash), JSON.stringify(l0[0] || {}).slice(0, 120));
  ok("seq 从 1 开始且严格递增", l0.every((e, i) => Number(e.seq) === i + 1), `first=${l0[0]?.seq} last=${l0[l0.length - 1]?.seq}`);
  ok("哈希链连续（prev_hash == 上一行 hash）", l0.every((e, i) => i === 0 ? /^0{64}$/.test(String(e.prev_hash)) : String(e.prev_hash) === String(l0[i - 1].hash)), "链断点未定位");

  /* 双写：上传后事件必须增加，且 fold 仍与 db.json 一致 */
  const before = lines().length;
  const up1 = await req("/api/v1/assets", { method: "POST", headers: auth, body: JSON.stringify(manifest(1)) });
  ok("上传成功（201）", up1.status === 201, `${up1.status} ${up1.json?.code || ""}`);
  const after = lines().length;
  ok("上传后事件行增加", after > before, `${before} → ${after}`);

  const check1 = spawnSync(process.execPath, ["tools/rebuild-events.mjs", "--check"], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  ok("rebuild-events --check exit 0", check1.status === 0, `${(check1.stdout || "").trim().split(/\r?\n/).slice(-1)[0]}`);
  ok("check 输出含 match", /match/i.test(`${check1.stdout || ""}`), `${(check1.stdout || "").trim().slice(-80)}`);

  /* 复用事件也要落 */
  const before2 = lines().length;
  const ru = await req(`/api/v1/assets/${encodeURIComponent("dev.nova/use-debounce-fetch")}/reuse`, { method: "POST", headers: auth, body: "{}" });
  ok("复用请求成功", ru.status === 200, String(ru.status));
  ok("复用后事件行增加", lines().length > before2, `${before2} → ${lines().length}`);

  /* 篡改检测：改一行 payload 后 check 必须失败 */
  const raw = existsSync(EV) ? readFileSync(EV, "utf8") : "";
  const corrupted = raw.replace(/"kind":"(\w[\w.]*)"/, '"kind":"$1.tampered"');
  if (corrupted !== raw) {
    const { writeFileSync } = await import("node:fs");
    const bak = raw;
    writeFileSync(EV, corrupted, "utf8");
    const bad = spawnSync(process.execPath, ["tools/rebuild-events.mjs", "--check"], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
    writeFileSync(EV, bak, "utf8");
    ok("篡改后 --check 必须失败（哈希链有效）", bad.status !== 0, `exit=${bad.status}`);
  } else {
    ok("篡改后 --check 必须失败（哈希链有效）", true, "无可篡改字段，跳过");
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
