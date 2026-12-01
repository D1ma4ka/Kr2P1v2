import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('profile invitation statistics count issued links and only confirmed new registrations',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const f=await fixtures(db.pool);
 const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url');
 const origin='http://127.0.0.1:53000', messages=new Map<string,string>();
 const mail={send:async(to:string,_subject:string,body:string)=>{messages.set(to,body);},
  close:async()=>undefined,verify:async()=>undefined};
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',
  KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool,undefined,mail);
 t.after(async()=>{await app.close();await db.close();});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 const admin=await app.inject({method:'POST',url:'/admin/api/login',headers:{origin},
  payload:{login:'owner',password,code:factorCode(factor,Math.floor(Date.now()/30_000))}});
 assert.equal(admin.statusCode,204);
 const cookie=String(admin.headers['set-cookie']).split(';')[0]!;
 const metrics=async(period='today')=>{
  const response=await app.inject({url:'/admin/api/analytics/detail?period='+period,headers:{cookie}});
  assert.equal(response.statusCode,200,response.body);
  const {invitations,invited}=response.json().social;
  return {invitations,invited};
 };
 assert.deepEqual(await metrics(),{invitations:0,invited:0});
 const issue=async(authorization?:string)=>app.inject({method:'POST',url:'/v1/me/profile-invitations',
  ...(authorization?{headers:{authorization}}:{})});
 assert.equal((await issue()).statusCode,401);
 const issued=await issue('Bearer '+f.a.token);
 assert.equal(issued.statusCode,201,issued.body);
 const id=issued.json().id;
 const profileInvitation={id,profileId:f.a.id};

 const signup=async(email:string,invitation?:{id:string;profileId:string})=>{
  const response=await app.inject({method:'POST',url:'/v1/auth/register',
   payload:{email,password,displayName:'Synthetic signup',adultConfirmed:true,
    ...(invitation?{profileInvitation:invitation}:{})}});
  assert.equal(response.statusCode,202,response.body);
 };
 const verify=async(email:string)=>{
  const code=messages.get(email)?.match(/Код подтверждения: (\d{6})/)?.[1];
  assert.ok(code);
  const response=await app.inject({method:'POST',url:'/v1/auth/verify-code',payload:{email,code}});
  assert.equal(response.statusCode,204,response.body);
 };
 const invited='invited@example.invalid';
 await signup(invited,profileInvitation);
 assert.deepEqual(await metrics(),{invitations:1,invited:0});
 await verify(invited);
 await signup(invited,profileInvitation);
 for(const [email,invitation] of [
  ['ordinary@example.invalid',undefined],
  ['forged@example.invalid',{id:randomUUID(),profileId:f.a.id}],
  ['wrong-profile@example.invalid',{id,profileId:f.b.id}],
 ] as const) {
  await signup(email,invitation);
  await verify(email);
 }
 await db.pool.query("UPDATE users SET status='suspended' WHERE id=$1",[f.a.id]);
 await signup('former-inviter@example.invalid',profileInvitation);
 await verify('former-inviter@example.invalid');
 assert.deepEqual(await metrics(),{invitations:1,invited:1});
 assert.deepEqual(await metrics('yesterday'),{invitations:null,invited:null});
});
