import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('reaction upgrade, concurrent replacement, ACL, notifications and feed projection', async t => {
 const db=await testDatabase(),dir=await mkdtemp(join(tmpdir(),'krapiva-reactions-'));
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
 try {
  const migrations=join(dir,'migrations');
  await cp('migrations',migrations,{recursive:true,filter:path=>!/^\d{3}_/.test(basename(path)) || basename(path)<'029_'});
  await migrate(db.pool,migrations);
  const {a,b,position}=await fixtures(db.pool);
  const c=(await fixtures(db.pool,'reactor')).a;
  const checkin=(await db.pool.query("INSERT INTO checkins(user_id,position_id,occurred_at,visibility) VALUES($1,$2,now(),'public') RETURNING id",[a.id,position])).rows[0].id;
  await db.pool.query("INSERT INTO reactions(actor_user_id,checkin_id,created_at) VALUES($1,$2,'2026-01-01T12:00:00Z')",[b.id,checkin]);
  await migrate(db.pool);
  await migrate(db.pool);
  await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id IN ($1,$2)",[a.id,b.id]);
  const call=async(url:string,token:string,method:'GET'|'PUT'|'DELETE'='GET',payload?:object,expected=200)=>{
   const res=await app.inject({url,method,...(payload?{payload}:{}),headers:{authorization:`Bearer ${token}`}});
   assert.equal(res.statusCode,expected,`${method} ${url}: ${res.body}`);
   return expected===204?null:res.json();
  };
  const path=`/v1/social/checkins/${checkin}`,reaction=path+'/reaction',list=path+'/reactions';
  const inbox='/v1/me/reaction-notifications',settings='/v1/me/reaction-notification-settings';
  const migrated=await call(path,b.token);
  assert.equal(migrated.ownReaction,'like');
  assert.equal(migrated.reactionCount,1);
  assert.deepEqual(migrated.reactionCounts,{like:1,toast:0,fire:0,curious:0,laugh:0});
  assert.equal((await call(list,a.token)).items[0].createdAt,'2026-01-01T12:00:00.000000Z');
  await call(reaction,b.token,'PUT',{type:'unknown'},400);
  await call(reaction,b.token,'PUT',{type:'fire'});
  assert.equal((await call(path+'/like',b.token,'PUT')).ownReaction,'fire');
  assert.equal((await call(inbox,a.token)).items.length,0);
  await call(reaction,b.token,'DELETE');
  await call(reaction,b.token,'DELETE');
  await Promise.all(['toast','curious','laugh','fire'].map(type=>call(reaction,b.token,'PUT',{type})));
  const batch=await call(path,b.token);
  assert.equal(batch.reactionCount,1);
  assert.equal(batch.reactionCounts[batch.ownReaction],1);
  const originalNotice=(await call(inbox,a.token)).items[0];
  await call(reaction,b.token,'PUT',{type:'like'});
  await call(reaction,b.token,'DELETE');
  await call(reaction,b.token,'PUT',{type:'toast'});
  assert.equal((await call(inbox,a.token)).items[0].createdAt,originalNotice.createdAt);
  await call(reaction,c.token,'PUT',{type:'curious'});
  assert.equal((await call(inbox,a.token)).items[0].count,2);
  assert.deepEqual((await call(list,a.token)).items.map((person:{userId:string})=>person.userId),[b.id]);
  await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1",[c.id]);
  const first=await call(list+'?limit=1',a.token);
  const next=await call(list+'?limit=1&cursor='+first.nextCursor,a.token);
  assert.equal(new Set([first.items[0].userId,next.items[0].userId]).size,2);
  await call(list+'?cursor='+first.nextCursor,b.token,'GET',undefined,400);
  await call(settings,a.token,'PUT',{enabled:false});
  assert.equal((await call(inbox,a.token)).items.length,0);
  await call(settings,a.token,'PUT',{enabled:true});
  await call(`/v1/me/blocks/${b.id}`,a.token,'PUT',undefined,204);
  await call(list,b.token,'GET',undefined,404);
  await call(reaction,b.token,'PUT',{type:'toast'},404);
  assert.equal((await call(path,a.token)).reactionCount,1);
  assert.equal((await call(inbox,a.token)).items[0].count,1);
  await db.pool.query("UPDATE user_profiles SET profile_visibility='private' WHERE user_id=$1",[a.id]);
  await call(list,c.token,'GET',undefined,404);
  await call(reaction,c.token,'DELETE',undefined,404);
  assert.equal((await call(inbox,a.token)).items.length,0);
  await db.pool.query("UPDATE user_profiles SET profile_visibility='friends' WHERE user_id=$1",[a.id]);
  await db.pool.query('INSERT INTO friendships(user_low,user_high) VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))',[a.id,c.id]);

  await db.pool.query(`WITH seeded AS (
   INSERT INTO checkins(user_id,position_id,occurred_at,visibility)
   SELECT $1,$2,now(),'friends' FROM generate_series(1,48) RETURNING id
  ) INSERT INTO reactions(actor_user_id,checkin_id,type) SELECT $3,id,'like' FROM seeded`,[a.id,position,c.id]);
  const start=performance.now();
  const feed=await call('/v1/feed/activity?scope=all&limit=50',c.token);
  t.diagnostic(`HTTP 49-item mixed feed with summaries: ${Math.round(performance.now()-start)} ms`);
  assert.equal(feed.items.length,49);
  assert.equal(feed.items.filter((row:{checkin:{ownReaction:string}})=>row.checkin.ownReaction==='like').length,48);

  await call(`/v1/checkins/${checkin}`,a.token,'DELETE',{version:1},204);
  await call(list,c.token,'GET',undefined,404);
  assert.equal((await call(inbox,a.token)).items.length,0);
  assert.equal((await db.pool.query('SELECT 1 FROM reactions WHERE checkin_id=$1',[checkin])).rowCount,0);
  assert.equal((await db.pool.query('SELECT 1 FROM checkin_reaction_notices WHERE checkin_id=$1',[checkin])).rowCount,0);
 } finally {
  await app.close();
  await db.close();
  await rm(dir,{recursive:true,force:true});
 }
});

