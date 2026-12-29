#!/usr/bin/env node
// 真机 standalone+H2 端到端契约与安全冒烟探针（随 CI contract-drift 同实例执行，纯 node:http 兼容任意 Node 版本）：
// 1. 未登录访问 /api 与 /openapi 受保护接口返回业务码 401（P0-1 + P1-3）；
// 2. /api/telemetry/events 正常体积返回 HTTP 200，Transfer-Encoding: chunked >128KB 返回 HTTP 413（P1-5）。
import http from 'node:http';

const baseUrl = process.argv[2] || 'http://127.0.0.1:9080';

function httpRequest(path, { method = 'GET', body = null, chunkedBytes = 0 } = {}) {
  const url = new URL(path, baseUrl);
  return new Promise((resolve, reject) => {
    const headers = {};
    if (body !== null || chunkedBytes > 0) {
      headers['Content-Type'] = 'application/json';
    }
    if (chunkedBytes > 0) {
      headers['Transfer-Encoding'] = 'chunked';
    } else if (body !== null) {
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port || 80,
        path: url.pathname + url.search,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (chunkedBytes > 0) {
      const prefix = '{"events":[{"type":"action","name":"ci.smoke","pad":"';
      const suffix = '"}]}';
      req.write(prefix);
      const padLen = Math.max(16, chunkedBytes - prefix.length - suffix.length);
      const chunk = 'a'.repeat(16384);
      let sent = 0;
      while (sent < padLen) {
        const next = Math.min(chunk.length, padLen - sent);
        req.write(next === chunk.length ? chunk : 'a'.repeat(next));
        sent += next;
      }
      req.end(suffix);
    } else if (body !== null) {
      req.end(body);
    } else {
      req.end();
    }
  });
}

async function assertAnonymous401(path) {
  const res = await httpRequest(path);
  if (res.status !== 200) {
    throw new Error(`${path} expected HTTP 200 envelope, got HTTP ${res.status}`);
  }
  const body = JSON.parse(res.text);
  if (body?.code !== 401) {
    throw new Error(`${path} expected envelope code=401, got ${res.text}`);
  }
}

await assertAnonymous401('/api/chat/agent/getAgentList');
await assertAnonymous401('/openapi/chat/agent/getAgentList');

const okRes = await httpRequest('/api/telemetry/events', {
  method: 'POST',
  body: JSON.stringify({
    events: [
      {
        type: 'action',
        ts: Date.now(),
        release: 'ci-smoke',
        route: '/login',
        sessionId: 'ci-smoke',
        name: 'ci.smoke',
        status: 'success',
      },
    ],
  }),
});
if (okRes.status !== 200) {
  throw new Error(`valid telemetry POST expected HTTP 200, got HTTP ${okRes.status}`);
}

const oversizedRes = await httpRequest('/api/telemetry/events', {
  method: 'POST',
  chunkedBytes: 140 * 1024,
});
if (oversizedRes.status !== 413) {
  throw new Error(`oversized chunked telemetry expected HTTP 413, got HTTP ${oversizedRes.status}`);
}

console.log('standalone+H2 live smoke checks passed (401 auth + /openapi guard + telemetry 200/413).');
