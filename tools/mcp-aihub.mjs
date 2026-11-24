#!/usr/bin/env node
// AIHub MCP Server（stdio，零依赖）——让「另一个窗口里的 agent」原生领单/交单，不需要模拟键盘
// 接入方式（Trae：设置 → MCP → 手动配置）：
//   {"mcpServers":{"aihub":{"command":"node","args":["C:\\Users\\W\\Desktop\\traeRace\\tools\\mcp-aihub.mjs"]}}}
// 工具：aihub_status / aihub_next_task / aihub_claim / aihub_submit_handoff / aihub_gate
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// 项目根以「本文件所在位置」为准，不依赖调用方 cwd：
// Trae / 其他 MCP 客户端拉起子进程时 cwd 常常是它自己的安装目录，用 cwd 会找不到 docs/BOARD.md。
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = existsSync(join(HERE, "..", "docs", "BOARD.md")) ? join(HERE, "..") : process.cwd();
const P = {
  board: join(ROOT, "docs/BOARD.md"),
  orders: join(ROOT, "docs/orders"),
  handoffs: join(ROOT, "docs/handoffs"),
  review: join(ROOT, "docs/REVIEW.md"),
};
const STATES = ["BACKLOG", "DOING", "REVIEW", "DONE", "BLOCKED"];
const PROTOCOL = "2024-11-05";

/* ---------------- 看板/单据 ---------------- */

function boardRows() {
  const lines = readFileSync(P.board, "utf8").split(/\r?\n/);
  return lines
    .map((l, i) => ({ l, i, m: l.match(/^\|\s*(ORD-[A-Za-z0-9-]+)\s*\|(.*)\|$/) }))
    .filter((x) => x.m)
    .map((x) => {
      const c = x.m[0].split("|").map((s) => s.trim());
      return { idx: x.i, order: x.m[1], task: c[2], owner: c[4], state: STATES.find((s) => (c[5] || "").toUpperCase().startsWith(s)) || "UNKNOWN" };
    });
}

function setState(order, state) {
  const lines = readFileSync(P.board, "utf8").split(/\r?\n/);
  let hit = false;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\|\s*(ORD-[A-Za-z0-9-]+)\s*\|(.*)\|$/);
    if (!m || m[1] !== order) continue;
    const c = m[0].split("|").map((s) => s.trim());
    c[5] = state;
    lines[i] = "|" + c.slice(1, c.length - 1).map((v) => ` ${v} `).join("|") + "|";
    hit = true;
  }
  if (hit) writeFileSync(P.board, lines.join("\n"), "utf8");
  return hit;
}

