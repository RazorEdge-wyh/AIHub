// 做什么：HTTP 入口（默认 127.0.0.1:8787，PORT 可覆盖），SIGINT 优雅退出，启动日志一行；
//         ORD-019 每请求打读模式响应头 x-events-mode（shadow 下额外 x-events-check）
// 依赖什么：node:http、server/router.mjs、server/store.mjs（eventsMode/loadState）
// 怎么删：删除后没有服务进程；CLI 与页面都指向这里提供的 API

import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { handle } from './router.mjs';
import { ROOT, eventsMode, loadState } from './store.mjs';

export const DEFAULT_PORT = 8787;
export const DEFAULT_HOST = '127.0.0.1';

/** ORD-019 读模式响应头：x-events-mode: db|shadow|fold 恒在（写进 writeHead 前的 setHeader，与
 *  sendJson 的规范头合并不冲突）；shadow 模式额外 x-events-check: match|mismatch —— 比对复用
 *  store.loadState 同一实现，保证头口径与 router 读路径一致；mismatch 只告警不改响应体。
 *  db 模式零额外开销（只 setHeader 一个常量字符串），默认行为零变化 */
async function markEventsHeaders(res) {
  const mode = eventsMode();
  res.setHeader('x-events-mode', mode);
  if (mode === 'shadow') {
    const st = await loadState();
    res.setHeader('x-events-check', st.check || 'match');
  }
}

/** 造一个未监听的 HTTP server（测试里用 listen(0) 起真服务） */
export function createHubServer({ root = ROOT } = {}) {
  return http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,POST,HEAD,OPTIONS',
        'access-control-allow-headers': 'authorization,content-type',
        'access-control-max-age': '600',
      });
      res.end();
      return;
    }
    markEventsHeaders(res)
      .catch(() => {}) // 头标记失败不拦请求（shadow 的 loadState 内部已兜底回退）
      .then(() => handle(req, res, root))
      .catch((err) => {
        console.error('[index] 未捕获错误', err);
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ code: 'E_INTERNAL', message: '服务内部错误' }));
        } else {
          res.end();
        }
      });
  });
}

/** 启动服务并注册优雅退出 */
export function start({ port = Number(process.env.PORT) || DEFAULT_PORT, host = DEFAULT_HOST, root = ROOT } = {}) {
  const server = createHubServer({ root });
  server.listen(port, host, () => {
    const actual = server.address().port;
    console.log(`AIHub listening on http://${host}:${actual}`);
  });

  const shutdown = (signal) => {
    console.log(`[aihub] 收到 ${signal}，正在优雅退出…`);
    const timer = setTimeout(() => process.exit(0), 3000);
    timer.unref();
    server.close(() => {
      console.log('[aihub] 已关闭');
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  return server;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === path.resolve(fileURLToPath(import.meta.url))) {
  start();
}
