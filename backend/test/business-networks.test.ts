import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {hashPassword} from '../src/identity/passwords.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('Networks preserve branch consent, scope derived roles and support safe multi-branch operations',async t=>{
  const db=await testDatabase();
  const origin='https://business.example.invalid',key=randomBytes(32),factor=randomBytes(20);
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin,
    KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
  t.after(async()=>{await app.close();await db.close();});
  await migrate(db.pool);
  const {a,b,position}=await fixtures(db.pool);
  const {a:employee,b:outsider}=await fixtures(db.pool,'network');
  const password=randomBytes(24).toString('base64url');
  await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1',[await hashPassword(password)]);
  await db.pool.query("UPDATE users SET handle='branch_employee' WHERE id=$1",[employee.id]);
  const {rows:[first,second,other]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
    VALUES('Север','bar','Тестоград','Синтетика','verified'),('Юг','bar','Тестоград','Синтетика','verified'),
      ('Отдельное заведение','bar','Другой город','Синтетика','verified') RETURNING id`);
  const {rows:[firstB,secondB,otherB]}=await db.pool.query(`INSERT INTO business_verification_reviews(venue_id,state,source,note)
    SELECT id,'verified','Синтетика','Тест сети' FROM unnest($1::uuid[]) id RETURNING id`,[[first.id,second.id,other.id]]);
  await db.pool.query(`INSERT INTO business_members(business_id,user_id,role)
    VALUES($1,$2,'owner'),($3,$4,'owner'),($5,$6,'owner'),($5,$7,'editor')`,
  [firstB.id,a.id,secondB.id,b.id,otherB.id,outsider.id,employee.id]);
  const login=async(identifier:string)=>{
    const r=await app.inject({url:'/business/api/login',method:'POST',headers:{origin},payload:{identifier,password}});
    assert.equal(r.statusCode,204,r.body);
    return {origin,cookie:String(r.headers['set-cookie']).split(';')[0]!};
  };
  const owners=await Promise.all(['alpha','beta','alphanetwork','betanetwork'].map(name=>login(name+'@example.invalid')));
  const [owner,secondOwner,staff,foreign]=owners as [typeof owners[number],typeof owners[number],typeof owners[number],typeof owners[number]];
  const base='/business/api',root=base+'/networks',id=randomUUID(),net=root+'/'+id;
  const branch=(key:string)=>base+'/organizations/venue/'+key;
  const call=async(method:'GET'|'POST'|'PUT'|'DELETE',url:string,code:number,headers=owner,payload?:object)=>{
    const result=await app.inject({method,url,headers,...(payload?{payload}:{})});
    assert.equal(result.statusCode,code,method+' '+url+' '+result.body);
    return result;
  };
  await call('GET',root,503);
  await db.pool.query('UPDATE platform_settings SET business_networks=true');
  await call('POST',root,200,owner,{id,name:'Сеть Север–Юг',description:'Два филиала'});
  await call('GET','/business/network/'+id,404,{origin,cookie:''});
  for(const key of [first.id,second.id]) await call('POST',net+'/branches',200,owner,{venueId:key});
  await call('GET',branch(second.id)+'/menu',403);
  const approval={version:1,decision:'approve',allowManagement:true};
  await call('PUT',branch(second.id)+'/network-requests/'+id,403,owner,approval);
  await call('PUT',branch(first.id)+'/network-requests/'+id,200,owner,approval);
  await call('PUT',branch(second.id)+'/network-requests/'+id,200,secondOwner,approval);
  await call('GET',branch(second.id)+'/menu',200,owner);
  await call('GET',net,403,secondOwner);
  await call('GET',net,403,staff);
  assert.match((await call('GET','/business/network/'+id,200,{origin,cookie:''})).body,/Сеть Север–Юг/);
  const stats=(await call('GET',net+'/analytics',200)).json();
  assert.equal(stats.items.length,2);
  assert.ok(stats.items.every((item:{id:string})=>item.id!==other.id));
  await call('PUT',net+'/members',200,owner,{handle:'branch_employee',role:'manager'});
  const orgs=(await call('GET',base+'/organizations',200,staff)).json().items;
  assert.equal(orgs.length,3);
  assert.equal(orgs.find((row:{id:string})=>row.id===first.id).role,'manager');
  assert.equal(orgs.find((row:{id:string})=>row.id===other.id).role,'editor');
  await call('GET',branch(first.id)+'/menu',403,foreign);
  await call('GET',branch(first.id)+'/network-requests',403,staff);

  const section=randomUUID();
  await call('PUT',branch(first.id)+'/menu',200,owner,{expectedRevision:0,source:'Тест',
    sections:[{id:section,name:'Разливное'}],items:[{positionId:position,sectionId:section,ordinal:0,
      available:true,price:255,currency:'RUB',volumeMl:330,servingFormat:null}]});
  const template=(await call('POST',net+'/templates',200,staff,{sourceVenueId:first.id,name:'Основное меню'})).json().id;
  await call('POST',net+'/menu-copy',403,staff,{sourceVenueId:null,templateId:template,
    targets:[{id:other.id,revision:0}],confirmed:true});
  await call('POST',net+'/menu-copy',200,staff,{sourceVenueId:null,templateId:template,
    targets:[{id:second.id,revision:0}],confirmed:true});
  const secondDraft=(await call('GET',branch(second.id)+'/menu',200,secondOwner)).json();
  assert.equal(secondDraft.draft.items[0].positionId,position);
  assert.equal(secondDraft.published,null);
  await call('POST',net+'/availability',200,staff,{targets:[{id:first.id,revision:1},{id:second.id,revision:1}],
    positionIds:[position],available:false});
  assert.equal((await call('GET',branch(first.id)+'/menu',200)).json().draft.items[0].available,false);
  const publish={id:randomUUID(),venueIds:[first.id,second.id],title:'Новости сети',body:'Синтетическая публикация',publish:false};
  const drafted=(await call('POST',net+'/publications',200,staff,publish)).json().items;
  assert.equal(drafted.length,2);
  assert.deepEqual((await call('POST',net+'/publications',200,staff,publish)).json().items,drafted);
  await call('PUT',net+'/members',200,owner,{handle:'branch_employee',role:null});
  await call('GET',branch(first.id)+'/menu',403,staff);
  assert.equal((await call('GET',base+'/organizations',200,staff)).json().items.length,1);
  await call('PUT',branch(second.id)+'/network-requests/'+id,200,secondOwner,{version:2,decision:'remove',allowManagement:false});
  await call('GET',branch(second.id)+'/menu',403,owner);
  assert.equal((await call('GET',net+'/analytics',200)).json().items.length,1);
  await call('DELETE',net+'/branches/'+first.id,200,owner,{version:2});
  await call('GET','/business/network/'+id,404,{origin,cookie:''});
  await bootstrapAdmin(db.pool,key,'network-owner',password,factor);
  const time=Math.floor(Date.now()/30_000);
  const adminLogin=await call('POST','/admin/api/login',204,{origin,cookie:''},
    {login:'network-owner',password,code:factorCode(factor,time-1)});
  const admin={origin,cookie:String(adminLogin.headers['set-cookie']).split(';')[0]!};
  const records=(await call('GET','/admin/api/business/networks',200,admin)).json().items;
  assert.equal(records[0].branches,0);
  const update=(await call('PUT','/admin/api/business/networks/'+id,200,admin,
    {active:false,tier:'network_preview',version:records[0].version,reason:'Синтетическая проверка',password,code:factorCode(factor,time)})).json();
  assert.equal(update.active,false);
  assert.equal(update.tier,'network_preview');
  assert.equal((await call('GET',root,200)).json().items.length,0);
});
