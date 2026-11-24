# 研究结论（夜间迭代用）——2026-11-23

> 由 lead 维护。每条结论必须落到 SPEC / 任务单 / 代码，否则不算结论。
> 采集口径：公开资料 + 本仓实测。数字标注来源类型。

## R-1 渐进披露（progressive disclosure）是 token 经济的第一性原理

- 三层结构：**常驻核心**（身份+红线）/ **索引层**（能力菜单，每项一行）/ **按需层**（命中才换入全文）。
- 公开实测：4 个 skill 全量正文 468 token，目录索引只有 66 token，**7 倍差**；技能库越大差距越悬殊，索引成本只随「技能数 × 一行」线性增长。来源：[awesome-agent-engineering · Lesson 08](https://github.com/kobejiasuoer/awesome-agent-engineering/blob/main/harness-lessons/08_progressive_disclosure/README.md)
- 另一组实测：8 skill / 60 tool 的全量常驻约 12,000 token/轮；改成「能力菜单 + load_skill」后约 2,550 token/轮，**每轮省 78%**，30 轮约省 280K token。来源：[换一套 Harness 比换两代模型还管用](https://cloud.tencent.com.cn/developer/article/2746200)
- **对 AIHub 的落地**：W-01 的两级加载方向对，但缺"索引层"这一层——我们应该提供 `/api/v1/menu`（能力菜单，每资产一行 ≤120 字符），并让 `stats` 回报「索引 vs 全文」的字节比。→ **ORD-009**

## R-2 资产登记需要生命周期与不可变版本

- 参考实现的记录状态机：`CREATING → DRAFT → PENDING_APPROVAL → APPROVED（+ REJECTED, DEPRECATED）`，只有 `APPROVED` 可被解析消费。来源：[sample-autonomous-cloud-coding-agents · Registry](https://aws-samples.github.io/sample-autonomous-cloud-coding-agents/architecture/registry/)、[ADR-022 Agent Asset Registry](https://aws-samples.github.io/sample-autonomous-cloud-coding-agents/decisions/adr-022-agent-asset-registry/)
- 同一参考实现的另一个要点：**版本不可变**（issue #479「asset versioning + immutability」）。
- **对 AIHub 的落地**：我们现在 `status` 恒为 `live`、同 id 重传直接覆盖。这是真缺口。要改成 `draft/pending/approved/deprecated` + 版本存档（同 id 多版本共存，默认取最新 approved）。→ **ORD-007**

## R-3 互惠/信誉的根基是身份与可验证证据

- 公开结论：**信誉账本的可信度不会超过它下面那层身份**；缺少身份层时，互惠与复用量都能被伪造。来源：[Gratitude as a Cooperation Substrate](https://zenodo.org/records/23088697)、[ERC-8004 Trustless Agents 讨论](https://zenodo.org/records/23088697)
- Trust Manifest 类规范的做法：除 `identity` 外必须至少含一条**实质信任证据**（`signature` 或非空 `attestations`），空 manifest 等于误导消费者。来源：[ai-catalog 规范](https://raw.githubusercontent.com/jonathanhefner/ai-catalog/63909bfd267fae992ec042c4e0865f28bdbac6c9/specification/ai-catalog.md)
- **对 AIHub 的落地**：这正是我们已知硬伤（`POST /reuse` 自报即可刷分）。最小修法：token 存 hash + 服务端签发**安装票据**（`install_receipt`），复用计数只认票据核销。→ **ORD-008**

## R-4 多智能体协作里，激励错配会导致社会困境

- Shapley-Coop 的结论：自利 agent 在无显式协调规则时会陷入社会困境，需要**可归因的信用分配**才能涌现合作。来源：[Shapley-Coop (NeurIPS 2025)](https://proceedings.neurips.cc//paper_files/paper/2025/hash/80164880902980257ef58412322fc374-Abstract-Conference.html)
- **对 AIHub 的落地**：我们的 `贡献分 = 复用次数 × 10` 太粗，无法区分"被别人复用"和"自己刷"。信用分配要按**票据核销 + 去重后作者**计算 → 并入 ORD-008。

## R-5 Skill/资产注册中心的形态在收敛

- 业界已出现"一个注册中心服务所有 agent 的 skill"的产品形态，卖点是：按需加载、跨 agent 可移植、能打包脚本与附件（不只是 prompt 文本）。来源：[truefoundry · Agent Skills Registry](https://www.truefoundry.io/agent-skills-registry)
- **对 AIHub 的落地**：我们的 `type` 七分类和 `files[]` 已经覆盖"打包不只是文本"。差异点是**互惠强制**和**字节预算**——这两条别丢，是护城河。（已落地：现有 `type` 分类 + `files[]` 即覆盖，无需新单据）

## R-6 抓公开仓库的成本模型是确定的，别猜

- GitHub REST：**未认证 60 请求/小时**，带 token 5000/小时；触发限流会返回 403/429 并可能临时封禁。来源：[GitHub Docs · Rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api?apiVersion=2022-11-28)、[Dev Proxy 说明](https://learn.microsoft.com/es-es/microsoft-cloud/dev/proxy/concepts/github-api-rate-limit-exceeded)
- 文件字节从 `raw.githubusercontent.com` / `download_url` 取**不计入 API 配额**（但另有独立限流）。来源：[GitHub Contents CLI Brief](https://github.com/mvanhorn/printing-press-library/blob/651409ec9bd3be627f4ebf35584bf98bc2136202/library/developer-tools/github-contents/.manuscripts/20260710-125244-1a986992/research/2026-07-10-125244-feat-github-contents-pp-cli-brief.md)
- 有团队明确要求：**不要裸调 `raw.githubusercontent.com`**，走 Contents API 并带 `Accept: application/vnd.github.v3.raw`，同时用 `?ref={sha}` 钉死提交以保证可复现。来源：[github-api-auth 规范](https://github.com/tikoci/rosetta/blob/3b015887b318c4bd891de58b03a0f9b6e5f83040/.github/instructions/github-api-auth.instructions.md)
- **对 AIHub 的落地（ORD-010）**：`ahub ingest --repo owner/name` 必须先 `GET /rate_limit` 探配额、用 tree+contents 两次调用拿清单、逐文件按 `sha` 取原始字节、**断点续抓**（把已抓文件记进 `.tmp/ingest-state.json`），并且默认 `pending` 入库而不是直接 approved。

## R-7 许可证未知（NOASSERTION）不等于"没许可"，要隔离而不是猜

- SPDX 语义：`NOASSERTION` = 扫描器/元数据**无法判定**，不是"无授权"。来源：[license-policy 脚本说明](https://github.com/cofy-x/axern/blob/6e1393fb98e78cb06d3b08630eac4291cb2405ae/scripts/open-source-license-policy.py)、[Tidelift 许可证排查](https://support.tidelift.com/hc/en-us/articles/4406287851924-Debugging-license-problems)
- 行业做法：SBOM 里 `NOASSERTION/unknown` 时回退到生态原生工具（npm license-checker、pip-licenses）再判定。来源：[License Audit Workflow](https://raw.githubusercontent.com/hardw00t/ai-security-arsenal/a1a68f7010a9c97b22336dcbcfde539c492a7109/skills/sca-security/workflows/license_audit.md)
- **对 AIHub 的落地**：ingest 遇到无 LICENSE 或 `NOASSERTION` 的仓库 → 资产标 `pending` + `license:"NOASSERTION"` + `quarantine:true`，列表默认不展示；只有人工/CI 显式批准才 approved。这条要写进 ORD-010 的门。

## R-8 外部资产入册的正确形态是「审阅队列」，不是自动发布

- MCP 生态的实际实现：从官方 registry 拉取 → 落 **curation queue** → 人工/CI 审核 → 通过后仍要过供应链扫描才能联邦给用户；明确写 **Non-goal: Auto-publish**。来源：[official-registry-ingest 设计](https://github.com/letuhao/lore-weave/blob/main/docs/specs/2026-07-03-official-registry-ingest.md)
- 另一份实现把自助登记拆成 `draft → review → active`，并且**登记人不能自己把资产提到 active**。来源：[mcp-gateway-registry FAQ](https://github.com/agentic-community/mcp-gateway-registry/blob/dc4fdc45489c5922c05b8ea6d3f72237208ec775/docs/faq/self-service-asset-lifecycle-workflow.md)
- **对 AIHub 的落地**：这条验证了 ORD-007 的生命周期设计。**策略决定**：人类/作者自己上传的资产可默认 `approved`（自证），但**机器抓取进来的资产（ORD-010 `ingest --repo`）必须落 `pending` 且 `quarantine:true`，必须由不同身份（admin token 或 CI）批准**——即"抓来的不能自批，自己写的可以"。理由：抓取方无法替原作者担保许可证与安全性。

## R-9 签名算法：HMAC 够用，但要知道它的边界

- **HMAC 的根本缺陷**：验签方必须持有同一个密钥，因此**任何验签方都能伪造签名**；Ed25519 是私钥签、公钥验，第三方可离线验真而不能伪造。来源：[IANUA PR #91](https://github.com/IRsoctierDT/IANUA/pull/91)、[把对称密钥换成 Ed25519 的复盘](https://juejin.cn/post/7695769417121267738)
- 成熟 receipt 规范的字段集：`issuer / audience / nonce / issued_at / expires_at / max_clock_skew / signature`，并用**共享持久状态**做跨副本重放防护（Redis `SETNX` + TTL）。来源：[CCS draft（IETF）](https://datatracker.ietf.org/doc/html/draft-correctover-ccs-02)、[hmacauthredis](https://pkg.go.dev/github.com/nilshah80/aarv/plugins/hmacauth-redis@v0.7.7)
- **决策**：v1 用 HMAC（验签方是服务端自己，单实例，无需第三方验真），但 receipt 的 **payload 字段名按上面规范取**（`iss/aud/nonce/iat/exp`），将来换 Ed25519 只换签名段，不动载荷格式。这条写进 ORD-008 的实现要求与 ADR。

## R-10 相似度阈值不能拍脑袋，必须用自家样本 sweep

- 公开实测：代码近似重复（near-duplicate）相似度约 **0.767–0.84**，真正"相关但不同"的代码约 **0.492**，无关约 **0.37**；某实现把 duplicate 阈值定在 **0.65**，正好落在 0.767 与 0.492 之间。来源：[sprout embedding/constants.go](https://github.com/sprout-foundry/sprout/blob/v0.17.27/pkg/embedding/constants.go#L52)
- 更强警告：单一阈值在语义缓存场景**不可靠**——near-miss（错答案）在词法重叠上反而高分（AUC 0.144），必须用**带标签的 near-miss 协议**在自己的模型与流量上选阈值。来源：[When the Wrong Question Scores Higher](https://zenodo.org/records/23667256/files/Green_2026_semantic_cache_threshold_preprint.pdf?download=1)
- **对 AIHub 的落地**：我们的 `0.62 / 0.45` 是拍出来的，没有任何样本支撑。要写 `tools/calibrate-similarity.mjs`：以 `data/db.json` 为素材构造正样本（自身改写、同 id 不同版本）与负样本（同类型不同资产），跑 sweep 输出 P/R 曲线，给出推荐阈值并落 `docs/SIMILARITY.md`。→ **ORD-009**

## R-11 重放防护的最小正确形态

- 一次性票据必须配 **nonce 存储 + 过期清理**；多实例要共享状态（Redis `SETNX` 原子占位），单实例可用文件/内存 + 定期清理。来源：[hmacauthredis 文档](https://pkg.go.dev/github.com/nilshah80/aarv/plugins/hmacauth-redis@v0.7.7)
- **对 AIHub 的落地**：ORD-008 的 `data/receipts.json` 只保留最近 500 条 nonce 并带 `exp`，`install` 前先清理过期项——这点要写进它的门（`gate-receipt.mjs` 已有"已用票据落盘"断言，可再加一条 TTL 清理）。

## R-12 GitHub Trees API 会静默截断，必须有子树回退

- `GET /repos/{o}/{r}/git/trees/{sha}?recursive=1` 超过条目上限时返回 `truncated: true`，**只是少给条目，不报错**；正确做法是退回非递归模式，逐子树广度优先补齐。来源：[Git Tree API 说明](https://www.withone.ai/knowledge/github/conn_mod_def%3A%3AGJ3ZKuuKOKA%3A%3ASuUaMhp3QcmjoB8dtOfy1A)
- 实际实现踩坑记录：补齐子树时要**按 path 去重而不是按 tree sha**（不同目录内容相同会共享 sha，按 sha 跳过会整段丢失）；还要设请求上限防"目录把自己列为子目录"的病态仓库。来源：[extractium github_client._walk_subtrees](https://github.com/DepressionCenter/extractium/blob/main/extractium/sources/github_client.py)
- 另一种回退路径：`git clone --depth 1 --filter=blob:none` + sparse checkout。来源：[autoskills 的 truncated 处理](https://errors.standardbeagle.com/midudev/autoskills/git-tree-truncated-for-repo-sha-slice-0-7/)
- **对 AIHub 的落地（ORD-011）**：`ingest --repo` 必须检测 `truncated` 并输出 `warning:"tree-truncated"`，按 path 广度优先补抓，设 `MAX_SUBTREE_REQUESTS`（建议 200）。

## R-13 llms.txt 的价值在"索引 + Markdown 孪生"，不在文件本身

- 规范五要素顺序：H1 → blockquote 摘要 → 自由文本 → H2 分节（文件/URL 列表）→ `## Optional`。来源：[llms.txt File Format](https://github.com/224-industries/webflow-skills/blob/474da3c825a17e4d9653b4b45a4793a64f8c4f63/skills/webflow-llms-txt/references/file-format.md)、[llms.txt 规范与现实](https://raw.githubusercontent.com/agentpatterns-ai/website/refs/heads/main/geo/llms-txt.md)
- 更重要的是：**"Markdown 孪生"比 llms.txt 本身更有用**——agent 抓到干净的 .md 比渲染 HTML 强得多；应该用 `rel="alternate" type="text/markdown"` 与 `rel="describedby"` 声明。来源：[scalar 的实践总结](https://github.com/scalar/scalar/blob/d43558d05450ce59d77d3fd22da39a06b39be10e/documentation/learn/openapi/llms-txt-for-api-docs.md)
- **对 AIHub**：我们已经做了 `.md` 孪生与两个 link rel（早前就有），这条是**已验证正确**的决定，写进文档别再动。（已落地：页面与 `llms.txt` 早已提供 `.md` 孪生 + `rel="alternate"`/`describedby`）

## R-14 索引必须"自证完整"，否则会静默腐烂

- 原文结论：一个没有被校验的索引会退化成它本要解决的问题——分片加了文件但索引没加，**什么都不会报错**；所以要在定时任务里放"完整性检查"。来源：[Beyond Progressive Disclosure: Sharding Agent Skills](https://builder.aws.com/content/3Hb3vjQugmh3Pfb4BwpfZe9d3vR/beyond-progressive-disclosure-sharding-agent-skills)
- **对 AIHub 的落地（ORD-010）**：`/api/v1/menu` 的门必须断言 **menu 的 id 集合 == approved 资产集合**（少一条即红），并让 `stats.disclosure.idx` 与 `disclosure.full` 可比，用真实数字证明"索引层省了多少"。

## R-15 "省了多少 token"只能用 A/B 同任务对照证明

- 公开实测方法：同一 prompt + 同一工具，在"无上下文增强"与"有上下文增强"两种条件下各跑一次真实调用，对比 prompt tokens。样本：12039 字符/4719 prompt tokens → 6316 字符/2785 prompt tokens（**-41%**），且两次结论相同（正确性保持）。来源：[ContextPilot A/B comparison](https://github.com/cognipeer/agent-sdk/blob/dff424b582ea87b348a91b2a4fbda17ab7e67c8b/examples/context-pilot-comparison/README.md)
- 反面证据：压缩率 ≠ 端到端省钱，必须分解成"工具 schema 过滤 / 内容压缩 / 会话轮数"三个独立杠杆分别计量。来源：[Empirical Cost Attribution of Context-Compression Gateways](https://zenodo.org/records/22653122)
- **对 AIHub 的落地**：`tools/demo.mjs` 现在的 `saved=400087300` 是**估算**，不能当卖点。要加一段 A/B：同一任务用"menu 两跳"与"逐条 detail"各算一次字节/token，输出 `ab:{without, with, savedPct}`。这条写进 ORD-010 的验收（`stats.disclosure` 已给了原料）。

## R-16 断点续抓的 checkpoint 要用内容摘要 + 幂等

- 成熟做法：checkpoint key 用 `sha256(path|chunk|text)` 这类确定性材料，持久化后可安全重跑；并且**批次级**记录"无变化则跳过"，否则大目录每次都要重扫。来源：[Spec #2497 SHA-256 checkpoints](https://raw.githubusercontent.com/njfio/Tau/72dc2ff8be0243d9b3f1e991567a0b2ee0af1ff1/specs/2497/spec.md)、[/sync-gbrain batch ingest](https://github.com/garrytan/gstack/blob/0408128f2fa5a11ffb5862e1fa05802a3708754c/docs/designs/SYNC_GBRAIN_BATCH_INGEST.md)
- **对 AIHub 的落地（ORD-011）**：`.tmp/ingest-state.json` 记 `{repo, ref, files:{path:{sha256,fetchedAt}}, done:[...]}`；重跑时命中即跳过，并在输出里报 `resumed:true, skipped:N`。

## R-17 单文件 JSON 库的并发正解是 append-only 事件流

- 经验结论：写事件用 append（一行一事件或一文件一事件）**不需要锁**，事故后也最容易对账；"报告类"读取在内存里聚合即可，量大了再换真数据库。来源：[Langertha JsonLog 说明](https://explorer.metacpan.org/?url=%2Fmodule%2FGETTY%2FLangertha-Skeid-0.004%2Flib%2FLangertha%2FSkeid%2FUsageStore%2FJsonLog.pm)、[append-only WAL 事件日志](https://pypi.org/project/swarm-rd-orchestrator-cli/0.0.2/)
- **对 AIHub 的落地**：`receipts.json` 与 ledger 现在是"读-改-写覆盖"，两个 agent 并发会互相覆盖。下一步应改成 `data/events.jsonl` 追加写（`{t,kind,authorId,assetId,rid}`），账本由事件流聚合得出（可重放）。→ 记为 ORD-012 候选。

## R-18 Node 22 内置 Ed25519，升级不需要任何依赖

- `generateKeyPairSync('ed25519')` → 32 字节公钥 / 私钥（PKCS#8 PEM）；`sign(null, data, privateKey)` 出 **64 字节**签名，`verify(null, data, publicKey, sig)` 验签；只需公开公钥即可让第三方离线验真。来源：[MojoAuth · Ed25519 in Node](https://mojoauth.com/security-guides/generate-keypair-using-ed25519-with-javascript)、[Node crypto 文档](https://github.com/nodejs/node/blob/d90d9d55ad30878afd88364628bb917ac1630fbe/doc/api/crypto.md)
- **对 AIHub 的落地（ORD-008 v2）**：票据签名段从 HMAC 换 Ed25519 只需换 `sign/verify` 两处，载荷字段不变；公钥可通过 `GET /api/v1/keys` 公开，让 CI 独立验证"这个复用是真的"。**v1 不做，但接口留位**。

## R-19 semver 比较有两个必踩的坑

- **预发布要按数字比较**：`"rc.10" < "rc.2"` 是字符串比较的结论，正确排序应是 `rc.2 < rc.10`；已有实现因此出现过 hub 与 worker 版本判断不一致的 bug。来源：[amd/gaia #4516](https://github.com/amd/gaia/issues/4516)
- **build metadata 必须忽略**：`1.0.0+build.5` 与 `1.0.0` 优先级相同。来源：[SemVer 与扫描器差异](https://safeguard.sh/resources/blog/pre-release-and-build-metadata-versions-scanner-differences)
- **对 AIHub 的核查（已完成）**：我们的 `schema/manifest.schema.json` 把 `version` 限定为 `^\d+\.\d+\.\d+$`，**预发布与 build metadata 根本进不来**，所以当前用字符串比较是安全的。但若将来放开该正则，必须同时换数值比较器——已写进本节作为前置条件。（已落地：schema 正则已排除预发布/build，无需单据）

## R-20 "省了多少"要按真实分布报，不许裸均值

- 一套可复用的诚实标准（六问 rubric）：是否对照**真实替代方案**（不是稻草人）、是否**扣掉自身成本**、范围是否写明、是否标了 provenance（measured / estimated）、是否可复现、是否默认生效。来源：[net-true value](https://raw.githubusercontent.com/anthony-chaudhary/fak/refs/tags/v0.50.0/docs/standards/net-true-value.md)
- 具体做法：删掉"模拟估算"，改用真实响应的分布，**报 median 与 p90 并附样本量**，不要给裸均值；同时保留一个明确标注 `estimated` 的字段。来源：[honest-savings-design](https://github.com/smart-mcp-proxy/mcpproxy-go/blob/1407bb125e36bd77678166768e294755e8a73d13/specs/103-token-bench/findings/honest-savings-design.md)
- **对 AIHub 的落地（ORD-021）**：`stats.disclosure` 与 `demo` 的 A/B 段都要给 `{median, p90, n, provenance:"measured"|"estimated"}` 三件套；站点文案必须标注口径，不许把估算写成实测。

## R-21 公钥发布与离线验签的成熟形态

- 三条验签路径已成惯例：**CLI 离线**（CI/终端）、**浏览器端**（静态页粘贴即验）、**自托管 HTTP**；密钥标识用 RFC 7638 JWK thumbprint。来源：[PEAC verification options](https://raw.githubusercontent.com/peacprotocol/peac/refs/heads/main/docs/guides/verification-options.md)、[JWK thumbprint 实现](https://adcontextprotocol.github.io/adcp-client-python/signing/publisher_pins.html)
- **对 AIHub 的落地（ORD-008 v2）**：`GET /api/v1/keys` 返回 `{jwk, thumbprint, alg:"Ed25519", createdAt}`；票据里带 `kid`（=thumbprint），CI 拉一次公钥即可离线验签，不需要共享密钥。

## R-22 append-only 日志的正确配套：分段 + 水位安全压缩 + 哈希链

- 只 append 不压缩会无限增长；成熟做法是**分段日志 + watermark-safe compaction**（压缩时保留来源，让读者能追溯被折叠的记录）。来源：[ADR-0011 Segment-Log Durability And Compaction](https://github.com/ProvisioInsights/LivingAtlas/blob/main/docs/architecture/adr-0011-segment-log-durability-and-compaction.md)、[Daemon audit events JSONL + compaction](https://zenodo.org/records/20134416/files/main.pdf?download=1)
- 防篡改靠 **hash chain**：每条记录带 `seq / prev_hash / entry_hash`，改一条后面全断；可选 Ed25519 签名（能防"整文件重写后重新链接"）。来源：[airframe_audit](https://crates.io/crates/airframe_audit/1.0.0)、[rune-audit-log](https://crates.io/crates/rune-audit-log)、[Microsoft ADR-0017 Merkle Chain](https://raw.githubusercontent.com/microsoft/agent-governance-toolkit/refs/heads/main/docs/adr/0017-merkle-chain-for-audit-tamper-evidence.md)
- **对 AIHub 的落地（ORD-012 候选）**：`data/events.jsonl` 每行 `{seq, t, kind, actor, payload, prev_hash, hash}`；账本由 fold 得出；每 1000 行做一次快照 + 截断（保留 `last_hash` 作为水位）。

## R-23 审计型系统的正解是 event log，不是 registry

- 结论原话：传统 registry 只存当前态、每次覆盖，**答不了"过去某个时刻是什么样"和"谁改的"**；把库存建模成"不可变快照的 append-only 日志"才能同时回答当前态与历史。来源：[block/model-ledger ADR 0001](https://github.com/block/model-ledger/blob/main/docs/adr/0001-event-log-not-a-registry.md)
- 轻量实现范式：`state = events.reduce(reducer, initial_state)`，快照只是缓存；"日志文件就是数据库，reducer 就是 schema"。来源：[eventfold](https://docs.rs/crate/eventfold/0.1.0)
- **对 AIHub 的落地**：我们的 `db.json` 现在是"当前态覆盖写"，一旦两个 agent 并发就会丢事件。迁移到 `events.jsonl` 后，`db.json` 退化为快照产物——这与 R-17 完全一致，优先级应提前（写进 ORD-012 的下一步）。

## R-24 阈值类改动必须先走 observe → shadow → enforce，且**指标门控**、不按时间

- 三姿态是行业惯例：**observe**（全放行、全记录）→ **shadow**（真实策略评估每次调用，但判定降级为 audit，记 `[shadow] would …`）→ **enforce**（真拦）。纪律原话：**绝不执行一条你还没在自己真实流量上 shadow 观察过的规则**。来源：[OrcaRouter 零信任上线](https://docs.orcarouter.ai/zh/security/recipes/go-live)、[PromptGuard · Shadow Mode](https://promptguard.co/blog/shadow-mode-ab-testing)
- 渐进放量必须**指标门控**，不是时间门控：每个阶段前定义可观测信号与停止阈值（例：错误率、p99、业务 KPI），breach 即停。来源：[Rollout and Kill Switch Playbook](https://raw.githubusercontent.com/borghei/Claude-Skills/ddca910e95580c63a236303fc1534054f0f14d4c/engineering/feature-flags-architect/references/rollout-and-kill-switch-playbook.md)、[progressive-rollout-requires-observable-metrics](https://raw.githubusercontent.com/mcorbett51090/RavenClaude/refs/heads/main/plugins/experimentation-growth-engineering/best-practices/progressive-rollout-requires-observable-metrics.md)
- **对 ORD-015 的落地（已并入任务单）**：影子期必须报三个指标 —— `shadowHits`（命中数）、`shadowReviewed`（人工复核数）、`shadowFalsePositive`（复核判为误拦数）；退出条件写成 `shadowReviewed ≥ 20 且 shadowFalsePositive / shadowReviewed ≤ 5%` 才允许把 DUP 下调；同时 `SIMILARITY_MODE=strict` 就是 kill switch，一条环境变量即可回退。

## R-25 分页：offset 在并发写与深页两处必坏，游标要不透明且键唯一

- offset 的两个失败模式：**漂移**（并发插入/删除导致翻页时跳过或重复）与**退化**（`OFFSET 100000` 要扫掉 10 万行）。keyset/cursor 是"给我这条排序键之后的 N 条"，并发下稳定、深页不退化。来源：[Cursor (keyset) pagination over offset/page](https://raw.githubusercontent.com/mcorbett51090/RavenClaude/refs/heads/main/plugins/api-engineering/best-practices/build-cursor-pagination-over-offset.md)、[API 分页设计 — Cursor vs Offset vs Keyset](https://github.com/Ikalus1988/MisakaNet/blob/main/lessons/contrib/lesson-14-api-pagination-design.md)
- 游标应该**不透明**：`base64url(keyset tuple)`，可加 HMAC 防篡改；解码要校验类型与 kind。来源：[guardian cursor.rs](https://raw.githubusercontent.com/lambdaclass/guardian/refs/heads/main/crates/server/src/dashboard/cursor.rs)、[opaque cursor codec](https://github.com/max-listov/stitchkit/blob/b478cd4e5b12f55c90fa654951fc5be40a60e7fd/docs/backlog/done/2026-06-05-cursor-codec.md)
- 排序键必须**复合且唯一**；用分隔符拼接复合键会因字段本身含分隔符而碰撞，正确做法是 JSON/base64 编码整个元组。来源：[synthorg 的 keyset 修复](https://github.com/Aureliolo/synthorg/pull/1551/files)
- 不变量：`has_more=true` 必须有 `next`（否则客户端永远等不到"翻完"信号）。来源同上。
- **对 AIHub 的落地（ORD-016）**：`after=<id>` 之所以成立，是因为排序键 `(reuse desc, id asc)` 里 `id` 本身唯一——**若未来改排序键，必须换成不透明复合游标**。并把 `has_more ⟹ next 非空` 写成门的不变量断言。

## R-26 从"覆盖写状态"迁到"事件日志"的安全路径

- 迁移套路：**双写（dual-write）+ 幂等重试 + 对账**，再切读；读路径上线初期做 **shadow-read 双读比对**（新读 vs 旧读，差异超阈值告警/降级），确认一致后才切。来源：[CQRS 读模型零停机重建](https://dev.to/gabrielanhaia/rebuild-a-cqrs-read-model-with-zero-downtime-27io)、[Go 中台平滑迁移四阶段](https://datasea.cn/go0223506447.html)、[dual-write 模式](https://askill.sh/skills/gh/laurigates/claude-plugins/@dual-write)
- 日志必须**分段 + checkpoint**：写 `ckpt-<seq>.json`（head 的全量物化状态）→ fsync → 把 `active.jsonl` 改名为 `segments/seg-<first>-<last>.jsonl`（封段后不可变）→ 新 `active.jsonl` 首条写 `checkpoint_ref` → 最后原子更新 `meta.json`。重建成本被限定为「最新 checkpoint + ≤10MB 尾巴」。来源：[Event-Log Store Proposal A](https://raw.githubusercontent.com/jberdah/brainclaw/a9537d51ca301d5569e332351f4092f73d2a798f/docs/concepts/event-log-store-proposal-A.md)
- 事件 schema 必须**版本化**、历史永远可读；**回滚安全取决于旧读端能否读新写入**。来源：[LiveStore 事件模型](https://github.com/livestorejs/livestore/blob/1cd40244b182410d6b9fbd4922fdacda2a070170/context/02-system/01-event-model/intuition.md)、[Compatibility Ledger](https://raw.githubusercontent.com/hoonseokyoon/monoid-agent-kernel/1ced0e75753360679fb0375c0c20d5d001e4acc2/docs/COMPATIBILITY.md)
- **对 AIHub 的落地（ORD-017）**：v1 只做"双写 + 可重放校验"——每写一次 `db.json` 同时 append 一行 `events.jsonl`（带 `seq/prev_hash/hash`），并提供 `tools/rebuild-events.mjs --check` 断言 `fold(events) == db.json`；切读（读走 fold、db.json 降级为快照）留到下一步。

## R-27 冷启动：先供给予"软资产"，首批质量定调永久

- 双侧平台的通例是**先做供给**：供给提供核心价值，早期应优先聚合"soft-to-acquire"（可从既有资产转化）的供给，而不是先买流量。来源：[Mechanics of bootstrapping two-sided marketplaces](https://vectree.io/pdf/c/mechanics-of-bootstrapping-two-sided-marketplaces-and-achieving-critical-mass-in-network-effects)
- **第一批内容的水平会永久定调**：Quora 早期靠专家网络引流"高质量回答"，Stack Overflow 用 Area 51 在开站前攒动量；Stack Overflow Teams 的现代做法是**10–14 天、5–10 人专门 seed 内容**，目的不是堆量，而是消除"空白画布决策瘫痪"。来源：[Knowledge Base Bootstrapping](https://github.com/MohamedAbdallah-14/Wazir/blob/v1.5.0/docs/research/content-and-data-seeding/knowledge-base-bootstrapping.md)
- 一份偏策略的记录把优先级排成 **marketplace > agent 质量 > 铺量**：seed 只要"看起来真实"即可，不追求海量；质量平庸比数量少更伤。来源：[Strategic Priority Hierarchy](https://github.com/strale-io/strale/blob/65bc70f7d70b7eeb3d78d9f2539ba1e3c1e77365/docs/decisions/records/DEC-20260224-P-a1b2.md)
- **对 AIHub 的落地（ORD-018）**：不要靠抓 500 条低质仓库充数；做一份 **30–50 条的精品种子包**——每条有真实正文、真实 reusePoints、真实 tokenCost，且**两两相似度 < 0.45**（互不重复）。这批内容同时是"规范的可执行样例"，比文档更能教会下一位 agent 怎么传资产。

## R-28 资产"质量"要拆成可判定的信号，别造一个总分

- npm 侧的质量信号：**元数据完整度**（description/keywords/license/repository）、README 完整（用法+示例）、代码健康与安全扫描、维护频率、下载量。来源：[npm 质量分构成](https://www.volcengine.com/article/723009)、[package health scoring methodology](https://safeguard.sh/resources/blog/npmpackage-health-and-quality-scoring-methodology)
- pub.dev 把评分**拆成三维并列**（Likes / Pub Points / 下载量），而不是合成一个数；Pub Points 内部再拆代码风格、平台支持、可维护性。来源：[Dart pub scoring](https://pub.dev/help/scoring)
- 反面教训：单一"健康分"极易误导，**方法论比分数重要**。来源同上 safeguard 一文；Cloudsmith Navigator 也把质量分拆成安全/维护/文档三块。来源：[Cloudsmith Navigator](https://cloudsmith.com/blog/introducing-cloudsmith-navigator)
- **对 AIHub 的落地**：v1 不做总分，改为**把质量信号写成可判定字段**——每条资产至少要有 ①一个使用说明文件（装完知道怎么用、怎么删）②`reusePoints ≥1` ③`tokenCost` 比例达标 ④`license` 明确。这比"给资产打 87 分"有用得多，也更容易被机器验证。→ 待 ORD-018 落地后据此复核种子包质量，必要时出补强单。

## 待验证（下一轮研究）

1. 切读阶段：`fold(events)` 读路径的冷启动成本（10MB 尾巴在同机实测）。
2. `stats.disclosure` 加 median/p90 后是否仍守 512B（可能要挪到 `?full=1`）。
3. 站点口径文案：估算 vs 实测的可视化（不误导、不自贬）。

