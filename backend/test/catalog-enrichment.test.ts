import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {runCatalogEnrichment} from '../src/catalog/enrichment.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('Minimal proposal, private provisional check-in, packaging guard and automatic barcode relink', async()=>{
 const db=await testDatabase();
 await migrate(db.pool);
 const f=await fixtures(db.pool);
 await db.pool.query("UPDATE users SET role='moderator' WHERE id=$1",[f.b.id]);
 await db.pool.query("UPDATE beer_positions SET packaging='can' WHERE id=$1",[f.position]);
 const names=(await db.pool.query(`SELECT r.name,b.name AS "breweryName" FROM beer_positions p
  JOIN beer_releases r ON p.release_id=r.id JOIN breweries b ON r.brewery_id=b.id WHERE p.id=$1`,[f.position])).rows[0];
 const gtin='00012345600012';
 await db.pool.query("INSERT INTO barcode_mappings(position_id,gtin,source,status) VALUES($1,$2,'synthetic','verified')",[f.position,gtin]);
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
 const request=async (method:'GET'|'POST',url:string,status:number,payload?:object,token=f.a.token,key?:string)=>{
  const response=await app.inject({method,url,...(payload?{payload}:{}),headers:{authorization:`Bearer ${token}`,...(key?{'idempotency-key':key}:{})}});
  assert.equal(response.statusCode,status,`${method} ${url}: ${response.body}`);
  return response.json();
 };
 try {
  const input={...names,servingFormat:'can',gtin,requestId:randomUUID()};
  const proposal=await request('POST','/v1/position-proposals',201,input);
  assert.equal((await request('POST','/v1/position-proposals',201,input)).id,proposal.id);
  await request('GET',`/v1/positions/${proposal.temporaryPositionId}`,404);
  const checkin={positionId:proposal.temporaryPositionId,ratingQuarters:17,body:'Синтетическая запись',occurredAt:'2026-01-01T10:00:00Z',visibility:'private'};
  await request('POST','/v1/checkins',422,checkin,f.b.token,randomUUID());
  const created=await request('POST','/v1/checkins',201,checkin,f.a.token,randomUUID());
  const broken={source:'temporary failure',lookup:async()=>{throw new Error('test');}};
  assert.equal(await runCatalogEnrichment(db.pool,broken),true);
  assert.equal((await db.pool.query('SELECT state,attempts FROM catalog_enrichment_jobs')).rows[0].attempts,1);
  await db.pool.query('UPDATE catalog_enrichment_jobs SET available_at=now()');
  assert.equal(await runCatalogEnrichment(db.pool),true);
  const relinked=await request('GET',`/v1/checkins/${created.id}`,200);
  assert.deepEqual([relinked.id,relinked.positionId,relinked.body,relinked.ratingQuarters,relinked.occurredAt],
   [created.id,f.position,created.body,created.ratingQuarters,created.occurredAt]);
  const bottle=await request('POST','/v1/position-proposals',201,{...input,servingFormat:'bottle',requestId:randomUUID()});
  assert.equal(await runCatalogEnrichment(db.pool),true);
  assert.equal((await db.pool.query('SELECT state FROM catalog_enrichment_jobs WHERE proposal_id=$1',[bottle.id])).rows[0].state,'review');
  await request('POST',`/v1/moderation/position-proposals/${bottle.id}/decision`,409,
   {version:bottle.version,action:'link',reason:'Synthetic',positionId:f.position},f.b.token);
 } finally {await app.close();await db.close();}
});
