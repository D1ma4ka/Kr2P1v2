import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import sharp from 'sharp';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {hashPassword} from '../src/identity/passwords.js';
import {MediaService} from '../src/media/service.js';
import {FileStorage} from '../src/media/storage.js';
import {eraseDueAccounts} from '../src/operations/erase-accounts.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('business uploads are private and scoped; deletion preserves the public organization and menu',async t=>{
 const db=await testDatabase();
 const directory=await mkdtemp(join(tmpdir(),'krapiva-business-media-'));
 const storage=new FileStorage(directory);
 await storage.initialize();
 await migrate(db.pool);
 const {a,b,position}=await fixtures(db.pool);
 const password=randomBytes(24).toString('base64url');
 await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1',[await hashPassword(password)]);
 const {rows:[venue,other]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
  VALUES('Бар с документом','bar','Тестоград','Синтетика','verified'),('Бар Бета','bar','Тестоград','Синтетика','verified') RETURNING id`);
 const key=randomBytes(32),factor=randomBytes(20),origin='https://business.example.invalid';
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin,KRAPIVA_ADMIN_ORIGIN:origin,
  KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool,new MediaService(db.pool,storage));
 t.after(async()=>{await app.close();await db.close();await rm(directory,{force:true,recursive:true});});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let time=Date.now();
 t.mock.method(Date,'now',()=>time);
 const proof=()=>{time+=30_000;return {password,code:factorCode(factor,Math.floor(time/30_000))};};
 const req=async(method:'GET'|'POST'|'PUT'|'DELETE',url:string,status:number,extra:{
  cookie?:string;body?:object|Buffer;headers?:Record<string,string>
 }={})=>{
  const response=await app.inject({method,url,headers:{cookie:extra.cookie??'',origin,...extra.headers},...(extra.body?{payload:extra.body}:{})});
  assert.equal(response.statusCode,status,`${method} ${url}: ${response.body}`);
  return response;
 };
 const getCookie=(r:{headers:Record<string,unknown>})=>String(r.headers['set-cookie']).split(';')[0]!;
 const admin=getCookie(await req('POST','/admin/api/login',204,{body:{login:'owner',...proof()}}));
 const aLogin=await req('POST','/business/api/login',204,{body:{identifier:'alpha@example.invalid',password}});
 assert.match(String(aLogin.headers['set-cookie']),/^__Host-KraPivaBusiness=.*; Path=\/; .*HttpOnly; SameSite=Strict; Secure$/);
 const owner=getCookie(aLogin);
 const another=getCookie(await req('POST','/business/api/login',204,{body:{identifier:'beta@example.invalid',password}}));
 const png=await sharp({create:{width:24,height:22,channels:3,background:'#57a56f'}}).png().toBuffer();
 const upload='/business/api/claim-evidence';
 await req('POST',upload,415,{cookie:owner,body:Buffer.from('Синтетика'),headers:{'content-type':'application/pdf'}});
 await req('POST',upload,422,{cookie:owner,body:Buffer.from('Повреждённое изображение'),headers:{'content-type':'image/png'}});
 const image=(await req('POST',upload,201,{cookie:owner,body:png,headers:{'content-type':'image/png'}})).json();
 const claim={kind:'venue',organizationId:venue.id,name:'Тест',city:'Тестоград',contact:'alpha@example.invalid',
  evidence:"Письмо O’Connor, обозначение <Север>",evidenceImageId:image.id};
 await req('POST','/business/api/claims',404,{cookie:another,body:claim});
 const {id}=(await req('POST','/business/api/claims',201,{cookie:owner,body:claim})).json();
 const adminImage='/admin/api/business/claims/'+id+'/evidence';
 await req('GET',adminImage,401,{cookie:owner});
 const attachment=await req('GET',adminImage,200,{cookie:admin});
 assert.equal(attachment.headers['content-type'],'image/jpeg');
 assert.equal(attachment.headers['cache-control'],'no-store');
 assert.equal((await sharp(attachment.rawPayload).metadata()).format,'jpeg');
 const bearer={authorization:'Bearer '+b.token};
 await req('GET','/v1/media/'+image.id,404,{headers:bearer});
 await req('GET','/business',200).then(response=>assert.match(String(response.headers['content-security-policy']),/script-src 'self'/));
 const subscription='/v1/organizations/venue/'+venue.id+'/subscription';
 await req('PUT',subscription,200,{headers:bearer});
 await req('PUT','/admin/api/business/claims/'+id,200,{cookie:admin,body:{...proof(),approve:true,organizationId:venue.id,reason:'Стенд'}});
 const base='/business/api/organizations/venue/'+venue.id;
 const gallery=(await req('POST',base+'/images/gallery',201,{cookie:owner,body:png,headers:{'content-type':'image/png'}})).json();
 await req('GET',base+'/images/'+gallery.id,200,{cookie:owner});
 await req('GET','/business/api/organizations/venue/'+other.id+'/images/'+gallery.id,403,{cookie:owner});
 const section=randomUUID();
 const draft={expectedRevision:0,source:'Синтетика',sections:[{id:section,name:'Полка'}],
  items:[{positionId:position,sectionId:section,ordinal:0,price:null,currency:null,volumeMl:330,servingFormat:null,available:true}]};
 const writes=await Promise.all([1,2].map(()=>app.inject({method:'PUT',url:base+'/menu',headers:{origin,cookie:owner},payload:draft})));
 assert.deepEqual(writes.map(r=>r.statusCode).sort(),[200,409]);
 await req('POST',base+'/menu/publish',200,{cookie:owner,body:{expectedRevision:1}});
 assert.equal((await req('GET','/business/menu/'+venue.id+'/qr',200)).headers['content-type'],'image/png');
 await req('POST','/v1/me/deletion-request',202,{headers:{authorization:'Bearer '+a.token},body:{password,confirmed:true}});
 await req('GET',base+'/profile',401,{cookie:owner});
 assert.equal((await req('GET',subscription,200,{headers:bearer})).json().followerCount,1);
 await db.pool.query("UPDATE account_deletion_requests SET requested_at=now()-interval '31 days',erase_after=now()-interval '1 second' WHERE user_id=$1",[a.id]);
 const erased=await eraseDueAccounts(db.pool,storage,1);
 assert.equal(erased.accounts,1);
 await req('GET',adminImage,404,{cookie:admin});
 await req('GET','/v1/media/'+gallery.id,200,{headers:bearer});
 await req('GET','/business/menu/'+venue.id,200);
 assert.equal((await db.pool.query("SELECT action FROM business_audit WHERE action='staff.account_closed'")).rowCount,1);
});
