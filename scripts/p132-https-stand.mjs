import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, request } from 'node:http';
import { createServer } from 'node:https';
import { connect } from 'node:net';
import { join } from 'node:path';

const tlsDirectory = process.argv[2];
if (!tlsDirectory) throw new Error('Provide the directory containing server.pem and server-key.pem');

function proxyHeaders(headers) {
  const excluded = new Set([
    'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te',
    'trailer', 'transfer-encoding', 'upgrade', 'forwarded',
    ...(headers.connection ?? '').split(',').map(name => name.trim().toLowerCase()),
  ]);
  return Object.fromEntries(Object.entries(headers).filter(([name]) =>
    !excluded.has(name) && !name.startsWith('x-forwarded-'),
  ));
}

const server = createServer({
  cert: readFileSync(join(tlsDirectory, 'server.pem')),
  key: readFileSync(join(tlsDirectory, 'server-key.pem')),
  minVersion: 'TLSv1.2',
}, (incoming, outgoing) => {
  const path = incoming.url ?? '';
  if (!path.startsWith('/v1/') && !path.startsWith('/health/')) {
    outgoing.writeHead(404).end();
    return;
  }
  const upstream = request({
    hostname: '127.0.0.1',
    port: 53000,
    method: incoming.method,
    path,
    headers: proxyHeaders(incoming.headers),
    timeout: 20_000,
  }, response => {
    outgoing.writeHead(response.statusCode, proxyHeaders(response.headers));
    response.on('error', () => outgoing.destroy());
    response.pipe(outgoing);
  });
  upstream.on('timeout', () => upstream.destroy(new Error('Local API request timed out')));
  upstream.on('error', () => {
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(502).end();
  });
  incoming.on('error', () => upstream.destroy());
  outgoing.on('close', () => upstream.destroy());
  incoming.pipe(upstream);
});

server.listen(53443, '127.0.0.1', () => {
  console.log('Isolated QA HTTPS listens on 127.0.0.1:53443');
});

if (process.argv[3] === '--emulator-proxy') {
  // The disposable AVD can reach the host loopback without external DNS.
  const proxy = createHttpServer((_, response) => response.writeHead(403).end());
  proxy.on('connect', (incoming, client, head) => {
    if (incoming.url !== 'api.krapiva.test:53443') {
      client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const tunnel = connect(53443, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) tunnel.write(head);
      client.pipe(tunnel).pipe(client);
    });
    tunnel.on('error', () => client.destroy());
    client.on('error', () => tunnel.destroy());
    client.on('close', () => tunnel.destroy());
  });
  proxy.listen(53442, '127.0.0.1');
}
