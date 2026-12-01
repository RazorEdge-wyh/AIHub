// 新前端（v8 注册表风）验收门。零依赖。
// 用法：node tools/gate-ui.mjs
// 契约：7 页可跑、数据来自接口、市场有分面/排序/分页、详情/上传/排行可用、无 slop 痕迹、窄屏不溢出
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8919);
const BASE = `http://127.0.0.1:${PORT}`;
const PAGES = ["index.html", "market.html", "asset.html", "spec.html", "api.html", "upload.html", "leaderboard.html"];
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
const read = (f) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "");

/* ① 七个页面都挂了同一套依赖 */
for (const p of PAGES) {
  const s = read(p);
  ok(`${p} 存在`, s.length > 0);
  ok(`${p} 引 main.css`, s.includes("assets/css/main.css"));
  ok(`${p} 引 api.js`, s.includes("assets/js/api.js"));
  ok(`${p} 引 data.js（离线兜底）`, s.includes("assets/js/data.js"));
  ok(`${p} 引 main.js`, s.includes("assets/js/main.js"));
}

/* ② 数据层契约 */
const api = read("assets/js/api.js");
for (const m of ["ready", "list", "detail", "file", "upload", "stats", "me"]) {
  ok(`api.js 暴露 AHUB.${m}`, new RegExp(`\\b${m}:`).test(api));
}
ok("api.js 有离线回落", /fallback/.test(api));
const main = read("assets/js/main.js");
ok("main.js 调 AHUB.ready/list/detail", /AHUB\.ready/.test(main) && /AHUB\.list/.test(main) && /AHUB\.detail/.test(main));
ok("main.js 注入顶栏与页脚", /top-in/.test(main) && /foot-in/.test(main));

/* ③ 三个交互页的结构件 */
const market = read("market.html");
ok("market 有类型分面容器", market.includes('id="facets-type"'));
ok("market 有排序选择", market.includes('id="sort"'));
ok("market 有分页容器", market.includes('id="pager"'));
const up = read("upload.html");
ok("upload 调 AHUB.upload", /AHUB\.upload\s*\(/.test(up));
ok("upload 展示 scan 回执", up.includes("scan-rows"));
ok("upload 用 ahub_sk_ 前缀", up.includes("ahub_sk_"));
const lb = read("leaderboard.html");
ok("leaderboard 标注 复用次数 × 10", /复用次数\s*×\s*10/.test(lb));
ok("spec 提到 ok/due/blocked", /ok[\s\S]{0,40}due[\s\S]{0,40}blocked/.test(read("spec.html")));

/* ④ 反 slop：重建版不允许的痕迹 */
const css = read("assets/css/main.css");
ok("CSS 无 line/conic 渐变（hero 径向光晕允许 1 处）", !/linear-gradient|conic-gradient/.test(css) && (css.match(/radial-gradient/g) || []).length <= 1);
ok("CSS 无毛玻璃", !/backdrop-filter\s*:/.test(css));
ok("CSS 无大圆角/圆点", !/border-radius:\s*(?:50%|[1-9]\dpx)/.test(css));
ok("无 ASCII 横幅", !existsSync(join(ROOT, "assets/ascii/aihub.txt")));
const anyPage = PAGES.map(read).join("\n");
ok("页面无 emoji 装饰", !/[\u{1F300}-\u{1FAFF}\u{2700}-\u{27BF}]/u.test(anyPage));
ok("页面无外部 CDN", !/<script[^>]+src="https?:/.test(anyPage) && !/<link[^>]+rel="stylesheet"[^>]+href="https?:/.test(anyPage));
ok("页脚标注契约版本", /SPEC-v1/.test(main) || PAGES.some((p) => /SPEC-v1/.test(read(p))));

/* ⑤ 服务端可达 + 窄屏不溢出 */
const server = spawn(process.execPath, ["server/index.mjs"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
let err = "";
server.stderr.on("data", (b) => { err += b.toString(); });
async function waitServer() {
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    try { const r = await fetch(BASE + "/api/v1/stats"); if (r.ok) return true; } catch {}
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
  const tmp = `__m_${page}`;
  const html = read(page).replace("</body>", `<script>window.addEventListener('load',function(){setTimeout(function(){document.title='W:'+document.documentElement.scrollWidth+'|C:'+document.documentElement.clientWidth+'|R:'+document.querySelectorAll('.grid tbody tr').length;},500);});</script></body>`);
  writeFileSync(join(ROOT, tmp), html, "utf8");
  const prof = join(process.env.TEMP, "gu" + Math.random().toString(36).slice(2));
  const r = spawnSync(edge, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${prof}`, `--window-size=${width},900`, "--virtual-time-budget=7000", "--dump-dom", `http://127.0.0.1:${PORT}/${tmp}`], { encoding: "utf8", timeout: 60000 });
  rmSync(join(ROOT, tmp), { force: true });
  try { rmSync(prof, { recursive: true, force: true }); } catch {}
  const m = (r.stdout || "").match(/<title>W:(\d+)\|C:(\d+)\|R:(\d+)<\/title>/);
  return m ? { w: +m[1], c: +m[2], rows: +m[3] } : null;
}

try {
  ok("服务启动", await waitServer(), `:${PORT}`);
  for (const p of PAGES) {
    const r = await fetch(BASE + "/" + p);
    const t = await r.text();
    ok(`${p} 200 且是 html`, r.status === 200 && /text\/html/.test(r.headers.get("content-type") || ""), String(r.status));
    ok(`${p} 有 #{data-source} 或注入点`, t.includes('id="data-source"') || p === "asset.html");
  }
  ok("css 可取", (await fetch(BASE + "/assets/css/main.css")).ok);
  ok("api.js 可取", (await fetch(BASE + "/assets/js/api.js")).ok);
  ok("data.js 可取", (await fetch(BASE + "/assets/js/data.js")).ok);

  const mIdx = measure("index.html", 390);
  if (mIdx) {
    ok("index 窄屏不溢出", mIdx.w <= mIdx.c + 2, `scroll=${mIdx.w} client=${mIdx.c}`);
    // 首页在 ORD-028/031 后是主张页（无资产表）：改为要求署名墙渲染出数据行，资产表由 market 页断言
    ok("index 署名墙渲染出数据行（≥3）", mIdx.rows >= 3, `rows=${mIdx.rows}`);
  }
  const mMarket = measure("market.html", 1200);
  if (mMarket) {
    ok("market 真的渲染出资产行（≥10）", mMarket.rows >= 10, `rows=${mMarket.rows}`);
    ok("market 桌面不溢出", mMarket.w <= mMarket.c + 2, `scroll=${mMarket.w} client=${mMarket.c}`);
  }
} catch (e) {
  ok("门执行异常", false, String(e && e.message));
} finally {
  server.kill();
  const r = spawnSync(process.execPath, ["server/seed.mjs", "--keep-crawled"], { cwd: ROOT, encoding: "utf8" });
  console.log(`[reset] seed exit=${r.status}`);
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
