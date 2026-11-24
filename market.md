<!--
  AIHub · market.md（agent 镜像版）
  做什么：市场筛选/排序/空态语义说明，人类页 market.html 与 API 共用同一套语法
  依赖什么：语义与 main.js PAGES.market 及 api.md 的 query 参数保持一致；被 llms.txt 引用
  怎么删：删除时需同步移除 llms.txt 中的对应链接
-->
# AIHub 资产市场说明

七类资产类型：component（UI组件）/ util（工具函数）/ prompt（提示词模板）/ pipeline（流水线/脚本）/ schema（数据结构）/ scaffold（脚手架）/ template（页面模板）。

筛选语法（人类页面 market.html 与 API 均遵循同一语义）：

- 关键词匹配 title + description + tags
- type 可多选叠加（API 中用逗号分隔）
- sort：reuse（复用最多）| new（最新上架）| saved（最省 token，即 regenerate-reuse 差值最大）
- 空结果时按复用量降序返回热门资产作为兜底建议

API 对应端点见 api.md。
