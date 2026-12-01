import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import * as s from '../http/schemas.js';
import {ApiError,notFound} from '../http/errors.js';
import {requireSection,type AdminPrincipal,type SectionId} from './access.js';
import {canEdit} from './operator.js';
import {confirmAdmin,type Credentials} from './auth.js';
import {proofFields} from './team-routes.js';
import {saveBadge,saveEvent,type BadgeInput,type EventInput} from '../discovery/repository.js';
import {adjustWallet,artwork,decorSlots,history,wearSlots} from '../pets/repository.js';
import {archivePetItem,petItem,savePetItem,saveStarterPet,shopList,type ItemInput,type PetDefinitionInput} from './pet-editor.js';
import {badgeCategories,badgeConditions,badgeRarities,previewBadgeRule,saveBadgeRule,type BadgeRuleInput} from './badge-editor.js';
import {rewardSources,updateRewardSources,walletReview,type RewardSources} from './wallet-controls.js';

const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
const nullable=(schema:unknown)=>({anyOf:[schema,{type:'null'}]});
const timed={version:{...s.version,minimum:0},venueId:s.uuid,title:text(300),description:text(4000),startsAt:s.timestamp,endsAt:s.timestamp};
const decimals=(minimum:number,maximum:number)=>({type:'number',minimum,maximum});
const editable=(actor:AdminPrincipal,section:SectionId)=>{
 requireSection(actor,section);
 if(!canEdit(actor,section)) throw new ApiError(403,'FORBIDDEN','У вашей роли нет права на это действие');
 return actor;
};

