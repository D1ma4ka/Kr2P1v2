import {randomBytes,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {setTimeout} from 'node:timers/promises';
import {fixtures} from '../backend/dist/src/operations/synthetic.js';
import {createPool} from '../backend/dist/src/db/pool.js';
import {bootstrapAdmin} from '../backend/dist/src/admin/auth.js';
import {factorCode} from '../backend/dist/src/admin/totp.js';
import {hashPassword} from '../backend/dist/src/identity/passwords.js';

const origin='http://127.0.0.1:53000';
if (process.env.NODE_ENV!=='development'||process.env.KRAPIVA_ADMIN_ORIGIN!==origin||
 new URL(process.env.DATABASE_URL).hostname!=='127.0.0.1') throw new Error('Isolated development fixture only');
const sharp=createRequire(new URL('../backend/package.json',import.meta.url))('sharp');
const pool=createPool(process.env.DATABASE_URL);
const key=Buffer.from(process.env.KRAPIVA_ADMIN_TOTP_KEY,'hex');
const factor=randomBytes(20),password=randomBytes(24).toString('base64url');
let step=-1,cookie='';
async function proof() {
 const now=()=>Math.floor(Date.now()/30_000);
 if(step>=now()+1) await setTimeout(step*30_000-Date.now()+100);
 step=Math.max(step+1,now()-1);
 return {password,code:factorCode(factor,step)};
}
async function write(path,body,method='PUT') {
 const response=await fetch(origin+'/admin/api'+path,{
  method,headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body),
 });
 if(!response.ok) {
  const problem=await response.json().catch(()=>null);
  throw new Error('Synthetic Admin write failed at '+path+' ('+response.status+' '+(problem?.error?.code??'')+')');
 }
 if(response.status===204) {
  cookie=response.headers.get('set-cookie')?.split(';')[0]??cookie;
  return;
 }
 return response.json();
}

