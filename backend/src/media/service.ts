import {businessPostJoins,businessPostVisible} from '../business/visibility.js';
import {authorizeOperator,auditOperator} from '../admin/operator.js';
import type {AdminPrincipal} from '../admin/access.js';
import {visible,active} from '../checkins/queries.js';
import { randomUUID, createHash } from 'node:crypto';
import sharp from 'sharp';
import type pg from 'pg';
import { transaction } from '../db/pool.js';
import { ApiError, conflict, notFound } from '../http/errors.js';
import {requirePublishing} from '../moderation/restrictions.js';
import {publishedEvent} from '../discovery/visibility.js';
import {helpEnabled,lockIdeas} from '../help/routes.js';
import {assertFeedbackScreenshot} from '../support/routes.js';
import {attachVenuePhoto,galleryVenue} from '../venues/photos.js';
import type { Storage } from './storage.js';
export interface Media { id:string;width:number;height:number;sizeBytes:number;contentType:string; }
const catalogTables = {catalog:'beer_positions',breweries:'breweries',venues:'venues',events:'discovery_events',badges:'badge_rules'} as const;
const entityType={catalog:'position',breweries:'brewery',venues:'venue',events:'event',badges:'badge'} as const;
const eventScope=` AND (venue_id IS NULL OR EXISTS(SELECT 1 FROM venues v WHERE v.id=venue_id AND (NOT v.is_test OR $2)))`;
export type MediaSection = keyof typeof catalogTables;
export type Stored = {id:string;key:string;thumbnailKey:string;data:Buffer;width:number;height:number};
const columns='id,width,height,size_bytes AS "sizeBytes",content_type AS "contentType"';
export class MediaService {
 private inFlight=0;
 constructor(private pool:pg.Pool,private storage:Storage) {}
 async ready() {await this.storage.check();}
 private async insertUserImage(db:pg.PoolClient,owner:string,{id,key,thumbnailKey,data,width,height}:Stored) {
  const result=await db.query<Media>(`INSERT INTO media_assets(id,owner_id,storage_key,thumbnail_key,content_type,size_bytes,width,height,sha256)
   VALUES($1,$2,$3,$4,'image/jpeg',$5,$6,$7,$8) RETURNING ${columns}`,
   [id,owner,key,thumbnailKey,data.length,width,height,createHash('sha256').update(data).digest('hex')]);
  return result.rows[0]!;
 }
 async upload(owner:string,input:Buffer,contentType:string):Promise<Media> {
  return this.store(input,contentType,(db,stored)=>this.insertUserImage(db,owner,stored));
 }
 async uploadFeedbackScreenshot(owner:string,report:string,input:Buffer,contentType:string):Promise<Media> {
  return this.store(input,contentType,async(db,stored)=>{
   await assertFeedbackScreenshot(db,owner,report);
   const asset=await this.insertUserImage(db,owner,stored);
   await db.query("UPDATE media_assets SET moderation_status='hidden' WHERE id=$1",[asset.id]);
   await db.query('UPDATE support_reports SET screenshot_id=$2 WHERE id=$1',[report,asset.id]);
   return asset;
  });
 }
 async getFeedbackScreenshot(report:string) {
  const {rows:[asset]}=await this.pool.query(`SELECT a.storage_key FROM support_reports r
   JOIN media_assets a ON a.id=r.screenshot_id AND a.owner_id=r.user_id WHERE r.id=$1 AND a.deleted_at IS NULL`,[report]);
  if(!asset?.storage_key) throw notFound();
  return this.storage.get(asset.storage_key);
 }
 async uploadIdeaImage(owner:string,idea:string,input:Buffer,contentType:string) {
  return this.store(input,contentType,async(db,stored)=>{
   await helpEnabled(db);
   const [row]=await lockIdeas(db,[idea]);
   if(row?.author_id!==owner) throw notFound();
   if(row.status!=='reviewing'||row.published||row.merged_into||row.image_id) throw conflict();
   const asset=await this.insertUserImage(db,owner,stored);
   await db.query("UPDATE media_assets SET moderation_status='hidden' WHERE id=$1",[asset.id]);
   await db.query('UPDATE improvement_ideas SET image_id=$2,version=version+1 WHERE id=$1',[idea,asset.id]);
   return asset;
  });
 }
 async getIdeaImage(idea:string) {
  const {rows:[asset]}=await this.pool.query(`SELECT a.storage_key FROM improvement_ideas i
   JOIN media_assets a ON a.id=i.image_id AND a.owner_id=i.author_id WHERE i.id=$1 AND a.deleted_at IS NULL`,[idea]);
  if(!asset?.storage_key) throw notFound();
  return this.storage.get(asset.storage_key);
 }
 async uploadClaimEvidence(owner:string,input:Buffer,contentType:string):Promise<Media> {
  return this.store(input,contentType,async(db,stored)=>{
   const user=await db.query(`SELECT id FROM users WHERE id=$1 AND status='active'
    AND email_verified_at IS NOT NULL AND (access_restricted_until IS NULL OR access_restricted_until<=now()) FOR SHARE`,[owner]);
   if(!user.rowCount) throw notFound();
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220056))',[owner]);
   const {rows:[budget]}=await db.query(`SELECT count(*)::int AS n FROM business_claim_uploads
    WHERE applicant_id=$1 AND created_at>=now()-interval '24 hours'`,[owner]);
   if(budget.n>=8) throw new ApiError(429,'EVIDENCE_LIMIT','Дневной лимит загрузок исчерпан');
   const asset=await this.insertUserImage(db,owner,stored);
   await db.query('INSERT INTO business_claim_uploads(media_id,applicant_id) VALUES($1,$2)',[asset.id,owner]);
   return asset;
  });
 }
 async getClaimEvidence(claim:string) {
  const {rows:[asset]}=await this.pool.query(`SELECT a.storage_key FROM business_claims c
   JOIN business_claim_uploads ev ON ev.media_id=c.evidence_image_id AND ev.applicant_id=c.applicant_id
   JOIN media_assets a ON a.id=ev.media_id AND a.owner_id=ev.applicant_id
   WHERE c.id=$1 AND a.deleted_at IS NULL AND a.moderation_status<>'hidden'`,[claim]);
  if(!asset?.storage_key) throw notFound();
  return this.storage.get(asset.storage_key);
 }
 async uploadBusinessImage(input:Buffer,contentType:string,attach:(db:pg.PoolClient,stored:Stored)=>Promise<Media>) {
  return this.store(input,contentType,attach);
 }
 async insertBusinessImage(db:pg.PoolClient,business:string,{id,key,thumbnailKey,data,width,height}:Stored,status:'pending'|'approved') {
  const {rows}=await db.query<Media>(`INSERT INTO media_assets(id,business_owner_id,storage_key,thumbnail_key,content_type,
   size_bytes,width,height,sha256,moderation_status) VALUES($1,$2,$3,$4,'image/jpeg',$5,$6,$7,$8,$9) RETURNING ${columns}`,
  [id,business,key,thumbnailKey,data.length,width,height,createHash('sha256').update(data).digest('hex'),status]);
  return rows[0]!;
 }
 async getBusinessImage(db:pg.PoolClient,business:string,id:string) {
  const {rows:[asset]}=await db.query(`SELECT thumbnail_key FROM media_assets
   WHERE business_owner_id=$1 AND id=$2 AND deleted_at IS NULL AND moderation_status<>'hidden'`,[business,id]);
  if(!asset?.thumbnail_key) throw notFound();
  return this.storage.get(asset.thumbnail_key);
 }
 private async store(input:Buffer,contentType:string,write:(client:pg.PoolClient,stored:Stored)=>Promise<Media>):Promise<Media> {
  if(this.inFlight>=2) throw new ApiError(429,'UPLOAD_BUSY','Повторите загрузку позже');
  this.inFlight++;
  const id=randomUUID(),key=`${id}-original.jpg`,thumbnailKey=`${id}-thumbnail.jpg`;
  let commitAttempted=false;
  try {
   let data:Buffer,width:number,height:number,thumbnail:Buffer;
   try {
    const image=sharp(input,{limitInputPixels:16_000_000,animated:false,failOn:'warning'});
    const metadata=await image.metadata();
    const expected:Record<string,string>={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'};
    if(metadata.format!==expected[contentType] || (metadata.pages??1)>1) throw Error();
    const normalized=await image.rotate().resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true})
      .flatten({background:'#ffffff'}).jpeg({quality:85}).toBuffer({resolveWithObject:true});
    data=normalized.data;width=normalized.info.width;height=normalized.info.height;
    thumbnail=await sharp(data).resize({width:320,height:320,fit:'inside',withoutEnlargement:true}).jpeg({quality:80}).toBuffer();
   } catch {throw new ApiError(422,'INVALID_IMAGE','Изображение повреждено или превышает ограничения');}
   await this.storage.put(key,data);
   await this.storage.put(thumbnailKey,thumbnail);
   return await transaction(this.pool,async client=>{
    const result=await write(client,{id,key,thumbnailKey,data,width,height});
    commitAttempted=true;
    return result;
   });
  } catch(error) {
   // A lost COMMIT acknowledgement is ambiguous: retain files rather than destroy possibly committed data.
   if(!commitAttempted) await Promise.allSettled([this.storage.delete(key),this.storage.delete(thumbnailKey)]);
   throw error;
  } finally {this.inFlight--;}
 }
 async getCatalogImage(section:MediaSection,id:string,allowTest:boolean) {
  const scope=section==='venues'?' AND (NOT d.is_test OR $2)':section==='events'?eventScope:'';
  const {rows}=await this.pool.query(`SELECT a.storage_key FROM ${catalogTables[section]} d
   JOIN media_assets a ON a.id=d.image_asset_id
   WHERE d.id=$1 AND a.deleted_at IS NULL AND a.moderation_status='approved'${scope}`,
  scope?[id,allowTest]:[id]);
  if(!rows[0]) throw notFound();
  return this.storage.get(rows[0].storage_key);
 }
 async getReportedPhoto(report:string) {
  const {rows}=await this.pool.query(`SELECT m.thumbnail_key FROM reports r JOIN media_assets m ON m.id=r.subject_id
   WHERE r.id=$1 AND r.subject_type='photo' AND m.owner_id IS NOT NULL AND m.deleted_at IS NULL`,[report]);
  if(!rows[0]?.thumbnail_key) throw notFound();
  return this.storage.get(rows[0].thumbnail_key);
 }
 async getAdminAvatar(user:string) {
  const {rows}=await this.pool.query(`SELECT a.thumbnail_key FROM users u JOIN user_profiles p ON p.user_id=u.id
   JOIN media_assets a ON a.id=p.avatar_asset_id
   WHERE u.id=$1 AND u.status<>'deleted' AND a.deleted_at IS NULL AND a.moderation_status<>'hidden'`,[user]);
  if(!rows[0]) throw notFound();
  return this.storage.get(rows[0].thumbnail_key);
 }
 private async insertAdminAsset(client:pg.PoolClient,actor:AdminPrincipal,{id,key,thumbnailKey,data,width,height}:Stored) {
  const {rows}=await client.query<Media>(`INSERT INTO media_assets(id,admin_owner_id,storage_key,thumbnail_key,content_type,
   size_bytes,width,height,sha256,moderation_status) VALUES($1,$2,$3,$4,'image/jpeg',$5,$6,$7,$8,'approved') RETURNING ${columns}`,
  [id,actor.id,key,thumbnailKey,data.length,width,height,createHash('sha256').update(data).digest('hex')]);
  return rows[0]!;
 }
 async getVenuePhoto(id:string,asset:string,allowTest:boolean) {
  const {rows:[photo]}=await this.pool.query(`SELECT a.thumbnail_key FROM venue_photos p JOIN media_assets a ON a.id=p.media_id
   JOIN venues v ON v.id=p.venue_id WHERE p.venue_id=$1 AND p.media_id=$2 AND (NOT v.is_test OR $3)
    AND a.deleted_at IS NULL AND a.moderation_status='approved'`,[id,asset,allowTest]);
  if(!photo) throw notFound();
  return this.storage.get(photo.thumbnail_key);
 }
 async uploadVenuePhoto(actor:AdminPrincipal,venueId:string,allowTest:boolean,version:number,source:string,input:Buffer,contentType:string) {
  await authorizeOperator(this.pool,actor,'venues');
  const venue=await galleryVenue(this.pool,venueId,allowTest);
  if(venue.status==='hidden') throw notFound();
  if(venue.version!==version) throw conflict();
  return this.store(input,contentType,async(client,stored)=>{
   const asset=await this.insertAdminAsset(client,actor,stored);
   await attachVenuePhoto(client,actor,venueId,allowTest,version,asset.id,source);
   return asset;
  });
 }
 async uploadCatalogImage(actor:AdminPrincipal,section:MediaSection,record:string,allowTest:boolean,source:string,
  input:Buffer,contentType:string) {
  await authorizeOperator(this.pool,actor,section);
  const table=catalogTables[section];
  const scope=section==='venues'?" AND status<>'hidden' AND (NOT is_test OR $2)":section==='catalog'?" AND status<>'merged'":
   section==='events'?eventScope+" AND admin_state IS DISTINCT FROM 'archived'":
   section==='badges'?" AND (editor_rule OR metric='local_attendance')":'';
  const args=section==='venues'||section==='events'?[record,allowTest]:[record];
  if(!(await this.pool.query(`SELECT id FROM ${table} WHERE id=$1${scope}`,args)).rowCount) throw notFound();
  return this.store(input,contentType,async (client,stored)=>{
   await authorizeOperator(client,actor,section);
   const previous=(await client.query(`SELECT image_asset_id,image_source FROM ${table} WHERE id=$1${scope} FOR UPDATE`,args)).rows[0];
   if(!previous) throw notFound();
   const asset=await this.insertAdminAsset(client,actor,stored);
   const updates=section==='events'||section==='badges'?'version=version+1':section==='venues'?'updated_at=now(),version=version+1':'updated_at=now()';
   await client.query(`UPDATE ${table} SET image_asset_id=$2,image_source=$3,${updates} WHERE id=$1`,[record,asset.id,source]);
   if(section==='badges') await client.query(`INSERT INTO badge_editor_versions(rule_id,version,snapshot)
    SELECT id,version,to_jsonb(b) FROM badge_rules b WHERE id=$1 AND editor_rule`,[record]);
   await auditOperator(client,actor,{action:'catalog.image',type:entityType[section],
    id:record,reason:source,before:{imageAssetId:previous.image_asset_id},after:{imageAssetId:asset.id}});
   return asset;
  });
 }
 async get(owner:string,id:string,thumbnail=false) {
  const result=await this.pool.query(`SELECT a.storage_key,a.thumbnail_key FROM media_assets a LEFT JOIN users u ON u.id=a.owner_id
    WHERE a.id=$1 AND (u.status='active' OR a.admin_owner_id IS NOT NULL OR a.business_owner_id IS NOT NULL) AND a.deleted_at IS NULL AND a.moderation_status<>'hidden' AND
    (a.owner_id=$2 OR EXISTS(SELECT 1 FROM checkin_media cm JOIN checkins c ON c.id=cm.checkin_id JOIN user_profiles p ON p.user_id=c.user_id WHERE cm.media_id=a.id AND ${active} AND ${visible.replaceAll('$1','$2')}) OR EXISTS(SELECT 1 FROM position_proposals pp JOIN users reviewer ON reviewer.id=$2 WHERE pp.status='pending' AND pp.proposed_data->>'imageAssetId'=a.id::text AND reviewer.role IN ('moderator','admin') AND reviewer.status='active') OR EXISTS(SELECT 1 FROM catalog_corrections cc JOIN users reviewer ON reviewer.id=$2 WHERE cc.evidence_id=a.id AND reviewer.status='active' AND reviewer.role IN ('moderator','admin')) OR (a.moderation_status='approved' AND (
       EXISTS(SELECT 1 FROM beer_positions bp JOIN beer_releases rel ON rel.id=bp.release_id JOIN breweries br ON br.id=rel.brewery_id WHERE bp.image_asset_id=a.id AND bp.status='verified' AND br.verification_status='verified')
       OR EXISTS(SELECT 1 FROM breweries br WHERE br.image_asset_id=a.id AND br.verification_status='verified')
       OR EXISTS(SELECT 1 FROM venues v WHERE v.image_asset_id=a.id AND v.status='verified' AND NOT v.is_test)
       OR EXISTS(SELECT 1 FROM venue_photos vp JOIN venues v ON v.id=vp.venue_id WHERE vp.media_id=a.id
        AND vp.hidden_at IS NULL AND v.status='verified' AND NOT v.is_test)
       OR EXISTS(SELECT 1 FROM discovery_events e LEFT JOIN venues v ON v.id=e.venue_id LEFT JOIN breweries b ON b.id=e.brewery_id
        WHERE e.image_asset_id=a.id AND ${publishedEvent}
         AND ((v.id IS NULL AND b.verification_status='verified') OR (v.status='verified' AND NOT v.is_test)))
       OR EXISTS(SELECT 1 FROM business_brewery_photos g JOIN breweries br ON br.id=g.brewery_id
        WHERE g.media_id=a.id AND br.verification_status='verified' AND br.duplicate_of IS NULL)
       OR EXISTS(SELECT 1 FROM business_posts bpst ${businessPostJoins}
        WHERE bpst.image_id=a.id AND ${businessPostVisible('false')})
       OR EXISTS(SELECT 1 FROM badge_rules b WHERE b.image_asset_id=a.id AND (
         (b.active AND NOT b.editor_rule) OR (b.editor_rule AND
          ((b.active AND NOT b.hidden AND b.starts_at<=now() AND b.ends_at>now())
           OR EXISTS(SELECT 1 FROM user_badges ub WHERE ub.rule_id=b.id AND ub.earned_at IS NOT NULL)))))))
     OR EXISTS(SELECT 1 FROM user_profiles p WHERE p.user_id=a.owner_id AND NOT users_blocked(a.owner_id,$2) AND (p.avatar_asset_id=a.id OR p.cover_asset_id=a.id)
     AND (p.profile_visibility='public' OR p.profile_visibility='friends' AND EXISTS(SELECT 1 FROM friendships f
      WHERE f.user_low=least(a.owner_id,$2::uuid) AND f.user_high=greatest(a.owner_id,$2::uuid)))))`,[id,owner]);
  if(!result.rows[0]) throw notFound();
  return this.storage.get(thumbnail?result.rows[0].thumbnail_key:result.rows[0].storage_key);
 }
 async remove(owner:string,id:string) {
  const keys=await transaction(this.pool,async client=>{
   const result=await client.query('SELECT storage_key,thumbnail_key FROM media_assets WHERE id=$1 AND owner_id=$2 FOR UPDATE',[id,owner]);
   if(!result.rows[0]) throw notFound();
   const attached=await client.query(`SELECT 1 FROM checkin_media m JOIN checkins c ON c.id=m.checkin_id WHERE m.media_id=$1 AND c.deleted_at IS NULL
    UNION ALL SELECT 1 FROM user_profiles WHERE avatar_asset_id=$1 OR cover_asset_id=$1 UNION ALL SELECT 1 FROM beer_positions WHERE image_asset_id=$1 AND status='verified' UNION ALL SELECT 1 FROM breweries WHERE image_asset_id=$1 AND verification_status='verified' UNION ALL SELECT 1 FROM venues WHERE image_asset_id=$1 AND status IN ('verified','hidden') UNION ALL SELECT 1 FROM position_proposals WHERE proposed_data->>'imageAssetId'=$1::text AND status='pending' UNION ALL SELECT 1 FROM catalog_corrections WHERE evidence_id=$1 AND status IN ('pending','needs_info')
    UNION ALL SELECT 1 FROM business_claims WHERE evidence_image_id=$1 LIMIT 1`,[id]);
   if(attached.rowCount) throw conflict();
   await client.query('UPDATE media_assets SET deleted_at=coalesce(deleted_at,now()) WHERE id=$1',[id]);
   return result.rows[0];
  });
  // A tombstone prevents new reads/attachments; an interrupted deletion is safe to retry.
  await this.storage.delete(keys.storage_key); await this.storage.delete(keys.thumbnail_key);
 }
 async attach(owner:string,checkinId:string,version:number,ids:string[]) {
  return transaction(this.pool,async client=>{
   // Follow the same user-before-checkin lock order as the diary and social routes.
   await client.query('SELECT id FROM users WHERE id=$1 FOR SHARE',[owner]);
   const checkin=(await client.query('SELECT version,visibility FROM checkins WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL AND hidden_at IS NULL FOR UPDATE',
    [checkinId,owner])).rows[0];
   if(!checkin) throw notFound();
   if(checkin.version!==version) throw conflict();
   if(checkin.visibility!=='private'&&ids.length) {
    const {rows}=await client.query('SELECT media_id FROM checkin_media WHERE checkin_id=$1',[checkinId]);
    const previous=new Set(rows.map(row=>row.media_id));
    if(ids.some(id=>!previous.has(id.toLowerCase()))) await requirePublishing(client,owner);
   }
   // Stable lock order prevents deadlocks when several requests attach overlapping assets.
   const assets=await client.query("SELECT id FROM media_assets WHERE id=ANY($1::uuid[]) AND owner_id=$2 AND deleted_at IS NULL AND moderation_status<>'hidden' ORDER BY id FOR SHARE",[ids,owner]);
   if(assets.rowCount!==ids.length) throw notFound();
   await client.query('DELETE FROM checkin_media WHERE checkin_id=$1',[checkinId]);
   for(const [index,id] of ids.entries()) await client.query('INSERT INTO checkin_media(checkin_id,owner_id,media_id,sort_order) VALUES($1,$2,$3,$4)',[checkinId,owner,id,index+1]);
   await client.query('UPDATE checkins SET version=version+1,updated_at=now() WHERE id=$1',[checkinId]);
   return {mediaIds:ids,version:version+1};
  });
 }
 async list(owner:string,checkinId:string) {
  const c=await this.pool.query('SELECT version FROM checkins WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL AND hidden_at IS NULL',[checkinId,owner]);
  if(!c.rows[0]) throw notFound();
  const rows=await this.pool.query("SELECT m.media_id FROM checkin_media m JOIN media_assets a ON a.id=m.media_id WHERE m.checkin_id=$1 AND a.deleted_at IS NULL AND a.moderation_status<>'hidden' ORDER BY m.sort_order",[checkinId]);
  return {mediaIds:rows.rows.map(row=>row.media_id as string),version:c.rows[0].version as number};
 }
}
