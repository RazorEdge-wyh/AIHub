// ORD-005 验收门：openapi.json 是否与 SPEC §4 契约一致。零依赖、只读。
// 用法：node tools/gate-openapi.mjs
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const out = [];
const ok = (n, c, d) => out.push({ n, c: !!c, d: d || "" });

const file = join(ROOT, "openapi.json");
ok("存在 openapi.json", existsSync(file));
if (!existsSync(file)) {
  for (const x of out) console.log(`FAIL  ${x.n}`);
  console.log("\n== 0/1 PASS ==\nFAILED: 缺 openapi.json");
  process.exit(1);
}

const raw = readFileSync(file, "utf8");
let doc = null;
try { doc = JSON.parse(raw); } catch (e) { ok("JSON 可解析", false, e.message); }
ok("文件 ≤ 24KB", Buffer.byteLength(raw, "utf8") <= 24576, `${Buffer.byteLength(raw, "utf8")}B`);

if (doc) {
  ok("openapi 版本 3.x", String(doc.openapi || "").startsWith("3."), doc.openapi);
  ok("servers 有 url", Array.isArray(doc.servers) && doc.servers.some((s) => s && s.url), JSON.stringify(doc.servers?.[0]));

  const paths = doc.paths || {};
  const need = [
    ["/api/v1/assets", ["get", "post"]],
    ["/api/v1/assets/{id}", ["get"]],
    ["/api/v1/assets/{id}/file", ["get"]],
    ["/api/v1/assets/{id}/reuse", ["post"]],
    ["/api/v1/me", ["get"]],
    ["/api/v1/stats", ["get"]],
  ];
  for (const [p, methods] of need) {
    const item = paths[p];
    ok(`paths 含 ${p}`, !!item);
    for (const m of methods) ok(`${p} 有 ${m.toUpperCase()}`, !!(item && item[m]), item ? Object.keys(item).join(",") : "missing");
    if (item) {
      for (const m of methods) {
        const resp = item[m]?.responses || {};
        const hasHeaderRef = JSON.stringify(resp).includes("XHubBytes") || JSON.stringify(resp).includes("x-hub-bytes");
        if (m === "get") ok(`${p} GET 响应引用预算头`, hasHeaderRef, "未引用 XHubBytes");
      }
    }
  }

  // 错误码覆盖
  const all = JSON.stringify(paths);
  for (const code of ["400", "401", "404", "409", "429"]) ok(`responses 覆盖 ${code}`, all.includes(`"${code}"`));

  const sch = (doc.components && doc.components.schemas) || {};
  for (const s of ["AssetIndex", "AssetDetail", "Manifest", "Error", "Handoff"]) ok(`components.schemas 含 ${s}`, !!sch[s]);
  ok("Error 有 code/message", !!(sch.Error?.properties?.code && sch.Error?.properties?.message));
  ok("AssetIndex 用紧凑键", !!(sch.AssetIndex?.properties?.t && sch.AssetIndex?.properties?.one_line && sch.AssetIndex?.properties?.reuse));
  ok("Handoff.status 有枚举", Array.isArray(sch.Handoff?.properties?.status?.enum) && sch.Handoff.properties.status.enum.includes("SUCCESS-WITH-CAVEATS"));

  const hdr = (doc.components && doc.components.headers) || {};
  ok("headers 定义 XReciprocity", !!(hdr.XReciprocity || hdr["x-reciprocity"]));
  ok("XReciprocity 枚举 ok/due/blocked", JSON.stringify(hdr).includes("blocked") && JSON.stringify(hdr).includes("due"));
  ok("securitySchemes 有 bearer", !!(doc.components?.securitySchemes?.bearer || doc.components?.securitySchemes?.Bearer));
  ok("使用 {id} 而非 :id", !/\{?\/api\/v1\/assets\/:id/.test(raw), "路径参数写成 :id 了");

  // Manifest 与 schema/manifest.schema.json 的关键一致
  const m = sch.Manifest?.properties || {};
  for (const f of ["id", "type", "title", "description", "version", "author", "files", "reusePoints", "tokenCost", "license"]) {
    ok(`Manifest 含字段 ${f}`, !!m[f]);
  }
}

const fail = out.filter((x) => !x.c);
for (const x of out) console.log(`${x.c ? "PASS" : "FAIL"}  ${x.n}${x.d ? "  — " + x.d : ""}`);
console.log(`\n== ${out.length - fail.length}/${out.length} PASS ==`);
if (fail.length) { console.log("FAILED:\n" + fail.map((f) => " - " + f.n).join("\n")); process.exit(1); }
console.log("ALL GREEN");
