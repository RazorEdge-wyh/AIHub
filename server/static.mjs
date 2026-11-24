// 做什么：静态文件服务（mime / ETag / 304 / 防目录穿越 / 黑名单目录）
// 依赖什么：node:fs/promises、node:path
// 怎么删：删除后根目录 html 与 assets/ 不再可访问，API 不受影响

import fs from 'node:fs/promises';
import path from 'node:path';

/** 黑名单：这些目录一律 403，永不暴露源数据与源码 */
export const BLOCKED_DIRS = ['data', 'server', 'tests', 'docs', '.trae', 'node_modules'];

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

export function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function deny(res, status, message) {
  const body = JSON.stringify({ code: status === 403 ? 'E_FORBIDDEN' : 'E_NOT_FOUND', message });
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

/** 把 URL 路径规范化成仓库内相对路径；非法返回 null */
export function resolveRel(urlPath) {
  let raw = String(urlPath || '/');
  const cut = raw.search(/[?#]/);
  if (cut >= 0) raw = raw.slice(0, cut);
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  if (decoded.includes('..')) return null;
  if (decoded.includes('\\')) return null;
  const rel = decoded.replace(/^\/+/, '');
  if (rel === '') return 'index.html';
  const first = rel.split('/')[0];
  if (BLOCKED_DIRS.includes(first)) return null;
  return rel;
}

/** 处理一个静态请求（含 HEAD），一律自行结束响应 */
export async function serveStatic(req, res, urlPath, root) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    deny(res, 403, 'method not allowed');
    return;
  }
  const rel = resolveRel(urlPath);
  if (rel === null) {
    deny(res, 403, 'forbidden path');
    return;
  }
  let file = path.resolve(root, rel);
  const rootResolved = path.resolve(root);
  if (!file.startsWith(rootResolved + path.sep) && file !== rootResolved) {
    deny(res, 403, 'forbidden path');
    return;
  }
  try {
    let stat = await fs.stat(file);
    if (stat.isDirectory()) {
      file = path.join(file, 'index.html');
      stat = await fs.stat(file);
    }
    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const inm = req.headers['if-none-match'];
    if (inm && inm === etag) {
      res.writeHead(304, { etag, 'cache-control': 'no-cache' });
      res.end();
      return;
    }
    const buf = req.method === 'HEAD' ? null : await fs.readFile(file);
    res.writeHead(200, {
      'content-type': mimeOf(file),
      'content-length': String(stat.size),
      etag,
      'cache-control': 'no-cache',
      'access-control-allow-origin': '*',
    });
    res.end(buf);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'EISDIR')) {
      deny(res, 404, 'not found');
      return;
    }
    throw err;
  }
}
