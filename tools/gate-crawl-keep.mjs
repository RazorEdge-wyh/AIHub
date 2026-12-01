// ORD-027 验收门：爬取内容能扛住 seed + GitHub 式文档与脚本到位。零依赖。
// 用法：node tools/gate-crawl-keep.mjs
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.GATE_PORT || 8921);
const BASE = `http://127.0.0.1:${PORT}`;
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });
const read = (f) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "");
const run = (args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", timeout: 300000 });

/* ① seed 两个分支 */
const plain = run(["server/seed.mjs"]);
ok("seed（无参数）退出 0", plain.status === 0, (plain.stderr || "").split("\n")[0]);
const dbPlain = JSON.parse(readFileSync(join(ROOT, "data/db.json"), "utf8"));
const plainN = (dbPlain.assets || []).length;
ok("无参数 seed 重置为基线 46 条", plainN === 46, `${plainN} 条`);

const keep = run(["server/seed.mjs", "--keep-crawled"]);
ok("seed --keep-crawled 退出 0", keep.status === 0, (keep.stderr || "").split("\n")[0]);
const dbKeep = JSON.parse(readFileSync(join(ROOT, "data/db.json"), "utf8"));
const assets = dbKeep.assets || [];
const crawled = assets.filter((a) => a.source && a.source.kind === "github-crawl");
ok("保留分支不丢爬取资产（≥80 条）", crawled.length >= 80, `${crawled.length} 条`);
ok("库总量 ≥126（46 基线 + 80 爬取）", assets.length >= 126, `${assets.length} 条`);
ok("爬取资产 license 全是 MIT", crawled.every((a) => String(a.license || "").toUpperCase() === "MIT"), "存在非 MIT");
ok("爬取资产带 repo 来源", crawled.every((a) => a.source && a.source.repo), "缺 source.repo");
ok("爬取资产有 files[].sha256", crawled.every((a) => (a.files || []).length && a.files.every((f) => /^[0-9a-f]{64}$/i.test(f.sha256 || ""))), "有文件缺 sha256");
const ids = new Set(assets.map((a) => a.id));
ok("保留分支无重复 id", ids.size === assets.length, `${assets.length - ids.size} 个重复`);

/* ② 文档与脚本 */
const readme = read("README.md");
ok("README 有「三条命令跑起来」", /npm run seed/.test(readme) && /npm start/.test(readme) && /npm test/.test(readme));
ok("README 有目录结构树", /```[\s\S]{0,400}(server\/|assets\/|tools\/)/.test(readme));
ok("README 有一行安装 + 卸载说明", /install\.mjs/.test(readme) && /卸载|uninstall/i.test(readme));
ok("DEPLOY 提到 --keep-crawled", /--keep-crawled/.test(read("docs/DEPLOY.md")));
ok("DEPLOY 写明改用户级 PATH", /用户(级)?\s*PATH|HKCU/.test(read("docs/DEPLOY.md")));
ok("CODEMAP 提到 .gh- 组件", /\.gh-/.test(read("docs/CODEMAP.md")));

const pkg = JSON.parse(read("package.json") || "{}");
ok("package.json 有 crawl 脚本", !!(pkg.scripts && pkg.scripts.crawl));
ok("package.json 有 gates 脚本", !!(pkg.scripts && pkg.scripts.gates));
ok("package.json 无第三方依赖", !pkg.dependencies && !pkg.devDependencies);

/* ③ 服务层能消费爬取资产 */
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
try {
  ok("服务启动", await up(), `:${PORT}`);
  const st = await (await fetch(BASE + "/api/v1/stats")).json();
  ok("stats.approved ≥126", Number(st.byStatus && st.byStatus.approved) >= 126, `approved=${st.byStatus && st.byStatus.approved}`);
  const list = await (await fetch(BASE + "/api/v1/assets?size=20&page=1")).json();
  ok("列表 total ≥126", Number(list.total) >= 126, `total=${list.total}`);
  const sample = crawled[0];
  if (sample) {
    const det = await fetch(BASE + "/api/v1/assets/" + encodeURIComponent(sample.id));
    ok(`详情可取爬取资产（${sample.id}）`, det.ok, String(det.status));
    const fp = (sample.files && sample.files[0] && sample.files[0].path) || "";
    const f = await fetch(BASE + "/api/v1/assets/" + encodeURIComponent(sample.id) + "/file?path=" + encodeURIComponent(fp));
    ok("爬取资产正文可取且带 x-sha256", f.ok && f.headers.get("x-sha256"), String(f.status));
  }
} catch (e) {
  ok("门执行异常", false, String(e && e.message));
} finally {
  server.kill();
}

/* ④ 无抓取垃圾 */
ok("无 .tmp/ 残留", !existsSync(join(ROOT, ".tmp")));
const crawlDir = join(ROOT, "data/crawl-mit");
ok("data/crawl-mit 存在候选清单", existsSync(crawlDir) && readdirSync(crawlDir).filter((f) => f.endsWith(".json")).length >= 40, existsSync(crawlDir) ? `${readdirSync(crawlDir).length} 个文件` : "缺目录");

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
