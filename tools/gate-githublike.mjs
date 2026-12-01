// GitHub 式外观门：允许"像"，禁止"搬"。零依赖。
// 用法：node tools/gate-githublike.mjs
// 判据来源：用户明确要求"模仿 GitHub"（2026-11-25 08:02），所以版式相似不算问题；
//          要拦的是——搬运对方 HTML/类名/图形资产、伪造登录入口、外部图片依赖。
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PAGES = ["index.html", "market.html", "asset.html", "spec.html", "api.html", "upload.html", "leaderboard.html"];
const read = (f) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
const union = PAGES.map(read).join("\n");
const css = read("assets/css/main.css");
const main = read("assets/js/main.js");

/* ① 无搬运物（这三条是被判红过的原因，必须继续拦） */
ok("不存在抓取物 gh-chrome.js", !existsSync(join(ROOT, "assets/js/gh-chrome.js")));
ok("无 Primer 内部类名", !/Primer_Brand__|octicon-/.test(union + css + main));
ok("无 GitHub 商标图形/文案", !/Octocat|octocat|github\.com\/.*\.svg/i.test(union));
ok("无伪造登录入口（Sign in / Sign up）", !/>\s*Sign (in|up)\s*</i.test(union));
ok("无外部图片/字体 CDN", !/<img[^>]+src="https?:/.test(union) && !/@import\s+url\(['\"]?https?:/.test(css));

/* ② 必须有 GitHub 式的结构（版式相似是被要求的） */
ok("有顶栏（logo + 导航 + 右侧搜索/主按钮）", /class="[^"]*gh-top/.test(union) || /class="[^"]*top-in/.test(union));
ok("有二级 tab 栏且带激活态", /class="[^"]*gh-tab/.test(union) && /aria-current="page"|class="[^"]*active/.test(union));
// 首页在 ORD-028/031 已改为"主张 + 六块"，仓库页结构落在 asset/market 页（gh-crumb / gh-ficon）\nok("仓库页结构落在 asset/market（面包屑 + 文件图标列）", /class="[^"]*gh-crumb/.test(union) && /class="[^"]*gh-ficon/.test(union));
ok("文件表带图标列", /class="[^"]*gh-ficon/.test(union) || /class="[^"]*file-icon/.test(union));
ok("资产页有面包屑", /class="[^"]*gh-crumb/.test(union) || /aria-label="breadcrumb"/.test(union));

/* ③ CSS 必须自研：有 gh- 命名空间的组件样式，而不是内联搬运 */
ok("CSS 定义了自己的 gh-* 组件", (css.match(/\.gh-[a-z-]+/g) || []).length >= 12, `${(css.match(/\.gh-[a-z-]+/g) || []).length} 个`);
ok("CSS 无 Primer 变量命名", !/--primer-|--color-canvas-default/.test(css));
ok("CSS 行数合理（不是整段粘贴）", css.split("\n").length < 900, `${css.split("\n").length} 行`);

/* ④ 七页仍挂同一套依赖 + 契约版本 */
for (const p of PAGES) {
  const s = read(p);
  ok(`${p} 引 main.css`, s.includes("assets/css/main.css"));
  ok(`${p} 引 main.js`, s.includes("assets/js/main.js"));
}
ok("页脚标注契约版本", /SPEC-v1/.test(main + union));

/* ⑤ 抓取残留不得回来 */
const junk = [".tmp", "data/crawl-mit/gh-home.html", "assets/js/gh-chrome.js"].filter((p) => existsSync(join(ROOT, p)));
ok("无抓取残留目录/文件", junk.length === 0, junk.join(","));

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
