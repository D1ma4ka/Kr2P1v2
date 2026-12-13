import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {issueSession} from '../src/identity/sessions.js';
import {fixtures} from './fixtures.js';
import {testDatabase} from './database.js';

test('Training distinguishes migrated and new accounts and stores preferences privately',async()=>{
  const db=await testDatabase();
  const dir=await mkdtemp(join(tmpdir(),'krapiva-experience-'));
  const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),db.pool);
  try {
    await cp('migrations',dir,{recursive:true,filter:path=>!/\/\d{3}_.*\.sql$/.test(path) || path.split('/').at(-1)!.slice(0,3) < '060'});
    await migrate(db.pool,dir);
    const old=await fixtures(db.pool,'old');
    await migrate(db.pool);
    const fresh=await fixtures(db.pool,'fresh');
    const config=(await app.inject('/v1/client-settings')).json();
    assert.equal(config.experienceTraining,false);
    await db.pool.query('UPDATE platform_settings SET experience_training=true');
    const request=(token:string,payload?:object)=>{
      return app.inject({url:'/v1/me/experience',headers:{authorization:'Bearer '+token},
        ...(payload?{method:'PUT',payload}:{method:'GET'})});
    };
    assert.deepEqual((await request(old.a.token)).json(),{
      trainingEnabled:true,trainingVersion:1,offerIntro:false,styles:[],city:null,
    });
    assert.equal((await request(fresh.a.token)).json().offerIntro,true);
    const {rows:[style]}=await db.pool.query<{id:string}>(`WITH chosen AS (
      INSERT INTO styles(name) VALUES('Synthetic chosen style') RETURNING id
    ) UPDATE beer_releases r SET style_id=chosen.id
      FROM chosen WHERE r.id=(SELECT release_id FROM beer_positions WHERE id=$1) RETURNING chosen.id`,[fresh.position]);
    await db.pool.query('SELECT catalog_refresh(ARRAY[$1::uuid])',[fresh.position]);
    const options={styleIds:[style!.id],city:{id:524901,name:'Москва'},finishIntro:true};
    const invalid=await request(fresh.a.token,{...options,city:{id:524901,name:'Несуществующий город'}});
    assert.equal(invalid.statusCode,422);
    const result=await request(fresh.a.token,options);
    assert.equal(result.statusCode,200,result.body);
    assert.equal(result.json().city.city,'Москва');
    assert.equal(result.json().offerIntro,false);
    assert.deepEqual((await request(fresh.a.token)).json().styles,[{id:style!.id,name:'Synthetic chosen style'}]);
    assert.deepEqual((await request(fresh.b.token)).json().styles,[]);
    const returned=await request(await issueSession(db.pool,fresh.a.id));
    assert.equal(returned.json().offerIntro,false);
    assert.equal(returned.json().city.city,'Москва');
    assert.equal((await request(fresh.b.token)).json().offerIntro,true);
    const skip={styleIds:[],city:null,finishIntro:true};
    assert.equal((await request(fresh.b.token,skip)).json().offerIntro,false);
    assert.equal((await request(await issueSession(db.pool,fresh.b.id))).json().offerIntro,false);
    assert.equal((await request(fresh.a.token)).json().city.city,'Москва');
    const later=await request(fresh.a.token,{styleIds:[],city:null,finishIntro:false});
    assert.equal(later.json().offerIntro,false);
    assert.equal(later.json().city,null);
    assert.deepEqual(later.json().styles,[]);
  } finally {
    await app.close();await db.close();await rm(dir,{recursive:true,force:true});
  }
});
