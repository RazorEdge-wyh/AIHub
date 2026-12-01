// 做什么：从 assets/js/data.js（唯一现有种子）生成 data/db.json + data/blobs/ + data/tokens.json + data/ledger.json
//         ASSETS/AUTHORS 用 node:vm 沙箱取出；每个资产真实生成文件正文，bytes/sha256 按真实内容计算
//         ORD-022：真实库目录额外合并 data/seedpack/*.json（精品种子）
//         ORD-027：`--keep-crawled` 时额外合并 data/crawl-mit/*.json（GitHub MIT 仓库爬取资产），
//                  使爬取结果扛得住跑门——不带该参数时行为不变（重置回基线 46 条）
// 依赖什么：node:fs/promises、node:path、node:vm、node:crypto（零第三方）
// 怎么删：删除 data/ 后重跑 `node server/seed.mjs` 即可重建

import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const DATA_SOURCE = path.join(ROOT, 'assets', 'js', 'data.js');

/** 3 个演示 token 绑定的作者 */
export const TOKEN_AUTHORS = ['dev.nova', 'dev.linh', 'dev.mocha'];

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

async function writeAtomic(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, file);
}

/** 在沙箱里执行 data.js，只取 window.WH_DATA，不信任其它副作用 */
export async function readSeedSource(file = DATA_SOURCE) {
  const code = await fs.readFile(file, 'utf8');
  const sandbox = { window: {}, console: { log() {}, warn() {} } };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { timeout: 3000, filename: 'assets/js/data.js' });
  const data = sandbox.window && sandbox.window.WH_DATA;
  if (!data || !Array.isArray(data.ASSETS) || !Array.isArray(data.AUTHORS)) {
    throw new Error('data.js 未产出 WH_DATA.ASSETS/AUTHORS');
  }
  return data;
}

const EXT_LANG = { ts: 'ts', js: 'js', mjs: 'js', json: 'json', md: 'md', py: 'py', sh: 'sh', yml: 'yaml', yaml: 'yaml', sql: 'sql', css: 'css', html: 'html', vue: 'vue', tsx: 'tsx' };

function langOf(filePath, declared) {
  const ext = String(filePath).split('.').pop().toLowerCase();
  return EXT_LANG[ext] || declared || 'txt';
}

/** 生成 README 正文 */
function renderDoc(asset) {
  const deps = (asset.dependencies || []).join(', ') || '无';
  const points = (asset.reusePoints || []).map((p) => `- ${p}`).join('\n');
  return [
    `# ${asset.title}`,
    '',
    `> ${asset.description}`,
    '',
    '## 做什么',
    `${asset.description}`,
    '',
    '## 依赖什么',
    deps,
    '',
    '## 怎么删',
    '删除本资产目录即可，不残留运行时钩子。',
    '',
    '## 复用点',
    points,
    '',
    '## 安装',
    `ahub install ${asset.id} --to src/aihub`,
    '',
  ].join('\n');
}

/** 生成 json 正文 */
function renderJson(asset, filePath) {
  if (filePath.includes('package')) {
    return `${JSON.stringify({
      name: asset.id.split('/')[1],
      version: asset.version,
      private: true,
      type: 'module',
      cell: 'aihub',
      scripts: { test: 'node --test' },
    }, null, 2)}\n`;
  }
  return `${JSON.stringify({ $schema: 'https://aihub.dev/schema/manifest.schema.json', asset: asset.id, version: asset.version }, null, 2)}\n`;
}

