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
 await db.pool.query("INSERT INTO barcode_mappings(position_id,gtin,source,status) VALUES($1,'04006381333931','Synthetic camera fixture','verified')",[f.position]);
 await request('GET','/v1/barcodes/lookup?code=4006381333931&kind=gtin');
 await request('GET','/v1/barcodes/lookup?code=4006381333931&kind=gtin&source=camera');
 await request('GET','/v1/barcodes/lookup?code=96385074&kind=gtin&source=camera');
 await request('GET','/v1/barcodes/lookup?code=4006381333932&kind=gtin&source=camera',422);
 await request('POST','/v1/pets/adopt',200,{definitionId:'starter_hop',name:'Тестовый питомец'});
 await request('POST','/v1/pets/visit',204,{view:'room'});
 await request('POST','/v1/pets/visit',204,{view:'wardrobe'});
 await db.pool.query(`INSERT INTO reports(reporter_id,subject_type,subject_id,reason,status)
  SELECT $1,'checkin',gen_random_uuid(),'Synthetic quota fixture','rejected' FROM generate_series(1,20)`,[f.a.id]);
 const throttled=await request('PUT','/v1/reports/'+randomUUID(),429,{subjectType:'checkin',subjectId:checkin,reason:'Synthetic throttled report'});
 assert.equal(throttled.json().error.code,'RATE_LIMITED');
 const analytics=(await request('GET','/admin/api/analytics/detail?period=30')).json();
 assert.ok(analytics.wau>0&&analytics.mau>=analytics.wau);
 assert.equal(analytics.reactions,1);
 assert.equal(analytics.retention[0].returned,1);
 assert.equal(analytics.funnel.engaged,1);
 assert.ok(analytics.chart.length>=2);
 assert.equal(analytics.returning,1);
 assert.equal(analytics.catalog.missingImages,1);
 assert.equal(analytics.catalog.canonical,1);
 assert.equal(analytics.catalog.verified,1);
 assert.equal(analytics.catalog.withBarcodes,1);
 assert.equal(analytics.catalog.barcodes,1);
 assert.equal(analytics.catalog.breweries,1);
 assert.equal(analytics.catalog.topStyles[0].value,1);
 assert.equal(analytics.catalog.topCountries[0].value,1);
 assert.equal((await request('GET','/admin/api/sections/catalog?quality=no_barcode')).json().items.length,0);
 assert.equal((await request('GET','/admin/api/sections/catalog?quality=no_image')).json().items[0].id,f.position);
 await request('GET','/admin/api/sections/catalog?quality=unrecognized',400);
 assert.equal(analytics.catalog.duplicateCandidates,0);
 assert.equal(analytics.accounts.erased,null);
 assert.equal(analytics.social.invitations,0);
 assert.equal(analytics.social.invited,0);
 assert.equal(analytics.moderation.meanHours,1);
 assert.equal(analytics.pets.active,1);
 assert.equal(analytics.pets.characters.length,5);
 assert.equal(analytics.measurements.section_catalog.events,1);
 assert.equal(analytics.measurements.search_found.events,1);
 assert.equal(analytics.measurements.search_empty.events,1);
 assert.equal(analytics.measurements.scanner_camera.events,2);
 assert.equal(analytics.measurements.scanner_found.events,1);
 assert.equal(analytics.measurements.scanner_unmatched.events,1);
 assert.equal(analytics.measurements.scanner_invalid.events,1);
 assert.equal(analytics.measurements.api_barcode.events,4);
 assert.equal(analytics.measurements.social_rate_limited.events,1);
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

