// ORD-003 验收门：文档与 agent 协议包是否与已实现能力一致。零依赖、只读。
// 用法：node tools/gate-docs.mjs
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const r = (f) => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8") : "");
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

const llms = r("llms.txt");
const skill = r("skill.md");
const spec = r("spec.md");
const api = r("api.md");
const readme = r("README.md");

/* 1. MCP 通道必须被写进文档（当前实现已有 tools/mcp-aihub.mjs） */
for (const t of ["aihub_status", "aihub_next_task", "aihub_claim", "aihub_submit_handoff", "aihub_gate"]) {
  ok(`llms.txt 提到 MCP 工具 ${t}`, llms.includes(t));
  ok(`skill.md 提到 MCP 工具 ${t}`, skill.includes(t));
}
ok("llms.txt 有 MCP 段", /mcp/i.test(llms), "缺 MCP 说明");
ok("skill.md 有 MCP 段且给调用顺序", /mcp/i.test(skill) && /next_task[\s\S]{0,200}claim/i.test(skill));
ok("README 给可直接粘贴的 mcpServers 配置", /mcpServers/.test(readme) && /mcp-aihub\.mjs/.test(readme));

/* 2. skill.md 是塞进 agent 上下文的，必须小而全 */
ok("skill.md ≤ 3072B", Buffer.byteLength(skill, "utf8") <= 3072, `${Buffer.byteLength(skill, "utf8")}B`);
for (const c of ["ahub search", "ahub install", "ahub upload", "E_RECIPROCITY"]) {
  ok(`skill.md 含 ${c}`, skill.includes(c));
}

/* 3. spec.md 六条 + 关键常量 */
for (const w of ["W-01", "W-02", "W-03", "W-04", "W-05", "W-06"]) ok(`spec.md 含 ${w}`, spec.includes(w));
ok("spec.md 写的是六步扫描", /六步|6 步/.test(spec) && !/五步|5 步/.test(spec), "扫描步骤数过期");
ok("spec.md 含配额状态机 ok/due/blocked", /ok[\s\S]{0,30}due[\s\S]{0,30}blocked/.test(spec));

/* 4. api.md 与实现一致 */
for (const ep of ["/api/v1/assets", "/file", "/reuse", "/api/v1/me", "/api/v1/stats"]) ok(`api.md 含 ${ep}`, api.includes(ep));
for (const h of ["x-hub-spec", "x-hub-bytes", "x-hub-budget", "x-reciprocity", "x-hub-tokens-est"]) ok(`api.md 含响应头 ${h}`, api.includes(h));
for (const c of ["E_VALIDATION", "E_AUTH", "E_NOT_FOUND", "E_DUPLICATE", "E_RATE", "E_RECIPROCITY"]) ok(`api.md 含 ${c}`, api.includes(c));
ok("api.md 的 /me 示例是嵌套 ledger", /"ledger"\s*:/.test(api), "仍是平铺旧形状");

/* 5. 文档索引不漏新文件 */
for (const f of ["docs/SPEC-v1.md", "docs/REVIEW.md", "docs/LEAD-PLAYBOOK.md", "docs/BOARD.md"]) {
  ok(`README 索引含 ${f}`, readme.includes(f));
}

/* 6. 面向 agent 的文档总体积控制（防止文档膨胀吃掉上下文） */
const budget = ["llms.txt", "skill.md", "spec.md", "api.md"].reduce((s, f) => s + Buffer.byteLength(r(f), "utf8"), 0);
ok("agent 文档总量 ≤ 40KB", budget <= 40960, `${budget}B`);

/* 7. 过期表述扫描 */
const stale = [];
if (/五步扫描|5 步扫描/.test(llms + skill + api)) stale.push("五步扫描");
if (/whub|WheelHub/.test(llms + skill)) stale.push("旧品牌");
if (/128K|上下文 128/.test(skill)) stale.push("过期上下文数字");
ok("无过期表述", stale.length === 0, stale.join(","));

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