async function businessFixture({venueId,venueName,breweryId,positionId,positionName}) {
 const {a,b}=await fixtures(pool,'businessdevice');
 const secret=randomBytes(24).toString('base64url');
 await pool.query('UPDATE users SET email_verified_at=now(),password_hash=$1 WHERE id=$2',[await hashPassword(secret),a.id]);
 let session='';
 async function business(path,method,body) {
  const result=await fetch(origin+'/business/api'+path,{method,headers:{origin,cookie:session,'content-type':'application/json'},
   body:JSON.stringify(body)});
  if(!result.ok) throw new Error('Business fixture '+path+' returned '+result.status);
  if(result.status===204) {session=result.headers.get('set-cookie')?.split(';')[0]??session;return;}
  return result.json();
 }
 await business('/login','POST',{identifier:'alphabusinessdevice@example.invalid',password:secret});
 const organizations=[
  {kind:'venue',id:venueId,title:'Новость тестового бара'},
  {kind:'brewery',id:breweryId,title:'Новость тестовой пивоварни'},
 ];
 for(const item of organizations) {
  const followed=await fetch(origin+'/v1/organizations/'+item.kind+'/'+item.id+'/subscription',{
   method:'PUT',headers:{authorization:'Bearer '+b.token},
  });
  if(!followed.ok) throw new Error('Business fixture subscription failed');
  const claim=await business('/claims','POST',{kind:item.kind,organizationId:item.id,name:item.title,city:'Тестоград',
   contact:'alphabusinessdevice@example.invalid',evidence:'Синтетическое письмо представителя'});
  await write('/business/claims/'+claim.id,{...await proof(),approve:true,organizationId:item.id,reason:'Синтетическая проверка'});
  item.postId=randomUUID();
  await business('/organizations/'+item.kind+'/'+item.id+'/publications','POST',{
   id:item.postId,kind:'news',title:item.title,body:'Синтетическая запись для устройства',imageId:null,publish:true,
  });
 }
 const section=randomUUID();
 const menu='/organizations/venue/'+venueId+'/menu';
 const draft=await business(menu,'PUT',{source:'Синтетика',expectedRevision:1,sections:[{id:section,name:'Раздел из бизнес-кабинета'}],
  items:[{positionId,sectionId:section,ordinal:0,price:260,currency:'RUB',volumeMl:330,servingFormat:'Бокал',available:true}],
 });
 await business(menu+'/publish','POST',{expectedRevision:draft.revision});
 await writeFile('work/admin-device/business.json',JSON.stringify({userId:b.id,accessToken:b.token,venueId,venueName,positionId,positionName,organizations}),
  {flag:'wx',mode:0o600});
}
if(process.argv[2]==='--verify-invitation') {
 try {
  const {invitedEmail}=JSON.parse(await readFile('work/admin-device/fixture.json','utf8'));
  const {rowCount}=await pool.query(`SELECT 1 FROM users WHERE email=$1
   AND registered_via_profile_invitation AND email_verified_at IS NOT NULL`,[invitedEmail]);
  if(rowCount!==1) throw new Error('Android invitation did not produce one confirmed attributed registration');
  console.log('Android invitation: one confirmed attributed registration in PostgreSQL.');
 } finally {await pool.end();}
} else try {
 const f=await fixtures(pool,'admindevice');
 const login='device-owner';
 await bootstrapAdmin(pool,key,login,password,factor);
 await write('/login',{login,...await proof()},'POST');
 const breweryId=randomUUID(),positionId=randomUUID(),venueId=randomUUID(),sectionId=randomUUID(),eventId=randomUUID(),badgeId=randomUUID();
 const source='Синтетическая проверка KraPiva Admin';
 const registry={positionName:'Пиво из панели',venueName:'Заведение из панели',eventTitle:'Мероприятие из панели',
  badgeTitle:'Медаль из панели',itemName:'Предмет из панели',notice:'Объявление из панели',
  venueDescription:'Описание из панели',breweryTelegram:'https://t.me/krapiva_synthetic'};
 await write('/work/breweries/'+breweryId,{version:'',name:'Пивоварня из панели',country:null,city:null,address:null,website:null,
  description:null,source,verified:true,socialLinks:{telegram:registry.breweryTelegram}});
 await write('/work/catalog/'+positionId,{version:'',name:registry.positionName,breweryId,styleName:null,abv:5,ibu:null,
  description:null,packaging:'Банка',volumeMl:500,edition:null,variant:null,source,barcodes:[],published:true});
 const venue=await write('/work/venues/'+venueId,{version:0,name:registry.venueName,type:'bar',city:'Тестоград',country:null,address:null,source,
  latitude:null,longitude:null,coordinatesSource:null,imageAssetId:null,imageSource:null,rightsConfirmed:false,testOnly:false,
  verified:true,openingHours:null,contacts:null,menuNotice:null,description:registry.venueDescription,operatingState:'temporary_closed'});
 const price=150;
 await write('/work/venues/'+venueId+'/menu',{expectedRevision:0,source,sections:[{id:sectionId,name:'Основное'}],
  items:[{positionId,sectionId,ordinal:0,price,currency:'RUB',volumeMl:500,servingFormat:'Бокал',available:true}]});
 await write('/work/venues/'+venueId+'/menu/publish',{version:1,...await proof()},'POST');
 const startsAt=new Date(Date.now()+3600_000).toISOString(),endsAt=new Date(Date.now()+86_400_000).toISOString();
 await write('/work/events/'+eventId,{version:0,venueId,title:registry.eventTitle,description:source,source,
  organizer:null,startsAt,endsAt,adminState:'published'});
 const breweryEventId=randomUUID();
 await write('/work/events/'+breweryEventId,{version:0,venueId:null,breweryId,title:'Событие пивоварни',
  description:source,source,organizer:'Тестовый организатор',minimumAge:21,address:'Адрес с афиши',startsAt,endsAt,adminState:'published'});
 const eventPng=await sharp({create:{width:24,height:24,channels:3,background:'#5478a1'}}).png().toBuffer();
 const photoIds=[];
 for(let index=0;index<2;index++) {
  const photo=await write('/work/venues/'+venueId+'/photos',{version:venue.version+index,
   contentType:'image/png',file:eventPng.toString('base64'),source,rightsConfirmed:true},'POST');
  photoIds.push(photo.id);
 }
 const eventArt=await write('/work/events/'+breweryEventId+'/image',{
  contentType:'image/png',file:eventPng.toString('base64'),source,rightsConfirmed:true,
 },'POST');
 await write('/work/badges/'+badgeId,{version:0,venueId,eventId,title:registry.badgeTitle,description:source,
  startsAt,endsAt,active:true});
 await pool.query("UPDATE users SET created_at=now()-interval '3 days' WHERE id=$1",[f.a.id]);
 const customBadgeId=randomUUID();
 await write('/work/badges/'+customBadgeId+'/rule',{version:0,title:'Памятная медаль из панели',description:source,
  category:'memorial',rarity:'rare',condition:'anniversary',target:2,partnerRewardId:null,
  startsAt:new Date(Date.now()-86400_000).toISOString(),endsAt,hidden:true,active:true,...await proof()});
 const itemId='admin_device_art';
 const art=(await sharp({create:{width:24,height:24,channels:4,background:'#77a953'}}).webp().toBuffer()).toString('base64');
 const item={name:registry.itemName,description:source,kind:'decor',category:'decor',rarity:'common',
  slots:['table_top'],enabled:true,availableFrom:null,availableUntil:null,partnerId:null,eventId};
 const draft=await write('/work/pets/shop/'+itemId,{...item,price:16,version:'',art,rightsConfirmed:true,...await proof()});
 await write('/work/pets/shop/'+itemId,{...item,price:22,version:draft.version,...await proof()});
 await write('/announcements/'+randomUUID(),{version:0,title:registry.notice,body:source,kind:'release',required:true,
  audience:'all',state:'published',startsAt:new Date(Date.now()-5_000).toISOString(),endsAt:null,...await proof()});
 const recommendedBuild=999999999;
 const normalizedImage=await sharp({create:{width:24,height:24,channels:3,background:'#74a466'}}).png().toBuffer();
 const authorHeaders={authorization:'Bearer '+f.b.token};
 const upload=await fetch(origin+'/v1/media',{method:'POST',
  headers:{...authorHeaders,'content-type':'image/png'},body:normalizedImage});
 if(upload.status!==201) throw new Error('Synthetic photo upload failed ('+upload.status+')');
 const photo=await upload.json();
 await pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1",[f.b.id]);
 const friendship='/v1/friend-requests/'+randomUUID();
 const invited=await fetch(origin+friendship,{method:'PUT',
  headers:{authorization:'Bearer '+f.a.token,'content-type':'application/json'},body:JSON.stringify({userId:f.b.id}),
 });
 const joined=await fetch(origin+friendship+'/decision',{method:'PUT',
  headers:{...authorHeaders,'content-type':'application/json'},body:JSON.stringify({status:'accepted'}),
 });
 if(!invited.ok||!joined.ok) throw new Error('Synthetic friendship could not be prepared');
 const posted=await fetch(origin+'/v1/checkins',{method:'POST',
  headers:{...authorHeaders,'content-type':'application/json','idempotency-key':randomUUID()},
  body:JSON.stringify({positionId,ratingQuarters:null,body:source,occurredAt:new Date().toISOString(),
   visibility:'public',mediaIds:[photo.id],companionIds:[f.a.id]}),
 });
 if(posted.status!==201) throw new Error('Synthetic check-in for photo report failed ('+posted.status+')');
 const publicCheckin=(await posted.json()).id;
 const existingComment='Комментарий до отключения';
 const commented=await fetch(origin+'/v1/social/checkins/'+publicCheckin+'/comments/'+randomUUID(),{
  method:'PUT',headers:{...authorHeaders,'content-type':'application/json'},body:JSON.stringify({body:existingComment}),
 });
 if(!commented.ok) throw new Error('Synthetic comment failed ('+commented.status+')');
 await write('/settings',{version:1,reason:source,settings:{social:true,pets:true,nearby:true,minimum:0,recommended:recommendedBuild,comments:false},...await proof()},'POST');
 const reportId=randomUUID();
 const report=await fetch(origin+'/v1/reports/'+reportId,{method:'PUT',
  headers:{authorization:'Bearer '+f.a.token,'content-type':'application/json'},
  body:JSON.stringify({subjectType:'photo',subjectId:photo.id,reason:source}),
 });
 if(report.status!==200) throw new Error('Synthetic report failed ('+report.status+')');
 const question='Какой фрагмент фотографии требует проверки?';
 await write('/work/reports/'+reportId+'/questions',{version:1,question},'POST');
 const profileInvitation=await fetch(origin+'/v1/me/profile-invitations',{method:'POST',headers:authorHeaders});
 if(profileInvitation.status!==201) throw new Error('Synthetic profile invitation was not issued');
 const invitationUrl='krapiva://profiles/'+f.b.id+'?invite='+(await profileInvitation.json()).id;
 const invitedEmail='device-invite-'+randomUUID()+'@example.invalid';
 await mkdir('work/admin-device',{recursive:true});
 await writeFile('work/admin-device/fixture.json',JSON.stringify({
  ...registry,breweryId,positionId,venueId,eventId,breweryEventId,eventImageId:eventArt.id,customBadgeId,price:process.env.KRAPIVA_BUSINESS_ORIGIN===origin?260:price,itemId,itemPrice:22,recommendedBuild,photoIds,
  photoId:photo.id,question,publicCheckin,existingComment,userId:f.a.id,accessToken:f.a.token,invitationUrl,invitedEmail,
 }),{flag:'wx',mode:0o600});
 if(process.env.KRAPIVA_BUSINESS_ORIGIN===origin)
  await businessFixture({venueId,venueName:registry.venueName,breweryId,positionId,positionName:registry.positionName});
 console.log('Synthetic changes saved through KraPiva Admin; Android fixture ready.');
} finally {
 await pool.end();
}
