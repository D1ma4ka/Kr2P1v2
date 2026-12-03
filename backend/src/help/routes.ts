import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import * as s from '../http/schemas.js';
import {transaction} from '../db/pool.js';
import {ApiError,conflict,notFound} from '../http/errors.js';

export const ideaStatuses=['reviewing','accepted','planned','working','completed','rejected'] as const;
export const destinations=['home','settings','profile','diary','newCheckin','catalog','scanner','collections',
  'social','places','pets','badges','support'] as const;
export const slug={type:'string',pattern:'^[a-z][a-z0-9-]{1,39}$'};
export const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
export const nullable=(schema:unknown)=>({anyOf:[schema,{type:'null'}]});
export const bool={type:'boolean'};
export const articleFields={category:slug,title:text(160),body:text(6000),
  destination:nullable({type:'string',enum:destinations}),popular:bool};
const article=s.object({id:slug,...articleFields});
const ideaFields={category:slug,title:text(120),description:text(3000)};
const idea=s.object({id:s.uuid,...ideaFields,status:{type:'string',enum:ideaStatuses},
  officialReply:nullable({type:'string'}),createdAt:s.timestamp,votes:{type:'integer'},voted:bool,
  published:bool,mergedInto:nullable(s.uuid),hasImage:bool});
export const ideaProjection=`i.id,i.category,i.title,i.description,i.status,i.official_reply AS "officialReply",
  i.created_at AS "createdAt",i.published,i.merged_into AS "mergedInto",i.image_id IS NOT NULL AS "hasImage",
  (SELECT count(*)::int FROM improvement_votes v WHERE v.idea_id=i.id) AS votes,
  EXISTS(SELECT 1 FROM improvement_votes v WHERE v.idea_id=i.id AND v.user_id=$1) AS voted`;
export async function helpEnabled(db:pg.Pool|pg.PoolClient) {
  const {rows:[current]}=await db.query('SELECT help_center FROM platform_settings ORDER BY version DESC LIMIT 1');
  if(!current?.help_center) throw new ApiError(503,'FEATURE_UNAVAILABLE','Справочный центр временно недоступен');
}
export async function lockIdeas(db:pg.PoolClient,ids:string[]) {
  return (await db.query(`SELECT id,author_id,published,merged_into,image_id,version,status,official_reply
    FROM improvement_ideas WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE`,[ids])).rows;
}

export function helpRoutes(app:FastifyInstance,pool:pg.Pool) {
  const secure={security:[{bearerAuth:[]}],response:s.errors};
  app.get('/v1/help',{schema:{...secure,response:{...s.errors,200:s.object({
    categories:{type:'array',items:s.object({id:slug,title:text(100)})},
    items:{type:'array',items:article},
  })}}},async()=>{
    await helpEnabled(pool);
    const [categories,articles]=await Promise.all([
      pool.query('SELECT id,title FROM help_categories ORDER BY title,id'),
      pool.query(`SELECT id,category,title,body,destination,popular FROM help_articles
        WHERE published ORDER BY popular DESC,id LIMIT 500`),
    ]);
    return {categories:categories.rows,items:articles.rows};
  });
  const ideas='/v1/help/ideas';
  app.get<{Querystring:{mine?:'true';sort?:'new'|'popular'}}>(ideas,{
    schema:{...secure,querystring:s.object({mine:{type:'string',enum:['true']},sort:{type:'string',enum:['new','popular']}},[]),
      response:{...s.errors,200:s.object({items:{type:'array',items:idea}})}},
  },async req=>{
    await helpEnabled(pool);
    const order=req.query.sort==='popular'?'votes DESC,':'';
    return {items:(await pool.query(`SELECT ${ideaProjection} FROM improvement_ideas i
      WHERE ($2 AND i.author_id=$1) OR (NOT $2 AND i.published AND i.merged_into IS NULL)
      ORDER BY ${order} i.created_at DESC,i.id LIMIT 50`,[req.userId,req.query.mine==='true'])).rows};
  });
  app.put<{Params:{id:string};Body:{category:string;title:string;description:string}}>(ideas+'/:id',{
    schema:{...secure,params:s.idParams,body:s.object(ideaFields),response:{...s.errors,200:idea}},
  },async req=>transaction(pool,async db=>{
    await helpEnabled(db);
    const {category,title,description}=req.body;
    if([title,description].some(value=>value.includes('\0'))) throw new ApiError(422,'INVALID_TEXT','Проверьте текст предложения');
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,65001))',[req.userId]);
    const old=(await db.query(`SELECT ${ideaProjection} FROM improvement_ideas i WHERE i.id=$2 AND i.author_id=$1`,
      [req.userId,req.params.id])).rows[0];
    if(old) return old;
    if(!(await db.query('SELECT 1 FROM help_categories WHERE id=$1',[category])).rowCount) throw notFound();
    const {rows:[budget]}=await db.query(`SELECT count(*)::int AS n FROM improvement_ideas
      WHERE author_id=$1 AND created_at>=now()-interval '24 hours'`,[req.userId]);
    if(budget.n>=5) throw new ApiError(429,'IDEA_LIMIT','Дневной лимит предложений исчерпан');
    const inserted=await db.query(`INSERT INTO improvement_ideas (id,author_id,category,title,description)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[req.params.id,req.userId,category,title.trim(),description.trim()]);
    if(!inserted.rowCount) throw conflict();
    return (await db.query(`SELECT ${ideaProjection} FROM improvement_ideas i WHERE i.id=$2`,
      [req.userId,req.params.id])).rows[0];
  }));
  for (const method of ['PUT','DELETE'] as const) app.route<{Params:{id:string}}>({
    method,url:ideas+'/:id/vote',schema:{...secure,params:s.idParams,response:{...s.errors,200:idea}},
    handler:req=>transaction(pool,async db=>{
      await helpEnabled(db);
      const [row]=await lockIdeas(db,[req.params.id]);
      if(!row?.published||row.merged_into) throw notFound();
      if(method==='PUT') await db.query('INSERT INTO improvement_votes(idea_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [req.params.id,req.userId]);
      else await db.query('DELETE FROM improvement_votes WHERE idea_id=$1 AND user_id=$2',[req.params.id,req.userId]);
      return (await db.query(`SELECT ${ideaProjection} FROM improvement_ideas i WHERE i.id=$2`,[req.userId,req.params.id])).rows[0];
    }),
  });
}
