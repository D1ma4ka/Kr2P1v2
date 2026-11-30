import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {bootstrapAdmin} from '../src/admin/auth.js';
import {recoverOwner} from '../src/admin/team.js';
import {base32,decryptFactor,factorCode} from '../src/admin/totp.js';
import {testDatabase} from './database.js';

test('owner invites, changes roles and revokes access, and recovery replaces credentials once',async t=>{
  const db = await testDatabase();
  await migrate(db.pool);
  const origin = 'http://127.0.0.1:53000';
  const key = randomBytes(32), ownerFactor = randomBytes(20);
  const password = randomBytes(24).toString('base64url');
  const recoveredPassword = randomBytes(24).toString('base64url');
  const app = buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent',KRAPIVA_ADMIN_ORIGIN:origin,
    KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}),db.pool);
  t.after(async()=>{await app.close();await db.close();});
  let time = Date.now();
  t.mock.method(Date,'now',()=>time);
  const advance = () => {time += 30_000;};
  const otp = (factor:Buffer) => factorCode(factor,Math.floor(Date.now()/30_000));
  const route = (value:string) => '/admin/api'+value;
  const post = (path:string,payload:object,cookie?:string) => app.inject({url:route(path),method:'POST',
    headers:{origin,...(cookie?{cookie}:{})},payload});
  const get = (path:string,cookie?:string) => app.inject({url:route(path),headers:cookie?{cookie}:{}});
  const login = async (name:string,pass:string,code:string) => {
    const response = await post('/login',{login:name,password:pass,code});
    assert.equal(response.statusCode,204,response.body);
    return String(response.headers['set-cookie']).split(';')[0]!;
  };
  const proof = () => ({password,code:otp(ownerFactor)});
  const seed = async (name:string) => {
    const data = (await db.pool.query('SELECT account_id,factor FROM admin_access_links WHERE login=$1',[name])).rows[0];
    return decryptFactor(key,data.account_id,data.factor);
  };

  await bootstrapAdmin(db.pool,key,'owner',password,ownerFactor);
  const owner = await login('owner',password,otp(ownerFactor));
  advance();
  const invitation = await post('/team/invite',{login:'helper',role:'moderator',...proof()},owner);
  assert.equal(invitation.statusCode,200,invitation.body);
  const token = invitation.json().token;
  const factor = await seed('helper');
  assert.equal((await post('/setup/options',{token})).json().key,base32(factor));
  const activate = () => post('/setup/finish',{token,password,code:otp(factor)});
  assert.deepEqual((await Promise.all([activate(),activate()])).map(r=>r.statusCode).sort(),[204,404]);
  assert.equal((await post('/setup/options',{token})).statusCode,404);
  advance();
  let helper = await login('helper',password,otp(factor));
  assert.equal((await get('/session',helper)).json().role,'moderator');
  assert.equal((await get('/team',helper)).statusCode,403);
  assert.equal((await post('/team/invite',{login:'denied',role:'super_admin',password,code:otp(factor)},helper)).statusCode,403);
  const access = (action:string,fields:object={}) => post('/team/helper/access',{action,...proof(),...fields},owner);
  assert.equal((await access('role',{role:'analyst'})).statusCode,200);
  assert.equal((await get('/session',helper)).statusCode,401);
  advance();
  helper = await login('helper',password,otp(factor));
  assert.equal((await get('/session',helper)).json().role,'analyst');
  const recovery = await access('recover');
  assert.equal(recovery.statusCode,200,recovery.body);
  assert.equal((await get('/session',helper)).statusCode,401);
  const resetFactor = await seed('helper');
  assert.notDeepEqual(resetFactor,factor);
  assert.equal((await post('/setup/finish',{token:recovery.json().token,password:recoveredPassword,code:otp(resetFactor)})).statusCode,204);
  advance();
  assert.equal((await post('/login',{login:'helper',password,code:otp(factor)})).statusCode,401);
  helper = await login('helper',recoveredPassword,otp(resetFactor));
  assert.equal((await access('revoke')).statusCode,200);
  assert.equal((await get('/session',helper)).statusCode,401);
  advance();
  assert.equal((await post('/team/owner/access',{action:'revoke',...proof()},owner)).statusCode,422);

  const restore = await recoverOwner(db.pool,key,'owner');
  assert.equal((await get('/session',owner)).statusCode,401);
  const newOwnerFactor = await seed('owner');
  assert.equal((await post('/setup/finish',{token:restore.token,password:recoveredPassword,code:otp(newOwnerFactor)})).statusCode,204);
  advance();
  const currentOwner = await login('owner',recoveredPassword,otp(newOwnerFactor));
  const audit = (await get('/audit',currentOwner)).json().items;
  const actions = new Set(audit.map((entry:{action:string})=>entry.action));
  for (const action of ['account.invitation','account.setup','account.role','account.revoke','account.recovery'])
    assert.ok(actions.has(action),action);
  assert.ok(!JSON.stringify(audit).includes(restore.token));
});
