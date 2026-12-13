import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {ApiError,conflict} from '../http/errors.js';
import {transaction} from '../db/pool.js';
import {advisorHistory} from '../checkins/repository.js';
import {advisorProfile} from '../nearby-finds/advisor.js';
import {classify} from '../nearby-finds/styles.js';
import {positions,type CatalogQuery} from './repository.js';
import {catalogFilters} from './schemas.js';

type Filters=Omit<CatalogQuery,'limit'|'cursor'>;
interface SaveFilter {name:string;filters:Filters;version?:number;}
const filterSchema={type:'object',additionalProperties:false,properties:catalogFilters};
const name={type:'string',minLength:1,maxLength:80,pattern:'\\S'};
const saved=s.object({id:s.uuid,name,filters:filterSchema,version:s.version});
const columns='id,name,filters,version';

export async function personalSearchRoutes(app:FastifyInstance,pool:pg.Pool) {
 const secure={security:[{bearerAuth:[]}]};
 app.get<{Querystring:{families?:string}}>('/v1/me/catalog-filters',{schema:{...secure,
  querystring:s.object({families:{type:'string',enum:['1']}},[]),response:{...s.errors,200:s.object({items:{type:'array',items:saved}})}}},async(req,reply)=>{
  reply.header('Cache-Control','private, no-store');
  const {rows}=await pool.query(`SELECT ${columns} FROM saved_catalog_filters WHERE user_id=$1 ORDER BY updated_at DESC,id`,[req.userId]);
  // Older clients would silently drop a family predicate when editing the preset.
  return {items:req.query.families==='1'?rows:rows.filter(row=>!row.filters.styleFamilies)};
 });
 app.put<{Params:{id:string};Body:SaveFilter}>('/v1/me/catalog-filters/:id',{schema:{...secure,params:s.idParams,
  body:s.object({name,filters:filterSchema,version:s.version},['name','filters']),response:{...s.errors,200:saved}}},req=>transaction(pool,async db=>{
  const {userId,params:{id},body}=req;
  const cleanName=body.name.trim();
  if ((body.filters.abvMin && body.filters.abvMax && Number(body.filters.abvMin)>Number(body.filters.abvMax)) ||
   (['ibu','volume'] as const).some(key=>Number(body.filters[`${key}Min`]??0)>Number(body.filters[`${key}Max`]??Infinity)) ||
   Object.values(body.filters).some(value=>typeof value!=='string')) throw new ApiError(400,'INVALID_FILTER','Проверьте значения фильтра');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`saved-catalog:${userId}`]);
  const old=(await db.query(`SELECT ${columns} FROM saved_catalog_filters WHERE user_id=$1 AND id=$2`,[userId,id])).rows[0];
  if (old) {
   const same=await db.query('SELECT $1::jsonb=$2::jsonb AS equal',[body.filters,old.filters]);
   if (old.name===cleanName && same.rows[0].equal) return old;
   if (body.version!==old.version) throw conflict();
   return (await db.query(`UPDATE saved_catalog_filters SET name=$3,filters=$4,version=version+1,updated_at=now()
    WHERE user_id=$1 AND id=$2 RETURNING ${columns}`,[userId,id,cleanName,body.filters])).rows[0];
  }
  if (body.version) throw conflict();
  if ((await db.query('SELECT count(*)::int AS count FROM saved_catalog_filters WHERE user_id=$1',[userId])).rows[0].count>=30)
   throw new ApiError(409,'FILTER_LIMIT','Можно сохранить до 30 фильтров');
  return (await db.query(`INSERT INTO saved_catalog_filters(user_id,id,name,filters) VALUES($1,$2,$3,$4) RETURNING ${columns}`,
   [userId,id,cleanName,body.filters])).rows[0];
 }));
 app.delete<{Params:{id:string}}>('/v1/me/catalog-filters/:id',{schema:{...secure,params:s.idParams,response:{...s.errors,204:{type:'null'}}}},async(req,reply)=>{
  await pool.query('DELETE FROM saved_catalog_filters WHERE user_id=$1 AND id=$2',[req.userId,req.params.id]);
  return reply.code(204).send();
 });
 const idea=s.object({title:{type:'string'},reason:{type:'string'},filters:filterSchema});
 app.get('/v1/me/catalog-suggestions',{schema:{...secure,response:{...s.errors,200:s.object({personalized:{type:'boolean'},items:{type:'array',maxItems:3,items:idea}})}}},async(req,reply)=>{
  reply.header('Cache-Control','private, no-store');
  return suggestions(pool,req.userId);
 });
}

