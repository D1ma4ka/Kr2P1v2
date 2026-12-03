import {randomUUID} from 'node:crypto';
import type pg from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import sharp from 'sharp';
import * as s from '../http/schemas.js';
import {ApiError,conflict} from '../http/errors.js';
import {platformState,requirePlatformFeature} from '../admin/platform-settings.js';
import type {AccountMailer} from '../mail/accounts.js';
import {transaction} from '../db/pool.js';
import {audit,card,roles,workspace,workspaceIn,type Identity} from './access.js';
import {analytics,type Period} from './analytics.js';
import {activePlan,requirePlanFeature} from './plans.js';
import {menuVisitWindow} from './menu-views.js';
import {pdfPage} from './menu-qr.js';

const managers=['owner','manager'] as const;
const fallbackZone='Europe/Moscow';
type Cadence='weekly'|'monthly';
type Preference={version:number;enabled:boolean;cadence:Cadence;sendTime:string;timezone:string;nextSendAt?:Date|null};
type Due={business:string;user:string;kind:Identity['kind'];organization:string};
type Delivery=Due&{id:string;cadence:Cadence;from:string;to:string;attempts:number;preferenceVersion:number};
type Metric={label:string;value:number|null;previous:number|null};
const columns='version,enabled,cadence,send_time AS "sendTime",timezone,next_send_at AS "nextSendAt"';
const date={type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'};
const period=s.object({from:date,to:date});
const cadence={type:'string',enum:['weekly','monthly']};
const preferenceSchema=s.object({version:{...s.version,minimum:0},enabled:{type:'boolean'},cadence,
  sendTime:{type:'string',pattern:'^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'},
  timezone:{type:'string',pattern:'^[A-Za-z0-9_+/-]{1,100}$'}});
const idParts=`CASE WHEN b.venue_id IS NULL THEN 'brewery' ELSE 'venue' END AS kind,coalesce(b.venue_id,b.brewery_id) AS organization`;

async function report(db:pg.PoolClient,org:Identity,business:string,window:Period,allowTest:boolean) {
  const orgCard=await card(db,org,allowTest);
  const data=await analytics(db,org,business,window);
  const {from,to}=window,start=data.previous.from,stop=data.previous.to;
  const {rows:[activity]}=await db.query(`SELECT
    count(*) FILTER(WHERE p.published_at>=($2::date::timestamp AT TIME ZONE 'Europe/Moscow'))::int AS reactions,
    count(*) FILTER(WHERE p.published_at<($2::date::timestamp AT TIME ZONE 'Europe/Moscow'))::int AS "previousReactions"
    FROM business_post_reactions r JOIN business_posts p ON p.id=r.post_id
    JOIN users u ON u.id=r.user_id AND u.status='active'
    WHERE p.business_id=$1 AND p.state='published' AND p.hidden_at IS NULL
      AND p.published_at>=($3::date::timestamp AT TIME ZONE 'Europe/Moscow')
      AND p.published_at<(($4::date+1)::timestamp AT TIME ZONE 'Europe/Moscow')`,[business,from,start,to]);
  const visits=org.kind==='venue'?(await db.query(`SELECT e.first_day::text AS coverage,
    CASE WHEN $3::date>=e.first_day THEN (SELECT sum(views)::float8 FROM business_menu_view_days
      WHERE venue_id=$1 AND day BETWEEN $2 AND $3) END AS views,
    CASE WHEN $5::date>=e.first_day THEN (SELECT sum(views)::float8 FROM business_menu_view_days
      WHERE venue_id=$1 AND day BETWEEN $4 AND $5) END AS "previousViews",
    CASE WHEN $2::date>=greatest(e.first_day,(now() AT TIME ZONE 'Europe/Moscow')::date-$6::integer)
      THEN (SELECT nullif(count(DISTINCT visitor_hash)::int,0) FROM business_menu_view_visitors
        WHERE venue_id=$1 AND day BETWEEN $2 AND $3) END AS visitors,
    CASE WHEN $4::date>=greatest(e.first_day,(now() AT TIME ZONE 'Europe/Moscow')::date-$6::integer)
      THEN (SELECT nullif(count(DISTINCT visitor_hash)::int,0) FROM business_menu_view_visitors
        WHERE venue_id=$1 AND day BETWEEN $4 AND $5) END AS "previousVisitors"
    FROM business_menu_view_epoch e WHERE e.singleton`,[org.id,from,to,start,stop,menuVisitWindow])).rows[0]:null;
  const metric=(label:string,current:number|null|undefined,previous:number|null|undefined):Metric=>
    ({label,value:current??null,previous:previous??null});
  return {name:orgCard.name,period:window,previous:data.previous,timezone:data.timezone,menuCoverage:visits?.coverage??null,
    metrics:[
      metric('Просмотры карточки',data.views,data.previousViews),
      metric('Просмотры меню',visits?.views,visits?.previousViews),
      metric('Уникальные браузеры меню',visits?.visitors,visits?.previousVisitors),
      metric('Изменение числа подписок',data.followerChange,data.previousFollowerChange),
      metric('Публичные записи',data.checkins,data.previousCheckins),
      metric('Публичные отзывы',data.reviews,data.previousReviews),
      metric('Средняя публичная оценка',data.rating,data.previousRating),
      metric('Участия в мероприятиях',data.eventParticipations,data.previousEventParticipations),
      metric('Текущие реакции на публикации периода',activity.reactions,activity.previousReactions),
      metric('Просмотры публикаций',null,null),
    ],
    popular:data.popular as {name:string;count:number}[]};
}
type Report=Awaited<ReturnType<typeof report>>;

const format=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const shown=(value:number|null)=>value===null?'Нет данных':format.format(value);
function reportText(data:Report) {
  return ['KraPiva for Business',data.name,`${data.period.from} — ${data.period.to}`,
    `Сравнение с периодом ${data.previous.from} — ${data.previous.to}`,'',
    ...data.metrics.map(row=>`${row.label} · ${shown(row.value)} (ранее ${shown(row.previous)})`),'',
    'Популярные позиции по публичным записям',
    ...(data.popular.length?data.popular.slice(0,5).map(row=>row.name+' · '+row.count):['Нет данных']),
    ...(data.menuCoverage?['Учёт просмотров меню начат '+data.menuCoverage]:[]),
  ].join('\n');
}
function csvCell(value:string|number|null) {
  if(typeof value==='number') return String(value);
  let text=value??'';
  if(/^\s*[=+\-@]/.test(text)) text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
}
function csv(data:Report) {
  const lines=[
    ['Организация',data.name,null],
    ['Период с',data.period.from,data.previous.from],
    ['Период по',data.period.to,data.previous.to],
    ['Показатель','Текущий период','Предыдущий период'],
    ...data.metrics.map(row=>[row.label,row.value,row.previous]),
    ['Популярные позиции','Текущий период',null],...data.popular.map(item=>[item.name,item.count,null]),
  ];
  return '\uFEFF'+lines.map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n';
}
async function pdf(data:Report) {
  const escaped=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[char]!);
  const rows=reportText(data).split('\n').map((line,i)=>`<text x="74" y="${110+i*34}" font-size="${i===0?31:21}" fill="${i===0?'#174b35':'#1b2a22'}">${escaped(line.slice(0,90))}</text>`);
  const markup=`<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="1754" viewBox="0 0 1240 1754">
    <rect width="1240" height="1754" fill="#ffffff"/><g font-family="DejaVu Sans,sans-serif">${rows.join('')}</g></svg>`;
  const image=await sharp(Buffer.from(markup)).flatten({background:'white'}).jpeg({quality:92}).toBuffer();
  return pdfPage(image,1240,1754,210,297);
}
async function nextSend(db:pg.PoolClient,frequency:Cadence,time:string,timezone:string) {
  const {rows:[row]}=await db.query<{instant:Date}>(`WITH reporting_clock AS (
    SELECT now() AT TIME ZONE $3 AS local_time,CASE WHEN $1='weekly' THEN 'week' ELSE 'month' END AS part,
      CASE WHEN $1='weekly' THEN interval '1 week' ELSE interval '1 month' END AS step
  ), candidate AS (SELECT *,date_trunc(part,local_time)::date+$2::time AS due_date FROM reporting_clock)
  SELECT (CASE WHEN due_date<=local_time THEN due_date+step ELSE due_date END) AT TIME ZONE $3 AS instant FROM candidate`,
  [frequency,time,timezone]);
  return row!.instant;
}
async function currentPreference(db:pg.PoolClient,business:string,user:string) {
  const {rows:[result]}=await db.query<Preference>(`SELECT ${columns} FROM business_report_preferences WHERE business_id=$1 AND user_id=$2`,[business,user]);
  return result??{version:0,enabled:false,cadence:'weekly' as const,sendTime:'09:00',timezone:fallbackZone,nextSendAt:null};
}

