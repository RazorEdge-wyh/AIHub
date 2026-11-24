// 跨窗口派单器：把任务单送到另一个 AI 窗口（Trae / VSCodium / 任意窗口），或写进工作区让它自取
// 用法：
//   node tools/relay.mjs inbox                     看它交回来的东西（handoff + REVIEW 队列）
//   node tools/relay.mjs pack ORD-003              生成投递消息 docs/orders/ORD-003.relay.txt
//   node tools/relay.mjs clip ORD-003              同上并复制到剪贴板（你手动 Ctrl+V 到那个窗口）
//   node tools/relay.mjs send ORD-003 --window Trae  激活窗口 + 粘贴 + 回车（真发）
//   node tools/relay.mjs send ORD-003 --window Trae --dry  只打印计划，不动键盘
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ROOT = process.cwd();
const P = {
  board: join(ROOT, "docs/BOARD.md"),
  orders: join(ROOT, "docs/orders"),
  handoffs: join(ROOT, "docs/handoffs"),
  review: join(ROOT, "docs/REVIEW.md"),
};
const STATES = ["BACKLOG", "DOING", "REVIEW", "DONE", "BLOCKED"];

const argv = process.argv.slice(2);
const cmd = argv[0] || "inbox";
const order = argv[1] && !argv[1].startsWith("--") ? argv[1] : null;
const flag = (name) => argv.includes(name);
const opt = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};

function rows() {
  const lines = readFileSync(P.board, "utf8").split(/\r?\n/);
  return lines
    .map((l) => l.match(/^\|\s*(ORD-[A-Za-z0-9-]+)\s*\|(.*)\|$/))
    .filter(Boolean)
    .map((m) => {
      const cells = m[0].split("|").map((s) => s.trim());
      return { order: m[1], task: cells[2], owner: cells[4], raw: cells[5] || "", state: STATES.find((s) => (cells[5] || "").toUpperCase().startsWith(s)) || "UNKNOWN" };
    });
}

