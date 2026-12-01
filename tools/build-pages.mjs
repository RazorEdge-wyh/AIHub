// 做什么：生成 GitHub Pages 静态站（.pages-dist/）——
//   仓库前端是「静态页 + 动态 API」，Pages 只能托管静态文件，本脚本把全量资产打成前端快照：
//   1) 拷 7 页 HTML + assets/**（css/js/fonts）+ vendor/anime + llms.txt/skill.md 入口
//   2) main.css 字体路径 /assets/fonts/ → 相对 assets/fonts/（Pages 项目页挂 /AIHub/ 子路径，根绝对路径会 404）
//   3) 重写 data.js：AHUB_DATA = 全量 400 条完整 manifest（摘要字段 n/one_line 兼容 api.js fallback 形状）
//   4) 注入 pages-patch.js：stats 快照（首页大数字不再显示 0）+ file() 覆盖为引导文案（静态页无正文）
// 用法：node tools/build-pages.mjs [--serve 8080]（--serve 本地起静态服务自查，Ctrl+C 退出）
// 依赖什么：Node 22 内置模块；输出目录 .pages-dist（.gitignore 排除，不入主分支）
// 怎么删：删本文件 + .pages-dist/ 即无残留
// 规范：docs/DEPLOY.md（Pages 章节）· assets/js/api.js（AHUB_DATA 快照契约）
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const OUT = join(ROOT, ".pages-dist");

const db = JSON.parse(readFileSync(join(ROOT, "data/db.json"), "utf8"));
const assets = (db.assets || []).filter((a) => a.status === "approved");
console.log("[1/4] 资产快照源：", assets.length, "条（approved）");

/* 快照资产：兼容 api.js 两处消费形状——list/menu 摘要（id/type/title/one_line/reuse/n）与 detail 全字段 */
const snap = assets.map((a) => ({
  ...a,
  n: a.title + " · " + a.type + " · ↻" + (a.reuseCount || 0), // menu fallback 用
  one_line: String(a.description || "").slice(0, 60),          // list 摘要用
  reuse: a.reuseCount || 0,                                    // list/署名墙用
}));

/* 重算 saved：与 /api/v1/stats 同口径（Σ tokenCost.regenerate × reuseCount） */
const saved = snap.reduce((s, a) => s + ((a.tokenCost && a.tokenCost.regenerate) || 0) * (a.reuseCount || 0), 0);
const authors = new Set(snap.map((a) => a.author)).size;

/* [2/4] 拷贝静态骨架 */
mkdirSync(OUT, { recursive: true });
for (const f of ["index.html", "market.html", "asset.html", "spec.html", "api.html", "upload.html", "leaderboard.html", "llms.txt", "skill.md"]) {
  if (existsSync(join(ROOT, f))) cpSync(join(ROOT, f), join(OUT, f));
}
cpSync(join(ROOT, "assets"), join(OUT, "assets"), { recursive: true });
cpSync(join(ROOT, "vendor/anime"), join(OUT, "vendor/anime"), { recursive: true });

/* CSS 字体路径修正：Pages 项目页在 /<repo>/ 子路径下，根绝对路径 /assets/ 会 404。
   注意 url() 相对的是 CSS 文件位置（assets/css/）而非页面——必须写 ../fonts/（css 相对解析教训：
   ../vendor/ 教训同源），页面根相对 assets/fonts/ 在子路径下同样解析错误。 */
const cssPath = join(OUT, "assets/css/main.css");
writeFileSync(cssPath, readFileSync(cssPath, "utf8").replaceAll('"/assets/fonts/', '"../fonts/'));
console.log("[2/4] 静态骨架拷贝完成（css 字体路径已改相对）");

/* [3/4] 重写 data.js：全量完整 manifest 快照 */
const dataJs =
  "// Pages 快照（自动生成：node tools/build-pages.mjs，来源 data/db.json，勿手改）\n" +
  "// AHUB_DATA = 全量资产 manifest（GitHub Pages 静态部署专用，api.js 断线回落此快照）\n" +
  'window.AHUB_DATA = {"generatedAt":' + JSON.stringify(new Date().toISOString()) +
  ',"source":"data/db.json (pages build)","count":' + snap.length + ',"assets":' + JSON.stringify(snap) + "};\n";
