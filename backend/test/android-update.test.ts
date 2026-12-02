import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {trustedAndroidSource} from '../src/admin/android-update.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {factorCode} from '../src/admin/totp.js';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {testDatabase} from './database.js';

test('Android update sources are scoped to the application or its release repository',()=>{
  const packageName='ru.krapiva.app';
  assert.ok(trustedAndroidSource('https://github.com/D1ma4ka/Kr2P1v2/releases/tag/p12-7-test',packageName));
  assert.ok(trustedAndroidSource('https://play.google.com/store/apps/details?id=ru.krapiva.app',packageName));
  for (const source of [
    'http://github.com/D1ma4ka/Kr2P1v2/releases/tag/test',
    'https://github.com.example.invalid/D1ma4ka/Kr2P1v2/releases/tag/test',
    'https://other.invalid/Kr2P1v2/releases/tag/test',
    'https://github.com/SomeoneElse/Kr2P1v2/releases/tag/test',
    'https://github.com/D1ma4ka/Kr2P1v2/releases/tag/test?token=redacted',
    'https://play.google.com/store/apps/details?id=other.application',
  ]) assert.equal(trustedAndroidSource(source,packageName),false,source);
});

test('Existing version settings carry trusted release metadata and maintain minimum enforcement',async t=>{
  const db=await testDatabase();
  const key=randomBytes(32),factor=randomBytes(20),password=randomBytes(24).toString('base64url');
  const origin='http://127.0.0.1:53000';
  const config=readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')});
  const app=buildApp(config,db.pool);
  t.after(async()=>{await app.close();await db.close();});
  await migrate(db.pool);
  await bootstrapAdmin(db.pool,key,'release-owner',password,factor);
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const proof=()=>({password,code:factorCode(factor,Math.floor(now/30_000))});
  const login=await app.inject({url:'/admin/api/login',method:'POST',headers:{origin},payload:{login:'release-owner',...proof()}});
  assert.equal(login.statusCode,204);
  const cookie=String(login.headers['set-cookie']).split(';')[0]!;
  const candidate={
    type:'recommended',versionName:'0.3.0',minimumName:'0.1.0',recommendedName:'0.2.0',
    build:10,minimumSdk:26,packageName:'ru.krapiva.app.debug',
    source:'https://github.com/D1ma4ka/Kr2P1v2/releases/tag/test-update',
    publishedAt:new Date(now-30000).toISOString(),notes:'Synthetic Android release for tests',
    checksum:'a'.repeat(64),certificate:'b'.repeat(64),
  };
  const publish=async(version:number,settings:object)=>{
    now+=30_000;
    return app.inject({url:'/admin/api/settings',method:'POST',headers:{origin,cookie},
      payload:{...proof(),version,reason:'Synthetic test release',settings}});
  };
  const core={social:true,pets:true,nearby:true,minimum:4,recommended:8};
  const rejects=await publish(1,{...core,androidUpdate:{...candidate,checksum:null}});
  assert.equal(rejects.statusCode,422,rejects.body);
  const accepted=await publish(1,{...core,androidUpdate:candidate});
  assert.equal(accepted.statusCode,200,accepted.body);
  const client=await app.inject('/v1/client-settings');
  assert.deepEqual(client.json().androidUpdate,candidate);
  assert.equal(client.json().minimum,4);
  const old=await app.inject({url:'/v1/me',headers:{'x-krapiva-version-code':'3'}});
  assert.equal(old.statusCode,426);
  const rollback=await publish(2,{undoTo:1});
  assert.equal(rollback.statusCode,200,rollback.body);
  assert.equal((await app.inject('/v1/client-settings')).json().androidUpdate,null);
});
