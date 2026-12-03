import type pg from 'pg';
import {randomBytes} from 'node:crypto';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {tokenHash} from '../identity/sessions.js';
import {breweryVisible,venueVisible,type Kind} from '../organizations/repository.js';

export const roles = ['owner','manager','editor'] as const;
export type Role = typeof roles[number];
export type StaffRole = Exclude<Role,'owner'>;
export type Identity = {kind:Kind;id:string};
type Db = pg.PoolClient | pg.Pool;
export const organizationFields = {
 venue:{table:'venues v',key:'venue_id',alias:'v',visible:`${venueVisible} AND ($2::boolean OR NOT v.is_test)`,admin:'venues'},
 brewery:{table:'breweries b',key:'brewery_id',alias:'b',visible:`${breweryVisible} AND $2::boolean IS NOT NULL`,admin:'breweries'},
} as const;

export const denied = () => new ApiError(403,'BUSINESS_ACCESS','У вас нет права на это действие в организации');

export function lockOrganization(db:pg.PoolClient,org:Identity) {
 return db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220035))',
  [organizationFields[org.kind].admin+':'+org.id.toLowerCase()]);
}

export async function activeAccount(db:pg.PoolClient,user:string) {
 const result=await db.query<{email:string}>(`SELECT email FROM users WHERE id=$1 AND status='active'
  AND email_verified_at IS NOT NULL AND (access_restricted_until IS NULL OR access_restricted_until<=now()) FOR SHARE`,[user]);
 if(!result.rows[0]) throw denied();
 return result.rows[0];
}

export async function card(db:Db,org:Identity,allowTest:boolean) {
 const {table,alias,visible}=organizationFields[org.kind];
 const row=(await db.query<{id:string;name:string;city:string|null}>(`SELECT id,name,city FROM ${table}
  WHERE ${alias}.id=$1 AND ${visible}`,[org.id,allowTest])).rows[0];
 if(!row) throw notFound();
 return row;
}

export function searchOrganizations(db:Db,kind:Kind,q:string,allowTest:boolean) {
 const {table,visible}=organizationFields[kind];
 return db.query(`SELECT id,name,city FROM ${table} WHERE ${visible}
  AND strpos(catalog_normalize(concat_ws(' ',name,city)),catalog_normalize($1))>0
  ORDER BY name,id LIMIT 30`,[q.trim(),allowTest]).then(result=>({items:result.rows}));
}

export async function accessibleOrganizations(db:Db,user:string,allowTest:boolean) {
 const {rows}=await db.query(`SELECT id,kind,name,role,version FROM (
  SELECT DISTINCT ON (id,kind) id,kind,name,role,version FROM (
   SELECT r.venue_id AS id,'venue' AS kind,v.name,m.role,m.version
   FROM business_members m JOIN business_verification_reviews r ON r.id=m.business_id
   JOIN venues v ON v.id=r.venue_id WHERE m.user_id=$1 AND m.revoked_at IS NULL AND r.state='verified'
     AND ${venueVisible} AND ($2 OR NOT v.is_test)
   UNION ALL
   SELECT r.brewery_id,'brewery',b.name,m.role,m.version
   FROM business_members m JOIN business_verification_reviews r ON r.id=m.business_id
   JOIN breweries b ON b.id=r.brewery_id WHERE m.user_id=$1 AND m.revoked_at IS NULL AND r.state='verified'
     AND ${breweryVisible}
   UNION ALL
   SELECT venue_id,'venue',name,role,version FROM business_network_access a WHERE a.user_id=$1 AND ($2 OR NOT a.is_test)
  ) AS accessible ORDER BY id,kind,CASE role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END
 ) AS selected ORDER BY name,id`,[user,allowTest]);
 return {items:rows};
}

export async function workspace<T>(pool:pg.Pool,org:Identity,user:string,allowTest:boolean,permitted:readonly Role[],
 action:(db:pg.PoolClient,businessId:string,role:Role,version:number)=>Promise<T>) {
 return transaction(pool,db=>workspaceIn(db,org,user,allowTest,permitted,action));
}

export async function workspaceIn<T>(db:pg.PoolClient,org:Identity,user:string,allowTest:boolean,permitted:readonly Role[],
 action:(db:pg.PoolClient,businessId:string,role:Role,version:number)=>Promise<T>) {
  await lockOrganization(db,org);
  await activeAccount(db,user);
  const {key}=organizationFields[org.kind];
  const row=(await db.query<{id:string;role:Role;version:number}>(`SELECT id,role,version FROM (
   SELECT r.id,m.role,m.version FROM business_verification_reviews r JOIN business_members m ON m.business_id=r.id
   WHERE r.${key}=$1 AND r.state='verified' AND m.user_id=$2 AND m.revoked_at IS NULL
   UNION ALL
   SELECT business_id,role,version FROM business_network_access WHERE venue_id=$1 AND user_id=$2 AND $3='venue'
  ) AS accessible WHERE role=ANY($4::text[])
  ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END LIMIT 1`,
  [org.id,user,org.kind,permitted])).rows[0];
  if(!row) throw denied();
  await card(db,org,allowTest);
  return action(db,row.id,row.role,row.version);
}

