import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {databaseReady} from '../src/db/readiness.js';
import {testDatabase} from './database.js';
import {withServer} from './with-server.js';
import {fixtures} from './fixtures.js';

test('venue menus: role delegation, venue isolation, publication, ratings, and package identity', async () => {
 const db = await testDatabase();
 const app = buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
 try {
  await migrate(db.pool);
  const {a,b,position} = await fixtures(db.pool);
  const operator = (await fixtures(db.pool,'operator')).b;
  const first = randomUUID(), second = randomUUID(), sectionId = randomUUID();
  await db.pool.query(`INSERT INTO venues(id,name,type,city,source,status)
   VALUES ($1,'Test first','bar','Test city','Isolated fixture','verified'),
          ($2,'Test second','bar','Test city','Isolated fixture','verified')`,[first,second]);
  await db.pool.query("UPDATE users SET role='moderator' WHERE id=$1",[a.id]);
  await db.pool.query("UPDATE beer_positions SET packaging='can' WHERE id=$1",[position]);
  const bottle = (await db.pool.query(`INSERT INTO beer_positions(release_id,source,status,packaging)
   SELECT release_id,'Isolated fixture','verified','bottle' FROM beer_positions WHERE id=$1 RETURNING id`,[position])).rows[0].id as string;
  const path = (venue: string) => '/v1/venues/'+venue+'/menu';
  async function call(url: string, token: string, method: 'GET'|'PUT'|'POST'|'DELETE' = 'GET', payload?: object, status = 200) {
   const res = await app.inject({url,method,headers:{authorization:'Bearer '+token},...(payload ? {payload} : {})});
   assert.equal(res.statusCode,status,res.body);
   return res.json();
  }
  const grant = (user: string) => '/v1/moderation/venues/'+first+'/menu/operators/'+user;
  const offer = {sectionId,ordinal:0,price:3.25,currency:'EUR',volumeMl:330,servingFormat:'can',available:true};
  const draft = {expectedRevision:0,source:'Isolated fixture',sections:[{id:sectionId,name:'Test menu'}],
   items:[{positionId:position,...offer},{positionId:bottle,...offer,ordinal:1,available:false}]};
  assert.equal((await app.inject({url:path(first)})).statusCode,401);
  assert.equal((await call(path(first),b.token)).menu,null);
  await call(grant(b.id),b.token,'PUT',{role:'owner'},403);
  await call(grant(operator.id),a.token,'PUT',{role:'operator'});
  await call(path(second)+'/draft',operator.token,'PUT',draft,403);
  await call(path(first)+'/draft',b.token,'PUT',draft,403);
  await call(path(first)+'/draft',operator.token,'PUT',{...draft,items:[draft.items[0]!,draft.items[0]!]},422);
  await call(path(first)+'/draft',operator.token,'PUT',{...draft,items:[{...draft.items[0],currency:null}]},422);
  const oversized = Array.from({length:251}, () => ({...draft.items[0],positionId:randomUUID()}));
  await call(path(first)+'/draft',operator.token,'PUT',{...draft,items:oversized},400);
  await call(path(first)+'/draft',operator.token,'PUT',{...draft,items:[draft.items[0],{...draft.items[1],positionId:randomUUID()}]},422);
  assert.equal((await call(path(first)+'/draft',operator.token)).menu,null);
  const writes = await Promise.all([1,2].map(() => app.inject({
   url:path(first)+'/draft',method:'PUT',headers:{authorization:'Bearer '+operator.token},payload:draft,
  })));
  assert.deepEqual(writes.map(res => res.statusCode).sort(),[200,409]);
  assert.equal((await call(path(first)+'/draft',operator.token)).menu.items.length,2);
  await call(path(first)+'/draft',b.token,'GET',undefined,403);
  assert.equal((await call(path(first),b.token)).menu,null);
  // Marker details and the list must expose only a published menu, never an operator's draft.
  async function checkMenuLinks(firstPublished: boolean, secondPublished: boolean) {
   const venues = (await call('/v1/venues?city=Test%20city',b.token)).items as {id:string;hasMenu:boolean}[];
   for (const [id,published] of [[first,firstPublished],[second,secondPublished]] as const) {
    assert.equal(venues.find(row => row.id===id)?.hasMenu,published);
    assert.equal((await call('/v1/venues/'+id,b.token)).hasMenu,published);
   }
  }
  await checkMenuLinks(false,false);
  await call(path(first)+'/publish',operator.token,'POST',{expectedRevision:1});
  await call(path(second)+'/draft',a.token,'PUT',{...draft,items:[draft.items[1]!]});
  await checkMenuLinks(true,false);
  await call(path(second)+'/publish',a.token,'POST',{expectedRevision:1});
  await checkMenuLinks(true,true);
  assert.deepEqual((await call(path(second),b.token)).menu.items.map((i:{positionId:string})=>i.positionId),[bottle]);
  // One catalog position, two servings. A legacy GET → PUT → publish only knows the primary.
  const primary={offerId:bottle,price:3.25,currency:'EUR',volumeMl:330,servingFormat:'can',available:false};
  const extra={...primary,offerId:randomUUID(),volumeMl:500,price:5,available:true};
  const multi={...draft,expectedRevision:1,items:[{...draft.items[1]!,offers:[primary,extra]}]};
  await call(path(second)+'/draft',a.token,'PUT',{...multi,items:[{...multi.items[0],offers:[primary,primary]}]},422);
  await call(path(second)+'/draft',a.token,'PUT',multi);
  const old=(await call(path(second)+'/draft',a.token)).menu.items[0];
  assert.deepEqual(old.offers,[primary,extra]);
  await call(path(second)+'/draft',a.token,'PUT',{...draft,expectedRevision:2,items:[]},409);
  await call(path(second)+'/draft',a.token,'PUT',{...draft,expectedRevision:2,items:[{
   positionId:old.positionId,sectionId:old.sectionId,ordinal:old.ordinal,price:4,currency:old.currency,
   volumeMl:old.volumeMl,servingFormat:old.servingFormat,available:old.available}]});
  for(let i=0;i<2;i++) await call(path(second)+'/publish',a.token,'POST',{expectedRevision:3});
  const updated=(await call(path(second),b.token)).menu.items;
  assert.equal(updated.length,1);
  assert.deepEqual(updated[0].offers,[{...primary,price:4},extra]);
  assert.equal(updated[0].price,4);
  await withServer(db.url, async origin => {
   const api = await fetch(origin+path(second), {headers:{authorization:'Bearer '+b.token}});
   assert.equal(api.status,200);
   const {menu} = await api.json() as {menu:{items:typeof updated}};
   assert.equal(menu.items.length,1);
   assert.equal(menu.items[0].positionId,bottle);
   assert.deepEqual(menu.items[0].offers,[{...primary,price:4},extra]);
   assert.equal(menu.items[0].volumeMl,330);
   assert.equal(menu.items[0].price,4);
   const page = await fetch(origin+'/business/menu/'+second);
   assert.equal(page.status,200);
   const html = (await page.text()).replace(/\s+/g,' ');
   assert.equal(html.match(/class="public-position"/g)?.length,1);
   assert.match(html,/<p>330 мл[^<]*4,00 €[^<]*Сейчас нет в наличии<\/p>/);
   assert.match(html,/<p>500 мл[^<]*5,00 €<\/p>/);
   assert.ok(!html.includes('3,25 €'));
  }, true);
  await db.pool.query(`INSERT INTO checkins(user_id,position_id,rating_quarters,body,visibility,occurred_at)
   VALUES ($1,$2,20,'','private',now())`,[b.id,position]);
  const published = (await call(path(first),b.token)).menu;
  assert.equal(published.state,'published');
  assert.ok(Number.isFinite(Date.parse(published.updatedAt)));
  assert.deepEqual(published.items.map((i:{packaging:string})=>i.packaging),['can','bottle']);
  assert.equal(published.items[0].price,3.25);
  assert.equal(published.items[0].tried,true);
  assert.equal(published.items[1].tried,false);
  assert.equal(published.items[0].averageRating,5);
  assert.equal(published.items[0].publicAverageRating,null);
  assert.equal(published.items[0].ratedCheckins,1);
  assert.equal(published.items[0].personalCheckins,1);
  assert.equal(published.items[0].personalAverageRating,5);
  assert.equal(published.items[1].personalAverageRating,null);
  assert.equal(published.items[1].personalCheckins,0);
  assert.equal(published.items[1].ibu,null);
  assert.equal(published.items[0].name,published.items[1].name);
  const other = (await call(path(first),operator.token)).menu;
  assert.equal(other.items[0].averageRating,null);
  assert.equal(other.items[0].tried,false);
  assert.equal(other.items[0].personalCheckins,0);
  assert.equal(other.items[0].personalAverageRating,null);
  assert.equal(other.items[0].ratedCheckins,0);
  await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1",[b.id]);
  await db.pool.query(`INSERT INTO checkins(user_id,position_id,rating_quarters,body,visibility,occurred_at)
   VALUES ($1,$2,12,'','public',now())`,[b.id,position]);
  const withPublicRating = (await call(path(first),b.token)).menu.items[0];
  assert.equal(withPublicRating.averageRating,4);
  assert.equal(withPublicRating.publicAverageRating,3);
  await db.pool.query("UPDATE beer_positions SET status='rejected' WHERE id=$1",[bottle]);
  assert.deepEqual((await call(path(first),b.token)).menu.items.map((i:{positionId:string})=>i.positionId),[position]);
  await db.pool.query("UPDATE beer_positions SET status='verified' WHERE id=$1",[bottle]);
  await call(path(first)+'/draft/items/'+position,operator.token,'PUT',{...offer,expectedRevision:1,available:false});
  await call(path(first)+'/draft/items/'+bottle+'?expectedRevision=2',operator.token,'DELETE');
  assert.equal((await call(path(first),b.token)).menu.items.length,2);
  await call(path(first)+'/publish',operator.token,'POST',{expectedRevision:1},409);
  await call(path(first)+'/publish',operator.token,'POST',{expectedRevision:3});
  assert.equal((await call(path(first),b.token)).menu.items[0].available,false);
  await call(path(first)+'/draft',operator.token,'PUT',{...draft,expectedRevision:3,items:[]});
  await call(path(first)+'/publish',operator.token,'POST',{expectedRevision:4});
  assert.deepEqual((await call(path(first),b.token)).menu.items,[]);
  await call(grant(operator.id),a.token,'PUT',{role:null});
  await call(path(first)+'/draft',operator.token,'PUT',{...draft,expectedRevision:4},403);
  await db.pool.query("UPDATE venues SET status='hidden' WHERE id=$1",[first]);
  await call(path(first),b.token,'GET',undefined,404);
 } finally {
  await app.close();
  await db.close();
 }
});

