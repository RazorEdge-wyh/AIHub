// 生成早间状态报告（lead 用）：看板 + 每单证据 + 研究索引 + 遗留问题。零依赖、只读。
// 用法：node tools/report.mjs            # 不跑门，秒出
//      node tools/report.mjs --gates    # 顺带跑全部门并把结果写进报告（较慢）
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const P = {
  board: join(ROOT, "docs/BOARD.md"),
  handoffs: join(ROOT, "docs/handoffs"),
  review: join(ROOT, "docs/REVIEW.md"),
  research: join(ROOT, "docs/RESEARCH.md"),
  nightlog: join(ROOT, "docs/NIGHTLOG.md"),
  out: join(ROOT, "docs/MORNING-REPORT.md"),
};
const withGates = process.argv.includes("--gates");
const STATES = ["BACKLOG", "DOING", "REVIEW", "DONE", "BLOCKED"];
const now = new Date();
const ts = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

function rows() {
  return readFileSync(P.board, "utf8").split(/\r?\n/)
    .map((l) => l.match(/^\|\s*(ORD-[A-Za-z0-9-]+)\s*\|(.*)\|$/))
    .filter(Boolean)
    .map((m) => {
      const c = m[0].split("|").map((s) => s.trim());
      return { order: m[1], task: c[2], deliver: c[3], owner: c[4], raw: c[5] || "", state: STATES.find((s) => (c[5] || "").toUpperCase().startsWith(s)) || "?" };
    });
}

function handoff(id) {
  const f = join(P.handoffs, `${id}.json`);
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; }
}

