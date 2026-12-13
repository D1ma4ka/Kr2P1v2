import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('whole style family beyond page 1, independent counts, presets and stable sort ties',async()=>{
 const db=await testDatabase();
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
 try {
  await migrate(db.pool);
  const {a,b}=await fixtures(db.pool);
  const call=async(url:string,method:'GET'|'PUT'|'POST'|'DELETE'='GET',payload?:object,status=200,token=a.token)=>{
   const response=await app.inject({url,method,headers:{authorization:'Bearer '+token},...(payload?{payload}:{})});
   assert.equal(response.statusCode,status,url+' '+response.body.slice(0,180));
   return response.body?response.json():null;
  };
  await db.pool.query("UPDATE breweries SET country='RU'");
  await db.pool.query(`WITH styles_added AS (
   INSERT INTO styles(name) SELECT 'Lager - QA '||n FROM generate_series(1,53) n
    UNION ALL SELECT 'Tripel' RETURNING id,name
   ), releases AS (
    INSERT INTO beer_releases(brewery_id,name,style_id,abv,ibu)
    SELECT b.id,'Family '||s.name,s.id,CASE WHEN s.name LIKE '%3' THEN NULL ELSE 5 END,35
    FROM styles_added s CROSS JOIN breweries b RETURNING id
   ) INSERT INTO beer_positions(release_id,source,status,packaging,volume_ml)
     SELECT id,'fixture','verified','can',330 FROM releases`);
  const page=await call('/v1/styles?limit=50');
  assert.equal(page.items.length,50);
  const tail=await call('/v1/styles?limit=50&cursor='+page.nextCursor);
  assert.equal(tail.items.length,4);
  const directory=[...page.items,...tail.items];
  const lager=tail.items.find((x:{familyTitle:string})=>x.familyTitle==='Lager');
  const tripel=directory.find(x=>x.name==='Tripel');
  assert.equal(tripel.familyKey,'belgian-ales');
  const filters={styleFamilies:lager.familyKey,countries:'RU|DE',volumeMin:'330',ibuMax:'35',tried:'no',packaging:'can'};
  const query=new URLSearchParams(filters).toString();
  const first=await call('/v1/positions?limit=50&'+query);
  assert.equal(first.items.length,50);
  const rest=await call('/v1/positions?limit=50&'+query+'&cursor='+first.nextCursor);
  assert.equal(rest.items.length,3);
  assert.equal(new Set([...first.items,...rest.items].map(x=>x.id)).size,53);
  assert.equal((await call('/v1/positions?'+query+'&emptyGroups=styles')).items.length,0);
  assert.equal((await call('/v1/positions?'+query+'&styleIds='+tripel.id+'&q=Tripel')).items.length,1);
  assert.equal((await call('/v1/positions/countries','POST',{filters})).items[0].count,53);
  assert.equal((await call('/v1/positions/facet-counts','POST',{group:'styles',ids:[tripel.id, lager.id],filters})).items.length,2);
  await call('/v1/positions?styleIds='+directory.slice(0,21).map(x=>x.id).join(','),'GET',undefined,400);
  const list='/v1/me/catalog-filters', path=list+'/'+randomUUID(), copy=list+'/'+randomUUID();
  await call(path,'PUT',{name:'Семейство',filters});
  assert.equal((await call(list)).items.length,0);
  assert.equal((await call(list+'?families=1','GET',undefined,200,b.token)).items.length,0);
  const saved=(await call(list+'?families=1')).items[0];
  assert.deepEqual(saved.filters,filters);
  const changed=await call(path,'PUT',{name:'Семейство',filters:{...filters,ibuMax:'34'},version:saved.version});
  assert.equal((await call('/v1/positions?'+new URLSearchParams(changed.filters))).items.length,0);
  await call(copy,'PUT',{name:'Копия',filters});
  await call(path,'PUT',{name:'Другое имя',filters,version:changed.version});
  for(const key of [path,copy]) await call(key,'DELETE',undefined,204);
  assert.equal((await call(list+'?families=1')).items.length,0);
  for(const sort of ['abv','abv_desc','ibu','ibu_desc','name','name_desc','newest','oldest','rating','rating_asc','popular','popular_asc']) {
   const seen=new Set<string>();
   let cursor='',unknown=false;
   do {
    const result=await call('/v1/positions?limit=17&sort='+sort+(cursor?'&cursor='+cursor:''));
    for(const row of result.items) {
     assert.ok(!seen.has(row.id),sort); seen.add(row.id);
     if(sort.startsWith('abv')) {
      if(row.abv===null) unknown=true;
      else assert.ok(!unknown,sort+' must place missing ABV last');
     }
    }
    cursor=result.nextCursor;
   } while(cursor);
   assert.equal(seen.size,55,sort);
  }
 } finally {await app.close();await db.close();}
});
