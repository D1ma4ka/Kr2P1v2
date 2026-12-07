import { createServer, request } from 'node:http';

const slowQuery = 'p132 slow search fixture';
let started = 0;
let cancelled = 0;
let forwarded = 0;

function relay(incoming, outgoing) {
  const upstream = request({
    hostname: '127.0.0.1',
    port: 53001,
    method: incoming.method,
    path: incoming.url,
    headers: incoming.headers,
    timeout: 20_000,
  }, response => {
    outgoing.writeHead(response.statusCode, response.headers);
    response.on('error', () => outgoing.destroy());
    response.pipe(outgoing);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(502).end();
  });
  incoming.on('error', () => upstream.destroy());
  outgoing.on('close', () => upstream.destroy());
  incoming.pipe(upstream);
}

createServer((incoming, outgoing) => {
  const url = new URL(incoming.url, 'http://localhost');
  if (incoming.method === 'GET' && url.pathname === '/__qa__/catalog-delay') {
    outgoing.writeHead(200, { 'Content-Type': 'application/json' });
    outgoing.end(JSON.stringify({ started, cancelled, forwarded }));
    return;
  }
  if (incoming.method !== 'GET' || url.pathname !== '/v1/positions' || url.searchParams.get('q') !== slowQuery) {
    relay(incoming, outgoing);
    return;
  }
  started++;
  let pending = true;
  const timer = setTimeout(() => {
    pending = false;
    forwarded++;
    relay(incoming, outgoing);
  }, 8_000);
  outgoing.on('close', () => {
    if (pending) {
      clearTimeout(timer);
      cancelled++;
    }
  });
}).listen(53000, '127.0.0.1');
