// 把一张任务单投进 Trae 窗口，并等它 claim（夜间循环的投递原语）。
// 用法：
//   node tools/trae-send.mjs --order ORD-006 [--worker glm5.3flash] [--timeout 180] [--dry]
//   node tools/trae-send.mjs --text "随便一句话" [--dry]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const flag = (n) => argv.includes(n);

const order = opt("--order", "");
const worker = opt("--worker", "glm5.3flash");
const timeoutSec = Number(opt("--timeout", "180"));
const dry = flag("--dry");
const freeText = opt("--text", "");

function readBoardRow(id) {
  const txt = readFileSync(join(ROOT, "docs/BOARD.md"), "utf8");
  const line = txt.split(/\r?\n/).find((l) => new RegExp(`^\\|\\s*${id}\\s*\\|`).test(l));
  if (!line) return null;
  const cells = line.split("|").map((s) => s.trim());
  return { state: (cells[5] || "").split(/[（(]/)[0].trim(), raw: cells[5] };
}

function claimOf(id) {
  const f = join(ROOT, "docs/orders", `${id}.md`);
  if (!existsSync(f)) return "";
  const m = readFileSync(f, "utf8").match(/^claim:\s*(.*)$/m);
  return m ? m[1].trim() : "";
}

function buildOrderMessage(id) {
  const f = join(ROOT, "docs/orders", `${id}.md`);
  if (!existsSync(f)) throw new Error(`没有任务单文件 docs/orders/${id}.md`);
  const md = readFileSync(f, "utf8");
  const title = (md.match(/^#\s*(.+)$/m) || [, id])[1];
  const gateLines = (md.match(/^gate:\s*(.+)$/gm) || []).map((l) => l.replace(/^gate:\s*/, ""));
  const gates = gateLines.length ? gateLines.join(" ，") : "node tests/index.js 与 node tools/verify.mjs";
  return `【AIHub 派单 ${id}】worker=${worker}
1) 调 aihub_status 看板
2) 调 aihub_next_task 取 ${id}
3) 调 aihub_claim(order="${id}", worker="${worker}")
4) 读 docs/orders/${id}.md 执行（${title.trim()}），做到 ${gates} ALL GREEN，并跑 node tests/index.js 与 node tools/verify.mjs
5) 调 aihub_submit_handoff 交单，回一句「${id} 已交」
禁改：server/**（除本单明写）、tools/gate-*.mjs、docs/**、*.html、assets/**、data/**
若 MCP 工具没出现：走 AGENTS.md 第 8 节文件自取，照样认领与交付。`;
}

const message = freeText || buildOrderMessage(order);
const tmp = join(ROOT, "docs/orders", order ? `${order}.dispatch.txt` : "_relay.txt");
writeFileSync(tmp, message, "utf8");
console.log(`[msg] ${tmp} (${Buffer.byteLength(message, "utf8")}B)`);

if (order) {
  const row = readBoardRow(order);
  const claim = claimOf(order);
  const claimed = claim && !/^[（(]/.test(claim);
  if (claimed || (row && ["DOING", "REVIEW", "DONE"].includes(row.state))) {
    console.log(`[skip] ${order} 已被处理：state=${row ? row.state : "?"} claim=${claim || "-"}`);
    process.exit(0);
  }
}

if (dry) {
  const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(ROOT, "tools/drive-trae.ps1"), "-TitlePattern", "traeRace", "-TextFile", tmp, "-Dry"], { encoding: "utf8" });
  console.log((r.stdout || "").trim() || `exit=${r.status}`);
  process.exit(r.status === 0 ? 0 : 1);
}

const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(ROOT, "tools/drive-trae.ps1"), "-TitlePattern", "traeRace", "-TextFile", tmp], { encoding: "utf8" });
console.log((r.stdout || "").trim().split(/\r?\n/).slice(-2).join(" / "));
if (r.status !== 0) { console.log(`[fail] drive exit=${r.status}`); process.exit(r.status || 1); }

if (!order) process.exit(0);

const t0 = Date.now();
while ((Date.now() - t0) / 1000 < timeoutSec) {
  const claim = claimOf(order);
  const row = readBoardRow(order);
  if ((claim && !/^[（(]/.test(claim)) || (row && ["DOING", "REVIEW", "DONE"].includes(row.state))) {
    console.log(`[ok] ${order} 已被接单：state=${row ? row.state : "?"} claim=${claim}`);
    process.exit(0);
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
}
console.log(`[timeout] ${order} 在 ${timeoutSec}s 内没有被 claim（窗口可能不在前台/agent 正忙）`);
process.exit(1);
