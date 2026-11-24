// ORD-004 · 渲染冒烟：系统 Edge/Chrome headless 抓 DOM，验证「live api」与「static fallback」两态
// 做什么：在线态必须出现 live api、离线 file:// 态必须出现 static fallback，两态卡片数 > 0，
//        数值断言只比对 DOM 的 data-count 属性与 /api/v1/stats（不信动画中的文本）
// 用法：node tools/smoke-render.mjs     （找不到浏览器打印 SKIP 并以 0 退出）
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.PORT || 8899);
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = join(ROOT, "smoke-tmp.html");

// 浏览器探测：x86 Edge → x64 Edge → Chrome，找不到就 SKIP（不能因没浏览器判失败）
const CANDIDATES = [
  join(process.env["ProgramFiles(x86)"] || "", "Microsoft", "Edge", "Application", "msedge.exe"),
  join(process.env["ProgramFiles"] || "", "Microsoft", "Edge", "Application", "msedge.exe"),
  join(process.env["ProgramFiles"] || "", "Google", "Chrome", "Application", "chrome.exe"),
  join(process.env["ProgramFiles(x86)"] || "", "Google", "Chrome", "Application", "chrome.exe"),
].filter(Boolean);
const browser = CANDIDATES.find((p) => existsSync(p));
if (!browser) {
  console.log("[smoke] SKIP — 未找到 msedge/chrome，跳过渲染冒烟");
  process.exit(0);
}
console.log(`[smoke] browser=${browser}`);

// RUN-4 教训：抓 DOM 前禁动画；数值只信 data-count 属性。临时副本抓完即删。
const inject = "<style>*{animation:none!important;transition:none!important}.reveal{opacity:1!important;transform:none!important}</style>";
const html = readFileSync(join(ROOT, "index.html"), "utf8").replace("</head>", inject + "\n</head>");
writeFileSync(TMP, html);

let pass = true;
let server = null;
function fail(msg) { pass = false; console.log(`[smoke] FAIL — ${msg}`); }

function capture(url) {
  const r = spawnSync(browser,
    ["--headless", "--disable-gpu", "--virtual-time-budget=8000", "--dump-dom", url],
    { encoding: "utf8", timeout: 60000 });
  return (r.stdout || "") + (r.stderr || "");
}
function cardsOf(dom) { return (dom.match(/asset-card/g) || []).length; }
function countsOf(dom) {
  return [...dom.matchAll(/data-count="(\d+)"/g)].map((m) => Number(m[1]));
}
async function waitUp(ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(BASE + "/api/v1/stats"); if (r.ok) return true; } catch {}
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

try {
  // 态 1：服务在跑（http://）→ 必须出现 live api
  server = spawn(process.execPath, ["server/index.mjs"], {
    env: Object.assign({}, process.env, { PORT: String(PORT) }),
    stdio: ["ignore", "ignore", "pipe"],
  });
  const up = await waitUp();
  if (!up) {
    fail("服务 8s 内未就绪");
  } else {
    const st = await fetch(BASE + "/api/v1/stats").then((r) => r.json());
    const dom = capture(BASE + "/smoke-tmp.html");
    const cards = cardsOf(dom);
    if (!/live api/i.test(dom)) fail("在线态 DOM 未出现 live api");
    if (cards <= 0) fail(`在线态卡片数=${cards}`);
    // 数值断言：DOM data-count 与 stats 一致（assets/reuse/saved/authors）
    const counts = countsOf(dom);
    const expect = [st.assets, st.reuse, st.saved, st.authors];
    const missing = expect.filter((n) => !counts.includes(n));
    if (missing.length) fail(`data-count 与 stats 不符 counts=[${counts.join(",")}] missing=${missing.join(",")}`);
    if (pass) console.log(`[smoke] live api 态 PASS — cards=${cards}, data-count 命中 stats(${expect.join("/")})`);
  }
} catch (e) {
  fail(e.message);
} finally {
  if (server) server.kill();
}

// 态 2：停服后 file:// → 必须出现 static fallback（mock 兜底渲染）
const dom2 = capture("file:///" + TMP.replace(/\\/g, "/"));
const cards2 = cardsOf(dom2);
if (!/static fallback/i.test(dom2)) fail("离线态 DOM 未出现 static fallback");
if (cards2 <= 0) fail(`离线态卡片数=${cards2}`);
if (pass) console.log(`[smoke] static fallback 态 PASS — cards=${cards2}`);

try { unlinkSync(TMP); } catch {}
console.log(pass ? "[smoke] PASS" : "[smoke] FAIL");
process.exit(pass ? 0 : 1);
