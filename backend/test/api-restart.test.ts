import assert from 'node:assert/strict';
import {withServer} from './with-server.js';
import {test} from 'node:test';
import {migrate} from '../src/db/migrate.js';
import {issueSession} from '../src/identity/sessions.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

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

test('statistics after restart count releases by ID and exclude private ratings for observers', async () => {
  const db = await testDatabase();
  try {
    await migrate(db.pool);
    const {a, b, position} = await fixtures(db.pool);
    await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1", [a.id]);
    const release = (await db.pool.query('SELECT release_id FROM beer_positions WHERE id=$1', [position])).rows[0].release_id;
    const namesake = (await db.pool.query(`INSERT INTO beer_releases(brewery_id,name)
      SELECT brewery_id,name FROM beer_releases WHERE id=$1 RETURNING id`, [release])).rows[0].id;
    const addPosition = async (id: string) => (await db.pool.query(`INSERT INTO beer_positions
      (release_id,packaging,volume_ml,status,source) VALUES($1,'bottle',330,'verified','synthetic') RETURNING id`, [id])).rows[0].id;
    const bottle = await addPosition(release);
    const other = await addPosition(namesake);
    const add = async (origin: string, positionId: string, ratingQuarters: number | null, visibility: string) => {
      const result = await fetch(origin + '/v1/checkins', {
        method: 'POST', headers: {authorization: 'Bearer ' + a.token, 'content-type': 'application/json',
          'idempotency-key': crypto.randomUUID()},
        body: JSON.stringify({positionId, ratingQuarters, visibility, body: 'QA', occurredAt: '2026-11-07T10:00:00Z'}),
      });
      assert.equal(result.status, 201);
      await result.arrayBuffer();
    };
    const stats = async (origin: string, observer = false) => {
      const path = observer ? '/v1/users/' + a.id + '/statistics' : '/v1/me/statistics';
      const response = await fetch(origin + path, {headers: {authorization: 'Bearer ' + (observer ? b.token : a.token)}});
      assert.equal(response.status, 200);
      const {totalCheckins, uniquePositions, ratedCheckins, averageRating} = await response.json() as Record<string,number>;
      return [totalCheckins, uniquePositions, ratedCheckins, averageRating];
    };
    await withServer(db.url, async origin => {
      await add(origin, position, 17, 'public');
      await add(origin, bottle, null, 'public');
    });
    await withServer(db.url, async origin => {
      assert.deepEqual(await stats(origin), [2, 1, 1, 4.25]);
      assert.deepEqual(await stats(origin, true), [2, 1, 1, 4.25]);
      await add(origin, other, 18, 'private');
    });
    await withServer(db.url, async origin => {
      assert.deepEqual(await stats(origin), [3, 2, 2, 4.375]);
      assert.deepEqual(await stats(origin, true), [2, 1, 1, 4.25]);
    });
  } finally {
    await db.close();
  }
});

test('people search rechecks visibility between pages across API restarts and fresh sessions', async () => {
  const db = await testDatabase();
  try {
    await migrate(db.pool);
    const {a, b} = await fixtures(db.pool);
    const {a: exact} = await fixtures(db.pool, 'exact');
    await db.pool.query("UPDATE users SET handle='pivaclub' WHERE id=$1", [exact.id]);
    await db.pool.query("UPDATE users SET handle='pivaclubtwo' WHERE id=$1", [b.id]);
    await db.pool.query("UPDATE user_profiles SET profile_visibility='public', searchable=true WHERE user_id IN ($1,$2)",
      [exact.id,b.id]);
    const search = async (server:string, token:string, cursor?:string) => {
      const query = new URLSearchParams({q:'@PivaClub',limit:'1'});
      if (cursor) query.set('cursor', cursor);
      const response = await fetch(server+'/v1/users?'+query, {headers:{authorization:'Bearer '+token}});
      assert.equal(response.status,200);
      const page = await response.json() as {items:{userId:string}[];nextCursor:string|null};
      return {ids:page.items.map(row => row.userId), next:page.nextCursor};
    };
    const setVisibility = async (server:string, searchable:boolean) => {
      const headers = {authorization:'Bearer '+b.token,'content-type':'application/json'};
      const profile = await fetch(server+'/v1/me', {headers});
      assert.equal(profile.status,200);
      const {version} = await profile.json() as {version:number};
      const response = await fetch(server+'/v1/me/profile', {method:'PATCH', headers,
        body:JSON.stringify({firstName:null,lastName:null,country:null,city:null,bio:null,
          gender:'secret',genderVisibility:'private',profileVisibility:'public',searchable,version})});
      assert.equal(response.status,200);
      assert.equal((await response.json() as {searchable:boolean}).searchable,searchable);
    };
    let cursor = '';
    await withServer(db.url, async server => {
      const first = await search(server,a.token);
      assert.deepEqual(first.ids,[exact.id]);
      assert.ok(first.next);
      cursor = first.next;
      assert.deepEqual(await search(server,a.token,cursor), {ids:[b.id],next:null});
      await setVisibility(server,false);
    });
    const newSession = await issueSession(db.pool,a.id);
    await withServer(db.url, async server => {
      assert.deepEqual(await search(server,newSession,cursor), {ids:[],next:null});
      assert.deepEqual(await search(server,newSession), {ids:[exact.id],next:null});
      await setVisibility(server,true);
    });
    await withServer(db.url, async server => {
      assert.deepEqual(await search(server,newSession,cursor), {ids:[b.id],next:null});
    });
  } finally {
    await db.close();
  }
});
