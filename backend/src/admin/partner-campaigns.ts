import {createHash,randomBytes} from 'node:crypto';
import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import type {AdminPrincipal} from './access.js';
import {auditOperator,authorizeOperator} from './operator.js';

type DB=pg.Pool|pg.PoolClient;
export type CampaignInput={id:string;partnerType:'brewery'|'venue';partnerId:string;itemId:string;title:string;
 startsAt:string;endsAt:string;supply:number;reason:string};
export type CampaignChange={version:number;action:'pause'|'resume'|'new_code';reason:string};

function campaignCode() {
 const code='krapiva:reward:'+randomBytes(24).toString('base64url');
 return {code,hash:createHash('sha256').update(code).digest('hex')};
}

async function campaignEvent(db:DB,id:string,allowTest:boolean,lock=false) {
 const {rows:[event]}=await db.query<{published:boolean}>(`SELECT e.published FROM discovery_events e
  LEFT JOIN venues v ON v.id=e.venue_id WHERE e.id=$1 AND (v.id IS NULL OR NOT v.is_test OR $2)${lock?' FOR SHARE OF e':''}`,[id,allowTest]);
 if(!event) throw notFound();
 return event;
}

async function authorizeCampaign(db:DB,actor:AdminPrincipal) {
 if(actor.role!=='super_admin') throw new ApiError(403,'FORBIDDEN','Требуются полномочия владельца панели');
 await authorizeOperator(db,actor,'events');
}

async function partnerName(db:DB,input:CampaignInput,allowTest:boolean) {
 const {rows:[partner]}=input.partnerType==='brewery'
  ?await db.query<{name:string}>("SELECT name FROM breweries WHERE id=$1 AND verification_status='verified' FOR SHARE",[input.partnerId])
  :await db.query<{name:string}>("SELECT name FROM venues WHERE id=$1 AND status='verified' AND (NOT is_test OR $2) FOR SHARE",[input.partnerId,allowTest]);
 if(!partner) throw notFound();
 return partner.name;
}

export async function listCampaigns(pool:pg.Pool,eventId:string,allowTest:boolean) {
 await campaignEvent(pool,eventId,allowTest);
 const {rows}=await pool.query(`SELECT c.id,c.title,c.version,coalesce(b.name,v.name) AS "partnerName",i.name AS "itemName",
   r.supply,r.enabled,r.starts_at AS "startsAt",r.ends_at AS "endsAt",
   (SELECT count(*)::int FROM kra_event_participation p WHERE p.partner_id=r.partner_id AND p.event_id=r.event_id) AS confirmed,
   (SELECT count(*)::int FROM kra_redemptions x WHERE x.reward_id=r.id) AS issued
  FROM admin_partner_campaigns c JOIN kra_partner_rewards r ON r.id=c.reward_id JOIN kra_item_definitions i ON i.id=r.item_id
  LEFT JOIN breweries b ON b.id=c.brewery_id LEFT JOIN venues v ON v.id=c.venue_id
  WHERE c.event_id=$1 ORDER BY r.starts_at DESC,c.id LIMIT 50`,[eventId]);
 return {items:rows};
}

export function createCampaign(pool:pg.Pool,actor:AdminPrincipal,eventId:string,input:CampaignInput,allowTest:boolean) {
 return transaction(pool,async db=>{
  await authorizeCampaign(db,actor);
  const event=await campaignEvent(db,eventId,allowTest,true);
  if(!event.published) throw new ApiError(422,'EVENT_PUBLICATION_REQUIRED','Сначала опубликуйте мероприятие');
  if(Date.parse(input.startsAt)>=Date.parse(input.endsAt)) throw new ApiError(422,'CAMPAIGN_WINDOW','Укажите окончание после начала выдачи');
  const name=await partnerName(db,input,allowTest);
  const {rows:[item]}=await db.query<{name:string}>(`SELECT name FROM kra_item_definitions WHERE id=$1 AND enabled
   AND archived_at IS NULL AND collectible AND asset_hash IS NOT NULL FOR SHARE`,[input.itemId]);
  if(!item) throw new ApiError(422,'COLLECTIBLE_REQUIRED','Выберите опубликованный коллекционный предмет с изображением');
  const rewardId='admin_'+input.id.replaceAll('-','');
  const {code,hash}=campaignCode();
  const reward=await db.query(`INSERT INTO kra_partner_rewards(id,partner_id,event_id,campaign_id,item_id,code_hash,
    starts_at,ends_at,supply,test_only,enabled) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,false,true)
    ON CONFLICT(id) DO NOTHING RETURNING id`,[rewardId,input.partnerId,eventId,input.id,input.itemId,hash,input.startsAt,input.endsAt,input.supply]);
  if(!reward.rowCount) throw conflict();
  const created=await db.query(`INSERT INTO admin_partner_campaigns(id,event_id,brewery_id,venue_id,reward_id,title,item_id)
   VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING version`,[input.id,eventId,
   input.partnerType==='brewery'?input.partnerId:null,input.partnerType==='venue'?input.partnerId:null,rewardId,input.title.trim(),input.itemId]);
  if(!created.rowCount) throw new ApiError(409,'CAMPAIGN_EXISTS','Для этого партнёра, мероприятия и предмета уже есть кампания');
  await auditOperator(db,actor,{action:'partner_campaign.create',type:'partner_campaign',id:input.id,reason:input.reason.trim(),
   after:{eventId,partnerName:name,itemName:item.name,title:input.title.trim(),supply:input.supply,startsAt:input.startsAt,endsAt:input.endsAt}});
  return {id:input.id,code};
 });
}

