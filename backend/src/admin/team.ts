import {randomBytes,randomUUID} from 'node:crypto';
import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {hashPassword} from '../identity/passwords.js';
import {tokenHash} from '../identity/sessions.js';
import {type AdminPrincipal,type AdminRole,requireSection} from './access.js';
import {limitAttempts} from './auth.js';
import {recordAdminAudit} from './audit.js';
import {base32,decryptFactor,encryptFactor,factorStep} from './totp.js';

type Account = AdminPrincipal & {active:boolean};
type AccessLink = {account_id:string;login:string;kind:'invitation'|'recovery';role:AdminRole;factor:string};
type TeamAction = 'role'|'revoke'|'recover'|'restore'|'cancel';
const unavailable = () => new ApiError(404,'ACCESS_LINK_INVALID','Ссылка истекла или уже использована. Попросите новую ссылку');
const teamLock = (db:pg.PoolClient) => db.query('SELECT pg_advisory_xact_lock(220031)');

async function ownerTransaction<T>(pool:pg.Pool,actor:AdminPrincipal,action:(db:pg.PoolClient)=>Promise<T>) {
  requireSection(actor,'team');
  return transaction(pool,async db=>{
    await teamLock(db);
    const current = (await db.query<Account>('SELECT id,login,role,active FROM admin_accounts WHERE id=$1 FOR UPDATE',[actor.id])).rows[0];
    if (current?.role !== 'super_admin' || !current.active)
      throw new ApiError(403,'FORBIDDEN','Эту операцию может выполнить только владелец');
    return action(db);
  });
}

export async function teamMembers(pool:pg.Pool) {
  const {rows} = await pool.query(`SELECT a.login,a.role,a.active, a.id,
    l.kind, l.expires_at AS "expiresAt"
    FROM admin_accounts a LEFT JOIN admin_access_links l ON l.login=a.login AND l.expires_at>now()
    UNION ALL
    SELECT l.login,l.role,false,l.account_id,l.kind,l.expires_at FROM admin_access_links l
    WHERE l.kind='invitation' AND l.expires_at>now()
      AND NOT EXISTS(SELECT 1 FROM admin_accounts a WHERE a.login=l.login)
    ORDER BY login`);
  return {items:rows};
}

async function issueLink(db:pg.PoolClient,key:Buffer,account:AdminPrincipal,kind:AccessLink['kind'],actor?:AdminPrincipal) {
  const token = randomBytes(32).toString('base64url');
  const validity = kind === 'recovery' ? '30 minutes' : '24 hours';
  const {rows} = await db.query(`INSERT INTO admin_access_links(login,account_id,kind,role,token_hash,factor,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,now()+$7::interval)
    ON CONFLICT(login) DO UPDATE SET account_id=excluded.account_id,kind=excluded.kind,role=excluded.role,
      token_hash=excluded.token_hash,factor=excluded.factor,expires_at=excluded.expires_at
    RETURNING expires_at AS "expiresAt"`,
    [account.login,account.id,kind,account.role,tokenHash(token),encryptFactor(key,account.id,randomBytes(20)),validity]);
  await recordAdminAudit(db,{
    action:'account.'+kind, ...(actor ? {actor} : {}),entity:{type:'admin_account',id:account.id},
    after:{login:account.login,role:account.role},
  });
  return {token,expiresAt:rows[0].expiresAt};
}

export function inviteAdmin(pool:pg.Pool,key:Buffer,actor:AdminPrincipal,login:string,role:AdminRole) {
  return ownerTransaction(pool,actor,async db=>{
    if ((await db.query('SELECT 1 FROM admin_accounts WHERE login=$1',[login])).rowCount)
      throw new ApiError(409,'LOGIN_IN_USE','Этот логин уже есть в команде');
    const pending = (await db.query<{account_id:string}>('SELECT account_id FROM admin_access_links WHERE login=$1',[login])).rows[0];
    return issueLink(db,key,{id:pending?.account_id ?? randomUUID(),login,role},'invitation',actor);
  });
}

async function revokeSessions(db:pg.PoolClient,id:string) {
  await db.query('UPDATE admin_sessions SET revoked_at=now() WHERE admin_id=$1 AND revoked_at IS NULL',[id]);
}

