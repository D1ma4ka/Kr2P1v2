import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';

// Each phase owns a fresh HTTP server, database pool and in-memory caches.
export async function withServer(url: string, verify: (origin: string) => Promise<void>, business = false) {
  const child = fork(new URL('./isolated-server.js', import.meta.url), [], {
    env: {DATABASE_URL: url, NODE_ENV: 'test', ...(business ? {KRAPIVA_BUSINESS_ORIGIN: 'http://127.0.0.1'} : {})},
  });
  const deadline = setTimeout(() => child.kill(), 20000).unref();
  const exit = once(child, 'exit');
  try {
    const [port] = await Promise.race([
      once(child, 'message'),
      exit.then(() => { throw new Error('test server exited before listening'); }),
    ]);
    assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
    await verify('http://127.0.0.1:' + port);
  } finally {
    if (child.connected) child.disconnect();
    const [code] = await exit;
    clearTimeout(deadline);
    assert.equal(code, 0);
  }
}
