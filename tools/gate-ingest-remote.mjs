// ORD-011 验收门：公开仓库 ingest，用本地 fixture 模拟 GitHub（不联网）。
// 用法：node tools/gate-ingest-remote.mjs
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
let BASE = ""; // 监听后回填（用 0 端口避免与残留进程冲突）
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

let requests = 0;
const hits = [];
const SKILL = "# 代码审查技能\n\n你是资深审查者。先结论后证据。\n";
const TOOL = "# util helper: 批量重命名前的校验\nimport os\n\ndef check(p):\n    return os.path.exists(p)\n";
const PROMPT = "# 中文写作提示词\n\n角色：编辑。指令：先列大纲。\n";

const server = createServer((req, res) => {
  requests++;
  const u = new URL(req.url, "http://fixture.local");
  hits.push(u.pathname + (u.search || ""));
  const json = (obj) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  const raw = (txt) => { res.writeHead(200, { "content-type": "application/vnd.github.raw" }); res.end(txt); };
  const p = u.pathname;

  if (p === "/rate_limit") return json({ resources: { core: { remaining: 4000 } } });
  if (p === "/repos/demo/repo") return json({ default_branch: "main", license: { spdx_id: "MIT" } });
  if (p === "/repos/nolicense/repo") return json({ default_branch: "main", license: { spdx_id: "NOASSERTION" } });
  if (p === "/repos/missing/repo") { res.writeHead(404, { "content-type": "application/json" }); return res.end('{"message":"Not Found"}'); }

  // 递归树：故意 truncated=true，逼出子树回退
  if (p === "/repos/demo/repo/git/trees/main") {
    if (u.search.includes("recursive")) return json({ sha: "root", truncated: true, tree: [{ path: "skills", type: "tree", sha: "t1" }] });
    return json({ sha: "root", tree: [{ path: "skills", type: "tree", sha: "t1" }, { path: "prompts", type: "tree", sha: "t2" }] });
  }
  if (p === "/repos/demo/repo/git/trees/t1") return json({ sha: "t1", tree: [{ path: "skill.md", type: "blob", sha: "b1" }] });
  if (p === "/repos/demo/repo/git/trees/t2") return json({ sha: "t2", tree: [{ path: "write.md", type: "blob", sha: "b2" }] });
  if (p === "/repos/nolicense/repo/git/trees/main") {
    return json({ sha: "n1", truncated: false, tree: [{ path: "prompts/write.md", type: "blob", sha: "b3" }] });
  }

  if (p.startsWith("/repos/demo/repo/contents/")) {
    if (p.endsWith(".md")) return raw(p.includes("skill") ? SKILL : PROMPT);
    return raw(TOOL);
  }
  if (p.startsWith("/repos/nolicense/repo/contents/")) return raw(PROMPT);

  res.writeHead(404, { "content-type": "application/json" });
  res.end('{"message":"Not Found"}');
});

// 注意：必须用异步 spawn。fixture 服务器跑在本进程里，spawnSync 会阻塞事件循环，
// 子进程的 fetch 永远得不到应答 → 任何实现都会 90s 超时（exit=null）。这是本门曾经的 bug（ORD-011 发现）。
function cli(args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(ROOT, "cli/ahub.mjs"), ...args], {
      cwd: ROOT,
      env: { ...process.env, AHUB_GITHUB_BASE: BASE, AHUB_BASE: BASE, ...env },
    });
    let out = "";
    let errOut = "";
    child.stdout.on("data", (d) => { out += d.toString(); });
    child.stderr.on("data", (d) => { errOut += d.toString(); });
    const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* ignore */ } }, 90000);
    child.on("close", (code) => {
      clearTimeout(timer);
      const txt = `${out}${errOut}`.trim();
      let parsed = null;
      const starts = [...txt.matchAll(/[[{]/g)].map((m) => m.index);
      for (const s of starts) { try { parsed = JSON.parse(txt.slice(s)); break; } catch { /* next */ } }
      resolve({ exit: code === null ? -1 : code, txt, parsed });
    });
  });
}

