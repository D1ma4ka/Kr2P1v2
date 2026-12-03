import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('P12 catalog baseline upgrade retains accounts, rooms, inventory and Business data',async t=>{
  const db=await testDatabase();
  const directory=await mkdtemp(join(tmpdir(),'krapiva-p12-upgrade-'));
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
  t.after(async()=>{await app.close();await db.close();await rm(directory,{force:true,recursive:true});});
  await cp('migrations',directory,{recursive:true,filter:path=>!/\/\d{3}_.*\.sql$/.test(path)||path.split('/').at(-1)!.slice(0,3)<'059'});
  await migrate(db.pool,directory);
  const {a,b,position}=await fixtures(db.pool);
  const pet=randomUUID(),item=randomUUID(),venue=randomUUID(),section=randomUUID(),post=randomUUID(),business=randomUUID();
  await db.pool.query("UPDATE users SET handle='upgrade_owner',email_verified_at=now() WHERE id=$1",[a.id]);
  await db.pool.query("INSERT INTO checkins(user_id,position_id,occurred_at,rating_quarters,visibility,body) VALUES($1,$2,now(),17,'private','Сохранённая запись')",[a.id,position]);
  await db.pool.query("INSERT INTO kra_pets(id,user_id,definition_id,name,origin) VALUES($1,$2,'starter_nettle','Старая Крапивка','starter')",[pet,a.id]);
  await db.pool.query('INSERT INTO kra_rooms(user_id,active_pet_id) VALUES($1,$2)',[a.id,pet]);
  await db.pool.query('INSERT INTO kra_wallets(user_id,balance) VALUES($1,73)',[a.id]);
  await db.pool.query(`INSERT INTO kra_item_definitions(id,name,kind,category,rarity,slots,compatible_pets,render)
    VALUES('upgrade_shirt','Старая тестовая футболка','wear','clothing','common',ARRAY['body'],ARRAY['starter_nettle'],'{}')`);
  await db.pool.query("INSERT INTO kra_items(id,user_id,definition_id,source) VALUES($1,$2,'upgrade_shirt','purchase')",[item,a.id]);
  await db.pool.query("INSERT INTO kra_equipped(user_id,pet_id,slot,item_id) VALUES($1,$2,'body',$3)",[a.id,pet,item]);
  await db.pool.query("INSERT INTO venues(id,name,type,city,source,status) VALUES($1,'Синтетическое заведение','bar','Тестоград','Тест','verified')",[venue]);
  await db.pool.query('INSERT INTO organization_subscriptions(user_id,venue_id,news) VALUES($1,$2,false)',[b.id,venue]);
  await db.pool.query(`INSERT INTO business_verification_reviews(id,venue_id,state,source,note) VALUES($1,$2,'verified','Тест','Тест')`,[business,venue]);
  await db.pool.query("INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,'owner')",[business,a.id]);
  await db.pool.query(`INSERT INTO venue_menus(venue_id,state,revision,source,updated_by)
    VALUES($1,'draft',2,'Синтетический черновик',$2),($1,'published',1,'Синтетическое меню',$2)`,[venue,a.id]);
  await db.pool.query(`INSERT INTO venue_menu_sections(venue_id,state,id,name,ordinal)
    VALUES($1,'draft',$2,'Полка',0),($1,'published',$2,'Полка',0)`,[venue,section]);
  await db.pool.query(`INSERT INTO venue_menu_items(venue_id,state,position_id,section_id,ordinal,price,currency,available)
    VALUES($1,'draft',$2,$3,0,350,'RUB',true),($1,'published',$2,$3,0,300,'RUB',true)`,[venue,position,section]);
  await db.pool.query(`INSERT INTO business_posts(id,business_id,author_id,kind,title,body,state,published_at)
    VALUES($1,$2,$3,'news','Старая публикация','Сохранённый текст','published',now())`,[post,business,a.id]);
  await migrate(db.pool);
  await migrate(db.pool);
  assert.equal((await app.inject('/health/ready')).statusCode,200);

  const get=async(url:string,token=a.token)=>{
    const response=await app.inject({url,headers:{authorization:'Bearer '+token}});
    assert.equal(response.statusCode,200,response.body);
    return response.json();
  };
  assert.equal((await get('/v1/me')).handle,'upgrade_owner');
  assert.equal((await get('/v1/me')).userId,a.id);
  const saved=(await db.pool.query('SELECT rating_quarters,body FROM checkins WHERE user_id=$1',[a.id])).rows[0];
  assert.deepEqual(saved,{rating_quarters:17,body:'Сохранённая запись'});
  const room=(await get('/v1/pets/state'));
  assert.equal(room.pet.id,pet);
  assert.equal(room.balance,73);
  assert.ok(room.inventory.some((entry:{id:string})=>entry.id===item));
  assert.equal((await db.pool.query('SELECT item_id FROM kra_equipped WHERE user_id=$1 AND pet_id=$2',[a.id,pet])).rows[0].item_id,item);
  assert.equal((await db.pool.query('SELECT news FROM organization_subscriptions WHERE user_id=$1 AND venue_id=$2',[b.id,venue])).rows[0].news,false);
  const entries=(await db.pool.query('SELECT state,price::float8 AS price FROM venue_menu_items WHERE venue_id=$1 ORDER BY state',[venue])).rows;
  assert.deepEqual(entries,[{state:'draft',price:350},{state:'published',price:300}]);
  assert.equal((await db.pool.query('SELECT body FROM business_posts WHERE id=$1 AND state=\'published\'',[post])).rows[0].body,'Сохранённый текст');
  assert.equal((await db.pool.query("SELECT role FROM business_members WHERE user_id=$1 AND business_id=$2",[a.id,business])).rows[0].role,'owner');
});