function researchIndex() {
  const txt = readFileSync(P.research, "utf8");
  return [...txt.matchAll(/^## (R-\d+)\s+(.+)$/gm)].map((m) => ({ id: m[1], title: m[2] }));
}

function reviewStats() {
  const txt = existsSync(P.review) ? readFileSync(P.review, "utf8") : "";
  const runs = (txt.match(/^## RUN-/gm) || []).length;
  const reworks = (txt.match(/\*\*判定：返工\*\*/g) || []).length;
  return { runs, reworks };
}

const GATES = [
  ["单元测试", "tests/index.js"],
  ["全链路验收", "tools/verify.mjs"],
  ["生命周期", "tools/gate-lifecycle.mjs"],
  ["票据", "tools/gate-receipt.mjs"],
  ["本地 ingest", "tools/gate-ingest.mjs"],
  ["远程 ingest", "tools/gate-ingest-remote.mjs"],
  ["索引菜单", "tools/gate-menu.mjs"],
  ["菜单瘦身", "tools/gate-menu2.mjs"],
  ["分页", "tools/gate-pagination.mjs"],
  ["标定 v1", "tools/gate-calibrate.mjs"],
  ["标定 v2", "tools/gate-calibrate2.mjs"],
  ["影子模式", "tools/gate-shadow.mjs"],
  ["文档一致性", "tools/gate-docs.mjs"],
  ["OpenAPI", "tools/gate-openapi.mjs"],
  ["前端契约", "tools/gate-frontend.mjs"],
  ["新 agent 走查", "tools/agent-walkthrough.mjs"],
];

function runGates() {
  return GATES.map(([name, script]) => {
    if (!existsSync(join(ROOT, script))) return { name, script, exit: -1, tail: "脚本不存在" };
    const r = spawnSync(process.execPath, [script], { cwd: ROOT, encoding: "utf8", timeout: 300000 });
    const txt = `${r.stdout || ""}${r.stderr || ""}`.trim();
    const last = txt.split(/\r?\n/).filter(Boolean).slice(-1)[0] || "";
    return { name, script, exit: r.status === null ? -1 : r.status, tail: last };
  });
}

const rs = rows();
const done = rs.filter((r) => r.state === "DONE");
const open = rs.filter((r) => r.state !== "DONE");
const rev = reviewStats();
const research = researchIndex();
const gateResults = withGates ? runGates() : [];

const lines = [];
lines.push(`# AIHub 早间报告 · ${ts}`);
lines.push("");
lines.push(`> 生成命令：\`node tools/report.mjs${withGates ? " --gates" : ""}\`　（本文件可随时重跑覆盖）`);
lines.push("");
lines.push("## 一、一句话状态");
lines.push("");
lines.push(`- 看板 **${done.length}/${rs.length}** 单 DONE${open.length ? `，未完成：${open.map((o) => `${o.order}(${o.state})`).join("、")}` : "，全部完成"}`);
lines.push(`- 验收记录累计 **${rev.runs}** 次 RUN，其中返工判定 **${rev.reworks}** 次`);
lines.push(`- 研究结论 **${research.length}** 条（R-1 ~ R-${research.length ? research[research.length - 1].id.replace("R-", "") : 0}）`);
if (withGates) {
  const green = gateResults.filter((g) => g.exit === 0).length;
  lines.push(`- 门：**${green}/${gateResults.length}** 全绿${green === gateResults.length ? "" : "（红的见第五节）"}`);
}
lines.push("");
lines.push("## 二、看板");
lines.push("");
lines.push("| 单 | 状态 | 负责人 | 任务 | handoff |");
lines.push("|----|------|--------|------|---------|");
for (const r of rs) {
  const h = handoff(r.order);
  lines.push(`| ${r.order} | ${r.state} | ${r.owner || "-"} | ${r.task} | ${h ? h.status : "-"} |`);
}
lines.push("");
lines.push("## 三、每单证据（handoff 里的可重跑命令）");
lines.push("");
for (const r of done) {
  const h = handoff(r.order);
  lines.push(`### ${r.order} · ${r.task}`);
  if (!h) { lines.push("- 无 handoff 文件（可能由 lead 亲自实现，证据见 docs/REVIEW.md）"); lines.push(""); continue; }
  lines.push(`- 状态：\`${h.status}\``);
  for (const p of (h.proof || []).slice(0, 4)) lines.push(`- \`${p.cmd}\` → exit=${p.exit}　${String(p.tail || "").slice(0, 90)}`);
  if ((h.deviations || []).length) lines.push(`- deviations：${h.deviations.length} 条`);
  lines.push("");
}
lines.push("## 四、研究结论索引");
lines.push("");
for (const r of research) lines.push(`- **${r.id}** ${r.title}`);
lines.push("");

/* 追溯矩阵：研究 → 单据（双向扫描，缺链就显式标出来） */
function traceMatrix() {
  const researchTxt = readFileSync(P.research, "utf8");
  const rBlock = researchTxt.split(/^## /m).slice(1);
  const rToOrders = new Map();
  for (const b of rBlock) {
    const id = (b.match(/^(R-\d+)/) || [])[1];
    if (!id) continue;
    const orders = [...b.matchAll(/ORD-\d{3}/g)].map((m) => m[0]);
    const satisfied = /已落地|已满足/.test(b);
    rToOrders.set(id, { orders: [...new Set(orders)], satisfied });
  }
  const ordersDir = join(ROOT, "docs/orders");
  const oToR = new Map();
  if (existsSync(ordersDir)) {
    for (const f of readdirSync(ordersDir).filter((x) => /^ORD-\d{3}\.md$/.test(x))) {
      const id = f.replace(/\.md$/, "");
      const txt = readFileSync(join(ordersDir, f), "utf8");
      oToR.set(id, [...new Set([...txt.matchAll(/R-\d+/g)].map((m) => m[0]))]);
    }
  }
  return { rToOrders, oToR };
}
const { rToOrders, oToR } = traceMatrix();
lines.push("## 五、研究 → 单据 追溯");
lines.push("");
lines.push("| 研究 | 结论标题 | 落地单据 |");
lines.push("|------|----------|----------|");
for (const r of research) {
  const hit = rToOrders.get(r.id) || { orders: [], satisfied: false };
  const cell = hit.orders.length ? hit.orders.join("、") : (hit.satisfied ? "已落地（无需单据）" : "**（未落地）**");
  lines.push(`| ${r.id} | ${r.title.slice(0, 30)} | ${cell} |`);
}
const allOrders = [...oToR.keys()].sort();
const unlanded = research.filter((r) => {
  const hit = rToOrders.get(r.id) || { orders: [], satisfied: false };
  return !hit.orders.length && !hit.satisfied;
}).map((r) => r.id);
lines.push("");
lines.push(`- 未落地的研究：${unlanded.join("、") || "无"}`);
lines.push(`- 无研究支撑的单据：${allOrders.filter((o) => !(oToR.get(o) || []).length).join("、") || "无"}`);
lines.push("");
lines.push("## 六、遗留问题");
lines.push("");
const back = rs.filter((r) => r.state === "BACKLOG").map((r) => r.order);
if (back.length) lines.push(`- 未开工单据：${back.join("、")}`);
for (const g of gateResults.filter((x) => x.exit !== 0)) lines.push(`- 门未过：\`${g.script}\`（exit=${g.exit}）${g.tail}`);
const nextHints = done.flatMap((r) => (handoff(r.order)?.next || []).map((n) => `- ${r.order}: ${n}`));
if (nextHints.length) {
  lines.push("");
  lines.push("<details><summary>worker 自己提的 next（供参考）</summary>");
  lines.push("");
  for (const n of nextHints.slice(0, 20)) lines.push(n);
  lines.push("");
  lines.push("</details>");
}
lines.push("");
lines.push("## 七、怎么自己复核");
lines.push("");
lines.push("```bash");
lines.push("node tools/lead.mjs status      # 看板");
lines.push("node tests/index.js              # 31 例单元测试");
lines.push("node tools/verify.mjs            # 43 项全链路");
lines.push("node tools/report.mjs --gates    # 重跑全部门并刷新本报告");
lines.push("```");

writeFileSync(P.out, lines.join("\n") + "\n", "utf8");
console.log(`已生成 ${P.out}`);
console.log(lines.slice(0, 8).join("\n"));
