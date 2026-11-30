import type pg from 'pg';
import {authorizeOperator,auditOperator} from '../admin/operator.js';
import type {AdminPrincipal} from '../admin/access.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';

const columns = {access:'access_restricted_until',publishing:'publishing_restricted_until'} as const;
export const restrictionHours = [24,72,168,720] as const;
export type Restriction = {
 scope: keyof typeof columns;
 hours: typeof restrictionHours[number] | null;
 version: number;
 reason: string;
};

export async function saveRestriction(pool:pg.Pool,actor:AdminPrincipal,id:string,input:Restriction) {
 const column=columns[input.scope];
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'users');
  const user=(await db.query(`SELECT status,role,restriction_version,${column} AS until
    FROM users WHERE id=$1 FOR UPDATE`,[id])).rows[0];
  if(!user||user.status==='deleted') throw notFound();
  if(user.status!=='active'||user.restriction_version!==input.version) throw conflict();
  if(user.role!=='user'&&actor.role!=='super_admin') throw new ApiError(403,'FORBIDDEN','Требуется владелец панели');
  const {rows}=await db.query(`UPDATE users SET ${column}=CASE WHEN $2::integer IS NULL THEN NULL
     ELSE statement_timestamp()+make_interval(hours=>$2) END,restriction_version=restriction_version+1,updated_at=now()
     WHERE id=$1 RETURNING ${column} AS until,restriction_version AS version`,[id,input.hours]);
  if(input.scope==='access'&&input.hours!==null)
   await db.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[id]);
  const result=rows[0];
  await auditOperator(db,actor,{action:'user.restrict_'+input.scope,type:'user',id,reason:input.reason.trim(),
   before:{until:user.until},after:{until:result.until}});
  return result;
 });
}

export async function requirePublishing(db:pg.PoolClient,user:string) {
 const {rows}=await db.query(`SELECT status,access_restricted_until>statement_timestamp() AS access_limited,
  publishing_restricted_until>statement_timestamp() AS publishing_limited
  FROM users WHERE id=$1 FOR SHARE`,[user]);
 const account=rows[0];
 if(!account||account.status!=='active'||account.access_limited)
  throw new ApiError(401,'UNAUTHORIZED','Требуется вход');
 if(account.publishing_limited)
  throw new ApiError(403,'PUBLISHING_RESTRICTED','Публикации временно ограничены. Личный дневник доступен');
}
