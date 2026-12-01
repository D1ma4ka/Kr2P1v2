import type pg from 'pg';
import type {AdminPrincipal} from './access.js';
import {authorizeOperator,auditOperator} from './operator.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict} from '../http/errors.js';

export const badgeCategories=['social','exploration','collection','memorial','event','partner','catalog'] as const;
export const badgeRarities=['common','uncommon','rare','epic','legendary','exclusive'] as const;
export const badgeConditions=['friendships','breweries','collection','anniversary','partner_redemption','contributions'] as const;
const conditionCategory={
 friendships:'social',breweries:'exploration',collection:'collection',
 anniversary:'memorial',partner_redemption:'partner',contributions:'catalog',
} as const;
export type BadgeRuleInput={
 version:number;category:typeof badgeCategories[number]; rarity:typeof badgeRarities[number];
 condition:typeof badgeConditions[number]; target:number; title:string;description:string;
 startsAt:string;endsAt:string;hidden:boolean;active:boolean;partnerRewardId:string|null;
};
const entityFields=`id,version,category,rarity,metric AS condition,target,title,description,active,hidden,
 starts_at AS "startsAt",ends_at AS "endsAt",partner_reward_id AS "partnerRewardId",image_asset_id AS "imageAssetId"`;

export function validateBadgeRule(rule:BadgeRuleInput) {
 if(conditionCategory[rule.condition]!==rule.category||!rule.title.trim()||!rule.description.trim())
  throw new ApiError(422,'INVALID_BADGE','Укажите название, описание и допустимое условие для категории');
 if(Date.parse(rule.endsAt)<=Date.parse(rule.startsAt))
  throw new ApiError(422,'INVALID_WINDOW','Укажите начало и более позднее окончание');
 const partner=rule.condition==='partner_redemption';
 if(partner!==Boolean(rule.partnerRewardId)||partner&&rule.target!==1)
  throw new ApiError(422,'INVALID_BADGE_REWARD','Для партнёрской медали выберите кампанию и одну награду');
}

export function previewBadgeRule(rule:BadgeRuleInput,count:number,at:string) {
 validateBadgeRule(rule);
 const moment=Date.parse(at);
 const available=rule.active&&moment>=Date.parse(rule.startsAt)&&moment<Date.parse(rule.endsAt);
 const progress=available?Math.min(count,rule.target):0;
 return {available,progress,awarded:available&&progress>=rule.target};
}

export function saveBadgeRule(pool:pg.Pool,actor:AdminPrincipal,id:string,input:BadgeRuleInput,allowTest:boolean) {
 validateBadgeRule(input);
 return transaction(pool,async db=>{
  await authorizeOperator(db,actor,'badges');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,220031))',[id.toLowerCase()]);
  const {rows:[before]}=await db.query('SELECT version,editor_rule FROM badge_rules WHERE id=$1 FOR UPDATE',[id]);
  if((before?.version??0)!==input.version||before&&!before.editor_rule) throw conflict();
  if(input.partnerRewardId&&!(await db.query('SELECT id FROM kra_partner_rewards WHERE id=$1 AND (NOT test_only OR $2) FOR SHARE',
    [input.partnerRewardId,allowTest])).rowCount) throw new ApiError(422,'INVALID_BADGE_REWARD','Эта кампания недоступна');
  const {rows:[after]}=await db.query(`INSERT INTO badge_rules(id,metric,target,title,description,icon_key,editor_rule,
    category,rarity,starts_at,ends_at,hidden,active,partner_reward_id)
   VALUES($1,$2,$3,$4,$5,'people',true,$6,$7,$8,$9,$10,$11,$12)
   ON CONFLICT(id) DO UPDATE SET metric=excluded.metric,target=excluded.target,title=excluded.title,
    description=excluded.description,category=excluded.category,rarity=excluded.rarity,starts_at=excluded.starts_at,
    ends_at=excluded.ends_at,hidden=excluded.hidden,active=excluded.active,
    partner_reward_id=excluded.partner_reward_id,version=badge_rules.version+1
   RETURNING ${entityFields}`,
   [id,input.condition,input.target,input.title.trim(),input.description.trim(),input.category,input.rarity,input.startsAt,
    input.endsAt,input.hidden,input.active,input.partnerRewardId]);
  await storeBadgeVersion(db,id,after.version,after);
  await auditOperator(db,actor,{action:'badge.rule.save',type:'badge',id,after,
   ...(before?{before:{version:before.version}}:{})});
  return after;
 });
}

export function storeBadgeVersion(db:pg.PoolClient,id:string,version:number,snapshot:object) {
 return db.query('INSERT INTO badge_editor_versions(rule_id,version,snapshot) VALUES($1,$2,$3)',[id,version,snapshot]);
}
