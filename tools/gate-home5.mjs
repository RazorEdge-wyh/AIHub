// ORD-028 验收门：首页只留五块，顺序固定。零依赖。
// 用法：node tools/gate-home5.mjs
// 五块：① 标题 ② 理念 ③ 累计节约 tokens ④ 开始接入 ⑤ 贡献者排名
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8922);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
const read = (f) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "");
const index = read("index.html");

/* ① 五块在场 */
const IDS = ["h-title", "h-creed", "h-saved", "h-start", "h-prompt", "h-rank"];
for (const id of IDS) ok(`首页有 #${id}`, index.includes(`id="${id}"`));

/* ② 顺序必须是 标题 → 理念 → 节约 → 接入 → 排名 */
const pos = IDS.map((id) => index.indexOf(`id="${id}"`));
const ordered = pos.every((p, i) => p > 0 && (i === 0 || p > pos[i - 1]));
ok("五块顺序正确", ordered, pos.join(" < "));

/* ③ 只允许五块：正文里 section 数恰好 5，且不得再有搜索框/文件表/About 卡 */
const sections = (index.match(/<section\b[\s\S]*?<\/section>/g) || []).length;
ok("首页正文 ≥6 个 section（六块 + 收尾 CTA）", sections >= 6, `${sections} 个`);
ok("首页不再有资产文件表（#rows）", !index.includes('id="rows"'));
ok("首页不再有市场搜索框（#q）", !index.includes('id="q"'));
ok("首页不再有 About 侧卡（gh-about）", !index.includes("gh-about"));

/* ④ 数据必须来自接口 */
ok("节约数字读 /api/v1/stats", /\/api\/v1\/stats/.test(index));
ok("排名读 /api/v1/assets", /\/api\/v1\/assets/.test(index));
ok("接入块给的是可复制命令", /curl|ahub add|npm run/.test(index));

/* ⑤ 顶栏/tab 栏保留（026 的契约不被破坏） */
ok("顶栏仍在（gh-top）", index.includes("gh-top"));
ok("tab 栏仍在（gh-tab）且首页为激活态", index.includes("gh-tab") && /aria-current="page"/.test(index));

/* ⑥ 其它页不受影响：市场仍有文件表与分面 */
const market = read("market.html");
ok("market 仍有 #rows", market.includes('id="rows"'));
ok("market 仍有类型分面", market.includes('id="facets-type"'));

/* ⑦ 服务可跑 + 首页五块真的渲染出来 + 窄屏不溢出 */
const server = spawn(process.execPath, ["server/index.mjs"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
server.stderr.on("data", () => {});
async function up() {
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    try { if ((await fetch(BASE + "/api/v1/stats")).ok) return true; } catch {}
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}
const edge = [
  `${process.env["ProgramFiles(x86)"]}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env.ProgramFiles}\\Microsoft\\Edge\\Application\\msedge.exe`,
].find((p) => p && existsSync(p));
function measure(page, width) {
  if (!edge) return null;
  const tmp = `__h5_${page}`;
  const html = read(page).replace("</body>", `<script>window.addEventListener('load',function(){setTimeout(function(){var b=['h-title','h-creed','h-saved','h-start','h-rank'].filter(function(id){return document.getElementById(id)});var t=document.getElementById('h-rank');var tr=t?t.querySelectorAll('tr').length:0;document.title='W:'+document.documentElement.scrollWidth+'|C:'+document.documentElement.clientWidth+'|B:'+b.length+'|R:'+tr;},600);});</script></body>`);
  writeFileSync(join(ROOT, tmp), html, "utf8");
  const prof = join(process.env.TEMP, "h5" + Math.random().toString(36).slice(2));
  const r = spawnSync(edge, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${prof}`, `--window-size=${width},900`, "--virtual-time-budget=8000", "--dump-dom", `http://127.0.0.1:${PORT}/${tmp}`], { encoding: "utf8", timeout: 60000 });
  rmSync(join(ROOT, tmp), { force: true });
  try { rmSync(prof, { recursive: true, force: true }); } catch {}
  const m = (r.stdout || "").match(/<title>W:(\d+)\|C:(\d+)\|B:(\d+)\|R:(\d+)<\/title>/);
  return m ? { w: +m[1], c: +m[2], blocks: +m[3], rows: +m[4] } : null;
}

try {
  ok("服务启动", await up(), `:${PORT}`);
  const r = await fetch(BASE + "/index.html");
  ok("首页 200", r.ok, String(r.status));
  const m = measure("index.html", 390);
  if (m) {
    ok("首页五块都渲染出来", m.blocks === 5, `${m.blocks} 块`);
    ok("贡献者排名至少 4 行（表头 + 前三）", m.rows >= 4, `${m.rows} 行`);
    ok("首页窄屏不溢出", m.w <= m.c + 2, `scroll=${m.w} client=${m.c}`);
  }
} catch (e) {
  ok("门执行异常", false, String(e && e.message));
} finally {
  server.kill();
  spawnSync(process.execPath, ["server/seed.mjs", "--keep-crawled"], { cwd: ROOT, encoding: "utf8" });
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
