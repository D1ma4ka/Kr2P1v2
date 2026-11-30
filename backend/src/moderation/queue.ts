import type pg from 'pg';
import type {AdminPrincipal} from '../admin/access.js';
import {authorizeOperator,auditOperator} from '../admin/operator.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';

export const reportPriorities = ['low','normal','urgent'] as const;
export type ReportTriage = {
 version:number;
 priority:typeof reportPriorities[number];
 assignedAdminId:string|null;
};
const reviewers = "active AND role IN ('super_admin','administrator','moderator')";

export async function reportReviewers(pool:pg.Pool) {
 const {rows}=await pool.query(`SELECT id,login FROM admin_accounts WHERE ${reviewers} ORDER BY login`);
 return {items:rows};
}

export async function reportHistory(pool:pg.Pool,reportId:string,subjectId:string) {
 const {rows}=await pool.query(`SELECT e.action,e.reason,e.created_at AS "createdAt",a.login AS actor
  FROM audit_events e LEFT JOIN admin_accounts a ON a.id=e.admin_actor_id
  WHERE e.admin_result='success' AND (
   (e.entity_id=$1 AND e.entity_type='report' AND e.action IN ('moderation.triage','moderation.question'))
   OR (e.entity_id=$2 AND e.action IN ('moderation.hide','moderation.restore','moderation.dismiss') AND e.after_value->>'reportId'=$1::uuid::text)
  ) ORDER BY e.created_at DESC,e.id DESC LIMIT 50`,[reportId,subjectId]);
 return rows;
}

export function triageReport(pool:pg.Pool,actor:AdminPrincipal,id:string,input:ReportTriage) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'reports');
  const {priority,assignedAdminId,version}=input;
  const fields='priority,assigned_admin_id AS "assignedAdminId"';
  const prior=(await db.query(`SELECT ${fields},version FROM reports WHERE id=$1 FOR UPDATE`,[id])).rows[0];
  if(!prior) throw notFound();
  if(prior.version!==version) throw conflict();
  if(prior.priority===priority&&prior.assignedAdminId===assignedAdminId) return prior;
  if(assignedAdminId&&!(await db.query(`SELECT id FROM admin_accounts WHERE id=$1 AND ${reviewers} FOR SHARE`,
   [assignedAdminId])).rowCount) throw new ApiError(422,'REVIEWER_UNAVAILABLE','Этот сотрудник больше не может рассматривать жалобы');
  const result=(await db.query(`UPDATE reports SET priority=$2,assigned_admin_id=$3,version=version+1
   WHERE id=$1 RETURNING ${fields},version`,[id,priority,assignedAdminId])).rows[0];
  await auditOperator(db,actor,{action:'moderation.triage',type:'report',id,
   before:{priority:prior.priority,assignedAdminId:prior.assignedAdminId},after:{priority,assignedAdminId}});
  return result;
 });
}
