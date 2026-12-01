import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError} from '../http/errors.js';
import {checkPassword} from './passwords.js';

export async function requestDeletion(pool: pg.Pool, identity: {userId: string} | {email: string}, password: string) {
  const byId = 'userId' in identity;
  const candidate = (await pool.query<{id: string; password_hash: string}>(
    `SELECT id,password_hash FROM users WHERE ${byId ? 'id=$1' : 'email=$1'} AND status='active'`,
    [byId ? identity.userId : identity.email.trim().toLowerCase()]
  )).rows[0];
  if (!await checkPassword(password, candidate?.password_hash ?? null) || !candidate)
    throw new ApiError(403, 'CONFIRMATION_FAILED', 'Не удалось подтвердить данные аккаунта');
  return transaction(pool, async client => {
    const result = await client.query(
      "UPDATE users SET status='suspended',updated_at=now() WHERE id=$1 AND password_hash=$2 AND status='active' RETURNING id",
      [candidate.id, candidate.password_hash]);
    if (!result.rowCount) throw new ApiError(403, 'CONFIRMATION_FAILED', 'Подтвердите данные аккаунта повторно');
    const args = [candidate.id];
    await client.query(`WITH revoked AS (
       UPDATE business_members SET revoked_at=now(),version=version+1 WHERE user_id=$1 AND revoked_at IS NULL
       RETURNING business_id,role
      ) INSERT INTO business_audit(business_id,action,details)
        SELECT business_id,'staff.account_closed',jsonb_build_object('role',role) FROM revoked`,args);
    await client.query('UPDATE business_invitations SET resolved_at=now() WHERE inviter_id=$1 AND resolved_at IS NULL',args);
    await client.query('DELETE FROM business_transfers WHERE owner_id=$1 OR recipient_id=$1',args);
    const request = await client.query('INSERT INTO account_deletion_requests(user_id) VALUES($1) RETURNING erase_after',args);
    await client.query('UPDATE sessions SET revoked_at=coalesce(revoked_at,now()) WHERE user_id=$1',args);
    await client.query('DELETE FROM refresh_tokens WHERE user_id=$1',args);
    await client.query('DELETE FROM account_tokens WHERE user_id=$1',args);
    await client.query('DELETE FROM password_reset_codes WHERE user_id=$1',args);
    await client.query('DELETE FROM email_verification_codes WHERE user_id=$1',args);
    return {eraseAfter: request.rows[0].erase_after, message: 'Запрос принят. Доступ закрыт. Удаление запланировано.'};
  });
}
