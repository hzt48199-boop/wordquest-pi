// 本地验证服务器：静态托管 pi-app/ + 模拟 Pi 支付后端。
// /api/payments/approve|complete 只做“收到请求即成功”，并把调用记到控制台，
// 用于验证前端支付全链路（真实 Pi Platform API 须等 Server API Key 配好后才调得通）。
// 用法：node tools/test-server.mjs [port]   （默认 8901）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = parseInt(process.argv[2] || '8901', 10);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const calls = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && url.pathname.startsWith('/api/payments/')) {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let parsed = null;
      try { parsed = JSON.parse(body || '{}'); } catch (e) {}
      calls.push({ path: url.pathname, body: parsed, at: new Date().toISOString() });
      console.log('[mock-api]', url.pathname, JSON.stringify(parsed));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, mocked: true }));
    });
    return;
  }
  if (url.pathname === '/__mock_calls__') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(calls));
    return;
  }
  const file = path.join(ROOT, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found: ' + url.pathname);
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, () => console.log('test server on http://localhost:' + PORT + ' serving ' + ROOT));
