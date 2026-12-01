import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {base32, encryptFactor, factorCode, factorStep} from '../src/admin/totp.js';
import {hashPassword} from '../src/identity/passwords.js';
import {issueSession} from '../src/identity/sessions.js';
import {fixtures} from './fixtures.js';
import {testDatabase} from './database.js';

test('admin authenticator matches HOTP vectors and validates the time window', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.equal(base32(secret),'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(factorCode(secret,0),'755224');
  assert.equal(factorCode(secret,1),'287082');
  assert.equal(factorStep(secret,'287082',59_000),1);
  assert.equal(factorStep(secret,'755224',90_000),undefined);
  assert.throws(()=>readConfig({NODE_ENV:'production',KRAPIVA_ADMIN_ORIGIN:'http://127.0.0.1:53000',KRAPIVA_ADMIN_TOTP_KEY:'00'.repeat(32)}));
  assert.throws(()=>readConfig({KRAPIVA_ADMIN_ORIGIN:'https://example.invalid/path',KRAPIVA_ADMIN_TOTP_KEY:'00'.repeat(32)}));
});

const venueMap = {tileUrl:'https://tiles.example.invalid/{z}/{x}/{y}.png?key=browser-test',
  attribution:'Лицензированный поставщик',attributionUrl:'https://tiles.example.invalid/terms'};

test('admin only accepts explicit HTTPS XYZ tiles and safe attribution', () => {
  const env = {KRAPIVA_ADMIN_ORIGIN:'http://127.0.0.1:53000',KRAPIVA_ADMIN_TOTP_KEY:'00'.repeat(32)};
  const configured = (values:Partial<typeof venueMap>) => readConfig({...env,KRAPIVA_ADMIN_VENUE_MAP:JSON.stringify({...venueMap,...values})}).admin?.venueMap;
  assert.equal(readConfig(env).admin?.venueMap,null);
  assert.deepEqual(configured({}),{...venueMap,origin:'https://tiles.example.invalid'});
  for (const tileUrl of ['http://tiles.example.invalid/{z}/{x}/{y}',
    'https://user:password@tiles.example.invalid/{z}/{x}/{y}','https://{z}.example.invalid/{x}/{y}',
    'https://tiles.example.invalid/{z}/{x}/{z}','https://tiles.example.invalid/{z}/{x}/{y}/{s}',
    'https://*.example.invalid/{z}/{x}/{y}','https://tiles.example.invalid;/{z}/{x}/{y}'])
    assert.throws(()=>configured({tileUrl}),/Invalid admin venue map/);
  assert.throws(()=>configured({attributionUrl:'javascript:alert(1)'}),/requires an HTTPS URL/);
});

