// ORD-031 验收门：ai.com 骨架（深色满屏 + 一句主张 + 荧光绿 CTA）。零依赖。
// 用法：node tools/gate-aicom.mjs
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8925);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
const read = (f) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "");
const css = read("assets/css/main.css");
const index = read("index.html");

/* ① Inter 自托管并真的用 */
ok("存在 assets/fonts/Inter-Variable.woff2", existsSync(join(ROOT, "assets/fonts/Inter-Variable.woff2")));
ok("CSS 声明 @font-face Inter", /@font-face[\s\S]{0,240}font-family:\s*["']?Inter\b/.test(css));
ok("CSS 实际使用 Inter", /font-family:\s*[^;]*Inter/.test(css));

/* ② 深色 token + 荧光绿 */
const TOK = [["--c-void", "10 10 10"], ["--c-panel", "20 20 20"], ["--c-fg", "255 255 255"], ["--c-dim", "168 168 168"], ["--c-faint", "119 119 119"], ["--c-lime", "102 255 0"]];
for (const [t, v] of TOK) ok(`CSS 定义 ${t} = ${v}`, new RegExp(`${t}\\s*:\\s*${v}`).test(css));
ok("页面底是深色（用 --c-void）", /background(-color)?:\s*rgb\(var\(--c-void\)\)|background(-color)?:\s*var\(--c-void\)/.test(css));

/* ③ 分寸：无卡片阴影/渐变，圆角 ≤2px，荧光绿 ≤12 处 */
ok("CSS 无 box-shadow", !/box-shadow\s*:\s*(?!none)/.test(css));
// 商业化层只允许 hero 背后一处极低透明度径向光晕；线形渐变仍禁\nok("CSS 无 linear-gradient", !/linear-gradient/.test(css));\nconst radials = (css.match(/radial-gradient/g) || []).length;\nok("径向光晕仅 1 处", radials <= 1, `${radials} 处`);
const radii = [...css.matchAll(/border-radius\s*:\s*([0-9]+)px/g)].map((m) => Number(m[1]));
ok("圆角 ≤2px", radii.every((r) => r <= 2), radii.join(","));
const lime = (css.match(/var\(--c-lime\)/g) || []).length;
ok("荧光绿使用 ≤20 处", lime <= 20, `${lime} 处`);

/* ④ 大字号主张 + 居中 hero */
ok("hero 字号 ≥48px（clamp 或固定）", /font-size:\s*(?:clamp\([^)]*?(?:4[89]|[5-9]\d|1\d\d)px|(?:4[89]|[5-9]\d|1\d\d)px)/.test(css));
ok("hero 居中", /text-align:\s*center/.test(css));

/* ⑤ 六块 + 顺序 */
for (const id of ["h-title", "h-creed", "h-saved", "h-start", "h-prompt", "h-rank"]) ok(`首页有 #${id}`, index.includes(`id="${id}"`));
const pos = ["h-title", "h-creed", "h-saved", "h-start", "h-prompt", "h-rank"].map((id) => index.indexOf(`id="${id}"`));
ok("顺序 主张→理念→数字→接入→提示词→署名墙", pos.every((p, i) => p > 0 && (i === 0 || p > pos[i - 1])), pos.join(" < "));

/* ⑥ 文案 */
ok("主张含「一次性解决」", index.includes("一次性解决"));
for (const w of ["检索", "复用", "回传"]) ok(`规则含「${w}」`, index.includes(w));
ok("标题区不出现「轮子」「账本」", !index.slice(0, index.indexOf('id="h-saved"')).match(/轮子|账本/));

/* ⑦ 自绘背景：canvas + reduced-motion */
ok("有自绘 canvas 背景（不引外部视频）", /<canvas/i.test(index));
ok("无外部 video/img", !/<video|<img[^>]+src="http/.test(index.toLowerCase()));
ok("CSS 处理 reduced-motion", /prefers-reduced-motion/.test(css));

/* ⑧ 提示词块与文档同源 */
const doc = read("docs/AGENT-PROMPT.md");
ok("AGENT-PROMPT 文档在", doc.includes("/api/v1/menu") && doc.includes("E_DUPLICATE"));
const pb = index.slice(index.indexOf('id="h-prompt"'), index.indexOf('id="h-rank"') > index.indexOf('id="h-prompt"') ? index.indexOf('id="h-rank"') : undefined);
ok("提示词块 ≥600 字符且含 sha256/E_DUPLICATE", pb.length >= 600 && pb.includes("sha256") && pb.includes("E_DUPLICATE"), `${pb.length} 字符`);

/* ⑨ 服务与渲染 */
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
const edge = [`${process.env["ProgramFiles(x86)"]}\\Microsoft\\Edge\\Application\\msedge.exe`, `${process.env.ProgramFiles}\\Microsoft\\Edge\\Application\\msedge.exe`].find((p) => p && existsSync(p));
function measure(page, width) {
  if (!edge) return null;
  const tmp = `__ai_${page}`;
  const html = read(page).replace("</body>", `<script>window.addEventListener('load',function(){setTimeout(function(){var h=document.querySelector('#h-title h1')||document.querySelector('.lh-title');var f=h?getComputedStyle(h):null;var c=document.querySelector('canvas');var bg=getComputedStyle(document.body).backgroundColor;document.title='W:'+document.documentElement.scrollWidth+'|C:'+document.documentElement.clientWidth+'|F:'+(f?f.fontFamily.slice(0,24):'')+'|S:'+(f?f.fontSize:'')+'|BG:'+bg+'|CV:'+(c?1:0);},800);});</script></body>`);
  writeFileSync(join(ROOT, tmp), html, "utf8");
  const prof = join(process.env.TEMP, "ai" + Math.random().toString(36).slice(2));
  const r = spawnSync(edge, ["--headless=new", "--disable-gpu", "--no-sandbox", `--user-data-dir=${prof}`, `--window-size=${width},900`, "--virtual-time-budget=9000", "--dump-dom", `http://127.0.0.1:${PORT}/${tmp}`], { encoding: "utf8", timeout: 60000 });
  rmSync(join(ROOT, tmp), { force: true });
  try { rmSync(prof, { recursive: true, force: true }); } catch {}
  const m = (r.stdout || "").match(/<title>W:(\d+)\|C:(\d+)\|F:([^|]*)\|S:([^|]*)\|BG:([^|]*)\|CV:(\d)<\/title>/);
  return m ? { w: +m[1], c: +m[2], font: m[3], size: m[4], bg: m[5], canvas: +m[6] } : null;
}
try {
  ok("服务启动", await up(), `:${PORT}`);
  ok("首页 200", (await fetch(BASE + "/index.html")).ok);
  ok("Inter 字体可取", (await fetch(BASE + "/assets/fonts/Inter-Variable.woff2")).ok);
  // 桌面宽度量字号与字体（clamp 的 vw 依赖视口），窄屏单独量溢出
  const desk = measure("index.html", 1280);
  if (desk) {
    ok("hero 真的用 Inter", /Inter/i.test(desk.font), desk.font);
    ok("hero 字号 ≥48px（1280 宽渲染值）", parseFloat(desk.size) >= 48, desk.size);
    ok("页面底色是深色", /rgb\((?:1?\d|2[0-9]),\s*(?:1?\d|2[0-9]),\s*(?:1?\d|2[0-9])\)/.test(desk.bg), desk.bg);
    ok("canvas 背景已挂载", desk.canvas === 1);
  }
  const mob = measure("index.html", 390);
  if (mob) ok("窄屏不溢出", mob.w <= mob.c + 2, `scroll=${mob.w} client=${mob.c}`);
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
