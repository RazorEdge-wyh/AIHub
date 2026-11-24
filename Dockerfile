# 做什么：AIHub 生产镜像——单阶段构建，镜像内预生成 data/，容器直接跑 Node 22 服务
# 依赖什么：node:22-alpine 官方镜像（服务只用 Node 内置模块，无需 npm install）
# 怎么删：删除本文件与 .dockerignore 不影响本地运行；部署步骤见 docs/DEPLOY.md
# 规范：docs/SPEC-v1.md · AGENTS.md 零第三方依赖 · 四要素注释约定
FROM node:22-alpine

WORKDIR /app

# .dockerignore 已排除 .git / data / .tmp / 截图等；拷完后 seed 生成镜像内数据库（46 资产）
COPY . .
RUN node server/seed.mjs

ENV PORT=8787
EXPOSE 8787

# 上传的资产落在容器层 /app/data；要持久化请挂卷：-v aihub-data:/app/data
CMD ["node", "server/index.mjs"]