await new Promise((r) => server.listen(0, "127.0.0.1", r));
BASE = `http://127.0.0.1:${server.address().port}`;
try {
  const dbBefore = existsSync(join(ROOT, "data/db.json")) ? readFileSync(join(ROOT, "data/db.json"), "utf8") : "";
  rmSync(join(ROOT, ".tmp/ingest-state.json"), { force: true });

  const a = await cli(["ingest", "--repo", "demo/repo", "--dry-run", "--json"]);
  ok("--repo dry-run 退出码 0", a.exit === 0, `exit=${a.exit} ${a.txt.slice(-180)}`);
  ok("输出可解析 JSON", !!a.parsed, a.txt.slice(0, 120));
  const cands = a.parsed?.candidates || a.parsed?.items || [];
  ok("候选 ≥2", cands.length >= 2, `candidates=${cands.length}`);
  ok("报告 truncatedWarning", a.parsed?.truncatedWarning === true, String(a.parsed?.truncatedWarning));
  ok("走了子树回退（请求过 /git/trees/t1 或 /t2）", hits.some((h) => /\/git\/trees\/t[12]/.test(h)), hits.filter((h) => /trees/.test(h)).join(" "));

  const m0 = (cands[0]?.manifest || cands[0]) || {};
  ok("候选 status=pending", m0.status === "pending", String(m0.status));
  ok("候选 quarantine=true", m0.quarantine === true, String(m0.quarantine));
  ok("候选带 source.repo", !!m0.source?.repo, JSON.stringify(m0.source || {}));
  ok("候选 license=MIT", m0.license === "MIT", String(m0.license));
  ok("候选 files[].sha256 合规", Array.isArray(m0.files) && m0.files.every((f) => /^[a-f0-9]{64}$/.test(f.sha256 || "")), "sha256");

  const after = existsSync(join(ROOT, "data/db.json")) ? readFileSync(join(ROOT, "data/db.json"), "utf8") : "";
  ok("dry-run 未改 data/db.json", dbBefore === after);

  /* 断点续抓 */
  const before2 = requests;
  const b = await cli(["ingest", "--repo", "demo/repo", "--dry-run", "--json"]);
  const delta2 = requests - before2;
  ok("第二次运行 resumed=true", b.parsed?.resumed === true, String(b.parsed?.resumed));
  ok("第二次 skipped>0", Number(b.parsed?.skipped || 0) > 0, String(b.parsed?.skipped));
  ok("第二次请求更少", delta2 < before2, `first=${before2} second=${delta2}`);

  /* 无许可证仓库 → NOASSERTION，不许猜 */
  const n = await cli(["ingest", "--repo", "nolicense/repo", "--dry-run", "--json"]);
  const nc = (n.parsed?.candidates || [])[0] || {};
  const nm = nc.manifest || nc;
  ok("无 LICENSE → license=NOASSERTION", nm.license === "NOASSERTION", String(nm.license));
  ok("无 LICENSE → 仍 quarantine=true", nm.quarantine === true, String(nm.quarantine));

  /* 错误路径 */
  const bad = await cli(["ingest", "--repo", "missing/repo", "--dry-run"]);
  ok("404 仓库非 0 退出", bad.exit !== 0, String(bad.exit));
  ok("404 不打裸栈", !/at (Object|Module)\.<anonymous>/.test(bad.txt), bad.txt.slice(0, 80));

  /* 无 token 上传 */
  const post = await cli(["ingest", "--repo", "demo/repo", "--post", "--json"], { AHUB_TOKEN: "" });
  ok("--post 无 token 明确报 E_AUTH", /E_AUTH|需要 token|token/i.test(post.txt) && post.exit !== 0, `${post.exit} ${post.txt.slice(0, 120)}`);
} finally {
  server.close();
  rmSync(join(ROOT, ".tmp/ingest-state.json"), { force: true });
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