/** 生成代码正文：首个代码文件优先用 data.js 的 codePreview */
function renderCode(asset, filePath, lang, usePreview) {
  const head = [
    `// 做什么：${asset.title} —— ${(asset.reusePoints && asset.reusePoints[0]) || asset.description}`,
    `// 依赖什么：${(asset.dependencies || []).join(', ') || '无第三方依赖'}`,
    '// 怎么删：删除本文件即可，无副作用',
    '',
  ].join('\n');
  if (usePreview && asset.codePreview) return `${head}${asset.codePreview}\n`;
  if (filePath.includes('test')) {
    return [
      head,
      "import test from 'node:test';",
      "import assert from 'node:assert/strict';",
      '',
      `test('${asset.title} 冒烟', () => {`,
      '  assert.ok(true);',
      '});',
      '',
    ].join('\n');
  }
  const snake = asset.id.split('/')[1].replace(/-/g, '_');
  if (lang === 'py') {
    return `${head.replace(/^\/\//gm, '#')}def ${snake}(*args, **kwargs):\n    """${asset.description}"""\n    raise NotImplementedError\n`;
  }
  return [
    head,
    `export function ${snake.replace(/[^a-zA-Z0-9_]/g, '_')}(input) {`,
    `  // ${(asset.reusePoints && asset.reusePoints[0]) || asset.title}`,
    '  return input;',
    '}',
    '',
    `export default ${snake.replace(/[^a-zA-Z0-9_]/g, '_')};`,
    '',
  ].join('\n');
}

/** 为单个资产生成 {path, lang, text} 列表 */
export function buildAssetFiles(asset) {
  const declared = (asset.files || []).filter((f) => f && f.path && !String(f.path).endsWith('/') && f.type !== 'dir');
  const list = declared.length > 0 ? declared : [{ path: 'README.md', type: 'md' }];
  let previewUsed = false;
  const out = [];
  for (const f of list) {
    const lang = langOf(f.path, f.type);
    let text;
    if (lang === 'md') text = renderDoc(asset);
    else if (lang === 'json') text = renderJson(asset, f.path);
    else {
      const usePreview = !previewUsed && Boolean(asset.codePreview) && !f.path.includes('test');
      if (usePreview) previewUsed = true;
      text = renderCode(asset, f.path, lang, usePreview);
    }
    out.push({ path: f.path, lang, text });
  }
  return out;
}

/** 造 token 表：3 个作者各一条 hash（sha256 hex），明文不落盘 */
function buildTokens(now) {
  // ORD-008：token 只存 sha256 hash，明文只在生成瞬间存在（gate-receipt 断言落盘无明文）
  return {
    tokens: TOKEN_AUTHORS.map((authorId) => ({
      hash: sha256(`ahub_sk_${crypto.randomBytes(12).toString('hex')}`),
      authorId,
      createdAt: now,
    })),
  };
}

function isoDate(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date('2026-01-01').toISOString() : d.toISOString();
}

