import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import sharp from 'sharp';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('admin event, badge, fitted artwork, shop price and wallet use the shared app data',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const f=await fixtures(db.pool);
 const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url'),origin='http://127.0.0.1:53000';
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
 t.after(async()=>{await app.close();await db.close();});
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
 await request('PUT','/work/events/'+eventId,200,{...event,version:1,adminState:'cancelled'});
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
