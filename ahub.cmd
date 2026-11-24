@echo off
rem 做什么：ahub 命令垫片（Windows）——把本仓库根当命令入口，转调 cli/ahub.mjs
rem 依赖什么：node 在 PATH 里；同目录 cli/ahub.mjs
rem 怎么删：删除本文件即可；全局安装版在 %USERPROFILE%\.aihub-bin（install.mjs 生成）
rem 规范：docs/SPEC-v1.md 工具层 · AGENTS.md 零第三方依赖
node "%~dp0cli\ahub.mjs" %*