export function audit(db:pg.PoolClient,business:string,actor:string|null,action:string,details:object={},admin:string|null=null) {
 return db.query('INSERT INTO business_audit(business_id,actor_id,admin_id,action,details) VALUES($1,$2,$3,$4,$5)',
  [business,actor,admin,action,details]);
}

export async function staff(db:pg.PoolClient,business:string,viewer:string,role:Role) {
 const {rows}=await db.query(`SELECT m.user_id AS "userId",u.display_name AS name,m.role,m.version,
  EXISTS(SELECT 1 FROM business_representative_reviews r WHERE r.business_id=m.business_id AND r.user_id=m.user_id AND r.state='confirmed') AS "confirmed"
  FROM business_members m JOIN users u ON u.id=m.user_id WHERE m.business_id=$1
  AND m.revoked_at IS NULL AND u.status='active' ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END,u.display_name,u.id`,[business]);
 const {rows:[transfer]}=await db.query(`SELECT recipient_id AS "recipientId",expires_at AS "expiresAt"
  FROM business_transfers WHERE business_id=$1 AND expires_at>now() AND ($2=owner_id OR $2=recipient_id)`,[business,viewer]);
 const invitations=role==='owner'?(await db.query(`SELECT id,recipient_email AS email,role,expires_at AS "expiresAt"
  FROM business_invitations WHERE business_id=$1 AND resolved_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 100`,[business])).rows:[];
 return {items:rows,transfer:transfer??null,invitations};
}

export async function invite(db:pg.PoolClient,business:string,actor:string,email:string,role:StaffRole) {
 const token=randomBytes(32).toString('base64url');
 const count=await db.query(`SELECT count(*)::int AS total FROM business_invitations
  WHERE business_id=$1 AND resolved_at IS NULL AND expires_at>now()`,[business]);
 if(count.rows[0].total>=100) throw new ApiError(409,'INVITATION_LIMIT','Слишком много открытых приглашений');
 const normalized=email.toLowerCase();
 await db.query('UPDATE business_invitations SET resolved_at=now() WHERE business_id=$1 AND recipient_email=$2 AND resolved_at IS NULL',
  [business,normalized]);
 const {rows:[row]}=await db.query(`INSERT INTO business_invitations(business_id,inviter_id,recipient_email,role,token_hash)
  VALUES($1,$2,$3,$4,$5) RETURNING id,expires_at AS "expiresAt"`,[business,actor,normalized,role,tokenHash(token)]);
 await audit(db,business,actor,'staff.invited',{invitationId:row.id,role});
 return {token,expiresAt:row.expiresAt};
}

export async function cancelInvitation(db:pg.PoolClient,business:string,actor:string,id:string) {
 const result=await db.query(`UPDATE business_invitations SET resolved_at=now() WHERE business_id=$1 AND id=$2
  AND resolved_at IS NULL RETURNING id`,[business,id]);
 if(!result.rowCount) throw notFound();
 await audit(db,business,actor,'staff.invitation_cancelled',{invitationId:id});
}

export async function acceptInvitation(pool:pg.Pool,user:string,token:string,allowTest:boolean) {
 return transaction(pool,async db=>{
  const hash=tokenHash(token);
  const {rows:[target]}=await db.query(`SELECT coalesce(r.venue_id,r.brewery_id) AS id,
   CASE WHEN r.venue_id IS NULL THEN 'brewery' ELSE 'venue' END AS kind
   FROM business_invitations i JOIN business_verification_reviews r ON r.id=i.business_id
   WHERE i.token_hash=$1`,[hash]);
  if(!target) throw notFound();
  await lockOrganization(db,target);
  const account=await activeAccount(db,user);
  await card(db,target,allowTest);
  const {rows:[invitation]}=await db.query(`SELECT i.id,i.business_id,i.role FROM business_invitations i
   JOIN business_verification_reviews r ON r.id=i.business_id AND r.state='verified'
   JOIN business_members m ON m.business_id=r.id AND m.user_id=i.inviter_id AND m.role='owner' AND m.revoked_at IS NULL
   JOIN users u ON u.id=m.user_id AND u.status='active'
    AND (u.access_restricted_until IS NULL OR u.access_restricted_until<=now())
   WHERE i.token_hash=$1 AND i.recipient_email=$2 AND i.resolved_at IS NULL AND i.expires_at>now() FOR SHARE OF u`,[hash,account.email.toLowerCase()]);
  if(!invitation) throw notFound();
  const result=await db.query(`INSERT INTO business_members(business_id,user_id,role) VALUES($1,$2,$3)
   ON CONFLICT(business_id,user_id) DO UPDATE SET role=excluded.role,revoked_at=NULL,
    granted_at=now(),version=business_members.version+1 WHERE business_members.revoked_at IS NOT NULL`,
  [invitation.business_id,user,invitation.role]);
  if(!result.rowCount) throw new ApiError(409,'ALREADY_MEMBER','У аккаунта уже есть доступ к организации');
  await db.query('UPDATE business_invitations SET resolved_at=now() WHERE id=$1',[invitation.id]);
  await audit(db,invitation.business_id,user,'staff.accepted',{role:invitation.role});
  return target as Identity;
 });
}