export function changeTeam(pool:pg.Pool,key:Buffer,actor:AdminPrincipal,login:string,action:TeamAction,role?:AdminRole) {
  return ownerTransaction(pool,actor,async db=>{
    if (login === actor.login)
      throw new ApiError(422,'SELF_ACCESS','Свою роль и доступ может изменить другой владелец');
    const account = (await db.query<Account>('SELECT id,login,role,active FROM admin_accounts WHERE login=$1 FOR UPDATE',[login])).rows[0];
    if (action === 'cancel') {
      const link = (await db.query<AccessLink>('DELETE FROM admin_access_links WHERE login=$1 RETURNING account_id,login,kind,role',[login])).rows[0];
      if (!link) throw notFound();
      await recordAdminAudit(db,{action:'account.link_cancel',actor,entity:{type:'admin_account',id:link.account_id},before:{login,kind:link.kind,role:link.role}});
      return {};
    }
    if (!account) throw notFound();
    if (action === 'recover' || action === 'restore') {
      if (account.active !== (action === 'recover')) throw conflict();
      // Recovery immediately ends the previous access, even if the link is never used.
      await db.query('UPDATE admin_accounts SET active=false WHERE id=$1',[account.id]);
      await revokeSessions(db,account.id);
      return issueLink(db,key,account,'recovery',actor);
    }
    if (!account.active || action === 'role' && (!role || account.role === role)) throw conflict();
    const after = {role:role ?? account.role,active:action !== 'revoke'};
    await db.query('UPDATE admin_accounts SET role=$2,active=$3 WHERE id=$1',[account.id,after.role,after.active]);
    await db.query('DELETE FROM admin_access_links WHERE login=$1',[login]);
    await revokeSessions(db,account.id);
    await recordAdminAudit(db,{action:'account.'+action,actor,entity:{type:'admin_account',id:account.id},
      before:{login,role:account.role,active:account.active},after:{login,...after}});
    return {};
  });
}

export function recoverOwner(pool:pg.Pool,key:Buffer,login:string) {
  return transaction(pool,async db=>{
    await teamLock(db);
    const owner = (await db.query<Account>(`SELECT id,login,role,active FROM admin_accounts
      WHERE login=$1 AND role='super_admin' AND (active OR EXISTS(SELECT 1 FROM admin_access_links
        WHERE admin_access_links.login=admin_accounts.login AND kind='recovery')) FOR UPDATE`,[login])).rows[0];
    if (!owner) throw notFound();
    await db.query('UPDATE admin_accounts SET active=false WHERE id=$1',[owner.id]);
    await revokeSessions(db,owner.id);
    return issueLink(db,key,owner,'recovery');
  });
}

async function readLink(db:pg.Pool|pg.PoolClient,token:string) {
  const link = (await db.query<AccessLink>(`SELECT account_id,login,kind,role,factor FROM admin_access_links
    WHERE token_hash=$1 AND expires_at>now()`,[tokenHash(token)])).rows[0];
  if (!link) throw unavailable();
  return link;
}

export async function setupOptions(pool:pg.Pool,key:Buffer,ip:string,token:string) {
  await limitAttempts(pool,'setup_options',ip,token);
  const link = await readLink(pool,token);
  return {login:link.login,role:link.role,key:base32(decryptFactor(key,link.account_id,link.factor))};
}

export async function finishSetup(pool:pg.Pool,key:Buffer,ip:string,token:string,password:string,code:string) {
  await limitAttempts(pool,'setup',ip,token);
  const candidate = await readLink(pool,token);
  const step = factorStep(decryptFactor(key,candidate.account_id,candidate.factor),code);
  if (step === undefined) {
    await recordAdminAudit(pool,{action:'account.setup',result:'denied',entity:{type:'admin_account',id:candidate.account_id}});
    throw new ApiError(422,'FACTOR_INVALID','Проверьте ключ и текущий код из приложения');
  }
  const hash = await hashPassword(password);
  await transaction(pool,async db=>{
    await teamLock(db);
    const link = await readLink(db,token);
    if (link.kind === 'invitation') {
      const made = await db.query(`INSERT INTO admin_accounts(id,login,role,password_hash,totp_secret,last_totp_step)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[link.account_id,link.login,link.role,hash,link.factor,step]);
      if (made.rowCount !== 1) throw unavailable();
    } else {
      const done = await db.query(`UPDATE admin_accounts SET password_hash=$2,totp_secret=$3,last_totp_step=$4,active=true
        WHERE id=$1 AND role=$5 AND NOT active`,[link.account_id,hash,link.factor,step,link.role]);
      if (done.rowCount !== 1) throw unavailable();
      await revokeSessions(db,link.account_id);
    }
    await db.query('DELETE FROM admin_access_links WHERE login=$1',[link.login]);
    await recordAdminAudit(db,{action:'account.setup',actor:{id:link.account_id,login:link.login,role:link.role},
      entity:{type:'admin_account',id:link.account_id},after:{kind:link.kind}});
  });
}
