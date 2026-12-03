import type pg from 'pg';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {transaction} from '../db/pool.js';
import {requirePlatformFeature} from '../admin/platform-settings.js';
import {authorizeOperator,auditOperator} from '../admin/operator.js';
import type {AdminPrincipal} from '../admin/access.js';
import {validDate} from '../checkins/queries.js';
import {audit,card,lockOrganization,organizationFields,type Identity} from './access.js';

const policyId='00000000-0000-4000-8000-000000000073';
const trialLimit=180;
const projection=`a.id,a.plan_code AS "planCode",a.plan_version AS "planVersion",a.trial_revision AS version,
 a.started_at AS "startedAt",a.ends_at AS "endsAt",a.ended_at AS "endedAt",
 CASE WHEN a.ended_at<a.ends_at THEN 'ended' WHEN a.ends_at<=now() THEN 'expired' ELSE 'active' END AS status`;
type Db=pg.Pool|pg.PoolClient;
export async function trialPolicy(db:Db) {
  const {rows:[policy]}=await db.query('SELECT default_days AS "defaultDays",version FROM business_trial_policy WHERE singleton');
  return {...policy,maxDays:trialLimit};
}
export function saveTrialPolicy(pool:pg.Pool,actor:AdminPrincipal,input:{defaultDays:number;version:number},reason:string) {
  return transaction(pool,async db=>{
    await authorizeOperator(db,actor,'settings');
    const before=await trialPolicy(db);
    const {rows:[after]}=await db.query(`UPDATE business_trial_policy SET default_days=$1,version=version+1
      WHERE singleton AND version=$2 RETURNING default_days AS "defaultDays",version`,[input.defaultDays,input.version]);
    if(!after) throw conflict();
    await auditOperator(db,actor,{action:'business.trial_policy.save',type:'business_trial_policy',id:policyId,reason,before,after});
    return {...after,maxDays:trialLimit};
  });
}
export async function trialHistory(db:Db,allowTest:boolean) {
  const {rows}=await db.query(`SELECT ${projection},coalesce(v.name,br.name) AS name,
    CASE WHEN b.venue_id IS NULL THEN 'brewery' ELSE 'venue' END AS kind,coalesce(b.venue_id,b.brewery_id) AS "organizationId"
    FROM business_plan_assignments a JOIN business_verification_reviews b ON b.id=a.business_id
    LEFT JOIN venues v ON v.id=b.venue_id LEFT JOIN breweries br ON br.id=b.brewery_id
    WHERE a.assignment_kind='trial' AND ($1 OR v.is_test IS DISTINCT FROM true)
    ORDER BY CASE WHEN a.ended_at IS NULL AND a.ends_at>now() THEN 0 ELSE 1 END,a.started_at DESC LIMIT 100`,[allowTest]);
  return {items:rows,policy:await trialPolicy(db)};
}
export async function organizationTrial(db:Db,business:string) {
  const {rows:[trial]}=await db.query(`SELECT ${projection},(a.ends_at<=now()+interval '7 days') AS "endsSoon"
    FROM business_plan_assignments a WHERE a.business_id=$1 AND a.assignment_kind='trial'`,[business]);
  return trial??null;
}
export function activateTrial(pool:pg.Pool,actor:AdminPrincipal,org:Identity,allowTest:boolean,days:number|undefined,reason:string) {
  return transaction(pool,async db=>{
    await authorizeOperator(db,actor,'settings');
    await requirePlatformFeature(db,'businessTrials');
    await lockOrganization(db,org);
    await card(db,org,allowTest);
    const key=organizationFields[org.kind].key;
    const {rows:[review]}=await db.query(`SELECT id FROM business_verification_reviews WHERE ${key}=$1 AND state='verified'`,[org.id]);
    if(!review) throw new ApiError(409,'REVIEW_REQUIRED','Сначала подтвердите организацию');
    if(await organizationTrial(db,review.id)) throw new ApiError(409,'TRIAL_USED','У этой организации уже был пробный период');
    const {rows:[plan]}=await db.query("SELECT version FROM business_plan_versions WHERE code='trial' ORDER BY version DESC LIMIT 1");
    if(!plan) throw new ApiError(503,'PLAN_UNAVAILABLE','Пробный тариф временно недоступен');
    const duration=days??(await trialPolicy(db)).defaultDays;
    await db.query('UPDATE business_plan_assignments SET ended_at=least(now(),ends_at) WHERE business_id=$1 AND ended_at IS NULL',[review.id]);
    const {rows:[assignment]}=await db.query(`INSERT INTO business_plan_assignments AS a
      (business_id,plan_code,plan_version,ends_at,assignment_kind)
      VALUES($1,'trial',$2,now()+make_interval(days=>$3),'trial') RETURNING ${projection}`,[review.id,plan.version,duration]);
    await audit(db,review.id,null,'plan.trial_started',{id:assignment.id,startsAt:assignment.startedAt,endsAt:assignment.endsAt,reason},actor.id);
    await auditOperator(db,actor,{action:'business.trial.start',type:'business_organization',id:review.id,reason,after:assignment});
    return assignment;
  });
}
type Update={version:number;action:'extend'|'change'|'end';endsAt?:string};
export function updateTrial(pool:pg.Pool,actor:AdminPrincipal,id:string,input:Update,allowTest:boolean,reason:string) {
  return transaction(pool,async db=>{
    await authorizeOperator(db,actor,'settings');
    const {rows:[review]}=await db.query(`SELECT b.id,b.venue_id,b.brewery_id
      FROM business_plan_assignments a JOIN business_verification_reviews b ON b.id=a.business_id
      LEFT JOIN venues v ON v.id=b.venue_id
      WHERE a.id=$1 AND a.assignment_kind='trial' AND ($2 OR v.is_test IS DISTINCT FROM true)`,[id,allowTest]);
    if(!review) throw notFound();
    const org:Identity=review.venue_id?{kind:'venue',id:review.venue_id}:{kind:'brewery',id:review.brewery_id};
    await lockOrganization(db,org);
    if(input.action!=='end') {
      await requirePlatformFeature(db,'businessTrials');
      await card(db,org,allowTest);
    }
    const before=await organizationTrial(db,review.id);
    if(!before||before.id!==id||before.version!==input.version||before.status!=='active') throw conflict();
    const end=input.action==='end';
    if(!end&&(!input.endsAt||!validDate(input.endsAt))) throw new ApiError(422,'INVALID_PLAN_END','Укажите дату окончания');
    const {rows:[after]}=await db.query(`UPDATE business_plan_assignments AS a SET
      ends_at=CASE WHEN $2 THEN ends_at ELSE $3::timestamptz END,
      ended_at=CASE WHEN $2 THEN now() ELSE ended_at END,trial_revision=trial_revision+1
      WHERE id=$1 AND ($2 OR ($3::timestamptz>now() AND $3::timestamptz<=started_at+make_interval(days=>$4)
        AND ($5<>'extend' OR $3::timestamptz>ends_at))) RETURNING ${projection}`,
    [id,end,input.endsAt??null,trialLimit,input.action]);
    if(!after) throw new ApiError(422,'INVALID_PLAN_END','Укажите будущую дату с общим сроком до '+trialLimit+' дней');
    await audit(db,review.id,null,'plan.trial_'+(end?'ended':'changed'),{id,endsAt:after.endsAt,reason},actor.id);
    await auditOperator(db,actor,{action:'business.trial.'+input.action,type:'business_organization',id:review.id,reason,before,after});
    return after;
  });
}
