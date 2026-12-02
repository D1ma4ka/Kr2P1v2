import type {FastifyInstance,FastifyRequest} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {transaction} from '../db/pool.js';
import type {MediaService} from '../media/service.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {requireSection,type AdminPrincipal} from '../admin/access.js';
import {auditOperator,authorizeOperator,canEdit} from '../admin/operator.js';
import {confirmAdmin,type Credentials} from '../admin/auth.js';
import {proofFields} from '../admin/team-routes.js';
import {failureKinds,supportPriorities,supportStatuses} from './routes.js';

type Filters={period?:'today'|'yesterday'|'7'|'30';q?:string;status?:typeof supportStatuses[number]};
type Review={status:typeof supportStatuses[number];priority:typeof supportPriorities[number];version:number};
const filters=s.object({
  period:{type:'string',enum:['today','yesterday','7','30']},
  q:{type:'string',maxLength:100},status:{type:'string',enum:supportStatuses},
},[]);
const review={...proofFields,status:{type:'string',enum:supportStatuses},priority:{type:'string',enum:supportPriorities},
  version:{...s.version,minimum:0}};
const fingerprint={type:'string',pattern:'^[a-f0-9]{64}$'};
const range=`WITH period_bounds AS (SELECT
  (case $1 when 'today' then (now() AT TIME ZONE $4)::date when 'yesterday' then (now() AT TIME ZONE $4)::date-1
    when '7' then (now() AT TIME ZONE $4)::date-6 else (now() AT TIME ZONE $4)::date-29 end) AS first,
  case $1 when 'yesterday' then (now() AT TIME ZONE $4)::date else (now() AT TIME ZONE $4)::date+1 end AS last)`;

function args(query:Filters,timezone:string) {return [query.period??'7',query.q?.trim()??'',query.status??null,timezone];}

async function listReports(pool:pg.Pool,query:Filters,timezone:string) {
  const {rows}=await pool.query(`${range}
    SELECT id,title,category,details,diagnostics,status,priority,version,
      screenshot_id IS NOT NULL AS "hasScreenshot",created_at AS "createdAt"
    FROM support_reports,period_bounds WHERE created_at>=period_bounds.first::timestamp AT TIME ZONE $4 AND created_at<period_bounds.last::timestamp AT TIME ZONE $4
      AND ($2='' OR strpos(lower(title||' '||details||' '||id::text),lower($2))>0)
      AND ($3::text IS NULL OR status=$3)
    ORDER BY created_at DESC,id LIMIT 100`,args(query,timezone));
  return {items:rows};
}

async function listFailures(pool:pg.Pool,query:Filters,timezone:string) {
  const {rows}=await pool.query(`${range}, incidents AS (
    SELECT fingerprint,kind,section,exception_type,
      min(received_at) AS "firstAt",max(received_at) AS "lastAt",count(*)::int AS occurrences,
      count(DISTINCT device_hash)::int AS devices,array_agg(DISTINCT app_version ORDER BY app_version) AS versions,
      (array_agg(frames ORDER BY received_at DESC,id))[1] AS frames
    FROM support_failure_events,period_bounds
    WHERE received_at>=period_bounds.first::timestamp AT TIME ZONE $4 AND received_at<period_bounds.last::timestamp AT TIME ZONE $4
      AND ($2='' OR strpos(lower(section||' '||kind||' '||coalesce(exception_type,'')||' '||fingerprint),lower($2))>0)
    GROUP BY fingerprint,kind,section,exception_type
  ) SELECT i.*,coalesce(r.status,'new') AS status,coalesce(r.priority,
      CASE WHEN i.kind IN ('crash','anr') THEN 'critical' ELSE 'normal' END) AS priority,
      coalesce(r.version,0) AS version
    FROM incidents i LEFT JOIN support_failure_review r USING(fingerprint)
    WHERE $3::text IS NULL OR coalesce(r.status,'new')=$3
    ORDER BY i."lastAt" DESC,i.fingerprint LIMIT 100`,args(query,timezone));
  return {items:rows};
}

async function saveReview(pool:pg.Pool,actor:AdminPrincipal,id:string,input:Review,group:boolean) {
  return transaction(pool,async db=>{
    await authorizeOperator(db,actor,'support');
    let after;
    if(group) {
      if(!(await db.query('SELECT 1 FROM support_failure_events WHERE fingerprint=$1 LIMIT 1',[id])).rowCount) throw notFound();
      if(input.version===0) {
        after=(await db.query(`INSERT INTO support_failure_review(fingerprint,status,priority) VALUES($1,$2,$3)
          ON CONFLICT DO NOTHING RETURNING status,priority,version`,[id,input.status,input.priority])).rows[0];
      } else {
        after=(await db.query(`UPDATE support_failure_review SET status=$2,priority=$3,version=version+1
          WHERE fingerprint=$1 AND version=$4 RETURNING status,priority,version`,[id,input.status,input.priority,input.version])).rows[0];
      }
    } else {
      after=(await db.query(`UPDATE support_reports SET status=$2,priority=$3,version=version+1,updated_at=now()
        WHERE id=$1 AND version=$4 RETURNING status,priority,version`,[id,input.status,input.priority,input.version])).rows[0];
    }
    if(!after) throw conflict();
    await auditOperator(db,actor,{action:'support.review',type:group?'support_failure':'support_report',
      id:group?id.slice(0,32):id,after});
    return after;
  });
}

export function adminSupportRoutes(app:FastifyInstance,path:string,pool:pg.Pool,key:Buffer,
  current:(req:FastifyRequest)=>Promise<AdminPrincipal>,timezone:string,media?:MediaService) {
  const root=path+'/support';
  const schema={hide:true};
  app.get<{Querystring:Filters}>(root+'/reports',{schema:{...schema,querystring:filters}},async req=>{
    requireSection(await current(req),'support');
    return listReports(pool,req.query,timezone);
  });
  app.get<{Querystring:Filters}>(root+'/failures',{schema:{...schema,querystring:filters}},async req=>{
    requireSection(await current(req),'support');
    return listFailures(pool,req.query,timezone);
  });
  app.get(root+'/critical',{schema},async req=>{
    requireSection(await current(req),'support');
    const {rows:[data]}=await pool.query(`SELECT count(*)::int AS occurrences,count(DISTINCT e.fingerprint)::int AS groups
      FROM support_failure_events e LEFT JOIN support_failure_review r USING(fingerprint)
      WHERE e.received_at>=now()-interval '24 hours' AND coalesce(r.status,'new') NOT IN ('closed','fixed')
      AND (r.priority='critical' OR (r.priority IS NULL AND e.kind=ANY($1::text[])))`,[failureKinds.slice(0,2)]);
    return data;
  });
  for (const group of [false,true]) app.put<{Params:{id:string};Body:Credentials&Review}>(
    root+(group?'/failures/':'/reports/')+':id',{schema:{...schema,params:s.object({id:group?fingerprint:s.uuid}),body:s.object(review)}},
    async req=>{
      const actor=await current(req);
      requireSection(actor,'support');
      if(!canEdit(actor,'support')) throw new ApiError(403,'FORBIDDEN','Требуются права на редактирование');
      await confirmAdmin(pool,key,req.ip,actor,req.body);
      return saveReview(pool,actor,req.params.id,req.body,group);
    });
  if(media) app.get<{Params:{id:string}}>(root+'/reports/:id/screenshot',{schema:{...schema,params:s.idParams}},async(req,reply)=>{
    requireSection(await current(req),'support');
    return reply.type('image/jpeg').send(await media.getFeedbackScreenshot(req.params.id));
  });
}