test('serving labels support litres and millilitres without changing unknown or conflicting values', async () => {
 const {servingParts}=await import('../src/menus/serving.js');
 const read=(servingFormat:string,volumeMl:number|null=null)=>servingParts({volumeMl,servingFormat});
 assert.deepEqual(read('0.33L Can'),read('330 мл · Can'));
 assert.deepEqual(read('1 л с собой'),{volumeMl:1000,servingFormat:'с собой'});
 assert.deepEqual(read('250ml'),{volumeMl:250,servingFormat:null});
 assert.deepEqual(read('375ml Bottle',375),{volumeMl:375,servingFormat:'Bottle'});
 assert.deepEqual(read('0.5l Draft',250),{volumeMl:250,servingFormat:'0.5l Draft'});
 for(const value of ['Pint','0,0001 л','0.5 ml','1 litre','500mlTap','0 ml','200 L'])
  assert.deepEqual(read(value),{volumeMl:null,servingFormat:value});
});

test('077 → 078 → 079 preserves profiles, friendship, checkins and both menu snapshots', async () => {
 const {mkdtemp, readdir, copyFile, rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const directory=await mkdtemp(join(tmpdir(),'krapiva-before-078-'));
 const db=await testDatabase();
 try {
  for(const name of await readdir('migrations')) if(name<'078') await copyFile(join('migrations',name),join(directory,name));
  await migrate(db.pool,directory);
  const {a,b,position}=await fixtures(db.pool);
  await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE user_id=$1",[a.id]);
  await db.pool.query("INSERT INTO friendships(user_low,user_high) VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))",[a.id,b.id]);
  await db.pool.query("INSERT INTO checkins(user_id,position_id,occurred_at,rating_quarters) VALUES($1,$2,now(),17)",[a.id,position]);
  const snapshot=async()=>({
   profiles:(await db.pool.query("SELECT user_id,profile_visibility,version FROM user_profiles ORDER BY user_id")).rows,
   friends:(await db.pool.query("SELECT * FROM friendships")).rows,
   checkins:(await db.pool.query("SELECT * FROM checkins")).rows,
   menus:(await db.pool.query("SELECT venue_id,state,revision FROM venue_menus ORDER BY state")).rows,
  });
  const venue=randomUUID(), section=randomUUID();
  await db.pool.query("INSERT INTO venues(id,name,type,city,source,status) VALUES ($1,'Test','bar','Test','QA','verified')",[venue]);
  for(const state of ['draft','published']) {
   await db.pool.query("INSERT INTO venue_menus(venue_id,state,revision,source) VALUES($1,$2,3,'QA')",[venue,state]);
   await db.pool.query("INSERT INTO venue_menu_sections(venue_id,state,id,name,ordinal) VALUES($1,$2,$3,'Test',0)",[venue,state,section]);
   await db.pool.query(`INSERT INTO venue_menu_items(venue_id,state,section_id,position_id,ordinal,price,currency,volume_ml,serving_format,available)
      VALUES($1,$2,$3,$4,0,2.50,'EUR',330,'can',true)`,[venue,state,section,position]);
  }
  const old=await db.pool.query('SELECT * FROM venue_menu_items ORDER BY state');
  assert.equal(old.rowCount,2);
  const before=await snapshot();
  const ledger=async()=> (await db.pool.query("SELECT * FROM schema_migrations ORDER BY name")).rows;
  assert.equal((await ledger()).length,77);
  await copyFile('migrations/078_menu_servings.sql',join(directory,'078_menu_servings.sql'));
  await migrate(db.pool,directory);
  assert.equal((await ledger()).length,78);
  await assert.rejects(databaseReady(db.pool),/history differs/);
  const menu=async()=> (await db.pool.query('SELECT * FROM venue_menu_items ORDER BY state')).rows;
  assert.deepEqual(await menu(),old.rows.map(row=>({...row,extra_offers:[]})));
  const extra={offerId:randomUUID(),price:4,currency:'EUR',volumeMl:500,servingFormat:'can',available:true};
  await db.pool.query("UPDATE venue_menu_items SET extra_offers=$1::jsonb",[JSON.stringify([extra])]);
  const portions=await menu();
  await Promise.all([migrate(db.pool),migrate(db.pool)]);
  const applied=await ledger();
  assert.equal(applied[78].name,'079_people_search.sql');
  await migrate(db.pool);
  await databaseReady(db.pool);
  assert.deepEqual(await ledger(),applied);
  assert.deepEqual(await snapshot(),before);
  assert.deepEqual(await menu(),portions);
  assert.equal((await db.pool.query("SELECT * FROM user_profiles WHERE searchable")).rowCount,2);
  assert.equal((await db.pool.query(`SELECT indexrelid FROM pg_index WHERE indisvalid AND indisready
    AND indexrelid IN ('users_handle_trgm'::regclass,'users_people_pairs'::regclass)`)).rowCount,2);
 } finally {
  await db.close();
  await rm(directory,{recursive:true,force:true});
 }
});
