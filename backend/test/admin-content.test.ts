import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';
import {MediaService} from '../src/media/service.js';
import {FileStorage} from '../src/media/storage.js';

test('admin event, badge, fitted artwork, shop price and wallet use the shared app data',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const f=await fixtures(db.pool);
 const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url'),origin='http://127.0.0.1:53000';
 const directory=await mkdtemp(join(tmpdir(),'admin-content-'));
 const storage=new FileStorage(directory);
 await storage.initialize();
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool,
  new MediaService(db.pool,storage));
 t.after(async()=>{await app.close();await db.close();await rm(directory,{force:true,recursive:true});});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let clock=Date.now();
 t.mock.method(Date,'now',()=>clock);
 const proof=()=>({password,code:factorCode(factor,Math.floor(clock/30_000))});
 const next=()=>{clock+=30_000;return proof();};
 let cookie='';
 const request=async(method:'GET'|'POST'|'PUT',url:string,status=200,body?:object,mobile=false)=>{
  const response=await app.inject({url:mobile?url:'/admin/api'+url,method,
   headers:mobile?{authorization:'Bearer '+f.a.token}:{origin,cookie},...(body?{payload:body}:{})});
  assert.equal(response.statusCode,status,response.body);
  return response;
 };
 cookie=String((await request('POST','/login',204,{login:'owner',...proof()})).headers['set-cookie']).split(';')[0]!;
 const venueId=randomUUID(),eventId=randomUUID(),badgeId=randomUUID();
 await db.pool.query("INSERT INTO venues(id,name,type,city,source,status) VALUES($1,'Тестовый бар','bar','Тестоград','Синтетика','verified')",[venueId]);
 const startsAt=new Date(Date.now()+3600_000).toISOString(),endsAt=new Date(Date.now()+7200_000).toISOString();
 const event={version:0,venueId,startsAt,endsAt,title:'Тестовое мероприятие',description:'Синтетический стенд',organizer:'Тестовая команда',
  source:'Проверка',adminState:'published'};
 await request('PUT','/work/events/'+eventId,200,event);
 const venueEvents=async()=>(await request('GET','/v1/venues/'+venueId+'/events',200,undefined,true)).json().items;
 assert.equal((await venueEvents())[0].id,eventId);
 await request('PUT','/work/badges/'+badgeId,200,{version:0,venueId,eventId,startsAt,endsAt,
  title:'Тестовая медаль',description:'За подтверждённое участие',active:true});
 assert.deepEqual((await venueEvents())[0].badgeTitles,['Тестовая медаль']);
 await request('PUT','/work/events/'+eventId,403,{...event,version:1,adminState:'cancelled'});
 await request('PUT','/work/events/'+eventId,200,{...event,version:1,adminState:'cancelled',...next()});
 assert.deepEqual(await venueEvents(),[]);
 const art=(await sharp({create:{width:24,height:24,channels:4,background:'#7A8F50'}}).webp().toBuffer()).toString('base64');
 const item={version:'',name:'Тестовая одежда',description:null,kind:'wear',category:'wear',rarity:'common',price:15,
  slots:['head'],enabled:true,availableFrom:null,availableUntil:null,partnerId:null};
 const itemPath='/work/pets/shop/test_admin_headwear';
 await request('PUT',itemPath,422,{...item,...next(),art,rightsConfirmed:true});
 const fits=Object.fromEntries(['hop','cap','bottle','nettle','tap'].map(name=>['starter_'+name,[{
  anchor:'head',render:{displayWidth:100,originX:.5,originY:.5,scale:1,dx:0,dy:0,rotation:0},
 }]]));
 const added=(await request('PUT',itemPath,200,{...item,...next(),art,rightsConfirmed:true,fits})).json();
 const catalog=async()=>(await request('GET','/v1/pets/catalog',200,undefined,true)).json().items.filter((item:{id:string})=>item.id===added.id);
 assert.equal((await catalog())[0].price,15);
 assert.equal((await catalog())[0].forSale,true);
 await request('PUT',itemPath,200,{...item,...next(),version:added.version,price:19});
 assert.equal((await catalog())[0].price,19);
 const brewery=(await db.pool.query('SELECT id FROM breweries LIMIT 1')).rows[0].id;
 const separate=randomUUID();
 const standalone={...event,venueId:null,breweryId:brewery,title:'Событие пивоварни',minimumAge:21,address:'Адрес с афиши',
  availableFrom:new Date(Date.now()+600_000).toISOString(),collectionItemId:added.id};
 await request('PUT','/work/events/'+separate,200,standalone);
 const breweryEvents=async()=>(await request('GET','/v1/breweries/'+brewery+'/events',200,undefined,true)).json().items;
 assert.deepEqual(await breweryEvents(),[]);
 const visible={...standalone,version:1,availableFrom:new Date(Date.now()-600_000).toISOString()};
 await request('PUT','/work/events/'+separate,200,visible);
 const png=await sharp({create:{width:24,height:24,channels:3,background:'#7A8F50'}}).png().toBuffer();
 const photo=(await request('POST','/work/events/'+separate+'/image',200,{
  contentType:'image/png',file:png.toString('base64'),source:'Изображение для проверки',rightsConfirmed:true,
 })).json();
 const published=(await breweryEvents())[0];
 assert.equal(published.id,separate);
 assert.equal(published.venueId,null);
 assert.equal(published.address,standalone.address);
 assert.equal(published.minimumAge,21);
 assert.equal(published.collectionItemName,item.name);
 assert.equal(published.imageAssetId,photo.id);
 assert.equal((await app.inject({url:'/v1/media/'+photo.id,headers:{authorization:'Bearer '+f.a.token}})).statusCode,200);
 assert.equal((await request('GET','/work/breweries/'+brewery)).json().events[0].id,separate);
 const editorPath='/work/badges/'+randomUUID(), ruleId=editorPath.split('/').at(-1)!;
 const rule={version:0,title:'Памятная медаль владельца',description:'Два полных дня с регистрации',
  startsAt:new Date(Date.now()-86400_000).toISOString(),endsAt:new Date(Date.now()+86400_000).toISOString(),
  category:'memorial',rarity:'rare',condition:'anniversary',target:2,hidden:true,active:true,partnerRewardId:null};
 const sample={rule,count:2,at:new Date().toISOString()};
 await request('POST','/work/badges/preview',400,{...sample,rule:{...rule,condition:'custom_sql'}});
 assert.deepEqual((await request('POST','/work/badges/preview',200,sample)).json(),{available:true,progress:2,awarded:true});
 await request('PUT',editorPath+'/rule',200,{...rule,...next()});
 const badgeImage=(await request('POST',editorPath+'/image',200,{
  contentType:'image/png',file:png.toString('base64'),source:'Изображение медали',rightsConfirmed:true,
 })).json();
 assert.equal((await app.inject({url:'/v1/media/'+badgeImage.id,headers:{authorization:'Bearer '+f.a.token}})).statusCode,404);
 const badgeList=async()=>(await request('GET','/v1/me/badges',200,undefined,true)).json().items;
 assert.ok(!(await badgeList()).some((badge:{id:string})=>badge.id===ruleId));
 await db.pool.query("UPDATE users SET created_at=now()-interval '3 days' WHERE id=$1",[f.a.id]);
 const earned=(await badgeList()).find((badge:{id:string})=>badge.id===ruleId);
 assert.ok(earned.earnedAt);
 assert.equal(earned.rarity,'rare');
 assert.equal(earned.imageAssetId,badgeImage.id);
 assert.equal((await app.inject({url:'/v1/media/'+badgeImage.id,headers:{authorization:'Bearer '+f.a.token}})).statusCode,200);
 await request('PUT',editorPath+'/rule',200,{...rule,version:2,active:false,...next()});
 const restored=(await badgeList()).find((badge:{id:string})=>badge.id===ruleId);
 assert.equal(restored.earnedAt,earned.earnedAt);
 assert.equal((await request('GET',editorPath)).json().versions.length,3);
 assert.ok((await app.inject({url:'/admin/pet-preview/rigs.json',headers:{cookie}})).json().starter_hop);
 await request('POST','/v1/pets/adopt',200,{definitionId:'starter_hop',name:'Тест'},true);
 const beginning=(await request('GET','/work/users/'+f.a.id+'/wallet')).json().balance;
 const requestId=randomUUID(),path='/work/users/'+f.a.id+'/wallet',delta=7;
 const change={requestId,delta,reason:'Синтетическая корректировка'};
 assert.equal((await request('POST',path,200,{...change,...next()})).json().balance,beginning+delta);
 assert.equal((await request('POST',path,200,{...change,...next()})).json().balance,beginning+delta);
 const history=(await request('GET','/v1/pets/wallet',200,undefined,true)).json().items;
 assert.equal(history.filter((row:{eventId:string})=>row.eventId===requestId).length,1);
 assert.equal(history[0].amount,delta);
});