export function businessReportRoutes(app:FastifyInstance,pool:pg.Pool,allowTest:boolean,path:string,
  current:(req:FastifyRequest)=>Promise<string>) {
  const root=path+'/reports';
  const base={hide:true,params:s.object({kind:{type:'string',enum:['venue','brewery']},id:s.uuid})};
  const schema={...base,querystring:period};
  app.get<{Params:Identity;Querystring:Period}>(root,{schema},async req=>
    workspace(pool,req.params,await current(req),allowTest,roles,async(db,business)=>{
      await requirePlatformFeature(db,'businessReports');
      return report(db,req.params,business,req.query,allowTest);
    }));
  for(const kind of ['csv','pdf'] as const) app.get<{Params:Identity;Querystring:Period}>(root+'.'+kind,{schema},async(req,reply)=>{
    const data=await workspace(pool,req.params,await current(req),allowTest,managers,async(db,business)=>{
      await requirePlatformFeature(db,'businessReports');
      requirePlanFeature(await activePlan(db,business),'analyticsExport');
      return report(db,req.params,business,req.query,allowTest);
    });
    const output=kind==='csv'?csv(data):await pdf(data);
    return reply.type(kind==='csv'?'text/csv; charset=utf-8':'application/pdf')
      .header('Content-Disposition',`attachment; filename="krapiva-report-${req.query.from}.${kind}"`).send(output);
  });
  app.get<{Params:Identity}>(root+'/preferences',{schema:base},async req=>{
    const user=await current(req);
    return workspace(pool,req.params,user,allowTest,managers,async(db,business)=>{
      await requirePlatformFeature(db,'businessReports');
      const selected=await currentPreference(db,business,user);
      const {rows}=await db.query(`SELECT cadence,period_from::text AS "from",period_to::text AS "to",state,updated_at AS "updatedAt"
        FROM business_report_deliveries WHERE business_id=$1 AND user_id=$2 ORDER BY period_from DESC,id LIMIT 12`,[business,user]);
      return {selected,history:rows};
    });
  });
  app.put<{Params:Identity;Body:Preference}>(root+'/preferences',{schema:{...base,body:preferenceSchema}},async req=>{
    const user=await current(req),input=req.body;
    return workspace(pool,req.params,user,allowTest,managers,async(db,business)=>{
      await requirePlatformFeature(db,'businessReports');
      const old=await currentPreference(db,business,user);
      if(old.version!==input.version) throw conflict();
      if(!(await db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1',[input.timezone])).rowCount)
        throw new ApiError(422,'INVALID_TIMEZONE','Проверьте часовой пояс');
      const scheduled=input.enabled?await nextSend(db,input.cadence,input.sendTime,input.timezone):null;
      const {rows:[saved]}=await db.query(`INSERT INTO business_report_preferences(business_id,user_id,enabled,cadence,send_time,timezone,next_send_at)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(business_id,user_id) DO UPDATE SET enabled=EXCLUDED.enabled,
        cadence=EXCLUDED.cadence,send_time=EXCLUDED.send_time,timezone=EXCLUDED.timezone,next_send_at=EXCLUDED.next_send_at,
        version=business_report_preferences.version+1 RETURNING ${columns}`,
      [business,user,input.enabled,input.cadence,input.sendTime,input.timezone,scheduled]);
      await audit(db,business,user,'reports.preferences',{enabled:input.enabled,cadence:input.cadence,timezone:input.timezone});
      return saved;
    });
  });
}

async function enqueue(pool:pg.Pool,current:Due,allowTest:boolean) {
  try {
    await transaction(pool,db=>workspaceIn(db,{kind:current.kind,id:current.organization},current.user,allowTest,managers,async(db,business)=>{
      if(business!==current.business) throw conflict();
      const {rows:[pref]}=await db.query<Preference>(`SELECT ${columns} FROM business_report_preferences
        WHERE business_id=$1 AND user_id=$2 AND enabled AND next_send_at<=now() FOR UPDATE`,[business,current.user]);
      if(!pref) return;
      const identifier=randomUUID();
      await db.query(`WITH boundary AS (SELECT date_trunc(CASE WHEN $5='weekly' THEN 'week' ELSE 'month' END,
         $6::timestamptz AT TIME ZONE $7) AS end_date)
        INSERT INTO business_report_deliveries (id,business_id,user_id,preference_version,cadence,period_from,period_to)
        SELECT $1,$2,$3,$4,$5,(end_date-CASE WHEN $5='weekly' THEN interval '1 week' ELSE interval '1 month' END)::date,
          end_date::date-1 FROM boundary ON CONFLICT DO NOTHING`,
      [identifier,business,current.user,pref.version,pref.cadence,pref.nextSendAt,pref.timezone]);
      await db.query('UPDATE business_report_preferences SET next_send_at=$3 WHERE business_id=$1 AND user_id=$2',
        [business,current.user,await nextSend(db,pref.cadence,pref.sendTime,pref.timezone)]);
    }));
  } catch(error) {
    if(!(error instanceof ApiError)||error.statusCode>=500) throw error;
    await pool.query(`UPDATE business_report_preferences SET enabled=false,next_send_at=NULL,version=version+1
      WHERE business_id=$1 AND user_id=$2 AND enabled AND next_send_at<=now()`,[current.business,current.user]);
  }
}
async function sendReport(pool:pg.Pool,mailer:AccountMailer,delivery:Delivery,allowTest:boolean) {
  let payload:{to:string;text:string}|undefined;
  try {
    payload=await transaction(pool,db=>workspaceIn(db,{kind:delivery.kind,id:delivery.organization},delivery.user,allowTest,managers,async(db,business)=>{
      if(business!==delivery.business) throw conflict();
      const {rows:[user]}=await db.query<{email:string}>(`SELECT u.email FROM users u JOIN business_report_preferences p ON p.user_id=u.id
        WHERE u.id=$1 AND u.email_verified_at IS NOT NULL AND p.business_id=$2 AND p.enabled AND p.version=$3`,
      [delivery.user,business,delivery.preferenceVersion]);
      if(!user?.email) throw conflict();
      const claimed=await db.query(`UPDATE business_report_deliveries SET state='sending',attempts=attempts+1,updated_at=now()
        WHERE id=$1 AND state='queued' AND next_attempt_at<=now()`,[delivery.id]);
      if(!claimed.rowCount) return undefined;
      const data=await report(db,{kind:delivery.kind,id:delivery.organization},business,{from:delivery.from,to:delivery.to},allowTest);
      return {to:user.email,text:reportText(data)};
    }));
  } catch(error) {
    if(!(error instanceof ApiError)||error.statusCode>=500) throw error;
    await pool.query("UPDATE business_report_deliveries SET state='skipped',updated_at=now() WHERE id=$1 AND state='queued'",[delivery.id]);
  }
  if(!payload) return;
  try {
    await mailer.send(payload.to,`KraPiva for Business · отчёт ${delivery.from} — ${delivery.to}`,payload.text,
      `<business-report-${delivery.id}@krapiva.invalid>`);
    await pool.query("UPDATE business_report_deliveries SET state='sent',updated_at=now() WHERE id=$1 AND state='sending'",[delivery.id]);
  } catch(error) {
    const command=typeof error==='object'&&error&&'command' in error?String(error.command):'';
    const definite=['CONN','EHLO','HELO','AUTH','MAIL FROM','RCPT TO'].includes(command);
    const state=definite&&delivery.attempts<3?'queued':definite||error instanceof ApiError?'failed':'uncertain';
    await pool.query(`UPDATE business_report_deliveries SET state=$2,next_attempt_at=now()+make_interval(mins=>$3),
      updated_at=now() WHERE id=$1 AND state='sending'`,[delivery.id,state,2**(delivery.attempts+1)]);
  }
}
async function reportJob(pool:pg.Pool,result:'success'|'failed') {
  await pool.query(`INSERT INTO platform_job_status(name,result) VALUES('business_reports',$1)
    ON CONFLICT(name) DO UPDATE SET result=EXCLUDED.result,finished_at=EXCLUDED.finished_at
    WHERE platform_job_status.result<>EXCLUDED.result OR platform_job_status.finished_at<now()-interval '5 minutes'`,[result]);
}
export async function runBusinessReports(pool:pg.Pool,mailer:AccountMailer,allowTest:boolean) {
  const platform=await platformState(pool);
  try {
    await pool.query(`DELETE FROM business_menu_view_visitors WHERE (venue_id,day,visitor_hash) IN (
      SELECT venue_id,day,visitor_hash FROM business_menu_view_visitors WHERE day<current_date-$1::integer ORDER BY day LIMIT 1000)`,[menuVisitWindow]);
    if(!platform.businessReports||platform.maintenance) return 0;
    await pool.query(`UPDATE business_report_deliveries SET state='uncertain',updated_at=now()
      WHERE state='sending' AND updated_at<now()-interval '10 minutes'`);
    const {rows:pending}=await pool.query<Due>(`SELECT p.business_id AS business,p.user_id AS "user",${idParts}
      FROM business_report_preferences p JOIN business_verification_reviews b ON b.id=p.business_id
      WHERE p.enabled AND p.next_send_at<=now() ORDER BY p.next_send_at,p.business_id LIMIT 10`);
    for(const entry of pending) await enqueue(pool,entry,allowTest);
    const {rows:deliveries}=await pool.query<Delivery>(`SELECT d.id,d.business_id AS business,d.user_id AS "user",${idParts},
      d.cadence,d.attempts,d.preference_version AS "preferenceVersion",d.period_from::text AS "from",d.period_to::text AS "to"
      FROM business_report_deliveries d JOIN business_verification_reviews b ON b.id=d.business_id
      WHERE d.state='queued' AND d.next_attempt_at<=now() ORDER BY d.next_attempt_at,d.id LIMIT 10`);
    for(const entry of deliveries) await sendReport(pool,mailer,entry,allowTest);
    await reportJob(pool,'success');
    return deliveries.length;
  } catch(error) {
    await reportJob(pool,'failed').catch(()=>undefined);
    throw error;
  }
}
