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
import {encryptFactor,factorCode} from '../src/admin/totp.js';
import {hashPassword} from '../src/identity/passwords.js';
import {reopenProposal} from '../src/catalog/proposals.js';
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
 const brewery={version:'',name:'Пивоварня для проверки',country:'Россия',city:'Тестоград',address:null,website:null,
  description:null,source,verified:true,socialLinks:{telegram:'https://t.me/krapiva_synthetic'}};
 await request('PUT','/work/breweries/'+breweryId,422,{...brewery,socialLinks:{telegram:'https://vk.com/synthetic'}});
 const savedBrewery=(await request('PUT','/work/breweries/'+breweryId,200,brewery)).json();
 const publicBrewery=await mobile('/v1/breweries/'+breweryId);
 assert.equal(publicBrewery.name,brewery.name);
 assert.deepEqual(publicBrewery.socialLinks,brewery.socialLinks);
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
 const matchStyle='Другой тестовый стиль';
 const {rows:[other]}=await db.pool.query(`WITH style AS (INSERT INTO styles(name) VALUES($1) RETURNING id),
  release AS (INSERT INTO beer_releases(brewery_id,name,abv,style_id) SELECT $2,$3,8,id FROM style RETURNING id)
  INSERT INTO beer_positions(release_id,packaging,volume_ml,source,status)
  SELECT id,'Бутылка',500,$4,'verified' FROM release RETURNING id`,[matchStyle,breweryId,position.name,source]);
 const similar=async(extra:Record<string,string>)=>(await request('GET','/work/similar?'+new URLSearchParams({
  name:position.name,breweryName:brewery.name,...extra,
 }))).json().items;
 assert.equal((await similar({styleName:matchStyle}))[0].id,other.id);
 assert.equal((await similar({abv:'8.1'}))[0].id,other.id);
 assert.equal((await similar({volumeMl:'450'}))[0].id,beerId);
 assert.equal((await similar({packaging:'Банка',volumeMl:'500',styleName:position.styleName,abv:'5'}))[0].id,variant.id);
 assert.equal((await similar({packaging:'Банка',gtin:'4006381333931'}))[0].id,beerId);
 const photo=await sharp({create:{width:30,height:20,channels:3,background:'#61a25e'}}).png().toBuffer();
 const imageBody={contentType:'image/png',file:photo.toString('base64'),source,rightsConfirmed:true};
 const image=(await request('POST','/work/catalog/'+beerId+'/image',200,imageBody)).json();
 assert.equal((await mobile('/v1/positions/'+beerId)).imageAssetId,image.id);
 const downloaded=await app.inject({url:'/v1/media/'+image.id,headers:{authorization:'Bearer '+fixture.a.token}});
 assert.equal(downloaded.statusCode,200,downloaded.body);
 assert.equal(downloaded.headers['content-type'],'image/jpeg');
 assert.equal((await app.inject({method:'DELETE',url:'/v1/media/'+image.id,headers:{authorization:'Bearer '+fixture.a.token}})).statusCode,404);
 const logo=(await request('POST','/work/breweries/'+breweryId+'/image',200,imageBody)).json();
 assert.equal((await mobile('/v1/breweries/'+breweryId)).imageAssetId,logo.id);
 const organization=(await request('GET','/work/breweries/'+breweryId)).json();
 assert.equal(organization.followers,0);
 assert.ok(organization.related.some((item:{id:string})=>item.id===beerId));
 assert.equal(organization.history[0].action,'catalog.image');
 const venue={version:0,name:'Заведение для проверки',type:'bar',city:'Тестоград',country:null,address:'Тестовая улица',
  source,latitude:null,longitude:null,coordinatesSource:null,imageAssetId:null,imageSource:null,rightsConfirmed:false,
  testOnly:false,verified:true,openingHours:'12:00–22:00',contacts:null,menuNotice:null,description:'Синтетическое описание',
  operatingState:'temporary_closed',socialLinks:{vk:'https://vk.com/krapiva_synthetic'}};
 await request('PUT','/work/venues/'+venueId,200,venue);
 const venuePhoto=(await request('POST','/work/venues/'+venueId+'/image',200,imageBody)).json();
 const publicVenue=await mobile('/v1/venues/'+venueId);
 assert.equal(publicVenue.openingHours,venue.openingHours);
 assert.equal(publicVenue.description,venue.description);
 assert.equal(publicVenue.operatingState,venue.operatingState);
 assert.deepEqual(publicVenue.socialLinks,venue.socialLinks);
 assert.equal(publicVenue.imageAssetId,venuePhoto.id);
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
 const beforeReport=(await request('GET',reportPath)).json();
 assert.equal(beforeReport.subjectId,fixture.b.id);
 assert.equal(beforeReport.priority,'normal');
 assert.equal(beforeReport.reporterId,undefined);
 const reviewers=(await request('GET','/work/report-reviewers')).json().items;
 assert.equal(reviewers.length,1);
 const assignment={version:1,priority:'urgent',assignedAdminId:reviewers[0].id};
 await request('PUT',reportPath+'/triage',422,{...assignment,assignedAdminId:randomUUID()});
 assert.equal((await request('PUT',reportPath+'/triage',200,assignment)).json().version,2);
 await request('PUT',reportPath+'/triage',409,assignment);
 const queue=(await request('GET','/sections/reports?priority=urgent&assignment=mine')).json().items;
 assert.deepEqual(queue.map((item:{id:string})=>item.id),[reportId]);
 assert.equal(queue[0].assignedLogin,'owner');
 const question=(await request('POST',reportPath+'/questions',200,{version:2,question:'Уточните место публикации.'})).json();
 assert.equal((await request('GET','/sections/reports?state=needs_info')).json().items[0].id,reportId);
 await request('POST',reportPath+'/questions',409,{version:3,question:'Повторный вопрос'});
 const questions='/v1/me/report-questions';
 assert.deepEqual((await mobile(questions,200,fixture.b.token)).items,[]);
 assert.equal((await mobile(questions)).items[0].id,question.id);
 const response=(token:string,answer:string)=>app.inject({method:'PUT',url:questions+'/'+question.id+'/reply',
  headers:{authorization:'Bearer '+token},payload:{answer}});
 assert.equal((await response(fixture.b.token,'Чужой ответ')).statusCode,404);
 assert.equal((await response(fixture.a.token,'Ответ автора')).statusCode,204);
 assert.equal((await response(fixture.a.token,'Ответ автора')).statusCode,204);
 assert.equal((await response(fixture.a.token,'Другой ответ')).statusCode,409);
 assert.deepEqual((await mobile(questions)).items,[]);
 assert.equal((await request('GET',reportPath)).json().questions[0].answer,'Ответ автора');
 await request('POST',reportPath,403,{version:4,reason:source,action:'hide'});
 await request('POST',reportPath,200,{version:4,reason:source,action:'hide',...advance()});
 await mobile('/v1/me',401,fixture.b.token);
 assert.equal((await request('GET',userPath)).json().status,'suspended');
 await request('POST',reportPath,200,{version:5,reason:source,action:'restore',...advance()});
 assert.equal((await request('GET',userPath)).json().status,'active');
 const reviewed=(await request('GET',reportPath)).json();
 assert.deepEqual(reviewed.history.map((item:{action:string})=>item.action),['moderation.restore','moderation.hide','moderation.question','moderation.triage']);
 const inbox='/v1/me/platform-announcements';
 assert.deepEqual((await mobile(inbox)).items.map((item:{title:string})=>item.title),['Решение по жалобе','Решение по жалобе','Уточнение по жалобе']);

 const userPassword='Synthetic-test-only-password';
 await db.pool.query("UPDATE users SET password_hash=$2,email_verified_at=now() WHERE id=$1",[fixture.b.id,await hashPassword(userPassword)]);
 const login=async(status:number)=>{
  const response=await app.inject({method:'POST',url:'/v1/auth/login',payload:{email:'beta@example.invalid',password:userPassword}});
  assert.equal(response.statusCode,status,response.body);
  return response.json();
 };
 let session=await login(200);
 const notice='Текст синтетического предупреждения';
 await request('POST',userPath,200,{action:'warn',expectedStatus:'active',reason:notice,...advance()});
 assert.equal((await mobile(inbox,200,session.accessToken)).items[0].body,notice);
 assert.ok(!(await mobile(inbox)).items.some((item:{body:string})=>item.body===notice));
 const restriction={scope:'publishing',hours:24,version:1,reason:source};
 await request('POST',userPath+'/restrictions',400,restriction);
 assert.equal((await request('POST',userPath+'/restrictions',200,{...restriction,...advance()})).json().version,2);
 assert.ok((await request('GET',userPath)).json().publishingRestrictedUntil);
 const checkin={positionId:beerId,ratingQuarters:null,body:source,occurredAt:new Date().toISOString(),visibility:'public'};
 const publish=async(visibility:string,expected:number)=>{
  const res=await app.inject({method:'POST',url:'/v1/checkins',headers:{authorization:'Bearer '+session.accessToken,
   'idempotency-key':randomUUID()},payload:{...checkin,visibility}});
  assert.equal(res.statusCode,expected,res.body);
  return res.json();
 };
 assert.equal((await publish('public',403)).error.code,'PUBLISHING_RESTRICTED');
 await publish('friends',403);
 const privateCheckin=await publish('private',201);
 const {positionId:_position,...editable}=checkin;
 const edit=await app.inject({method:'PATCH',url:'/v1/checkins/'+privateCheckin.id,
  headers:{authorization:'Bearer '+session.accessToken},payload:{...editable,version:privateCheckin.version}});
 assert.equal(edit.statusCode,403,edit.body);
 await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1",[fixture.a.id]);
 const publicCheckin=(await db.pool.query("INSERT INTO checkins(user_id,position_id,occurred_at,visibility) VALUES($1,$2,now(),'public') RETURNING id",
  [fixture.a.id,beerId])).rows[0];
 const publicIndex='/work/moderation/checkins';
 const indexed=(await request('GET',publicIndex+'?q='+publicCheckin.id)).json();
 assert.deepEqual(indexed.items.map((row:{id:string})=>row.id),[publicCheckin.id]);
 assert.deepEqual((await request('GET',publicIndex+'?q='+privateCheckin.id)).json().items,[]);
 const existingCheckin=(await db.pool.query("INSERT INTO checkins(user_id,position_id,occurred_at,visibility) VALUES($1,$2,now(),'public') RETURNING id",
  [fixture.b.id,beerId])).rows[0];
 const mediaResponse=await app.inject({method:'POST',url:'/v1/media',headers:{authorization:'Bearer '+session.accessToken,
  'content-type':'image/png'},payload:photo});
 assert.equal(mediaResponse.statusCode,201,mediaResponse.body);
 await db.pool.query('UPDATE user_profiles SET avatar_asset_id=$2 WHERE user_id=$1',[fixture.b.id,mediaResponse.json().id]);
 assert.equal((await request('GET',userPath)).json().hasAvatar,true);
 assert.equal((await request('GET',userPath+'/avatar')).headers['content-type'],'image/jpeg');
 const attach=async(id:string)=>app.inject({method:'PUT',url:'/v1/checkins/'+id+'/media',
  headers:{authorization:'Bearer '+session.accessToken},payload:{version:1,mediaIds:[mediaResponse.json().id]}});
 assert.equal((await attach(existingCheckin.id)).statusCode,403);
 assert.equal((await attach(privateCheckin.id)).statusCode,200);
 const comment=async()=>app.inject({method:'PUT',url:'/v1/social/checkins/'+publicCheckin.id+'/comments/'+randomUUID(),
  headers:{authorization:'Bearer '+session.accessToken},payload:{body:source}});
 assert.equal((await comment()).statusCode,403);
 await request('POST',userPath+'/restrictions',409,{...restriction,...advance()});
 await request('POST',userPath+'/restrictions',200,{...restriction,version:2,hours:null,...advance()});
 assert.equal((await comment()).statusCode,200);
 await publish('public',201);
 await request('POST',userPath+'/restrictions',200,{...restriction,scope:'access',version:3,...advance()});
 await mobile('/v1/me',401,session.accessToken);
 assert.equal((await login(403)).error.code,'ACCESS_RESTRICTED');
 const refresh=async()=>app.inject({method:'POST',url:'/v1/auth/refresh',payload:{refreshToken:session.refreshToken}});
 assert.equal((await refresh()).statusCode,401);
 await db.pool.query("UPDATE users SET access_restricted_until=now()-interval '1 second' WHERE id=$1",[fixture.b.id]);
 assert.equal((await request('GET',userPath)).json().accessRestrictedUntil,null);
 assert.equal((await refresh()).statusCode,401);
 session=await login(200);
 await mobile('/v1/me',200,session.accessToken);
 const proposalId=randomUUID();
 await db.pool.query(`INSERT INTO position_proposals(id,submitter_id,client_request_id,proposed_data)
 VALUES($1,$2,$1,$3)`,[proposalId,fixture.a.id,{name:'Предложение для проверки',breweryName:brewery.name,breweryId,source}]);
 const decision=(await request('POST','/work/proposals/'+proposalId,200,{version:1,reason:source,action:'accept'})).json();
 assert.equal((await mobile('/v1/positions/'+decision.positionId)).name,'Предложение для проверки');
 assert.equal((await request('GET','/work/proposals/'+proposalId)).json().history[0].action,'catalog.accept');
 assert.ok((await mobile(inbox)).items.some((item:{title:string})=>item.title==='Решение по предложению каталога'));
 const declinedId=randomUUID();
 await db.pool.query(`INSERT INTO position_proposals(id,submitter_id,client_request_id,proposed_data)
 VALUES($1,$2,$1,$3)`,[declinedId,fixture.a.id,{name:'Отклонённое предложение',breweryId,source}]);
 await request('POST','/work/proposals/'+declinedId,200,{version:1,reason:source,action:'reject'});
 const owner={id:reviewers[0].id,login:'owner',role:'super_admin'} as const;
 await assert.rejects(reopenProposal(db.pool,owner,declinedId,1,source),{statusCode:409});
 assert.equal((await reopenProposal(db.pool,owner,declinedId,2,source)).status,'pending');
 const reopened=(await request('GET','/work/proposals/'+declinedId)).json();
 assert.equal(reopened.history[0].action,'catalog.proposal.reopen');
 const deletion=await app.inject({method:'POST',url:'/v1/me/deletion-request',headers:{authorization:'Bearer '+session.accessToken},
  payload:{password:userPassword,confirmed:true}});
 assert.equal(deletion.statusCode,202,deletion.body);
 const beforeReview=(await request('GET',userPath)).json();
 assert.equal((await request('POST',userPath+'/deletion-review',200,{reason:source})).json().reviewed,true);
 const afterReview=(await request('GET',userPath)).json();
 assert.equal(afterReview.eraseAfter,beforeReview.eraseAfter);
 assert.equal(afterReview.history[0].action,'user.deletion.review');
 assert.ok((await request('GET','/sections/users?sort=active')).json().items[0].lastActivity);
 const entries=(await request('GET','/audit')).json().items.map((entry:{action:string})=>entry.action);
 for(const action of ['brewery.save','position.save','venue.save','menu.publish','moderation.hide','moderation.restore','catalog.accept',
  'moderation.triage','user.warn','user.restrict_publishing','user.restrict_access'])
  assert.ok(entries.includes(action),action);

 await db.pool.query('INSERT INTO kra_wallets(user_id,balance) VALUES($1,17)',[fixture.b.id]);
 assert.equal((await request('GET',userPath)).json().balance,17);
 const adminOnly={cookie,origin};
 assert.equal((await app.inject({method:'PUT',url:'/v1/social/checkins/'+randomUUID()+'/reaction',
  headers:adminOnly,payload:{type:'like'}})).statusCode,401);
 assert.equal((await app.inject({method:'PUT',url:'/v1/organizations/brewery/'+breweryId+'/subscription',
  headers:adminOnly})).statusCode,401);
 assert.equal((await app.inject({method:'POST',url:'/v1/checkins',headers:{...adminOnly,'idempotency-key':randomUUID()},
  payload:{positionId:beerId,ratingQuarters:16,occurredAt:new Date(now).toISOString(),visibility:'public'}})).statusCode,401);
 const rolePassword=await hashPassword(password);
 const loginAs=async(role:'administrator'|'moderator'|'content_manager')=>{
  const id=randomUUID(),secret=randomBytes(20);
  await db.pool.query('INSERT INTO admin_accounts(id,login,role,password_hash,totp_secret) VALUES($1,$2,$2,$3,$4)',
   [id,role,rolePassword,encryptFactor(key,id,secret)]);
  cookie=String((await request('POST','/login',204,{login:role,password,
   code:factorCode(secret,Math.floor(now/30_000))})).headers['set-cookie']).split(';')[0]!;
 };
 await loginAs('administrator');
 const administrator=(await request('GET',userPath)).json();
 assert.ok(administrator.email && administrator.lastSession && administrator.eraseAfter);
 assert.ok(administrator.history.some((entry:{action:string})=>entry.action==='user.deletion.review'));
 assert.equal(administrator.balance,null);
 await request('GET',userPath+'/wallet',403);
 await loginAs('moderator');
 const moderator=(await request('GET',userPath)).json();
 for(const field of ['email','lastSession','pet','balance','eraseAfter']) assert.equal(moderator[field],null,field);
 assert.ok(moderator.lastActivity && moderator.restrictionVersion >= 1);
 assert.ok(moderator.history.some((entry:{action:string})=>entry.action==='user.warn'));
 assert.ok(!moderator.history.some((entry:{action:string})=>entry.action==='user.deletion.review'));
 await request('GET',userPath+'/avatar',403);
 await request('POST','/work/catalog/'+beerId+'/image',403,imageBody);
 await loginAs('content_manager');
 await request('GET',userPath,403);
 const editedImage=(await request('POST','/work/catalog/'+beerId+'/image',200,imageBody)).json();
 assert.equal((await mobile('/v1/positions/'+beerId)).imageAssetId,editedImage.id);
 await request('GET','/work/catalog/'+beerId+'/image');
});
