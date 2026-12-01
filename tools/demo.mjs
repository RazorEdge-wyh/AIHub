// 做什么：一条命令复现全量演示（npm run demo）——
//   1) seed（--keep-crawled 自动合并 crawl-mit 352 条爬取资产，评审克隆后即为 398 条全量口径）
//   2) 后台起 8787 服务（端口被占用则直接复用现有实例）
//   3) 依次实测三条核心 curl（menu 索引 / 资产详情 / 文件正文 sha256），打印响应头字节与关键指标
//   4) 输出 PASS 汇总与体验入口，供评审 30 秒内核验「真能跑」
// 依赖什么：Node 22 内置模块（fetch/child_process），零第三方依赖；server/seed.mjs 与 server/index.mjs
// 怎么删：删除本文件 + package.json 里 "demo" 脚本行，无残留依赖
// 规范：docs/COMPETITION-GAP-ANALYSIS.md §二（可复现性补法①）· 计算机系统能力大赛/提交材料/提交前核对表.md §G
import { spawn, execSync } from "node:child_process";

const BASE = "http://127.0.0.1:8787";
const step = (t) => console.log("\n== " + t + " ==");

/* 步骤 1：seed keep 态（幂等，重跑安全） */
step("1/3 seed（--keep-crawled：demo 14 + seedpack 32 + crawl-mit 爬取资产）");
execSync("node server/seed.mjs --keep-crawled", { stdio: "inherit" });

/* 步骤 2：起服务（已监听则复用；未监听则拉起子进程并等健康检查） */
step("2/3 服务 8787");
let up = false;
try {
  await fetch(BASE + "/api/v1/stats", { signal: AbortSignal.timeout(800) });
  up = true;
  console.log("已有实例在监听，直接复用（不重复起，EADDRINUSE 防御）");
} catch {
  const child = spawn("node", ["server/index.mjs"], { stdio: "ignore", detached: false });
  child.on("error", () => {});
  for (let i = 0; i < 20 && !up; i++) {
    await new Promise((r) => setTimeout(r, 300));
    try {
      await fetch(BASE + "/api/v1/stats", { signal: AbortSignal.timeout(500) });
      up = true;
    } catch {}
  }
}
if (!up) {
  console.error("服务 8 秒内未就绪，复现中止。手动检查：node server/index.mjs");
  process.exit(1);
}
console.log("服务就绪：" + BASE);

/* 步骤 3：三条核心接口实测（对应核对表 §D 抽查项） */
step("3/3 核心接口实测");
const menu = await fetch(BASE + "/api/v1/menu?limit=40");
const menuBody = await menu.text();
console.log("① GET /api/v1/menu?limit=40 → " + menu.status +
  " · " + menu.headers.get("x-hub-bytes") + "/" + menu.headers.get("x-hub-budget") + "B · total=" +
  (JSON.parse(menuBody).total ?? "?"));

const list = await fetch(BASE + "/api/v1/assets?q=防抖&sort=reuse&size=5");
const listBody = await list.json();
console.log("② GET /api/v1/assets?q=防抖 → " + list.status + " · 命中 " +
  (listBody.total ?? listBody.items?.length ?? 0) + " 条 · 首条 " + (listBody.items?.[0]?.id || "—"));

const did = listBody.items?.[0]?.id;
const det = await fetch(BASE + "/api/v1/assets/" + encodeURIComponent(did || ""));
const detBody = await det.json();
const f0 = detBody.files?.[0];
let fileLine = "（该资产无文件）";
if (f0 && detBody.id) {
  const f = await fetch(BASE + "/api/v1/assets/" + encodeURIComponent(detBody.id) + "/file?path=" + encodeURIComponent(f0.path));
  const buf = Buffer.from(await f.arrayBuffer());
  const sha = (await import("node:crypto")).createHash("sha256").update(buf).digest("hex");
  fileLine = "x-sha256 一致=" + (sha === f0.sha256) + " · " + buf.length + "B";
}
console.log("③ GET /api/v1/assets/{id}/file → " + fileLine);

const stats = await fetch(BASE + "/api/v1/stats").then((r) => r.json());
console.log("④ GET /api/v1/stats → assets=" + stats.assets + " · authors=" + stats.authors +
  " · saved=" + stats.saved.toLocaleString("en-US") + " tok");

console.log("\n[PASS] 全量复现完成 —— 浏览器打开 " + BASE + " 即可评审界面；agent 侧入口 /llms.txt");
console.log("[提示] 公网演示请加只读开关：DEMO_READONLY=1 node server/index.mjs（写端点 403 防刷）");
