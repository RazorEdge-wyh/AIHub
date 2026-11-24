// AIHub 自动指挥器（lead 的机械臂）：派单 / 验收 / 返工 / 看板状态机，全零依赖
// 用法：
//   node tools/lead.mjs status                 看板 + 每单状态与依赖
//   node tools/lead.mjs next                   派下一个可派的单（依赖已 DONE 的 BACKLOG）
//   node tools/lead.mjs dispatch ORD-002       生成投递包 docs/orders/ORD-002.dispatch.md
//   node tools/lead.mjs gate                   对所有 REVIEW 单跑门，自动 DONE 或开返工单
//   node tools/lead.mjs gate ORD-002           只验一单
//   node tools/lead.mjs watch [--interval 30]  轮询 REVIEW 列，有 handoff 就自动验收
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, sep } from "node:path";

const ROOT = process.cwd();
const P = {
  board: join(ROOT, "docs/BOARD.md"),
  review: join(ROOT, "docs/REVIEW.md"),
  orders: join(ROOT, "docs/orders"),
  handoffs: join(ROOT, "docs/handoffs"),
};
const GATES = [
  { name: "单元测试", argv: ["tests/index.js"] },
  { name: "独立验收门", argv: ["tools/verify.mjs"] },
];

/** 全局回归：任何单 DONE 之前都必须过（避免"只跑单内 gate 就判 DONE"的假绿）。LEAD_FAST=1 可跳过。 */
const REGRESSION = process.env.LEAD_FAST === "1" ? [] : GATES.slice();

/** 任务单可自带 gate: 行（每行一条命令），没有则用全局门 */
function gatesFor(order) {
  const o = readOrders().find((x) => x.order === order);
  const decl = o ? (o.text.match(/^gate:\s*(.+)$/gm) || []).map((l) => l.replace(/^gate:\s*/, "").trim()) : [];
  if (!decl.length) return GATES;
  return decl.map((c) => {
    const parts = c.split(/\s+/).filter(Boolean);
    if (parts[0] === "node") parts.shift();
    return { name: c, argv: parts };
  });
}
const STATES = ["BACKLOG", "DOING", "REVIEW", "DONE", "BLOCKED"];

/* ---------------- 看板读写 ---------------- */

function readBoard() {
  const lines = readFileSync(P.board, "utf8").split(/\r?\n/);
  const rows = [];
  lines.forEach((line, i) => {
    const m = line.match(/^\|\s*(ORD-[A-Za-z0-9-]+)\s*\|/);
    if (!m) return;
    const cells = line.split("|").map((s) => s.trim());
    rows.push({ idx: i, order: m[1], cells, task: cells[2], deliver: cells[3], owner: cells[4], raw: cells[5] || "" });
  });
  return { lines, rows };
}

function stateOf(row) {
  const found = STATES.find((s) => row.raw.toUpperCase().startsWith(s));
  return found || "UNKNOWN";
}

/** 把一行表格单元规范化成 `| a | b | c |`，避免状态回写后丢失行首分隔符 */
function joinRow(cells) {
  return "|" + cells.slice(1, cells.length - 1).map((c) => ` ${c} `).join("|") + "|";
}

function setState(order, state, note) {
  const { lines, rows } = readBoard();
  const row = rows.find((r) => r.order === order);
  if (!row) return false;
  const cells = row.cells.slice();
  cells[5] = note ? `${state}（${note}）` : state;
  lines[row.idx] = joinRow(cells);
  writeFileSync(P.board, lines.join("\n"), "utf8");
  return true;
}

function addBoardRow(order, task, deliver, owner, state) {
  const { lines, rows } = readBoard();
  const idx = lines.findIndex((l) => /^\|\s*ORD-/.test(l));
  if (idx < 0) return false;
  let last = idx;
  for (const r of rows) last = Math.max(last, r.idx);
  lines.splice(last + 1, 0, `| ${order} | ${task} | ${deliver} | ${owner} | ${state} |`);
  writeFileSync(P.board, lines.join("\n"), "utf8");
  return true;
}

/* ---------------- 任务单解析 ---------------- */