function orderFiles() {
  if (!existsSync(P.orders)) return [];
  return readdirSync(P.orders)
    .filter((f) => /^ORD-[A-Za-z0-9-]+\.md$/.test(f))
    .sort()
    .map((f) => {
      const text = readFileSync(join(P.orders, f), "utf8");
      return {
        order: (text.match(/order:\s*(ORD-[A-Za-z0-9-]+)/) || [, f.replace(/\.md$/, "")])[1],
        title: (text.match(/^#\s*(.+)$/m) || [, ""])[1],
        depends: (text.match(/depends:\s*([^\n]+)/) || [, ""])[1],
        claim: (text.match(/claim:\s*(.*)$/m) || [, ""])[1].trim(),
        file: join(P.orders, f),
        text,
      };
    });
}

function pickNext() {
  const rows = boardRows();
  const done = new Set(rows.filter((r) => r.state === "DONE").map((r) => r.order));
  if (rows.some((r) => r.state === "DOING")) return null; // WIP=1
  const by = new Map(rows.map((r) => [r.order, r]));
  for (const o of orderFiles()) {
    const r = by.get(o.order);
    if (!r || r.state !== "BACKLOG") continue;
    const deps = (o.depends.match(/ORD-[A-Za-z0-9-]+/g) || []).filter((d) => d !== o.order);
    if (deps.every((d) => done.has(d))) return o;
  }
  return null;
}

function gatesFor(order) {
  const o = orderFiles().find((x) => x.order === order);
  const decl = o ? (o.text.match(/^gate:\s*(.+)$/gm) || []).map((l) => l.replace(/^gate:\s*/, "").trim()) : [];
  const cmds = decl.length ? decl : ["node tests/index.js", "node tools/verify.mjs"];
  return cmds.map((c) => {
    const parts = c.split(/\s+/).filter(Boolean);
    if (parts[0] === "node") parts.shift();
    return { name: c, argv: parts };
  });
}

function runGate(order) {
  const out = [];
  for (const g of gatesFor(order)) {
    const r = spawnSync(process.execPath, g.argv, { cwd: ROOT, encoding: "utf8", timeout: 300000 });
    out.push({ cmd: g.name, exit: r.status, tail: `${r.stdout || ""}${r.stderr || ""}`.trim().split(/\r?\n/).slice(-3).join(" / ") });
  }
  return out;
}

/* ---------------- MCP 工具定义 ---------------- */

const TOOLS = [
  {
    name: "aihub_status",
    description: "查 AIHub 看板：每单状态、谁在 DOING、下一张可派的是哪张。每个回合开头先调它。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "aihub_next_task",
    description: "取下一张可派的任务单全文（依赖已 DONE 且无人 DOING 才给）。没活时返回 no_task。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "aihub_claim",
    description: "认领任务单：写 claim 行并把看板置 DOING。认领后才动手。",
    inputSchema: {
      type: "object",
      properties: { order: { type: "string" }, worker: { type: "string", description: "你的名字，如 glm5.3flash" } },
      required: ["order", "worker"],
      additionalProperties: false,
    },
  },
  {
    name: "aihub_submit_handoff",
    description: "交付：把 handoff JSON 落盘到 docs/handoffs/<order>.json 并把看板置 REVIEW。没有 proof 的 SUCCESS 视为 FAILED。",
    inputSchema: {
      type: "object",
      properties: {
        order: { type: "string" },
        status: { type: "string", enum: ["SUCCESS", "SUCCESS-WITH-CAVEATS", "BLOCKED", "FAILED"] },
        proof: { type: "array", items: { type: "object", properties: { cmd: { type: "string" }, exit: { type: "number" }, tail: { type: "string" } }, required: ["cmd", "exit"], additionalProperties: false } },
        files: { type: "array", items: { type: "string" } },
        deviations: { type: "array", items: { type: "string" } },
        next: { type: "array", items: { type: "string" } },
      },
      required: ["order", "status", "proof"],
      additionalProperties: false,
    },
  },
  {
    name: "aihub_gate",
    description: "跑该单的验收门（任务单里的 gate: 行）：返回每条命令的退出码与尾行。绿=可 DONE，红=该返工。",
    inputSchema: { type: "object", properties: { order: { type: "string" } }, required: ["order"], additionalProperties: false },
  },
];

/* ---------------- 工具实现 ---------------- */

function call(status, extra) { return { ok: status, ...extra }; }

function toolStatus() {
  const rows = boardRows();
  const next = pickNext();
  return call("ok", {
    board: rows.map((r) => ({ order: r.order, state: r.state, owner: r.owner, task: r.task })),
    doing: rows.filter((r) => r.state === "DOING").map((r) => r.order),
    review: rows.filter((r) => r.state === "REVIEW").map((r) => r.order),
    next: next ? { order: next.order, title: next.title } : null,
    protocol: "AGENTS.md §2/§8：claim → 干活 → handoff → state REVIEW",
  });
}

function toolNextTask() {
  const o = pickNext();
  if (!o) {
    const rows = boardRows();
    const backlog = rows.filter((r) => r.state === "BACKLOG").map((r) => r.order);
    const withFile = new Set(orderFiles().map((x) => x.order));
    return call("no_task", {
      reason: backlog.length ? (backlog.filter((b) => !withFile.has(b)).length ? "BACKLOG 里的单还没写任务单文件" : "依赖未 DONE 或有人 DOING") : "BACKLOG 空",
      missing_files: backlog.filter((b) => !withFile.has(b)),
    });
  }
  return call("ok", { order: o.order, title: o.title, depends: o.depends, order_file: o.file, body: o.text.slice(0, 6000) });
}

function toolClaim({ order, worker }) {
  const o = orderFiles().find((x) => x.order === order);
  if (!o) return call("error", { message: `没有任务单 ${order}` });
  const row = boardRows().find((r) => r.order === order);
  if (row && row.state === "DONE") return call("error", { message: `${order} 已 DONE` });
  if (o.claim && !/^（/.test(o.claim)) return call("error", { message: `${order} 已被认领：${o.claim}` });
  const text = o.text.replace(/^claim:\s*.*$/m, `claim: ${worker} @ ${new Date().toISOString()}`);
  writeFileSync(o.file, text, "utf8");
  setState(order, "DOING");
  return call("ok", { order, worker, state: "DOING", note: "只改任务单列出的文件；做完调 aihub_submit_handoff" });
}

function toolSubmitHandoff(a) {
  if (!existsSync(P.handoffs)) mkdirSync(P.handoffs, { recursive: true });
  const payload = {
    order: a.order, status: a.status,
    proof: a.proof || [], files: a.files || [], deviations: a.deviations || [], next: a.next || [],
    submittedAt: new Date().toISOString(),
  };
  const f = join(P.handoffs, `${a.order}.json`);
  writeFileSync(f, JSON.stringify(payload, null, 2), "utf8");
  setState(a.order, "REVIEW");
  return call("ok", { order: a.order, file: f, state: "REVIEW", proof_count: payload.proof.length, warning: payload.status === "SUCCESS" && payload.proof.length === 0 ? "无 proof 的 SUCCESS 会被判 FAILED" : undefined });
}

function toolGate({ order }) {
  const gs = runGate(order);
  const green = gs.every((g) => g.exit === 0);
  if (green) setState(order, "DONE");
  return call(green ? "pass" : "fail", { order, gates: gs, board_state: green ? "DONE" : "DOING（需返工）" });
}

function handleTool(name, args) {
  switch (name) {
    case "aihub_status": return toolStatus();
    case "aihub_next_task": return toolNextTask();
    case "aihub_claim": return toolClaim(args);
    case "aihub_submit_handoff": return toolSubmitHandoff(args);
    case "aihub_gate": return toolGate(args);
    default: return call("error", { message: `未知工具 ${name}` });
  }
}

/* ---------------- JSON-RPC over stdio ---------------- */

function send(msg) { process.stdout.write(JSON.stringify(msg) + "\n"); }
function reply(id, result) { send({ jsonrpc: "2.0", id, result }); }
function fail(id, code, message) { send({ jsonrpc: "2.0", id, error: { code, message } }); }

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    const { id, method, params } = msg;

    if (method === "initialize") {
      reply(id, { protocolVersion: params?.protocolVersion || PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "aihub", version: "1.0.0" } });
    } else if (method === "notifications/initialized" || method === "initialized") {
      // 无需响应
    } else if (method === "tools/list") {
      reply(id, { tools: TOOLS });
    } else if (method === "tools/call") {
      try {
        const out = handleTool(params?.name, params?.arguments || {});
        reply(id, { content: [{ type: "text", text: JSON.stringify(out) }], isError: out.ok === "error" });
      } catch (e) {
        reply(id, { content: [{ type: "text", text: JSON.stringify({ ok: "error", message: String(e && e.message) }) }], isError: true });
      }
    } else if (method === "ping") {
      reply(id, {});
    } else if (id !== undefined) {
      fail(id, -32601, `Method not found: ${method}`);
    }
  }
});
process.stdin.on("end", () => process.exit(0));
