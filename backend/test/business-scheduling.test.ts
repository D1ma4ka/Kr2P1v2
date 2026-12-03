import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {hashPassword} from '../src/identity/passwords.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {runScheduledPublications} from '../src/business/scheduling.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('Scheduled posts edit, moderate and publish once with permission and plan rechecks',async t=>{
  const db=await testDatabase();
  const origin='https://business.example.invalid',key=randomBytes(32),factor=randomBytes(20);
  const config=readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin,
    KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')});
  const app=buildApp(config,db.pool);
  t.after(async()=>{await app.close();await db.close();});
  await migrate(db.pool);
  const {a,b}=await fixtures(db.pool);
  const password=randomBytes(24).toString('base64url');
  await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1',[await hashPassword(password)]);
  const {rows:[venue]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
    VALUES('Планировщик','bar','Тестоград','Синтетика','verified') RETURNING id`);
  const {rows:[business]}=await db.pool.query(`INSERT INTO business_verification_reviews(venue_id,state,source,note)
    VALUES($1,'verified','Синтетика','Проверка расписания') RETURNING id`,[venue.id]);
  await db.pool.query("INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'manager')",[business.id,a.id,b.id]);
  const login=async(identifier:string)=>{
    const response=await app.inject({url:'/business/api/login',method:'POST',headers:{origin},payload:{identifier,password}});
    assert.equal(response.statusCode,204,response.body);
    return {origin,cookie:String(response.headers['set-cookie']).split(';')[0]!};
  };
  const [owner,manager]=await Promise.all([login('alpha@example.invalid'),login('beta@example.invalid')]);
  const root='/business/api/organizations/venue/'+venue.id;
  const postPath='/publications';
  const calendar='/publication-calendar';
  const call=async(method:'GET'|'POST'|'PUT',suffix:string,code:number,payload?:object,headers=owner)=>{
    const result=await app.inject({method,url:root+suffix,headers,...(payload?{payload}:{})});
    assert.equal(result.statusCode,code,result.body);
    return result;
  };
  const insert=async(kind:'news'|'menu_update',headers=owner)=>{
    const id=randomUUID();
    await call('POST',postPath,200,{id,kind,title:'Синтетическая публикация',body:'Текст для проверки',imageId:null,publish:false},headers);
    return id;
  };
  const read=(id:string)=>db.pool.query('SELECT state,version,published_at FROM business_posts WHERE id=$1',[id]).then(r=>r.rows[0]);
  const queue=(id:string)=>db.pool.query('SELECT * FROM business_scheduled_posts WHERE post_id=$1',[id]).then(r=>r.rows[0]);
  const makeDue=(id:string)=>db.pool.query("UPDATE business_scheduled_posts SET next_attempt_at=now()-interval '1 minute' WHERE post_id=$1",[id]);
  const planned=(id:string)=>postPath+'/'+id+'/schedule';
  const scheduling={version:0,postVersion:1,action:'schedule',localTime:new Date(Date.now()+172_800_000).toISOString().slice(0,16)};
  await call('GET',calendar,503);
  await db.pool.query('UPDATE platform_settings SET business_scheduling=true');
  await call('PUT',calendar+'/timezone',200,{timezone:'UTC'});
  const news=await insert('news');
  await call('PUT',planned(news),422,{...scheduling,localTime:'2026-02-31T12:00'});
  const pending=(await call('PUT',planned(news),200,scheduling)).json();
  assert.equal(pending.state,'scheduled');
  assert.match(pending.dueAt,new RegExp('^'+scheduling.localTime));
  assert.equal((await call('GET',calendar,200)).json().entries[0].postId,news);
  await call('PUT',postPath+'/'+news,409,{version:1,publish:true});
  await call('PUT',planned(news),200,{version:1,postVersion:1,action:'edit',title:'Текст обновлён'});
  await call('PUT',planned(news),409,{version:1,postVersion:1,action:'cancel'});
  await makeDue(news);
  await Promise.all([runScheduledPublications(db.pool,true),runScheduledPublications(db.pool,true)]);
  assert.equal((await read(news)).state,'published');
  assert.equal((await queue(news)).state,'published');
  assert.equal((await db.pool.query(`SELECT 1 FROM business_audit WHERE action='post.published' AND details->>'postId'=$1`,[news])).rowCount,1);

  const ad=await insert('menu_update');
  await call('PUT',planned(ad),403,scheduling);
  await call('POST',postPath,409,{id:randomUUID(),kind:'menu_update',title:'Прямая публикация',
    body:'Синтетическая проверка',imageId:null,publish:true});
  await call('PUT',postPath+'/'+ad,409,{version:1,publish:true});
  await db.pool.query('UPDATE business_communication_policy SET marketing=true');
  assert.equal((await call('PUT',planned(ad),200,{...scheduling,action:'now'})).json().state,'pending_review');
  await runScheduledPublications(db.pool,true);
  assert.equal((await read(ad)).state,'draft');
  await bootstrapAdmin(db.pool,key,'schedule-owner',password,factor);
  const step=Math.floor(Date.now()/30_000);
  const adminLogin=await app.inject({method:'POST',url:'/admin/api/login',headers:{origin},
    payload:{login:'schedule-owner',password,code:factorCode(factor,step-1)}});
  assert.equal(adminLogin.statusCode,204,adminLogin.body);
  const admin={origin,cookie:String(adminLogin.headers['set-cookie']).split(';')[0]!};
  const review=await app.inject({method:'PUT',url:'/admin/api/business/publication-queue/'+ad,headers:admin,
    payload:{approve:true,version:1,reason:'Синтетическая проверка',password,code:factorCode(factor,step)}});
  assert.equal(review.statusCode,200,review.body);
  await runScheduledPublications(db.pool,true);
  assert.equal((await read(ad)).state,'published');

  const cancelled=await insert('news');
  await call('PUT',planned(cancelled),200,scheduling);
  await call('PUT',planned(cancelled),200,{version:1,postVersion:1,action:'cancel'});
  await makeDue(cancelled);
  const revoked=await insert('news',manager);
  await call('PUT',planned(revoked),200,scheduling,manager);
  await db.pool.query('UPDATE business_members SET revoked_at=now() WHERE business_id=$1 AND user_id=$2',[business.id,b.id]);
  await makeDue(revoked);
  await runScheduledPublications(db.pool,true);
  assert.equal((await queue(revoked)).state,'failed');
  assert.equal((await read(revoked)).state,'draft');
  assert.equal((await read(cancelled)).state,'draft');

  const delayed=await insert('news');
  await call('PUT',planned(delayed),200,scheduling);
  await makeDue(delayed);
  const lock=await db.pool.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM business_posts WHERE id=$1 FOR UPDATE',[delayed]);
    await runScheduledPublications(db.pool,true);
    const retry=await queue(delayed);
    assert.equal(retry.state,'scheduled');
    assert.equal(retry.attempts,1);
    assert.equal(retry.last_error,'TEMPORARY_FAILURE');
  } finally {await lock.query('ROLLBACK');lock.release();}
  await makeDue(delayed);
  await runScheduledPublications(db.pool,true);
  assert.equal((await read(delayed)).state,'published');

  const downgraded=await insert('news');
  await call('PUT',planned(downgraded),200,scheduling);
  await db.pool.query(`INSERT INTO business_plan_versions(code,version,name,publications,analytics_export,posts_per_day,pending_proposals)
    VALUES('no_news',1,'Тест без публикаций',false,false,10,10)`);
  await db.pool.query(`INSERT INTO business_plan_assignments(business_id,plan_code,plan_version,ends_at)
    VALUES($1,'no_news',1,now()+interval '1 day')`,[business.id]);
  await makeDue(downgraded);
  await runScheduledPublications(db.pool,true);
  assert.equal((await queue(downgraded)).last_error,'PLAN_FEATURE_DISABLED');
  assert.equal((await read(downgraded)).state,'draft');
});