function orders() {
  if (!existsSync(P.orders)) return [];
  return readdirSync(P.orders)
    .filter((f) => /^ORD-[A-Za-z0-9-]+\.md$/.test(f))
    .sort()
    .map((f) => {
      const t = readFileSync(join(P.orders, f), "utf8");
      return {
        order: (t.match(/order:\s*(ORD-[A-Za-z0-9-]+)/) || [, f.replace(/\.md$/, "")])[1],
        title: (t.match(/^#\s*(.+)$/m) || [, ""])[1],
        depends: (t.match(/depends:\s*([^\n]+)/) || [, ""])[1],
        claimed: !/claim:\s*(（|$)/.test(t),
        text: t,
      };
    });
}

function pickNext() {
  const done = new Set(rows().filter((r) => r.state === "DONE").map((r) => r.order));
  const busy = rows().filter((r) => r.state === "DOING").map((r) => r.order);
  const byOrder = new Map(rows().map((r) => [r.order, r]));
  for (const o of orders()) {
    const r = byOrder.get(o.order);
    if (!r || r.state !== "BACKLOG") continue;
    if (busy.length) return null; // WIP=1：有人在做了就别再派
    const deps = (o.depends.match(/ORD-[A-Za-z0-9-]+/g) || []).filter((d) => d !== o.order);
    if (deps.every((d) => done.has(d))) return o;
  }
  return null;
}

function buildMessage(o) {
  const pits = (readFileSync(P.board, "utf8").match(/## 已被踩过的坑[\s\S]*?(?=\n## |\n*$)/) || [""])[0]
    .split(/\r?\n/).filter((l) => l.trim().startsWith("- ")).join("\n");
  const foot = [
    "完成判定（你自己跑，我一定会重跑）：",
    "  node tools/gate-frontend.mjs / node tests/index.js / node tools/verify.mjs  —— 任务单里 gate: 行写了哪条就看哪条",
    "",
    "交付：把 handoff JSON 写到 docs/handoffs/" + o.order + ".json，然后执行",
    "  node tools/lead.mjs state " + o.order + " REVIEW",
    "不做这件事 = 这单没交。",
    "",
    "不要问我澄清问题：契约缺的细节按最保守方案实现，写进 handoff 的 deviations。",
    "做完别停——再跑一次 node tools/lead.mjs status，按 AGENTS.md §8 自取下一单。",
  ].join("\n");
  return `【AIHub 派单 ${o.order}】
工作目录：${ROOT}

1) 开工前按序读：docs/SPEC-v1.md → AGENTS.md → docs/BOARD.md → docs/orders/${o.order}.md
2) 认领：把 docs/orders/${o.order}.md 的 claim: 行改成
   claim: <你的名字> @ ${new Date().toISOString()}
   然后执行 node tools/lead.mjs state ${o.order} DOING
3) 严格照任务单「确定性步骤」做；只改单里列出的文件，单外文件一律不碰。
4) 自检到全绿再交付（下面是判定标准）。

${o.text.match(/## ⚡[^\n]*\n([\s\S]*?)(?=\n## )/)?.[1]?.trim().slice(0, 1200) || "（见任务单 §二）"}

已知的坑（别重复踩）：
${pits || "- （无记录）"}

${foot}
`;
}

function cmdInbox() {
  const hs = existsSync(P.handoffs) ? readdirSync(P.handoffs).filter((f) => f.endsWith(".json")) : [];
  console.log("== 它交回来的 handoff ==");
  if (!hs.length) console.log("（暂无：docs/handoffs/ 为空）");
  for (const f of hs) {
    try {
      const h = JSON.parse(readFileSync(join(P.handoffs, f), "utf8"));
      console.log(`- ${f}: ${h.status}  证明 ${h.proof?.length || 0} 条  deviations ${h.deviations?.length || 0} 条`);
    } catch {
      console.log(`- ${f}: 解析失败`);
    }
  }
  console.log("\n== 等我验收（REVIEW）==");
  const review = rows().filter((r) => r.state === "REVIEW");
  console.log(review.length ? review.map((r) => `- ${r.order}  ${r.task}`).join("\n") : "（空）");
  const next = pickNext();
  console.log("\n== 该派下一单 ==");
  if (next) {
    console.log(`${next.order}  ${next.title}`);
  } else {
    const backlog = rows().filter((r) => r.state === "BACKLOG").map((r) => r.order);
    const withFile = new Set(orders().map((o) => o.order));
    const missing = backlog.filter((id) => !withFile.has(id));
    console.log(
      backlog.length
        ? `无可派：${missing.length ? "这些单还没写任务单文件 → " + missing.join(",") : "依赖未 DONE 或有人 DOING"}`
        : "BACKLOG 空（所有单都在 DOING/REVIEW/DONE）"
    );
  }
}

function cmdPack() {
  const o = order ? orders().find((x) => x.order === order) : pickNext();
  if (!o) { console.log("没有可派的单或单号不存在"); process.exit(1); }
  const msg = buildMessage(o);
  const f = join(P.orders, `${o.order}.relay.txt`);
  writeFileSync(f, msg, "utf8");
  console.log(`已生成：${f}  (${Buffer.byteLength(msg, "utf8")} B)\n`);
  console.log(msg);
  return { o, msg, f };
}

function clip(msg, file) {
  // 走文件 + 显式 UTF-8：PowerShell 5.1 从 stdin 读中文会按 ANSI 解码，剪贴板会变乱码
  const target = file || join(P.orders, "_clip.txt");
  writeFileSync(target, msg, "utf8");
  const ps = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(ROOT, "tools/clip.ps1"), "-TextFile", target], { encoding: "utf8" });
  return ps.status === 0 ? (ps.stdout || "").trim() : false;
}

function cmdClip() {
  const packed = cmdPack();
  if (!packed) return 1;
  console.log(clip(packed.msg) ? "\n[ok] 已复制到剪贴板 —— 切到那个窗口按 Ctrl+V 再回车" : "\n[err] 剪贴板写入失败");
  return 0;
}

function buildSay(text) {
  return `${text}

---
（AIHub 跨窗口通道 · 工作目录 ${ROOT} · 协议见 AGENTS.md §8；本消息由 lead 的 tools/relay.mjs 投递）`;
}

function cmdSay() {
  const text = order || opt("--text", "");
  if (!text) { console.log('用法：node tools/relay.mjs say "要对那个窗口说的话" [--window Trae] [--dry]'); return 1; }
  const msg = buildSay(text);
  const f = join(P.orders, "_relay.txt");
  writeFileSync(f, msg, "utf8");
  console.log(`已生成：${f} (${Buffer.byteLength(msg, "utf8")} B)\n${msg}\n`);
  if (flag("--clip")) {
    const r = clip(msg, f);
    console.log(r ? `[ok] 已复制到剪贴板（${r}）` : "[err] 剪贴板失败");
    return 0;
  }
  if (flag("--send") || opt("--window", "")) return sendVia(f);
  console.log("（加 --clip 复制到剪贴板，或加 --window Trae 直接投进那个窗口；--dry 只演练）");
  return 0;
}

function sendVia(file) {
  const win = opt("--window", "Trae");
  const ps1 = join(ROOT, "tools/send-keys.ps1");
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1, "-TitlePattern", win, "-TextFile", file];
  if (flag("--dry")) args.push("-Dry");
  const r = spawnSync("powershell", args, { encoding: "utf8" });
  console.log(`[send] window="${win}" exit=${r.status}\n${(r.stdout || "").trim()}${(r.stderr || "").trim()}`);
  return r.status === 0 ? 0 : 1;
}

function cmdSend() {
  const packed = cmdPack();
  if (!packed) return 1;
  return sendVia(packed.f);
}

switch (cmd) {
  case "inbox": cmdInbox(); break;
  case "pack": cmdPack(); break;
  case "clip": process.exit(cmdClip()); break;
  case "send": process.exit(cmdSend()); break;
  case "say": process.exit(cmdSay()); break;
  default:
    console.log("用法：inbox | pack [ORD] | clip [ORD] | send [ORD] --window <标题片段> [--dry] | say \"<话>\" [--window X] [--clip] [--dry]");
    process.exit(1);
}
