// 反克隆门：站点不得搬运第三方站点的 HTML/CSS/商标。零依赖。
// 用法：node tools/gate-no-clone.mjs
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PAGES = ["index.html", "market.html", "asset.html", "spec.html", "api.html", "upload.html", "leaderboard.html"];
const read = (f) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

/* ① 被搬运的抓取物不得存在 */
ok("不存在 assets/js/gh-chrome.js", !existsSync(join(ROOT, "assets/js/gh-chrome.js")));
const jsFiles = existsSync(join(ROOT, "assets/js")) ? readdirSync(join(ROOT, "assets/js")) : [];
for (const f of jsFiles) {
  const s = read("assets/js/" + f);
  ok(`assets/js/${f} 不含 Primer 类名`, !/Primer_Brand__|octicon-/.test(s), /Primer_Brand__|octicon-/.test(s) ? "含 GitHub 内部类名" : "");
}

/* ② 页面不得引用第三方 chrome / 出现对方商标文案 */
const union = PAGES.map(read).join("\n");
ok("页面不引 gh-chrome", !/gh-chrome/.test(union));
for (const bad of ["Octocat", "octocat", "Sign in", "Sign up", "Primer_Brand__"]) {
  ok(`页面不含「${bad}」`, !union.includes(bad));
}

/* ③ 顶栏必须是我们自己的品牌与计数 */
const main = read("assets/js/main.js");
ok("main.js 注入自有顶栏（AIHub + assets/saved）", /AIHub/.test(main) && /assets/.test(main));
ok("main.js 注入自有页脚（契约版本）", /SPEC-v1/.test(main));

/* ④ 垃圾目录不得留在仓库根 */
ok(".tmp/ 已清理", !existsSync(join(ROOT, ".tmp")));

/* ⑤ 设计 token 仍是自有配色 */
const css = read("assets/css/main.css");
ok("CSS 用自有 token（--paper/--ink/--link）", /--paper:/.test(css) && /--ink:/.test(css) && /--link:/.test(css));
ok("CSS 不含 GitHub 品牌蓝 #0969da", !/#0969da/i.test(css));

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