writeFileSync(join(OUT, "assets/js/data.js"), dataJs);
console.log("[3/4] data.js 快照重写：", snap.length, "条 · saved=" + saved.toLocaleString("en-US"));

/* [4/4] pages-patch.js：stats 快照 + file() 引导（在 api.js/data.js 之后加载） */
const patchJs =
  "/* Pages 静态部署补丁（build-pages 生成）：\n" +
  "   1) AHUB.stats/ready 在 _fallback 结果上覆盖为真实快照统计（api.js 的 fallback 内部吞错返回 saved:0，\n" +
  "      永不 reject，所以必须做结果级覆盖而不是 .catch 兜底——否则首页大数字显示 0）\n" +
  "   2) AHUB.file 覆盖为引导文案——静态页无文件正文服务，引导本地 npm run demo */\n" +
  "(function () {\n" +
  "  var S = " + JSON.stringify({ assets: snap.length, authors, saved }) + ";\n" +
  "  var SNAP = { assets: S.assets, byStatus: { approved: S.assets }, saved: S.saved, _fallback: true };\n" +
  "  var origStats = window.AHUB.stats.bind(window.AHUB);\n" +
  "  window.AHUB.stats = function () {\n" +
  "    return origStats().then(function (s) { return (s && s._fallback) ? SNAP : s; });\n" +
  "  };\n" +
  "  var origReady = window.AHUB.ready.bind(window.AHUB);\n" +
  "  window.AHUB.ready = function () {\n" +
  "    return origReady().then(function (s) { return (s && s._fallback) ? SNAP : s; });\n" +
  "  };\n" +
  "  window.AHUB.file = function () {\n" +
  '    return Promise.resolve({ error: "E_PAGES_READONLY", message: "GitHub Pages 为静态快照，不含文件正文；npm run demo 本地起服务后可取正文并校验 sha256。" });\n' +
  "  };\n" +
  "})();\n";
writeFileSync(join(OUT, "assets/js/pages-patch.js"), patchJs);
/* 给每页 HTML 补 pages-patch.js 引用（data.js 之后） */
for (const f of readdirSync(OUT).filter((x) => x.endsWith(".html"))) {
  const p = join(OUT, f);
  let html = readFileSync(p, "utf8");
  if (!html.includes("pages-patch.js")) {
    html = html.replace(/(<script src="assets\/js\/data\.js"><\/script>)/, '$1\n  <script src="assets/js/pages-patch.js"></script>');
    writeFileSync(p, html);
  }
}
/* stats 写进独立 JSON，patch 读取 */
writeFileSync(join(OUT, "assets/js/pages-stats.json"), JSON.stringify({ assets: snap.length, authors, saved }));

/* pages-patch.js 需要先加载 stats——改为直接内联常量（避免再发一个 fetch） */
const patchInline = patchJs.replace("window.AHUB_STATS || { assets: 0, saved: 0 }", JSON.stringify({ assets: snap.length, authors, saved }));
writeFileSync(join(OUT, "assets/js/pages-patch.js"), patchInline);
console.log("[4/4] pages-patch 注入完成（stats=" + snap.length + "/" + saved.toLocaleString("en-US") + " tok）");

/* 可选：本地静态服务自查 */
if (process.argv.includes("--serve")) {
  const port = Number(process.argv[process.argv.indexOf("--serve") + 1]) || 8080;
  const http = await import("node:http");
  const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2", ".txt": "text/plain", ".md": "text/markdown" };
  http.createServer((req, res) => {
    let p = join(OUT, decodeURIComponent(req.url.split("?")[0]));
    if (p.endsWith("\\") || p.endsWith("/")) p = join(p, "index.html");
    try {
      const body = readFileSync(p);
      res.writeHead(200, { "content-type": types[p.slice(p.lastIndexOf("."))] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404); res.end("not found");
    }
  }).listen(port, () => console.log("静态服务：" + (port === 8080 ? "http://127.0.0.1:8080" : "http://127.0.0.1:" + port)));
}
console.log("[DONE] .pages-dist/ 已生成，总大小：" + (function () { let s = 0; for (const f of readdirSync(OUT, { recursive: true })) { try { s += statSync(join(OUT, f)).size; } catch {} } return (s / 1024 / 1024).toFixed(2); })() + " MB");
