import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import * as s from '../http/schemas.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import {platformState,requirePlatformFeature} from '../admin/platform-settings.js';
import {transaction} from '../db/pool.js';
import {audit,workspace,workspaceIn,type Identity} from './access.js';
import {changePost,checkPostPolicy,type Post} from './communications.js';

const managers=['owner','manager'] as const;
const fallbackZone='Europe/Moscow';
const states={type:'string',enum:['schedule','now','cancel','edit']};
const timeFormat={type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'};
const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
const kind={type:'string',enum:['venue','brewery']};
const version={...s.version,minimum:0};
const columns=`post_id AS "postId",state,version,timezone,due_at AS "dueAt",attempts,last_error AS "lastError"`;
const calendarDate={type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'};
type Entry={id:string;business:string;kind:Identity['kind'];venue:string;
  user:string|null;version:number;attempts:number};
type Changes={version:number;postVersion:number;action:'schedule'|'now'|'cancel'|'edit';localTime?:string;title?:string;body?:string};
type Window={from?:string;to?:string};

async function timezone(db:pg.PoolClient,business:string) {
  const {rows:[zone]}=await db.query<{timezone:string}>('SELECT timezone FROM business_publication_timezones WHERE business_id=$1',[business]);
  return zone?.timezone??fallbackZone;
}
function plain(value:string) {
  if(value.includes('\0')) throw new ApiError(422,'INVALID_TEXT','Проверьте текст публикации');
  return value.trim();
}
function verifyLocalTime(value:string) {
  const milliseconds=Date.parse(value+'Z');
  if(value<'2000-01-01T00:00'||!Number.isFinite(milliseconds)||new Date(milliseconds).toISOString().slice(0,16)!==value)
    throw new ApiError(422,'INVALID_PUBLICATION_TIME','Укажите действительную дату и время');
}
async function dueAt(db:pg.PoolClient,localTime:string,zone:string) {
  verifyLocalTime(localTime);
  const {rows:[result]}=await db.query(`SELECT $1::text::timestamp AT TIME ZONE $2 AS instant,
    to_char(($1::text::timestamp AT TIME ZONE $2) AT TIME ZONE $2,'YYYY-MM-DD"T"HH24:MI')=$1::text AS matches,
    ($1::text::timestamp AT TIME ZONE $2)>now() AND ($1::text::timestamp AT TIME ZONE $2)<=now()+interval '180 days' AS future`,
  [localTime,zone]);
  if(!result.matches||!result.future) throw new ApiError(422,'INVALID_PUBLICATION_TIME',
    'Выберите время в ближайшие 180 дней. Проверьте переход на летнее и зимнее время.');
  return result.instant as Date;
}
async function save(db:pg.PoolClient,user:string,business:string,id:string,changes:Changes) {
  const {rows:[post]}=await db.query<{id:string;version:number;kind:Post['kind'];title:string;body:string;state:string;hidden_at:Date|null}>(
    'SELECT id,version,kind,title,body,state,hidden_at FROM business_posts WHERE id=$1 AND business_id=$2 FOR UPDATE',[id,business]);
  if(!post) throw notFound();
  if(post.state!=='draft'||post.hidden_at||post.version!==changes.postVersion) throw conflict();
  const {rows:[before]}=await db.query(`SELECT ${columns},requested_by FROM business_scheduled_posts WHERE post_id=$1 FOR UPDATE`,[id]);
  if((before?.version??0)!==changes.version) throw conflict();
  if(changes.action==='cancel') {
    if(!before||!['scheduled','pending_review','failed'].includes(before.state)) throw conflict();
    const {rows:[row]}=await db.query(`UPDATE business_scheduled_posts SET state='cancelled',last_error=NULL,
      version=version+1,updated_at=now() WHERE post_id=$1 RETURNING ${columns}`,[id]);
    await audit(db,business,user,'post.schedule_cancelled',{postId:id});
    return row;
  }
  if(changes.action==='edit'&&changes.title===undefined&&changes.body===undefined) throw new ApiError(422,'NO_PUBLICATION_CHANGE','Укажите заголовок или текст');
  if(changes.action!=='edit') await checkPostPolicy(db,business,post.kind,user);
  let postVersion=post.version;
  if(changes.title!==undefined||changes.body!==undefined) {
    const {rows:[edited]}=await db.query(`UPDATE business_posts SET title=$2,body=$3,version=version+1
      WHERE id=$1 RETURNING version`,[id,plain(changes.title??post.title),plain(changes.body??post.body)]);
    postVersion=edited.version;
    await audit(db,business,user,'post.draft_edited',{postId:id,version:postVersion});
  }
  if(changes.action==='edit'&&(!before||before.state==='cancelled')) return {postId:id,postVersion,state:'draft'};
  const zone=changes.action==='edit'?before.timezone:await timezone(db,business);
  const instant=changes.action==='edit'?before.dueAt:changes.action==='now'?new Date():
    changes.localTime?await dueAt(db,changes.localTime,zone):null;
  if(!instant) throw new ApiError(422,'INVALID_PUBLICATION_TIME','Выберите дату и время публикации');
  const next=post.kind==='news'?'scheduled':'pending_review';
  const state=changes.action==='edit'&&before.state==='failed'?'failed':next;
  const {rows:[row]}=await db.query(`INSERT INTO business_scheduled_posts(post_id,business_id,requested_by,state,timezone,
    due_at,next_attempt_at,post_version) VALUES($1,$2,$3,$4,$5,$6,$6,$7)
    ON CONFLICT(post_id) DO UPDATE SET requested_by=EXCLUDED.requested_by,state=EXCLUDED.state,timezone=EXCLUDED.timezone,
      due_at=EXCLUDED.due_at,next_attempt_at=EXCLUDED.next_attempt_at,post_version=EXCLUDED.post_version,
      version=business_scheduled_posts.version+1,attempts=0,last_error=NULL,updated_at=now()
    RETURNING ${columns}`,[id,business,user,state,zone,instant,postVersion]);
  await audit(db,business,user,'post.scheduled',{postId:id,dueAt:instant,state});
  return row;
}

const dueQuery=`SELECT q.post_id AS id,q.business_id AS business,q.requested_by AS "user",q.version,q.attempts,
  CASE WHEN b.venue_id IS NULL THEN 'brewery' ELSE 'venue' END AS kind,coalesce(b.venue_id,b.brewery_id) AS venue
  FROM business_scheduled_posts q JOIN business_verification_reviews b ON b.id=q.business_id
  WHERE q.state='scheduled' AND q.next_attempt_at<=now()`;

async function deliver(pool:pg.Pool,allowTest:boolean,entry:Entry) {
  try {
    await transaction(pool,async db=>{
      const platform=await platformState(db);
      if(!platform.businessScheduling||platform.maintenance) return;
      if(!entry.user) throw new ApiError(403,'PUBLICATION_ACCESS','У автора больше нет доступа');
      await workspaceIn(db,{kind:entry.kind,id:entry.venue},entry.user,allowTest,managers,async(db,business)=>{
        if(business!==entry.business) throw notFound();
        const {rows:[current]}=await db.query(`SELECT version,state,post_version FROM business_scheduled_posts
          WHERE post_id=$1 AND next_attempt_at<=now() FOR UPDATE`,[entry.id]);
        if(!current||current.version!==entry.version||current.state!=='scheduled') return;
        await changePost(db,business,entry.user!,entry.id,{version:current.post_version,publish:true},true);
        await db.query(`UPDATE business_scheduled_posts SET state='published',version=version+1,last_error=NULL,updated_at=now()
          WHERE post_id=$1`,[entry.id]);
      });
    });
  } catch(error) {
    const permanent=error instanceof ApiError&&error.statusCode<500&&error.statusCode!==429;
    const reason=error instanceof ApiError?error.code:'TEMPORARY_FAILURE';
    const attempts=entry.attempts+1;
    const final=permanent||attempts>=6;
    await pool.query(`UPDATE business_scheduled_posts SET state=CASE WHEN $3 THEN 'failed' ELSE state END,
      attempts=$4,last_error=$5,next_attempt_at=now()+make_interval(mins=>$6),version=version+1,updated_at=now()
      WHERE post_id=$1 AND version=$2 AND state='scheduled'`,
    [entry.id,entry.version,final,attempts,reason,2**Math.min(attempts-1,5)]);
  }
}

export async function runScheduledPublications(pool:pg.Pool,allowTest:boolean,limit=20) {
  const platform=await platformState(pool);
  if(!platform.businessScheduling||platform.maintenance) return 0;
  try {
    const {rows}=await pool.query<Entry>(dueQuery+' ORDER BY q.next_attempt_at,q.post_id LIMIT $1',[limit]);
    for(const entry of rows) await deliver(pool,allowTest,entry);
    await jobStatus(pool,'success');
    return rows.length;
  } catch(error) {
    await jobStatus(pool,'failed').catch(()=>undefined);
    throw error;
  }
}
function jobStatus(pool:pg.Pool,result:'success'|'failed') {
  return pool.query(`INSERT INTO platform_job_status(name,result) VALUES('business_publications',$1)
    ON CONFLICT(name) DO UPDATE SET result=EXCLUDED.result,finished_at=EXCLUDED.finished_at
    WHERE platform_job_status.result<>EXCLUDED.result OR platform_job_status.finished_at<now()-interval '5 minutes'`,[result]);
}

export function schedulingRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,path:string,
  current:(req:FastifyRequest)=>Promise<string>) {
  const params={kind,id:s.uuid};
  const guarded={hide:true,params:s.object(params)};
  app.get<{Params:Identity;Querystring:Window}>(path+'/publication-calendar',{
    schema:{...guarded,querystring:s.object({from:calendarDate,to:calendarDate},[])},
  },async req=>workspace(pool,req.params,await current(req),allowTest,managers,async(db,business)=>{
    await requirePlatformFeature(db,'businessScheduling');
    const zone=await timezone(db,business),{from,to}=req.query;
    for(const d of [from,to]) if(d) verifyLocalTime(d+'T00:00');
    if(from&&to&&from>to) throw new ApiError(422,'INVALID_PERIOD','Укажите действительный период');
    const {rows:entries}=await db.query(`SELECT s.post_id AS "postId",p.title,p.kind,s.state,s.version,
      s.timezone,s.due_at AS "dueAt",s.attempts,s.last_error AS "lastError"
      FROM business_scheduled_posts s JOIN business_posts p ON p.id=s.post_id
      WHERE s.business_id=$1 AND ($2::date IS NULL OR (s.due_at AT TIME ZONE $4)::date>=$2)
        AND ($3::date IS NULL OR (s.due_at AT TIME ZONE $4)::date<=$3)
      ORDER BY s.due_at DESC LIMIT 200`,[business,from??null,to??null,zone]);
    const key=req.params.kind==='venue'?'venue_id':'brewery_id';
    const {rows:events}=await db.query(`SELECT id,title,starts_at AS "startsAt",ends_at AS "endsAt"
      FROM discovery_events WHERE ${key}=$1 AND published
        AND ($2::date IS NULL OR (ends_at AT TIME ZONE $4)::date>=$2)
        AND ($3::date IS NULL OR (starts_at AT TIME ZONE $4)::date<=$3)
      ORDER BY starts_at DESC LIMIT 100`,[req.params.id,from??null,to??null,zone]);
    return {timezone:zone,entries,events};
  }));
  app.put<{Params:Identity;Body:{timezone:string}}>(path+'/publication-calendar/timezone',{
    schema:{...guarded,body:s.object({timezone:{type:'string',pattern:'^[A-Za-z0-9_+/-]{1,100}$'}})},
  },async req=>workspace(pool,req.params,await current(req),allowTest,managers,async(db,business)=>{
    await requirePlatformFeature(db,'businessScheduling');
    const zone=req.body.timezone;
    if(!(await db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1',[zone])).rowCount)
      throw new ApiError(422,'INVALID_TIMEZONE','Укажите поддерживаемый часовой пояс');
    await db.query(`INSERT INTO business_publication_timezones(business_id,timezone) VALUES($1,$2)
      ON CONFLICT(business_id) DO UPDATE SET timezone=EXCLUDED.timezone`,[business,zone]);
    return {timezone:zone};
  }));
  app.put<{Params:Identity&{postId:string};Body:Changes}>(path+'/publications/:postId/schedule',{
    schema:{...guarded,params:s.object({...params,postId:s.uuid}),body:s.object({
      version,postVersion:s.version,action:states,localTime:timeFormat,title:text(160),body:text(4000),
    },['version','postVersion','action'])},
  },async req=>{
    const user=await current(req);
    const result=await workspace(pool,req.params,user,allowTest,managers,async(db,business)=>{
      await requirePlatformFeature(db,'businessScheduling');
      return save(db,user,business,req.params.postId,req.body);
    });
    if(req.body.action==='now'&&result.state==='scheduled') {
      const {rows:[entry]}=await pool.query<Entry>(dueQuery+' AND q.post_id=$1',[req.params.postId]);
      if(entry) await deliver(pool,allowTest,entry);
      return (await pool.query(`SELECT ${columns} FROM business_scheduled_posts WHERE post_id=$1`,[req.params.postId])).rows[0];
    }
    return result;
  });
}
