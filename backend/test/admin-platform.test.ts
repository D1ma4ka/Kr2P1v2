import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {FileStorage} from '../src/media/storage.js';
import {MediaService} from '../src/media/service.js';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('admin edits shared catalog and venue menus and acts on users and reports with audit',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const fixture=await fixtures(db.pool);
 const origin='http://127.0.0.1:53000';
 const key=randomBytes(32), factor=randomBytes(20), password=randomBytes(24).toString('base64url');
 const directory=await mkdtemp(join(tmpdir(),'admin-platform-media-'));
 const storage=new FileStorage(directory);
 await storage.initialize();
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool,new MediaService(db.pool,storage));
 t.after(async()=>{await app.close();await db.close();await rm(directory,{recursive:true,force:true});});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const proof=()=>({password,code:factorCode(factor,Math.floor(now/30_000))});
 const advance=()=>{now+=30_000;return proof();};
 let cookie='';
 const request=async(method:'GET'|'POST'|'PUT',path:string,status=200,body?:object)=>{
  const response=await app.inject({method,url:'/admin/api'+path,headers:{origin,cookie},...(body?{payload:body}:{})});
  assert.equal(response.statusCode,status,response.body);
  return response;
 };
 const mobile=async(path:string,status=200,token=fixture.a.token)=>{
  const response=await app.inject({url:path,headers:{authorization:'Bearer '+token}});
  assert.equal(response.statusCode,status,response.body);
  return response.json();
 };
 cookie=String((await request('POST','/login',204,{login:'owner',...proof()})).headers['set-cookie']).split(';')[0]!;
 const breweryId=randomUUID(), beerId=randomUUID(), venueId=randomUUID(), sectionId=randomUUID();
 const source='Синтетический источник';
 const brewery={version:'',name:'Пивоварня для проверки',country:'Россия',city:'Тестоград',address:null,website:null,description:null,source,verified:true};
 const savedBrewery=(await request('PUT','/work/breweries/'+breweryId,200,brewery)).json();
 assert.equal((await mobile('/v1/breweries/'+breweryId)).name,brewery.name);
 const position={version:'',name:'Пиво для проверки',breweryId,styleName:'Тестовый стиль',abv:5,ibu:20,
  description:null,packaging:'Бутылка',volumeMl:500,edition:null,variant:null,source,
  published:true,barcodes:['4006381333931']};
 const saved=(await request('PUT','/work/catalog/'+beerId,200,position)).json();
 assert.equal((await mobile('/v1/positions/'+beerId)).name,position.name);
 const barcode=await mobile('/v1/barcodes/lookup?kind=gtin&code=4006381333931');
 assert.equal(barcode.position.id,beerId);
 await request('PUT','/work/catalog/'+randomUUID(),409,{...position,name:'Конфликт кода'});
 const variant=(await request('PUT','/work/catalog/'+randomUUID(),200,{
  ...position,packaging:'Банка',barcodes:[],newVariantOf:beerId,
 })).json();
 assert.equal(variant.releaseId,saved.releaseId);
 assert.ok(savedBrewery.version);
 await request('PUT','/work/catalog/'+beerId,200,{...position,version:saved.version,volumeMl:450});
 assert.equal((await mobile('/v1/positions/'+variant.id)).volumeMl,500);
 await request('PUT','/work/catalog/'+beerId,409,{...position,version:saved.version});
 const photo=await sharp({create:{width:30,height:20,channels:3,background:'#61a25e'}}).png().toBuffer();
 const imageBody={contentType:'image/png',file:photo.toString('base64'),source,rightsConfirmed:true};
 const image=(await request('POST','/work/catalog/'+beerId+'/image',200,imageBody)).json();
 assert.equal((await mobile('/v1/positions/'+beerId)).imageAssetId,image.id);
 const downloaded=await app.inject({url:'/v1/media/'+image.id,headers:{authorization:'Bearer '+fixture.a.token}});
 assert.equal(downloaded.statusCode,200,downloaded.body);
 assert.equal(downloaded.headers['content-type'],'image/jpeg');
 assert.equal((await app.inject({method:'DELETE',url:'/v1/media/'+image.id,headers:{authorization:'Bearer '+fixture.a.token}})).statusCode,404);
 const venue={version:0,name:'Заведение для проверки',type:'bar',city:'Тестоград',country:null,address:'Тестовая улица',
  source,latitude:null,longitude:null,coordinatesSource:null,imageAssetId:null,imageSource:null,rightsConfirmed:false,
  testOnly:false,verified:true,openingHours:'12:00–22:00',contacts:null,menuNotice:null};
 await request('PUT','/work/venues/'+venueId,200,venue);
 assert.equal((await mobile('/v1/venues/'+venueId)).openingHours,venue.openingHours);
 const menuPath='/work/venues/'+venueId+'/menu';
 const draft={expectedRevision:0,source,sections:[{id:sectionId,name:'Основное'}],
  items:[{positionId:beerId,sectionId,ordinal:0,price:115,currency:'RUB',volumeMl:400,servingFormat:'Бокал',available:true}]};
 await request('PUT',menuPath,200,draft);
 assert.equal((await mobile('/v1/venues/'+venueId+'/menu')).menu,null);
 await request('POST',menuPath+'/publish',200,{version:1,...advance()});
 assert.equal((await mobile('/v1/venues/'+venueId+'/menu')).menu.items[0].price,115);
 const userPath='/work/users/'+fixture.b.id;
 assert.equal((await request('GET',userPath)).json().status,'active');
 const reportId=randomUUID();
 await db.pool.query("INSERT INTO reports(id,reporter_id,subject_type,subject_id,reason) VALUES($1,$2,'user',$3,'Проверка жалобы')",
  [reportId,fixture.a.id,fixture.b.id]);
 const reportPath='/work/reports/'+reportId;
 assert.equal((await request('GET',reportPath)).json().subjectId,fixture.b.id);
 await request('POST',reportPath,403,{version:1,reason:source,action:'hide'});
 await request('POST',reportPath,200,{version:1,reason:source,action:'hide',...advance()});
 await mobile('/v1/me',401,fixture.b.token);
 assert.equal((await request('GET',userPath)).json().status,'suspended');
 await request('POST',reportPath,200,{version:2,reason:source,action:'restore',...advance()});
 assert.equal((await request('GET',userPath)).json().status,'active');
 const proposalId=randomUUID();
 await db.pool.query(`INSERT INTO position_proposals(id,submitter_id,client_request_id,proposed_data)
 VALUES($1,$2,$1,$3)`,[proposalId,fixture.a.id,{name:'Предложение для проверки',breweryName:brewery.name,breweryId,source}]);
 const decision=(await request('POST','/work/proposals/'+proposalId,200,{version:1,reason:source,action:'accept'})).json();
 assert.equal((await mobile('/v1/positions/'+decision.positionId)).name,'Предложение для проверки');
 const entries=(await request('GET','/audit')).json().items.map((entry:{action:string})=>entry.action);
 for(const action of ['brewery.save','position.save','venue.save','menu.publish','moderation.hide','moderation.restore','catalog.accept'])
  assert.ok(entries.includes(action),action);
});
