// ORD-002（前端接真实 API）专用验收门。零依赖、只读文件、机器可判。
// 用法：node tools/gate-frontend.mjs
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PAGES = ["index.html", "market.html", "asset.html", "spec.html", "api.html", "upload.html", "leaderboard.html"];
const results = [];
const ok = (name, cond, detail) => results.push({ name, ok: !!cond, detail: detail || "" });
const read = (f) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "");

/* 1. 7 页都必须加载适配层，且 data.js 仍在（兜底） */
for (const p of PAGES) {
  const s = read(p);
  ok(`${p} 加载 api.js`, s.includes("assets/js/api.js"), s.includes("assets/js/api.js") ? "" : "缺 <script src=\"assets/js/api.js\">");
  ok(`${p} 保留 data.js 兜底`, s.includes("assets/js/data.js"));
}

/* 2. main.js 必须走适配层，而不是只读全局常量 */
const main = read("assets/js/main.js");
ok("main.js 调用 AHUB.ready", /AHUB\.ready\s*\(/.test(main));
ok("main.js 调用 AHUB.list", /AHUB\.list\s*\(/.test(main));
ok("main.js 调用 AHUB.detail", /AHUB\.detail\s*\(/.test(main));
ok("main.js 不再单靠 window.WH_DATA 渲染", /AHUB\./.test(main), "至少要有一处 AHUB.* 调用");

/* 3. 规范页必须与 SPEC 六条对齐 */
const specHtml = read("spec.html");
for (const w of ["W-01", "W-02", "W-03", "W-04", "W-05", "W-06"]) {
  ok(`spec.html 含 ${w}`, specHtml.includes(w));
}
ok("spec.html 提到配额状态机", /ok[\s\S]{0,20}due[\s\S]{0,20}blocked/.test(specHtml) || specHtml.includes("blocked"));

/* 4. API 页必须与契约对齐 */
const apiHtml = read("api.html");
for (const ep of ["/api/v1/assets", "/file", "/reuse", "/api/v1/me", "/api/v1/stats"]) {
  ok(`api.html 含端点 ${ep}`, apiHtml.includes(ep));
}
for (const code of ["E_VALIDATION", "E_AUTH", "E_DUPLICATE", "E_RATE", "E_RECIPROCITY"]) {
  ok(`api.html 含错误码 ${code}`, apiHtml.includes(code));
}
for (const h of ["x-hub-budget", "x-reciprocity"]) {
  ok(`api.html 含响应头 ${h}`, apiHtml.includes(h));
}

/* 5. 上传页必须真的能提交 */
const up = read("upload.html");
ok("upload.html 调用 AHUB.upload", /AHUB\.upload\s*\(/.test(up));
ok("upload.html 展示 scan 回执", /scan/i.test(up));
ok("upload.html token 前缀 ahub_sk_", up.includes("ahub_sk_"));

/* 6. 贡献分口径 */
const lb = read("leaderboard.html");
ok("leaderboard 贡献分=复用次数×10", /复用次数\s*[×x*]\s*10/.test(lb) || /复用次数 × 10/.test(lb));

/* 7. 旧品牌零残留（只看会进浏览器的文件） */
const BRAND = /WheelHub|whub|wheelhub\.dev/;
for (const f of [...PAGES, "assets/js/main.js", "assets/js/data.js", "assets/js/api.js", "assets/css/main.css"]) {
  ok(`${f} 无旧品牌残留`, !BRAND.test(read(f)));
}

/* 8. 页脚契约版本可追溯 */
ok("页脚标注契约版本", PAGES.some((p) => /SPEC-v1/.test(read(p))));

const fail = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? "  — " + r.detail : ""}`);
console.log(`\n== ${results.length - fail.length}/${results.length} PASS ==`);
if (fail.length) {
  console.log("FAILED:\n" + fail.map((f) => " - " + f.name).join("\n"));
  process.exit(1);
}
console.log("ALL GREEN");
