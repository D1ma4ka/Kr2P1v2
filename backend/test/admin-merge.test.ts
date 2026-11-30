import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('catalog merge preview and rollback preserve checkins, wishlists and barcodes',async t=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const f=await fixtures(db.pool);
 const {rows}=await db.pool.query(`INSERT INTO beer_positions(release_id,source,status,verified_at)
  SELECT release_id,source,status,verified_at FROM beer_positions WHERE id=$1 RETURNING id`,[f.position]);
 const duplicate=rows[0].id, canonical=f.position;
 const checkin=(await db.pool.query('INSERT INTO checkins(user_id,position_id,occurred_at) VALUES($1,$2,now()) RETURNING id',[f.a.id,duplicate])).rows[0].id;
 await db.pool.query('INSERT INTO wishlist_items(user_id,position_id) VALUES($1,$2),($1,$3),($4,$2)',[f.a.id,duplicate,canonical,f.b.id]);
 await db.pool.query("INSERT INTO barcode_mappings(position_id,gtin,source,status) VALUES($1,'04006381333931','Синтетика','verified')",[duplicate]);
 const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url'),origin='http://127.0.0.1:53000';
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
 t.after(async()=>{await app.close();await db.close();});
 await bootstrapAdmin(db.pool,key,'owner',password,factor);
 let time=Date.now();
 t.mock.method(Date,'now',()=>time);
 const proof=()=>({password,code:factorCode(factor,Math.floor(time/30_000))});
 const next=()=>{time+=30_000;return proof();};
 let cookie='';
 const request=async(method:'GET'|'POST',url:string,status=200,body?:object)=>{
  const response=await app.inject({url,method,headers:url.startsWith('/v1/')?{authorization:'Bearer '+f.a.token}:{origin,cookie},
   ...(body?{payload:body}:{})});
  assert.equal(response.statusCode,status,response.body);
  return response;
 };
 cookie=String((await request('POST','/admin/api/login',204,{login:'owner',...proof()})).headers['set-cookie']).split(';')[0]!;
 const path='/admin/api/work/catalog/'+duplicate+'/merge';
 const preview=(await request('GET',path+'?target='+canonical)).json();
 assert.deepEqual(preview.counts,{checkins:1,wishlist:2,barcodes:1,proposals:0,aliases:0,menus:0});
 const body={review:preview.review,target:canonical,reason:'Проверка безопасного объединения'};
 await request('POST',path,200,{...next(),...body});
 assert.equal((await request('GET','/v1/positions/'+duplicate)).json().id,canonical);
 assert.equal((await db.pool.query('SELECT position_id FROM checkins WHERE id=$1',[checkin])).rows[0].position_id,canonical);
 assert.equal((await request('GET',path)).json().canRestore,true);
 await request('POST',path+'/restore',200,{...next(),reason:'Восстановление'});
 assert.equal((await request('GET','/v1/positions/'+duplicate)).json().id,duplicate);
 assert.equal((await db.pool.query('SELECT position_id FROM checkins WHERE id=$1',[checkin])).rows[0].position_id,duplicate);
 assert.equal((await db.pool.query('SELECT 1 FROM wishlist_items')).rowCount,3);
 assert.equal((await db.pool.query("SELECT position_id FROM barcode_mappings WHERE gtin='04006381333931'")).rows[0].position_id,duplicate);
 const again=(await request('GET',path+'?target='+canonical)).json();
 await request('POST',path,200,{...next(),...body,review:again.review});
 await db.pool.query('UPDATE checkins SET version=version+1 WHERE id=$1',[checkin]);
 await request('POST',path+'/restore',409,{...next(),reason:'Конфликт восстановления'});
 assert.equal((await request('GET','/v1/positions/'+duplicate)).json().id,canonical);
});
