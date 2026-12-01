import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import sharp from 'sharp';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('owner campaigns confirm attendance, rotate codes and keep issued rewards',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const {a,b}=await fixtures(db.pool);
 const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url'),origin='http://127.0.0.1:53200';
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
 t.after(async()=>{await app.close();await db.close();});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let clock=Date.now()-30_000;
 t.mock.method(Date,'now',()=>clock);
 const proof=()=>({password,code:factorCode(factor,Math.floor((clock+=30_000)/30_000))});
 let cookie='';
 const admin=async(method:'GET'|'POST'|'PUT',path:string,status:number,payload?:object)=>{
  const response=await app.inject({url:'/admin/api'+path,method,headers:{origin,cookie},...(payload?{payload}:{})});
  assert.equal(response.statusCode,status,response.body);
  return response;
 };
 const pet=async(method:'GET'|'POST',path:string,status:number,bearer:string,payload?:object)=>{
  const response=await app.inject({url:'/v1/pets/'+path,method,headers:{authorization:'Bearer '+bearer},...(payload?{payload}:{})});
  assert.equal(response.statusCode,status,response.body);
  return response.json();
 };
 cookie=String((await admin('POST','/login',204,{login:'owner',...proof()})).headers['set-cookie']).split(';')[0]!;
 const partner=(await db.pool.query("SELECT id,name FROM breweries WHERE verification_status='verified' LIMIT 1")).rows[0];
 const eventId=randomUUID(),campaignId=randomUUID(),itemId='synthetic_campaign_figure';
 const eventPath='/work/events/'+eventId;
 const startsAt=new Date(Date.now()-600_000).toISOString(),endsAt=new Date(Date.now()+3600_000).toISOString();
 const event={version:0,venueId:null,breweryId:partner.id,startsAt,endsAt,title:'Синтетическое событие для партнёров',
  description:'Проверка',organizer:null,source:'Тестовый источник',adminState:'published'};
 await admin('PUT',eventPath,200,event);
 const partnerLookup=(await admin('GET','/work/pets/partners?'+new URLSearchParams({q:partner.name}),200)).json().items;
 assert.ok(partnerLookup.some((entry:{id:string})=>entry.id===partner.id));
 const art=(await sharp({create:{width:24,height:24,channels:4,background:'#7A8F50'}}).webp().toBuffer()).toString('base64');
 const item=(await admin('PUT','/work/pets/shop/'+itemId,200,{version:'',name:'Фигурка партнёра',description:null,kind:'decor',
  category:'partner',rarity:'rare',price:null,slots:['shelf_slot_01'],enabled:true,availableFrom:null,availableUntil:null,
  eventId,partnerId:partner.id,art,rightsConfirmed:true,...proof()})).json();
 assert.equal(item.partnerName,partner.name);
 const path=eventPath+'/campaigns',campaign=path+'/'+campaignId;
 const config={id:campaignId,partnerType:'brewery',partnerId:partner.id,itemId,title:'Коллекция участников',
  startsAt,endsAt,supply:2,reason:'Синтетический список участников'};
 const denied=await app.inject({method:'GET',url:'/admin/api'+path,headers:{authorization:'Bearer '+a.token}});
 assert.equal(denied.statusCode,401);
 await admin('POST',path,400,config);
 const firstCode=(await admin('POST',path,200,{...config,...proof()})).json().code;
 assert.match(firstCode,/^krapiva:reward:[A-Za-z0-9_-]+$/);
 const stored=await db.pool.query('SELECT code_hash FROM kra_partner_rewards WHERE campaign_id=$1',[campaignId]);
 assert.equal(stored.rows[0].code_hash,createHash('sha256').update(firstCode).digest('hex'));
 assert.equal((await admin('GET','/work/badge-rewards?'+new URLSearchParams({q:config.title}),200)).json().items[0].title,config.title);
 for(const account of [a,b]) await pet('POST','adopt',200,account.token,{definitionId:'starter_hop',name:'Финик'});
 const redeem=(account:string,code:string,status:number)=>pet('POST','redeem',status,account,{code});
 assert.equal((await redeem(a.token,firstCode,409)).error.code,'REWARD_INELIGIBLE');
 const attendance=(userId:string)=>admin('PUT',campaign+'/attendance',200,{userId,reason:'Сверка с тестовым списком',...proof()});
 await attendance(a.id);
 await attendance(b.id);
 const owned=await redeem(a.token,firstCode,200);
 assert.ok(owned.itemId);
 const list=async()=>(await admin('GET',path,200)).json().items[0];
 assert.equal((await list()).confirmed,2);
 assert.equal((await list()).issued,1);
 assert.ok(!JSON.stringify(await list()).includes(firstCode));
 const change=(version:number,action:string)=>admin('PUT',campaign,200,{version,action,reason:'Тест управления кампанией',...proof()});
 await change(1,'pause');
 assert.equal((await redeem(b.token,firstCode,409)).error.code,'REWARD_UNAVAILABLE');
 const newCode=(await change(2,'new_code')).json().code;
 assert.notEqual(newCode,firstCode);
 await redeem(a.token,firstCode,404);
 assert.deepEqual(await redeem(a.token,newCode,200),{itemId:owned.itemId,replayed:true});
 await change(3,'resume');
 assert.ok((await redeem(b.token,newCode,200)).itemId);
 assert.equal((await list()).issued,2);
 await admin('PUT',eventPath,200,{...event,version:1,adminState:'cancelled',...proof()});
 const view=await pet('GET','catalog',200,a.token);
 assert.equal(view.campaigns.find((row:{campaignId:string})=>row.campaignId===campaignId).status,'disabled');
 const audit=JSON.stringify((await admin('GET','/audit?q=partner_campaign',200)).json());
 assert.ok(!audit.includes(firstCode)&&!audit.includes(newCode));
});
