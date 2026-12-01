import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import * as s from '../http/schemas.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import * as menu from '../menus/repository.js';
import {draftInput,draftItem} from '../menus/routes.js';
import {lookup,positions} from '../catalog/repository.js';
import {inputFields} from '../catalog/schemas.js';
import {submitProposal,type ProposalInput} from '../catalog/proposals.js';
import {submitCorrection} from '../catalog/corrections.js';
import {directoryLinkFields,directoryLinks,type DirectoryLinks} from '../organizations/directory-fields.js';
import {audit,card,denied,organizationFields,roles,workspace,type Identity} from './access.js';

const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
const nullable=(value:object)=>({anyOf:[value,{type:'null'}]});
const kinds={type:'string',enum:['venue','brewery']};
const params={kind:kinds,id:s.uuid};
const schema={hide:true,params:s.object(params)};
const managers=['owner','manager'] as const;
const serve={...schema,bodyLimit:256*1024};
const draft=s.object({...draftInput.properties,items:{
 type:'array',maxItems:250,items:s.object({...draftItem.properties,hidden:{type:'boolean'}},Object.keys(draftItem.properties)),
}});
const allProfile={
 version:s.version,description:s.nullableText(5000),address:s.nullableText(500),website:s.nullableText(1000),
 socialLinks:directoryLinkFields,openingHours:s.nullableText(1000),
 latitude:nullable({type:'number',minimum:-90,maximum:90}),longitude:nullable({type:'number',minimum:-180,maximum:180}),
};
type Profile={version:number;description:string|null;address:string|null;website:string|null;socialLinks:DirectoryLinks;
 openingHours:string|null;latitude:number|null;longitude:number|null};
function clean(value:string|null) { return value?.trim()||null; }

function website(value:string|null) {
 if(!value) return null;
 try {
  const url=new URL(value);
  if(url.protocol==='https:'&&!url.username&&!url.password&&url.hostname) return url.href;
 } catch {}
 throw new ApiError(422,'INVALID_WEBSITE','Введите корректный адрес сайта, начиная с https://');
}
function requireKind(org:Identity,kind:Identity['kind']) {
 if(org.kind!==kind) throw notFound();
}

async function profile(db:pg.PoolClient,org:Identity) {
 const venue=org.kind==='venue',{table}=organizationFields[org.kind];
 const {rows:[row]}=await db.query(`SELECT name,city,description,address,social_links AS "socialLinks",
  (SELECT id FROM media_assets a WHERE a.id=image_asset_id AND business_owner_id IS NOT NULL AND a.deleted_at IS NULL AND a.moderation_status='approved') AS "imageId",
  ARRAY(SELECT a.id FROM ${venue?'venue_photos g':'business_brewery_photos g'} JOIN media_assets a ON a.id=g.media_id
   WHERE ${venue?'g.venue_id=$1 AND g.hidden_at IS NULL':'g.brewery_id=$1'} AND a.business_owner_id IS NOT NULL
    AND a.deleted_at IS NULL AND a.moderation_status='approved' ORDER BY a.created_at) AS gallery,
  ${venue?'version,business_website AS website,opening_hours AS "openingHours",latitude,longitude':
   'business_profile_version AS version,website,NULL AS "openingHours",NULL AS latitude,NULL AS longitude'}
  FROM ${table} WHERE id=$1`,[org.id]);
 return row;
}
async function saveProfile(db:pg.PoolClient,org:Identity,business:string,user:string,body:Profile) {
 const site=website(clean(body.website)),links=directoryLinks(body.socialLinks);
 const values=[org.id,body.version,clean(body.description),clean(body.address),site,JSON.stringify(links)];
 let updated;
 if(org.kind==='venue') {
  if((body.latitude===null)!==(body.longitude===null))
   throw new ApiError(422,'COORDINATES_PAIR','Введите широту и долготу или очистите оба поля');
  updated=await db.query(`UPDATE venues SET version=version+1,description=$3,address=$4,business_website=$5,social_links=$6,
   opening_hours=$7,latitude=$8,longitude=$9,coordinates_source=CASE
    WHEN $8::float8 IS NULL THEN NULL WHEN (latitude,longitude)=($8,$9) THEN coordinates_source ELSE 'Кабинет организации' END,
   coordinates_verified_at=CASE WHEN $8 IS NULL THEN NULL WHEN (latitude,longitude)=($8,$9) THEN coordinates_verified_at ELSE now() END,
   updated_at=now() WHERE id=$1 AND version=$2 AND status='verified' AND duplicate_of IS NULL`,
  [...values,clean(body.openingHours),body.latitude,body.longitude]);
 } else {
  updated=await db.query(`UPDATE breweries SET business_profile_version=business_profile_version+1,description=$3,address=$4,
   website=$5,social_links=$6,updated_at=now()
   WHERE id=$1 AND business_profile_version=$2 AND verification_status='verified' AND duplicate_of IS NULL`,values);
 }
 if(!updated.rowCount) throw conflict();
 await audit(db,business,user,'profile.updated',{version:body.version+1});
 return profile(db,org);
}

async function assortment(db:pg.PoolClient,org:Identity) {
 const {rows}=await db.query(`SELECT p.id,r.name,p.packaging,p.volume_ml AS "volumeMl",r.abv::float8,
  r.description,ARRAY(SELECT m.gtin FROM barcode_mappings m WHERE m.position_id=p.id AND m.status='verified') AS barcodes
  FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id WHERE r.brewery_id=$1
  AND p.status='verified' AND p.duplicate_of IS NULL ORDER BY r.name,p.id LIMIT 200`,[org.id]);
 return {items:rows};
}