async function suggestions(pool:pg.Pool,user:string) {
 const neutral={personalized:false,items:[{title:'Недавно добавленные',reason:'Последние подтверждённые позиции каталога',filters:{sort:'newest' as const}}]};
 const {items:history}=await advisorHistory(pool,user);
 if (new Set(history.map(row=>row.positionId)).size<3) return neutral;
 const {rows:styles}=await pool.query<{id:string;name:string}>(`SELECT id,name FROM styles WHERE EXISTS
  (SELECT 1 FROM catalog_search c WHERE c.style_id=styles.id) ORDER BY name,id`);
 const styleNames=new Map(styles.map(style=>[style.id,style.name]));
 const profile=advisorProfile(history.map(row=>({...row,styleName:row.styleId?styleNames.get(row.styleId)??null:null})));
 const liked=[...profile.favorites].sort((a,b)=>(profile.styles.get(b)?.judgment??0)-(profile.styles.get(a)?.judgment??0)||a.localeCompare(b)).slice(0,8);
 const brewery=[...profile.breweries].filter(([,rank])=>rank.judgment>0).sort((a,b)=>b[1].judgment-a[1].judgment||b[1].unique-a[1].unique||(a[0]??'').localeCompare(b[0]??''))[0]?.[0];
 if (!liked.length && !brewery) return neutral;
 const reference=(await pool.query(`SELECT round(avg(abv),2)::text AS abv FROM (
  SELECT DISTINCT p.id,r.abv FROM beer_positions p JOIN beer_releases r ON r.id=p.release_id WHERE p.id=ANY($1::uuid[])
 ) recent`,[history.map(row=>row.positionId)])).rows[0].abv as string|null;
 const base:Filters={tried:'no',sort:'newest',...(reference?{abvMax:reference}:{})};
 const adjacent=styles.filter(style=>!liked.includes(style.id)&&profile.families.has(classify(style.name)?.family??'')).slice(0,20);
 const outside=styles.filter(style=>!liked.includes(style.id)&&!profile.styles.has(style.id)&&!profile.families.has(classify(style.name)?.family??'')).slice(0,20);
 const plans: {title:string;reason:string;filters:Filters}[]=[];
 if (liked.length) plans.push({title:'В вашем вкусе',reason:'Вы высоко оценили эти стили',filters:{...base,styleIds:liked.join(',')}});
 const newFilters=adjacent.length?{styleIds:adjacent.map(style=>style.id).join(',')}:brewery?{breweryId:brewery}:null;
 if (newFilters) plans.push({title:'Что-то новое',reason:adjacent.length?'Похожие стили к тем, что вам понравились':'Новые для вас позиции знакомой пивоварни',filters:{...base,...newFilters}});
 if (brewery && outside.length) plans.push({title:'За пределами привычного',reason:'Другие стили пивоварни, которой вы ставили высокие оценки',
  filters:{...base,breweryId:brewery,styleIds:outside.map(style=>style.id).join(',')}});
 const valid:typeof plans=[];
 for (const plan of plans) {
  const wishlist={...plan.filters,wishlist:'yes' as const};
  if ((await positions(pool,{...wishlist,limit:'1'},user)).items.length) {
   valid.push({...plan,reason:`${plan.reason}. Есть позиции в вашем списке желаний`,filters:wishlist});
  } else if ((await positions(pool,{...plan.filters,limit:'1'},user)).items.length) valid.push(plan);
 }
 return valid.length?{personalized:true,items:valid}:neutral;
}
