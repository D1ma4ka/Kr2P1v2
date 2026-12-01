import type pg from 'pg';
import {authorizeOperator,auditOperator} from '../admin/operator.js';
import type {AdminPrincipal} from '../admin/access.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {transaction} from '../db/pool.js';

type DB=pg.Pool|pg.PoolClient;
const maxPhotos=8;

export async function galleryVenue(db:DB,id:string,allowTest:boolean,lock=false) {
 const {rows:[venue]}=await db.query<{version:number;status:string}>(`SELECT version,status FROM venues
  WHERE id=$1 AND (NOT is_test OR $2)${lock?' FOR UPDATE':''}`,[id,allowTest]);
 if(!venue) throw notFound();
 return venue;
}

export async function venuePhotoList(pool:pg.Pool,id:string,allowTest:boolean) {
 const venue=await galleryVenue(pool,id,allowTest);
 const {rows}=await pool.query(`SELECT p.media_id AS "assetId",p.source,p.hidden_at AS "hiddenAt"
  FROM venue_photos p JOIN media_assets a ON a.id=p.media_id
  WHERE p.venue_id=$1 AND a.deleted_at IS NULL AND a.moderation_status='approved'
  ORDER BY (p.hidden_at IS NULL) DESC,p.sort_order LIMIT 40`,[id]);
 return {items:rows,version:venue.version,editable:venue.status!=='hidden'};
}

async function photoCapacity(db:DB,venue:string) {
 const {rows:[capacity]}=await db.query<{active:number;next:number}>(`SELECT count(*) FILTER(WHERE hidden_at IS NULL)::integer AS active,
   coalesce(max(sort_order),0)+1 AS next FROM venue_photos WHERE venue_id=$1`,[venue]);
 if(capacity!.active>=maxPhotos) throw new ApiError(422,'GALLERY_LIMIT','Можно показать до восьми дополнительных фотографий');
 return capacity!.next;
}

async function editableGallery(db:pg.PoolClient,actor:AdminPrincipal,id:string,allowTest:boolean,version:number) {
 await authorizeOperator(db,actor,'venues');
 const venue=await galleryVenue(db,id,allowTest,true);
 if(venue.status==='hidden') throw notFound();
 if(venue.version!==version) throw conflict();
}

export async function attachVenuePhoto(db:pg.PoolClient,actor:AdminPrincipal,id:string,allowTest:boolean,
 version:number,media:string,source:string) {
 await editableGallery(db,actor,id,allowTest,version);
 const next=await photoCapacity(db,id);
 await db.query('INSERT INTO venue_photos(venue_id,media_id,sort_order,source) VALUES($1,$2,$3,$4)',[id,media,next,source]);
 await db.query('UPDATE venues SET version=version+1,updated_at=now() WHERE id=$1',[id]);
 await auditOperator(db,actor,{action:'venue.photo.add',type:'venue',id,reason:source,after:{assetId:media,version:version+1}});
 return version+1;
}

export function changeVenuePhoto(pool:pg.Pool,actor:AdminPrincipal,id:string,allowTest:boolean,
 version:number,media:string,hidden:boolean) {
 return transaction(pool,async db=>{
  await editableGallery(db,actor,id,allowTest,version);
  const {rows:[photo]}=await db.query<{hidden_at:Date|null}>(`SELECT p.hidden_at FROM venue_photos p JOIN media_assets a ON a.id=p.media_id
    WHERE p.venue_id=$1 AND p.media_id=$2 AND a.deleted_at IS NULL AND a.moderation_status='approved'`,[id,media]);
  if(!photo) throw notFound();
  if(Boolean(photo.hidden_at)===hidden) return {version};
  if(!hidden) await photoCapacity(db,id);
  await db.query('UPDATE venue_photos SET hidden_at=CASE WHEN $3 THEN now() END WHERE venue_id=$1 AND media_id=$2',[id,media,hidden]);
  await db.query('UPDATE venues SET version=version+1,updated_at=now() WHERE id=$1',[id]);
  await auditOperator(db,actor,{action:hidden?'venue.photo.hide':'venue.photo.restore',type:'venue',id,
   before:{assetId:media,hidden:!hidden},after:{assetId:media,hidden,version:version+1}});
  return {version:version+1};
 });
}
