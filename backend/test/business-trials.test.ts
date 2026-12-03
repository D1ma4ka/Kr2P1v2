import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {hashPassword} from '../src/identity/passwords.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('Trial plan grants paid-free quotas once and automatically falls back without deleting data',async t=>{
  const db=await testDatabase();
  const origin='https://business.example.invalid',key=randomBytes(32),factor=randomBytes(20);
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin,
    KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
  t.after(async()=>{await app.close();await db.close();});
  await migrate(db.pool);
  const {a}=await fixtures(db.pool);
  const password=randomBytes(24).toString('base64url');
  await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1 WHERE id=$2',[await hashPassword(password),a.id]);
  const {rows:[venue,other]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
    VALUES('Пробный Север','bar','Тестоград','Синтетика','verified'),('Пробный Юг','bar','Тестоград','Синтетика','verified') RETURNING id`);
  const {rows:[first,second]}=await db.pool.query(`INSERT INTO business_verification_reviews(venue_id,state,source,note)
    SELECT id,'verified','Синтетика','Тест тарифа' FROM unnest($1::uuid[]) id RETURNING id`,[[venue.id,other.id]]);
  await db.pool.query("INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,'owner'),($3,$2,'owner')",[first.id,a.id,second.id]);
  await db.pool.query(`INSERT INTO business_posts(id,business_id,author_id,kind,title,body,state)
    SELECT gen_random_uuid(),b.id,$2,'news','Тестовая новость','Синтетический текст','draft'
    FROM unnest($1::uuid[]) b(id) CROSS JOIN generate_series(1,20)`,[[first.id,second.id],a.id]);
  const login=await app.inject({method:'POST',url:'/business/api/login',headers:{origin},payload:{identifier:'alpha@example.invalid',password}});
  assert.equal(login.statusCode,204,login.body);
  const headers={origin,cookie:String(login.headers['set-cookie']).split(';')[0]!};
  await bootstrapAdmin(db.pool,key,'trial-owner',password,factor);
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const proof=()=>({password,code:factorCode(factor,Math.floor(now/30_000))});
  const adminLogin=await app.inject({method:'POST',url:'/admin/api/login',headers:{origin},payload:{login:'trial-owner',...proof()}});
  assert.equal(adminLogin.statusCode,204,adminLogin.body);
  const admin={origin,cookie:String(adminLogin.headers['set-cookie']).split(';')[0]!};
  const action=async(method:'POST'|'PUT',suffix:string,code:number,body:object={})=>{
    now+=30_000;
    const r=await app.inject({method,url:'/admin/api/business'+suffix,headers:admin,payload:{reason:'Синтетическая проверка',...proof(),...body}});
    assert.equal(r.statusCode,code,r.body);
    return r.json();
  };
  const endpoints=(id:string)=>'/business/api/organizations/venue/'+id;
  const post=async(id:string,code:number)=>{
    const r=await app.inject({method:'POST',url:endpoints(id)+'/publications',headers,
      payload:{id:randomUUID(),kind:'news',title:'Тест лимита',body:'Синтетика',imageId:null,publish:false}});
    assert.equal(r.statusCode,code,r.body);
  };
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format();
  const analytics=async(id:string)=>{
    const r=await app.inject({url:endpoints(id)+'/analytics?from='+day+'&to='+day,headers});
    assert.equal(r.statusCode,200,r.body);
    return r.json();
  };
  const trial='/venue/'+venue.id+'/trial',otherTrial='/venue/'+other.id+'/trial';
  await post(venue.id,429);
  await action('POST',trial,503);
  await db.pool.query('UPDATE platform_settings SET business_trials=true');
  const history=await app.inject({url:'/admin/api/business/trials',headers:admin});
  assert.equal(history.json().policy.defaultDays,30);
  const assigned=await action('POST',trial,200);
  assert.equal(Math.round((Date.parse(assigned.endsAt)-Date.parse(assigned.startedAt))/86_400_000),30);
  assert.equal((await analytics(venue.id)).plan.code,'trial');
  assert.equal((await analytics(venue.id)).plan.postsPerDay,45);
  await post(venue.id,200);
  await post(other.id,429);
  const end=new Date(now+40*86_400_000).toISOString();
  await action('PUT','/trials/'+assigned.id,422,{version:1,action:'extend',endsAt:assigned.endsAt});
  const extended=await action('PUT','/trials/'+assigned.id,200,{version:1,action:'extend',endsAt:end});
  assert.equal(extended.version,2);
  const changed=await action('PUT','/trials/'+assigned.id,200,{version:2,action:'change',endsAt:new Date(now+3*86_400_000).toISOString()});
  assert.equal((await analytics(venue.id)).trial.endsSoon,true);
  await action('PUT','/trials/'+assigned.id,200,{version:changed.version,action:'end'});
  assert.equal((await analytics(venue.id)).plan.code,'free');
  assert.equal((await analytics(venue.id)).trial.status,'ended');
  await post(venue.id,429);
  await action('POST',trial,409);
  assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM business_posts WHERE business_id=$1',[first.id])).rows[0].n,21);

  // Start another confirmation window in this isolated test database.
  await db.pool.query("UPDATE admin_attempts SET window_no=window_no-1 WHERE kind IN ('confirm_ip','confirm_account')");
  await action('PUT','/trial-policy',200,{defaultDays:21,version:1});
  const timed=await action('POST',otherTrial,200);
  assert.equal(Math.round((Date.parse(timed.endsAt)-Date.parse(timed.startedAt))/86_400_000),21);
  await db.pool.query("UPDATE business_plan_assignments SET started_at=now()-interval '22 days',ends_at=now()-interval '1 minute' WHERE id=$1",[timed.id]);
  assert.equal((await analytics(other.id)).trial.status,'expired');
  assert.equal((await analytics(other.id)).plan.code,'free');
  await post(other.id,429);
  await action('POST',otherTrial,409);
});