test('individual switches pause new writes while preserving reads, deletions and safe replays',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const {a,b,position}=await fixtures(db.pool);
 const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url'),origin='http://127.0.0.1:53202';
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,
  KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
 t.after(async()=>{await app.close();await db.close();});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let clock=Date.now()-30_000;
 t.mock.method(Date,'now',()=>clock);
 const proof=()=>({password,code:factorCode(factor,Math.floor((clock+=30_000)/30_000))});
 let cookie='';
 async function send(method:'GET'|'POST'|'PUT'|'DELETE',url:string,status:number,body?:object,bearer=a.token) {
  const headers=url.startsWith('/admin/')?{origin,cookie}:{authorization:'Bearer '+bearer,'idempotency-key':randomUUID()};
  const response=await app.inject({url,method,headers,...(body?{payload:body}:{})});
  assert.equal(response.statusCode,status,response.body);
  if(status===503) assert.equal(response.json().error.code,'FEATURE_UNAVAILABLE');
  return response;
 }
 cookie=String((await send('POST','/admin/api/login',204,{login:'owner',...proof()})).headers['set-cookie']).split(';')[0]!;
 const brewery=(await db.pool.query('SELECT id,name FROM breweries LIMIT 1')).rows[0];
 await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1",[a.id]);
 const checkin=(await db.pool.query("INSERT INTO checkins(user_id,position_id,occurred_at,visibility) VALUES($1,$2,now(),'public') RETURNING id",
  [a.id,position])).rows[0].id;
 const comment='/v1/social/checkins/'+checkin+'/comments';
 const existingComment=comment+'/'+randomUUID();
 await send('PUT',existingComment,200,{body:'Первый комментарий'},b.token);
 const follow='/v1/organizations/brewery/'+brewery.id+'/subscription';
 await send('PUT',follow,200);
 const proposal={name:'Синтетическое предложение',breweryId:brewery.id,breweryName:brewery.name,source:'Тестовый источник',requestId:randomUUID()};
 const proposals='/v1/position-proposals';
 await send('POST',proposals,201,proposal);
 const correction='/v1/catalog-corrections/',correctionId=randomUUID();
 const suggested={targetType:'position',targetKey:position,field:'name',proposedValue:'Тестовое исправление'};
 await send('PUT',correction+correctionId,200,suggested);
 await send('POST','/v1/pets/adopt',200,{definitionId:'starter_hop',name:'Финик'});
 const itemId='settings_food';
 await db.pool.query(`INSERT INTO kra_item_definitions(id,name,kind,category,rarity,price,slots,render)
  VALUES($1,'Тестовое лакомство','food','food','common',0,'{}','{}')`,[itemId]);
 const purchase='/v1/pets/purchase',order={definitionId:itemId,requestId:randomUUID()};
 const owned=(await send('POST',purchase,200,order)).json().itemId;
 const client='/v1/client-settings';
 const configuration='/admin/api/settings';
 const core={social:true,pets:true,nearby:true,minimum:0,recommended:0};
 const actions={comments:false,organizationFollows:false,catalogSubmissions:false,shopSales:false,companionInvites:false};
 assert.equal((await send('GET',client,200)).json().tasteCompatibility,false);
 assert.equal((await send('GET',client,200)).json().homeWidgets,false);
 const change=(version:number,settings:object)=>send('POST',configuration,200,{version,settings,reason:'Синтетическая проверка',...proof()});
 await change(1,{...core,...actions,tasteCompatibility:true,homeWidgets:true});
 const config=(await send('GET',client,200)).json();
 for(const name of Object.keys(actions)) assert.equal(config[name],false);
 assert.equal(config.tasteCompatibility,true);
 assert.equal(config.homeWidgets,true);
 await send('GET','/v1/social/checkins/'+checkin,200,undefined,b.token);
 await send('PUT',existingComment,200,{body:'Первый комментарий'},b.token);
 await send('PUT',comment+'/'+randomUUID(),503,{body:'Второй комментарий'},b.token);
 await send('DELETE',existingComment,204,undefined,b.token);
 await send('PUT',follow,200);
 await send('PUT',follow,503,undefined,b.token);
 await send('DELETE',follow,200);
 await send('GET',follow,200,undefined,b.token);
 await send('POST',proposals,201,proposal);
 await send('POST',proposals,503,{...proposal,requestId:randomUUID()});
 await send('PUT',correction+correctionId,200,suggested);
 await send('PUT',correction+randomUUID(),503,{...suggested,proposedValue:'Следующее исправление'});
 assert.equal((await send('POST',purchase,200,order)).json().itemId,owned);
 await send('POST',purchase,503,{...order,requestId:randomUUID()});
 const lookup=async()=>(await send('GET','/v1/pets/catalog',200)).json().items.find((item:{id:string})=>item.id===itemId);
 assert.equal((await lookup()).forSale,false);
 const input={positionId:position,visibility:'public',body:'',ratingQuarters:null,occurredAt:new Date().toISOString()};
 await send('POST','/v1/checkins',201,input);
 await send('POST','/v1/checkins',503,{...input,companionIds:[b.id]});
 await change(2,{...core,recommended:10});
 const retained=(await send('GET',client,200)).json();
 assert.equal(retained.comments,false);
 assert.equal(retained.tasteCompatibility,true);
 assert.equal(retained.homeWidgets,true);
 await change(3,{undoTo:1});
 assert.equal((await send('GET',client,200)).json().tasteCompatibility,false);
 assert.equal((await lookup()).forSale,true);
 await send('PUT',follow,200,undefined,b.token);
 await send('PUT',comment+'/'+randomUUID(),200,{body:'Снова доступно'},b.token);
});
