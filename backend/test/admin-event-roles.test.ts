import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {migrate} from '../src/db/migrate.js';
import {roles, type AdminRole} from '../src/admin/access.js';
import {encryptFactor, factorCode} from '../src/admin/totp.js';
import {hashPassword} from '../src/identity/passwords.js';
import {testDatabase} from './database.js';
import {fixtures} from './fixtures.js';

test('admin event rights agree with the session, persisted audit and mobile listing for every role', async t => {
  const db = await testDatabase();
  const key = randomBytes(32);
  const origin = 'http://127.0.0.1:53000';
  const app = buildApp(readConfig({NODE_ENV:'test', LOG_LEVEL:'silent',
    KRAPIVA_ADMIN_ORIGIN:origin, KRAPIVA_ADMIN_TOTP_KEY:key.toString('hex')}), db.pool);
  t.after(async () => { await app.close(); await db.close(); });
  await migrate(db.pool);
  const {a} = await fixtures(db.pool);
  const venueId = randomUUID();
  await db.pool.query(`INSERT INTO venues(id,name,type,city,source,status)
    VALUES($1,'Тестовый бар','bar','Тестоград','Синтетика','verified')`, [venueId]);
  const event = {version:0, venueId, adminState:'published', title:'Тестовое событие',
    source:'Синтетика', organizer:'Команда', description:'Только для проверки',
    startsAt:new Date(Date.now()+3600_000).toISOString(), endsAt:new Date(Date.now()+7200_000).toISOString()};
  const mobile = async () => {
    const response = await app.inject({url:'/v1/venues/'+venueId+'/events', headers:{authorization:'Bearer '+a.token}});
    assert.equal(response.statusCode, 200);
    return response.json().items.map((item:{id:string}) => item.id);
  };
  const expected: Record<AdminRole,boolean> = {
    super_admin:true, administrator:true, moderator:false, content_manager:true, analyst:false,
  };
  let clock = Date.now();
  t.mock.method(Date, 'now', () => clock);
  const password = randomBytes(24).toString('base64url');
  const hash = await hashPassword(password);
  for (const role of roles) {
    const id = randomUUID(), eventId = randomUUID(), secret = randomBytes(20);
    const login = 'qa_'+role;
    await db.pool.query(`INSERT INTO admin_accounts(id,login,role,password_hash,totp_secret)
      VALUES($1,$2,$3,$4,$5)`, [id,login,role,hash,encryptFactor(key,id,secret)]);
    const proof = () => {
      clock += 30_000;
      return {password,code:factorCode(secret,Math.floor(clock/30_000))};
    };
    const signIn = async () => {
      const result = await app.inject({method:'POST',url:'/admin/api/login',headers:{origin},payload:{login,...proof()}});
      assert.equal(result.statusCode, 204, role);
      return {origin,cookie:String(result.headers['set-cookie']).split(';')[0]!};
    };
    let headers = await signIn();
    const url = '/admin/api/work/events/'+eventId;
    const session = await app.inject({url:'/admin/api/session', headers});
    assert.equal(session.json().editable.includes('events'), expected[role], role);
    const save = async (payload:object, status:number) => {
      const result = await app.inject({method:'PUT', url, headers, payload});
      assert.equal(result.statusCode, status, role);
    };
    await save(event, expected[role] ? 200 : 403);
    assert.deepEqual(await mobile(), expected[role] ? [eventId] : [], role);
    if (expected[role]) {
      const cancel = {...event, version:1, adminState:'cancelled'};
      await save(cancel, 403);
      assert.deepEqual(await mobile(), [eventId]);
      await save({...cancel, ...proof()}, 200);
    }
    assert.equal((await app.inject({method:'DELETE',url:'/admin/api/session',headers})).statusCode,204);
    assert.equal((await app.inject({url,headers})).statusCode,401);
    headers = await signIn();
    const read = await app.inject({url,headers});
    assert.equal(read.statusCode, expected[role] ? 200 : 403, role);
    if (expected[role]) assert.equal(read.json().adminState,'cancelled');
    assert.deepEqual(await mobile(), []);
    const stored = await db.pool.query('SELECT version FROM discovery_events WHERE id=$1',[eventId]);
    assert.deepEqual(stored.rows, expected[role] ? [{version:2}] : [], role);
    const audit = await db.pool.query(`SELECT admin_actor_id,admin_role FROM audit_events
      WHERE entity_id=$1 AND action='discovery.event.save' AND admin_result='success'`, [eventId]);
    assert.deepEqual(audit.rows, expected[role] ? Array(2).fill({admin_actor_id:id,admin_role:role}) : [], role);
  }
});
