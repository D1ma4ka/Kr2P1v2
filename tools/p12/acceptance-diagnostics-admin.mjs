import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createPool} from '../../backend/dist/src/db/pool.js';
import {bootstrapAdmin} from '../../backend/dist/src/admin/auth.js';
import {factorCode} from '../../backend/dist/src/admin/totp.js';

const origin = process.env.KRAPIVA_ADMIN_ORIGIN;
if (process.env.NODE_ENV !== 'development' || new URL(origin).hostname !== '127.0.0.1' ||
    new URL(process.env.DATABASE_URL).hostname !== '127.0.0.1') {
  throw new Error('Isolated loopback development server required');
}
const pool = createPool(process.env.DATABASE_URL);
try {
  const name = 'p127-acceptance-admin';
  const password = randomBytes(24).toString('base64url');
  const factor = randomBytes(20);
  await bootstrapAdmin(pool, Buffer.from(process.env.KRAPIVA_ADMIN_TOTP_KEY, 'hex'), name, password, factor);
  const login = await fetch(origin + '/admin/api/login', {
    method: 'POST',
    headers: {'content-type': 'application/json', origin},
    body: JSON.stringify({login: name, password, code: factorCode(factor, Math.floor(Date.now()/30_000))}),
  });
  assert.equal(login.status, 204);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const response = await fetch(origin + '/admin/api/support/failures?period=7&status=new', {headers: {origin, cookie}});
  assert.equal(response.status, 200);
  const {items} = await response.json();
  assert.equal(items.find(group => group.kind === 'crash')?.occurrences, 2);
  assert.equal(items.find(group => group.kind === 'anr')?.occurrences, 1);
  assert.equal(items.filter(group => group.kind === 'crash').length, 1);
  console.log('Authenticated Admin returned one crash group with two occurrences and one ANR group');
} finally {
  await pool.end();
}
