import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {hashPassword} from '../src/identity/passwords.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('business claim, employee invitation, transfer and revocation preserve the canonical venue',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const {a,b}=await fixtures(db.pool);
 const staff=await fixtures(db.pool,'staff');
 const password=randomBytes(24).toString('base64url');
 await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1',[await hashPassword(password)]);
 const {rows:[venue,other]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
  VALUES('Бар Альфа','bar','Тестоград','Синтетика','verified'),
  ('Бар Бета','bar','Тестоград','Синтетика','verified') RETURNING id`);
 const key=randomBytes(32),factor=randomBytes(20),origin='http://127.0.0.1:53000';
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin,
  KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
 t.after(async()=>{await app.close();await db.close();});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let time=Date.now();
 t.mock.method(Date,'now',()=>time);
 const proof=()=>{time+=30_000;return {password,code:factorCode(factor,Math.floor(time/30_000))};};
 const req=async(method:'GET'|'POST'|'PUT'|'DELETE',url:string,status:number,cookie='',payload?:object,headers={})=>{
  const response=await app.inject({method,url,headers:{cookie,origin,...headers},...(payload?{payload}:{})});
  assert.equal(response.statusCode,status,`${method} ${url}: ${response.body}`);
  return response;
 };
 const getCookie=(r:{headers:Record<string,unknown>})=>String(r.headers['set-cookie']).split(';')[0]!;
 const login=async(identifier:string)=>getCookie(await req('POST','/business/api/login',204,'',{identifier,password}));
 const admin=getCookie(await req('POST','/admin/api/login',204,'',{login:'owner',...proof()}));
 const owner=await login('alpha@example.invalid'), successor=await login('beta@example.invalid');
 const editor=await login('alphastaff@example.invalid');
 const base='/business/api/organizations/venue/'+venue.id;
 const subscription='/v1/organizations/venue/'+venue.id+'/subscription';
 const bearer={authorization:'Bearer '+b.token};
 await req('PUT',subscription,200,'',{},bearer);
 await req('GET','/admin/api/session',401,owner);
 await req('GET','/business/api/organizations',401,'',undefined,{authorization:'Bearer '+a.token});
 await req('GET',subscription,401,'',undefined,{authorization:'Bearer '+owner.split('=')[1]});
 await req('POST','/business/api/login',403,'',{identifier:'alpha@example.invalid',password},{origin:'http://localhost:53000'});
 await req('GET',base+'/staff',403,owner);
 const claim={kind:'venue',organizationId:venue.id,name:'Бар Альфа',city:'Тестоград',contact:'alpha@example.invalid',evidence:'Синтетическое подтверждение'};
 await req('POST','/business/api/claims',409,owner,{...claim,organizationId:null});
 const {id}= (await req('POST','/business/api/claims',201,owner,claim)).json();
 await req('POST','/business/api/claims',409,owner,claim);
 assert.equal((await req('GET','/business/api/organizations',200,owner)).json().items.length,0);
 assert.equal((await req('GET','/admin/api/business/claims',200,admin)).json().items[0].id,id);
 await req('PUT','/admin/api/business/claims/'+id,200,admin,{...proof(),approve:true,organizationId:venue.id,reason:'Проверено на стенде'});
 assert.equal((await req('GET','/business/api/organizations',200,owner)).json().items[0].id,venue.id);
 await req('GET','/business/api/organizations/venue/'+other.id+'/staff',403,owner);
 const invite=async(email:string,role:string)=> (await req('POST',base+'/invitations',200,owner,{email,role})).json().token;
 const managerToken=await invite('beta@example.invalid','manager');
 const editorToken=await invite('alphastaff@example.invalid','editor');
 await req('POST','/business/api/invitations/accept',404,editor,{token:managerToken});
 await req('POST','/business/api/invitations/accept',200,successor,{token:managerToken});
 await req('POST','/business/api/invitations/accept',404,successor,{token:managerToken});
 await req('POST','/business/api/invitations/accept',200,editor,{token:editorToken});
 await req('POST',base+'/invitations',403,editor,{email:'betastaff@example.invalid',role:'manager'});
 await req('POST',base+'/transfer',409,owner,{recipientId:b.id,version:1});
 await req('PUT','/admin/api/organizations/venues/'+venue.id+'/review/people/'+b.id,200,admin,
  {...proof(),version:0,state:'confirmed',proposedRole:'owner',reason:'Проверка преемника'});
 await req('POST',base+'/transfer',204,owner,{recipientId:b.id,version:1});
 await req('PUT',base+'/transfer',409,editor,{accept:true});
 await req('PUT',base+'/transfer',204,successor,{accept:true});
 assert.equal((await req('GET',base+'/staff',200,successor)).json().items[0].userId,b.id);
 await req('PUT',base+'/staff/'+staff.a.id,403,owner,{version:1,role:null});
 await req('PUT',base+'/staff/'+staff.a.id,204,successor,{version:1,role:null});
 await req('GET',base+'/staff',403,editor);
 assert.equal((await req('GET',subscription,200,'',undefined,bearer)).json().followerCount,1);
 await req('PUT','/admin/api/organizations/venues/'+venue.id+'/review/people/'+b.id,200,admin,
  {...proof(),version:1,state:'revoked',proposedRole:'owner',reason:'Проверка отзыва'});
 await req('POST',base+'/invitations',403,successor,{email:'betastaff@example.invalid',role:'manager'});
 await req('POST','/business/api/logout',204,owner);
 await req('GET',base+'/staff',401,owner);
 const actions=(await db.pool.query('SELECT action FROM business_audit ORDER BY id')).rows.map(row=>row.action);
 assert.ok(actions.includes('ownership.transferred'));
 assert.ok(actions.includes('staff.revoked_by_platform'));
});
