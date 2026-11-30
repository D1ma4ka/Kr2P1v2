import {randomBytes, randomUUID} from 'node:crypto';
import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError} from '../http/errors.js';
import {checkPassword, hashPassword} from '../identity/passwords.js';
import {tokenHash} from '../identity/sessions.js';
import type {AdminPrincipal} from './access.js';
import {recordAdminAudit} from './audit.js';
import {decryptFactor, encryptFactor, factorStep} from './totp.js';

type Account = AdminPrincipal & {password_hash: string; totp_secret: string};
export type Credentials = {password: string; code: string};

const unauthorized = () => new ApiError(401, 'UNAUTHORIZED', 'Войдите в панель управления');
const invalid = () => new ApiError(401, 'ADMIN_CREDENTIALS', 'Проверьте логин, пароль и свежий код из приложения');

export async function limitAttempts(pool: pg.Pool, action: string, ip: string, login: string) {
  const {rows} = await pool.query<{kind: string; attempts: number}>(`INSERT INTO admin_attempts(kind,subject,window_no,attempts)
    VALUES($1,$2,floor(extract(epoch FROM now())/900)::bigint,1),($3,$4,floor(extract(epoch FROM now())/900)::bigint,1)
    ON CONFLICT (kind,subject,window_no) DO UPDATE SET attempts=least(admin_attempts.attempts + 1,101)
    RETURNING kind,attempts`, [action+'_ip',tokenHash(ip),action+'_account',tokenHash(login)]);
  if (rows.some(row => row.attempts > (row.kind.endsWith('_ip') ? 35 : 8)))
    throw new ApiError(429, 'RATE_LIMITED', 'Слишком много попыток. Повторите через 15 минут');
  // Remove expired windows and sessions with bounded indexed batches.
  if (rows.some(row => row.kind.endsWith('_ip') && row.attempts === 1)) {
    await pool.query(`DELETE FROM admin_attempts WHERE (kind,subject,window_no) IN
      (SELECT kind,subject,window_no FROM admin_attempts
       WHERE window_no < floor(extract(epoch FROM now())/900)::bigint - 2 ORDER BY window_no LIMIT 64)`);
    await pool.query(`DELETE FROM admin_sessions WHERE token_hash IN
      (SELECT token_hash FROM admin_sessions WHERE expires_at < now() ORDER BY expires_at LIMIT 32)`);
  }
}

async function consumeFactor(db: pg.PoolClient, account: Account, key: Buffer, code: string) {
  const step = factorStep(decryptFactor(key, account.id, account.totp_secret), code);
  if (step === undefined) return false;
  const change = await db.query(`UPDATE admin_accounts SET last_totp_step=$2
    WHERE id=$1 AND last_totp_step<$2 AND active AND password_hash=$3 AND totp_secret=$4`,
    [account.id, step, account.password_hash, account.totp_secret]);
  return change.rowCount === 1;
}

const accountFields = 'id, login, role, password_hash, totp_secret';

export async function adminLogin(pool: pg.Pool, key: Buffer, ip: string, rawLogin: string, credentials: Credentials) {
  const login = rawLogin.trim().toLowerCase();
  await limitAttempts(pool, 'login', ip, login);
  const account = (await pool.query<Account>(
    `SELECT ${accountFields} FROM admin_accounts WHERE login=$1 AND active`, [login])).rows[0];
  const passwordMatches = await checkPassword(credentials.password, account?.password_hash ?? null);
  const token = await transaction(pool, async db => {
    if (!account || !passwordMatches || !await consumeFactor(db, account, key, credentials.code)) {
      await recordAdminAudit(db, {action:'login', ...(account ? {actor:account} : {}), result:'denied'});
      return undefined;
    }
    const token = randomBytes(32).toString('base64url');
    await db.query(`INSERT INTO admin_sessions (token_hash,admin_id,expires_at)
      VALUES($1,$2,now()+interval '8 hours')`, [tokenHash(token),account.id]);
    await recordAdminAudit(db, {action:'login', actor:account, entity:{type:'admin_account',id:account.id}});
    return token;
  });
  if (!token) throw invalid();
  return token;
}

export async function authenticateAdmin(pool: pg.Pool, token: string | undefined) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw unauthorized();
  const actor = (await pool.query<AdminPrincipal>(`
    SELECT a.id,a.login,a.role FROM admin_sessions s JOIN admin_accounts a ON s.admin_id=a.id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND a.active`, [tokenHash(token)])).rows[0];
  if (!actor) throw unauthorized();
  return actor;
}

export async function confirmAdmin(pool: pg.Pool, key: Buffer, ip: string, actor: AdminPrincipal, credentials: Credentials) {
  await limitAttempts(pool, 'confirm', ip, actor.login);
  const account = (await pool.query<Account>(
    `SELECT ${accountFields} FROM admin_accounts WHERE id=$1 AND active`, [actor.id])).rows[0];
  const passwordMatches = await checkPassword(credentials.password, account?.password_hash ?? null);
  const ok = await transaction(pool, async db => {
    if (account && passwordMatches && await consumeFactor(db, account, key, credentials.code)) return true;
    await recordAdminAudit(db, {action:'confirm', actor, result:'denied'});
    return false;
  });
  if (!ok) throw invalid();
}

export async function revokeAdminSessions(pool: pg.Pool, actor: AdminPrincipal, token?: string) {
  await transaction(pool, async db => {
    await db.query(`UPDATE admin_sessions SET revoked_at=now() WHERE admin_id=$1
      AND revoked_at IS NULL AND ($2::text IS NULL OR token_hash=$2)`, [actor.id,token ? tokenHash(token) : null]);
    await recordAdminAudit(db, {action:token ? 'logout' : 'sessions.revoke',actor,entity:{type:'admin_account',id:actor.id}});
  });
}

export async function bootstrapAdmin(pool: pg.Pool, key: Buffer, login: string, password: string, factor: Buffer) {
  if (!/^[a-z0-9][a-z0-9_.-]{2,47}$/.test(login) || password.length < 16 || factor.length !== 20)
    throw new Error('Invalid first administrator credentials');
  const id = randomUUID();
  const hash = await hashPassword(password);
  await transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(220030)');
    if ((await db.query('SELECT 1 FROM admin_accounts LIMIT 1')).rowCount)
      throw new Error('First administrator already exists');
    await db.query(`INSERT INTO admin_accounts (id,login,role,password_hash,totp_secret)
      VALUES ($1,$2,'super_admin',$3,$4)`, [id,login,hash,encryptFactor(key,id,factor)]);
    await recordAdminAudit(db, {action:'account.bootstrap', actor:{id,login,role:'super_admin'}, entity:{id,type:'admin_account'}});
  });
}