async function findCampaign(db:DB,eventId:string,id:string,lock=false) {
 const {rows:[campaign]}=await db.query<{version:number;reward_id:string;partner_id:string;enabled:boolean}>(`SELECT c.version,c.reward_id,r.partner_id,r.enabled
   FROM admin_partner_campaigns c JOIN kra_partner_rewards r ON r.id=c.reward_id WHERE c.event_id=$1 AND c.id=$2${lock?' FOR UPDATE OF c,r':''}`,[eventId,id]);
 if(!campaign) throw notFound();
 return campaign;
}

export function changeCampaign(pool:pg.Pool,actor:AdminPrincipal,eventId:string,id:string,input:CampaignChange,allowTest:boolean) {
 return transaction(pool,async db=>{
  await authorizeCampaign(db,actor);
  const event=await campaignEvent(db,eventId,allowTest,true);
  const prior=await findCampaign(db,eventId,id,true);
  if(prior.version!==input.version) throw conflict();
  if(input.action==='resume'&&!event.published) throw new ApiError(422,'EVENT_PUBLICATION_REQUIRED','Сначала опубликуйте мероприятие');
  const next=input.action==='new_code'?campaignCode():undefined;
  const enabled=next?prior.enabled:input.action==='resume';
  if(next) await db.query('UPDATE kra_partner_rewards SET code_hash=$2 WHERE id=$1',[prior.reward_id,next.hash]);
  else await db.query('UPDATE kra_partner_rewards SET enabled=$2 WHERE id=$1',[prior.reward_id,enabled]);
  await db.query('UPDATE admin_partner_campaigns SET version=version+1 WHERE id=$1',[id]);
  await auditOperator(db,actor,{action:'partner_campaign.'+input.action,type:'partner_campaign',id,reason:input.reason.trim(),
   before:{enabled:prior.enabled},after:{enabled,version:prior.version+1}});
  return {version:prior.version+1,enabled,...(next?{code:next.code}:{})};
 });
}

export function confirmAttendance(pool:pg.Pool,actor:AdminPrincipal,eventId:string,id:string,userId:string,reason:string,allowTest:boolean) {
 return transaction(pool,async db=>{
  await authorizeCampaign(db,actor);
  const event=await campaignEvent(db,eventId,allowTest,true);
  if(!event.published) throw new ApiError(422,'EVENT_PUBLICATION_REQUIRED','Сначала опубликуйте мероприятие');
  const campaign=await findCampaign(db,eventId,id);
  const result=await db.query(`INSERT INTO kra_event_participation(partner_id,event_id,user_id)
   SELECT $1,$2,id FROM users WHERE id=$3 AND status='active' ON CONFLICT DO NOTHING RETURNING user_id`,[campaign.partner_id,eventId,userId]);
  if(result.rowCount) await auditOperator(db,actor,{action:'partner_campaign.attendance',type:'partner_campaign',id,
   reason:reason.trim(),after:{userId,eventId}});
  else if(!(await db.query('SELECT 1 FROM kra_event_participation WHERE partner_id=$1 AND event_id=$2 AND user_id=$3',
   [campaign.partner_id,eventId,userId])).rowCount) throw notFound();
  return {confirmed:true};
 });
}
