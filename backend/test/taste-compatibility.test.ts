import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cp, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {compareTaste, type RatedPosition} from '../src/social/taste-score.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('Taste score is symmetric and adjusts for rating habits and absent components', () => {
  const profile = (ratings: number[], withCategories = true): RatedPosition[] =>
    ratings.map((rating, index) => {
      const group = {id: String(index % 2), name: ['Synthetic A', 'Synthetic B'][index % 2]!};
      return {
        id: String(index), rating, style: withCategories ? group : null,
        brewery: withCategories ? group : {id: 'unknown', name: 'Synthetic brewery'},
        tags: withCategories ? [group] : [],
      };
    });
  const a = profile([5, 15, 5, 15, 5, 15]);
  const identical = compareTaste(a, a);
  assert.equal(identical.status, 'ready');
  assert.equal(identical.score, 100);
  assert.deepEqual(identical.favoriteStyles, ['Synthetic B']);

  const shifted = compareTaste(a, profile([9, 19, 9, 19, 9, 19]));
  assert.equal(shifted.status, 'ready');
  assert.equal(shifted.score, 100);
  assert.equal(shifted.averageRatingDifference, 1);

  const opposite = compareTaste(a, profile([15, 5, 15, 5, 15, 5]));
  assert.equal(opposite.status, 'ready');
  assert.equal(opposite.score, 0);
  assert.equal(opposite.differentStyles.length, 2);

  const mixed = profile([6, 14, 8, 12, 14, 6]);
  const partial = compareTaste(a, mixed);
  const reverse = compareTaste(mixed, a);
  assert.equal(partial.status, 'ready');
  assert.equal(reverse.status, 'ready');
  assert.ok(partial.score > 0 && partial.score < 100);
  assert.equal(partial.score, reverse.score);
  assert.equal(partial.score % 5, 0);

  const incomplete = profile([5, 15, 5, 15, 5, 15], false);
  const missing = compareTaste(incomplete, incomplete);
  assert.equal(missing.status, 'ready');
  assert.equal(missing.score, 100);
  assert.equal(missing.confidence, 'low');
  assert.deepEqual(missing.styles, []);
  assert.deepEqual(compareTaste(a, a.slice(0, 2)), {status: 'insufficient'});
  assert.deepEqual(compareTaste(a, profile([5, 15, 5], false).map(p => ({
    ...p, id: 'unmatched-' + p.id,
  }))), {status: 'insufficient'});
});

test('Taste comparison upgrades existing accounts and enforces consent, visibility and friendship on every request', async () => {
  const db = await testDatabase();
  const dir = await mkdtemp(join(tmpdir(), 'krapiva-taste-'));
  const app = buildApp(readConfig({NODE_ENV: 'test', LOG_LEVEL: 'silent'}), db.pool);
  try {
    await cp('migrations', dir, {recursive: true, filter: path => !/\/\d{3}_.*\.sql$/.test(path) || path.split('/').at(-1)!.slice(0,3) < '059'});
    await migrate(db.pool, dir);
    const {a, b, position} = await fixtures(db.pool);
    await migrate(db.pool);
    assert.equal((await app.inject('/health/ready')).statusCode, 200);
    const comparison = '/v1/users/' + b.id + '/taste-compatibility';
    const visibility = '/v1/me/taste-visibility';
    const call = (url: string, token: string, method: 'GET'|'PUT'|'DELETE' = 'GET', payload?: object) =>
      app.inject({url, method, headers: {authorization: 'Bearer ' + token}, ...(payload ? {payload} : {})});
    const result = async (statusCode: number, status?: string) => {
      const response = await call(comparison, a.token);
      assert.equal(response.statusCode, statusCode, response.body);
      assert.equal(response.headers['cache-control'], 'no-store');
      if (status) assert.equal(response.json().status, status, response.body);
      return response.json();
    };
    assert.deepEqual((await call(visibility, a.token)).json(), {visibility: 'nobody'});
    assert.equal((await app.inject(comparison)).statusCode, 401);
    assert.equal((await call(visibility, a.token, 'PUT', {visibility: 'public'})).statusCode, 400);
    await db.pool.query("UPDATE user_profiles SET profile_visibility='friends' WHERE user_id=ANY($1::uuid[])", [[a.id, b.id]]);
    await db.pool.query('INSERT INTO friendships(user_low,user_high) VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))', [a.id, b.id]);
    await result(404);
    await db.pool.query('UPDATE platform_settings SET taste_compatibility=true');
    await result(200, 'unavailable');
    const share = (token: string, value = 'friends') => call(visibility, token, 'PUT', {visibility: value});
    assert.deepEqual((await share(a.token)).json(), {visibility: 'friends'});
    await result(200, 'unavailable');
    assert.deepEqual((await share(b.token)).json(), {visibility: 'friends'});
    await result(200, 'insufficient');
    const addPosition = async (index: number) => {
      const {rows: [row]} = await db.pool.query<{id: string}>(`
        INSERT INTO beer_positions(release_id,source,status,verified_at,volume_ml)
        SELECT release_id,'synthetic taste test','verified',now(),$2 FROM beer_positions WHERE id=$1 RETURNING id`,
      [position, 300 + index]);
      return row!.id;
    };
    const checkin = async (user: string, positionId: string, rating: number, scope = 'friends') => {
      const {rows: [row]} = await db.pool.query<{id: string}>(`
        INSERT INTO checkins(user_id,position_id,rating_quarters,visibility,occurred_at,body)
        VALUES($1,$2,$3,$4,now(),'synthetic taste test note') RETURNING id`, [user, positionId, rating, scope]);
      return row!.id;
    };
    const positions = [position, await addPosition(1), await addPosition(2)];
    let last = '';
    for (const [index, item] of positions.entries()) {
      await checkin(a.id, item, 4 + index * 4);
      last = await checkin(b.id, item, 8 + index * 4, 'public');
    }
    const before = await result(200, 'ready');
    assert.equal(before.commonPositions, 3);
    assert.equal(before.score, 100);
    assert.equal(before.averageRatingDifference, 1);
    assert.ok(!JSON.stringify(before).includes('synthetic taste test note'));
    await checkin(a.id, position, 20, 'private');
    const hidden = await checkin(b.id, position, 1, 'public');
    await db.pool.query('UPDATE checkins SET hidden_at=now() WHERE id=$1', [hidden]);
    assert.deepEqual(await result(200, 'ready'), before);
    assert.deepEqual((await share(b.token, 'nobody')).json(), {visibility: 'nobody'});
    await result(200, 'unavailable');
    await share(b.token);
    await db.pool.query("UPDATE user_profiles SET profile_visibility='private' WHERE user_id=$1", [a.id]);
    await result(200, 'unavailable');
    await db.pool.query("UPDATE user_profiles SET profile_visibility='friends' WHERE user_id=$1", [a.id]);
    await db.pool.query('UPDATE checkins SET deleted_at=now() WHERE id=$1', [last]);
    await result(200, 'insufficient');
    await db.pool.query('UPDATE checkins SET deleted_at=NULL WHERE id=$1', [last]);
    assert.deepEqual(await result(200, 'ready'), before);
    assert.equal((await call('/v1/me/blocks/' + a.id, b.token, 'PUT')).statusCode, 204);
    await result(404);
    assert.equal((await call('/v1/me/blocks/' + a.id, b.token, 'DELETE')).statusCode, 204);
    await result(404);
  } finally {
    await app.close();
    await db.close();
    await rm(dir, {recursive: true, force: true});
  }
});