test('lost reaction acknowledgement on page two: replay, then revoke access and restart', async () => {
  const db = await testDatabase();
  const start = () => buildApp(readConfig({NODE_ENV: 'test', LOG_LEVEL: 'silent'}), db.pool);
  let app = start();
  try {
    await migrate(db.pool);
    const {a, b, position} = await fixtures(db.pool);
    await db.pool.query("UPDATE user_profiles SET profile_visibility='friends' WHERE user_id IN ($1,$2)", [a.id,b.id]);
    await db.pool.query('INSERT INTO friendships(user_low,user_high) VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))', [a.id,b.id]);
    await db.pool.query(`INSERT INTO checkins(user_id,position_id,occurred_at,visibility)
      SELECT $1,$2,now()-n*interval '1 minute','friends' FROM generate_series(1,21) n`, [a.id,position]);
    const feed = '/v1/feed/activity?scope=friends&limit=20';
    const inbox = '/v1/me/reaction-notifications';
    const read = async (url: string, token: string) => {
      const result = await app.inject({url, headers: {authorization: 'Bearer ' + token}});
      assert.equal(result.statusCode, 200);
      return result.json();
    };
    let dropped = false;
    app.addHook('onSend', async (request, reply, payload) => {
      if (request.method === 'PUT' && request.url.endsWith('/reaction') && reply.statusCode === 200) {
        dropped = true;
        reply.raw.destroy();
      }
      return payload;
    });
    let origin = await app.listen({host: '127.0.0.1', port: 0});
    const first = await read(feed, b.token);
    assert.equal(first.items.length, 20);
    assert.ok(first.nextCursor);
    const page = feed + '&cursor=' + encodeURIComponent(first.nextCursor);
    const second = await read(page, b.token);
    assert.equal(second.items.length, 1);
    const id = second.items[0].checkin.id;
    assert.ok(!first.items.some((item: {checkin: {id: string}}) => item.checkin.id === id));
    const path = '/v1/social/checkins/' + id;
    assert.equal((await read(path, b.token)).reactionCount, 0);
    const react = () => fetch(origin + path + '/reaction', {
      method: 'PUT', headers: {authorization: 'Bearer ' + b.token, 'content-type': 'application/json'},
      body: JSON.stringify({type: 'toast'}), signal: AbortSignal.timeout(10000),
    });
    const checkRows = async () => {
      for (const table of ['reactions', 'checkin_reaction_notices']) {
        const rows = await db.pool.query(`SELECT 1 FROM ${table} WHERE actor_user_id=$1 AND checkin_id=$2`, [b.id,id]);
        assert.equal(rows.rowCount, 1, table);
      }
    };
    await assert.rejects(react(), TypeError);
    assert.ok(dropped);
    await checkRows();
    await app.close();
    app = start();
    origin = await app.listen({host: '127.0.0.1', port: 0});
    const replay = await react();
    assert.equal(replay.status, 200);
    await replay.arrayBuffer();
    await checkRows();
    const restored = (await read(page, b.token)).items[0].checkin;
    assert.equal(restored.id, id);
    assert.equal(restored.ownReaction, 'toast');
    assert.equal(restored.reactionCount, 1);
    const notices = (await read(inbox, a.token)).items;
    assert.equal(notices.length, 1);
    assert.equal(notices[0].count, 1);
    const block = await app.inject({method: 'PUT', url: '/v1/me/blocks/' + b.id,
      headers: {authorization: 'Bearer ' + a.token}});
    assert.equal(block.statusCode, 204);
    await app.close();
    app = start();
    origin = await app.listen({host: '127.0.0.1', port: 0});
    assert.equal((await read(feed, b.token)).items.length, 0);
    assert.equal((await read(page, b.token)).items.length, 0);
    assert.equal((await read(inbox, a.token)).items.length, 0);
    assert.equal((await read(path, a.token)).reactionCount, 0);
    const denied = await react();
    assert.equal(denied.status, 404);
    await denied.arrayBuffer();
  } finally {
    await app.close();
    await db.close();
  }
});
