import type pg from 'pg';
import {platformMetrics,type PeriodQuery} from './analytics.js';
import type {AdminRole} from './access.js';
import {operationalAnalytics} from './operational-analytics.js';

export async function activityAnalytics(pool:pg.Pool,role:AdminRole,timezone:string,allowTest:boolean,query:PeriodQuery) {
 const {range}=await platformMetrics(pool,role,timezone,allowTest,query);
 const [activity,operations]=await Promise.all([pool.query(`
  WITH params AS (
   SELECT coalesce($2::date,'-infinity') AS start_day,$3::date AS end_day,
    timezone($1,now())::date AS today
  ), bounds AS (
   SELECT start_day,end_day,today,start_day::timestamp AT TIME ZONE $1 AS start_at,
    least((end_day+1)::timestamp AT TIME ZONE $1,now()) AS end_at,
    (least(end_day,today)-30)::timestamp AT TIME ZONE $1 AS rolling_at FROM params
  ), facts AS MATERIALIZED (
   SELECT s.user_id,s.created_at,'session' AS kind FROM sessions s,bounds b
    WHERE s.created_at>=least(b.start_at,b.rolling_at) AND s.created_at<b.end_at
   UNION ALL SELECT c.user_id,c.created_at,'checkin' FROM checkins c,bounds b
    WHERE c.created_at>=least(b.start_at,b.rolling_at) AND c.created_at<b.end_at AND c.deleted_at IS NULL AND c.hidden_at IS NULL
   UNION ALL SELECT c.author_user_id,c.created_at,'comment' FROM comments c,bounds b
    WHERE c.created_at>=least(b.start_at,b.rolling_at) AND c.created_at<b.end_at AND c.deleted_at IS NULL AND c.hidden_at IS NULL
   UNION ALL SELECT r.actor_user_id,r.created_at,'reaction' FROM reactions r,bounds b
    WHERE r.created_at>=least(b.start_at,b.rolling_at) AND r.created_at<b.end_at
   UNION ALL SELECT s.user_id,s.followed_at,'subscription' FROM organization_subscriptions s,bounds b
    WHERE s.followed_at>=least(b.start_at,b.rolling_at) AND s.followed_at<b.end_at
  ), days AS MATERIALIZED (
   SELECT DISTINCT f.user_id,timezone($1,f.created_at)::date AS day
   FROM facts f JOIN users u ON u.id=f.user_id AND u.status<>'deleted'
  ), cohort AS (
   SELECT u.id,timezone($1,u.created_at)::date AS joined,u.email_verified_at
   FROM users u,bounds b WHERE u.status<>'deleted' AND u.created_at>=b.start_at AND u.created_at<b.end_at
  ), counters AS (
   SELECT f.kind,count(*) AS value FROM facts f,bounds b WHERE f.created_at>=b.start_at GROUP BY f.kind
  ), retained AS (
   SELECT offs.delay,count(*) FILTER (WHERE c.joined+offs.delay<b.today AND c.joined+offs.delay<=b.end_day) AS eligible,
    count(d.user_id) FILTER (WHERE c.joined+offs.delay<b.today AND c.joined+offs.delay<=b.end_day) AS returned
   FROM (VALUES(1),(7),(30)) offs(delay) CROSS JOIN bounds b
   LEFT JOIN cohort c ON true LEFT JOIN days d ON d.user_id=c.id AND d.day=c.joined+offs.delay
   GROUP BY offs.delay
  ), chart AS (
   SELECT date_trunc('day',d.day::timestamp)::date AS day,count(*) AS active FROM days d,bounds b
   WHERE d.day>=greatest(b.start_day,least(b.end_day,b.today)-29) GROUP BY d.day
  ), funnels AS (
   SELECT count(*) AS registered,count(c.email_verified_at) FILTER(WHERE c.email_verified_at<b.end_at) AS verified,
    count(*) FILTER(WHERE c.email_verified_at<b.end_at AND EXISTS(
      SELECT 1 FROM facts f WHERE f.user_id=c.id AND f.kind IN ('checkin','comment','reaction','subscription')
        AND f.created_at>=c.email_verified_at)) AS engaged FROM cohort c CROSS JOIN bounds b
  )
  SELECT jsonb_build_object(
    'dau',(SELECT count(DISTINCT d.user_id) FROM days d WHERE d.day=least(b.end_day,b.today)),
    'wau',(SELECT count(DISTINCT d.user_id) FROM days d WHERE d.day BETWEEN least(b.end_day,b.today)-6 AND least(b.end_day,b.today)),
    'mau',(SELECT count(DISTINCT d.user_id) FROM days d WHERE d.day BETWEEN least(b.end_day,b.today)-29 AND least(b.end_day,b.today)),
    'returning',(SELECT count(*) FROM (SELECT user_id FROM days WHERE day>=b.start_day GROUP BY user_id HAVING count(*)>=2) x),
    'comments',coalesce((SELECT value FROM counters WHERE kind='comment'),0),
    'reactions',coalesce((SELECT value FROM counters WHERE kind='reaction'),0),
    'subscriptions',coalesce((SELECT value FROM counters WHERE kind='subscription'),0),
    'retention',(SELECT jsonb_agg(jsonb_build_object('day',delay,'eligible',eligible,'returned',returned) ORDER BY delay) FROM retained),
    'chart',coalesce((SELECT jsonb_agg(jsonb_build_object('day',day,'active',active) ORDER BY day) FROM chart),'[]'::jsonb),
    'funnel',(SELECT to_jsonb(f) FROM funnels f)
  ) AS result FROM bounds b`,[timezone,range.from,range.to]),operationalAnalytics(pool,timezone,range)]);
 return {range,timezone,...activity.rows[0].result,...operations};
}
