import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import sharp from 'sharp';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {MediaService} from '../src/media/service.js';
import {FileStorage} from '../src/media/storage.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('catalog corrections preserve moderation, version history, validated evidence and reversible catalog data',async()=>{
 const db=await testDatabase(),dir=await mkdtemp(join(tmpdir(),'krapiva-corrections-'));
 await migrate(db.pool);
 const {a,b,position}=await fixtures(db.pool);
 const {a:outsider,position:otherPosition}=await fixtures(db.pool,'other');
 await db.pool.query("UPDATE users SET role='admin' WHERE id=$1",[b.id]);
 const media=new MediaService(db.pool,new FileStorage(dir));
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool,media);
 try {
  const call=async(url:string,token=a.token,method:'GET'|'PUT'|'POST'='GET',payload?:object,status=200)=>{
   const reply=await app.inject({url,method,headers:{authorization:`Bearer ${token}`},...(payload?{payload}:{})});
   assert.equal(reply.statusCode,status,`${method} ${url}: ${reply.body}`);
   return reply.json();
  };
  const submit=(id:string,body:object,expected=200)=>call('/v1/catalog-corrections/'+id,a.token,'PUT',body,expected);
  const decision=(id:string,version:number,action:string,value?:string,status=200)=>
   call('/v1/moderation/catalog-corrections/'+id+'/decision',b.token,'POST',
    {version,action,reason:'Verified through source',...(value===undefined?{}:{value})},status);
  const id=randomUUID(),body={targetType:'position',targetKey:position,field:'name',proposedValue:'Corrected beer',comment:'Printed label'};
  const original=await call('/v1/positions/'+position);
  const sent=await submit(id,body);
  assert.equal(sent.status,'pending');
  assert.equal(sent.beforeValue.name,original.name);
  assert.equal((await submit(id,body)).id,id);
  await submit(randomUUID(),body,409);
  await submit(randomUUID(),{...body,proposedValue:'Other',sourceUrl:'https://127.0.0.1/'},422);
  await submit(randomUUID(),{...body,proposedValue:'Other',sourceUrl:'javascript:alert(1)'},422);
  assert.equal((await call('/v1/positions/'+position)).name,original.name);
  await call('/v1/moderation/catalog-corrections',a.token,'GET',undefined,403);
  await call('/v1/moderation/catalog-corrections/'+id+'/decision',a.token,'POST',{version:1,action:'accepted',reason:'Denied'},403);
  assert.deepEqual((await call('/v1/me/catalog-corrections',outsider.token)).items,[]);
  await call('/v1/me/catalog-corrections/'+id+'/history',outsider.token,'GET',undefined,404);

  const stale=randomUUID();
  await submit(stale,{...body,proposedValue:'Another spelling'});
  assert.equal((await decision(id,1,'needs_info')).status,'needs_info');
  assert.equal((await call('/v1/me/catalog-correction-events')).items[0].action,'needs_info');
  await call('/v1/me/catalog-corrections/'+id+'/clarification',a.token,'POST',{version:2,note:'Photo of the current bottle'});
  assert.equal((await decision(id,3,'accepted')).status,'accepted');
  assert.equal((await call('/v1/positions/'+position)).name,'Corrected beer');
  await decision(stale,1,'accepted',undefined,409);
  await decision(stale,1,'rejected');
  assert.equal((await decision(id,4,'restored')).status,'rejected');
  assert.equal((await call('/v1/positions/'+position)).name,original.name);
  const edits=await call('/v1/moderation/catalog-corrections/'+id+'/history',b.token);
  assert.deepEqual(edits.items.map((row:{action:string})=>row.action),['restored','accepted','clarified','needs_info','submitted']);

  const gtin='2900000000018';
  await db.pool.query("INSERT INTO barcode_mappings(position_id,gtin,source,status) VALUES($1,'02900000000018','Synthetic','verified')",[position]);
  const barcode=randomUUID();
  await submit(barcode,{targetType:'barcode',targetKey:gtin,field:'packaging',proposedValue:'Another package'});
  assert.equal((await call('/v1/barcodes/lookup?kind=gtin&code='+gtin)).position.id,position);
  await decision(barcode,1,'accepted',otherPosition);
  assert.equal((await call('/v1/barcodes/lookup?kind=gtin&code='+gtin)).position.id,otherPosition);
  await decision(barcode,2,'restored');
  assert.equal((await call('/v1/barcodes/lookup?kind=gtin&code='+gtin)).position.id,position);

  const image=await sharp({create:{width:24,height:24,channels:3,background:'#718247'}}).png().toBuffer();
  const own=await media.upload(a.id,image,'image/png');
  const another=await media.upload(outsider.id,image,'image/png');
  const imageData={targetType:'position',targetKey:position,field:'image',proposedValue:'',
   sourceUrl:'https://example.org/catalog/source',rightsConfirmed:true,evidenceId:own.id};
  await submit(randomUUID(),{...imageData,evidenceId:another.id},404);
  const photo=randomUUID();
  await db.pool.query("UPDATE media_assets SET moderation_status='hidden' WHERE id=$1",[another.id]);
  await db.pool.query("UPDATE beer_positions SET image_asset_id=$2,image_source='Hidden source' WHERE id=$1",[position,another.id]);
  assert.deepEqual((await submit(photo,imageData)).beforeValue,{});
  assert.deepEqual((await call('/v1/me/catalog-corrections')).items.find((item:{id:string})=>item.id===photo).beforeValue,{});
  assert.equal((await call('/v1/moderation/catalog-corrections',b.token)).items.find((item:{id:string})=>item.id===photo).beforeValue.image_source,'Hidden source');
  await assert.rejects(()=>media.get(outsider.id,own.id));
  assert.ok((await media.get(b.id,own.id)).length>0);
  await decision(photo,1,'accepted');
  assert.equal((await call('/v1/positions/'+position)).imageAssetId,own.id);
  await decision(photo,2,'restored');
  assert.equal((await call('/v1/positions/'+position)).imageAssetId,null);

  const duplicate=randomUUID();
  await submit(duplicate,{...body,field:'duplicate',proposedValue:otherPosition});
  await decision(duplicate,1,'accepted');
  assert.equal((await call('/v1/positions/'+position)).duplicateOf,otherPosition);
  assert.equal((await call('/v1/positions/'+otherPosition)).id,otherPosition);
  assert.equal((await call('/v1/positions/'+position)).id,position);
 } finally {
  await app.close();
  await db.close();
  await rm(dir,{recursive:true,force:true});
 }
});
