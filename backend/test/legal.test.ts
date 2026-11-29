import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {documentVersion} from '../src/legal/documents.js';
import {fixtures} from './fixtures.js';
import {testDatabase} from './database.js';

test('publication requires the effective terms and community rules for this author and version',async()=>{
  const db=await testDatabase();
  const config=readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_APPROVED_LEGAL_VERSION:documentVersion});
  const app=buildApp(config,db.pool);
  try {
    await migrate(db.pool);
    const {a,b,position}=await fixtures(db.pool);
    const docs=(await app.inject({url:'/v1/legal/documents'})).json();
    assert.equal(docs.documents.length,7);
    assert.equal(docs.approved,true);
    const publish=(token:string)=>app.inject({method:'POST',url:'/v1/checkins',
      headers:{authorization:'Bearer '+token,'idempotency-key':randomUUID()},
      payload:{positionId:position,ratingQuarters:16,body:'Синтетическая запись',occurredAt:new Date().toISOString(),visibility:'public'}});
    const consent=(version:string,rules:boolean)=>app.inject({method:'PUT',url:'/v1/me/legal',
      headers:{authorization:'Bearer '+a.token},payload:{version,terms:true,communityAndContent:rules}});
    assert.equal((await publish(a.token)).statusCode,403);
    await db.pool.query('INSERT INTO legal_acceptances(user_id,version) VALUES($1,$2)',[a.id,'0'.repeat(64)]);
    assert.equal((await publish(a.token)).statusCode,403);
    assert.equal((await consent('0'.repeat(64),true)).statusCode,409);
    assert.equal((await consent(docs.version,false)).statusCode,400);
    assert.equal((await consent(docs.version,true)).statusCode,204);
    assert.equal((await consent(docs.version,true)).statusCode,204);
    assert.equal((await publish(a.token)).statusCode,201);
    assert.equal((await publish(b.token)).statusCode,403);
  } finally {await app.close();await db.close();}
});