test('admin protects data, searches permitted records, computes dates and safely rolls back maintenance', async t => {
  const db = await testDatabase();
  t.after(()=>db.close());
  await migrate(db.pool);
  const original = await fixtures(db.pool);
  const origin = 'http://127.0.0.1:53000';
  const targetOrigin = 'https://admin-target.example.invalid';
  const key = randomBytes(32);
  const config = readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,
    KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex'),KRAPIVA_ADMIN_TIMEZONE:'Europe/Istanbul',
    KRAPIVA_ADMIN_VENUE_MAP:JSON.stringify(venueMap),
    KRAPIVA_ANDROID_RELEASE_VERSION:'0.1.0-p10.10',KRAPIVA_ANDROID_RELEASE_BUILD:'3',
    KRAPIVA_ADMIN_ENVIRONMENTS:JSON.stringify([
      {id:'work',label:'Рабочее',stage:'production',origin:targetOrigin},
      {id:'stage',label:'Проверка',stage:'test',origin:'https://admin-test.example.invalid'},
    ])});
  const factor = randomBytes(20), analystFactor = randomBytes(20);
  const password = randomBytes(24).toString('base64url');
  const analyst = randomUUID();
  await bootstrapAdmin(db.pool,key,'owner',password,factor);
  await assert.rejects(bootstrapAdmin(db.pool,key,'other',password,factor),/already exists/);
  await db.pool.query(`INSERT INTO admin_accounts (id,login,role,password_hash,totp_secret)
    VALUES ($1,'analyst','analyst',$2,$3)`,[analyst,await hashPassword(password),encryptFactor(key,analyst,analystFactor)]);
  let mailReady = true;
  const mail = {send:async()=>undefined,close:()=>undefined,verify:async()=>{
    if (!mailReady) throw new Error('synthetic mail outage');
  }};
  const app = buildApp(config,db.pool,undefined,mail);
  t.after(()=>app.close());
  const stub = t.mock.method(globalThis,'fetch',async (input: Parameters<typeof fetch>[0]) => {
    assert.ok([targetOrigin+'/admin/probe','https://admin-test.example.invalid/admin/probe'].includes(String(input)));
    if (String(input).startsWith(targetOrigin))
      return new Response(JSON.stringify({id:'work',stage:'production',ready:true}),{headers:{'Content-Type':'application/json'}});
    return new Response(null,{status:503});
  });

  const token = await issueSession(db.pool,original.a.id);
  const step = Math.floor(Date.now()/30_000);
  const login = (login:string,code:string) => app.inject({method:'POST',url:'/admin/api/login',headers:{origin},payload:{login,password,code}});
  const path = (route:string) => '/admin/api'+route;
  const response = await app.inject('/admin/');
  assert.equal(response.statusCode,200);
  assert.match(String(response.headers['content-security-policy']),/default-src 'none'/);
  assert.match(String(response.headers['content-security-policy']),/img-src 'self' https:\/\/tiles\.example\.invalid;/);
  assert.match(String(response.headers['content-security-policy']),/script-src 'self'; style-src 'self';/);
  assert.equal((await app.inject('/admin/leaflet.js')).statusCode,200);
  assert.equal((await app.inject('/admin/probe')).json().id,'local');
  assert.equal((await app.inject({url:path('/session'),headers:{authorization:'Bearer '+token}})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:path('/login'),headers:{origin:'http://elsewhere.invalid'},
    payload:{login:'owner',password,code:factorCode(factor,step-1)}})).statusCode,403);

  // Use a stable factor clock only for calls that need a separate unused code.
  const savedTime = Date.now();
  let offset = 0;
  t.mock.method(Date,'now',()=>savedTime + offset);
  const proof = (delta:number) => {
    offset = delta*30_000;
    return {password,code:factorCode(factor,Math.floor(Date.now()/30_000))};
  };
  const first = await login('owner',proof(0).code);
  assert.equal(first.statusCode,204,first.body);
  const cookie = String(first.headers['set-cookie']).split(';')[0]!;
  assert.match(String(first.headers['set-cookie']),/HttpOnly; SameSite=Strict/);
  assert.equal((await login('owner',proof(0).code)).statusCode,401);
  const analystLogin = await login('analyst',factorCode(analystFactor,Math.floor(Date.now()/30_000)));
  assert.equal(analystLogin.statusCode,204,analystLogin.body);
  const analystCookie = String(analystLogin.headers['set-cookie']).split(';')[0]!;
  const get = (route:string,operatorCookie = cookie) => app.inject({url:path(route),headers:{cookie:operatorCookie}});
  const post = (route:string,payload:object,operatorCookie = cookie) => app.inject({method:'POST',url:path(route),headers:{cookie:operatorCookie,origin},payload});
  assert.equal((await get('/session')).json().role,'super_admin');
  assert.equal((await get('/session')).json().venueMap.tileUrl,venueMap.tileUrl);
  assert.equal((await get('/session',analystCookie)).json().venueMap,null);
  assert.equal((await get('/sections/users',analystCookie)).statusCode,403);
  assert.equal((await get('/audit',analystCookie)).statusCode,403);
  assert.deepEqual((await get('/search?q='+original.a.id,analystCookie)).json().items,[]);
  assert.equal((await get('/search?q='+original.a.id)).json().items[0].section,'users');
  const person = (await get('/sections/users?record='+original.a.id)).json().items[0];
  assert.ok(person.title);
  assert.ok(!('email' in person) && !('password_hash' in person));
  await db.pool.query("UPDATE users SET created_at='2026-09-13 21:10:00+00' WHERE id=$1",[original.a.id]);
  await db.pool.query("UPDATE users SET created_at='2026-09-14 21:10:00+00' WHERE id=$1",[original.b.id]);
  const custom = await get('/analytics?period=custom&from=2026-09-14&to=2026-09-14',analystCookie);
  assert.equal(custom.statusCode,200,custom.body);
  assert.equal(custom.json().metrics.registrations.value,1);
  assert.equal(custom.json().timezone,'Europe/Istanbul');
  assert.equal((await get('/analytics?period=custom&from=2026-02-30&to=2026-03-02')).statusCode,422);
  for (const period of ['today','yesterday','7','30','90','all']) {
    const metrics = await get('/overview?period='+period);
    assert.equal(metrics.statusCode,200,metrics.body);
    assert.equal(metrics.json().period,period);
  }
  const status=(await get('/status')).json();
  assert.equal(status.checks.mail,'ready');
  assert.match(status.serverVersion,/^[0-9]+\.[0-9]+\.[0-9]+$/);
  assert.deepEqual(status.androidRelease,{version:'0.1.0-p10.10',build:3});
  assert.equal((await get('/status','')).statusCode,401);
  assert.throws(()=>readConfig({KRAPIVA_ADMIN_ORIGIN:origin,KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex'),
    KRAPIVA_ANDROID_RELEASE_VERSION:'0.1.0'}),/Android release version and build/);

  assert.equal((await post('/environments/check',{id:'work'})).statusCode,403);
  assert.equal(stub.mock.callCount(),0);
  const switchResult = await post('/environments/check',{id:'work',...proof(1)});
  assert.equal(switchResult.statusCode,200,switchResult.body);
  assert.equal(switchResult.json().url,targetOrigin+'/admin/');
  assert.equal((await post('/environments/check',{id:'stage'})).statusCode,503);
  assert.equal((await post('/environments/check',{id:'https://other.invalid'})).statusCode,404);
  assert.equal((await get('/session')).json().environment.id,'local');

  assert.equal((await post('/maintenance',{action:'enable',version:1,...proof(2)},analystCookie)).statusCode,403);
  mailReady = false;
  assert.equal((await post('/maintenance',{action:'enable',version:1,...proof(2)})).statusCode,503);
  assert.equal((await get('/maintenance')).json().enabled,false);
  mailReady = true;
  const enabled = await post('/maintenance',{action:'enable',version:1,...proof(2)});
  assert.equal(enabled.statusCode,200,enabled.body);
  assert.equal(enabled.json().version,2);
  const appResponse = await app.inject({url:'/v1/me',headers:{authorization:'Bearer '+token}});
  assert.equal(appResponse.json().error.code,'MAINTENANCE');
  assert.equal(appResponse.headers['retry-after'],'300');
  assert.equal((await app.inject('/health/ready')).statusCode,200);
  assert.equal((await get('/status')).json().maintenance,true);

  assert.equal((await post('/maintenance',{action:'disable',version:1,...proof(3)})).statusCode,409);
  mailReady = false;
  const restored = await post('/maintenance',{action:'rollback',version:2,...proof(4)});
  assert.equal(restored.statusCode,200,restored.body);
  assert.equal(restored.json().enabled,false);
  assert.equal((await app.inject({url:'/v1/me',headers:{authorization:'Bearer '+token}})).statusCode,200);
  const records = (await get('/audit')).json().items;
  assert.ok(records.some((entry:{action:string;after:{enabled?:boolean}})=>entry.action==='maintenance.rollback' && entry.after.enabled===false));
  await assert.rejects(db.pool.query("DELETE FROM audit_events WHERE action='maintenance.rollback'"),/append-only/);

  const logout = await app.inject({method:'DELETE',url:path('/session'),headers:{cookie,origin}});
  assert.equal(logout.statusCode,204);
  assert.equal((await get('/session')).statusCode,401);
  for(let i=0;i<8;i++) assert.equal((await login('unregistered','123456')).statusCode,401);
  assert.equal((await login('unregistered','123456')).statusCode,429);
});
