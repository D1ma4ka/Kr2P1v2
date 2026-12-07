// Explicit local-only fixture. Never called by startup/migrations, no real company seed.
import {access,readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createPool} from '../backend/dist/src/db/pool.js';
import {transaction} from '../backend/dist/src/db/pool.js';
import {hashPassword} from '../backend/dist/src/identity/passwords.js';
if(process.env.NODE_ENV!=='development'||new URL(process.env.DATABASE_URL).hostname!=='127.0.0.1')throw Error('Local development fixtures only');
try {await access('work/p7/android-fixture.json');throw Error('Fixture exists; reuse it');}catch(e){if(e.code!=='ENOENT')throw e;}
const db=createPool(process.env.MIGRATION_DATABASE_URL);
try {
 const result=await transaction(db,async client=>{
  const password='P7-'+randomUUID()+'!',email='p7-'+randomUUID()+'@example.invalid';
  const handle='p7_'+randomUUID().replaceAll('-','').slice(0,12);
  const uid=(await client.query("INSERT INTO users(email,display_name,password_hash,adult_confirmed_at,email_verified_at,handle)VALUES($1,'P7 Synthetic tester',$2,now(),now(),$3)RETURNING id",[email,await hashPassword(password),handle])).rows[0].id;
  await client.query('INSERT INTO user_profiles(user_id)VALUES($1)',[uid]);
  const places=[];
  for(let i=0;i<12;i++) {
   const row=(await client.query(`INSERT INTO venues(name,type,city,address,source,latitude,longitude,coordinates_source,coordinates_verified_at,status,is_test)
    VALUES($1,$2,'P7 Synthetic city','Synthetic address — not a real business','Isolated P7 fixture; not a real business',$3,$4,'Synthetic test coordinates; not surveyed',now(),'verified',true)RETURNING id`,
    ['P7 Synthetic '+i,i%2?'beer_shop':'bar',55.75+(i%3)*0.001,37.61+Math.floor(i/3)*0.001])).rows[0];places.push(row.id);
  }
  const event=(await client.query(`INSERT INTO discovery_events(id,venue_id,title,description,source,starts_at,ends_at,published)
    VALUES($1,$2,'Synthetic P10.3 event','Isolated device acceptance event','Synthetic fixture',
      now(),now()+interval '1 day',true) RETURNING id,starts_at,ends_at`,[randomUUID(),places[0]])).rows[0];
  // Exact example supplied in FR-109, NOT externally confirmed. Deliberately no coordinates/photo.
  const craft=(await client.query(`INSERT INTO venues(name,type,city,address,source,status,is_test)VALUES('Craft Republic','bar','Москва','Малый Гнездниковский переулок, 9с7, Москва, 125009','TEST ONLY: example from FR-109; current existence/address not externally confirmed','verified',true)RETURNING id`)).rows[0].id;
  const positions=[];
  for(let i=0;i<5;i++) {
   const br=(await client.query("INSERT INTO breweries(name,source,verification_status)VALUES($1,'Isolated test','verified')RETURNING id",['P7 Synthetic brewery '+i])).rows[0].id;
   const st=(await client.query('INSERT INTO styles(name)VALUES($1)RETURNING id',['P7 Synthetic style '+randomUUID()])).rows[0].id;
   const rel=(await client.query("INSERT INTO beer_releases(brewery_id,name,style_id)VALUES($1,$2,$3)RETURNING id",[br,'P7 Synthetic position '+i,st])).rows[0].id;
   positions.push((await client.query("INSERT INTO beer_positions(release_id,source,status,verified_at)VALUES($1,'Isolated P7 fixture','verified',now())RETURNING id",[rel])).rows[0].id);
  }
  if(process.env.P132_PLACES_CONTENT==='1') {
   const badge=randomUUID(),section=randomUUID();
   const {rows:[owner]}=await client.query(`INSERT INTO users(email,display_name,adult_confirmed_at,email_verified_at)
     VALUES($1,'P13.2 Synthetic venue owner',now(),now()) RETURNING id`,[`p132-owner-${randomUUID()}@example.invalid`]);
   const {rows:[business]}=await client.query(`INSERT INTO business_verification_reviews(venue_id,state,source,note)
     VALUES($1,'verified','Isolated P13.2 fixture','Synthetic partner venue') RETURNING id`,[places[0]]);
   await client.query(`INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,'owner')`,[business.id,owner.id]);
   await client.query(`INSERT INTO badge_rules(id,metric,target,title,description,icon_key,active)
     VALUES($1,'local_attendance',1,'P13.2 Synthetic local award','Isolated attendance badge','people',true)`,[badge]);
   await client.query(`INSERT INTO local_badge_targets(rule_id,venue_id,event_id,starts_at,ends_at)
     VALUES($1,$2,$3,$4,$5)`,[badge,places[0],event.id,event.starts_at,event.ends_at]);
   await client.query(`INSERT INTO venue_menus(venue_id,state,revision,source,updated_by)
     VALUES($1,'published',1,'Synthetic P13.2 venue menu',$2)`,[places[0],owner.id]);
   await client.query("INSERT INTO venue_menu_sections VALUES($1,'published',$2,'Synthetic P13.2 menu section',0)",[places[0],section]);
   await client.query(`INSERT INTO venue_menu_items(venue_id,state,section_id,position_id,ordinal,available)
     VALUES($1,'published',$2,$3,0,true)`,[places[0],section,positions[0]]);
  }
  return {email,password,userId:uid,venueIds:places,craftExampleId:craft,positionId:positions[0],positionIds:positions,requestIds:positions.map(()=>randomUUID()),occurredAt:new Date().toISOString()};
 });
 if(process.env.P132_BADGE_ICON==='1') {
  const api='http://127.0.0.1:53000/v1';
  const login=await fetch(api+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({email:result.email,password:result.password})});
  if(!login.ok) throw Error('Synthetic badge fixture could not sign in');
  const authorization='Bearer '+(await login.json()).accessToken;
  const upload=await fetch(api+'/media',{method:'POST',headers:{Authorization:authorization,'Content-Type':'image/png'},
   body:await readFile('assets/brand/avatar.png')});
  if(!upload.ok) throw Error('Synthetic badge image could not be uploaded');
  const {id:asset}=await upload.json();
  await transaction(db,async client=>{
   const approved=await client.query("UPDATE media_assets SET moderation_status='approved' WHERE id=$1 AND owner_id=$2",[asset,result.userId]);
   if(approved.rowCount!==1) throw Error('Synthetic badge image could not be approved');
   const badge=await client.query("UPDATE badge_rules SET image_asset_id=$1 WHERE id='70000000-0000-4000-8000-000000000005'",[asset]);
   if(badge.rowCount!==1) throw Error('Synthetic badge image could not be linked');
  });
 }
 if(process.env.P132_EDITOR_CHOICES==='1') {
  const owner=JSON.parse(await readFile('work/p4-android.json','utf8'));
  const base='http://127.0.0.1:53000/v1';
  async function json(path, method, body, token) {
   const headers={'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})};
   const response=await fetch(base+path,{method,headers,body:JSON.stringify(body)});
   if(!response.ok) throw Error(`Synthetic editor fixture failed: ${method} ${path} ${response.status}`);
   return response.json();
  }
  const author=await json('/auth/login','POST',{email:owner.email,password:owner.password});
  const friend=await json('/auth/login','POST',{email:result.email,password:result.password});
  async function setProfileVisibility(token, profileVisibility) {
   const profile=await json('/me','GET',undefined,token);
   await json('/me/profile','PATCH',{
    version:profile.version,profileVisibility,genderVisibility:'private',
    firstName:null,lastName:null,country:null,city:null,bio:null,gender:null,
   },token);
  }
  await setProfileVisibility(author.accessToken,'friends');
  await setProfileVisibility(friend.accessToken,'public');
  const path='/friend-requests/'+randomUUID();
  await json(path,'PUT',{userId:friend.userId},author.accessToken);
  await json(path+'/decision','PUT',{status:'accepted'},friend.accessToken);
 }
 await writeFile('work/p7/android-fixture.json',JSON.stringify(result),{flag:'wx',mode:0o600});
 console.log('Local synthetic fixture saved to ignored work/p7/android-fixture.json; credentials not printed');
}finally {await db.end();}
