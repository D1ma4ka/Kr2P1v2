import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('Account catalog presets, isolated wishlist and deterministic verified recommendations',async()=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const fixture=await fixtures(db.pool);
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
 const call=async(method:'GET'|'PUT'|'DELETE',url:string,status=200,payload?:object,token=fixture.a.token)=>{
  const r=await app.inject({method,url,...(payload?{payload}:{}),headers:{authorization:`Bearer ${token}`}});
  assert.equal(r.statusCode,status,`${method} ${url}: ${r.body}`);
  return r.body?r.json():null;
 };
 try {
  const id=randomUUID();
  const path=`/v1/me/catalog-filters/${id}`;
  const filters={q:'Synthetic',sort:'relevance',tried:'no'};
  const first=await call('PUT',path,200,{name:'Тихая суббота',filters});
  assert.deepEqual((await call('GET','/v1/me/catalog-filters')).items,[first]);
  assert.deepEqual((await call('GET','/v1/me/catalog-filters',200,undefined,fixture.b.token)).items,[]);
  await call('PUT',path,409,{name:'Conflict',filters,version:2});
  const renamed=await call('PUT',path,200,{name:'Мой фильтр',filters,version:first.version});
  assert.equal(renamed.version,2);
  await call('DELETE',path,204);
  assert.deepEqual((await call('GET','/v1/me/catalog-filters')).items,[]);
  await call('PUT',`/v1/me/wishlist/${fixture.position}`);
  assert.deepEqual((await call('GET','/v1/positions?wishlist=yes')).items.map((item:{id:string})=>item.id),[fixture.position]);
  assert.deepEqual((await call('GET','/v1/positions?wishlist=yes',200,undefined,fixture.b.token)).items,[]);
  const initial=await call('GET','/v1/me/catalog-suggestions');
  assert.equal(initial.personalized,false);
  const release=(await db.pool.query('SELECT release_id FROM beer_positions WHERE id=$1',[fixture.position])).rows[0].release_id;
  const style=(await db.pool.query("INSERT INTO styles(name) VALUES('IPA - New England / Hazy') ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING id")).rows[0].id;
  await db.pool.query('UPDATE beer_releases SET style_id=$1,abv=5 WHERE id=$2',[style,release]);
  const additional=(await db.pool.query(`INSERT INTO beer_positions(release_id,source,status,verified_at,packaging,volume_ml)
   SELECT $1,'synthetic','verified',now(),'can',n FROM generate_series(400,403)n RETURNING id`,[release])).rows.map(r=>r.id as string);
  for (const position of additional.slice(0,3)) await db.pool.query("INSERT INTO checkins(user_id,position_id,rating_quarters,occurred_at) VALUES($1,$2,19,now())",[fixture.a.id,position]);
  const personal=await call('GET','/v1/me/catalog-suggestions');
  assert.equal(personal.personalized,true);
  assert.deepEqual(await call('GET','/v1/me/catalog-suggestions'),personal);
  for (const idea of personal.items) {
   const results=await call('GET',`/v1/positions?${new URLSearchParams(idea.filters)}`);
   assert.ok(results.items.length && results.items.every((r:{id:string;status:string})=>r.status==='verified'&&!additional.slice(0,3).includes(r.id)));
  }
  assert.equal((await call('GET',`/v1/positions?styleIds=${style}&personalRatingMin=4`)).items.length,3);
  const sorted=await call('GET','/v1/positions?sort=popular&limit=1');
  assert.ok(sorted.nextCursor);
  await call('GET',`/v1/positions?sort=popular&limit=1&cursor=${sorted.nextCursor}`);
 } finally {await app.close();await db.close();}
});