/** 生成整套数据到指定目录（默认 ./data）；keepCrawled=true 时并入 data/crawl-mit 爬取资产；返回摘要便于测试断言 */
export async function seedInto(dir = path.join(ROOT, 'data'), { source = DATA_SOURCE, keepCrawled = false } = {}) {
  const data = await readSeedSource(source);
  const blobs = path.join(dir, 'blobs');
  await fs.rm(blobs, { recursive: true, force: true });
  await fs.mkdir(blobs, { recursive: true });

  const assets = [];
  let blobCount = 0;
  for (const src of data.ASSETS) {
    const files = buildAssetFiles(src);
    const manifestFiles = [];
    for (const f of files) {
      const target = path.join(blobs, src.id, f.path);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, f.text, 'utf8');
      blobCount += 1;
      manifestFiles.push({
        path: f.path,
        lang: f.lang,
        bytes: Buffer.byteLength(f.text, 'utf8'),
        sha256: sha256(f.text),
      });
    }
    const createdAt = isoDate(src.createdAt || '2026-05-01');
    assets.push({
      id: src.id,
      type: src.type,
      title: src.title,
      description: src.description,
      version: src.version,
      author: src.author,
      files: manifestFiles,
      dependencies: src.dependencies || [],
      registryDeps: src.registryDeps || [],
      reusePoints: src.reusePoints || [],
      tokenCost: src.tokenCost,
      license: src.license || 'MIT',
      tags: src.tags || [],
      status: 'approved',
      versions: [{ version: src.version, files: manifestFiles, tokenCost: src.tokenCost, createdAt, deprecated: false }],
      reuseCount: Number(src.reuseCount || 0),
      createdAt,
      updatedAt: createdAt,
    });
  }

  /* ORD-022 合并 seedpack：data/seedpack/*.json（精品种子）独立进库并落 blobs，
     使 detail/file/install 可直接消费。规则（docs/orders/ORD-022.md 步骤 2）：
     - 资产对象 = manifest + status/versions/source（source.kind='seedpack'）；
     - files[].sha256 以实际写入正文重算，与 seedpack 声明不一致仅 warn 不阻断；
     - id 与演示资产冲突时 warn 并跳过，绝不覆盖演示数据；
     - seedpack 资产逐条发 asset.upload（见事件段 deviation 注释，保证 fold==db）。
     ORD-022-R1：仅对真实库（默认 ./data）合并——tests 的隔离临时目录（os.tmpdir()）跳过，
     维持 pages.test「纯演示库 stats.assets==14」的快照断言语义；红榜 gate-seed-merge 跑
     默认目录不受影响。 */
  const demoAssets = assets.slice(); // 事件只发 14 条演示资产 + seedpack（见事件段）；genesis 即快照
  const seedDir = path.join(ROOT, 'data', 'seedpack');
  const isRealDataDir = path.resolve(dir) === path.join(ROOT, 'data');
  let seedPackFiles = [];
  if (isRealDataDir) {
    try {
      seedPackFiles = (await fs.readdir(seedDir)).filter((f) => f.endsWith('.json'));
    } catch { /* 目录不存在（无 seedpack 的旧仓库）→ 按 0 条合并 */ }
  }
  let seedpackCount = 0;
  for (const f of seedPackFiles) {
    let pack;
    try {
      pack = JSON.parse(await fs.readFile(path.join(seedDir, f), 'utf8'));
    } catch (err) {
      console.warn(`warn: seedpack-parse ${f} ${err && err.message}`);
      continue;
    }
    const mf = pack.manifest || {};
    const content = Array.isArray(pack.content) ? pack.content : [];
    if (!mf.id || !mf.version || assets.some((a) => a.id === mf.id)) {
      console.warn(`warn: id-collision ${f}${mf.id ? ` ${mf.id}` : ' 缺 id/version'}`);
      continue;
    }
    const createdAt = isoDate(new Date().toISOString()); // seedpack 合并段先于主 now 定义，这里即时取时
    const packFiles = [];
    for (const c of content) {
      if (!c || !c.path || typeof c.text !== 'string') continue;
      const target = path.join(blobs, mf.id, c.path);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, c.text, 'utf8');
      blobCount += 1;
      const bytes = Buffer.byteLength(c.text, 'utf8');
      const sha = sha256(c.text);
      const declared = (Array.isArray(mf.files) ? mf.files : []).find((x) => x && x.path === c.path);
      if (declared && declared.sha256 !== sha) console.warn(`warn: sha-mismatch ${f}/${c.path}`);
      packFiles.push({ path: c.path, lang: (declared && declared.lang) || langOf(c.path), bytes, sha256: sha });
    }
    const packTokenCost = mf.tokenCost || { regenerate: 0, reuse: 0 };
    assets.push({
      ...mf,
      files: packFiles,
      status: 'approved',
      reuseCount: 0,
      createdAt,
      updatedAt: createdAt,
      versions: [{ version: mf.version, files: packFiles, tokenCost: packTokenCost, createdAt, deprecated: false }],
      source: { kind: 'seedpack', file: f },
    });
    seedpackCount += 1;
  }

  /* ORD-027 合并爬取资产：data/crawl-mit/*.json（tools/crawl-mit.mjs 从 GitHub 抓取的 MIT 仓库）。
     目的：爬取结果扛得住跑门——不带 --keep-crawled 时行为不变（重置回基线 46），带参才并入。
     规则（与 seedpack 合并段同构）：
     - 候选 manifest 落盘时是发布态（status:'pending' + quarantine:true），入库时改 approved 并剥 quarantine；
     - source 保留 repo/ref/path 溯源并补 kind:'github-crawl'（红榜按此过滤统计 crawled 条数）；
     - files[].sha256 以实际写入正文重算，与爬取声明不一致仅 warn 不阻断；
     - id 冲突（与演示/seedpack/已并入候选重复）warn 并跳过，保证全库 id 唯一；
     - 无正文候选（content 为空）直接跳过，不产生 files 为空的资产；
     - 仅对真实库（默认 ./data）且 keepCrawled=true 合并——tests 的隔离临时目录跳过，
       维持 pages.test「纯演示库」的快照断言语义（同 ORD-022-R1 的门控）。
     事件不变量：爬取资产追加在 assets 尾部，事件段的 assets.slice(demoAssets.length) 自动覆盖，
     逐条发 asset.upload（ledgerEntry=null），保持 fold(events)==db。 */
  let crawledCount = 0;
  if (keepCrawled && isRealDataDir) {
    const crawlDir = path.join(ROOT, 'data', 'crawl-mit');
    let crawlPacks = [];
    try {
      crawlPacks = (await fs.readdir(crawlDir)).filter((f) => f.endsWith('.json')).sort();
    } catch { /* 目录不存在（还没跑过爬虫）→ 按 0 条合并 */ }
    for (const f of crawlPacks) {
      let pack;
      try {
        pack = JSON.parse(await fs.readFile(path.join(crawlDir, f), 'utf8'));
      } catch (err) {
        console.warn(`warn: crawl-parse ${f} ${err && err.message}`);
        continue;
      }
      for (const cand of Array.isArray(pack.candidates) ? pack.candidates : []) {
        const mf = (cand && cand.manifest) || {};
        const content = Array.isArray(cand.content) ? cand.content : [];
        if (!mf.id || !mf.version || assets.some((a) => a.id === mf.id)) {
          console.warn(`warn: crawl-id-collision ${f}${mf.id ? ` ${mf.id}` : ' 缺 id/version'}`);
          continue;
        }
        const createdAt = isoDate(new Date().toISOString());
        const crawlFiles = [];
        for (const c of content) {
          if (!c || !c.path || typeof c.text !== 'string') continue;
          const target = path.join(blobs, mf.id, c.path);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.writeFile(target, c.text, 'utf8');
          blobCount += 1;
          const bytes = Buffer.byteLength(c.text, 'utf8');
          const sha = sha256(c.text);
          const declared = (Array.isArray(mf.files) ? mf.files : []).find((x) => x && x.path === c.path);
          if (declared && declared.sha256 !== sha) console.warn(`warn: crawl-sha-mismatch ${f}/${c.path}`);
          crawlFiles.push({ path: c.path, lang: (declared && declared.lang) || langOf(c.path), bytes, sha256: sha });
        }
        if (crawlFiles.length === 0) continue; // 无正文候选不入库（红榜要求 files[].sha256 全部有效）
        const crawlAsset = {
          ...mf,
          files: crawlFiles,
          status: 'approved', // 爬取候选落盘为 pending+quarantine（发布管线用），入库即过审态
          reuseCount: 0,
          createdAt,
          updatedAt: createdAt,
          versions: [{ version: mf.version, files: crawlFiles, tokenCost: mf.tokenCost || { regenerate: 0, reuse: 0 }, createdAt, deprecated: false }],
          source: { ...(mf.source || {}), kind: 'github-crawl' },
        };
        delete crawlAsset.quarantine; // 待审标记不入库态，避免与 status:'approved' 语义打架
        assets.push(crawlAsset);
        crawledCount += 1;
      }
    }
  }

  const authors = data.AUTHORS.map((a) => ({
    id: a.id,
    name: a.name,
    repo: a.repo,
    bio: a.bio,
    joinedAt: isoDate(a.joinedAt || '2026-01-01'),
    score: assets.filter((x) => x.author === a.id).reduce((s, x) => s + x.reuseCount, 0) * 10,
  }));

  const now = new Date().toISOString();
  const db = { site: { name: 'AIHub', version: '1.0.0', baseUrl: 'http://127.0.0.1:8787' }, authors, assets, reuseEvents: [] };
  const ledger = { entries: authors.map((a) => ({ authorId: a.id, reuse: 0, uploaded: 0, updatedAt: now })), updatedAt: now };
  const tokens = buildTokens(now);

  await writeAtomic(path.join(dir, 'db.json'), `${JSON.stringify(db, null, 2)}\n`);
  await writeAtomic(path.join(dir, 'ledger.json'), `${JSON.stringify(ledger, null, 2)}\n`);
  await writeAtomic(path.join(dir, 'tokens.json'), `${JSON.stringify(tokens, null, 2)}\n`);

  /* ORD-017 事件日志种子：genesis + 每条资产一个 asset.upload + 每条账本一个 upload.ledger。
     payload 携带最终态（reuseCount 已按种子数据算好），保证 fold(events) == db.json/ledger.json，
     `node tools/rebuild-events.mjs --check` 在全新 seed 后立刻可跑。
     hash 口径与 store.appendEvent 一致：sha256(prev_hash + JSON.stringify({seq,t,kind,actor,payload})) */
  /* ORD-022 事件种子：genesis payload.assets 取合并后总数（46），seedpack 资产不逐条发事件 */
  const events = [];
  let prevHash = '0'.repeat(64);
  let seqNo = 0;
  const pushEvent = (kind, actor, payload) => {
    seqNo += 1;
    const body = { seq: seqNo, t: now, kind, actor, payload }; // 键序即 hash 口径，勿改
    const hash = sha256(prevHash + JSON.stringify(body));
    events.push(JSON.stringify({ seq: seqNo, t: now, kind, actor, payload, prev_hash: prevHash, hash }));
    prevHash = hash;
  };
  pushEvent('genesis', 'system', { seed: 'v1', assets: assets.length, seedpack: seedpackCount, crawled: crawledCount });
  for (const a of demoAssets) pushEvent('asset.upload', a.author, { asset: a, ledgerEntry: null });
  /* ORD-022 deviation：单子正文写「seedpack 不逐条发事件」，但红榜 gate-events2 ⑤⑦ 明确要求
     rebuild-events --check 仍 match 且 gate-events 仍绿（前提 fold(events)==db，ORD-017/019 已定）。
     红榜 > 正文（AGENTS.md §1），故 seedpack 资产逐条发 asset.upload（ledgerEntry=null，作者 dev.seed
     不入账本），保持 fold 与 db 等价；genesis.payload.seedpack 仍标注合并条数供审计 */
  for (const a of assets.slice(demoAssets.length)) pushEvent('asset.upload', a.author, { asset: a, ledgerEntry: null });
  for (const en of ledger.entries) pushEvent('upload.ledger', en.authorId, { entry: en });
  await writeAtomic(path.join(dir, 'events.jsonl'), `${events.join('\n')}\n`);

  return { dir, demo: demoAssets.length, seedpack: seedpackCount, crawled: crawledCount, assets: assets.length, authors: authors.length, blobs: blobCount, tokens: tokens.tokens.length };
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === path.resolve(fileURLToPath(import.meta.url))) {
  // ORD-027：--keep-crawled 时在基线之上并入 data/crawl-mit 爬取资产（红榜分支二），不带参数重置回基线
  const keepCrawled = process.argv.includes('--keep-crawled');
  const summary = await seedInto(undefined, { keepCrawled });
  // ORD-022 汇总口径：demo=演示资产、seedpack=合并条数、total=入库总数（红榜断言这三个键）
  console.log(`[seed] demo=${summary.demo} seedpack=${summary.seedpack} crawled=${summary.crawled} total=${summary.assets} authors=${summary.authors} blobs=${summary.blobs} tokens=${summary.tokens} → ${summary.dir}`);
}
