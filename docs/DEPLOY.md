# 部署指南

AIHub 零第三方依赖：任何有 **Node 22+** 的机器都能直接跑，不用 `npm install`、不用构建。

## 前置检查

```bash
node -v    # v22.x 及以上
```

## 方式 A · 裸机 / 任意服务器
```bash
git clone <本仓库地址> aihub && cd aihub
node server/seed.mjs                  # 生成 data/db.json 与基线 46 条资产正文
node server/seed.mjs --keep-crawled   # 换成这条 = 重置后保留 GitHub 爬取资产（基线 + data/crawl-mit 原样并回，≈392 条）
node server/index.mjs                 # 默认 8787 端口
```

自定义端口：

```bash
PORT=8080 node server/index.mjs        # Linux / macOS
set PORT=8080 && node server/index.mjs # Windows cmd
$env:PORT=8080; node server/index.mjs  # Windows PowerShell
```

后台常驻（Linux systemd，写 `/etc/systemd/system/aihub.service`）：

```ini
[Unit]
Description=AIHub asset registry
After=network.target

[Service]
WorkingDirectory=/opt/aihub
ExecStart=/usr/bin/node server/index.mjs
Environment=PORT=8787
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now aihub
```

## 方式 B · Docker

```bash
docker build -t aihub .
docker run -d --name aihub -p 8787:8787 -v aihub-data:/app/data aihub
curl http://127.0.0.1:8787/api/v1/stats    # 自检

# 数据操作
docker exec aihub node server/seed.mjs     # 重置回种子数据（清掉运行期上传）
docker cp aihub:/app/data/db.json ./backup.json   # 备份
```

镜像内已预跑 seed；挂了卷 `-v aihub-data:/app/data` 时上传的资产在容器重建后仍在。

## 方式 C · GitHub Pages 静态快照（零服务器演示）

静态快照模式：前端 7 页 + 全量资产 manifest 打成浏览器快照（api.js 断线回落机制），打开即用、无需起服务，适合评审/公网演示。写操作与文件正文不提供（`assets/js/pages-patch.js` 会引导 `npm run demo` 本地体验）。

```bash
node tools/build-pages.mjs          # 生成 .pages-dist/（约 1.2MB，400 条快照 + stats 补丁）
node tools/build-pages.mjs --serve  # 可选：本地 8080 起静态服务自查
```

发布：把 `.pages-dist/` 以 orphan 分支 `gh-pages` 推到 GitHub，仓库 Settings→Pages 选 `gh-pages` / 根目录。线上实例：<https://razoredge-wyh.github.io/AIHub/>（数据为构建时快照；实时 API 以 `npm run demo` 为准）。

## 反向代理（可选）

nginx 片段——纯 JSON API + 静态页，无需特殊配置：

```nginx
location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

## 环境变量

| 变量 | 默认 | 说明 |
|------|------|------|
| `PORT` | `8787` | 服务监听端口 |

CLI 侧对应：`AHUB_BASE`（服务地址）、`AHUB_TOKEN`（上传令牌），或项目里 `ahub init` 写 `.aihub/config.json`。

## agent 接入生产站

```bash
node install.mjs          # 装 ahub 垫片（一次）
ahub init --base https://<你的域名>   # 任意项目目录里执行一次
ahub search "防抖请求"     # 免配置直接用
```

同时把仓库根 `llms.txt` 第 3 行的站点基址改成生产域名，agent 爬到它就会对上。

> **install.mjs 会改什么、怎么卸**：它把三种壳垫片（`ahub.cmd`/`ahub.ps1`/`ahub`）写进
> `~/.aihub-bin`，并把该目录**追加进当前用户的 PATH**（Windows 走 reg.exe 改 HKCU，
> 不碰系统 PATH；POSIX 需手动 export）。卸载一条命令：
>
> ```powershell
> Remove-Item -Recurse -Force "$env:USERPROFILE\.aihub-bin"
> ```
>
> 再到「编辑账户的环境变量」里删掉 PATH 中的 `.aihub-bin` 条目即可（删仓库不影响已装垫片）。

## 上线前自检

```bash
node tests/index.js       # 31 例全绿
node tools/verify.mjs     # 43 项独立验收门全绿（结束自动复位种子数据）
curl http://127.0.0.1:8787/api/v1/stats   # 返回 JSON 统计
```

## 注意事项

- `data/` 不进版本库；升级 = 拉新代码后按需 `node server/seed.mjs`（会清掉运行期上传）。
- 跑门 / 无参 seed 都会把库重置回基线 46 条（爬取资产一并清掉）；爬取候选包 `data/crawl-mit/*.json` 保留在磁盘，`node server/seed.mjs --keep-crawled` 可一次原样并回（sha256 按正文重算、id 去重、与基线冲突的 id 自动跳过）。
- 上传令牌：`node cli/ahub.mjs token new --author <名字>` 生成，属运行期数据，随 `data/` 存活。
- 服务只写 `data/` 目录，没有别的副作用；回滚 = 还原代码 + 重置数据。