export function workspaceRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,
 current:(req:FastifyRequest)=>Promise<string>,path:string) {
 app.get<{Params:Identity}>(path+'/profile',{schema},async req=>
  workspace(pool,req.params,await current(req),allowTest,roles,db=>profile(db,req.params)));
 app.put<{Params:Identity;Body:Profile}>(path+'/profile',{schema:{...schema,body:s.object(allProfile)}},async req=>{
  const user=await current(req);
  return workspace(pool,req.params,user,allowTest,managers,(db,id)=>saveProfile(db,req.params,id,user,req.body));
 });
 app.get<{Params:Identity}>(path+'/menu',{schema},async req=>{
  requireKind(req.params,'venue');
  const user=await current(req),venue=req.params.id;
  return workspace(pool,req.params,user,allowTest,roles,async(db,id)=>{
   const draft=await menu.readMenu(db,user,venue,allowTest,'draft',null,true);
   const published=await menu.readMenu(db,user,venue,allowTest,'published',null,true);
   const history=await db.query('SELECT revision,action,created_at AS "createdAt" FROM business_menu_history WHERE business_id=$1 ORDER BY created_at DESC,revision DESC LIMIT 50',[id]);
   return {draft:draft.menu,published:published.menu,history:history.rows};
  });
 });
 app.put<{Params:Identity;Body:menu.Draft}>(path+'/menu',{...serve,schema:{...schema,body:draft}},async req=>{
  requireKind(req.params,'venue');
  const user=await current(req),venue=req.params.id;
  return workspace(pool,req.params,user,allowTest,roles,async(db,id)=>{
   await menu.lockVenue(db,venue,allowTest);
   await menu.checkDraftRevision(db,venue,req.body.expectedRevision);
   const result=await menu.writeDraft(db,user,venue,{...req.body,source:'KraPiva for Business'});
   await db.query("INSERT INTO business_menu_history(business_id,revision,action) VALUES($1,$2,'saved') ON CONFLICT DO NOTHING",[id,result.revision]);
   await audit(db,id,user,'menu.saved',result);
   return result;
  });
 });
 app.post<{Params:Identity;Body:{expectedRevision:number}}>(path+'/menu/publish',{
  schema:{...schema,body:s.object({expectedRevision:s.version})},
 },async req=>{
  requireKind(req.params,'venue');
  const user=await current(req),venue=req.params.id,revision=req.body.expectedRevision;
  return workspace(pool,req.params,user,allowTest,managers,async(db,id)=>{
   await menu.lockVenue(db,venue,allowTest);
   await menu.checkDraftRevision(db,venue,revision);
   const result=await menu.publishDraft(db,user,venue,revision);
   const recorded=await db.query("INSERT INTO business_menu_history(business_id,revision,action) VALUES($1,$2,'published') ON CONFLICT DO NOTHING",[id,revision]);
   if(recorded.rowCount) await audit(db,id,user,'menu.published',result);
   return result;
  });
 });
 app.get<{Params:Identity;Querystring:{q:string}}>(path+'/catalog',{
  schema:{...schema,querystring:s.object({q:text(120)})},
 },async req=>workspace(pool,req.params,await current(req),allowTest,roles,async db=>{
  const q=req.query.q.trim();
  if(/^(?:[0-9]{8}|[0-9]{12,14})$/.test(q)) {
   const result=await lookup(db,q,'barcode');
   return {items:result.position?[result.position]:[]};
  }
  return positions(db,{q,limit:'30'});
 }));
 app.get<{Params:Identity}>(path+'/assortment',{schema},async req=>{
  requireKind(req.params,'brewery');
  return workspace(pool,req.params,await current(req),allowTest,roles,db=>assortment(db,req.params));
 });
 const {breweryName:_name,breweryId:_id,breweryCountry:_country,breweryCity:_city,brewerySource:_source,...proposalFields}=inputFields;
 app.post<{Params:Identity;Body:Omit<ProposalInput,'breweryName'>&{requestId:string}}>(path+'/assortment',{
  schema:{...schema,body:s.object({...proposalFields,requestId:s.uuid},['requestId','name','source'])},
 },async req=>{
  requireKind(req.params,'brewery');
  const user=await current(req);
  return workspace(pool,req.params,user,allowTest,managers,async(db,id)=>{
   const org=await card(db,req.params,allowTest);
   const {requestId,...position}=req.body;
   const result=await submitProposal(db,user,requestId,{...position,breweryName:org.name,breweryId:org.id});
   await audit(db,id,user,'catalog.proposal',{proposalId:result.id});
   return result;
  });
 });
 app.post<{Params:Identity&{positionId:string};Body:{requestId:string;field:string;value:string;comment:string}}>(
  path+'/assortment/:positionId/correction',{schema:{hide:true,params:s.object({...params,positionId:s.uuid}),body:s.object({
   requestId:s.uuid,field:{type:'string',enum:['name','style','abv','ibu','description','barcode','packaging','volume']},value:text(1000),comment:text(1000),
  })}},async req=>{
  requireKind(req.params,'brewery');
  const user=await current(req);
  return workspace(pool,req.params,user,allowTest,managers,async(db,id)=>{
   const {positionId}=req.params;
   const found=await db.query(`SELECT p.id FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id
    WHERE p.id=$1 AND r.brewery_id=$2 AND p.status='verified' AND p.duplicate_of IS NULL`,[positionId,req.params.id]);
   if(!found.rowCount) throw denied();
   const {requestId,field,value,comment}=req.body;
   const result=await submitCorrection(db,user,{id:requestId,targetType:'position',targetKey:positionId,field,proposedValue:value,comment},allowTest);
   await audit(db,id,user,'catalog.correction',{correctionId:requestId,positionId});
   return result;
  });
 });
}
