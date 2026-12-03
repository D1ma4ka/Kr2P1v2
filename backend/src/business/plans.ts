import type pg from 'pg';
import type {AdminPrincipal} from '../admin/access.js';
import {authorizeOperator,auditOperator} from '../admin/operator.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict} from '../http/errors.js';
import {validDate} from '../checkins/queries.js';
import {audit,card,lockOrganization,organizationFields,type Identity} from './access.js';

const columns='code,version,name,publications,analytics_export AS "analyticsExport",posts_per_day AS "postsPerDay",pending_proposals AS "pendingProposals",pos_sync AS "posSync"';
type Plan={code:string;version:number;name:string;publications:boolean;analyticsExport:boolean;postsPerDay:number;pendingProposals:number;posSync:boolean};

export async function activePlan(db:pg.PoolClient,business:string) {
 const {rows:[assigned]}=await db.query<Plan&{endsAt:Date;startedAt:Date;assignmentKind:string}>(`SELECT ${columns},a.ends_at AS "endsAt",a.started_at AS "startedAt",a.assignment_kind AS "assignmentKind"
  FROM business_plan_assignments a JOIN business_plan_versions p ON (p.code,p.version)=(a.plan_code,a.plan_version)
  WHERE a.business_id=$1 AND a.ended_at IS NULL AND a.started_at<=now() AND a.ends_at>now() ORDER BY a.started_at DESC LIMIT 1`,[business]);
 if(assigned) return assigned;
 const {rows:[free]}=await db.query<Plan>(`SELECT ${columns} FROM business_plan_versions WHERE code='free' ORDER BY version DESC LIMIT 1`);
 if(!free) throw new ApiError(503,'PLAN_UNAVAILABLE','Доступность функций временно не определена');
 return {...free,endsAt:null,startedAt:null,assignmentKind:null};
}

export function requirePlanFeature(plan:Plan,feature:'publications'|'analyticsExport'|'posSync') {
 if(!plan[feature]) throw new ApiError(403,'PLAN_FEATURE_DISABLED','Действующий тариф не включает эту функцию');
}

export async function adminPlans(pool:pg.Pool) {
 const {rows}=await pool.query(`SELECT DISTINCT ON (code) ${columns} FROM business_plan_versions ORDER BY code,version DESC LIMIT 100`);
 return {items:rows};
}

export function savePlan(pool:pg.Pool,actor:AdminPrincipal,input:Omit<Plan,'posSync'>&{posSync?:boolean},reason:string) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'settings');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220055))',[input.code]);
  const {rows:[old]}=await db.query('SELECT version,pos_sync FROM business_plan_versions WHERE code=$1 ORDER BY version DESC LIMIT 1',[input.code]);
  if((old?.version??0)!==input.version) throw conflict();
  const version=input.version+1;
  const posSync=input.posSync??old?.pos_sync??false;
  await db.query(`INSERT INTO business_plan_versions(code,version,name,publications,analytics_export,posts_per_day,pending_proposals,pos_sync)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[input.code,version,input.name.trim(),input.publications,input.analyticsExport,input.postsPerDay,input.pendingProposals,posSync]);
  const change={...input,version,posSync};
  await auditOperator(db,actor,{action:'business.plan_saved',type:'business_plan',id:'00000000-0000-4000-8000-000000000055',reason,after:change});
  return change;
 });
}

export function assignTestPlan(pool:pg.Pool,actor:AdminPrincipal,org:Identity,input:{code:string;version:number;endsAt:string},reason:string) {
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'settings');
  if(!validDate(input.endsAt)||Date.parse(input.endsAt)<=Date.now())
   throw new ApiError(422,'INVALID_PLAN_END','Укажите дату окончания в будущем');
  await lockOrganization(db,org);
  await card(db,org,true);
  const {rows:[review]}=await db.query(`SELECT id FROM business_verification_reviews WHERE ${organizationFields[org.kind].key}=$1 AND state='verified'`,[org.id]);
  if(!review) throw new ApiError(409,'REVIEW_REQUIRED','Сначала подтвердите организацию');
  if(!(await db.query('SELECT 1 FROM business_plan_versions WHERE code=$1 AND version=$2',[input.code,input.version])).rowCount) throw conflict();
  if((await db.query(`SELECT 1 FROM business_plan_assignments WHERE business_id=$1 AND
    assignment_kind='trial' AND ended_at IS NULL AND ends_at>now()`,[review.id])).rowCount)
   throw new ApiError(409,'ACTIVE_TRIAL','Завершите пробный период перед тестовым назначением');
  await db.query('UPDATE business_plan_assignments SET ended_at=least(now(),ends_at) WHERE business_id=$1 AND ended_at IS NULL',[review.id]);
  const {rows:[assignment]}=await db.query(`INSERT INTO business_plan_assignments(business_id,plan_code,plan_version,ends_at)
   VALUES($1,$2,$3,$4) RETURNING id,started_at AS "startedAt",ends_at AS "endsAt"`,[review.id,input.code,input.version,input.endsAt]);
  await audit(db,review.id,null,'plan.assigned',{...input,reason},actor.id);
  return assignment;
 });
}