test('pet shop archives keep inventory and versioned reward changes affect only new activity',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const {a,position}=await fixtures(db.pool);
 const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url'),origin='http://127.0.0.1:53001';
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
 t.after(async()=>{await app.close();await db.close();});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let clock=Date.now()-30_000;
 t.mock.method(Date,'now',()=>clock);
 const proof=()=>({password,code:factorCode(factor,Math.floor((clock+=30_000)/30_000))});
 let cookie='';
 const send=async(method:'GET'|'POST'|'PUT',url:string,status:number,payload?:object)=>{
  const isMobile=url.startsWith('/v1/');
  const response=await app.inject({url:isMobile?url:'/admin/api'+url,method,
   headers:isMobile?{authorization:'Bearer '+a.token,'idempotency-key':randomUUID()}:{origin,cookie},...(payload?{payload}:{})});
  assert.equal(response.statusCode,status,response.body);
  return response;
 };
 cookie=String((await send('POST','/login',204,{login:'owner',...proof()})).headers['set-cookie']).split(';')[0]!;
 const shop='/work/pets/shop';
 const {pets}= (await send('GET',shop,200)).json();
 assert.equal(pets.length,5);
 const starter=pets.find((pet:{id:string})=>pet.id==='starter_hop');
 await send('POST','/v1/pets/adopt',200,{definitionId:starter.id,name:'Финик'});
 const sources=(await send('GET','/work/wallet',200)).json().sources;
 const disabled=await send('PUT','/work/wallet/sources',200,{...sources,checkin:false,reason:'Проверка отключения',...proof()});
 assert.equal(disabled.json().version,sources.version+1);
 const entry={positionId:position,ratingQuarters:null,body:'',occurredAt:new Date().toISOString(),visibility:'private'};
 await send('POST','/v1/checkins',201,entry);
 const state=async()=>(await send('GET','/v1/pets/state',200)).json();
 assert.equal((await state()).balance,0);
 const venue=(await db.pool.query("INSERT INTO venues(name,type,city,source,status) VALUES('QA','bar','Test','fixture','verified') RETURNING id")).rows[0].id;
 await send('PUT','/v1/me/saved-venues/'+venue,200);
 assert.equal((await state()).balance,2);
 await send('PUT','/v1/me/wishlist/'+position,200);
 assert.equal((await state()).balance,2);
 await send('POST','/work/users/'+a.id+'/wallet',200,{requestId:randomUUID(),delta:1002,reason:'Тест проверки операций',...proof()});
 const eventId=randomUUID();
 const event={version:0,venueId:venue,startsAt:new Date(Date.now()+3600_000).toISOString(),endsAt:new Date(Date.now()+7200_000).toISOString(),
  title:'Выставка коллекций',description:'Синтетический стенд',organizer:'Тестовая команда',source:'Проверка',adminState:'published'};
 await send('PUT','/work/events/'+eventId,200,event);
 const image=(await sharp({create:{width:24,height:24,channels:4,background:'#7A8F50'}}).webp().toBuffer()).toString('base64');
 const item={version:'',name:'Коллекционная фигурка',description:null,kind:'decor',category:'figurine',rarity:'rare',price:2,
  slots:['shelf_slot_01'],enabled:true,availableFrom:null,availableUntil:null,partnerId:null,eventId,art:image,rightsConfirmed:true};
 const id='admin_shelf_item',path=shop+'/'+id;
 await send('PUT',path,422,{...item,requiredClientBuild:101,...proof()});
 const published=(await send('PUT',path,200,{...item,...proof()})).json();
 const listing=async()=>(await send('GET','/v1/pets/catalog',200)).json().items.find((item:{id:string})=>item.id===id);
 assert.equal((await listing()).eventId,eventId);
 assert.equal((await listing()).collectible,true);
 const order={definitionId:id,requestId:randomUUID()};
 const {itemId}=(await send('POST','/v1/pets/purchase',200,order)).json();
 await send('PUT','/v1/pets/decor/shelf_slot_01',200,{itemId});
 const archived=(await send('PUT',path+'/archive',200,{version:published.version,archived:true,...proof()})).json();
 assert.equal((await listing()).forSale,false);
 await send('POST','/v1/pets/purchase',404,{...order,requestId:randomUUID()});
 assert.equal((await send('POST','/v1/pets/purchase',200,order)).json().itemId,itemId);
 assert.equal((await state()).decor.shelf_slot_01,itemId);
 assert.ok((await state()).inventory.some((entry:{id:string})=>entry.id===itemId));
 await send('PUT',path+'/archive',200,{version:archived.version,archived:false,...proof()});
 assert.equal((await listing()).forSale,true);
 await send('PUT','/work/pets/starters/'+starter.id,200,{version:starter.version,name:starter.name,personality:starter.personality,enabled:false,...proof()});
 const definitions=(await send('GET','/v1/pets/definitions',200)).json().items;
 assert.equal(definitions.length,4);
 assert.equal((await state()).pet.definitionId,starter.id);
 await send('PUT','/work/wallet/sources',200,{...sources,version:disabled.json().version,reason:'Вернуть прежние источники',...proof()});
 const wallet=(await send('GET','/work/wallet',200)).json();
 assert.equal(wallet.sources.checkin,true);
 assert.equal(wallet.transactions[0].flag,'large');
 assert.equal(wallet.purchases[0].purchases,1);
 assert.equal((await state()).balance,1002);
 const history=(await send('GET','/v1/pets/wallet',200)).json().items;
 assert.equal(history.find((row:{reason:string})=>row.reason==='checkin').amount,0);
});
