import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {test} from 'node:test';
import {migrate} from '../src/db/migrate.js';
import {issueSession} from '../src/identity/sessions.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

// Each phase owns a fresh HTTP server, database pool and in-memory caches.
async function withServer(url: string, verify: (origin: string) => Promise<void>) {
  const child = fork(new URL('./brewery-server.js', import.meta.url), [], {
    env: {DATABASE_URL: url, NODE_ENV: 'test'},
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

test('brewery subscription and notification preferences survive API restarts per owner', async () => {
  const db = await testDatabase();
  try {
    await migrate(db.pool);
    const {a, b, position} = await fixtures(db.pool);
    const {rows: [row]} = await db.pool.query(
      'SELECT brewery_id FROM beer_releases r JOIN beer_positions p ON p.release_id=r.id WHERE p.id=$1', [position]);
    const path = '/v1/organizations/brewery/' + row.brewery_id + '/subscription';
    const preferences = {news: false, events: true, updates: false};
    const request = async (origin: string, token: string, method = 'GET', suffix = '') => {
      const response = await fetch(origin + path + suffix, {
        method, headers: {authorization: 'Bearer ' + token, ...(suffix ? {'content-type': 'application/json'} : {})},
        ...(suffix ? {body: JSON.stringify(preferences)} : {}),
      });
      assert.equal(response.status, 200);
      return await response.json() as {following: boolean; preferences: typeof preferences | null};
    };
    await withServer(db.url, async origin => {
      assert.equal((await request(origin, a.token)).following, false);
      assert.equal((await request(origin, a.token, 'PUT')).following, true);
      assert.deepEqual((await request(origin, a.token, 'PUT', '/preferences')).preferences, preferences);
    });
    const newSession = await issueSession(db.pool, a.id);
    await withServer(db.url, async origin => {
      const restored = await request(origin, newSession);
      assert.equal(restored.following, true);
      assert.deepEqual(restored.preferences, preferences);
      const other = await request(origin, b.token);
      assert.equal(other.following, false);
      assert.equal(other.preferences, null);
      assert.equal((await request(origin, newSession, 'DELETE')).following, false);
    });
    await withServer(db.url, async origin => {
      const removed = await request(origin, a.token);
      assert.equal(removed.following, false);
      assert.equal(removed.preferences, null);
    });
  } finally {
    await db.close();
  }
});
