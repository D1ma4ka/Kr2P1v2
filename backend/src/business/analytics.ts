import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import * as s from '../http/schemas.js';
import {ApiError} from '../http/errors.js';
import {active} from '../checkins/queries.js';
import {publishedEvent} from '../discovery/visibility.js';
import {organizationFields,roles,workspace,type Identity} from './access.js';
import {organizationTrial} from './trials.js';
import {activePlan,requirePlanFeature} from './plans.js';

export type Period={from:string;to:string};
const zone='Europe/Moscow';
const milliseconds=86_400_000;
const day=(time:number)=>new Date(time).toISOString().slice(0,10);
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format();
function range(period:Period) {
 const from=Date.parse(period.from+'T00:00:00Z'),to=Date.parse(period.to+'T00:00:00Z');
 if(!Number.isFinite(from)||!Number.isFinite(to)||day(from)!==period.from||day(to)!==period.to||
  period.from<'2000-01-01'||period.to>today()||from>to||to-from>=366*milliseconds)
  throw new ApiError(422,'INVALID_PERIOD','Укажите период до 366 дней, заканчивающийся не позже сегодня');
 const end=day(to+milliseconds),previousStart=day(from-(to-from)-milliseconds);
 return [period.from,end,previousStart] as const;
}

export async function analytics(db:pg.PoolClient,org:Identity,business:string,period:Period) {
 const [from,end,previousStart]=range(period);
 const venue=org.kind==='venue',key=organizationFields[org.kind].key;
 const {rows:[summary]}=await db.query(`WITH dates AS (
  SELECT $2::date::timestamp AT TIME ZONE '${zone}' a,$3::date::timestamp AT TIME ZONE '${zone}' b,
   $4::date::timestamp AT TIME ZONE '${zone}' p
 ), public_checkins AS MATERIALIZED (
  SELECT c.occurred_at,c.rating_quarters,c.body FROM checkins c
   JOIN users u ON u.id=c.user_id AND u.status='active'
   JOIN user_profiles p ON p.user_id=c.user_id AND p.profile_visibility='public'
   JOIN beer_positions bp ON bp.id=c.position_id AND bp.status='verified'
   JOIN beer_releases r ON r.id=bp.release_id
   WHERE ${venue?'c.venue_id':'r.brewery_id'}=$1 AND ${active} AND c.visibility='public'
   AND c.occurred_at >= (SELECT p FROM dates) AND c.occurred_at < (SELECT b FROM dates)
 )
 SELECT (SELECT count(*)::int FROM organization_subscriptions f JOIN users u ON u.id=f.user_id AND u.status='active'
  WHERE f.${key}=$1) AS followers,
  count(*) FILTER(WHERE c.occurred_at>=dates.a)::int AS checkins,
  count(*) FILTER(WHERE c.occurred_at<dates.a)::int AS "previousCheckins",
  count(*) FILTER(WHERE c.occurred_at>=dates.a AND btrim(c.body)<>'')::int AS reviews,
  count(*) FILTER(WHERE c.occurred_at<dates.a AND btrim(c.body)<>'')::int AS "previousReviews",
  avg(c.rating_quarters) FILTER(WHERE c.occurred_at>=dates.a)::float8/4 AS rating,
  avg(c.rating_quarters) FILTER(WHERE c.occurred_at<dates.a)::float8/4 AS "previousRating",
  (SELECT count(*)::int FROM discovery_events e WHERE e.${key}=$1 AND ${publishedEvent}) AS "upcomingEvents",
  (SELECT count(*)::int FROM kra_event_participation p JOIN discovery_events e ON e.id::text=p.event_id
    WHERE e.${key}=$1 AND e.published AND e.starts_at>=dates.a AND e.starts_at<dates.b AND p.partner_id=$1::text) AS "eventParticipations",
  (SELECT count(*)::int FROM kra_event_participation p JOIN discovery_events e ON e.id::text=p.event_id
    WHERE e.${key}=$1 AND e.published AND e.starts_at>=dates.p AND e.starts_at<dates.a AND p.partner_id=$1::text) AS "previousEventParticipations"
  FROM dates LEFT JOIN public_checkins c ON true GROUP BY dates.a,dates.b,dates.p`,[org.id,from,end,previousStart]);
 const {rows:[coverage]}=await db.query(`SELECT (started_at AT TIME ZONE '${zone}')::date::text AS "from" FROM business_analytics_epoch WHERE singleton`);
 const {rows:followerDays}=await db.query(`SELECT day::text,followed::int,unfollowed::int FROM business_follower_days
  WHERE kind=$1 AND organization_id=$2 AND day>=$3 AND day<$4 ORDER BY day`,[org.kind,org.id,previousStart,end]);
 function changes(start:string,stop:string) {
  if(start<coverage.from) return null;
  return followerDays.filter(row=>row.day>=start&&row.day<stop)
   .reduce((sum,row)=>sum+row.followed-row.unfollowed,0);
 }
 const {rows:[cardViews]}=await db.query<{views:number|null;previousViews:number|null;viewCoverage:string}>(`
  SELECT e.first_day::text AS "viewCoverage",
   CASE WHEN $4::date>e.first_day THEN coalesce(sum(v.views) FILTER(WHERE v.day>=$3),0)::float8 END AS views,
   CASE WHEN $3::date>e.first_day THEN coalesce(sum(v.views) FILTER(WHERE v.day<$3),0)::float8 END AS "previousViews"
  FROM business_card_view_epoch e
  LEFT JOIN business_card_view_days v ON v.kind=$1 AND v.organization_id=$2
   AND v.day>=greatest($5::date,e.first_day) AND v.day<$4
  WHERE e.singleton GROUP BY e.first_day`,[org.kind,org.id,from,end,previousStart]);
 const {rows:[metrics]}=await db.query(`WITH observations AS MATERIALIZED (
  SELECT c.occurred_at,c.rating_quarters,c.body,p.id,r.name,s.name AS style
   FROM checkins c JOIN users u ON u.id=c.user_id AND u.status='active'
   JOIN user_profiles up ON up.user_id=c.user_id AND up.profile_visibility='public'
   JOIN beer_positions p ON p.id=c.position_id AND p.status='verified' AND p.duplicate_of IS NULL
   JOIN beer_releases r ON r.id=p.release_id LEFT JOIN styles s ON s.id=r.style_id
   WHERE ${venue?'c.venue_id':'r.brewery_id'}=$1 AND c.visibility='public' AND ${active}
   AND c.occurred_at >= ($2::date::timestamp AT TIME ZONE '${zone}') AND c.occurred_at < ($3::date::timestamp AT TIME ZONE '${zone}')
   ${venue?"AND EXISTS(SELECT 1 FROM venue_menu_items i WHERE i.venue_id=$1 AND i.state='published' AND i.position_id=p.id AND NOT i.hidden)":''}
 )
 SELECT to_jsonb(ARRAY(SELECT jsonb_build_object('name',name,'count',count(*)) FROM observations GROUP BY id,name ORDER BY count(*) DESC,name,id LIMIT 10)) AS popular,
  to_jsonb(ARRAY(SELECT jsonb_build_object('name',style,'count',count(*)) FROM observations WHERE style IS NOT NULL GROUP BY style ORDER BY count(*) DESC,style LIMIT 10)) AS styles,
  to_jsonb(ARRAY(SELECT jsonb_build_object('rating',rating_quarters/4.0,'count',count(*)) FROM observations WHERE rating_quarters IS NOT NULL GROUP BY rating_quarters ORDER BY rating_quarters)) AS ratings,
  to_jsonb(ARRAY(SELECT jsonb_build_object('day',(occurred_at AT TIME ZONE '${zone}')::date,'reviews',count(*)) FROM observations
   WHERE btrim(body)<>'' GROUP BY (occurred_at AT TIME ZONE '${zone}')::date ORDER BY (occurred_at AT TIME ZONE '${zone}')::date)) AS "reviewDays"`,[org.id,from,end]);
 const {rows:comments}=await db.query(`SELECT p.title,c.body,c.created_at AS "createdAt" FROM business_post_comments c
  JOIN business_posts p ON p.id=c.post_id JOIN users u ON u.id=c.user_id AND u.status='active'
  JOIN user_profiles up ON up.user_id=u.id AND up.profile_visibility='public'
  WHERE p.business_id=$1 AND p.state='published' AND p.hidden_at IS NULL AND c.deleted_at IS NULL AND c.hidden_at IS NULL
  ORDER BY c.created_at DESC LIMIT 5`,[business]);
 const {rows:notices}=await db.query(`SELECT kind,title,state,decision FROM business_proposals WHERE business_id=$1 AND decision IS NOT NULL
  UNION ALL SELECT 'moderation',title,'hidden','Публикация скрыта модерацией' FROM business_posts WHERE business_id=$1 AND hidden_at IS NOT NULL
  LIMIT 8`,[business]);
 const menuStatus=venue?(await db.query(`SELECT state,revision FROM venue_menus WHERE venue_id=$1 ORDER BY state`,[org.id])).rows:null;
 const plan=await activePlan(db,business);
 const trial=await organizationTrial(db,business);
 return {period,previous:{from:previousStart,to:day(Date.parse(from+'T00:00:00Z')-milliseconds)},timezone:zone,...summary,...metrics,
  followerDays: followerDays.filter(row=>row.day>=from),followerCoverage:coverage.from,
  followerChange:changes(from,end),previousFollowerChange:changes(previousStart,from),...cardViews,comments,notices,menuStatus,plan,trial};
}

