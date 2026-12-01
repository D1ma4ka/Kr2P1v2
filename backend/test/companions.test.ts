import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {FileStorage} from '../src/media/storage.js';
import {eraseDueAccounts} from '../src/operations/erase-accounts.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('checkin tags require consent, respect privacy, and survive retries without extra activity',async()=>{
  const db=await testDatabase(),dir=await mkdtemp(join(tmpdir(),'krapiva-companions-'));
  try {
    await cp('migrations',dir,{recursive:true,filter:path=>{
      const version=path.split('/').at(-1)?.match(/^([0-9]{3})_/);
      return !version || version[1]!<='025';
    }});
    await migrate(db.pool,dir);
    const {a,b,position}=await fixtures(db.pool);
    const {a: outsider}=await fixtures(db.pool,'companionstest');
    await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=ANY($1::uuid[])",[[a.id,b.id]]);
    await migrate(db.pool);
    const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
    try {
      const call=async(url:string, token=a.token, method:'GET'|'PUT'|'POST'|'DELETE'='GET',
        payload?:object, expected=200, key?:string)=>{
        const reply=await app.inject({url,method,headers:{authorization:`Bearer ${token}`,...(key?{'idempotency-key':key}:{})},...(payload?{payload}:{})});
        assert.equal(reply.statusCode,expected,`${method} ${url}: ${reply.body}`);
        return reply.body?reply.json():null;
      };
      const request=randomUUID();
      await call('/v1/friend-requests/'+request,a.token,'PUT',{userId:b.id});
      await call('/v1/friend-requests/'+request+'/decision',b.token,'PUT',{status:'accepted'});
      assert.equal((await call('/v1/friends?q=Beta')).items[0].userId,b.id);
      assert.equal((await call('/v1/friends?q=unmatched')).items.length,0);
      assert.equal((await call('/v1/me/checkin-tagging',b.token)).allow,'friends');

      const input={positionId:position,ratingQuarters:16,body:'A checkin with companions',occurredAt:'2026-11-07T10:00:00Z',visibility:'public',companionIds:[b.id]};
      const create=(overrides:Record<string,unknown>={},expected=201,key=randomUUID())=>
        call('/v1/checkins',a.token,'POST',{...input,...overrides},expected,key);
      await create({visibility:'private'},422);
      await create({companionIds:[a.id]},400);
      await create({companionIds:[b.id,b.id]},400);
      await create({companionIds:Array.from({length:11},()=>randomUUID())},400);
      await create({companionIds:[outsider.id]},422);
      await call('/v1/me/checkin-tagging',b.token,'PUT',{allow:'none'});
      await create({},422);
      await call('/v1/me/checkin-tagging',b.token,'PUT',{allow:'friends'});
      await db.pool.query("UPDATE user_profiles SET profile_visibility='private' WHERE user_id=$1",[a.id]);
      await create({},422);
      await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1",[a.id]);

      const key=randomUUID(),created=await create({},201,key);
      const source='/v1/social/checkins/'+created.id,decision='/v1/me/checkin-tags/'+created.id;
      assert.equal((await create({},200,key)).id,created.id);
      assert.equal((await call('/v1/me/checkin-tags',b.token)).items.length,1);
      assert.equal((await call('/v1/me/checkin-tags',b.token)).items[0].status,'pending');
      assert.equal((await call('/v1/me/checkin-tags',outsider.token)).items.length,0);
      assert.deepEqual((await call(source,outsider.token)).companions,[]);
      await call(decision,a.token,'PUT',{status:'accepted'},404);
      await call(decision,b.token,'PUT',{status:'accepted'});
      await call(decision,b.token,'PUT',{status:'accepted'});
      assert.equal((await call(source,outsider.token)).companions[0].userId,b.id);
      const {tagId}=(await call('/v1/me/checkin-tags',b.token)).items[0];
      const reportId=randomUUID();
      const reportPath='/v1/reports/'+reportId;
      const complaint={subjectType:'companion',subjectId:tagId,reason:'Синтетическая жалоба на отметку'};
      await call(reportPath,outsider.token,'PUT',complaint,404);
      await call(reportPath,a.token,'PUT',complaint,404);
      assert.equal((await call(reportPath,b.token,'PUT',complaint)).subjectId,tagId);
      await db.pool.query("UPDATE users SET role='moderator' WHERE id=$1",[outsider.id]);
      const moderation='/v1/moderation/reports/'+reportId+'/decision';
      await call(moderation,outsider.token,'POST',{action:'hide',version:1,reason:'Мера для теста'});
      assert.deepEqual((await call(source,a.token)).companions,[]);
      assert.equal((await call('/v1/me/checkin-tags',b.token)).items.length,0);
      assert.equal((await call(reportPath,b.token,'PUT',complaint)).id,reportId);
      await call(moderation,outsider.token,'POST',{action:'restore',version:2,reason:'Возврат для теста'});
      assert.equal((await call(source,outsider.token)).companions[0].userId,b.id);
      assert.equal((await call('/v1/me/checkin-tags',b.token)).items[0].tagId,tagId);
      await db.pool.query("UPDATE user_profiles SET profile_visibility='private' WHERE user_id=$1",[b.id]);
      assert.deepEqual((await call(source,outsider.token)).companions,[]);
      assert.equal((await call(source,b.token)).companions[0].userId,b.id);
      assert.equal((await call('/v1/me/statistics',b.token)).totalCheckins,0);
      assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM user_badges WHERE user_id=$1 AND earned_at IS NOT NULL',[b.id])).rows[0].n,0);
      assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM kra_wallet_entries WHERE user_id=$1',[b.id])).rows[0].n,0);
      await call(decision,b.token,'PUT',{status:'removed'});
      await call(decision,b.token,'PUT',{status:'removed'});
      assert.deepEqual((await call(source,b.token)).companions,[]);

      const rejected=await create();
      await call('/v1/me/checkin-tags/'+rejected.id,b.token,'PUT',{status:'rejected'});
      const deleted=await create();
      await call('/v1/checkins/'+deleted.id,a.token,'DELETE',{version:1},204);
      await call('/v1/me/checkin-tags/'+deleted.id,b.token,'PUT',{status:'accepted'},404);

      const blocked=await create();
      await call('/v1/me/blocks/'+a.id,b.token,'PUT',undefined,204);
      assert.equal((await call('/v1/me/checkin-tags',b.token)).items.length,0);
      await call('/v1/me/checkin-tags/'+blocked.id,b.token,'PUT',{status:'accepted'},404);
      assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM checkin_companions WHERE user_id=$1',[b.id])).rows[0].n,0);

      await call('/v1/me/blocks/'+a.id,b.token,'DELETE',undefined,204);
      await db.pool.query('INSERT INTO friendships(user_low,user_high) VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))',[a.id,b.id]);
      await create();
      await db.pool.query("UPDATE users SET status='suspended' WHERE id=$1",[b.id]);
      await db.pool.query('INSERT INTO account_deletion_requests(user_id,erase_after) VALUES($1,now())',[b.id]);
      assert.deepEqual(await eraseDueAccounts(db.pool,new FileStorage(join(dir,'media'))),{accounts:1,files:0});
      assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM checkin_companions WHERE user_id=$1',[b.id])).rows[0].n,0);
    } finally { await app.close(); }
  } finally {
    await db.close();
    await rm(dir,{recursive:true,force:true});
  }
});
