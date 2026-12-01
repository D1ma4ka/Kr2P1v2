import type pg from 'pg';
import {audit} from '../business/access.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {AdminPrincipal} from './access.js';
import {authorizeOperator,auditOperator} from './operator.js';

export type OrganizationType = 'venues'|'breweries';
export type Review = {version:number;state:'pending'|'verified'|'rejected'|'archived';source:string;note:string};
export type Representative = {version:number;state:'pending'|'confirmed'|'rejected'|'revoked';proposedRole:'owner'|'manager'|'editor';reason:string};
const typeColumn = {venues:'venue_id',breweries:'brewery_id'} as const;
type Connection = pg.Pool|pg.PoolClient;

async function organization(db:Connection,kind:OrganizationType,id:string,allowTest:boolean) {
 const venue = kind==='venues';
 const row=(await db.query(`SELECT id,name FROM ${venue?'venues':'breweries'} WHERE id=$1${venue?' AND (NOT is_test OR $2)':''}`,
  venue?[id,allowTest]:[id])).rows[0];
 if (!row) throw notFound();
 return row;
}

const reviewFields='id,version,state,source,note,updated_at AS "updatedAt"';
export async function businessReview(db:Connection,kind:OrganizationType,id:string,allowTest:boolean) {
 const org=await organization(db,kind,id,allowTest);
 const column=typeColumn[kind];
 const [status,followers]=await Promise.all([
  db.query(`SELECT ${reviewFields} FROM business_verification_reviews WHERE ${column}=$1`,[id]),
  db.query(`SELECT count(*)::int AS count FROM organization_subscriptions s JOIN users u ON u.id=s.user_id AND u.status='active'
   WHERE s.${column}=$1`,[id]),
 ]);
 const review=status.rows[0]??null;
 const people=review?(await db.query(`SELECT r.user_id AS "userId",u.display_name AS name,r.proposed_role AS "proposedRole",
    r.state,r.version,r.reason,r.updated_at AS "updatedAt"
   FROM business_representative_reviews r JOIN users u ON u.id=r.user_id AND u.status<>'deleted'
   WHERE r.business_id=$1 ORDER BY r.updated_at DESC,u.display_name LIMIT 100`,[review.id])).rows:[];
 return {organization:org,review,followers:followers.rows[0].count,people};
}

const requireOwner = (actor:AdminPrincipal) => {
 if (actor.role!=='super_admin') throw new ApiError(403,'FORBIDDEN','Требуется владелец панели');
};

export function changeBusinessReview(pool:pg.Pool,actor:AdminPrincipal,kind:OrganizationType,id:string,input:Review,allowTest:boolean) {
 requireOwner(actor);
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,kind);
  await organization(db,kind,id,allowTest);
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220035))',[kind+':'+id.toLowerCase()]);
  const column=typeColumn[kind];
  const before=(await db.query(`SELECT ${reviewFields} FROM business_verification_reviews WHERE ${column}=$1 FOR UPDATE`,[id])).rows[0];
  if ((before?.version??0)!==input.version) throw conflict();
  const {rows}=await db.query(`INSERT INTO business_verification_reviews(${column},state,source,note) VALUES($1,$2,$3,$4)
   ON CONFLICT(${column}) DO UPDATE SET state=excluded.state,source=excluded.source,note=excluded.note,
    version=business_verification_reviews.version+1,updated_at=now() RETURNING ${reviewFields}`,
  [id,input.state,input.source.trim(),input.note.trim()]);
  const after=rows[0];
  if(before?.state==='verified'&&input.state!=='verified') {
   await db.query('UPDATE business_invitations SET resolved_at=now() WHERE business_id=$1 AND resolved_at IS NULL',[after.id]);
   await db.query('DELETE FROM business_transfers WHERE business_id=$1',[after.id]);
  }
  await auditOperator(db,actor,{action:'business.review',type:kind==='venues'?'venue':'brewery',id,reason:input.note.trim(),
   ...(before?{before:{state:before.state,version:before.version}}:{}),after:{state:after.state,version:after.version}});
  return after;
 });
}

export function changeRepresentative(pool:pg.Pool,actor:AdminPrincipal,kind:OrganizationType,id:string,user:string,
 input:Representative,allowTest:boolean) {
 requireOwner(actor);
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,kind);
  await organization(db,kind,id,allowTest);
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220035))',[kind+':'+id.toLowerCase()]);
  const review=(await db.query<{id:string;state:string}>(`SELECT id,state FROM business_verification_reviews
   WHERE ${typeColumn[kind]}=$1 FOR SHARE`,[id])).rows[0];
  if (!review || input.state==='confirmed'&&review.state!=='verified')
   throw new ApiError(409,'BUSINESS_REVIEW_REQUIRED','Перед подтверждением представителя проверьте организацию');
  if (!(await db.query("SELECT 1 FROM users WHERE id=$1 AND status='active' FOR SHARE",[user])).rowCount) throw notFound();
  const before=(await db.query('SELECT version,state,proposed_role FROM business_representative_reviews WHERE business_id=$1 AND user_id=$2 FOR UPDATE',
   [review.id,user])).rows[0];
  if ((before?.version??0)!==input.version) throw conflict();
  const {rows}=await db.query(`INSERT INTO business_representative_reviews(business_id,user_id,proposed_role,state,reason)
   VALUES($1,$2,$3,$4,$5) ON CONFLICT(business_id,user_id) DO UPDATE SET proposed_role=excluded.proposed_role,
     state=excluded.state,reason=excluded.reason,version=business_representative_reviews.version+1,updated_at=now()
   RETURNING version,state`,[review.id,user,input.proposedRole,input.state,input.reason.trim()]);
  if(input.state==='revoked'||(input.state==='rejected'&&before?.state==='confirmed')) {
   const revoked=await db.query('UPDATE business_members SET revoked_at=now(),version=version+1 WHERE business_id=$1 AND user_id=$2 AND revoked_at IS NULL',
    [review.id,user]);
   if(revoked.rowCount) {
    await db.query('UPDATE business_invitations SET resolved_at=now() WHERE business_id=$1 AND inviter_id=$2 AND resolved_at IS NULL',[review.id,user]);
    await db.query('DELETE FROM business_transfers WHERE business_id=$1 AND (owner_id=$2 OR recipient_id=$2)',[review.id,user]);
    await audit(db,review.id,null,'staff.revoked_by_platform',{},actor.id);
   }
  }
  await auditOperator(db,actor,{action:'business.representative_review',type:kind==='venues'?'venue':'brewery',id,reason:input.reason.trim(),
   ...(before?{before:{state:before.state,role:before.proposed_role}}:{}),
   after:{user,state:input.state,role:input.proposedRole,version:rows[0].version}});
  return rows[0];
 });
}
