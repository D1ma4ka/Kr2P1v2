// Run from backend after npm run build. All rows go to a fresh throwaway database.
import assert from 'node:assert/strict';
import {testDatabase} from '../dist/test/database.js';
import {migrate} from '../dist/src/db/migrate.js';
import {fixtures} from '../dist/test/fixtures.js';
import {buildApp} from '../dist/src/app.js';
import {readConfig} from '../dist/src/config.js';

const db=await testDatabase();
const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
const queries=['ma','mas','master','bear','masterbear','MasterBear','@masterbear','ма','мастер','masterber','zznomatches','an'];
const p95=values=>values.sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1].toFixed(1);
try {
 await migrate(db.pool);
 const url=await app.listen({host:'127.0.0.1',port:0});
 let previous=0;
 for(const n of [100,1000,10000,100000]) {
  const {a,b}=await fixtures(db.pool,String(n));
  if(!previous) await db.pool.query("UPDATE users SET handle='masterbear',display_name='Мастер Севера' WHERE id=$1",[b.id]);
  for(let start=previous+3;start<=n;start+=5000) await db.pool.query(`WITH added AS (
   INSERT INTO users(email,display_name,handle,adult_confirmed_at,email_verified_at)
   SELECT i||'@example.invalid', (ARRAY['Иван','Мария','Олег','Саша','Ирина','Ben','Joe','Anna','Tom','Max'])[1+i%10]||' '||substr(md5(i::text),1,8),
    (CASE WHEN i%80=0 THEN 'ma' ELSE 'u' END)||substr(md5(i::text),1,16),now(),now()
   FROM generate_series($1::int,$2::int) i RETURNING id
  ) INSERT INTO user_profiles(user_id,profile_visibility) SELECT id,'public' FROM added`,[start,Math.min(start+4999,n)]);
  await db.pool.query("UPDATE user_profiles SET profile_visibility='public' WHERE profile_visibility='private'");
  await db.pool.query('VACUUM ANALYZE users');
  await db.pool.query('ANALYZE user_profiles');
  const times=[],byQuery=new Map();
  async function get(q) {
   const start=performance.now();
   const res=await fetch(url+'/v1/users'+(q?'?q='+encodeURIComponent(q):''),{headers:{authorization:'Bearer '+a.token}});
   const body=await res.json();
   assert.equal(res.status,200,JSON.stringify(body.error));
   if(q==='masterbear')assert.equal(body.items[0].handle,'masterbear');
   return performance.now()-start;
  }
  await get('ma');
  for(let i=0;i<48;i+=2) await Promise.all(queries.slice(i%12,i%12+2).map(async q=>{
   const ms=await get(q);
   times.push(ms);
   byQuery.set(q,[...(byQuery.get(q)??[]),ms]);
  }));
  console.log({n,requests:times.length,p95:p95(times),max:times.at(-1).toFixed(1),
    byQuery:Object.fromEntries([...byQuery].map(([q,t])=>[q,p95(t)])),recommendMs:(await get()).toFixed(1)});
  previous=n;
 }
} finally { await app.close();await db.close(); }
