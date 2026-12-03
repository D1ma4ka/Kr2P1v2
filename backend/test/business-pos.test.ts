import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {hashPassword} from '../src/identity/passwords.js';
import {openPosCredentials,sealPosCredentials} from '../src/business/pos-credentials.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('Future POS credentials can only be opened within their integration scope',()=>{
  const key=randomBytes(32),value={token:'synthetic-secret'};
  const envelope=sealPosCredentials(key,'fixture-organization','future-pos',value);
  assert.ok(!envelope.includes(Buffer.from(value.token)));
  assert.deepEqual(openPosCredentials(key,'fixture-organization','future-pos',envelope),value);
  assert.throws(()=>openPosCredentials(key,'different-organization','future-pos',envelope));
  assert.throws(()=>openPosCredentials(key,'fixture-organization','different-pos',envelope));
  const tampered=Buffer.from(envelope);
  tampered[30]!^=1;
  assert.throws(()=>openPosCredentials(key,'fixture-organization','future-pos',tampered));
});

test('POS preview scopes mappings, detects stale drafts and synchronizes without duplicate positions',async t=>{
  const db=await testDatabase();
  const origin='https://business.example.invalid';
  const config=readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin});
  const mail={send:async()=>undefined,close:()=>undefined};
  const app=buildApp(config,db.pool,undefined,mail);
  const production=buildApp({...config,environment:'production'},db.pool,undefined,mail);
  t.after(async()=>{await app.close();await production.close();await db.close();});
  await migrate(db.pool);
  const {a,position}=await fixtures(db.pool);
  const {position:alternative}=await fixtures(db.pool,'pos');
  const password=randomBytes(24).toString('base64url');
  await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1',[await hashPassword(password)]);
  const {rows:[venue,other]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
    VALUES('Кассовый тест','bar','Тестоград','Синтетика','verified'),('Чужая организация','bar','Тестоград','Синтетика','verified') RETURNING id`);
  const {rows:[business]}=await db.pool.query(`INSERT INTO business_verification_reviews(venue_id,state,source,note)
    VALUES($1,'verified','Синтетика','Проверка POS') RETURNING id`,[venue.id]);
  await db.pool.query("INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,'owner')",[business.id,a.id]);
  const login=async(identifier:string)=>{
    const response=await app.inject({method:'POST',url:'/business/api/login',headers:{origin},payload:{identifier,password}});
    assert.equal(response.statusCode,204,response.body);
    return {origin,cookie:String(response.headers['set-cookie']).split(';')[0]!};
  };
  const [owner,otherUser]=await Promise.all([login('alpha@example.invalid'),login('beta@example.invalid')]);
  const root='/business/api/organizations/venue/'+venue.id,pos='/pos';
  const call=async(method:'GET'|'POST'|'PUT',suffix:string,code:number,payload?:object,headers=owner)=>{
    const r=await app.inject({method,url:root+suffix,headers,...(payload?{payload}:{})});
    assert.equal(r.statusCode,code,r.body);
    return r;
  };
  await call('GET',pos,503);
  await db.pool.query('UPDATE platform_settings SET business_pos=true');
  await call('GET',pos,403,undefined,otherUser);
  await call('POST',pos,403,{provider:'file'});
  await call('POST',pos,400,{provider:'iiko'});
  const offline=await production.inject({method:'POST',url:root+pos,headers:owner,payload:{provider:'fixture'}});
  assert.equal(offline.statusCode,404);
  const {id}=(await call('POST',pos,200,{provider:'fixture'})).json();
  const path=pos+'/'+id;
  const firstPreview={mode:'assortment',scenario:'baseline'};
  const start=(await call('POST',path+'/preview',200,firstPreview)).json();
  assert.equal(start.state,'conflict');
  assert.equal(start.details.items.length,2);
  assert.equal((await app.inject({url:'/business/api/organizations/venue/'+other.id+path,headers:owner})).statusCode,403);
  await call('PUT',path+'/mapping',200,{externalId:'fixture-a',positionId:position});
  await call('PUT',path+'/mapping',409,{externalId:'fixture-b',positionId:position});
  await call('PUT',path+'/mapping',200,{externalId:'fixture-b',positionId:alternative});
  const ready=(await call('POST',path+'/runs/'+start.id+'/retry',200)).json();
  assert.equal(ready.state,'prepared');
  await call('PUT','/menu',200,{expectedRevision:0,source:'Редактирование',sections:[],items:[]});
  const apply=(run:{id:string;checksum:string},code=200)=>call('POST',path+'/runs/'+run.id+'/apply',code,{checksum:run.checksum,confirmed:true});
  await apply(ready,409);
  const refreshed=(await call('POST',path+'/runs/'+ready.id+'/retry',200)).json();
  const applied=(await apply(refreshed)).json();
  assert.equal(applied.appliedRevision,2);
  assert.deepEqual((await apply(refreshed)).json(),applied);
  const repeated=(await call('POST',path+'/preview',200,firstPreview)).json();
  assert.ok(repeated.details.items.every((entry:{action:string})=>entry.action==='unchanged'));
  assert.equal((await apply(repeated)).json().appliedRevision,2);

  const changed=(await call('POST',path+'/preview',200,{mode:'availability',scenario:'stock-change'})).json();
  await apply(changed);
  const edited=(await call('GET','/menu',200)).json();
  assert.equal(edited.published,null);
  assert.equal(edited.draft.items.length,2);
  assert.equal(edited.draft.items.find((item:{positionId:string})=>item.positionId===position).available,false);
  const {item}= (await call('GET',path,200)).json();
  await call('PUT',path,200,{version:item.version,enabled:false});
  await call('POST',path+'/preview',409,firstPreview);

  await db.pool.query(`INSERT INTO business_plan_assignments(business_id,plan_code,plan_version,ends_at,assignment_kind)
    VALUES($1,'trial',1,now()+interval '30 days','trial')`,[business.id]);
  const file=(await call('POST',pos,200,{provider:'file'})).json();
  const fileRoot=pos+'/'+file.id;
  await call('PUT',fileRoot+'/mapping',200,{externalId:'accounting-a',positionId:position});
  const csv='Внешний ID;Категория;Наличие;Действие;Цена;Валюта;Объём, мл\naccounting-a;Разливное;Да;Оставить;300,50;RUB;330';
  const filePreview=(await call('POST',fileRoot+'/preview',200,{mode:'assortment',
    upload:{format:'csv',file:Buffer.from(csv).toString('base64')}})).json();
  assert.equal(filePreview.state,'prepared');
  await call('POST',fileRoot+'/runs/'+filePreview.id+'/apply',200,{checksum:filePreview.checksum,confirmed:true});
  assert.equal((await call('GET','/menu',200)).json().draft.items.find((item:{positionId:string})=>item.positionId===position).price,300.50);
  await db.pool.query("UPDATE business_plan_assignments SET ended_at=now() WHERE business_id=$1",[business.id]);
  await call('POST',fileRoot+'/preview',403,{mode:'assortment',upload:{format:'csv',file:Buffer.from(csv).toString('base64')}});
});
