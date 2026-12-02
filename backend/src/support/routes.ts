import {createHash} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';
import * as s from '../http/schemas.js';

export const supportStatuses=['new','reviewing','confirmed','working','fixed','needs_info','closed'] as const;
export const supportPriorities=['low','normal','high','critical'] as const;
export const supportSections=['auth','home','catalog','diary','social','places','pets','profile','support','unknown'] as const;
const categories=['account','catalog','diary','social','pet','other'] as const;
export const failureKinds=['crash','anr','network','operation','loading'] as const;
const appVersion={type:'string',minLength:1,maxLength:30,pattern:'^[a-zA-Z0-9._-]+$'};
const osVersion={type:'string',minLength:1,maxLength:12,pattern:'^[0-9.]+$'};
const section={type:'string',enum:supportSections};
const diagnostics=s.object({sessionId:s.uuid,appVersion,osVersion,section,occurredAt:s.timestamp});
const title={type:'string',minLength:1,maxLength:120,pattern:'\\S'};
const detail={type:'string',minLength:1,maxLength:4000,pattern:'\\S'};
const fields={
  title,category:{type:'string',enum:categories},details:detail,
  diagnostics:{anyOf:[diagnostics,{type:'null'}]},
};
const ticket=s.object({id:s.uuid,...fields,status:{type:'string',enum:supportStatuses},
  createdAt:s.timestamp,updatedAt:s.timestamp,hasScreenshot:{type:'boolean'}});
const selection=`id,title,category,details,diagnostics,status,created_at AS "createdAt",
  updated_at AS "updatedAt",screenshot_id IS NOT NULL AS "hasScreenshot"`;
type Section=typeof supportSections[number];
type Diagnostics={sessionId:string;appVersion:string;osVersion:string;section:Section;occurredAt:string};
type TicketInput={title:string;category:typeof categories[number];details:string;diagnostics:Diagnostics|null};
type Failure={id:string;kind:typeof failureKinds[number];section:Section;appVersion:string;osVersion:string;
  exceptionType:string|null;frames:string[]};
const frame={type:'string',maxLength:150,pattern:'^ru\\.krapiva\\.app\\.[a-zA-Z0-9_.$-]+:[0-9]{1,6}$'};
const failure=s.object({id:s.uuid,kind:{type:'string',enum:failureKinds},section,appVersion,osVersion,
  exceptionType:{anyOf:[{type:'string',maxLength:120,pattern:'^(java|kotlin|android|ru\\.krapiva\\.app)\\.[a-zA-Z0-9_.$-]+$'},
    {type:'null'}]},frames:{type:'array',maxItems:10,items:frame}});
const feature=`(SELECT customer_support FROM platform_settings ORDER BY version DESC LIMIT 1)`;

export function consumerSupportRoutes(app:FastifyInstance,pool:pg.Pool) {
  const security={security:[{bearerAuth:[]}]};
  const reports='/v1/me/feedback';
  app.get(reports,{schema:{...security,response:{...s.errors,200:s.object({items:{type:'array',items:ticket}})}}},
    async req=>({items:(await pool.query(`SELECT ${selection} FROM support_reports WHERE user_id=$1
      ORDER BY created_at DESC,id LIMIT 30`,[req.userId])).rows}));
  app.put<{Params:{id:string};Body:TicketInput}>(reports+'/:id',{
    schema:{...security,params:s.idParams,body:s.object(fields),response:{...s.errors,200:ticket}},
  },async req=>{
    const {title,details,category,diagnostics}=req.body;
    if(title.includes('\0')||details.includes('\0')) throw new ApiError(422,'INVALID_TEXT','Проверьте текст обращения');
    const reportId=req.params.id;
    return transaction(pool,async db=>{
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,63001))',[req.userId]);
      const old=await db.query(`SELECT ${selection} FROM support_reports WHERE user_id=$1 AND id=$2`,[req.userId,reportId]);
      if(old.rows[0]) return old.rows[0];
      const {rows:[budget]}=await db.query(`SELECT ${feature} AS enabled,
        (SELECT count(*)::int FROM support_reports WHERE user_id=$1 AND created_at>=now()-interval '24 hours') AS n`,[req.userId]);
      if(!budget.enabled) throw new ApiError(503,'FEATURE_UNAVAILABLE','Обратная связь временно отключена');
      if(budget.n>=8) throw new ApiError(429,'SUPPORT_LIMIT','Дневной лимит обращений исчерпан');
      const inserted=await db.query(`INSERT INTO support_reports(id,user_id,title,category,details,diagnostics)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING ${selection}`,
      [reportId,req.userId,title.trim(),category,details.trim(),diagnostics]);
      if(!inserted.rows[0]) throw conflict();
      return inserted.rows[0];
    });
  });
  app.post<{Body:{deviceId:string;events:Failure[]}}>('/v1/me/diagnostics',{
    schema:{...security,body:s.object({deviceId:s.uuid,events:{type:'array',minItems:1,maxItems:5,items:failure}}),
      response:{...s.errors,204:{type:'null'}}},
  },async(req,reply)=>{
    const deviceHash=createHash('sha256').update(req.body.deviceId).digest('hex');
    await transaction(pool,async db=>{
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,63002))',[deviceHash]);
      const {rows:[budget]}=await db.query(`SELECT ${feature} AS enabled,
        (SELECT count(*)::int FROM support_failure_events WHERE device_hash=$1
          AND received_at>=now()-interval '24 hours') AS n`,[deviceHash]);
      if(!budget.enabled) throw new ApiError(503,'FEATURE_UNAVAILABLE','Диагностика временно отключена');
      for(const event of req.body.events) {
        const fingerprint=createHash('sha256').update(JSON.stringify([
          event.kind,event.section,event.exceptionType,event.frames.slice(0,4).map(frame=>frame.split(':')[0]),
        ])).digest('hex');
        if(budget.n>=60&&!(await db.query('SELECT 1 FROM support_failure_events WHERE id=$1 AND device_hash=$2',[event.id,deviceHash])).rowCount)
          throw new ApiError(429,'DIAGNOSTICS_LIMIT','Дневной лимит диагностики исчерпан');
        const result=await db.query(`INSERT INTO support_failure_events(id,fingerprint,device_hash,kind,section,app_version,
          os_version,exception_type,frames) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
        [event.id,fingerprint,deviceHash,event.kind,event.section,event.appVersion,event.osVersion,event.exceptionType,JSON.stringify(event.frames)]);
        budget.n+=result.rowCount??0;
      }
    });
    return reply.code(204).send();
  });
}

export async function assertFeedbackScreenshot(pool:pg.PoolClient,owner:string,id:string) {
  const {rows:[report]}=await pool.query('SELECT screenshot_id FROM support_reports WHERE user_id=$1 AND id=$2 FOR UPDATE',[owner,id]);
  if(!report) throw notFound();
  if(report.screenshot_id) throw conflict();
}