function readOrders() {
  if (!existsSync(P.orders)) return [];
  return readdirSync(P.orders)
    .filter((f) => /^ORD-[A-Za-z0-9-]+\.md$/.test(f))
    .sort()
    .map((f) => {
      const text = readFileSync(join(P.orders, f), "utf8");
      const order = (text.match(/order:\s*(ORD-[A-Za-z0-9-]+)/) || [, f.replace(/\.md$/, "")])[1];
      const claim = (text.match(/claim:\s*`?([^`\n]*)`?/) || [, ""])[1].trim();
      const depends = (text.match(/depends:\s*([^\n]+)/) || [, ""])[1].trim();
      const title = (text.match(/^#\s*(.+)$/m) || [, order])[1].replace(/^ORD-[A-Za-z0-9-]+\s*/, "");
      return { file: join(P.orders, f), order, title, claim, depends, text };
    });
}

function readHandoff(order) {
  const f = join(P.handoffs, `${order}.json`);
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, "utf8")); } catch { return { status: "PARSE_ERROR" }; }
}

/* ---------------- 写入静默期：避免在 worker 半改文件时跑门 ---------------- */

function newestSourceMtime() {
  let newest = 0;
  const scan = (dir) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      try {
        const st = statSync(p);
        if (st.isDirectory()) scan(p);
        else if (/\.(mjs|js|json|md)$/.test(name) && !p.includes(`${sep}data${sep}blobs${sep}`)) {
          newest = Math.max(newest, st.mtimeMs);
        }
      } catch { /* ignore */ }
    }
  };
  for (const d of ["server", "cli", "tools", "tests", "data"]) scan(join(ROOT, d));
  return newest;
}

/** 等待源码树静默 quietMs；超时则返回 false（调用方应跳过门并说明原因） */
function waitForQuiet(quietMs = 45000, maxWaitMs = 240000) {
  const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  const t0 = Date.now();
  for (;;) {
    const age = Date.now() - newestSourceMtime();
    if (age >= quietMs) return true;
    if (Date.now() - t0 > maxWaitMs) return false;
    console.log(`[quiet] 源码树 ${Math.round(age / 1000)}s 前还在变（需 ${Math.round(quietMs / 1000)}s 静默），等待中…`);
    sleep(5000);
  }
}

/* ---------------- 门 ---------------- */

function runGate(g) {
  const r = spawnSync(process.execPath, g.argv, { cwd: ROOT, encoding: "utf8", timeout: 300000 });
  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const tail = out.trim().split(/\r?\n/).slice(-4).join(" / ");
  const fails = out.split(/\r?\n/).filter((l) => /^FAIL\s|^not ok /.test(l.trim()));
  return { name: g.name, exit: r.status === null ? -1 : r.status, tail, fails };
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function nextRunNo() {
  if (!existsSync(P.review)) return 1;
  const n = (readFileSync(P.review, "utf8").match(/^## RUN-(\d+)/gm) || []).length;
  return n + 1;
}

function appendReview(block) {
  const head = existsSync(P.review) ? readFileSync(P.review, "utf8") : "# REVIEW\n";
  writeFileSync(P.review, head.replace(/\s*$/, "") + "\n\n" + block + "\n", "utf8");
}

/* ---------------- 返工单 ---------------- */

function orderRound(order) {
  if (!existsSync(P.orders)) return 0;
  return readdirSync(P.orders).filter((f) => new RegExp(`^${order}-R\\d+\\.md$`).test(f)).length;
}

function writeRework(order, srcOrder, gateResults) {
  const n = orderRound(order) + 1;
  const id = `${order}-R${n}`;
  const failed = gateResults.filter((g) => g.exit !== 0);
  const failLines = failed.flatMap((g) => g.fails).slice(0, 40);
  const body = `# ${id} 返工（自动生成）

\`\`\`
order: ${id}
parent: ${order}
claim: 
priority: P0
generated: ${stamp()}
\`\`\`

## 🎯 一、上下文与目标

父单 \`${order}\` 的 handoff 声明与实际验收不符。先读父单与 \`AGENTS.md\`，再逐条修复下列失败断言。
**只改导致失败的代码路径，不做范围外改动。**

## ⚡ 二、失败断言（这是判定依据，逐条过）

${failLines.length ? failLines.map((l) => "- `" + l.trim() + "`").join("\n") : "- （门未产出 FAIL 行，复现命令见下）"}

门结果原文：
${failed.map((g) => `- ${g.name}: exit=${g.exit} → ${g.tail}`).join("\n")}

复现命令：

\`\`\`bash
node tests/index.js
node tools/verify.mjs
\`\`\`

## 🛑 三、硬边界

- 禁改：\`docs/SPEC-v1.md\`、\`schema/manifest.schema.json\`、根目录 \`*.html\`、\`assets/**\`、\`.trae/**\`、\`docs/BOARD.md\`（看板由 lead 工具维护）。
- 不改断言来"让它过"：断言来自 SPEC，改断言须先开契约变更单。
- 单外文件不碰；不加依赖；步数上限 30 步。

## 📋 四、返回契约

按 \`AGENTS.md\` §4 的 handoff JSON 格式，落盘到 \`docs/handoffs/${id}.json\` 并在对话里回报同一份 JSON。

---

<!-- 依赖：父单 ${order} -->
`;
  writeFileSync(join(P.orders, `${id}.md`), body, "utf8");
  addBoardRow(id, `父单 ${order} 的验收返工`, "导致的失败文件", "待认领", "BACKLOG");
  return id;
}

/* ---------------- 命令实现 ---------------- */

function cmdStatus() {
  const { rows } = readBoard();
  const orders = readOrders();
  console.log(`看板：${rows.length} 单 / 任务单：${orders.length} 份\n`);
  const pad = (s, n) => String(s).padEnd(n, " ");
  console.log(pad("单号", 10) + pad("状态", 10) + pad("handoff", 9) + pad("claim", 22) + "任务");
  for (const r of rows) {
    const h = readHandoff(r.order);
    console.log(
      pad(r.order, 10) + pad(stateOf(r), 10) + pad(h ? (h.status || "?").slice(0, 8) : "-", 9) +
      pad(((orders.find((o) => o.order === r.order) || {}).claim || "-").slice(0, 20), 22) + (r.task || "").slice(0, 34)
    );
  }
  const next = pickNext();
  console.log(`\n可派下一单：${next ? `${next.order}（${next.title}）` : "无（BACKLOG 空或依赖未 DONE）"}`);
}

function pickNext() {
  const { rows } = readBoard();
  const done = new Set(rows.filter((r) => stateOf(r) === "DONE").map((r) => r.order));
  const orders = readOrders();
  for (const o of orders) {
    const row = rows.find((r) => r.order === o.order);
    if (!row || stateOf(row) !== "BACKLOG") continue;
    const deps = (o.depends.match(/ORD-[A-Za-z0-9-]+/g) || []).filter((d) => d !== o.order);
    if (deps.every((d) => done.has(d))) return o;
  }
  return null;
}

function cmdDispatch(order) {
  let o = order ? readOrders().find((x) => x.order === order) : pickNext();
  if (!o) { console.log("没有可派的单（或单号不存在）"); return 1; }
  const { rows } = readBoard();
  const row = rows.find((r) => r.order === o.order);
  const state = row ? stateOf(row) : "UNKNOWN";
  if (state === "DONE") { console.log(`${o.order} 已 DONE，无需派单`); return 0; }

  const pits = (readFileSync(P.board, "utf8").match(/## 已被踩过的坑[\s\S]*?(?=\n## |\n*$)/) || [""])[0]
    .split(/\r?\n/).filter((l) => l.trim().startsWith("- ")).join("\n");

  const pack = `# ${o.order}.dispatch —— 投递包（自动生成 ${stamp()}）

\`\`\`text
你是 AIHub 执行者。工作目录 ${ROOT}

1. 开工前按序读完：docs/SPEC-v1.md → AGENTS.md → docs/BOARD.md → ${o.order} 的任务单
2. 认领：在 docs/orders/${o.order}.md 首行写 claim: <你的名字> @ <ISO 时间>，
   并把 docs/BOARD.md 里 ${o.order} 那行状态改为 DOING
3. 严格按任务单「确定性步骤」执行；只改单里列出的文件，单外文件一律不碰
4. 自检：node tests/index.js 全绿 + node tools/verify.mjs 全绿
5. 交付：把 handoff JSON 写到 docs/handoffs/${o.order}.json（格式见 AGENTS.md §4），
   proof 必须是可重跑命令 + 退出码；不许问澄清问题，缺细节按最保守方案做并写进 deviations
\`\`\`

## 已知的坑（别重复踩）
${pits || "- （无记录）"}

## 状态
当前看板状态：**${state}**
`;
  const f = join(P.orders, `${o.order}.dispatch.md`);
  writeFileSync(f, pack, "utf8");
  console.log(`已生成投递包：${f}\n`);
  console.log(pack.split("```text")[1].split("```")[0].trim());
  return 0;
}

function gateOne(order) {
  const own = gatesFor(order).map(runGate);
  // 单内 gate 之外，追加全局回归（去重：若单内已声明同一命令则跳过）
  const seen = new Set(gatesFor(order).map((g) => g.argv.join(" ")));
  const extra = REGRESSION.filter((g) => !seen.has(g.argv.join(" "))).map(runGate);
  const gs = own.concat(extra);
  const ok = gs.every((g) => g.exit === 0);
  const no = nextRunNo();
  const h = readHandoff(order);
  const head = `## RUN-${no} · ${stamp()} · ${order}（自动）`;

  if (ok) {
    setState(order, "DONE", "自动门全绿");
    appendReview(`${head}

- handoff 声明：${h ? `${h.status}` : "（未落盘 docs/handoffs/" + order + ".json）"}
${gs.map((g) => `- ${g.name}：exit=${g.exit} → ${g.tail}`).join("\n")}

**判定：DONE**（自动门：${gs.map((g) => g.name).join(" + ")} 全绿）`);
    console.log(`✅ ${order} → DONE`);
    return true;
  }

  const id = writeRework(order, order, gs);
  setState(order, "DOING", `返工中 → ${id}`);
  appendReview(`${head}

${gs.map((g) => `- ${g.name}：exit=${g.exit} → ${g.tail}`).join("\n")}
- 失败断言：${gs.flatMap((g) => g.fails).slice(0, 6).join(" ; ") || "见门上文"}

**判定：返工** → 已生成 \`docs/orders/${id}.md\`，看板 ${order} → DOING`);
  console.log(`❌ ${order} → 返工，已建 ${id}`);
  return false;
}

function cmdGate(order) {
  const { rows } = readBoard();
  let targets;
  if (order) targets = [order];
  else targets = rows.filter((r) => stateOf(r) === "REVIEW").map((r) => r.order);
  if (!targets.length) {
    console.log("没有 REVIEW 状态的单可验（worker 交付后请把看板状态改成 REVIEW，或把 handoff 落到 docs/handoffs/）");
    return 0;
  }
  // worker 可能正在半改文件：先等源码树静默，否则会拿到"整批假红"
  if (!process.env.LEAD_NO_QUIET && !waitForQuiet(45000, 240000)) {
    console.log("[quiet] 源码树一直在变（worker 仍在写），本轮跳过验收，避免误判返工。");
    return 2;
  }
  let allOk = true;
  for (const t of targets) allOk = gateOne(t) && allOk;
  return allOk ? 0 : 1;
}

function cmdWatch(intervalSec, autoWindow) {
  console.log(`watch：每 ${intervalSec}s 扫一次 REVIEW 列（Ctrl+C 退出）`);
  if (autoWindow) console.log(`auto-dispatch：验收完若无人 DOING，自动把下一单敲进窗口 "${autoWindow}"`);
  const tick = () => {
    const { rows } = readBoard();
    const review = rows.filter((r) => stateOf(r) === "REVIEW").map((r) => r.order);
    if (review.length) {
      console.log(`[${stamp()}] 发现待验：${review.join(",")}`);
      for (const o of review) gateOne(o);
    }
    if (!autoWindow) return;
    const now = readBoard().rows;
    const doing = now.filter((r) => stateOf(r) === "DOING");
    if (doing.length) return;
    const next = pickNext();
    if (!next) return;
    console.log(`[${stamp()}] 无人 DOING → 自动续派 ${next.order}`);
    const r = spawnSync(process.execPath, ["tools/relay.mjs", "send", next.order, "--window", autoWindow], { cwd: ROOT, encoding: "utf8" });
    console.log((r.stdout || "").trim().split(/\r?\n/).slice(-1)[0] || `relay exit=${r.status}`);
  };
  tick();
  setInterval(tick, intervalSec * 1000);
}

function cmdState(order, state) {
  if (!STATES.includes(state)) { console.log(`状态只能是 ${STATES.join("|")}`); return 1; }
  const ok = setState(order, state);
  console.log(ok ? `${order} → ${state}` : `看板没有 ${order}`);
  return ok ? 0 : 1;
}

function cmdUnboard(order) {
  const { lines, rows } = readBoard();
  const row = rows.find((r) => r.order === order);
  if (!row) { console.log(`看板没有 ${order}`); return 1; }
  lines.splice(row.idx, 1);
  writeFileSync(P.board, lines.join("\n"), "utf8");
  console.log(`${order} 已从看板移除`);
  return 0;
}

/* ---------------- 入口 ---------------- */

const [cmd = "status", arg1, ...rest] = process.argv.slice(2);
if (!existsSync(P.handoffs)) mkdirSync(P.handoffs, { recursive: true });

const args = rest.concat(arg1 || "").filter(Boolean);
let code = 0;
switch (cmd) {
  case "status": cmdStatus(); break;
  case "next": code = cmdDispatch(null); break;
  case "dispatch": code = cmdDispatch(arg1); break;
  case "gate": code = cmdGate(arg1); break;
  case "state": code = cmdState(arg1, (rest[0] || "").toUpperCase()); break;
  case "unboard": code = cmdUnboard(arg1); break;
  case "watch": {
    const i = args.indexOf("--interval");
    const w = args.indexOf("--auto-dispatch");
    cmdWatch(i >= 0 ? Number(args[i + 1]) || 30 : 30, w >= 0 ? args[w + 1] || "Trae" : null);
    break;
  }
  default:
    console.log("用法：status | next | dispatch ORD-xxx | gate [ORD-xxx] | watch [--interval 秒]");
    code = 1;
}
if (cmd !== "watch") process.exit(code);