export function analyticsRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,
 current:(req:FastifyRequest)=>Promise<string>,path:string) {
 const date={type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'};
 const schema={hide:true,params:s.object({kind:{type:'string',enum:['venue','brewery']},id:s.uuid}),
  querystring:s.object({from:date,to:date})};
 app.get<{Params:Identity;Querystring:Period}>(path+'/analytics',{schema},async req=>
  workspace(pool,req.params,await current(req),allowTest,roles,(db,id)=>analytics(db,req.params,id,req.query)));
 app.get<{Params:Identity;Querystring:Period}>(path+'/analytics.csv',{schema},async(req,reply)=>{
  const data=await workspace(pool,req.params,await current(req),allowTest,['owner','manager'],async(db,id)=>{
   requirePlanFeature(await activePlan(db,id),'analyticsExport');
   return analytics(db,req.params,id,req.query);
  });
  const lines=[
   ['Показатель','Выбранный период','Предыдущий период'],
   ['Период с',data.period.from,data.previous.from],['Период по',data.period.to,data.previous.to],
   ['Активные подписчики на момент запроса',data.followers,null],
   ['Изменение подписок',data.followerChange,data.previousFollowerChange],
   ['Просмотры карточки',data.views,data.previousViews],
   ['Начало учёта просмотров',data.viewCoverage,null],
   ['Публичные записи',data.checkins,data.previousCheckins],['Публичные отзывы',data.reviews,data.previousReviews],
   ['Средняя оценка',data.rating,data.previousRating],['Подтверждённое участие в мероприятиях',data.eventParticipations,null],
  ];
  return reply.type('text/csv; charset=utf-8').header('Content-Disposition','attachment; filename="krapiva-analytics.csv"')
   .send('\uFEFF'+lines.map(columns=>columns.map(value=>value??'').join(';')).join('\r\n')+'\r\n');
 });
 app.get<{Params:Identity}>(path+'/history',{schema:{hide:true,params:schema.params}},async req=>
  workspace(pool,req.params,await current(req),allowTest,['owner','manager'],async(db,id)=>{
   const {rows}=await db.query(`SELECT action,details,created_at AS "createdAt" FROM business_audit
    WHERE business_id=$1 ORDER BY id DESC LIMIT 100`,[id]);
   return {items:rows};
  }));
}
