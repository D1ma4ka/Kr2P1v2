import type {FastifyInstance} from 'fastify';
import type pg from 'pg';

export const activitySections=['home','catalog','diary','social','pets','profile','venues','badges'] as const;
type UsageEvent='search_found'|'search_empty'|'scanner_found'|'scanner_unmatched'|'scanner_invalid'|`section_${typeof activitySections[number]}`;
declare module 'fastify' {
 interface FastifyRequest { usageEvent: UsageEvent | null; }
}

const routeMetrics:Record<string,string> = {
 '/v1/me/home':'api_home',
 '/v1/positions':'api_catalog',
 '/v1/positions/:id':'api_catalog',
 '/v1/barcodes/lookup':'api_barcode',
 '/v1/checkins':'api_diary',
 '/v1/feed':'api_social',
 '/v1/discover/nearby':'api_places',
 '/v1/venues/nearby-finds':'api_places',
 '/v1/pets/state':'api_pets',
 '/v1/pets/catalog':'api_shop',
};
const socialActions=new Set([
 '/v1/checkins','/v1/friend-requests/:id','/v1/friend-requests/:id/decision','/v1/me/checkin-tags/:id',
 '/v1/social/checkins/:id/comments/:commentId','/v1/social/checkins/:id/reaction',
 '/v1/organizations/:kind/:id/subscription','/v1/reports/:id',
]);

type Bucket={hour:string;metric:string;events:number;failures:number;elapsed_ms:number;max_ms:number};

export function trackPlatformMeasurements(app:FastifyInstance,pool:pg.Pool) {
 const pending=new Map<string,Bucket>();
 let running:Promise<void>|undefined;
 app.decorateRequest('usageEvent',null);

 function record(metric:string,error=false,duration=0) {
  const hour=new Date(Math.floor(Date.now()/3600_000)*3600_000).toISOString();
  const id=hour+' '+metric;
  const bucket=pending.get(id)??{hour,metric,events:0,failures:0,elapsed_ms:0,max_ms:0};
  bucket.events++;
  if(error) bucket.failures++;
  bucket.elapsed_ms+=duration;
  bucket.max_ms=Math.max(bucket.max_ms,duration);
  pending.set(id,bucket);
  if(pending.size>1000) pending.delete(pending.keys().next().value!);
 }

 function flush() {
  if(running) return running;
  if(!pending.size) return Promise.resolve();
  const batch=[...pending.values()];
  pending.clear();
  running=pool.query(`INSERT INTO platform_hourly_metrics(hour,metric,events,failures,elapsed_ms,max_ms)
   SELECT hour,metric,events,failures,elapsed_ms,max_ms FROM jsonb_to_recordset($1::jsonb)
    AS x(hour timestamptz,metric text,events bigint,failures bigint,elapsed_ms bigint,max_ms integer)
   ON CONFLICT(hour,metric) DO UPDATE SET events=platform_hourly_metrics.events+excluded.events,
    failures=platform_hourly_metrics.failures+excluded.failures,
    elapsed_ms=platform_hourly_metrics.elapsed_ms+excluded.elapsed_ms,
    max_ms=greatest(platform_hourly_metrics.max_ms,excluded.max_ms)`,[JSON.stringify(batch)])
   .then(()=>undefined,()=>{app.log.warn('Platform measurements could not be saved');})
   .finally(()=>{running=undefined;});
  return running;
 }
 app.addHook('onResponse',(req,reply,done)=>{
  const route=req.routeOptions.url;
  const key=route&&routeMetrics[route];
  if(key) record(key,reply.statusCode>=500,Math.round(reply.elapsedTime));
  if(route&&socialActions.has(route)&&reply.statusCode===429&&['POST','PUT','DELETE'].includes(req.method)) {
   record('social_rate_limited');
  }
  const event=req.usageEvent;
  if(reply.statusCode>=200&&reply.statusCode<300&&event) {
   record(event);
   if(event==='scanner_found'||event==='scanner_unmatched') record('scanner_camera');
  }
  if(reply.statusCode===422&&event==='scanner_invalid') record(event);
  done();
 });
 const timer=setInterval(()=>void flush(),15_000);
 timer.unref();
 app.addHook('onClose',async()=>{
  clearInterval(timer);
  if(running) await running;
  await flush();
 });
 return {flush};
}

export async function platformDiagnostics(pool:pg.Pool) {
 const {rows}=await pool.query(`SELECT
    (SELECT jsonb_build_object('result',result,'finishedAt',finished_at)
     FROM platform_job_status WHERE name='account_erasure') AS job,
    (SELECT coalesce(jsonb_agg(x ORDER BY x.hour DESC,x.metric),'[]'::jsonb) FROM
     (SELECT hour,metric,failures FROM platform_hourly_metrics
      WHERE failures>0 AND hour>=now()-interval '48 hours'
      ORDER BY hour DESC,metric LIMIT 15) x) AS errors`);
 return rows[0];
}
