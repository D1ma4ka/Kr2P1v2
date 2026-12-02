import sharp from 'sharp';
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

test('business claim, employee invitation, transfer and revocation preserve the canonical venue',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const {a,b,position}=await fixtures(db.pool);
 const staff=await fixtures(db.pool,'staff');
 const password=randomBytes(24).toString('base64url');
 await db.pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1',[await hashPassword(password)]);
 const {rows:[venue,other]}=await db.pool.query(`INSERT INTO venues(name,type,city,source,status)
  VALUES('Бар Альфа','bar','Тестоград','Синтетика','verified'),
  ('Бар Бета','bar','Тестоград','Синтетика','verified') RETURNING id`);
 const key=randomBytes(32),factor=randomBytes(20),origin='http://127.0.0.1:53000';
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_BUSINESS_ORIGIN:origin,KRAPIVA_BUSINESS_TEST_PLANS:'1',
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
 const section=randomUUID();
 const offer={positionId:position,sectionId:section,ordinal:0,price:200,currency:'RUB',volumeMl:330,servingFormat:'Кран',available:true,hidden:false};
 const menu={expectedRevision:0,source:'Синтетика',sections:[{id:section,name:'<Краны>'}],items:[offer]};
 assert.equal((await req('PUT',base+'/menu',200,owner,menu)).json().revision,1);
 await req('PUT',base+'/menu',409,owner,menu);
 await req('POST',base+'/menu/publish',200,owner,{expectedRevision:1});
 const appMenu=(await req('GET','/v1/venues/'+venue.id+'/menu',200,'',undefined,bearer)).json();
 assert.equal(appMenu.menu.items[0].positionId,position);
 assert.match((await req('GET','/business/menu/'+venue.id,200)).body,/&lt;Краны&gt;/);
 const profile=(await req('GET',base+'/profile',200,owner)).json();
 await req('PUT',base+'/profile',200,owner,{version:profile.version,description:'Синтетическое описание',address:'Тестовая 1',
  website:'https://example.invalid/',openingHours:'12–22',latitude:55.5,longitude:37.5,socialLinks:{}});
 const androidVenue=(await req('GET','/v1/venues/'+venue.id,200,'',undefined,bearer)).json();
 assert.equal(androidVenue.openingHours,'12–22');
 assert.equal(androidVenue.latitude,55.5);
 const brewery=(await db.pool.query("SELECT id FROM breweries WHERE id=(SELECT r.brewery_id FROM beer_positions p JOIN beer_releases r ON p.release_id=r.id WHERE p.id=$1)",[position])).rows[0].id;
 const brewClaim=(await req('POST','/business/api/claims',201,owner,{...claim,kind:'brewery',organizationId:brewery})).json();
 await req('PUT','/admin/api/business/claims/'+brewClaim.id,200,admin,{...proof(),approve:true,organizationId:brewery,reason:'Проверка производителя'});
 const breweryPath='/business/api/organizations/brewery/'+brewery;
 assert.equal((await req('GET',breweryPath+'/assortment',200,owner)).json().items[0].id,position);
 const proposal=(await req('POST',breweryPath+'/assortment',200,owner,{requestId:randomUUID(),name:'Тестовая новинка',source:'Синтетика',packaging:'can'})).json();
 assert.equal(proposal.proposedData.breweryId,brewery);
 assert.equal(proposal.status,'pending');
 await req('POST',breweryPath+'/assortment/'+randomUUID()+'/correction',403,owner,{requestId:randomUUID(),field:'name',value:'Тест',comment:'Синтетика'});
 const correctionId=randomUUID();
 const description='Обновлённое описание производителя';
 await req('POST',breweryPath+'/assortment/'+position+'/correction',200,owner,{requestId:correctionId,field:'description',value:description,comment:'Синтетика'});
 assert.notEqual((await req('GET','/v1/positions/'+position,200,'',undefined,bearer)).json().description,description);
 await req('POST','/admin/api/work/corrections/'+correctionId,200,admin,{version:1,action:'accepted',reason:'Проверено'});
 assert.equal((await req('GET','/v1/positions/'+position,200,'',undefined,bearer)).json().description,description);
 const postId=randomUUID();
 const news={id:postId,kind:'news',title:'Тестовая новость',body:'Открываем зал для синтетической проверки',imageId:null,publish:true};
 await req('POST',base+'/publications',200,owner,news);
 await req('POST',base+'/publications',200,owner,news);
 await req('POST',base+'/publications',403,owner,{...news,id:randomUUID(),kind:'menu_update'});
 const feed='/v1/feed/activity?scope=subscriptions';
 const hasPost=(response:{json():{items:{publication?:{id:string}}[]}})=>response.json().items.some(row=>row.publication?.id===postId);
 assert.ok(hasPost(await req('GET',feed,200,'',undefined,bearer)));
 const inbox='/v1/me/organization-notifications';
 assert.ok((await req('GET',inbox,200,'',undefined,bearer)).json().items.some((item:{id:string})=>item.id===postId));
 await req('PUT',subscription+'/preferences',200,'',{news:false,events:true,updates:true},bearer);
 assert.ok(!(await req('GET',inbox,200,'',undefined,bearer)).json().items.some((item:{id:string})=>item.id===postId));
 const discussion='/v1/social/organization-publications/'+postId;
 await req('PUT',discussion+'/reaction',200,'',{kind:'like'},bearer);
 await req('PUT',discussion+'/comments/'+randomUUID(),200,'',{body:'Синтетический комментарий'},bearer);
 assert.equal((await req('GET',discussion,200,'',undefined,bearer)).json().likes,1);
 const reportId=randomUUID();
 await req('PUT','/v1/reports/'+reportId,200,'',{subjectType:'business_post',subjectId:postId,reason:'Синтетическая жалоба'},bearer);
 const report='/admin/api/work/reports/'+reportId;
 assert.equal((await req('GET',report,200,admin)).json().preview.title,news.title);
 await req('POST',report,200,admin,{...proof(),version:1,action:'hide',reason:'Синтетическое решение'});
 assert.ok(!hasPost(await req('GET',feed,200,'',undefined,bearer)));
 await req('GET',discussion,404,'',undefined,bearer);
 const eventId=randomUUID();
 const proposed=await req('POST',base+'/events',200,owner,{
  id:eventId,title:'Тестовая встреча',description:'Синтетическое мероприятие',imageId:null,organizer:'Тестовый организатор',
  address:'Тестовая улица 1',minimumAge:18,startsAt:new Date(time+86_400_000).toISOString(),endsAt:new Date(time+90_000_000).toISOString(),
 });
 assert.equal(proposed.json().state,'pending');
 const event=(await req('PUT','/admin/api/business/proposals/'+eventId,200,admin,{...proof(),approve:true,
  reason:'Проверено',campaignId:null})).json();
 assert.equal((await db.pool.query('SELECT published FROM discovery_events WHERE id=$1',[event.eventId])).rows[0].published,true);
 const reward=await req('POST',base+'/rewards',200,owner,{id:randomUUID(),title:'Тестовый постер',description:'За участие',
  kind:'poster',eventId:event.eventId});
 assert.equal(reward.json().specification.eligibility,'event_attendance');
 const itemId='synthetic_business_poster',campaignId=randomUUID();
 const art=(await sharp({create:{width:24,height:24,channels:4,background:'#7a8f50'}}).webp().toBuffer()).toString('base64');
 await req('PUT','/admin/api/work/pets/shop/'+itemId,200,admin,{...proof(),version:'',name:'Постер для участников',
  description:null,kind:'decor',category:'partner',rarity:'rare',price:null,slots:['shelf_slot_01'],enabled:true,availableFrom:null,
  availableUntil:null,eventId:event.eventId,partnerId:venue.id,art,rightsConfirmed:true});
 const dates=(await db.pool.query('SELECT starts_at,ends_at FROM discovery_events WHERE id=$1',[event.eventId])).rows[0];
 await req('POST','/admin/api/work/events/'+event.eventId+'/campaigns',200,admin,{...proof(),id:campaignId,partnerType:'venue',
  partnerId:venue.id,itemId,title:'Постер за участие',startsAt:dates.starts_at.toISOString(),endsAt:dates.ends_at.toISOString(),
  supply:2,reason:'Синтетический список участников'});
 const rewardUrl='/admin/api/business/proposals/'+reward.json().id;
 await req('PUT',rewardUrl,422,admin,{...proof(),approve:true,reason:'Проверено',campaignId:randomUUID()});
 assert.equal((await req('PUT',rewardUrl,200,admin,{...proof(),approve:true,reason:'Проверено',campaignId})).json().campaignId,campaignId);

 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format();
 const params='?from='+today+'&to='+today;
 await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1",[b.id]);
 await db.pool.query(`INSERT INTO checkins(user_id,position_id,venue_id,rating_quarters,body,visibility,occurred_at)
  VALUES($1,$2,$3,16,'Публичный обзор','public',now()),($1,$2,$3,4,'Приватная запись','private',now())`,[b.id,position,venue.id]);
 const cardUrl='/v1/venues/'+venue.id;
 await req('GET',cardUrl,401);
 assert.equal((await app.inject({method:'HEAD',url:cardUrl,headers:bearer})).statusCode,200);
 await req('GET','/v1/venues/'+randomUUID(),404,'',undefined,bearer);
 await req('GET','/v1/venues/'+other.id,200,'',undefined,bearer);
 await Promise.all([1,2].map(()=>req('GET',cardUrl,200,'',undefined,bearer)));
 await req('GET','/v1/breweries/'+brewery,200,'',undefined,bearer);
 const summary=(await req('GET',base+'/analytics'+params,200,owner)).json();
 assert.equal(summary.followers,1);
 assert.equal(summary.followerChange,1);
 assert.equal(summary.rating,4);
 assert.equal(summary.checkins,1);
 assert.equal(summary.views,3);
 assert.equal(summary.previousViews,null);
 assert.equal(summary.viewCoverage,today);
 assert.equal(summary.popular[0].name,'Synthetic position');
 const brewerySummary=(await req('GET',breweryPath+'/analytics'+params,200,owner)).json();
 assert.equal(brewerySummary.checkins,1);
 assert.equal(brewerySummary.reviews,1);
 assert.equal(brewerySummary.views,1);
 const yesterday=new Date(Date.parse(today+'T00:00:00Z')-86_400_000).toISOString().slice(0,10);
 const historical='?from='+yesterday+'&to='+yesterday;
 assert.equal((await req('GET',base+'/analytics'+historical,200,owner)).json().views,null);
 await db.pool.query("UPDATE business_card_view_epoch SET first_day=$1",[yesterday]);
 assert.equal((await req('GET',base+'/analytics'+historical,200,owner)).json().views,0);
 await db.pool.query("INSERT INTO business_card_view_days VALUES('venue',$1,$2,7)",[venue.id,yesterday]);
 assert.equal((await req('GET',base+'/analytics'+params,200,owner)).json().previousViews,7);
 const csv=await req('GET',base+'/analytics.csv'+params,200,owner);
 assert.match(csv.body,/Публичные записи;1;0/);
 assert.match(csv.body,/Просмотры карточки;3;7/);
 assert.doesNotMatch(csv.body,/example\.invalid|Приватная запись/);
 await req('GET',base+'/analytics?from=2026-02-31&to='+today,422,owner);
 await req('GET','/business/api/organizations/venue/'+other.id+'/analytics'+params,403,owner);
 // This scenario spans more privileged actions than one fifteen-minute budget.
 await db.pool.query("DELETE FROM admin_attempts WHERE kind IN ('confirm_account','confirm_ip')");
 time+=15*60_000;
 const plan={planCode:'isolated',version:0,name:'Синтетический',publications:false,analyticsExport:false,postsPerDay:1,pendingProposals:1,reason:'Стенд'};
 await req('PUT','/admin/api/business/plans',200,admin,{...proof(),...plan});
 const endsAt=new Date(time+86_400_000).toISOString();
 await req('PUT','/admin/api/business/venue/'+venue.id+'/plan',200,admin,{...proof(),planCode:plan.planCode,version:1,endsAt,reason:'Стенд'});
 await req('GET',base+'/analytics.csv'+params,403,owner);
 await req('POST',base+'/publications',403,owner,{...news,id:randomUUID()});
 assert.equal((await req('GET',base+'/analytics'+params,200,owner)).json().plan.code,'isolated');
 assert.ok((await req('GET','/admin/api/business/venue/'+venue.id+'/history',200,admin)).json().items.length);
 const invite=async(email:string,role:string)=> (await req('POST',base+'/invitations',200,owner,{email,role})).json().token;
 const managerToken=await invite('beta@example.invalid','manager');
 const editorToken=await invite('alphastaff@example.invalid','editor');
 await req('POST','/business/api/invitations/accept',404,editor,{token:managerToken});
 await req('POST','/business/api/invitations/accept',200,successor,{token:managerToken});
 await req('POST','/business/api/invitations/accept',404,successor,{token:managerToken});
 await req('POST','/business/api/invitations/accept',200,editor,{token:editorToken});
 await req('PUT',base+'/menu',200,editor,{...menu,expectedRevision:1,items:[{...offer,hidden:true}]});
 await req('POST',base+'/menu/publish',403,editor,{expectedRevision:2});
 await req('POST',base+'/menu/publish',200,successor,{expectedRevision:2});
 assert.equal((await req('GET','/v1/venues/'+venue.id+'/menu',200,'',undefined,bearer)).json().menu.items.length,0);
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
