import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import type {MediaService} from '../media/service.js';
import * as s from '../http/schemas.js';
import {ApiError,notFound} from '../http/errors.js';
import {audit,roles,workspace,workspaceIn,type Identity} from './access.js';

const managers=['owner','manager'] as const;
const params={kind:{type:'string',enum:['venue','brewery']},id:s.uuid};
const profileActions=['cover','gallery'] as const;
type ImageAction=typeof profileActions[number] | 'publication';
export function imageRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,
 current:(req:FastifyRequest)=>Promise<string>,path:string,media?:MediaService) {
 if(!media) return;
 app.addContentTypeParser(['image/jpeg','image/png','image/webp'],{parseAs:'buffer',bodyLimit:8*1024*1024},(_req,body,done)=>done(null,body));
 app.get<{Params:Identity&{assetId:string}}>(path+'/images/:assetId',{
  schema:{hide:true,params:s.object({...params,assetId:s.uuid})},
 },async(req,reply)=>{
  const user=await current(req);
  const bytes=await workspace(pool,req.params,user,allowTest,roles,(db,id)=>media.getBusinessImage(db,id,req.params.assetId));
  return reply.type('image/jpeg').send(bytes);
 });
 app.post<{Params:Identity&{action:ImageAction};Body:Buffer}>(path+'/images/:action',{
  schema:{hide:true,params:s.object({...params,action:{type:'string',enum:[...profileActions,'publication']}})},
  bodyLimit:8*1024*1024,
 },async(req,reply)=>{
  if(!Buffer.isBuffer(req.body)) throw new ApiError(415,'INVALID_IMAGE','Выберите файл JPEG, PNG или WebP');
  const user=await current(req),org=req.params,action=org.action,contentType=req.headers['content-type']!.split(';')[0]!;
  const permitted=action==='publication'?roles:managers;
  await workspace(pool,org,user,allowTest,permitted,async()=>undefined);
  const result=await media.uploadBusinessImage(req.body,contentType,(db,stored)=>
   workspaceIn(db,org,user,allowTest,permitted,async(db,business)=>{
    const venue=org.kind==='venue',table=venue?'venues':'breweries';
    await db.query(`SELECT id FROM ${table} WHERE id=$1 FOR UPDATE`,[org.id]);
    const daily=await db.query(`SELECT count(*)::int AS n FROM media_assets
     WHERE business_owner_id=$1 AND created_at>=now()-interval '24 hours'`,[business]);
    if(daily.rows[0].n>=24) throw new ApiError(429,'IMAGE_LIMIT','Дневной лимит фотографий исчерпан');
    const asset=await media.insertBusinessImage(db,business,stored,action==='publication'?'pending':'approved');
    if(action==='cover') {
     const next=venue?'version=version+1':'business_profile_version=business_profile_version+1';
     await db.query(`UPDATE ${table} SET image_asset_id=$2,image_source='Представитель организации',${next},updated_at=now() WHERE id=$1`,
      [org.id,asset.id]);
    } else if(action==='gallery') {
     const count=venue?'venue_photos WHERE venue_id=$1 AND hidden_at IS NULL':'business_brewery_photos WHERE brewery_id=$1';
     if((await db.query(`SELECT count(*)::int AS n FROM ${count}`,[org.id])).rows[0].n>=12)
      throw new ApiError(409,'GALLERY_LIMIT','В галерее может быть до 12 фотографий');
     if(venue) await db.query(`INSERT INTO venue_photos(venue_id,media_id,sort_order,source)
      SELECT $1,$2,coalesce(max(sort_order),0)+1,'Представитель организации' FROM venue_photos WHERE venue_id=$1`,[org.id,asset.id]);
     else await db.query('INSERT INTO business_brewery_photos(brewery_id,media_id) VALUES($1,$2)',[org.id,asset.id]);
    }
    await audit(db,business,user,'image.'+action,{assetId:asset.id});
    return asset;
   }));
  return reply.code(201).send(result);
 });
 app.delete<{Params:Identity&{assetId:string}}>(path+'/images/:assetId',{
  schema:{hide:true,params:s.object({...params,assetId:s.uuid})},
 },async(req,reply)=>{
  const user=await current(req),org=req.params,asset=org.assetId;
  await workspace(pool,org,user,allowTest,managers,async(db,business)=>{
   if(!(await db.query('SELECT 1 FROM media_assets WHERE id=$1 AND business_owner_id=$2',[asset,business])).rowCount) throw notFound();
   const venue=org.kind==='venue',table=venue?'venues':'breweries';
   const next=venue?'version=version+1':'business_profile_version=business_profile_version+1';
   const cover=await db.query(`UPDATE ${table} SET image_asset_id=NULL,image_source=NULL,${next},updated_at=now()
    WHERE id=$1 AND image_asset_id=$2`,[org.id,asset]);
   const gallery=venue?await db.query('UPDATE venue_photos SET hidden_at=now() WHERE venue_id=$1 AND media_id=$2 AND hidden_at IS NULL',[org.id,asset]):
    await db.query('DELETE FROM business_brewery_photos WHERE brewery_id=$1 AND media_id=$2',[org.id,asset]);
   if(!cover.rowCount&&!gallery.rowCount) throw notFound();
   await audit(db,business,user,'image.detached',{assetId:asset});
  });
  return reply.code(204).send();
 });
}
