import type pg from 'pg';
import type {AdminPrincipal} from '../admin/access.js';
import {authorizeOperator,auditOperator} from '../admin/operator.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {Kind} from '../organizations/repository.js';
import {activeAccount,audit,card,lockOrganization,organizationFields} from './access.js';

export type Claim = {
 kind:Kind; organizationId:string|null; name:string; city:string; contact:string; evidence:string; evidenceImageId?:string|null;
};
export type Decision = {approve:boolean; organizationId:string|null; reason:string};

export async function submitClaim(pool:pg.Pool,user:string,input:Claim,allowTest:boolean) {
 return transaction(pool,async db=>{
  await activeAccount(db,user);
  const proof=input.evidenceImageId??null;
  if(proof&&!(await db.query(`SELECT 1 FROM business_claim_uploads ev
   JOIN media_assets a ON a.id=ev.media_id AND a.owner_id=ev.applicant_id
   WHERE ev.media_id=$1 AND ev.applicant_id=$2 AND a.deleted_at IS NULL AND a.moderation_status<>'hidden' FOR SHARE OF a`,
  [proof,user])).rowCount) throw notFound();
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220057))',[user]);
  const {rows:[budget]}=await db.query(`SELECT count(*)::int AS n FROM business_claims
   WHERE applicant_id=$1 AND created_at>=now()-interval '24 hours'`,[user]);
  if(budget.n>=10) throw new ApiError(429,'CLAIM_LIMIT','Дневной лимит заявок исчерпан');
  const target=input.organizationId?await card(db,{kind:input.kind,id:input.organizationId},allowTest):null;
  const name=target?.name??input.name.trim(),city=target?.city??input.city.trim();
  const {table,visible}=organizationFields[input.kind];
  if(!target) {
   const matches=await db.query(`SELECT id FROM ${table} WHERE catalog_normalize(name)=catalog_normalize($1)
    AND ${visible} AND catalog_normalize(coalesce(city,''))=catalog_normalize($3) LIMIT 1`,[name,allowTest,city]);
   if(matches.rowCount) throw new ApiError(409,'ORGANIZATION_EXISTS','Выберите существующую карточку организации');
  }
  const {rows:[result]}=await db.query(`INSERT INTO business_claims(applicant_id,kind,organization_id,proposed_name,city,contact,evidence,evidence_image_id)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id,state`,
  [user,input.kind,input.organizationId,name,city,input.contact.trim(),input.evidence.trim(),proof]);
  if(!result) throw new ApiError(409,'CLAIM_EXISTS','Такая заявка уже на рассмотрении');
  return result;
 });
}

export async function myClaims(pool:pg.Pool,user:string) {
 const {rows}=await pool.query(`SELECT id,kind,organization_id AS "organizationId",proposed_name AS name,city,state,decision,
  created_at AS "createdAt" FROM business_claims WHERE applicant_id=$1 ORDER BY created_at DESC LIMIT 100`,[user]);
 return {items:rows};
}

export async function adminClaims(pool:pg.Pool) {
 const {rows}=await pool.query(`SELECT c.id,c.kind,c.organization_id AS "organizationId",c.proposed_name AS name,c.city,
  c.contact,c.evidence,c.evidence_image_id IS NOT NULL AS "hasEvidence",c.state,c.decision,c.created_at AS "createdAt",u.display_name AS applicant,c.applicant_id AS "applicantId"
  FROM business_claims c JOIN users u ON u.id=c.applicant_id
  ORDER BY (c.state='pending') DESC,c.created_at DESC LIMIT 100`);
 return {items:rows};
}

export function decideClaim(pool:pg.Pool,actor:AdminPrincipal,id:string,input:Decision,allowTest:boolean) {
 return transaction(pool,async db=>{
  const {rows:[claim]}=await db.query('SELECT * FROM business_claims WHERE id=$1 FOR UPDATE',[id]);
  if(!claim) throw notFound();
  const kind=claim.kind as Kind,{key,admin}=organizationFields[kind];
  await authorizeOperator(db,actor,admin);
  if(claim.state!=='pending') throw conflict();
  const reason=input.reason.trim();
  let business:string|null=null;
  const orgId=claim.organization_id??input.organizationId;
  if(input.approve) {
   if(!orgId || (claim.organization_id && input.organizationId && input.organizationId!==claim.organization_id))
    throw new ApiError(422,'CANONICAL_CARD_REQUIRED','Укажите действующую карточку этой организации');
   const org={kind,id:orgId};
   await lockOrganization(db,org);
   await activeAccount(db,claim.applicant_id);
   await card(db,org,allowTest);
   const {rows:[review]}=await db.query(`INSERT INTO business_verification_reviews(${key},state,source,note)
    VALUES($1,'verified','Заявка KraPiva for Business',$2)
    ON CONFLICT(${key}) DO UPDATE SET state='verified',version=business_verification_reviews.version+1,updated_at=now(),
    note=CASE WHEN business_verification_reviews.state='pending' THEN excluded.note ELSE business_verification_reviews.note END
    WHERE business_verification_reviews.state IN ('pending','verified') RETURNING id`,[orgId,reason]);
   if(!review) throw new ApiError(409,'BUSINESS_REVIEW_REQUIRED','Сначала пересмотрите статус организации');
   business=review.id as string;
   const occupied=await db.query("SELECT 1 FROM business_members WHERE business_id=$1 AND role='owner' AND revoked_at IS NULL",[business]);
   if(occupied.rowCount) throw new ApiError(409,'OWNER_EXISTS','У организации уже есть владелец');
   await db.query(`INSERT INTO business_representative_reviews(business_id,user_id,proposed_role,state,reason)
    VALUES($1,$2,'owner','confirmed',$3) ON CONFLICT(business_id,user_id) DO UPDATE SET proposed_role='owner',
    state='confirmed',reason=excluded.reason,updated_at=now(),version=business_representative_reviews.version+1`,
   [business,claim.applicant_id,reason]);
   await db.query(`INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,'owner')
    ON CONFLICT(business_id,user_id) DO UPDATE SET role='owner',version=business_members.version+1,revoked_at=NULL,granted_at=now()`,
   [business,claim.applicant_id]);
   await audit(db,business,null,'ownership.granted',{claimId:id},actor.id);
  }
  const state=input.approve?'approved':'rejected';
  await db.query(`UPDATE business_claims SET state=$2,business_id=$3,decision=$4,decided_at=now(),
   organization_id=coalesce(organization_id,$5) WHERE id=$1`,[id,state,business,reason,input.approve?orgId:null]);
  await auditOperator(db,actor,{action:'business.claim_decision',type:'business_claim',id,after:{state,organizationId:orgId},reason});
  return {state};
 });
}