export function contentRoutes(app:FastifyInstance,path:string,pool:pg.Pool,key:Buffer,allowTest:boolean,
 current:(request:FastifyRequest)=>Promise<AdminPrincipal>) {
 const base=path+'/work';
 const schema={hide:true};
 const confirm=(req:FastifyRequest,actor:AdminPrincipal,body:Credentials)=>confirmAdmin(pool,key,req.ip,actor,body);
 const reportSchema={...schema,params:s.idParams};
 app.get<{Params:{id:string}}>(base+'/events/:id',{schema:reportSchema},async req=>{
  requireSection(await current(req),'events');
  const {rows}=await pool.query(`SELECT e.id,e.version,e.title,e.description,e.source,e.organizer,e.venue_id AS "venueId",v.name AS "venueName",
    e.starts_at AS "startsAt",e.ends_at AS "endsAt",e.published,e.brewery_id AS "breweryId",b.name AS "breweryName",
    e.minimum_age AS "minimumAge",e.address_override AS address,e.available_from AS "availableFrom",e.available_until AS "availableUntil",
    e.collection_item_id AS "collectionItemId",i.name AS "collectionItemName",e.image_asset_id AS "imageAssetId",e.image_source AS "imageSource",
    ARRAY(SELECT r.title FROM local_badge_targets t JOIN badge_rules r ON r.id=t.rule_id
      WHERE t.event_id=e.id AND r.active ORDER BY r.title,r.id) AS "badgeTitles",
    coalesce(e.admin_state,CASE WHEN e.published THEN 'published' ELSE 'draft' END) AS "adminState"
    FROM discovery_events e LEFT JOIN venues v ON v.id=e.venue_id LEFT JOIN breweries b ON b.id=e.brewery_id
    LEFT JOIN kra_item_definitions i ON i.id=e.collection_item_id WHERE e.id=$1 AND (v.id IS NULL OR NOT v.is_test OR $2)`,[req.params.id,allowTest]);
  if(!rows[0]) throw notFound();
  return rows[0];
 });
 const eventCore={...timed,venueId:nullable(s.uuid),source:text(2000),organizer:s.nullableText(300),
  adminState:{type:'string',enum:['draft','published','cancelled','archived']}};
 app.put<{Params:{id:string};Body:EventInput&Partial<Credentials>}>(base+'/events/:id',{schema:{...reportSchema,
  body:s.object({...eventCore,...proofFields,breweryId:nullable(s.uuid),address:s.nullableText(1000),
   minimumAge:nullable({type:'integer',minimum:18,maximum:99}),availableFrom:nullable(s.timestamp),availableUntil:nullable(s.timestamp),
   collectionItemId:nullable({type:'string',pattern:'^[a-z][a-z0-9_]{2,63}$'})},Object.keys(eventCore))}},async req=>{
  const actor=editable(await current(req),'events');
  const {password,code,...input}=req.body;
  const published=input.adminState==='published';
  if(input.version&&!published&&(await pool.query('SELECT published FROM discovery_events WHERE id=$1',[req.params.id])).rows[0]?.published) {
   if(!password||!code) throw new ApiError(403,'CONFIRMATION_REQUIRED','Подтвердите снятие события с публикации');
   await confirm(req,actor,{password,code});
  }
  return saveEvent(pool,actor,req.params.id,{...input,published},allowTest);
 });
 app.get<{Querystring:{q?:string}}>(base+'/event-items',{schema:{...schema,querystring:s.object({q:{type:'string',maxLength:100}},[])}},async req=>{
  requireSection(await current(req),'events');
  const {rows}=await pool.query(`SELECT id,name AS title,'active' AS state FROM kra_item_definitions
    WHERE enabled AND strpos(lower(name),lower($1))>0 ORDER BY lower(name),id LIMIT 8`,[req.query.q?.trim()??'']);
  return {items:rows};
 });
 app.get<{Params:{id:string}}>(base+'/badges/:id',{schema:reportSchema},async req=>{
  requireSection(await current(req),'badges');
  const {rows}=await pool.query(`SELECT b.id,b.version,b.title,b.description,b.active,b.metric,b.metric AS condition,b.target,
    b.editor_rule AS "editorRule",b.hidden,b.category,b.rarity,b.image_asset_id AS "imageAssetId",b.image_source AS "imageSource",
    b.partner_reward_id AS "partnerRewardId",reward.campaign_id AS "partnerRewardName",
    coalesce(b.starts_at,t.starts_at) AS "startsAt",coalesce(b.ends_at,t.ends_at) AS "endsAt",
    v.id AS "venueId",v.name AS "venueName",e.id AS "eventId",e.title AS "eventName"
    FROM badge_rules b LEFT JOIN local_badge_targets t ON t.rule_id=b.id
    LEFT JOIN venues v ON v.id=t.venue_id LEFT JOIN discovery_events e ON e.id=t.event_id
    LEFT JOIN kra_partner_rewards reward ON reward.id=b.partner_reward_id
    WHERE b.id=$1 AND (v.id IS NULL OR NOT v.is_test OR $2)`,[req.params.id,allowTest]);
  if(!rows[0]) throw notFound();
  const versions=rows[0].editorRule?(await pool.query(`SELECT version,created_at AS "createdAt"
    FROM badge_editor_versions WHERE rule_id=$1 ORDER BY version DESC LIMIT 20`,[req.params.id])).rows:[];
  return {...rows[0],versions};
 });
 app.put<{Params:{id:string};Body:BadgeInput}>(base+'/badges/:id',{schema:{...reportSchema,
  body:s.object({...timed,eventId:nullable(s.uuid),active:{type:'boolean'}})}},async req=>
  saveBadge(pool,editable(await current(req),'badges'),req.params.id,req.body,allowTest));
 const badgeRule=s.object({
  version:{...s.version,minimum:0},title:text(300),description:text(4000),startsAt:s.timestamp,endsAt:s.timestamp,
  category:{type:'string',enum:badgeCategories},rarity:{type:'string',enum:badgeRarities},
  condition:{type:'string',enum:badgeConditions},target:{type:'integer',minimum:1,maximum:3650},
  hidden:{type:'boolean'},active:{type:'boolean'},partnerRewardId:nullable({type:'string',minLength:1,maxLength:100}),
 });
 app.get<{Querystring:{q?:string}}>(base+'/badge-rewards',{schema:{...schema,querystring:s.object({q:{type:'string',maxLength:100}},[])}},async req=>{
  requireSection(await current(req),'badges');
  const {rows}=await pool.query(`SELECT id,campaign_id AS title,'active' AS state,partner_id AS detail FROM kra_partner_rewards
   WHERE (NOT test_only OR $2) AND strpos(lower(campaign_id||' '||partner_id),lower($1))>0
   ORDER BY starts_at DESC,id LIMIT 8`,[req.query.q?.trim()??'',allowTest]);
  return {items:rows};
 });
 app.post<{Body:{rule:BadgeRuleInput;count:number;at:string}}>(base+'/badges/preview',{
  schema:{...schema,body:s.object({rule:badgeRule,count:{type:'integer',minimum:0,maximum:3650},at:s.timestamp})},
 },async req=>{
  editable(await current(req),'badges');
  return previewBadgeRule(req.body.rule,req.body.count,req.body.at);
 });
 app.put<{Params:{id:string};Body:BadgeRuleInput&Credentials}>(base+'/badges/:id/rule',{
  schema:{...reportSchema,body:s.object({...badgeRule.properties,...proofFields})},
 },async req=>{
  const actor=editable(await current(req),'badges');
  await confirm(req,actor,req.body);
  return saveBadgeRule(pool,actor,req.params.id,req.body,allowTest);
 });

 const petId={type:'string',pattern:'^[a-z][a-z0-9_]{2,63}$'};
 const hash={type:'string',pattern:'^[a-f0-9]{64}$'};
 const fitRender=s.object({displayWidth:decimals(20,850),originX:decimals(0,1),originY:decimals(0,1),
  scale:decimals(0.15,3),dx:decimals(-250,250),dy:decimals(-250,250),rotation:decimals(-180,180)});
 const fit={type:'array',minItems:1,maxItems:6,
  items:s.object({anchor:{type:'string',enum:[...wearSlots,'leg_left','leg_right','shoe_left','shoe_right']},render:fitRender,assetHash:hash},['anchor','render'])};
 const itemData={
  version:{type:'string',pattern:'^[0-9]{0,10}$'},name:text(80),description:s.nullableText(2000),category:petId,
  kind:{type:'string',enum:['wear','food','decor']},rarity:{type:'string',enum:['common','uncommon','rare','epic','legendary','exclusive']},
  price:nullable({type:'integer',minimum:0,maximum:100000}),
  slots:{type:'array',maxItems:20,uniqueItems:true,items:{type:'string',enum:[...wearSlots,...decorSlots]}},
  enabled:{type:'boolean'},availableFrom:nullable(s.timestamp),availableUntil:nullable(s.timestamp),partnerId:nullable(petId),
 };
 app.get(base+'/pets/shop',{schema},async req=>{requireSection(await current(req),'pets');return shopList(pool);});
 app.get<{Params:{hash:string}}>(base+'/pets/art/:hash',{schema:{...schema,params:s.object({hash})}},async (req,reply)=>{
  requireSection(await current(req),'pets');
  return reply.type('image/webp').send(await artwork(pool,req.params.hash));
 });
 app.get<{Params:{id:string}}>(base+'/pets/shop/:id',{schema:{...schema,params:s.object({id:petId})}},async req=>{
  requireSection(await current(req),'pets');
  return petItem(pool,req.params.id);
 });
 app.get<{Querystring:{q?:string}}>(base+'/pets/partners',{schema:{...schema,querystring:s.object({q:{type:'string',maxLength:100}},[])}},async req=>{
  requireSection(await current(req),'pets');
  const {rows}=await pool.query(`SELECT DISTINCT partner_id AS id,partner_id AS title,'active' AS state FROM kra_partner_rewards
    WHERE (NOT test_only OR $2) AND strpos(lower(partner_id),lower($1))>0 ORDER BY title LIMIT 8`,[req.query.q?.trim()??'',allowTest]);
  return {items:rows};
 });
 app.put<{Params:{id:string};Body:ItemInput&Credentials}>(base+'/pets/shop/:id',{
  bodyLimit:1_450_000,schema:{...schema,params:s.object({id:petId}),body:s.object({...itemData,...proofFields,
   eventId:nullable(s.uuid),requiredClientBuild:nullable({type:'integer',minimum:1,maximum:999999999}),
   art:{type:'string',maxLength:1_398_104,pattern:'^[A-Za-z0-9+/]+={0,2}$'},rightsConfirmed:{type:'boolean'},
   fits:s.object({starter_hop:fit,starter_cap:fit,starter_bottle:fit,starter_nettle:fit,starter_tap:fit},[])},
   [...Object.keys(itemData),'password','code'])}},async req=>{
  const actor=editable(await current(req),'pets');
  await confirm(req,actor,req.body);
  return savePetItem(pool,actor,req.params.id,req.body,allowTest);
 });
 app.put<{Params:{id:string};Body:Credentials&{version:string;archived:boolean}}>(base+'/pets/shop/:id/archive',{
  schema:{...schema,params:s.object({id:petId}),body:s.object({...proofFields,
    version:{type:'string',pattern:'^[0-9]{1,10}$'},archived:{type:'boolean'}})},
 },async req=>{
  const actor=editable(await current(req),'pets');
  await confirm(req,actor,req.body);
  return archivePetItem(pool,actor,req.params.id,req.body.version,req.body.archived);
 });
 app.put<{Params:{id:string};Body:Credentials&PetDefinitionInput}>(base+'/pets/starters/:id',{
  schema:{...schema,params:s.object({id:petId}),body:s.object({...proofFields,version:{type:'string',pattern:'^[0-9]{1,10}$'},
   name:text(80),personality:text(250),enabled:{type:'boolean'}})},
 },async req=>{
  const actor=editable(await current(req),'pets');
  await confirm(req,actor,req.body);
  return saveStarterPet(pool,actor,req.params.id,req.body);
 });
 app.get<{Params:{id:string}}>(base+'/users/:id/wallet',{schema:reportSchema},async req=>{
  const actor=await current(req);
  requireSection(actor,'wallet');
  const balance=(await pool.query('SELECT balance FROM kra_wallets WHERE user_id=$1',[req.params.id])).rows[0]?.balance;
  return {...await history(pool,req.params.id),balance:balance??null};
 });
 app.post<{Params:{id:string};Body:Credentials&{requestId:string;delta:number;reason:string}}>(base+'/users/:id/wallet',{
  schema:{...reportSchema,body:s.object({...proofFields,requestId:s.uuid,reason:text(500),
   delta:{type:'integer',minimum:-100000,maximum:100000,not:{const:0}}})}},async req=>{
   const actor=await current(req);
   requireSection(actor,'wallet');
   await confirm(req,actor,req.body);
   const {requestId,delta,reason}=req.body;
   return adjustWallet(pool,actor,req.params.id,requestId,delta,reason.trim());
 });
 app.get(base+'/wallet',{schema},async req=>{
  requireSection(await current(req),'wallet');
  const [balance,entries,sources,review]=await Promise.all([
   pool.query(`SELECT (SELECT coalesce(sum(balance),0) FROM kra_wallets)::text AS balance,
    coalesce(sum(amount) FILTER (WHERE amount>0),0)::text AS credited,
    abs(coalesce(sum(amount) FILTER (WHERE amount<0),0))::text AS debited FROM kra_wallet_entries`),
   pool.query(`SELECT w.reason,w.amount,w.note,w.id::text,w.created_at AS "createdAt",w.user_id AS "userId",u.display_name AS name
    FROM kra_wallet_entries w JOIN users u ON u.id=w.user_id ORDER BY w.id DESC LIMIT 50`),
   rewardSources(pool),walletReview(pool),
  ]);
  return {totals:balance.rows[0],items:entries.rows,sources,...review};
 });
 app.put<{Body:Credentials&RewardSources}>(base+'/wallet/sources',{
  schema:{...schema,body:s.object({...proofFields,version:s.version,reason:text(1000),checkin:{type:'boolean'},
   savedVenue:{type:'boolean'},wishlist:{type:'boolean'}})},
 },async req=>{
  const actor=editable(await current(req),'wallet');
  await confirm(req,actor,req.body);
  return updateRewardSources(pool,actor,req.body);
 });
}
