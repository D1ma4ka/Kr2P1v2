import type pg from 'pg';
import {authorizeOperator,auditOperator} from './operator.js';
import type {AdminPrincipal} from './access.js';
import {transaction} from '../db/pool.js';
import {ApiError,notFound} from '../http/errors.js';

export async function reviewErasure(pool:pg.Pool,actor:AdminPrincipal,id:string,reason:string) {
 if(!['super_admin','administrator'].includes(actor.role))
  throw new ApiError(403,'FORBIDDEN','Запросы на удаление рассматривают администраторы');
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'users');
  const {rows}=await db.query(`SELECT erase_after FROM account_deletion_requests
   WHERE user_id=$1 AND completed_at IS NULL FOR SHARE`,[id]);
  if(!rows[0]) throw notFound();
  await auditOperator(db,actor,{action:'user.deletion.review',type:'user',id,reason:reason.trim(),after:{eraseAfter:rows[0].erase_after}});
  return {reviewed:true};
 });
}
