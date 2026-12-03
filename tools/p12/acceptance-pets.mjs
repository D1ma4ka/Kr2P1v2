import {randomUUID} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {createPool} from '../../backend/dist/src/db/pool.js';
import {hashPassword} from '../../backend/dist/src/identity/passwords.js';
import {adopt} from '../../backend/dist/src/pets/repository.js';

if (process.env.NODE_ENV !== 'development' || new URL(process.env.DATABASE_URL).hostname !== '127.0.0.1') {
  throw new Error('The P12.7 fixture requires a loopback development database');
}
const pool = createPool(process.env.DATABASE_URL);
const kinds = ['starter_hop', 'starter_bottle', 'starter_cap', 'starter_tap', 'starter_nettle'];
try {
  const {email: widgetEmail} = JSON.parse(await readFile('work/p4-android.json', 'utf8'));
  const widget = (await pool.query('SELECT id FROM users WHERE email=$1', [widgetEmail])).rows[0];
  const owners = [widget.id];
  const existing = await pool.query("SELECT 1 FROM kra_pets WHERE user_id=$1 AND origin='starter'", [widget.id]);
  if (existing.rowCount === 0) await adopt(pool, widget.id, 'starter_nettle', 'KraPet Widget QA');
  const accounts = [];
  for (const kind of kinds) {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const email = 'p127-' + suffix + '@example.invalid';
    const password = randomUUID() + 'Qa!';
    const owner = (await pool.query(`
      INSERT INTO users(email,display_name,password_hash,adult_confirmed_at,email_verified_at,handle)
      VALUES($1,'KraPet acceptance',$2,now(),now(),$3) RETURNING id
    `, [email, await hashPassword(password), 'p127qa_' + suffix])).rows[0].id;
    await pool.query('INSERT INTO user_profiles(user_id,intro_eligible) VALUES($1,false)', [owner]);
    await adopt(pool, owner, kind, 'KraPet ' + kind);
    owners.push(owner);
    accounts.push({email, password, kind});
  }
  const funded = await pool.query(`
    WITH credit AS (
      INSERT INTO kra_wallet_entries(user_id,reason,event_id,amount,config_version,note)
      SELECT user_id,'admin',user_id,1000,(SELECT max(version) FROM kra_economy),'P12.7 synthetic visual fixture'
      FROM kra_wallets WHERE user_id = ANY($1::uuid[]) RETURNING user_id,amount
    )
    UPDATE kra_wallets w SET balance=w.balance+credit.amount FROM credit WHERE w.user_id=credit.user_id
  `, [owners]);
  if (funded.rowCount !== owners.length) throw new Error('Missing synthetic test wallet');
  await writeFile('work/p12-pets-fixture.json', JSON.stringify(accounts), {mode:0o600, flag:'wx'});
} finally {
  await pool.end();
}