export async function changeStaff(db:pg.PoolClient,business:string,actor:string,user:string,version:number,role:StaffRole|null) {
 const result=await db.query(`UPDATE business_members SET role=coalesce($4,role),version=version+1,
  revoked_at=CASE WHEN $4::text IS NULL THEN now() END WHERE business_id=$1 AND user_id=$2
  AND version=$3 AND role<>'owner' AND revoked_at IS NULL`,[business,user,version,role]);
 if(!result.rowCount) throw conflict();
 await audit(db,business,actor,role?'staff.role_changed':'staff.revoked',{userId:user,role,version:version+1});
}

export async function startTransfer(db:pg.PoolClient,business:string,owner:string,ownerVersion:number,recipient:string,version:number) {
 const {rowCount}=await db.query(`INSERT INTO business_transfers(business_id,owner_id,recipient_id,owner_version,recipient_version)
  SELECT m.business_id,$2,m.user_id,$3,m.version FROM business_members m
  JOIN business_representative_reviews r ON r.business_id=m.business_id AND r.user_id=m.user_id AND r.state='confirmed'
  JOIN users u ON u.id=m.user_id AND u.status='active'
  WHERE m.business_id=$1 AND m.user_id=$4 AND m.version=$5 AND m.revoked_at IS NULL AND m.role<>'owner'
  ON CONFLICT(business_id) DO UPDATE SET owner_id=excluded.owner_id,recipient_id=excluded.recipient_id,
   owner_version=excluded.owner_version,recipient_version=excluded.recipient_version,expires_at=excluded.expires_at`,
 [business,owner,ownerVersion,recipient,version]);
 if(!rowCount) throw new ApiError(409,'TRANSFER_REVIEW_REQUIRED','Преемник должен иметь действующий доступ и пройти проверку в Admin');
 await audit(db,business,owner,'ownership.requested',{userId:recipient});
}

export async function resolveTransfer(db:pg.PoolClient,business:string,user:string,version:number,accept:boolean) {
 const {rows:[row]}=await db.query(`SELECT t.owner_id,t.recipient_id,t.owner_version FROM business_transfers t
  JOIN business_members m ON m.business_id=t.business_id AND m.user_id=t.owner_id
   AND m.role='owner' AND m.revoked_at IS NULL AND m.version=t.owner_version
  JOIN users u ON u.id=m.user_id AND u.status='active'
   AND (u.access_restricted_until IS NULL OR u.access_restricted_until<=now())
  WHERE t.business_id=$1 AND (t.recipient_id=$2 OR (NOT $3 AND t.owner_id=$2))
   AND (NOT $3 OR (t.expires_at>now() AND t.recipient_version=$4 AND EXISTS (
    SELECT 1 FROM business_representative_reviews r WHERE r.business_id=t.business_id AND r.user_id=t.recipient_id AND r.state='confirmed'))) FOR SHARE OF u`,
 [business,user,accept,version]);
 if(!row) throw conflict();
 if(accept) {
  await db.query("UPDATE business_members SET role='manager',version=version+1 WHERE business_id=$1 AND user_id=$2",[business,row.owner_id]);
  await db.query("UPDATE business_members SET role='owner',version=version+1 WHERE business_id=$1 AND user_id=$2",[business,user]);
  await db.query('UPDATE business_invitations SET resolved_at=now() WHERE business_id=$1 AND resolved_at IS NULL',[business]);
 }
 await db.query('DELETE FROM business_transfers WHERE business_id=$1',[business]);
 await audit(db,business,user,accept?'ownership.transferred':'ownership.cancelled');
}
