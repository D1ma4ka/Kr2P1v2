import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('platform settings rollback, minimum versions, announcements and aggregate activity use real data',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const f=await fixtures(db.pool);
 const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url'),origin='http://127.0.0.1:53000';
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
 t.after(async()=>{await app.close();await db.close();});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const code=()=>factorCode(factor,Math.floor(now/30_000));
 const proof=()=>{now+=30_000;return {password,code:code()};};
 let cookie='';
 const request=async(method:'GET'|'POST'|'PUT',url:string,status=200,body?:object,mobileVersion?:number)=>{
  const response=await app.inject({url,method,headers:url.startsWith('/v1/')?{
   authorization:'Bearer '+f.a.token,...(mobileVersion!==undefined?{'x-krapiva-version-code':String(mobileVersion)}:{}),
  }:{origin,cookie},...(body?{payload:body}:{})});
  assert.equal(response.statusCode,status,response.body);
  return response;
 };
 cookie=String((await request('POST','/admin/api/login',204,{login:'owner',password,code:code()})).headers['set-cookie']).split(';')[0]!;

 await db.pool.query(`UPDATE users SET created_at=now()-interval '10 days',email_verified_at=now()-interval '10 days' WHERE id=$1`,[f.a.id]);
 const checkin=(await db.pool.query(`INSERT INTO checkins(user_id,position_id,occurred_at,created_at)
  VALUES($1,$2,now()-interval '9 days',now()-interval '9 days') RETURNING id`,[f.a.id,f.position])).rows[0].id;
 await db.pool.query("INSERT INTO reactions(actor_user_id,checkin_id,type) VALUES($1,$2,'toast')",[f.b.id,checkin]);
 await db.pool.query(`INSERT INTO reports(reporter_id,subject_type,subject_id,reason,status,created_at,resolved_at)
  VALUES($1,'checkin',$2,'Synthetic aggregate','resolved',now()-interval '2 hours',now()-interval '1 hour')`,[f.b.id,checkin]);
 await request('POST','/v1/me/activity',204,{section:'catalog'});
 await request('POST','/v1/me/activity',400,{section:'catalog',query:'Must not be recorded'});
 await request('GET','/v1/positions?q=Synthetic');
 await request('GET','/v1/positions?q=nowhere');
 await request('GET','/v1/barcodes/lookup?code=4006381333931&kind=gtin');
 await request('GET','/v1/barcodes/lookup?code=4006381333931&kind=gtin&source=camera');
 await request('POST','/v1/pets/adopt',200,{definitionId:'starter_hop',name:'Тестовый питомец'});
 await request('POST','/v1/pets/visit',204,{view:'room'});
 await request('POST','/v1/pets/visit',204,{view:'wardrobe'});
 const analytics=(await request('GET','/admin/api/analytics/detail?period=30')).json();
 assert.ok(analytics.wau>0&&analytics.mau>=analytics.wau);
 assert.equal(analytics.reactions,1);
 assert.equal(analytics.retention[0].returned,1);
 assert.equal(analytics.funnel.engaged,1);
 assert.ok(analytics.chart.length>=2);
 assert.equal(analytics.returning,1);
 assert.equal(analytics.catalog.missingImages,1);
 assert.equal(analytics.catalog.duplicateCandidates,0);
 assert.equal(analytics.accounts.erased,null);
 assert.equal(analytics.social.invited,null);
 assert.equal(analytics.moderation.meanHours,1);
 assert.equal(analytics.pets.active,1);
 assert.equal(analytics.pets.characters.length,5);
 assert.equal(analytics.measurements.section_catalog.events,1);
 assert.equal(analytics.measurements.search_found.events,1);
 assert.equal(analytics.measurements.search_empty.events,1);
 assert.equal(analytics.measurements.scanner_camera.events,1);
 assert.equal(analytics.measurements.api_barcode.events,2);
 const diagnostic=(await request('GET','/admin/api/status')).json();
 assert.match(diagnostic.serverVersion,/^[0-9]+\.[0-9]+\.[0-9]+$/);
 assert.deepEqual(diagnostic.diagnostics,{job:null,errors:[]});

 const settings='/admin/api/settings';
 const change={social:false,pets:false,nearby:true,minimum:4,recommended:6};
 await request('POST',settings,200,{...proof(),version:1,reason:'Проверка настроек',settings:change});
 const clientBuilds=(await request('GET','/v1/client-settings')).json();
 assert.equal(clientBuilds.minimum,4);
 assert.equal(clientBuilds.recommended,6);
 assert.equal((await request('GET','/v1/me',426,undefined,3)).json().error.code,'CLIENT_UPDATE_REQUIRED');
 await request('GET','/v1/me',200,undefined,4);
 assert.equal((await request('GET','/v1/pets/catalog',503,undefined,4)).json().error.code,'FEATURE_UNAVAILABLE');
 await request('POST',settings,409,{...proof(),version:1,reason:'Устаревшие настройки',settings:change});
 await request('POST',settings,200,{...proof(),version:2,reason:'Откат настроек',settings:{undoTo:1}});
 assert.equal((await request('GET','/v1/client-settings')).json().version,3);
 await request('GET','/v1/pets/catalog');

 const announce='/admin/api/announcements/'+randomUUID();
 const list='/v1/me/platform-announcements';
 const settingsMobile='/v1/me/platform-announcement-preference';
 const item={title:'Тестовое объявление',body:'Сообщение для синтетического аккаунта',startsAt:new Date(now-30_000_000).toISOString(),
  endsAt:null,required:false,state:'published',audience:'all',version:0};
 const history=async()=>(await request('GET',announce+'/history')).json().items;
 assert.equal((await request('PUT',announce,200,{...proof(),...item,kind:'maintenance'})).json().kind,'maintenance');
 assert.deepEqual((await request('GET',list)).json().items,[]);
 assert.equal((await history())[0].count,null);
 await request('PUT',settingsMobile,200,{enabled:true});
 assert.equal((await request('GET',list)).json().items[0].title,item.title);
 assert.equal((await request('GET',list)).json().items[0].title,item.title);
 assert.equal((await history())[0].count,1);
 assert.equal((await request('PUT',announce,200,{...proof(),...item,version:1,state:'cancelled'})).json().kind,'maintenance');
 assert.deepEqual((await request('GET',list)).json().items,[]);
 assert.deepEqual((await history()).map((entry:{state:string;count:number|null})=>[entry.state,entry.count]),[
  ['cancelled',null],['published',1],
 ]);
 await request('PUT','/admin/api/announcements/'+randomUUID(),200,{...proof(),...item,required:true});
 await request('PUT',settingsMobile,200,{enabled:false});
 assert.equal((await request('GET',list)).json().items.length,1);
});
